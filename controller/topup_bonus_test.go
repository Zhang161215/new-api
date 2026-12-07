package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
)

func TestTopUpBonusQuota(t *testing.T) {
	oldQuotaPerUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500000
	ps := operation_setting.GetPaymentSetting()
	oldBonus := ps.AmountBonus
	t.Cleanup(func() {
		common.QuotaPerUnit = oldQuotaPerUnit
		ps.AmountBonus = oldBonus
	})

	ps.AmountBonus = map[int]float64{}
	assert.Equal(t, 0, topUpBonusQuota(100))

	ps.AmountBonus = map[int]float64{1: 1, 100: 2.5, 500: 5}
	assert.Equal(t, 5000, topUpBonusQuota(1))       // $1 × 1% = $0.01
	assert.Equal(t, 250000, topUpBonusQuota(50))    // $50 × 1% = $0.5
	assert.Equal(t, 1250000, topUpBonusQuota(100))  // $100 × 2.5% = $2.5
	assert.Equal(t, 12500000, topUpBonusQuota(500)) // $500 × 5% = $25
	assert.Equal(t, 0, topUpBonusQuota(0))
	assert.Equal(t, 0, topUpBonusQuota(-10))

	// 向下取整，不多送
	common.QuotaPerUnit = 3
	ps.AmountBonus = map[int]float64{1: 10}
	assert.Equal(t, 0, topUpBonusQuota(1))  // 3 × 10% = 0.3 → 0
	assert.Equal(t, 3, topUpBonusQuota(11)) // 33 × 10% = 3.3 → 3
}
