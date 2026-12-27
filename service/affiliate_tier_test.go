package service

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/require"
)

func setTiers(t *testing.T, raw string) {
	t.Helper()
	_, err := model.ParseAffRebateTierConfig(raw)
	require.NoError(t, err)
	model.SetAffRebateTierConfig(raw)
	t.Cleanup(func() { model.SetAffRebateTierConfig("") })
}

func rebatePercents(t *testing.T, inviterId int) []float64 {
	t.Helper()
	var rows []model.AffRebate
	require.NoError(t, model.DB.Where("inviter_id = ?", inviterId).Order("id").Find(&rows).Error)
	out := make([]float64, 0, len(rows))
	for _, r := range rows {
		require.InDelta(t, r.TopUpMoney*r.RebatePercent/100, r.RebateMoney, 1e-9)
		out = append(out, r.RebatePercent)
	}
	return out
}

func TestAffiliateTierByInviteeTopUps(t *testing.T) {
	setupAffRebateTest(t)
	setTiers(t, `{"enabled":true,"basis":"invitees","tiers":[{"min_topup":100,"percent":3},{"min_topup":500,"percent":5}]}`)
	inviter := affUser(t, "tier-inv", "1.2.3.4", 0)
	a := affUser(t, "tier-a", "5.6.7.8", inviter.Id)
	b := affUser(t, "tier-b", "5.6.7.9", inviter.Id)
	same := affUser(t, "tier-same", "1.2.3.4", inviter.Id)

	affTopUp(t, same.Id, 9999) // 同 IP 不计，不能把等级顶上去
	affTopUp(t, a.Id, 60)      // 之前 0 → 2%
	affTopUp(t, b.Id, 40)      // 之前 60 → 2%
	affTopUp(t, a.Id, 600)     // 之前 100，刚好达到 → 3%
	affTopUp(t, b.Id, 10)      // 之前 700 → 5%

	require.Equal(t, []float64{2, 2, 2, 3, 5}, rebatePercents(t, inviter.Id))
	percent, total, err := model.AffRebatePercentFor(inviter.Id)
	require.NoError(t, err)
	require.InDelta(t, 5, percent, 1e-9)
	require.InDelta(t, 710, total, 1e-6)

	// 撤销大单后累计变少，等级回落
	var big model.AffRebate
	require.NoError(t, model.DB.Where("inviter_id = ? AND top_up_money = ?", inviter.Id, 600).First(&big).Error)
	require.NoError(t, model.RevokeAffRebateById(big.Id, 1, "refund"))
	percent, total, err = model.AffRebatePercentFor(inviter.Id)
	require.NoError(t, err)
	require.InDelta(t, 3, percent, 1e-9)
	require.InDelta(t, 110, total, 1e-6)

	stats, err := model.ListAffInviterStats()
	require.NoError(t, err)
	require.Len(t, stats, 1)
	require.Equal(t, "tier-inv", stats[0].Username)
	require.EqualValues(t, 2, stats[0].InviteeCount)
	require.InDelta(t, 110, stats[0].InviteeTopUp, 1e-6)
}

func TestAffiliateTierBySelfTopUps(t *testing.T) {
	setupAffRebateTest(t)
	setTiers(t, `{"enabled":true,"basis":"self","tiers":[{"min_topup":100,"percent":4}]}`)
	inviter := affUser(t, "self-inv", "1.2.3.4", 0)
	ee := affUser(t, "self-ee", "5.6.7.8", inviter.Id)
	// 买订阅留下的记录（amount=0）和没付成功的都不算
	require.NoError(t, model.DB.Create(&model.TopUp{UserId: inviter.Id, Amount: 0, Money: 500, TradeNo: "sub-1", Status: common.TopUpStatusSuccess}).Error)
	require.NoError(t, model.DB.Create(&model.TopUp{UserId: inviter.Id, Amount: 500, Money: 500, TradeNo: "pend-1", Status: common.TopUpStatusPending}).Error)
	affTopUp(t, ee.Id, 300)
	affTopUp(t, inviter.Id, 100)
	affTopUp(t, ee.Id, 300)
	require.Equal(t, []float64{2, 4}, rebatePercents(t, inviter.Id))
}

func TestAffiliateTierDisabledOrLowerKeepsBase(t *testing.T) {
	setupAffRebateTest(t)
	inviter := affUser(t, "off-inv", "1.2.3.4", 0)
	ee := affUser(t, "off-ee", "5.6.7.8", inviter.Id)
	setTiers(t, `{"enabled":false,"basis":"invitees","tiers":[{"min_topup":1,"percent":50}]}`)
	affTopUp(t, ee.Id, 100)
	affTopUp(t, ee.Id, 100)
	// 基础比例后来调得比某一档还高时，不能反而降下来
	common.AffiliateRebatePercent = 8
	setTiers(t, `{"enabled":true,"tiers":[{"min_topup":1,"percent":5}]}`)
	affTopUp(t, ee.Id, 100)
	require.Equal(t, []float64{2, 2, 8}, rebatePercents(t, inviter.Id))
}

func TestParseAffRebateTierConfigRejects(t *testing.T) {
	for _, raw := range []string{
		`not json`,
		`{"enabled":true,"tiers":[]}`,
		`{"basis":"other"}`,
		`{"tiers":[{"min_topup":0,"percent":3}]}`,
		`{"tiers":[{"min_topup":10,"percent":0}]}`,
		`{"tiers":[{"min_topup":10,"percent":101}]}`,
		`{"tiers":[{"min_topup":10,"percent":3},{"min_topup":10,"percent":4}]}`,
		`{"tiers":[{"min_topup":10,"percent":3},{"min_topup":20,"percent":3}]}`,
	} {
		_, err := model.ParseAffRebateTierConfig(raw)
		require.Error(t, err, raw)
	}
	model.SetAffRebateTierConfig("not json")
	require.False(t, model.GetAffRebateTierConfig().Enabled)
	model.SetAffRebateTierConfig("")
}
