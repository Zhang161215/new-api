package model

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 本站：真实充值余额（users.recharged_quota）的记账规则。
//
// 可用充值余额 = min(recharged_quota, quota)。规则只有三条：
//  1. 扣费、预扣、退款都不改 recharged_quota（扣费时压低会让预扣退款、任务失败退款永久吃掉真实充值）；
//  2. 加赠送额度（兑换码、抽奖、签到、返利转入、管理员调高、满赠）之前，先把 recharged_quota 压到当前余额；
//  3. 真实充值按到账的基础额度（不含满赠）加上去；余额付税费扣掉、驳回退税加回。
//
// 每笔充值单是否已计入，记在 top_up_recharged_credits（一单一行）。新代码到账时同事务写入；
// 旧版本容器（灰度切流前、回滚期间）完成的单没有这行，由 SyncTopUpRechargedQuota 每分钟补记。
// 首次上线时历史充值单全都没有这行，补记任务第一次跑就是历史回填。

const (
	topUpRechargedCreditSourceLive = "live" // 到账时同事务计入
	topUpRechargedCreditSourceSync = "sync" // 补记任务计入
	// 旧版回填（invoice_recharged_quota_backfilled_v1）已经算过的单，只登记不再加
	topUpRechargedCreditSourceLegacy = "legacy"

	legacyRechargedBackfillKey = "invoice_recharged_quota_backfilled_v1"
	rechargedCreditInitKey     = "invoice_recharged_credit_v2_initialized"

	// 旧版本容器完成订单后才写日志（线下补单「未加额度」靠日志判断），留 60 秒再补记
	topUpRechargedSyncDelaySeconds = 60
)

// TopUpRechargedCredit 记录一笔充值单已经计入 recharged_quota（Quota 是计入的额度，可能为 0）。
type TopUpRechargedCredit struct {
	TopUpId   int    `json:"top_up_id" gorm:"primaryKey;autoIncrement:false"`
	UserId    int    `json:"user_id" gorm:"index"`
	Quota     int64  `json:"quota" gorm:"type:bigint;default:0"`
	Source    string `json:"source" gorm:"type:varchar(16)"`
	CreatedAt int64  `json:"created_at" gorm:"type:bigint"`
}

// markTopUpRechargedCreditTx 登记充值单已计入；返回 false 表示之前已登记过（不要重复加）。
func markTopUpRechargedCreditTx(tx *gorm.DB, topUpId int, userId int, quota int64, source string) (bool, error) {
	if topUpId <= 0 {
		return true, nil
	}
	rec := TopUpRechargedCredit{
		TopUpId:   topUpId,
		UserId:    userId,
		Quota:     quota,
		Source:    source,
		CreatedAt: common.GetTimestamp(),
	}
	res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rec)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected == 1, nil
}

// clampRechargedQuotaBeforeGiftTx 在加赠送额度之前调用：把 recharged_quota 压到当前余额以内。
// 只改一列，MySQL/PostgreSQL/SQLite 语义一致。
func clampRechargedQuotaBeforeGiftTx(tx *gorm.DB, userId int) error {
	return tx.Model(&User{}).
		Where("id = ? AND recharged_quota > quota", userId).
		Update("recharged_quota", gorm.Expr("CASE WHEN quota > 0 THEN quota ELSE 0 END")).Error
}

// ClampRechargedQuotaBeforeGift 是不在事务里时的版本（签到 SQLite 分支等）。
func ClampRechargedQuotaBeforeGift(userId int) error {
	return clampRechargedQuotaBeforeGiftTx(DB, userId)
}

// topUpPaidBaseQuota 算一笔成功充值单的真实付费基础额度（不含满赠 bonus），口径和到账时一致。
// 余额支付、订阅占位单（Amount=0）、线下只补单未加额度的，返回 0。
func topUpPaidBaseQuota(t *TopUp) int64 {
	if t == nil || t.Status != common.TopUpStatusSuccess || t.Amount <= 0 {
		return 0
	}
	pm := strings.ToLower(strings.TrimSpace(t.PaymentMethod))
	pp := strings.ToLower(strings.TrimSpace(t.PaymentProvider))
	if pm == PaymentMethodBalance {
		return 0
	}
	quotaPerUnit := common.QuotaPerUnit
	if quotaPerUnit <= 0 {
		quotaPerUnit = 500000
	}
	dQPU := decimal.NewFromFloat(quotaPerUnit)
	var base int64
	switch {
	case pp == PaymentProviderStripe || pm == PaymentMethodStripe:
		base = decimal.NewFromFloat(t.Money).Mul(dQPU).IntPart()
	case pp == PaymentProviderCreem || pm == PaymentMethodCreem:
		base = t.Amount
	case pm == "offline" || strings.HasPrefix(strings.ToUpper(t.TradeNo), "OFF"):
		// 管理员线下补单：没加额度的单（日志里有「未加额度」）不算
		if offlineTopUpUncredited(t) {
			return 0
		}
		base = decimal.NewFromFloat(t.Money).Mul(dQPU).IntPart()
	default:
		// 易支付 / Waffo / WaffoPancake / 手动补单：Amount * QuotaPerUnit，不含 BonusQuota
		base = decimal.NewFromInt(t.Amount).Mul(dQPU).IntPart()
	}
	if base < 0 {
		return 0
	}
	return base
}

func offlineTopUpUncredited(t *TopUp) bool {
	if t.TradeNo == "" {
		return false
	}
	logDB := LOG_DB
	if logDB == nil {
		logDB = DB
	}
	var cnt int64
	_ = logDB.Model(&Log{}).
		Where("user_id = ? AND type = ? AND content LIKE ? AND content LIKE ?", t.UserId, LogTypeTopup, "%未加额度%", "%"+t.TradeNo+"%").
		Count(&cnt).Error
	return cnt > 0
}

// initRechargedCreditsFromLegacyBackfill：跑过旧版一次性回填的库（本地测试库），
// 把当时已有的成功充值单登记为已计入，避免补记任务再加一遍。线上没跑过旧版回填，直接跳过。
func initRechargedCreditsFromLegacyBackfill() error {
	var done Option
	if err := DB.Where(&Option{Key: rechargedCreditInitKey}).First(&done).Error; err == nil && done.Value == "true" {
		return nil
	}
	var legacy Option
	if err := DB.Where(&Option{Key: legacyRechargedBackfillKey}).First(&legacy).Error; err == nil && legacy.Value == "true" {
		var ids []struct {
			Id     int
			UserId int
		}
		if err := DB.Model(&TopUp{}).Select("id, user_id").
			Where("status = ?", common.TopUpStatusSuccess).
			Where("NOT EXISTS (SELECT 1 FROM top_up_recharged_credits c WHERE c.top_up_id = top_ups.id)").
			Find(&ids).Error; err != nil {
			return err
		}
		now := common.GetTimestamp()
		recs := make([]TopUpRechargedCredit, 0, len(ids))
		for _, r := range ids {
			recs = append(recs, TopUpRechargedCredit{TopUpId: r.Id, UserId: r.UserId, Source: topUpRechargedCreditSourceLegacy, CreatedAt: now})
		}
		if len(recs) > 0 {
			if err := DB.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(recs, 200).Error; err != nil {
				return err
			}
		}
	}
	opt := Option{Key: rechargedCreditInitKey, Value: "true"}
	return DB.Assign(Option{Value: "true"}).FirstOrCreate(&opt, Option{Key: rechargedCreditInitKey}).Error
}

// SyncTopUpRechargedQuota 把还没登记的成功充值单计入 recharged_quota，返回本次处理的单数。
// 首次上线即历史回填（按 A2 闭式：可用充值余额 = min(历史真实充值合计, 当前余额)）；
// 之后只会遇到旧版本容器完成的单。每单一个小事务，先登记再加额度，多实例同时跑也只会加一次。
func SyncTopUpRechargedQuota(now int64, maxRows int) (int, error) {
	if err := initRechargedCreditsFromLegacyBackfill(); err != nil {
		return 0, err
	}
	if maxRows <= 0 {
		maxRows = 500
	}
	const batch = 200
	processed := 0
	lastId := 0
	for processed < maxRows {
		var topups []TopUp
		if err := DB.Model(&TopUp{}).
			Where("id > ? AND status = ?", lastId, common.TopUpStatusSuccess).
			Where("(CASE WHEN complete_time > 0 THEN complete_time ELSE create_time END) <= ?", now-topUpRechargedSyncDelaySeconds).
			Where("NOT EXISTS (SELECT 1 FROM top_up_recharged_credits c WHERE c.top_up_id = top_ups.id)").
			Order("id asc").Limit(batch).Find(&topups).Error; err != nil {
			return processed, err
		}
		if len(topups) == 0 {
			break
		}
		for i := range topups {
			t := &topups[i]
			lastId = t.Id
			base := topUpPaidBaseQuota(t)
			err := DB.Transaction(func(tx *gorm.DB) error {
				inserted, err := markTopUpRechargedCreditTx(tx, t.Id, t.UserId, base, topUpRechargedCreditSourceSync)
				if err != nil || !inserted || base <= 0 {
					return err
				}
				return tx.Model(&User{}).Where("id = ?", t.UserId).
					Update("recharged_quota", gorm.Expr("recharged_quota + ?", base)).Error
			})
			if err != nil {
				return processed, err
			}
			processed++
		}
		if len(topups) < batch {
			break
		}
	}
	return processed, nil
}
