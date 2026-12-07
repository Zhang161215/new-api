package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 本站：充值赠送。订单上记的 bonus_quota 要和充值额度一起到账，且只到账一次。
func TestRechargeEpayCreditsBonusQuotaOnce(t *testing.T) {
	truncateTables(t)

	oldQuotaPerUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500000
	t.Cleanup(func() { common.QuotaPerUnit = oldQuotaPerUnit })

	user := insertUserForPaymentGuardTest(t, 601, 0)
	order := createEpayTestOrder(t, user.Id, "EPAYTESTBONUS", PaymentProviderEpay, common.TopUpStatusPending)
	require.NoError(t, DB.Model(&TopUp{}).Where("id = ?", order.Id).Update("bonus_quota", 20000).Error)

	alreadyDone, err := RechargeEpay(order.TradeNo, "alipay", "127.0.0.1")
	require.NoError(t, err)
	assert.False(t, alreadyDone)
	assert.Equal(t, 2*500000+20000, getUserQuotaForPaymentGuardTest(t, user.Id))

	alreadyDone, err = RechargeEpay(order.TradeNo, "alipay", "127.0.0.1")
	require.NoError(t, err)
	assert.True(t, alreadyDone)
	assert.Equal(t, 2*500000+20000, getUserQuotaForPaymentGuardTest(t, user.Id))

	var log Log
	require.NoError(t, LOG_DB.Where("user_id = ? AND type = ?", user.Id, LogTypeTopup).Order("id desc").First(&log).Error)
	assert.Contains(t, log.Content, "bonus")
}

func TestManualCompleteTopUpCreditsBonusQuota(t *testing.T) {
	truncateTables(t)

	oldQuotaPerUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500000
	t.Cleanup(func() { common.QuotaPerUnit = oldQuotaPerUnit })

	user := insertUserForPaymentGuardTest(t, 602, 0)
	order := createEpayTestOrder(t, user.Id, "EPAYTESTBONUSMANUAL", PaymentProviderEpay, common.TopUpStatusPending)
	require.NoError(t, DB.Model(&TopUp{}).Where("id = ?", order.Id).Update("bonus_quota", 5000).Error)

	require.NoError(t, ManualCompleteTopUp(order.TradeNo, "127.0.0.1"))
	assert.Equal(t, 2*500000+5000, getUserQuotaForPaymentGuardTest(t, user.Id))
	// 重复补单不再加
	require.NoError(t, ManualCompleteTopUp(order.TradeNo, "127.0.0.1"))
	assert.Equal(t, 2*500000+5000, getUserQuotaForPaymentGuardTest(t, user.Id))
}

func TestRechargeEpayWithoutBonusUnchanged(t *testing.T) {
	truncateTables(t)

	oldQuotaPerUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500000
	t.Cleanup(func() { common.QuotaPerUnit = oldQuotaPerUnit })

	user := insertUserForPaymentGuardTest(t, 603, 0)
	order := createEpayTestOrder(t, user.Id, "EPAYTESTNOBONUS", PaymentProviderEpay, common.TopUpStatusPending)
	_, err := RechargeEpay(order.TradeNo, "alipay", "127.0.0.1")
	require.NoError(t, err)
	assert.Equal(t, 2*500000, getUserQuotaForPaymentGuardTest(t, user.Id))

	var log Log
	require.NoError(t, LOG_DB.Where("user_id = ? AND type = ?", user.Id, LogTypeTopup).Order("id desc").First(&log).Error)
	assert.NotContains(t, log.Content, "bonus")
	assert.NotContains(t, log.Content, "赠送")
}
