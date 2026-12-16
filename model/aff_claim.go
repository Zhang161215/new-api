package model

import (
	"fmt"
	"strconv"

	"github.com/QuantumNous/new-api/common"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 本站：邀请奖励领取门槛（老板 12-16 定）。
// 邀请人累计消费（users.used_quota）满 AffiliateRebateClaimMinUsedUSD 才能把邀请奖励转入余额；
// 门槛上线前已经到账的奖励记在 users.aff_legacy_quota，不受门槛限制（只限制上线后新产生的）。
// aff_legacy_quota 是惰性上限：有效值 = min(aff_legacy_quota, aff_quota)，撤销返利扣 aff_quota 时不用同步改它。

const affClaimLegacySnapshotKey = "aff_claim_legacy_snapshot_v1"

// AffClaimMinUsedQuota 领取门槛（quota 单位），0 表示不限制。
func AffClaimMinUsedQuota() int {
	v := common.AffiliateRebateClaimMinUsedUSD
	if v <= 0 {
		return 0
	}
	return int(decimal.NewFromFloat(v).Mul(decimal.NewFromFloat(common.QuotaPerUnit)).IntPart())
}

// AffClaimableQuota 现在能转入余额的邀请奖励：达到门槛（或门槛关闭）是全部 aff_quota，否则只有上线前已到账的部分。
func AffClaimableQuota(affQuota, legacyQuota, usedQuota int) int {
	if affQuota <= 0 {
		return 0
	}
	if threshold := AffClaimMinUsedQuota(); threshold <= 0 || usedQuota >= threshold {
		return affQuota
	}
	return max(0, min(legacyQuota, affQuota))
}

// affLegacyAfterTransfer 转出 moved 之后剩下的存量奖励：先用存量，用完为止。
func affLegacyAfterTransfer(affQuota, legacyQuota, moved int) int {
	return max(0, min(legacyQuota, affQuota)-moved)
}

func formatAffUSD(quota int) string {
	return fmt.Sprintf("$%.2f", float64(quota)/common.QuotaPerUnit)
}

// affClaimLockedError 有奖励但一分都不能领。
func affClaimLockedError(usedQuota int) error {
	return common.NewMessage("累计消费满 {{min}} 后才能领取邀请奖励（当前已消费 {{used}}）", map[string]any{
		"min":  formatAffUSD(AffClaimMinUsedQuota()),
		"used": formatAffUSD(usedQuota),
	})
}

// affClaimPartialError 想领的超过了门槛前已到账的部分。
func affClaimPartialError(claimable int) error {
	return common.NewMessage("当前最多可领取 {{amount}}，其余奖励需累计消费满 {{min}} 后才能领取", map[string]any{
		"amount": formatAffUSD(claimable),
		"min":    formatAffUSD(AffClaimMinUsedQuota()),
	})
}

// initAffClaimLegacySnapshot 领取门槛第一次上线时，把每人当时已到账的奖励记为存量。
// 同一事务里先抢占标记行，抢到才拍快照：只跑一次，多实例同时启动也只拍一次；回滚再发版也不会重拍。
func initAffClaimLegacySnapshot() error {
	return DB.Transaction(func(tx *gorm.DB) error {
		res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&Option{
			Key:   affClaimLegacySnapshotKey,
			Value: strconv.FormatInt(common.GetTimestamp(), 10),
		})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return nil
		}
		snap := tx.Model(&User{}).Where("aff_quota > 0").Update("aff_legacy_quota", gorm.Expr("aff_quota"))
		if snap.Error != nil {
			return snap.Error
		}
		common.SysLog(fmt.Sprintf("affiliate claim threshold: legacy reward snapshot taken for %d users", snap.RowsAffected))
		return nil
	})
}
