package operation_setting

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

// InvoiceSetting 本站：开票中心配置（后台「开票管理」→「开票配置」维护）。
type InvoiceSetting struct {
	Enabled bool `json:"enabled"`
	// NormalTaxRate 增值税普通发票税费比例（百分比，例如 4 表示 4%；0 表示免税费）。
	NormalTaxRate float64 `json:"normal_tax_rate"`
	// SpecialTaxRate 增值税专用发票税费比例（百分比，例如 11 表示 11%；0 表示免税费）。
	SpecialTaxRate float64 `json:"special_tax_rate"`
	// AllowSpecial 是否支持申请增值税专用发票。
	AllowSpecial bool `json:"allow_special"`
	// AllowPersonal 增值税普通发票是否允许个人抬头（专票始终仅限企业）。
	AllowPersonal bool `json:"allow_personal"`
	// MinAmount 单次申请最低开票金额（人民币元，<=0 不限制）。
	MinAmount float64 `json:"min_amount"`
	// MinTaxFee 单次最低税费（人民币元，<=0 不设保底）：按税率算出的税费低于它时按它收；税率为 0 的票种仍免税费。
	MinTaxFee float64 `json:"min_tax_fee"`
	// EligibleDays 近多少天内已支付的订单可开票（<=0 不限天数）。
	EligibleDays int `json:"eligible_days"`
	// MaxOrdersPerApply 单次申请最多可合并的订单数。
	MaxOrdersPerApply int `json:"max_orders_per_apply"`
	// Categories 可选开票类目列表（JSON 数组）。
	Categories []string `json:"categories"`
	// AllowBalanceTaxPay 允许用账户余额抵扣税费。
	AllowBalanceTaxPay bool `json:"allow_balance_tax_pay"`
	// AllowEpayTaxPay 允许用站点已配置的易支付渠道支付税费。
	AllowEpayTaxPay bool `json:"allow_epay_tax_pay"`
	// PayExpireMinutes 待支付税费超时自动取消时间（分钟）。
	PayExpireMinutes int `json:"pay_expire_minutes"`
	// IncludeRedemptions 是否允许非抽奖兑换码计入可开票订单。
	IncludeRedemptions bool `json:"include_redemptions"`
	// IncludeUSDOrders 是否允许 Stripe/USDT 等美元支付订单按汇率折算人民币开票。
	IncludeUSDOrders bool `json:"include_usd_orders"`
	// RiskNoticeItems 进入开票中心前需勾选的风险须知条目（JSON 数组）。
	RiskNoticeItems []string `json:"risk_notice_items"`
	// NotifyAdmin 新开票申请进入审核时通知管理员。
	NotifyAdmin bool `json:"notify_admin"`
	// NotifyUser 开票完成或驳回时向接收邮箱/用户发通知。
	NotifyUser bool `json:"notify_user"`
}

var defaultInvoiceCategories = []string{
	"技术服务费",
	"软件开发服务",
	"信息系统服务费",
}

var defaultInvoiceRiskNoticeItems = []string{
	"我知悉发票内容必须与实际交易一致。",
	"我知悉开票信息有误可能导致延迟或无法开票。",
}

// 默认关闭：发版后不会直接对所有用户开放，由管理员在「开票管理」里配好税率、类目后再打开。
var invoiceSetting = InvoiceSetting{
	Enabled:            false,
	NormalTaxRate:      4,
	SpecialTaxRate:     11,
	AllowSpecial:       true,
	AllowPersonal:      true,
	MinAmount:          0,
	EligibleDays:       30,
	MaxOrdersPerApply:  100,
	Categories:         append([]string(nil), defaultInvoiceCategories...),
	AllowBalanceTaxPay: true,
	AllowEpayTaxPay:    true,
	PayExpireMinutes:   30,
	IncludeRedemptions: false,
	IncludeUSDOrders:   true,
	RiskNoticeItems:    append([]string(nil), defaultInvoiceRiskNoticeItems...),
	NotifyAdmin:        true,
	NotifyUser:         true,
}

func init() {
	config.GlobalConfig.Register("invoice_setting", &invoiceSetting)
}

func GetInvoiceSetting() *InvoiceSetting {
	return &invoiceSetting
}

// GetInvoiceSettingSnapshot 返回一份干净的配置副本，避免并发读写切片字段。
func GetInvoiceSettingSnapshot() InvoiceSetting {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()

	cp := invoiceSetting
	cp.Categories = sanitizeInvoiceStringList(invoiceSetting.Categories, defaultInvoiceCategories)
	cp.RiskNoticeItems = sanitizeInvoiceStringList(invoiceSetting.RiskNoticeItems, defaultInvoiceRiskNoticeItems)
	if cp.NormalTaxRate < 0 {
		cp.NormalTaxRate = 0
	}
	if cp.SpecialTaxRate < 0 {
		cp.SpecialTaxRate = 0
	}
	if cp.MinAmount < 0 {
		cp.MinAmount = 0
	}
	if cp.MinTaxFee < 0 {
		cp.MinTaxFee = 0
	}
	if cp.EligibleDays < 0 {
		cp.EligibleDays = 0
	}
	if cp.MaxOrdersPerApply <= 0 {
		cp.MaxOrdersPerApply = 100
	}
	if cp.PayExpireMinutes <= 0 {
		cp.PayExpireMinutes = 30
	}
	return cp
}

func sanitizeInvoiceStringList(items []string, fallback []string) []string {
	out := make([]string, 0, len(items))
	seen := make(map[string]struct{}, len(items))
	for _, raw := range items {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		out = append(out, trimmed)
	}
	if len(out) == 0 {
		return append([]string(nil), fallback...)
	}
	return out
}

// EffectiveInvoiceTaxQuotaPrice 返回「1 美元余额额度对应多少人民币」用于余额扣除税费换算。
// 优先使用站点充值定价 Price（1 USD = Price CNY），未配置时回落到 USDExchangeRate，最终兜底 1.0。
func EffectiveInvoiceTaxQuotaPrice() float64 {
	if Price > 0 {
		return Price
	}
	if USDExchangeRate > 0 {
		return USDExchangeRate
	}
	return 1.0
}

// EffectiveInvoiceUSDExchangeRate 返回美元订单折算人民币开票金额时使用的汇率。
func EffectiveInvoiceUSDExchangeRate() float64 {
	if USDExchangeRate > 0 {
		return USDExchangeRate
	}
	if Price > 0 {
		return Price
	}
	return 7.3
}
