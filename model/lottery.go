package model

import (
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	LotteryReasonPaymentGrant = "payment_grant"
	LotteryReasonDrawConsume  = "draw_consume"
	LotteryReasonPrizeReturn  = "prize_return"
	LotteryReasonAdminAdjust  = "admin_adjust"
	LotteryReasonMonthlyGift  = "monthly_gift"

	LotteryRefTopUp = "topup"
	LotteryRefDraw  = "draw"
	LotteryRefAdmin = "admin"
	LotteryRefGift  = "gift"
)

var (
	ErrLotteryDisabled          = errors.New("抽奖活动未开启")
	ErrLotteryNoTickets         = errors.New("抽奖次数不足")
	ErrLotteryNoPrize           = errors.New("没有可抽取的奖项")
	ErrLotteryNoStock           = errors.New("奖品库存不足")
	ErrLotterySoldOut           = errors.New("有奖品库存不足，请联系站长补货")
	ErrLotteryCodeNotRedeemable = errors.New("抽奖库存兑换码需抽中后再到兑换页兑换")
	ErrLotteryCodeNotYours      = errors.New("这不是你的抽奖兑换码")
	ErrLotteryCodeRedeemed      = errors.New("这张兑换码已经兑换过了")
	ErrLotteryCodeExpired       = errors.New("这张兑换码已过期")
	ErrLotteryDrawNotFound      = errors.New("找不到这条抽奖记录")
	ErrLotteryDrawNoCode        = errors.New("这次抽奖没有兑换码可兑换")
)

// LotteryConfig 转盘全局配置，单行（id = 1）。
// Enabled 只控制能不能抽：关闭后 DrawLottery 拒绝，充值仍按发放规则送次数。
// BroadcastEnabled 控制 QQ 群中奖播报；关闭后不推群，期间中奖不补发。
// AutoRedeem 控制中奖后是否立刻按兑换码流程入账（见 lottery_redeem.go）；关闭后回到用户自己兑换。
// LotteryGrantRule 是支付送次数规则（见 lottery_rule.go）。
type LotteryConfig struct {
	Id               int  `json:"id" gorm:"primaryKey"`
	Enabled          bool `json:"enabled" gorm:"default:true"`
	BroadcastEnabled bool `json:"broadcast_enabled" gorm:"default:true"`
	AutoRedeem       bool `json:"auto_redeem" gorm:"default:true"`
	LotteryGrantRule
	AmountTiersRaw string `json:"-" gorm:"column:amount_tiers;type:text"`
	UpdatedAt      int64  `json:"updated_at" gorm:"bigint"`
}

func (LotteryConfig) TableName() string { return "lottery_configs" }

// LotteryPrize 转盘奖项。额度奖的兑换码存在 redemptions 里（内部按 lottery-{code} 归组），中奖时抽一张未使用码入账。
type LotteryPrize struct {
	Id             int     `json:"id" gorm:"primaryKey;autoIncrement"`
	Code           string  `json:"code" gorm:"type:varchar(32);uniqueIndex;not null"`
	Label          string  `json:"label" gorm:"type:varchar(64);not null"`
	Short          string  `json:"short" gorm:"type:varchar(16)"`
	Hint           string  `json:"hint" gorm:"type:varchar(64)"`
	Weight         int     `json:"weight" gorm:"default:0"`
	QuotaAmount    float64 `json:"quota_amount"`
	ExtraTicket    bool    `json:"extra_ticket" gorm:"default:false"`
	Enabled        bool    `json:"enabled" gorm:"default:true"`
	SortOrder      int     `json:"sort_order" gorm:"default:0"`
	RedemptionName string  `json:"redemption_name" gorm:"type:varchar(64);index"`
	Fill           string  `json:"fill" gorm:"type:varchar(16)"`
	Ink            string  `json:"ink" gorm:"type:varchar(16)"`
	Tier           string  `json:"tier" gorm:"type:varchar(16)"`
	UpdatedAt      int64   `json:"updated_at" gorm:"bigint"`
	Stock          int64   `json:"stock" gorm:"-"`
}

func (LotteryPrize) TableName() string { return "lottery_prizes" }

func (p LotteryPrize) NeedsRedemption() bool {
	return !p.ExtraTicket && strings.TrimSpace(p.RedemptionName) != ""
}

func (p LotteryPrize) IsMiss() bool {
	return !p.ExtraTicket && strings.TrimSpace(p.RedemptionName) == ""
}

type LotteryWallet struct {
	UserId           int     `json:"user_id" gorm:"primaryKey"`
	Tickets          int     `json:"tickets" gorm:"default:0"`
	TotalDraws       int     `json:"total_draws" gorm:"default:0"`
	TotalWonQuota    float64 `json:"total_won_quota" gorm:"default:0"`
	GiftNoticeSeenId int     `json:"gift_notice_seen_id" gorm:"default:0"`
	// 用户自己关掉群播报；抽奖时抄到 LotteryDraw.NoBroadcast，群播报取数脚本按那一列过滤
	BroadcastOff bool  `json:"broadcast_off" gorm:"default:false"`
	UpdatedAt    int64 `json:"updated_at" gorm:"bigint"`
}

func (LotteryWallet) TableName() string { return "lottery_wallets" }

type LotteryTicketLog struct {
	Id           int    `json:"id" gorm:"primaryKey;autoIncrement"`
	UserId       int    `json:"user_id" gorm:"index;not null"`
	Delta        int    `json:"delta" gorm:"not null"`
	Reason       string `json:"reason" gorm:"type:varchar(32);not null;uniqueIndex:uk_lottery_grant"`
	RefType      string `json:"ref_type" gorm:"type:varchar(16);not null;uniqueIndex:uk_lottery_grant"`
	RefId        string `json:"ref_id" gorm:"type:varchar(64);not null;uniqueIndex:uk_lottery_grant"`
	BalanceAfter int    `json:"balance_after"`
	CreatedAt    int64  `json:"created_at" gorm:"bigint;index"`
}

func (LotteryTicketLog) TableName() string { return "lottery_ticket_logs" }

type LotteryDraw struct {
	Id             int     `json:"id" gorm:"primaryKey;autoIncrement"`
	UserId         int     `json:"user_id" gorm:"index;not null"`
	Username       string  `json:"username" gorm:"type:varchar(64);index"`
	PrizeCode      string  `json:"prize_code" gorm:"type:varchar(32);index"`
	PrizeLabel     string  `json:"prize_label" gorm:"type:varchar(64)"`
	QuotaAwarded   float64 `json:"quota_awarded"`
	ExtraTicket    bool    `json:"extra_ticket"`
	IsWin          bool    `json:"is_win" gorm:"index"`
	RedemptionId   int     `json:"redemption_id"`
	RedemptionKey  string  `json:"redemption_key" gorm:"type:varchar(64)"`
	RedemptionName string  `json:"redemption_name" gorm:"type:varchar(64)"`
	// BatchId 同一次十抽的记录相同，单抽为空；群播报按它合成一条
	BatchId string `json:"batch_id" gorm:"type:varchar(32);index"`
	// NoBroadcast 抽的时候用户关着群播报。记在记录上，之后再打开也不会补播
	NoBroadcast bool  `json:"no_broadcast" gorm:"default:false"`
	CreatedAt   int64 `json:"created_at" gorm:"bigint;index"`
}

func (LotteryDraw) TableName() string { return "lottery_draws" }

func lotteryDB(tx *gorm.DB) *gorm.DB {
	if tx != nil {
		return tx
	}
	return DB
}

func GetLotteryConfig() (*LotteryConfig, error) {
	return getLotteryConfig(DB)
}

func getLotteryConfig(tx *gorm.DB) (*LotteryConfig, error) {
	var cfg LotteryConfig
	err := lotteryDB(tx).First(&cfg, 1).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		cfg = LotteryConfig{Id: 1, Enabled: true, BroadcastEnabled: true, AutoRedeem: true, UpdatedAt: time.Now().Unix()}
		cfg.LotteryGrantRule.normalize()
		if createErr := lotteryDB(tx).Create(&cfg).Error; createErr != nil {
			return nil, createErr
		}
		return &cfg, nil
	}
	return &cfg, err
}

// LotteryConfigUpdate 只改非 nil 的项：开关单独改不会动规则，保存规则也不会顺带改开关。
type LotteryConfigUpdate struct {
	Enabled          *bool
	BroadcastEnabled *bool
	AutoRedeem       *bool
	Rule             *LotteryGrantRule
}

// SaveLotteryConfig 保存开关；rule 为 nil 时发放规则保持不变，否则先严格校验再整体替换。
func SaveLotteryConfig(enabled bool, broadcastEnabled bool, rule *LotteryGrantRule) (*LotteryConfig, error) {
	return UpdateLotteryConfig(LotteryConfigUpdate{Enabled: &enabled, BroadcastEnabled: &broadcastEnabled, Rule: rule})
}

func UpdateLotteryConfig(u LotteryConfigUpdate) (*LotteryConfig, error) {
	rule := u.Rule
	if rule != nil {
		next := *rule
		next.AmountTiers = append([]LotteryAmountTier(nil), rule.AmountTiers...)
		if err := next.Validate(); err != nil {
			return nil, err
		}
		rule = &next
	}
	cfg, err := GetLotteryConfig()
	if err != nil {
		return nil, err
	}
	if u.Enabled != nil {
		cfg.Enabled = *u.Enabled
	}
	if u.BroadcastEnabled != nil {
		cfg.BroadcastEnabled = *u.BroadcastEnabled
	}
	if u.AutoRedeem != nil {
		cfg.AutoRedeem = *u.AutoRedeem
	}
	if rule != nil {
		cfg.LotteryGrantRule = *rule
	}
	cfg.UpdatedAt = time.Now().Unix()
	if err := DB.Save(cfg).Error; err != nil {
		return nil, err
	}
	return cfg, nil
}

func GetLotteryWallet(userId int) (*LotteryWallet, error) {
	var wallet LotteryWallet
	err := DB.First(&wallet, userId).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return &LotteryWallet{UserId: userId}, nil
	}
	return &wallet, err
}

// SetLotteryBroadcastOff 用户自己决定中奖后要不要在群里播报，没抽过奖的也能先关。
func SetLotteryBroadcastOff(userId int, off bool) error {
	if userId <= 0 {
		return errors.New("请先登录")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if _, err := getOrCreateLotteryWallet(tx, userId); err != nil {
			return err
		}
		return tx.Model(&LotteryWallet{}).Where("user_id = ?", userId).Update("broadcast_off", off).Error
	})
}

type LotteryWalletView struct {
	UserId        int     `json:"user_id"`
	Username      string  `json:"username"`
	Tickets       int     `json:"tickets"`
	TotalDraws    int     `json:"total_draws"`
	TotalWonQuota float64 `json:"total_won_quota"`
	UpdatedAt     int64   `json:"updated_at"`
}

func LookupLotteryWallets(keyword string, page, size int) ([]LotteryWalletView, int64, error) {
	if page < 1 {
		page = 1
	}
	if size < 1 || size > 100 {
		size = 10
	}
	keyword = strings.TrimSpace(keyword)
	var total int64
	if err := lotteryWalletLookupBase(keyword).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []LotteryWalletView
	err := lotteryWalletLookupBase(keyword).
		Select(`users.id AS user_id,
			users.username AS username,
			COALESCE(lottery_wallets.tickets, 0) AS tickets,
			COALESCE(lottery_wallets.total_draws, 0) AS total_draws,
			COALESCE(lottery_wallets.total_won_quota, 0) AS total_won_quota,
			COALESCE(lottery_wallets.updated_at, 0) AS updated_at`).
		Order("tickets DESC, user_id DESC").
		Limit(size).
		Offset((page - 1) * size).
		Scan(&rows).Error
	return rows, total, err
}

func lotteryWalletLookupBase(keyword string) *gorm.DB {
	q := DB.Model(&User{}).
		Joins("LEFT JOIN lottery_wallets ON lottery_wallets.user_id = users.id")
	if keyword == "" {
		return q.Where("lottery_wallets.user_id IS NOT NULL")
	}
	like := "%" + keyword + "%"
	if id, err := strconv.Atoi(keyword); err == nil && id > 0 {
		return q.Where("users.id = ? OR users.username LIKE ?", id, like)
	}
	return q.Where("users.username LIKE ?", like)
}

func getOrCreateLotteryWallet(tx *gorm.DB, userId int) (*LotteryWallet, error) {
	var wallet LotteryWallet
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&wallet, userId).Error
	if err == nil {
		return &wallet, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	wallet = LotteryWallet{UserId: userId, UpdatedAt: time.Now().Unix()}
	if err := tx.Create(&wallet).Error; err != nil && !isLotteryUniqueErr(err) {
		return nil, err
	}
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&wallet, userId).Error; err != nil {
		return nil, err
	}
	return &wallet, nil
}

func isLotteryUniqueErr(err error) bool {
	if err == nil {
		return false
	}
	s := strings.ToLower(err.Error())
	return strings.Contains(s, "unique") || strings.Contains(s, "duplicate")
}

func lotteryQuotaToAmount(quota int) float64 {
	if common.QuotaPerUnit <= 0 {
		return 0
	}
	return float64(quota) / common.QuotaPerUnit
}

func lotteryAmountToQuota(amount float64) int {
	if amount <= 0 || common.QuotaPerUnit <= 0 {
		return 0
	}
	return int(math.Round(amount * common.QuotaPerUnit))
}

func CountLotteryPaymentGrants(userId int) (int64, error) {
	var n int64
	err := DB.Model(&LotteryTicketLog{}).
		Where("user_id = ? AND reason = ?", userId, LotteryReasonPaymentGrant).
		Count(&n).Error
	return n, err
}

func CountUserLotteryDrawsSince(userId int, since int64) (int64, error) {
	var n int64
	q := DB.Model(&LotteryDraw{}).Where("user_id = ?", userId)
	if since > 0 {
		q = q.Where("created_at >= ?", since)
	}
	return n, q.Count(&n).Error
}

func startOfTodayUnix() int64 {
	now := time.Now()
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).Unix()
}

func startOfWeekUnix() int64 {
	now := time.Now()
	loc := now.Location()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	wd := int(today.Weekday())
	if wd == 0 {
		wd = 7
	}
	return today.AddDate(0, 0, 1-wd).Unix()
}

// GrantLotteryTicketsForSuccessfulTopUp 按发放规则给一笔成功支付送次数；同一 trade_no 只发一次。
// 不看抽奖开关：关闭转盘时充值仍送次数。不改 users.quota。
// money / paymentMethod 是订单实付与支付方式，按 LotteryPaidAmountCNY 折成人民币后套规则；算出 0 次不记流水。
func GrantLotteryTicketsForSuccessfulTopUp(tx *gorm.DB, userId int, tradeNo string, money float64, paymentMethod string) error {
	if tradeNo == "" {
		return errors.New("empty trade no")
	}
	run := func(db *gorm.DB) error {
		cfg, err := getLotteryConfig(db)
		if err != nil {
			return err
		}
		n := cfg.TicketsForAmount(LotteryPaidAmountCNY(money, paymentMethod))
		if n <= 0 {
			return nil
		}
		if hours := cfg.GrantWindowHours; hours > 0 {
			n, err = lotteryTicketsAfterGrantWindow(db, userId, tradeNo, n, hours)
			if err != nil || n <= 0 {
				return err
			}
		}
		return addLotteryTickets(db, userId, n, LotteryReasonPaymentGrant, LotteryRefTopUp, tradeNo)
	}
	if tx != nil {
		return run(tx)
	}
	return DB.Transaction(run)
}

// lotteryTicketsAfterGrantWindow 扣掉防刷窗口内已经靠支付发过的次数。
// 这样窗口内支付送的合计 = 窗口内单笔应发的最高值：连续充小额只送第一笔，之后充更多只补差额。
// 先锁钱包，同一用户的并发回调排队算，不会各自按「还没发过」多发。
func lotteryTicketsAfterGrantWindow(db *gorm.DB, userId int, tradeNo string, n, hours int) (int, error) {
	if _, err := getOrCreateLotteryWallet(db, userId); err != nil {
		return 0, err
	}
	var done int64
	if err := db.Model(&LotteryTicketLog{}).
		Where("reason = ? AND ref_type = ? AND ref_id = ?", LotteryReasonPaymentGrant, LotteryRefTopUp, tradeNo).
		Count(&done).Error; err != nil {
		return 0, err
	}
	if done > 0 {
		return 0, nil // 同一笔重复回调
	}
	var granted int64
	since := time.Now().Unix() - int64(hours)*3600
	if err := db.Model(&LotteryTicketLog{}).
		Where("user_id = ? AND reason = ? AND created_at > ?", userId, LotteryReasonPaymentGrant, since).
		Select("COALESCE(SUM(delta), 0)").Scan(&granted).Error; err != nil {
		return 0, err
	}
	return n - int(granted), nil
}

func AdminGrantLotteryTickets(userId, n int, refId string) error {
	if n < 1 {
		n = 1
	}
	if n > 100 {
		n = 100
	}
	if refId == "" {
		refId = fmt.Sprintf("%d-%d", userId, time.Now().UnixNano())
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		return addLotteryTickets(tx, userId, n, LotteryReasonAdminAdjust, LotteryRefAdmin, refId)
	})
}

var lotteryShanghaiLoc = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		return time.FixedZone("CST", 8*3600)
	}
	return loc
}()

func LotteryGiftPeriod(now time.Time) string {
	return now.In(lotteryShanghaiLoc).Format("2006-01")
}

func LotteryMonthRange(now time.Time) (start, end int64) {
	t := now.In(lotteryShanghaiLoc)
	begin := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, lotteryShanghaiLoc)
	return begin.Unix(), begin.AddDate(0, 1, 0).Unix()
}

func lotteryGiftRefId(userId int, period string) string {
	return fmt.Sprintf("%d:%s", userId, period)
}

type LotteryMonthlyGift struct {
	Eligible bool   `json:"eligible"`
	Granted  bool   `json:"granted"`
	Already  bool   `json:"already"`
	Period   string `json:"period"`
	Delta    int    `json:"delta"`
	Tickets  int    `json:"tickets"`
	LogId    int    `json:"log_id"`
}

// ClaimMonthlyLotteryGift 仅供运营脚本幂等补发。禁止接到用户可调的 HTTP，避免重复领取。
func ClaimMonthlyLotteryGift(userId int) (*LotteryMonthlyGift, error) {
	return ClaimMonthlyLotteryGiftAt(userId, time.Now())
}

func ClaimMonthlyLotteryGiftAt(userId int, now time.Time) (*LotteryMonthlyGift, error) {
	if userId <= 0 {
		return nil, errors.New("invalid user")
	}
	period := LotteryGiftPeriod(now)
	start, end := LotteryMonthRange(now)
	refId := lotteryGiftRefId(userId, period)
	out := &LotteryMonthlyGift{Period: period, Delta: 1}

	existing, err := findLotteryGiftLog(userId, refId)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		out.Eligible = true
		out.Already = true
		out.LogId = existing.Id
		out.Delta = existing.Delta
		if wallet, werr := GetLotteryWallet(userId); werr == nil && wallet != nil {
			out.Tickets = wallet.Tickets
		}
		return out, nil
	}

	eligible, err := userEligibleForMonthlyLotteryGift(userId, start, end)
	if err != nil {
		return nil, err
	}
	if !eligible {
		return out, nil
	}

	if err := grantLotteryGiftTickets(userId, 1, period); err != nil {
		return nil, err
	}

	granted, err := findLotteryGiftLog(userId, refId)
	if err != nil {
		return nil, err
	}
	out.Eligible = true
	if granted != nil {
		out.Granted = true
		out.Already = false
		out.LogId = granted.Id
		out.Delta = granted.Delta
	}
	if wallet, werr := GetLotteryWallet(userId); werr == nil && wallet != nil {
		out.Tickets = wallet.Tickets
	}
	return out, nil
}

func findLotteryGiftLog(userId int, refId string) (*LotteryTicketLog, error) {
	var row LotteryTicketLog
	err := DB.Where("user_id = ? AND reason = ? AND ref_type = ? AND ref_id = ?",
		userId, LotteryReasonMonthlyGift, LotteryRefGift, refId).
		First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func userEligibleForMonthlyLotteryGift(userId int, start, end int64) (bool, error) {
	paid, err := userHasSuccessfulTopUpBetween(userId, start, end)
	if err != nil || paid {
		return paid, err
	}
	return userHasConsumeBetween(userId, start, end)
}

func userHasSuccessfulTopUpBetween(userId int, start, end int64) (bool, error) {
	var row TopUp
	err := DB.Select("id").
		Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
		Where("(CASE WHEN complete_time > 0 THEN complete_time ELSE create_time END) >= ? AND (CASE WHEN complete_time > 0 THEN complete_time ELSE create_time END) < ?", start, end).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return err == nil, err
}

func userHasConsumeBetween(userId int, start, end int64) (bool, error) {
	logDB := LOG_DB
	if logDB == nil {
		logDB = DB
	}
	var row Log
	err := logDB.Select("id").
		Where("user_id = ? AND type = ? AND quota > 0 AND created_at >= ? AND created_at < ?",
			userId, LogTypeConsume, start, end).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return err == nil, err
}

func addLotteryTickets(tx *gorm.DB, userId, n int, reason, refType, refId string) error {
	if n == 0 || refId == "" {
		return nil
	}
	var exists LotteryTicketLog
	err := tx.Where("reason = ? AND ref_type = ? AND ref_id = ?", reason, refType, refId).First(&exists).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	wallet, err := getOrCreateLotteryWallet(tx, userId)
	if err != nil {
		return err
	}
	now := time.Now().Unix()
	wallet.Tickets += n
	wallet.UpdatedAt = now
	if err := tx.Save(wallet).Error; err != nil {
		return err
	}
	log := LotteryTicketLog{
		UserId:       userId,
		Delta:        n,
		Reason:       reason,
		RefType:      refType,
		RefId:        refId,
		BalanceAfter: wallet.Tickets,
		CreatedAt:    now,
	}
	if err := tx.Create(&log).Error; err != nil {
		if isLotteryUniqueErr(err) {
			return nil
		}
		return err
	}
	return nil
}

// claimLotteryTicket 原子扣 1 次：WHERE tickets>=1。SQLite 无行锁时靠 RowsAffected 防并发超抽。
func claimLotteryTicket(tx *gorm.DB, userId int) (*LotteryWallet, error) {
	wallet, err := getOrCreateLotteryWallet(tx, userId)
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	res := tx.Model(&LotteryWallet{}).
		Where("user_id = ? AND tickets >= 1", userId).
		Updates(map[string]interface{}{
			"tickets":     gorm.Expr("tickets - ?", 1),
			"total_draws": gorm.Expr("total_draws + ?", 1),
			"updated_at":  now,
		})
	if res.Error != nil {
		return nil, res.Error
	}
	if res.RowsAffected != 1 {
		return nil, ErrLotteryNoTickets
	}
	if err := tx.Where("user_id = ?", userId).First(wallet).Error; err != nil {
		return nil, err
	}
	return wallet, nil
}

func logLotteryTicketConsume(tx *gorm.DB, wallet *LotteryWallet, drawId int) error {
	return tx.Create(&LotteryTicketLog{
		UserId:       wallet.UserId,
		Delta:        -1,
		Reason:       LotteryReasonDrawConsume,
		RefType:      LotteryRefDraw,
		RefId:        fmt.Sprintf("%d", drawId),
		BalanceAfter: wallet.Tickets,
		CreatedAt:    time.Now().Unix(),
	}).Error
}

func returnLotteryTicket(tx *gorm.DB, wallet *LotteryWallet, drawId int) error {
	now := time.Now().Unix()
	wallet.Tickets += 1
	wallet.UpdatedAt = now
	if err := tx.Save(wallet).Error; err != nil {
		return err
	}
	log := LotteryTicketLog{
		UserId:       wallet.UserId,
		Delta:        1,
		Reason:       LotteryReasonPrizeReturn,
		RefType:      LotteryRefDraw,
		RefId:        fmt.Sprintf("%d", drawId),
		BalanceAfter: wallet.Tickets,
		CreatedAt:    now,
	}
	return tx.Create(&log).Error
}
