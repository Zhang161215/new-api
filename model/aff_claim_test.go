package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func withAffClaimMinUsedUSD(t *testing.T, v float64) {
	t.Helper()
	prev := common.AffiliateRebateClaimMinUsedUSD
	common.AffiliateRebateClaimMinUsedUSD = v
	t.Cleanup(func() { common.AffiliateRebateClaimMinUsedUSD = prev })
}

func affClaimUser(t *testing.T, id int) User {
	t.Helper()
	var u User
	require.NoError(t, DB.First(&u, id).Error)
	return u
}

func TestAffClaimableQuota(t *testing.T) {
	withAffClaimMinUsedUSD(t, 100)
	q := int(common.QuotaPerUnit)
	require.Equal(t, 100*q, AffClaimMinUsedQuota())

	require.Equal(t, 0, AffClaimableQuota(5*q, 0, 99*q), "没到门槛、没有存量：一分都不能领")
	require.Equal(t, 2*q, AffClaimableQuota(5*q, 2*q, 99*q), "没到门槛：只能领上线前已到账的部分")
	require.Equal(t, 3*q, AffClaimableQuota(3*q, 5*q, 0), "存量被撤销扣过：按 aff_quota 封顶")
	require.Equal(t, 5*q, AffClaimableQuota(5*q, 0, 100*q), "累计消费满 $100：全部可领")
	require.Equal(t, 0, AffClaimableQuota(0, 2*q, 0))

	withAffClaimMinUsedUSD(t, 0)
	require.Equal(t, 5*q, AffClaimableQuota(5*q, 0, 0), "门槛填 0 即关闭")
}

func TestAffClaimThresholdTransfers(t *testing.T) {
	setupAffInviteTables(t)
	withAffClaimMinUsedUSD(t, 100)
	q := int(common.QuotaPerUnit)

	u := newAffTestUser(t, "claim", "clm1", 0, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", u.Id).Updates(map[string]any{
		"aff_quota": 5 * q, "aff_legacy_quota": 2 * q, "used_quota": 10 * q, "quota": 0,
	}).Error)

	// 钱包页按金额划转：超过存量被拦，提示最多能领多少
	fresh := affClaimUser(t, u.Id)
	err := fresh.TransferAffQuotaToQuota(3 * q)
	require.Error(t, err)
	require.Contains(t, err.Error(), "最多可领取 $2.00")

	// 存量以内可以领，存量同步扣减
	fresh = affClaimUser(t, u.Id)
	require.NoError(t, fresh.TransferAffQuotaToQuota(1*q))
	got := affClaimUser(t, u.Id)
	require.Equal(t, 4*q, got.AffQuota)
	require.Equal(t, 1*q, got.AffLegacyQuota)
	require.Equal(t, 1*q, got.Quota)

	// 邀请页一键全转：只转剩下的存量
	moved, err := TransferAllAffQuotaToQuota(u.Id)
	require.NoError(t, err)
	require.Equal(t, 1*q, moved)
	got = affClaimUser(t, u.Id)
	require.Equal(t, 3*q, got.AffQuota, "上线后新产生的奖励留着，达标后再领")
	require.Zero(t, got.AffLegacyQuota)
	require.Equal(t, 2*q, got.Quota)

	// 存量用完：两条路径都提示门槛
	_, err = TransferAllAffQuotaToQuota(u.Id)
	require.Error(t, err)
	require.Contains(t, err.Error(), "累计消费满 $100.00 后才能领取邀请奖励（当前已消费 $10.00）")
	fresh = affClaimUser(t, u.Id)
	err = fresh.TransferAffQuotaToQuota(1 * q)
	require.Error(t, err)
	require.Contains(t, err.Error(), "累计消费满 $100.00")

	// 累计消费满 $100 后全部可领
	require.NoError(t, DB.Model(&User{}).Where("id = ?", u.Id).Update("used_quota", 100*q).Error)
	moved, err = TransferAllAffQuotaToQuota(u.Id)
	require.NoError(t, err)
	require.Equal(t, 3*q, moved)
	got = affClaimUser(t, u.Id)
	require.Zero(t, got.AffQuota)
	require.Equal(t, 5*q, got.Quota)
}

func TestAffClaimLegacySnapshotRunsOnce(t *testing.T) {
	setupAffInviteTables(t)
	require.NoError(t, DB.AutoMigrate(&Option{}))
	DB.Where("key = ?", affClaimLegacySnapshotKey).Delete(&Option{})
	t.Cleanup(func() { DB.Where("key = ?", affClaimLegacySnapshotKey).Delete(&Option{}) })
	q := int(common.QuotaPerUnit)

	a := newAffTestUser(t, "snap-a", "snpa", 0, 0)
	b := newAffTestUser(t, "snap-b", "snpb", 0, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", a.Id).Update("aff_quota", 7*q).Error)

	require.NoError(t, initAffClaimLegacySnapshot())
	require.Equal(t, 7*q, affClaimUser(t, a.Id).AffLegacyQuota, "上线时已到账的奖励记为存量")
	require.Zero(t, affClaimUser(t, b.Id).AffLegacyQuota)

	// 之后新到账的奖励不是存量；再次启动（含回滚后重新发版）不会重拍
	require.NoError(t, DB.Model(&User{}).Where("id = ?", b.Id).Update("aff_quota", 3*q).Error)
	require.NoError(t, initAffClaimLegacySnapshot())
	require.Zero(t, affClaimUser(t, b.Id).AffLegacyQuota)
	require.Equal(t, 7*q, affClaimUser(t, a.Id).AffLegacyQuota)
}
