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

func TestAffiliateTierBySelfTopUps(t *testing.T) {
	setupAffRebateTest(t)
	setTiers(t, `{"enabled":true,"tiers":[{"min_topup":100,"percent":4}]}`)
	inviter := affUser(t, "self-inv", "1.2.3.4", 0)
	ee := affUser(t, "self-ee", "5.6.7.8", inviter.Id)
	// 买订阅留下的记录（amount=0）和没付成功的都不算
	require.NoError(t, model.DB.Create(&model.TopUp{UserId: inviter.Id, Amount: 0, Money: 500, TradeNo: "sub-1", Status: common.TopUpStatusSuccess}).Error)
	require.NoError(t, model.DB.Create(&model.TopUp{UserId: inviter.Id, Amount: 500, Money: 500, TradeNo: "pend-1", Status: common.TopUpStatusPending}).Error)
	affTopUp(t, ee.Id, 300) // 好友充再多也不升档
	affTopUp(t, ee.Id, 300)
	affTopUp(t, inviter.Id, 100)
	affTopUp(t, ee.Id, 300)
	require.Equal(t, []float64{2, 2, 4}, rebatePercents(t, inviter.Id))
}

func TestAffiliateCustomRateWins(t *testing.T) {
	setupAffRebateTest(t)
	t.Cleanup(func() { model.DB.Exec("DELETE FROM aff_custom_rates") })
	setTiers(t, `{"enabled":true,"tiers":[{"min_topup":100,"percent":4}]}`)
	inviter := affUser(t, "cus-inv", "1.2.3.4", 0)
	ee := affUser(t, "cus-ee", "5.6.7.8", inviter.Id)
	agent := affUser(t, "cus-agent", "9.9.9.9", 0) // 还没有奖励记录
	affTopUp(t, inviter.Id, 100)

	set := func(p float64) {
		require.NoError(t, model.SetAffCustomRate(&model.AffCustomRate{UserId: inviter.Id, Percent: p, Remark: "代理"}))
	}
	affTopUp(t, ee.Id, 50) // 阶梯 4%
	set(10)
	affTopUp(t, ee.Id, 50)
	set(1) // 覆盖成比阶梯低，也以手动的为准
	affTopUp(t, ee.Id, 50)
	set(0) // 不给奖励，不产生记录
	affTopUp(t, ee.Id, 50)
	removed, err := model.DeleteAffCustomRate(inviter.Id)
	require.NoError(t, err)
	require.True(t, removed)
	affTopUp(t, ee.Id, 50)
	require.Equal(t, []float64{4, 10, 1, 4}, rebatePercents(t, inviter.Id))

	require.Error(t, model.SetAffCustomRate(&model.AffCustomRate{UserId: inviter.Id, Percent: 101}))
	require.Error(t, model.SetAffCustomRate(&model.AffCustomRate{UserId: inviter.Id, Percent: -1}))
	require.Error(t, model.SetAffCustomRate(&model.AffCustomRate{UserId: 999999, Percent: 5}))

	require.NoError(t, model.SetAffCustomRate(&model.AffCustomRate{UserId: agent.Id, Percent: 8}))
	stats, err := model.ListAffInviterStats()
	require.NoError(t, err)
	require.Len(t, stats, 2)
	require.Equal(t, "cus-agent", stats[0].Username)
	require.InDelta(t, 8, *stats[0].CustomPercent, 1e-9)
	require.Equal(t, "cus-inv", stats[1].Username)
	require.Nil(t, stats[1].CustomPercent)
	require.InDelta(t, 100, stats[1].SelfTopUp, 1e-6)
	require.InDelta(t, 200, stats[1].InviteeTopUp, 1e-6)
}

func TestAffiliateTierDisabledOrLowerKeepsBase(t *testing.T) {
	setupAffRebateTest(t)
	inviter := affUser(t, "off-inv", "1.2.3.4", 0)
	ee := affUser(t, "off-ee", "5.6.7.8", inviter.Id)
	setTiers(t, `{"enabled":false,"tiers":[{"min_topup":1,"percent":50}]}`)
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
