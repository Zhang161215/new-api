package model

import (
	"fmt"
	"math/rand"
	"net/netip"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"gorm.io/gorm"
)

// Checkin 签到记录
type Checkin struct {
	Id           int    `json:"id" gorm:"primaryKey;autoIncrement"`
	UserId       int    `json:"user_id" gorm:"not null;uniqueIndex:idx_user_checkin_date"`
	CheckinDate  string `json:"checkin_date" gorm:"type:varchar(10);not null;uniqueIndex:idx_user_checkin_date"` // 格式: YYYY-MM-DD
	QuotaAwarded int    `json:"quota_awarded" gorm:"not null"`
	CreatedAt    int64  `json:"created_at" gorm:"bigint"`
	// IpKey 签到来源：IPv4 原样，IPv6 取 /64，见 checkinIPKey
	IpKey string `json:"-" gorm:"type:varchar(64);index;default:''"`
}

// CheckinRecord 用于API返回的签到记录（不包含敏感字段）
type CheckinRecord struct {
	CheckinDate  string `json:"checkin_date"`
	QuotaAwarded int    `json:"quota_awarded"`
}

func (Checkin) TableName() string {
	return "checkins"
}

// GetUserCheckinRecords 获取用户在指定日期范围内的签到记录
func GetUserCheckinRecords(userId int, startDate, endDate string) ([]Checkin, error) {
	var records []Checkin
	err := DB.Where("user_id = ? AND checkin_date >= ? AND checkin_date <= ?",
		userId, startDate, endDate).
		Order("checkin_date DESC").
		Find(&records).Error
	return records, err
}

// HasCheckedInToday 检查用户今天是否已签到
func HasCheckedInToday(userId int) (bool, error) {
	today := time.Now().Format("2006-01-02")
	var count int64
	err := DB.Model(&Checkin{}).
		Where("user_id = ? AND checkin_date = ?", userId, today).
		Count(&count).Error
	return count > 0, err
}

// CheckinUsage 近 CheckinUsageDays 天（含今天）的消耗情况。
type CheckinUsage struct {
	Total  int64 // 实际扣费，钱包和套餐都算
	Reward int64 // 同期领到的签到奖励
}

// Net 计入签到门槛的消耗：签到奖励花掉的不算，否则天天签到就能靠奖励一直达标。
// 余额不区分来源，按「先花签到奖励」处理。
func (u CheckinUsage) Net() int64 { return max(u.Total-u.Reward, 0) }

// GetUserCheckinUsage 从起始日零点算起：没签到前同一天内只增不减，不会出现早上够、晚上又不够。
// 消耗读看板汇总表 quota_data，比实际消费晚几分钟（DataExportInterval）。
func GetUserCheckinUsage(userId int, now time.Time) (CheckinUsage, error) {
	y, m, d := now.Date()
	since := time.Date(y, m, d-operation_setting.CheckinUsageDays+1, 0, 0, 0, 0, now.Location())
	var usage CheckinUsage
	if err := DB.Model(&QuotaData{}).
		Where("user_id = ? AND created_at >= ?", userId, since.Unix()).
		Select("COALESCE(SUM(quota), 0)").
		Scan(&usage.Total).Error; err != nil {
		return usage, err
	}
	err := DB.Model(&Checkin{}).
		Where("user_id = ? AND checkin_date >= ?", userId, since.Format("2006-01-02")).
		Select("COALESCE(SUM(quota_awarded), 0)").
		Scan(&usage.Reward).Error
	return usage, err
}

// checkinIPKey IPv4 原样，IPv6 取 /64（同一条宽带会不停换后 64 位），解析不了返回空、不参与限制。
func checkinIPKey(ip string) string {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return ""
	}
	addr = addr.Unmap()
	if addr.Is4() {
		return addr.String()
	}
	prefix, err := addr.WithZone("").Prefix(64)
	if err != nil {
		return ""
	}
	return prefix.String()
}

// UserCheckin 执行用户签到
// MySQL 和 PostgreSQL 使用事务保证原子性
// SQLite 不支持嵌套事务，使用顺序操作 + 手动回滚
func UserCheckin(userId int, ip string) (*Checkin, error) {
	setting := operation_setting.GetCheckinSetting()
	if !setting.Enabled {
		return nil, common.NewMessage("Check-in feature is not enabled")
	}

	// 检查今天是否已签到
	hasChecked, err := HasCheckedInToday(userId)
	if err != nil {
		return nil, err
	}
	if hasChecked {
		return nil, common.NewMessage("Already checked in today")
	}

	// 全程复用同一个 now：星期（决定倍数）、签到日期、创建时间必须取自同一时刻，
	// 否则跨零点的那一瞬会出现「按周日算了双倍、日期却记成周一」这种对不上的账。
	now := time.Now()

	ipKey := checkinIPKey(ip)
	if limit := setting.MaxUsersPerIP; limit > 0 && ipKey != "" {
		var others int64
		if err := DB.Model(&Checkin{}).
			Where("ip_key = ? AND checkin_date = ? AND user_id <> ?", ipKey, now.Format("2006-01-02"), userId).
			Count(&others).Error; err != nil {
			return nil, err
		}
		if others >= int64(limit) {
			return nil, fmt.Errorf("当前网络今日签到账号数已达上限（%d 个）", limit)
		}
	}

	// 计算随机额度奖励
	quotaAwarded := setting.MinQuota
	if setting.MaxQuota > setting.MinQuota {
		quotaAwarded = setting.MinQuota + rand.Intn(setting.MaxQuota-setting.MinQuota+1)
	}

	// 翻倍日按配置倍数放大。存入 checkins.quota_awarded 的是放大后的最终值，
	// 因此日历、统计、历史记录展示的都是用户真实到账的额度，无需额外记录倍数。
	if multiplier := operation_setting.CheckinMultiplierFor(now); multiplier > 1 {
		quotaAwarded = int(float64(quotaAwarded) * multiplier)
	}

	checkin := &Checkin{
		UserId:       userId,
		CheckinDate:  now.Format("2006-01-02"),
		QuotaAwarded: quotaAwarded,
		CreatedAt:    now.Unix(),
		IpKey:        ipKey,
	}

	// 根据数据库类型选择不同的策略
	if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
		// SQLite 不支持嵌套事务，使用顺序操作 + 手动回滚
		return userCheckinWithoutTransaction(checkin, userId, quotaAwarded)
	}

	// MySQL 和 PostgreSQL 支持事务，使用事务保证原子性
	return userCheckinWithTransaction(checkin, userId, quotaAwarded)
}

// userCheckinWithTransaction 使用事务执行签到（适用于 MySQL 和 PostgreSQL）
func userCheckinWithTransaction(checkin *Checkin, userId int, quotaAwarded int) (*Checkin, error) {
	err := DB.Transaction(func(tx *gorm.DB) error {
		// 步骤1: 创建签到记录
		// 数据库有唯一约束 (user_id, checkin_date)，可以防止并发重复签到
		if err := tx.Create(checkin).Error; err != nil {
			return common.NewMessage("Check-in failed, please try again later")
		}

		// 步骤2: 在事务中增加用户额度（签到是赠送额度：先把 recharged_quota 压到签到前的余额）
		if err := clampRechargedQuotaBeforeGiftTx(tx, userId); err != nil {
			return common.NewMessage("Check-in failed: quota update error")
		}
		if err := tx.Model(&User{}).Where("id = ?", userId).
			Update("quota", gorm.Expr("quota + ?", quotaAwarded)).Error; err != nil {
			return common.NewMessage("Check-in failed: quota update error")
		}

		return nil
	})

	if err != nil {
		return nil, err
	}

	// 事务成功后，异步更新缓存
	go func() {
		_ = cacheIncrUserQuota(userId, int64(quotaAwarded))
	}()

	return checkin, nil
}

// userCheckinWithoutTransaction 不使用事务执行签到（适用于 SQLite）
func userCheckinWithoutTransaction(checkin *Checkin, userId int, quotaAwarded int) (*Checkin, error) {
	// 步骤1: 创建签到记录
	// 数据库有唯一约束 (user_id, checkin_date)，可以防止并发重复签到
	if err := DB.Create(checkin).Error; err != nil {
		return nil, common.NewMessage("Check-in failed, please try again later")
	}

	// 步骤2: 增加用户额度
	// 使用 db=true 强制直接写入数据库，不使用批量更新；签到是赠送额度，先压 recharged_quota
	if err := ClampRechargedQuotaBeforeGift(userId); err != nil {
		DB.Delete(checkin)
		return nil, common.NewMessage("Check-in failed: quota update error")
	}
	if err := IncreaseUserQuota(userId, quotaAwarded, true); err != nil {
		// 如果增加额度失败，需要回滚签到记录
		DB.Delete(checkin)
		return nil, common.NewMessage("Check-in failed: quota update error")
	}

	return checkin, nil
}

// GetUserCheckinStats 获取用户签到统计信息
func GetUserCheckinStats(userId int, month string) (map[string]any, error) {
	// 获取指定月份的所有签到记录
	startDate := month + "-01"
	endDate := month + "-31"

	records, err := GetUserCheckinRecords(userId, startDate, endDate)
	if err != nil {
		return nil, err
	}

	// 转换为不包含敏感字段的记录
	checkinRecords := make([]CheckinRecord, len(records))
	for i, r := range records {
		checkinRecords[i] = CheckinRecord{
			CheckinDate:  r.CheckinDate,
			QuotaAwarded: r.QuotaAwarded,
		}
	}

	// 检查今天是否已签到
	hasCheckedToday, _ := HasCheckedInToday(userId)
	// 今天的额度单独给出：查看其他月份时 records 里没有今天
	var todayQuota int64
	if hasCheckedToday {
		DB.Model(&Checkin{}).Where("user_id = ? AND checkin_date = ?", userId, time.Now().Format("2006-01-02")).
			Select("COALESCE(SUM(quota_awarded), 0)").Scan(&todayQuota)
	}

	// 获取用户所有时间的签到统计
	var totalCheckins int64
	var totalQuota int64
	DB.Model(&Checkin{}).Where("user_id = ?", userId).Count(&totalCheckins)
	DB.Model(&Checkin{}).Where("user_id = ?", userId).Select("COALESCE(SUM(quota_awarded), 0)").Scan(&totalQuota)

	return map[string]any{
		"total_quota":      totalQuota,      // 所有时间累计获得的额度
		"total_checkins":   totalCheckins,   // 所有时间累计签到次数
		"checkin_count":    len(records),    // 本月签到次数
		"checked_in_today": hasCheckedToday, // 今天是否已签到
		"today_quota":      todayQuota,      // 今天签到获得的额度，未签到为 0
		"records":          checkinRecords,  // 本月签到记录详情（不含id和user_id）
	}, nil
}
