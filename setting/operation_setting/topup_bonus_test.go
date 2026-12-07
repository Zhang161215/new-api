package operation_setting

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestTopUpBonusPercent(t *testing.T) {
	old := paymentSetting.AmountBonus
	t.Cleanup(func() { paymentSetting.AmountBonus = old })

	paymentSetting.AmountBonus = map[int]float64{}
	assert.Equal(t, 0.0, TopUpBonusPercent(1000), "没配置不送")

	paymentSetting.AmountBonus = map[int]float64{100: 2, 500: 5, 1000: 0}
	cases := map[int64]float64{0: 0, 10: 0, 99: 0, 100: 2, 101: 2, 499: 2, 500: 5, 999: 5, 1000: 0, 5000: 0}
	for amount, want := range cases {
		assert.Equal(t, want, TopUpBonusPercent(amount), "amount=%d", amount)
	}

	paymentSetting.AmountBonus = map[int]float64{1: 1}
	assert.Equal(t, 1.0, TopUpBonusPercent(1))

	paymentSetting.AmountBonus = map[int]float64{10: 500}
	assert.Equal(t, TopUpBonusMaxPercent, TopUpBonusPercent(10), "超过上限按上限")

	paymentSetting.AmountBonus = map[int]float64{0: 50, -5: 50}
	assert.Equal(t, 0.0, TopUpBonusPercent(10), "门槛 0 或负数不生效")
}

func TestValidateAmountBonus(t *testing.T) {
	for _, ok := range []string{"", "{}", `{"100": 2, "500": 5}`, `{"1": 0.5}`, `{"10": 100}`} {
		assert.NoError(t, ValidateAmountBonus(ok), ok)
	}
	for _, bad := range []string{"abc", `{"100": -1}`, `{"100": 101}`, `{"0": 5}`, `{"-1": 5}`, `{"x": 5}`, `[1,2]`} {
		assert.Error(t, ValidateAmountBonus(bad), bad)
	}
}
