package model

import (
	"fmt"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/require"
)

func TestCalcInvoiceTaxFeeMinTaxFee(t *testing.T) {
	prevQPU, prevPrice := common.QuotaPerUnit, operation_setting.Price
	common.QuotaPerUnit, operation_setting.Price = 500000, 1.0
	defer func() { common.QuotaPerUnit, operation_setting.Price = prevQPU, prevPrice }()

	cases := []struct {
		name         string
		order, rate  float64
		minFee       float64
		wantFee      float64
		wantPayQuota int
	}{
		{"按比例高于保底", 2000, 4, 50, 80, 40_000_000},
		{"按比例低于保底按保底收", 150, 4, 50, 50, 25_000_000},
		{"刚好等于保底", 1250, 4, 50, 50, 25_000_000},
		{"不设保底", 150, 4, 0, 6, 3_000_000},
		{"税率为 0 仍免税费", 150, 0, 50, 0, 0},
		{"保底带分", 10, 4, 12.345, 12.35, 6_175_000},
	}
	for _, c := range cases {
		fee, _, quota := CalcInvoiceTaxFee(c.order, c.rate, c.minFee)
		require.Equal(t, c.wantFee, fee, c.name)
		require.Equal(t, c.wantPayQuota, quota, c.name)
	}
}

func TestInvoiceCreateAppliesMinTaxFee(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()
	cfg := operation_setting.GetInvoiceSetting()
	cfg.MinTaxFee = 50

	user := &User{Username: "mintax_u", Password: "x", Quota: 50_000_000, RechargedQuota: 50_000_000,
		Status: common.UserStatusEnabled, Role: common.RoleCommonUser, Email: "m@example.com"}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	tp := &TopUp{UserId: user.Id, Amount: 150, Money: 150, TradeNo: "MINTAX1", PaymentMethod: "alipay",
		PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 600, CompleteTime: now - 500}
	require.NoError(t, DB.Create(tp).Error)

	// ¥150 × 4% = ¥6，低于保底 ¥50，按 ¥50 收，余额扣 $50
	app, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId: user.Id, OrderKeys: []string{fmt.Sprintf("topup:%d", tp.Id)},
		InvoiceType: InvoiceTypeNormal, TitleType: InvoiceTitleEnterprise,
		Title: "测试科技有限公司", TaxNo: "91440116799429165A", Category: "技术服务费",
		Email: "m@example.com", TaxPayMethod: InvoiceTaxPayBalance,
	})
	require.NoError(t, err)
	require.Equal(t, 50.0, app.TaxFee)
	require.Equal(t, 25_000_000, app.TaxPayQuota)

	var after User
	require.NoError(t, DB.First(&after, user.Id).Error)
	require.Equal(t, 25_000_000, after.Quota)
	require.Equal(t, 25_000_000, after.RechargedQuota)
}
