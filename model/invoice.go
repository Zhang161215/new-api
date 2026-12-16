package model

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// 本站：开票中心数据模型与事务逻辑。
//
// 生命周期状态：
//   - pending_payment : 待支付税费（在线支付税费尚未回调完成，超时自动取消并释放订单）
//   - pending_review  : 审核中（余额已扣税费 / 在线税费已支付 / 免税费，等待管理员开具或驳回）
//   - issued          : 已开票（管理员已上传电子发票文件或填写下载链接）
//   - rejected        : 已驳回（订单自动释放可重开；余额支付的税费自动原额退回）
//   - cancelled       : 已取消（用户取消或超时取消待支付税费申请，订单自动释放）

const (
	InvoiceStatusPendingPayment = "pending_payment"
	InvoiceStatusPendingReview  = "pending_review"
	InvoiceStatusIssued         = "issued"
	InvoiceStatusRejected       = "rejected"
	InvoiceStatusCancelled      = "cancelled"
)

const (
	InvoiceTypeNormal  = "normal"  // 增值税普通发票
	InvoiceTypeSpecial = "special" // 增值税专用发票
)

const (
	InvoiceTitleEnterprise = "enterprise" // 企业
	InvoiceTitlePersonal   = "personal"   // 个人
)

const (
	InvoiceOrderTypeTopUp        = "topup"
	InvoiceOrderTypeSubscription = "subscription"
	InvoiceOrderTypeRedemption   = "redemption"
)

const (
	InvoiceTaxPayFree    = "free"
	InvoiceTaxPayBalance = "balance"
)

const (
	InvoiceTaxAttemptPending    = "pending"
	InvoiceTaxAttemptPaid       = "paid"
	InvoiceTaxAttemptSuperseded = "superseded"
	InvoiceTaxAttemptExpired    = "expired"
	InvoiceTaxAttemptLatePaid   = "late_paid"
)

const maxPendingPaymentInvoicesPerUser = 3

var (
	ErrInvoiceNotFound                   = errors.New("invoice application not found")
	ErrInvoiceOrderUnavailable           = errors.New("selected order is not eligible or already invoiced")
	ErrInvoiceStatusInvalid              = errors.New("invoice application status does not allow this action")
	ErrInvoiceInsufficientQuota          = errors.New("insufficient wallet balance for tax fee")
	ErrInvoiceInsufficientRechargedQuota = errors.New("insufficient recharged balance for tax fee")
	ErrInvoiceMinAmount                  = errors.New("invoice amount below minimum threshold")
	ErrInvoiceTooManyOrders              = errors.New("too many orders selected")
	ErrInvoiceTooManyPending             = errors.New("too many pending payment invoice applications")
	ErrInvoiceExpired                    = errors.New("invoice tax payment has expired")
	ErrInvoiceTaxAmountMismatch          = errors.New("invoice tax payment amount mismatch")
)

type InvoiceApplication struct {
	Id            int    `json:"id"`
	ApplicationNo string `json:"application_no" gorm:"type:varchar(32);uniqueIndex"`
	UserId        int    `json:"user_id" gorm:"index"`

	InvoiceType string `json:"invoice_type" gorm:"type:varchar(32);index"`
	TitleType   string `json:"title_type" gorm:"type:varchar(16)"`
	Title       string `json:"title" gorm:"type:varchar(255)"`
	TaxNo       string `json:"tax_no" gorm:"type:varchar(64);default:''"`
	RegAddress  string `json:"reg_address" gorm:"type:varchar(255);default:''"`
	RegPhone    string `json:"reg_phone" gorm:"type:varchar(64);default:''"`
	BankName    string `json:"bank_name" gorm:"type:varchar(128);default:''"`
	BankAccount string `json:"bank_account" gorm:"type:varchar(64);default:''"`
	Category    string `json:"category" gorm:"type:varchar(64)"`
	Email       string `json:"email" gorm:"type:varchar(128)"`

	Currency      string  `json:"currency" gorm:"type:varchar(16);default:'CNY'"`
	OrderCount    int     `json:"order_count"`
	OrderAmount   float64 `json:"order_amount"`
	TaxRate       float64 `json:"tax_rate"`
	TaxFee        float64 `json:"tax_fee"`
	InvoiceAmount float64 `json:"invoice_amount"`

	TaxPayMethod  string  `json:"tax_pay_method" gorm:"type:varchar(32);default:''"`
	TaxTradeNo    string  `json:"tax_trade_no" gorm:"type:varchar(64);index"`
	TaxPayUSD     float64 `json:"tax_pay_usd"`
	TaxPayQuota   int     `json:"tax_pay_quota"`
	TaxPaidAt     int64   `json:"tax_paid_at"`
	TaxPayExpires int64   `json:"tax_pay_expires_at" gorm:"column:tax_pay_expires_at;index"`
	TaxRefunded   bool   `json:"tax_refunded"`
	TaxRefundedAt int64  `json:"tax_refunded_at"`
	TaxRefundedBy int    `json:"tax_refunded_by"`
	TaxRefundNote string `json:"tax_refund_note" gorm:"type:varchar(255);default:''"`

	Status string `json:"status" gorm:"type:varchar(32);index"`

	InvoiceNo          string `json:"invoice_no" gorm:"type:varchar(64);default:''"`
	InvoiceFilePath    string `json:"-" gorm:"type:varchar(255);default:''"`
	InvoiceFileName    string `json:"invoice_file_name" gorm:"type:varchar(255);default:''"`
	InvoiceFileMime    string `json:"invoice_file_mime" gorm:"type:varchar(64);default:''"`
	InvoiceFileSize    int64  `json:"invoice_file_size"`
	InvoiceDownloadUrl string `json:"invoice_download_url" gorm:"type:varchar(512);default:''"`

	RejectReason string `json:"reject_reason" gorm:"type:varchar(500);default:''"`
	AdminNote    string `json:"admin_note,omitempty" gorm:"type:varchar(500);default:''"`
	ReviewedBy   int    `json:"reviewed_by"`
	ReviewedAt   int64  `json:"reviewed_at"`
	IssuedAt     int64  `json:"issued_at"`

	CreatedAt int64 `json:"created_at" gorm:"index"`
	UpdatedAt int64 `json:"updated_at"`
}

// InvoiceOrderItem 记录每笔申请关联的订单。
// ActiveKey 在活跃状态（pending_payment / pending_review / issued）时取 "<order_type>:<order_ref_id>"，
// 配合唯一索引在数据库层面彻底杜绝并发重复开票；驳回或取消时改写为 "released:<app_id>:<order_type>:<order_ref_id>" 释放订单。
type InvoiceOrderItem struct {
	Id             int     `json:"id"`
	ApplicationId  int     `json:"application_id" gorm:"index"`
	UserId         int     `json:"user_id" gorm:"index"`
	OrderType      string  `json:"order_type" gorm:"type:varchar(24)"`
	OrderRefId     int     `json:"order_ref_id" gorm:"index"`
	OrderNo        string  `json:"order_no" gorm:"type:varchar(128)"`
	OrderLabel     string  `json:"order_label" gorm:"type:varchar(64)"`
	OrderAmount    float64 `json:"order_amount"`
	OriginalAmount float64 `json:"original_amount"`
	OriginalCurr   string  `json:"original_currency" gorm:"type:varchar(16);default:'CNY'"`
	OrderPaidAt    int64   `json:"order_paid_at"`
	ActiveKey      string  `json:"-" gorm:"type:varchar(160);uniqueIndex"`
	CreatedAt      int64   `json:"created_at"`
}

// InvoiceTaxPaymentAttempt 记录每笔开票申请发起过的在线税费支付流水。
// 这样用户重复点击「继续支付」生成新单号后，即便最终在旧收银台标签页完成付款，
// 异步回调依然可以通过旧单号准确关联到对应申请，避免丢单。
type InvoiceTaxPaymentAttempt struct {
	Id            int     `json:"id"`
	ApplicationId int     `json:"application_id" gorm:"index"`
	UserId        int     `json:"user_id" gorm:"index"`
	TradeNo       string  `json:"trade_no" gorm:"type:varchar(64);uniqueIndex"`
	PayMethod     string  `json:"pay_method" gorm:"type:varchar(32);default:''"`
	Amount        float64 `json:"amount"`
	Status        string  `json:"status" gorm:"type:varchar(24);default:'pending';index"`
	CreatedAt     int64   `json:"created_at"`
	PaidAt        int64   `json:"paid_at"`
}

// EligibleInvoiceOrder 返回给前端勾选的可开票订单项。
type EligibleInvoiceOrder struct {
	OrderKey       string  `json:"order_key"` // "<order_type>:<order_ref_id>"
	OrderType      string  `json:"order_type"`
	OrderRefId     int     `json:"order_ref_id"`
	OrderNo        string  `json:"order_no"`
	OrderLabel     string  `json:"order_label"`
	Amount         float64 `json:"amount"`
	OriginalAmount float64 `json:"original_amount"`
	OriginalCurr   string  `json:"original_currency"`
	PaidAt         int64   `json:"paid_at"`
}

type InvoiceUserSummary struct {
	AvailableAmount float64 `json:"available_amount"`
	AvailableCount  int     `json:"available_count"`
	PendingAmount   float64 `json:"pending_amount"`
	PendingCount    int     `json:"pending_count"`
	IssuedAmount    float64 `json:"issued_amount"`
	IssuedCount     int     `json:"issued_count"`
}

type InvoiceAdminStats struct {
	PendingReviewCount   int64   `json:"pending_review_count"`
	PendingReviewAmount  float64 `json:"pending_review_amount"`
	PendingPaymentCount  int64   `json:"pending_payment_count"`
	PendingRefundCount   int64   `json:"pending_refund_count"`
	PendingRefundAmount  float64 `json:"pending_refund_amount"`
	MonthIssuedCount     int64   `json:"month_issued_count"`
	MonthIssuedAmount    float64 `json:"month_issued_amount"`
	TotalIssuedCount     int64   `json:"total_issued_count"`
	TotalIssuedAmount    float64 `json:"total_issued_amount"`
	TotalTaxFeeCollected float64 `json:"total_tax_fee_collected"`
}

type InvoiceApplicationListItem struct {
	InvoiceApplication
	Username string `json:"username,omitempty"`
	UserEmail string `json:"user_email,omitempty"`
}

type InvoiceListFilter struct {
	Status        string
	InvoiceType   string
	Keyword       string
	StartTime     int64
	EndTime       int64
	PendingRefund bool
}

type InvoiceCreateInput struct {
	UserId       int
	OrderKeys    []string
	InvoiceType  string
	TitleType    string
	Title        string
	TaxNo        string
	RegAddress   string
	RegPhone     string
	BankName     string
	BankAccount  string
	Category     string
	Email        string
	TaxPayMethod string // "balance" | "epay:<method>" | "free"
	TaxTradeNo   string // only set when TaxPayMethod is epay
}

type InvoiceIssueInput struct {
	AdminId            int
	InvoiceNo          string
	HasInvoiceNo       bool
	InvoiceFilePath    string
	InvoiceFileName    string
	InvoiceFileMime    string
	InvoiceFileSize    int64
	RemoveFile         bool
	InvoiceDownloadUrl string
	HasDownloadUrl     bool
	AdminNote          string
	HasAdminNote       bool
}

var invoiceNoLocation = time.FixedZone("CST", 8*3600)

func invoiceOrderActiveKey(orderType string, orderRefId int) string {
	return fmt.Sprintf("%s:%d", orderType, orderRefId)
}

func invoiceOrderReleasedKey(appId int, orderType string, orderRefId int) string {
	return fmt.Sprintf("released:%d:%s:%d", appId, orderType, orderRefId)
}

func roundCNY(v decimal.Decimal) float64 {
	return v.Round(2).InexactFloat64()
}

// CalcInvoiceTaxQuotaFromFee 根据已锁定的人民币税费（CNY）按当前汇率换算需扣除的美元余额与额度单位。
func CalcInvoiceTaxQuotaFromFee(taxFeeCNY float64) (taxPayUSD float64, taxPayQuota int) {
	if taxFeeCNY <= 0 {
		return 0, 0
	}
	dTax := decimal.NewFromFloat(taxFeeCNY).Round(2)
	if !dTax.IsPositive() {
		return 0, 0
	}
	pricePerUSD := operation_setting.EffectiveInvoiceTaxQuotaPrice()
	dUSD := dTax.Div(decimal.NewFromFloat(pricePerUSD)).Round(2)
	if dUSD.LessThan(decimal.NewFromFloat(0.01)) {
		dUSD = decimal.NewFromFloat(0.01)
	}
	taxPayUSD = dUSD.InexactFloat64()

	quotaPerUnit := common.QuotaPerUnit
	if quotaPerUnit <= 0 {
		quotaPerUnit = 500000
	}
	dQuota := dUSD.Mul(decimal.NewFromFloat(quotaPerUnit)).Round(0)
	taxPayQuota = int(dQuota.IntPart())
	if taxPayQuota < 1 {
		taxPayQuota = 1
	}
	return taxPayUSD, taxPayQuota
}

// CalcInvoiceTaxFee 根据订单金额（CNY）与税率（%）计算税费（CNY）和余额抵扣额度。
func CalcInvoiceTaxFee(orderAmountCNY float64, taxRatePct float64) (taxFeeCNY float64, taxPayUSD float64, taxPayQuota int) {
	if orderAmountCNY <= 0 || taxRatePct <= 0 {
		return 0, 0, 0
	}
	dOrder := decimal.NewFromFloat(orderAmountCNY)
	dRate := decimal.NewFromFloat(taxRatePct)
	dTax := dOrder.Mul(dRate).Div(decimal.NewFromInt(100)).Round(2)
	taxFeeCNY = dTax.InexactFloat64()
	if taxFeeCNY <= 0 {
		return 0, 0, 0
	}
	taxPayUSD, taxPayQuota = CalcInvoiceTaxQuotaFromFee(taxFeeCNY)
	return taxFeeCNY, taxPayUSD, taxPayQuota
}

// computeEffectiveAvailableQuotas 结合数据库、进程内未落库批量扣减与 Redis 实时缓存，
// 计算用户当前可安全扣除的总余额与真实充值余额（A2 口径：不含赠送余额）。
func computeEffectiveAvailableQuotas(user *User) (effectiveTotal int, effectiveRecharged int) {
	if user == nil {
		return 0, 0
	}
	effectiveTotal = user.Quota
	if pending := getPendingBatchUserQuotaDelta(user.Id); pending < 0 {
		effectiveTotal += pending
	}
	if common.RedisEnabled {
		if cachedQuota, err := getUserQuotaCache(user.Id); err == nil && cachedQuota < effectiveTotal {
			effectiveTotal = cachedQuota
		}
	}
	if effectiveTotal < 0 {
		effectiveTotal = 0
	}
	effectiveRecharged = user.RechargedQuota
	if effectiveRecharged < 0 {
		effectiveRecharged = 0
	}
	if effectiveRecharged > effectiveTotal {
		effectiveRecharged = effectiveTotal
	}
	return effectiveTotal, effectiveRecharged
}

// GetUserAvailableRechargedQuota 查询用户当前有效总余额与可用于支付税费的真实充值余额。
func GetUserAvailableRechargedQuota(userId int) (totalQuota int, rechargedQuota int, email string, err error) {
	var user User
	if err = DB.Select("id, quota, recharged_quota, email").Where("id = ?", userId).First(&user).Error; err != nil {
		return 0, 0, "", err
	}
	totalQuota, rechargedQuota = computeEffectiveAvailableQuotas(&user)
	return totalQuota, rechargedQuota, user.Email, nil
}

const invoiceRechargedQuotaBackfillKey = "invoice_recharged_quota_backfilled_v1"

// BackfillUserRechargedQuotaOnce 启动时一次性为历史存量用户回填 users.recharged_quota（幂等）。
// 回填遵循 A2 口径：历史常规消费优先扣赠送额度，赠送扣完后再扣真实付费充值基础额度（不含满赠 bonus）。
func BackfillUserRechargedQuotaOnce() error {
	var marker Option
	if err := DB.Where(&Option{Key: invoiceRechargedQuotaBackfillKey}).First(&marker).Error; err == nil && marker.Value == "true" {
		return nil
	}

	var users []struct {
		Id             int
		Quota          int
		UsedQuota      int
		RechargedQuota int
	}
	if err := DB.Model(&User{}).
		Select("id, quota, used_quota, recharged_quota").
		Where("quota > 0").
		Find(&users).Error; err != nil {
		return err
	}

	quotaPerUnit := common.QuotaPerUnit
	if quotaPerUnit <= 0 {
		quotaPerUnit = 500000
	}
	dQPU := decimal.NewFromFloat(quotaPerUnit)

	for _, u := range users {
		if u.RechargedQuota > 0 {
			continue
		}
		var topups []TopUp
		if err := DB.Where("user_id = ? AND status = ?", u.Id, common.TopUpStatusSuccess).Find(&topups).Error; err != nil {
			return err
		}
		var paidBase int64
		for _, t := range topups {
			if strings.EqualFold(t.PaymentMethod, PaymentMethodBalance) {
				continue
			}
			if t.Amount == 0 && strings.HasPrefix(strings.ToUpper(t.TradeNo), "SUB") {
				continue
			}
			pm := strings.ToLower(strings.TrimSpace(t.PaymentMethod))
			pp := strings.ToLower(strings.TrimSpace(t.PaymentProvider))
			var base int64
			switch {
			case pp == PaymentProviderStripe || pm == PaymentMethodStripe:
				base = decimal.NewFromFloat(t.Money).Mul(dQPU).IntPart()
			case pp == PaymentProviderCreem || pm == PaymentMethodCreem:
				base = t.Amount
			case pm == "offline":
				// 管理员补记线下单若未加额度（creditQuota=false），日志中会包含“未加额度”，不计入充值余额
				var uncredited int64
				if t.TradeNo != "" {
					_ = DB.Model(&Log{}).
						Where("user_id = ? AND type = ? AND content LIKE ? AND content LIKE ?", u.Id, LogTypeTopup, "%未加额度%", "%"+t.TradeNo+"%").
						Count(&uncredited).Error
				}
				if uncredited > 0 {
					continue
				}
				base = decimal.NewFromFloat(t.Money).Mul(dQPU).IntPart()
			default:
				// Epay / Waffo / WaffoPancake / 手动补单：真实付费基础额度为 Amount * QuotaPerUnit，不含 BonusQuota
				base = decimal.NewFromInt(t.Amount).Mul(dQPU).IntPart()
			}
			if base > 0 {
				paidBase += base
			}
		}
		if paidBase <= 0 {
			continue
		}

		// 扣除余额购买订阅消耗的额度
		var subOrders []SubscriptionOrder
		var balSubQuota int64
		if err := DB.Select("money").
			Where("user_id = ? AND status = ? AND payment_method = ?", u.Id, common.TopUpStatusSuccess, PaymentMethodBalance).
			Find(&subOrders).Error; err == nil {
			for _, s := range subOrders {
				if s.Money > 0 {
					balSubQuota += decimal.NewFromFloat(s.Money).Mul(dQPU).Ceil().IntPart()
				}
			}
		}

		// 扣除已生效且未退款的余额付税费额度
		var activeBalTaxQuota int64
		_ = DB.Model(&InvoiceApplication{}).
			Where("user_id = ? AND tax_pay_method = ? AND tax_refunded = ? AND status IN ?",
				u.Id, InvoiceTaxPayBalance, false, []string{InvoiceStatusPendingReview, InvoiceStatusIssued}).
			Select("COALESCE(SUM(tax_pay_quota), 0)").
			Scan(&activeBalTaxQuota).Error

		normalConsume := int64(u.UsedQuota) + balSubQuota
		totalInflow := int64(u.Quota) + normalConsume + activeBalTaxQuota
		giftedInflow := totalInflow - paidBase
		if giftedInflow < 0 {
			giftedInflow = 0
		}
		remainingGifted := giftedInflow - normalConsume
		if remainingGifted < 0 {
			remainingGifted = 0
		}
		recharged := int64(u.Quota) - remainingGifted
		maxPaidRemain := paidBase - activeBalTaxQuota
		if maxPaidRemain < 0 {
			maxPaidRemain = 0
		}
		if recharged > maxPaidRemain {
			recharged = maxPaidRemain
		}
		if recharged > int64(u.Quota) {
			recharged = int64(u.Quota)
		}
		if recharged <= 0 {
			continue
		}
		if err := DB.Model(&User{}).
			Where("id = ? AND recharged_quota = 0", u.Id).
			Update("recharged_quota", int(recharged)).Error; err != nil {
			return err
		}
	}

	opt := Option{Key: invoiceRechargedQuotaBackfillKey, Value: "true"}
	if err := DB.Assign(Option{Value: "true"}).FirstOrCreate(&opt, Option{Key: invoiceRechargedQuotaBackfillKey}).Error; err != nil {
		return err
	}
	return nil
}

func invoiceTopUpCurrencyAndLabel(paymentMethod string) (currency string, label string) {
	pm := strings.ToLower(strings.TrimSpace(paymentMethod))
	switch pm {
	case "alipay":
		return "CNY", "支付宝充值"
	case "wxpay", "wechat":
		return "CNY", "微信充值"
	case "qqpay":
		return "CNY", "QQ钱包充值"
	case "stripe":
		return "USD", "Stripe 充值"
	case "creem":
		return "USD", "Creem 充值"
	case "usdt":
		return "USD", "USDT 充值"
	case "offline":
		return "USD", "线下转账"
	case "waffo", "waffo_pancake":
		curr := strings.ToUpper(strings.TrimSpace(setting.WaffoCurrency))
		if curr == "" || curr == "CNY" {
			return "CNY", "在线充值"
		}
		return curr, "在线充值"
	default:
		if strings.HasPrefix(pm, "custom") {
			return "CNY", "在线充值"
		}
		return "CNY", "在线充值"
	}
}

func invoiceSubscriptionLabel(paymentMethod string) string {
	pm := strings.ToLower(strings.TrimSpace(paymentMethod))
	switch pm {
	case "alipay":
		return "订阅购买（支付宝）"
	case "wxpay", "wechat":
		return "订阅购买（微信）"
	case "stripe":
		return "订阅购买（Stripe）"
	case "creem":
		return "订阅购买（Creem）"
	default:
		return "订阅购买"
	}
}

func invoiceOrderAmountCNY(rawAmount float64, currency string) (float64, bool) {
	if rawAmount <= 0 || math.IsNaN(rawAmount) || math.IsInf(rawAmount, 0) {
		return 0, false
	}
	switch strings.ToUpper(strings.TrimSpace(currency)) {
	case "", "CNY":
		return roundCNY(decimal.NewFromFloat(rawAmount)), true
	case "USD":
		rate := operation_setting.EffectiveInvoiceUSDExchangeRate()
		return roundCNY(decimal.NewFromFloat(rawAmount).Mul(decimal.NewFromFloat(rate))), true
	default:
		return 0, false
	}
}

func isNonInvoiceableRedemptionOrderName(name string) bool {
	lower := strings.ToLower(strings.TrimSpace(name))
	for _, kw := range []string{"lottery", "test", "gift", "bonus", "promo", "free", "trial", "checkin", "giveaway"} {
		if strings.Contains(lower, kw) {
			return true
		}
	}
	for _, kw := range []string{"抽奖", "测试", "赠送", "福利", "补偿", "体验", "活动", "签到", "白嫖"} {
		if strings.Contains(name, kw) {
			return true
		}
	}
	return false
}

// ListEligibleInvoiceOrders 查询用户当前所有可开票订单（未处于活跃开票申请中、在有效天数窗口内）。
func ListEligibleInvoiceOrders(userId int) ([]EligibleInvoiceOrder, error) {
	return listEligibleInvoiceOrdersTx(DB, userId)
}

func listEligibleInvoiceOrdersTx(tx *gorm.DB, userId int) ([]EligibleInvoiceOrder, error) {
	cfg := operation_setting.GetInvoiceSettingSnapshot()
	var cutoff int64
	if cfg.EligibleDays > 0 {
		cutoff = time.Now().Add(-time.Duration(cfg.EligibleDays) * 24 * time.Hour).Unix()
	}

	// 1. 取出当前用户已占用的活跃订单 key（非 released: 开头）
	var activeItems []InvoiceOrderItem
	if err := tx.Select("active_key").
		Where("user_id = ? AND active_key NOT LIKE ?", userId, "released:%").
		Find(&activeItems).Error; err != nil {
		return nil, err
	}
	locked := make(map[string]struct{}, len(activeItems))
	for _, item := range activeItems {
		locked[item.ActiveKey] = struct{}{}
	}

	orders := make([]EligibleInvoiceOrder, 0)

	// 2. 已支付成功的 TopUp 订单（在线充值 / 线下入账；不含余额支付）
	var topups []TopUp
	topupQuery := tx.Where("user_id = ? AND status = ? AND money > 0", userId, common.TopUpStatusSuccess)
	if cutoff > 0 {
		topupQuery = topupQuery.Where("(complete_time >= ? OR (complete_time = 0 AND create_time >= ?))", cutoff, cutoff)
	}
	if err := topupQuery.Order("id desc").Limit(2000).Find(&topups).Error; err != nil {
		return nil, err
	}
	seenTradeNo := make(map[string]struct{}, len(topups))
	for _, t := range topups {
		if strings.EqualFold(t.PaymentMethod, PaymentMethodBalance) {
			continue
		}
		if t.TradeNo != "" {
			seenTradeNo[t.TradeNo] = struct{}{}
		}
		key := invoiceOrderActiveKey(InvoiceOrderTypeTopUp, t.Id)
		if _, exists := locked[key]; exists {
			continue
		}
		curr, label := invoiceTopUpCurrencyAndLabel(t.PaymentMethod)
		if curr == "USD" && !cfg.IncludeUSDOrders {
			continue
		}
		cnyAmount, ok := invoiceOrderAmountCNY(t.Money, curr)
		if !ok || cnyAmount <= 0 {
			continue
		}
		if t.Amount == 0 && strings.HasPrefix(t.TradeNo, "SUB") {
			label = invoiceSubscriptionLabel(t.PaymentMethod)
		}
		paidAt := t.CompleteTime
		if paidAt == 0 {
			paidAt = t.CreateTime
		}
		orders = append(orders, EligibleInvoiceOrder{
			OrderKey:       key,
			OrderType:      InvoiceOrderTypeTopUp,
			OrderRefId:     t.Id,
			OrderNo:        t.TradeNo,
			OrderLabel:     label,
			Amount:         cnyAmount,
			OriginalAmount: roundCNY(decimal.NewFromFloat(t.Money)),
			OriginalCurr:   curr,
			PaidAt:         paidAt,
		})
	}

	// 3. 已支付成功的订阅直付订单（排除 balance 余额抵扣订单，避免与钱包充值重复开票；也排除已出现在 top_ups 里的同单号）
	var subOrders []SubscriptionOrder
	subQuery := tx.Where("user_id = ? AND status = ? AND money > 0 AND payment_method <> ?", userId, common.TopUpStatusSuccess, PaymentMethodBalance)
	if cutoff > 0 {
		subQuery = subQuery.Where("(complete_time >= ? OR (complete_time = 0 AND create_time >= ?))", cutoff, cutoff)
	}
	if err := subQuery.Order("id desc").Limit(2000).Find(&subOrders).Error; err != nil {
		return nil, err
	}
	for _, s := range subOrders {
		if s.TradeNo != "" {
			if _, dup := seenTradeNo[s.TradeNo]; dup {
				continue
			}
		}
		key := invoiceOrderActiveKey(InvoiceOrderTypeSubscription, s.Id)
		if _, exists := locked[key]; exists {
			continue
		}
		curr, _ := invoiceTopUpCurrencyAndLabel(s.PaymentMethod)
		if curr == "USD" && !cfg.IncludeUSDOrders {
			continue
		}
		cnyAmount, ok := invoiceOrderAmountCNY(s.Money, curr)
		if !ok || cnyAmount <= 0 {
			continue
		}
		paidAt := s.CompleteTime
		if paidAt == 0 {
			paidAt = s.CreateTime
		}
		orders = append(orders, EligibleInvoiceOrder{
			OrderKey:       key,
			OrderType:      InvoiceOrderTypeSubscription,
			OrderRefId:     s.Id,
			OrderNo:        s.TradeNo,
			OrderLabel:     invoiceSubscriptionLabel(s.PaymentMethod),
			Amount:         cnyAmount,
			OriginalAmount: roundCNY(decimal.NewFromFloat(s.Money)),
			OriginalCurr:   curr,
			PaidAt:         paidAt,
		})
	}

	// 4. 可选：已兑换的兑换码（默认关闭；开启时自动跳过抽奖兑换码防刷票）
	if cfg.IncludeRedemptions {
		var redemptions []Redemption
		rdmQuery := tx.Where("used_user_id = ? AND status = ? AND quota > 0", userId, common.RedemptionCodeStatusUsed)
		if cutoff > 0 {
			rdmQuery = rdmQuery.Where("redeemed_time >= ?", cutoff)
		}
		if err := rdmQuery.Order("id desc").Limit(2000).Find(&redemptions).Error; err != nil {
			return nil, err
		}
		quotaPerUnit := common.QuotaPerUnit
		if quotaPerUnit <= 0 {
			quotaPerUnit = 500000
		}
		pricePerUSD := operation_setting.EffectiveInvoiceTaxQuotaPrice()
		for _, r := range redemptions {
			if isNonInvoiceableRedemptionOrderName(r.Name) {
				continue
			}
			key := invoiceOrderActiveKey(InvoiceOrderTypeRedemption, r.Id)
			if _, exists := locked[key]; exists {
				continue
			}
			dCNY := decimal.NewFromInt(int64(r.Quota)).
				Div(decimal.NewFromFloat(quotaPerUnit)).
				Mul(decimal.NewFromFloat(pricePerUSD))
			cnyAmount := roundCNY(dCNY)
			if cnyAmount <= 0 {
				continue
			}
			paidAt := r.RedeemedTime
			if paidAt == 0 {
				paidAt = r.CreatedTime
			}
			orders = append(orders, EligibleInvoiceOrder{
				OrderKey:       key,
				OrderType:      InvoiceOrderTypeRedemption,
				OrderRefId:     r.Id,
				OrderNo:        fmt.Sprintf("RDM%d", r.Id),
				OrderLabel:     "兑换码",
				Amount:         cnyAmount,
				OriginalAmount: cnyAmount,
				OriginalCurr:   "CNY",
				PaidAt:         paidAt,
			})
		}
	}

	sort.Slice(orders, func(i, j int) bool {
		if orders[i].PaidAt != orders[j].PaidAt {
			return orders[i].PaidAt > orders[j].PaidAt
		}
		return orders[i].OrderKey > orders[j].OrderKey
	})

	return orders, nil
}

// GetUserInvoiceSummary 汇总用户的可开票 / 开票中 / 已开票金额与条数。
func GetUserInvoiceSummary(userId int, eligible []EligibleInvoiceOrder) (InvoiceUserSummary, error) {
	var summary InvoiceUserSummary
	dAvail := decimal.Zero
	for _, o := range eligible {
		dAvail = dAvail.Add(decimal.NewFromFloat(o.Amount))
	}
	summary.AvailableAmount = roundCNY(dAvail)
	summary.AvailableCount = len(eligible)

	var apps []InvoiceApplication
	if err := DB.Select("status, invoice_amount").
		Where("user_id = ? AND status IN ?", userId, []string{
			InvoiceStatusPendingPayment,
			InvoiceStatusPendingReview,
			InvoiceStatusIssued,
		}).
		Find(&apps).Error; err != nil {
		return summary, err
	}
	dPending := decimal.Zero
	dIssued := decimal.Zero
	for _, app := range apps {
		switch app.Status {
		case InvoiceStatusPendingPayment, InvoiceStatusPendingReview:
			dPending = dPending.Add(decimal.NewFromFloat(app.InvoiceAmount))
			summary.PendingCount++
		case InvoiceStatusIssued:
			dIssued = dIssued.Add(decimal.NewFromFloat(app.InvoiceAmount))
			summary.IssuedCount++
		}
	}
	summary.PendingAmount = roundCNY(dPending)
	summary.IssuedAmount = roundCNY(dIssued)
	return summary, nil
}

// GetLastUserInvoiceHeader 返回用户最近一次提交的开票抬头，供前端「复用上次抬头」。
func GetLastUserInvoiceHeader(userId int) *InvoiceApplication {
	var app InvoiceApplication
	if err := DB.Where("user_id = ?", userId).Order("id desc").First(&app).Error; err != nil {
		return nil
	}
	return &app
}

func generateInvoiceApplicationNo(now time.Time) string {
	datePart := now.In(invoiceNoLocation).Format("20060102")
	return fmt.Sprintf("INV%s%s", datePart, strings.ToUpper(common.GetRandomString(6)))
}

// CreateInvoiceApplication 原子创建开票申请、锁定关联订单，并在余额支付税费时同事务扣减余额。
func CreateInvoiceApplication(in InvoiceCreateInput) (*InvoiceApplication, []InvoiceOrderItem, error) {
	cfg := operation_setting.GetInvoiceSettingSnapshot()
	if len(in.OrderKeys) == 0 {
		return nil, nil, ErrInvoiceOrderUnavailable
	}
	if len(in.OrderKeys) > cfg.MaxOrdersPerApply {
		return nil, nil, ErrInvoiceTooManyOrders
	}

	// 去重订单 key
	wanted := make(map[string]struct{}, len(in.OrderKeys))
	for _, k := range in.OrderKeys {
		k = strings.TrimSpace(k)
		if k != "" {
			wanted[k] = struct{}{}
		}
	}
	if len(wanted) == 0 {
		return nil, nil, ErrInvoiceOrderUnavailable
	}

	var createdApp *InvoiceApplication
	var createdItems []InvoiceOrderItem
	var deductedQuota int

	err := DB.Transaction(func(tx *gorm.DB) error {
		eligible, err := listEligibleInvoiceOrdersTx(tx, in.UserId)
		if err != nil {
			return err
		}
		byKey := make(map[string]EligibleInvoiceOrder, len(eligible))
		for _, o := range eligible {
			byKey[o.OrderKey] = o
		}

		selected := make([]EligibleInvoiceOrder, 0, len(wanted))
		dTotal := decimal.Zero
		for k := range wanted {
			o, ok := byKey[k]
			if !ok {
				return ErrInvoiceOrderUnavailable
			}
			selected = append(selected, o)
			dTotal = dTotal.Add(decimal.NewFromFloat(o.Amount))
		}
		sort.Slice(selected, func(i, j int) bool {
			return selected[i].PaidAt > selected[j].PaidAt
		})

		orderAmount := roundCNY(dTotal)
		if orderAmount <= 0 {
			return ErrInvoiceOrderUnavailable
		}
		if cfg.MinAmount > 0 && orderAmount < cfg.MinAmount {
			return ErrInvoiceMinAmount
		}

		taxRate := cfg.NormalTaxRate
		if in.InvoiceType == InvoiceTypeSpecial {
			taxRate = cfg.SpecialTaxRate
		}
		taxFee, taxPayUSD, taxPayQuota := CalcInvoiceTaxFee(orderAmount, taxRate)

		now := time.Now()
		nowUnix := now.Unix()

		status := InvoiceStatusPendingReview
		taxPayMethod := in.TaxPayMethod
		var taxPaidAt int64
		var taxPayExpires int64
		var chargedQuota int

		if taxFee <= 0 {
			taxPayMethod = InvoiceTaxPayFree
			taxPaidAt = nowUnix
			taxPayUSD = 0
			taxPayQuota = 0
		} else if taxPayMethod == InvoiceTaxPayBalance {
			var user User
			if err := lockForUpdate(tx).Where("id = ?", in.UserId).First(&user).Error; err != nil {
				return err
			}
			effectiveTotal, effectiveRecharged := computeEffectiveAvailableQuotas(&user)
			if effectiveRecharged < taxPayQuota {
				if effectiveTotal >= taxPayQuota {
					return ErrInvoiceInsufficientRechargedQuota
				}
				return ErrInvoiceInsufficientQuota
			}
			res := tx.Model(&User{}).
				Where("id = ? AND quota >= ? AND recharged_quota >= ?", in.UserId, taxPayQuota, taxPayQuota).
				Updates(map[string]any{
					"quota":           gorm.Expr("quota - ?", taxPayQuota),
					"recharged_quota": gorm.Expr("recharged_quota - ?", taxPayQuota),
				})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return ErrInvoiceInsufficientRechargedQuota
			}
			taxPaidAt = nowUnix
			chargedQuota = taxPayQuota
			status = InvoiceStatusPendingReview
		} else {
			// 在线支付税费（如易支付），先限制同一用户待支付申请数量防刷单
			var pendingCnt int64
			if err := tx.Model(&InvoiceApplication{}).
				Where("user_id = ? AND status = ? AND (tax_pay_expires_at = 0 OR tax_pay_expires_at > ?)", in.UserId, InvoiceStatusPendingPayment, nowUnix).
				Count(&pendingCnt).Error; err != nil {
				return err
			}
			if pendingCnt >= maxPendingPaymentInvoicesPerUser {
				return ErrInvoiceTooManyPending
			}
			status = InvoiceStatusPendingPayment
			taxPayExpires = now.Add(time.Duration(cfg.PayExpireMinutes) * time.Minute).Unix()
		}

		app := &InvoiceApplication{
			ApplicationNo: generateInvoiceApplicationNo(now),
			UserId:        in.UserId,
			InvoiceType:   in.InvoiceType,
			TitleType:     in.TitleType,
			Title:         strings.TrimSpace(in.Title),
			TaxNo:         strings.TrimSpace(in.TaxNo),
			RegAddress:    strings.TrimSpace(in.RegAddress),
			RegPhone:      strings.TrimSpace(in.RegPhone),
			BankName:      strings.TrimSpace(in.BankName),
			BankAccount:   strings.TrimSpace(in.BankAccount),
			Category:      strings.TrimSpace(in.Category),
			Email:         strings.TrimSpace(in.Email),
			Currency:      "CNY",
			OrderCount:    len(selected),
			OrderAmount:   orderAmount,
			TaxRate:       taxRate,
			TaxFee:        taxFee,
			InvoiceAmount: orderAmount,
			TaxPayMethod:  taxPayMethod,
			TaxTradeNo:    strings.TrimSpace(in.TaxTradeNo),
			TaxPayUSD:     taxPayUSD,
			TaxPayQuota:   chargedQuota,
			TaxPaidAt:     taxPaidAt,
			TaxPayExpires: taxPayExpires,
			Status:        status,
			CreatedAt:     nowUnix,
			UpdatedAt:     nowUnix,
		}
		// 申请单号极小概率随机冲突时自动重试
		var createErr error
		for attempt := 0; attempt < 3; attempt++ {
			if attempt > 0 {
				app.Id = 0
				app.ApplicationNo = generateInvoiceApplicationNo(now)
			}
			createErr = tx.Create(app).Error
			if createErr == nil {
				break
			}
		}
		if createErr != nil {
			return createErr
		}

		if status == InvoiceStatusPendingPayment && app.TaxTradeNo != "" {
			attempt := &InvoiceTaxPaymentAttempt{
				ApplicationId: app.Id,
				UserId:        in.UserId,
				TradeNo:       app.TaxTradeNo,
				PayMethod:     taxPayMethod,
				Amount:        taxFee,
				Status:        InvoiceTaxAttemptPending,
				CreatedAt:     nowUnix,
			}
			if err := tx.Create(attempt).Error; err != nil {
				return err
			}
		}

		items := make([]InvoiceOrderItem, 0, len(selected))
		for _, o := range selected {
			item := InvoiceOrderItem{
				ApplicationId:  app.Id,
				UserId:         in.UserId,
				OrderType:      o.OrderType,
				OrderRefId:     o.OrderRefId,
				OrderNo:        o.OrderNo,
				OrderLabel:     o.OrderLabel,
				OrderAmount:    o.Amount,
				OriginalAmount: o.OriginalAmount,
				OriginalCurr:   o.OriginalCurr,
				OrderPaidAt:    o.PaidAt,
				ActiveKey:      o.OrderKey,
				CreatedAt:      nowUnix,
			}
			if err := tx.Create(&item).Error; err != nil {
				// 并发重复选中同一笔订单会命中 ActiveKey 唯一约束
				return ErrInvoiceOrderUnavailable
			}
			items = append(items, item)
		}

		createdApp = app
		createdItems = items
		deductedQuota = chargedQuota
		return nil
	})
	if err != nil {
		return nil, nil, err
	}

	if deductedQuota > 0 {
		if err := cacheDecrUserQuota(in.UserId, int64(deductedQuota)); err != nil {
			common.SysLog(common.LogText("failed to decrease user quota cache after invoice tax payment: %s", err.Error()))
		}
		RecordLog(in.UserId, LogTypeTopup, common.NewMessage("Paid invoice tax fee with balance for application {{app_no}}: ¥{{tax}} (quota deducted: {{quota}})", map[string]any{
			"app_no": createdApp.ApplicationNo,
			"tax":    fmt.Sprintf("%.2f", createdApp.TaxFee),
			"quota":  logger.FormatQuota(deductedQuota),
		}))
	}

	return createdApp, createdItems, nil
}

// PayPendingInvoiceWithBalance 将待支付税费的申请改为余额支付税费并进入审核中（仅允许扣除真实充值余额）。
func PayPendingInvoiceWithBalance(appId int, userId int) (*InvoiceApplication, error) {
	var updated *InvoiceApplication
	var deductedQuota int

	err := DB.Transaction(func(tx *gorm.DB) error {
		var app InvoiceApplication
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", appId, userId).First(&app).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceNotFound
			}
			return err
		}
		if app.Status != InvoiceStatusPendingPayment {
			return ErrInvoiceStatusInvalid
		}
		now := common.GetTimestamp()
		if app.TaxPayExpires > 0 && now >= app.TaxPayExpires {
			return ErrInvoiceExpired
		}
		// 基于申请时锁定的 TaxFee 换算余额扣除额，避免税率变更产生口径漂移
		taxPayUSD, taxPayQuota := CalcInvoiceTaxQuotaFromFee(app.TaxFee)
		if taxPayQuota > 0 {
			var user User
			if err := lockForUpdate(tx).Where("id = ?", userId).First(&user).Error; err != nil {
				return err
			}
			effectiveTotal, effectiveRecharged := computeEffectiveAvailableQuotas(&user)
			if effectiveRecharged < taxPayQuota {
				if effectiveTotal >= taxPayQuota {
					return ErrInvoiceInsufficientRechargedQuota
				}
				return ErrInvoiceInsufficientQuota
			}
			res := tx.Model(&User{}).
				Where("id = ? AND quota >= ? AND recharged_quota >= ?", userId, taxPayQuota, taxPayQuota).
				Updates(map[string]any{
					"quota":           gorm.Expr("quota - ?", taxPayQuota),
					"recharged_quota": gorm.Expr("recharged_quota - ?", taxPayQuota),
				})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return ErrInvoiceInsufficientRechargedQuota
			}
		}
		app.TaxPayMethod = InvoiceTaxPayBalance
		app.TaxPayUSD = taxPayUSD
		app.TaxPayQuota = taxPayQuota
		app.TaxPaidAt = now
		app.Status = InvoiceStatusPendingReview
		app.UpdatedAt = now
		if err := tx.Save(&app).Error; err != nil {
			return err
		}
		_ = tx.Model(&InvoiceTaxPaymentAttempt{}).
			Where("application_id = ? AND status = ?", app.Id, InvoiceTaxAttemptPending).
			Update("status", InvoiceTaxAttemptSuperseded).Error
		updated = &app
		deductedQuota = taxPayQuota
		return nil
	})
	if err != nil {
		return nil, err
	}

	if deductedQuota > 0 {
		if err := cacheDecrUserQuota(userId, int64(deductedQuota)); err != nil {
			common.SysLog(common.LogText("failed to decrease user quota cache after invoice balance pay: %s", err.Error()))
		}
		RecordLog(userId, LogTypeTopup, common.NewMessage("Paid invoice tax fee with balance for application {{app_no}}: ¥{{tax}} (quota deducted: {{quota}})", map[string]any{
			"app_no": updated.ApplicationNo,
			"tax":    fmt.Sprintf("%.2f", updated.TaxFee),
			"quota":  logger.FormatQuota(deductedQuota),
		}))
	}
	return updated, nil
}

// UpdateInvoiceTaxTradeNo 更新待支付申请的在线支付单号与方式（支持用户重新发起支付并保留历史尝试流水）。
func UpdateInvoiceTaxTradeNo(appId int, userId int, payMethod string, tradeNo string) (*InvoiceApplication, error) {
	var updated *InvoiceApplication
	err := DB.Transaction(func(tx *gorm.DB) error {
		var app InvoiceApplication
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", appId, userId).First(&app).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceNotFound
			}
			return err
		}
		if app.Status != InvoiceStatusPendingPayment {
			return ErrInvoiceStatusInvalid
		}
		now := common.GetTimestamp()
		if app.TaxPayExpires > 0 && now >= app.TaxPayExpires {
			return ErrInvoiceExpired
		}
		// 把历史尝试标记为 superseded（但仍保留映射关系，避免旧标签页付款后回调丢单）
		_ = tx.Model(&InvoiceTaxPaymentAttempt{}).
			Where("application_id = ? AND status = ?", app.Id, InvoiceTaxAttemptPending).
			Update("status", InvoiceTaxAttemptSuperseded).Error

		app.TaxPayMethod = payMethod
		app.TaxTradeNo = tradeNo
		app.UpdatedAt = now
		if err := tx.Save(&app).Error; err != nil {
			return err
		}
		attempt := &InvoiceTaxPaymentAttempt{
			ApplicationId: app.Id,
			UserId:        userId,
			TradeNo:       tradeNo,
			PayMethod:     payMethod,
			Amount:        app.TaxFee,
			Status:        InvoiceTaxAttemptPending,
			CreatedAt:     now,
		}
		if err := tx.Create(attempt).Error; err != nil {
			return err
		}
		updated = &app
		return nil
	})
	return updated, err
}

// InvoiceEpayCompleteResult 描述易支付税费回调处理结果，供控制器决定通知策略。
type InvoiceEpayCompleteResult struct {
	App              *InvoiceApplication
	AlreadyDone      bool
	LateRecovered    bool
	NeedsManualAlert bool
	AlertMessage     string
}

func appendInvoiceAdminNote(existing string, addition string) string {
	existing = strings.TrimSpace(existing)
	addition = strings.TrimSpace(addition)
	if addition == "" {
		return existing
	}
	if existing == "" {
		return addition
	}
	if strings.Contains(existing, addition) {
		return existing
	}
	combined := existing + " | " + addition
	runes := []rune(combined)
	if len(runes) > 490 {
		combined = string(runes[:490])
	}
	return combined
}

func relockInvoiceOrderItemsTx(tx *gorm.DB, appId int) error {
	var items []InvoiceOrderItem
	if err := tx.Where("application_id = ?", appId).Find(&items).Error; err != nil {
		return err
	}
	for _, item := range items {
		active := invoiceOrderActiveKey(item.OrderType, item.OrderRefId)
		if item.ActiveKey == active {
			continue
		}
		if err := tx.Model(&InvoiceOrderItem{}).Where("id = ?", item.Id).
			Update("active_key", active).Error; err != nil {
			return ErrInvoiceOrderUnavailable
		}
	}
	return nil
}

// CompleteInvoiceEpayTax 原子处理易支付税费回调（幂等、核对金额、支持旧支付尝试流水与超时延迟回调兜底）。
func CompleteInvoiceEpayTax(tradeNo string, actualPayMethod string, paidMoneyStr string) (*InvoiceEpayCompleteResult, error) {
	tradeNo = strings.TrimSpace(tradeNo)
	if tradeNo == "" {
		return nil, ErrInvoiceNotFound
	}
	res := &InvoiceEpayCompleteResult{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var attempt InvoiceTaxPaymentAttempt
		hasAttempt := false
		if err := lockForUpdate(tx).Where("trade_no = ?", tradeNo).First(&attempt).Error; err == nil {
			hasAttempt = true
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		var record InvoiceApplication
		if hasAttempt {
			if err := lockForUpdate(tx).Where("id = ?", attempt.ApplicationId).First(&record).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrInvoiceNotFound
				}
				return err
			}
		} else {
			if err := lockForUpdate(tx).Where("tax_trade_no = ?", tradeNo).First(&record).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrInvoiceNotFound
				}
				return err
			}
		}

		// 强制核对易支付回调金额与申请锁定税费是否一致（防篡改/通道异常）
		if strings.TrimSpace(paidMoneyStr) != "" {
			dPaid, parseErr := decimal.NewFromString(strings.TrimSpace(paidMoneyStr))
			if parseErr != nil {
				return ErrInvoiceTaxAmountMismatch
			}
			dExpected := decimal.NewFromFloat(record.TaxFee).Round(2)
			if dPaid.Sub(dExpected).Abs().GreaterThan(decimal.NewFromFloat(0.01)) {
				return ErrInvoiceTaxAmountMismatch
			}
		}

		now := common.GetTimestamp()
		payMethod := record.TaxPayMethod
		if actualPayMethod != "" {
			payMethod = "epay:" + actualPayMethod
		}

		// 幂等处理：已支付（审核中/已开票）
		if record.Status == InvoiceStatusPendingReview || record.Status == InvoiceStatusIssued {
			// 若同一单号重复回调 -> 纯幂等
			if record.TaxTradeNo == tradeNo || (hasAttempt && attempt.Status == InvoiceTaxAttemptPaid) {
				res.AlreadyDone = true
				res.App = &record
				return nil
			}
			// 若用户用另一笔不同单号重复付款（例如余额付完后又在旧收银台付款，或两笔易支付均付了款）-> 记录告警供人工退多付款
			if hasAttempt {
				attempt.Status = InvoiceTaxAttemptLatePaid
				attempt.PaidAt = now
				_ = tx.Save(&attempt).Error
			}
			alert := fmt.Sprintf("[告警] 检测到重复支付税费流水 %s（¥%.2f），请核对并退还多付款项", tradeNo, record.TaxFee)
			record.AdminNote = appendInvoiceAdminNote(record.AdminNote, alert)
			record.UpdatedAt = now
			_ = tx.Save(&record).Error
			res.AlreadyDone = true
			res.NeedsManualAlert = true
			res.AlertMessage = alert
			res.App = &record
			return nil
		}

		// 正常待支付状态 -> 完成支付并进入审核中
		if record.Status == InvoiceStatusPendingPayment {
			record.TaxPayMethod = payMethod
			record.TaxTradeNo = tradeNo
			record.TaxPaidAt = now
			record.Status = InvoiceStatusPendingReview
			record.UpdatedAt = now
			if err := tx.Save(&record).Error; err != nil {
				return err
			}
			if hasAttempt {
				attempt.Status = InvoiceTaxAttemptPaid
				attempt.PaidAt = now
				if err := tx.Save(&attempt).Error; err != nil {
					return err
				}
			}
			_ = tx.Model(&InvoiceTaxPaymentAttempt{}).
				Where("application_id = ? AND trade_no <> ? AND status = ?", record.Id, tradeNo, InvoiceTaxAttemptPending).
				Update("status", InvoiceTaxAttemptSuperseded).Error
			res.App = &record
			return nil
		}

		// 超时/手动取消后收到延迟支付回调 -> 尝试重新锁定订单恢复审核，否则记录待人工退款告警
		if record.Status == InvoiceStatusCancelled {
			if hasAttempt && attempt.Status == InvoiceTaxAttemptLatePaid {
				res.AlreadyDone = true
				res.App = &record
				return nil
			}
			if err := relockInvoiceOrderItemsTx(tx, record.Id); err == nil {
				record.TaxPayMethod = payMethod
				record.TaxTradeNo = tradeNo
				record.TaxPaidAt = now
				record.Status = InvoiceStatusPendingReview
				record.AdminNote = appendInvoiceAdminNote(record.AdminNote, fmt.Sprintf("[系统] 申请取消后收到延迟税费支付（%s），已自动恢复至审核中", tradeNo))
				record.UpdatedAt = now
				if err := tx.Save(&record).Error; err != nil {
					return err
				}
				if hasAttempt {
					attempt.Status = InvoiceTaxAttemptPaid
					attempt.PaidAt = now
					_ = tx.Save(&attempt).Error
				}
				res.LateRecovered = true
				res.App = &record
				return nil
			}
			// 关联订单已被其他申请占用，无法自动恢复：保留取消状态并标记已实收待退，告警管理员
			alert := fmt.Sprintf("[告警] 取消后收到延迟税费支付（流水 %s，¥%.2f），订单已被其他申请占用，请人工原路退款", tradeNo, record.TaxFee)
			record.TaxPayMethod = payMethod
			record.TaxTradeNo = tradeNo
			record.TaxPaidAt = now
			record.TaxRefunded = false
			record.AdminNote = appendInvoiceAdminNote(record.AdminNote, alert)
			record.UpdatedAt = now
			if err := tx.Save(&record).Error; err != nil {
				return err
			}
			if hasAttempt {
				attempt.Status = InvoiceTaxAttemptLatePaid
				attempt.PaidAt = now
				_ = tx.Save(&attempt).Error
			}
			res.NeedsManualAlert = true
			res.AlertMessage = alert
			res.App = &record
			return nil
		}

		return ErrInvoiceStatusInvalid
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}

func releaseInvoiceOrderItemsTx(tx *gorm.DB, appId int) error {
	var items []InvoiceOrderItem
	if err := tx.Where("application_id = ?", appId).Find(&items).Error; err != nil {
		return err
	}
	for _, item := range items {
		if strings.HasPrefix(item.ActiveKey, "released:") {
			continue
		}
		released := invoiceOrderReleasedKey(appId, item.OrderType, item.OrderRefId)
		if err := tx.Model(&InvoiceOrderItem{}).Where("id = ?", item.Id).
			Update("active_key", released).Error; err != nil {
			return err
		}
	}
	return nil
}

// CancelInvoiceApplication 取消待支付税费的开票申请并释放关联订单。
// userId > 0 时限制只能取消自己的申请；userId == 0 表示管理员强制取消。
func CancelInvoiceApplication(appId int, userId int) (*InvoiceApplication, error) {
	var updated *InvoiceApplication
	err := DB.Transaction(func(tx *gorm.DB) error {
		q := lockForUpdate(tx).Where("id = ?", appId)
		if userId > 0 {
			q = q.Where("user_id = ?", userId)
		}
		var app InvoiceApplication
		if err := q.First(&app).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceNotFound
			}
			return err
		}
		if app.Status != InvoiceStatusPendingPayment {
			return ErrInvoiceStatusInvalid
		}
		if err := releaseInvoiceOrderItemsTx(tx, app.Id); err != nil {
			return err
		}
		app.Status = InvoiceStatusCancelled
		app.UpdatedAt = common.GetTimestamp()
		if err := tx.Save(&app).Error; err != nil {
			return err
		}
		_ = tx.Model(&InvoiceTaxPaymentAttempt{}).
			Where("application_id = ? AND status = ?", app.Id, InvoiceTaxAttemptPending).
			Update("status", InvoiceTaxAttemptExpired).Error
		updated = &app
		return nil
	})
	return updated, err
}

// ExpirePendingPaymentInvoices 自动取消超过支付时限的待支付税费申请并释放订单。
func ExpirePendingPaymentInvoices(nowUnix int64, limit int) (int, error) {
	if limit <= 0 {
		limit = 100
	}
	var ids []int
	if err := DB.Model(&InvoiceApplication{}).
		Where("status = ? AND tax_pay_expires_at > 0 AND tax_pay_expires_at <= ?", InvoiceStatusPendingPayment, nowUnix).
		Limit(limit).
		Pluck("id", &ids).Error; err != nil {
		return 0, err
	}
	cancelled := 0
	for _, id := range ids {
		if _, err := CancelInvoiceApplication(id, 0); err == nil {
			cancelled++
		}
	}
	return cancelled, nil
}

// IssueInvoiceApplication 管理员开具发票（支持首次开具及已开票后更新发票文件/编号）。
func IssueInvoiceApplication(appId int, in InvoiceIssueInput) (app *InvoiceApplication, oldFilePath string, err error) {
	err = DB.Transaction(func(tx *gorm.DB) error {
		var record InvoiceApplication
		if err := lockForUpdate(tx).Where("id = ?", appId).First(&record).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceNotFound
			}
			return err
		}
		if record.Status != InvoiceStatusPendingReview && record.Status != InvoiceStatusIssued {
			return ErrInvoiceStatusInvalid
		}
		now := common.GetTimestamp()
		if in.InvoiceFilePath != "" {
			oldFilePath = record.InvoiceFilePath
			record.InvoiceFilePath = in.InvoiceFilePath
			record.InvoiceFileName = in.InvoiceFileName
			record.InvoiceFileMime = in.InvoiceFileMime
			record.InvoiceFileSize = in.InvoiceFileSize
		} else if in.RemoveFile {
			oldFilePath = record.InvoiceFilePath
			record.InvoiceFilePath = ""
			record.InvoiceFileName = ""
			record.InvoiceFileMime = ""
			record.InvoiceFileSize = 0
		}
		if in.HasDownloadUrl || in.InvoiceDownloadUrl != "" || in.InvoiceFilePath != "" {
			record.InvoiceDownloadUrl = strings.TrimSpace(in.InvoiceDownloadUrl)
		}
		if in.HasInvoiceNo {
			record.InvoiceNo = strings.TrimSpace(in.InvoiceNo)
		} else if strings.TrimSpace(in.InvoiceNo) != "" {
			record.InvoiceNo = strings.TrimSpace(in.InvoiceNo)
		}
		if in.HasAdminNote {
			record.AdminNote = strings.TrimSpace(in.AdminNote)
		} else if in.AdminNote != "" {
			record.AdminNote = strings.TrimSpace(in.AdminNote)
		}
		if record.InvoiceFilePath == "" && record.InvoiceDownloadUrl == "" {
			return errors.New("please upload an invoice file or provide a download link")
		}
		record.Status = InvoiceStatusIssued
		record.ReviewedBy = in.AdminId
		record.ReviewedAt = now
		if record.IssuedAt == 0 {
			record.IssuedAt = now
		}
		record.UpdatedAt = now
		if err := tx.Save(&record).Error; err != nil {
			return err
		}
		app = &record
		return nil
	})
	return app, oldFilePath, err
}

// RejectInvoiceApplication 管理员驳回开票申请：释放关联订单，并在余额支付税费时自动全额退还额度。
func RejectInvoiceApplication(appId int, adminId int, reason string, adminNote string) (*InvoiceApplication, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, errors.New("reject reason is required")
	}

	var updated *InvoiceApplication
	var refundQuota int
	var refundUserId int

	err := DB.Transaction(func(tx *gorm.DB) error {
		var app InvoiceApplication
		if err := lockForUpdate(tx).Where("id = ?", appId).First(&app).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceNotFound
			}
			return err
		}
		if app.Status != InvoiceStatusPendingReview {
			return ErrInvoiceStatusInvalid
		}
		if err := releaseInvoiceOrderItemsTx(tx, app.Id); err != nil {
			return err
		}
		now := common.GetTimestamp()
		if app.TaxPayMethod == InvoiceTaxPayBalance && app.TaxPayQuota > 0 && !app.TaxRefunded {
			// 余额付税费扣除的是真实充值余额，驳回退还时同步恢复 quota 与 recharged_quota
			if err := creditTopUpQuotaWithRecharged(tx, app.UserId, app.TaxPayQuota, app.TaxPayQuota, nil); err != nil {
				return err
			}
			app.TaxRefunded = true
			app.TaxRefundedAt = now
			app.TaxRefundedBy = adminId
			refundQuota = app.TaxPayQuota
			refundUserId = app.UserId
		}
		app.Status = InvoiceStatusRejected
		app.RejectReason = reason
		if strings.TrimSpace(adminNote) != "" {
			app.AdminNote = strings.TrimSpace(adminNote)
		}
		app.ReviewedBy = adminId
		app.ReviewedAt = now
		app.UpdatedAt = now
		if err := tx.Save(&app).Error; err != nil {
			return err
		}
		updated = &app
		return nil
	})
	if err != nil {
		return nil, err
	}

	if refundQuota > 0 {
		syncCreditUserQuotaCache(refundUserId, refundQuota, common.LogText("invoice reject tax refund"))
		RecordLog(refundUserId, LogTypeTopup, common.NewMessage("Refunded invoice tax fee for rejected application {{app_no}}: ¥{{tax}} (quota refunded: {{quota}})", map[string]any{
			"app_no": updated.ApplicationNo,
			"tax":    fmt.Sprintf("%.2f", updated.TaxFee),
			"quota":  logger.FormatQuota(refundQuota),
		}))
	}
	return updated, nil
}

// MarkInvoiceTaxRefunded 管理员标记在线支付税费已完成线下人工退款，形成对账闭环。
func MarkInvoiceTaxRefunded(appId int, adminId int, note string) (*InvoiceApplication, error) {
	var updated *InvoiceApplication
	err := DB.Transaction(func(tx *gorm.DB) error {
		var app InvoiceApplication
		if err := lockForUpdate(tx).Where("id = ?", appId).First(&app).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvoiceNotFound
			}
			return err
		}
		if app.Status != InvoiceStatusRejected && app.Status != InvoiceStatusCancelled {
			return ErrInvoiceStatusInvalid
		}
		if app.TaxPaidAt <= 0 || app.TaxFee <= 0 || app.TaxRefunded {
			return ErrInvoiceStatusInvalid
		}
		now := common.GetTimestamp()
		app.TaxRefunded = true
		app.TaxRefundedAt = now
		app.TaxRefundedBy = adminId
		app.TaxRefundNote = strings.TrimSpace(note)
		if app.TaxRefundNote != "" {
			app.AdminNote = appendInvoiceAdminNote(app.AdminNote, "已人工退税费："+app.TaxRefundNote)
		}
		app.UpdatedAt = now
		if err := tx.Save(&app).Error; err != nil {
			return err
		}
		updated = &app
		return nil
	})
	return updated, err
}

// UpdateInvoiceAdminNote 更新管理员内部备注。
func UpdateInvoiceAdminNote(appId int, note string) (*InvoiceApplication, error) {
	var app InvoiceApplication
	if err := DB.Where("id = ?", appId).First(&app).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrInvoiceNotFound
		}
		return nil, err
	}
	app.AdminNote = strings.TrimSpace(note)
	app.UpdatedAt = common.GetTimestamp()
	if err := DB.Model(&app).Select("admin_note", "updated_at").Updates(&app).Error; err != nil {
		return nil, err
	}
	return &app, nil
}

func GetUserInvoiceApplications(userId int, status string, pageInfo *common.PageInfo) ([]InvoiceApplication, int64, error) {
	query := DB.Model(&InvoiceApplication{}).Where("user_id = ?", userId)
	if status != "" && status != "all" {
		query = query.Where("status = ?", status)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var apps []InvoiceApplication
	if err := query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&apps).Error; err != nil {
		return nil, 0, err
	}
	return apps, total, nil
}

func GetInvoiceApplicationById(appId int) (*InvoiceApplication, []InvoiceOrderItem, error) {
	var app InvoiceApplication
	if err := DB.Where("id = ?", appId).First(&app).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, ErrInvoiceNotFound
		}
		return nil, nil, err
	}
	var items []InvoiceOrderItem
	if err := DB.Where("application_id = ?", appId).Order("order_paid_at desc, id desc").Find(&items).Error; err != nil {
		return nil, nil, err
	}
	return &app, items, nil
}

func GetInvoiceOrderItemsByAppIds(appIds []int) (map[int][]InvoiceOrderItem, error) {
	out := make(map[int][]InvoiceOrderItem)
	if len(appIds) == 0 {
		return out, nil
	}
	var items []InvoiceOrderItem
	if err := DB.Where("application_id IN ?", appIds).Order("order_paid_at desc, id desc").Find(&items).Error; err != nil {
		return nil, err
	}
	for _, it := range items {
		out[it.ApplicationId] = append(out[it.ApplicationId], it)
	}
	return out, nil
}

func applyAdminInvoiceFilter(query *gorm.DB, filter InvoiceListFilter) *gorm.DB {
	if filter.PendingRefund {
		query = query.Where(
			"invoice_applications.status IN ? AND invoice_applications.tax_paid_at > 0 AND invoice_applications.tax_fee > 0 AND invoice_applications.tax_refunded = ?",
			[]string{InvoiceStatusRejected, InvoiceStatusCancelled},
			false,
		)
	} else if filter.Status != "" && filter.Status != "all" {
		query = query.Where("invoice_applications.status = ?", filter.Status)
	}
	if filter.InvoiceType != "" && filter.InvoiceType != "all" {
		query = query.Where("invoice_applications.invoice_type = ?", filter.InvoiceType)
	}
	if filter.StartTime > 0 {
		query = query.Where("invoice_applications.created_at >= ?", filter.StartTime)
	}
	if filter.EndTime > 0 {
		query = query.Where("invoice_applications.created_at <= ?", filter.EndTime)
	}
	kw := strings.TrimSpace(filter.Keyword)
	if kw != "" {
		like := "%" + kw + "%"
		if idNum, err := strconv.Atoi(strings.TrimPrefix(kw, "#")); err == nil && idNum > 0 {
			query = query.Where(
				"(invoice_applications.id = ? OR invoice_applications.application_no LIKE ? OR invoice_applications.title LIKE ? OR invoice_applications.tax_no LIKE ? OR invoice_applications.email LIKE ? OR invoice_applications.invoice_no LIKE ? OR users.username LIKE ?)",
				idNum, like, like, like, like, like, like,
			)
		} else {
			query = query.Where(
				"(invoice_applications.application_no LIKE ? OR invoice_applications.title LIKE ? OR invoice_applications.tax_no LIKE ? OR invoice_applications.email LIKE ? OR invoice_applications.invoice_no LIKE ? OR users.username LIKE ?)",
				like, like, like, like, like, like,
			)
		}
	}
	return query
}

func GetAdminInvoiceApplications(filter InvoiceListFilter, pageInfo *common.PageInfo) ([]InvoiceApplicationListItem, int64, error) {
	base := DB.Table("invoice_applications").
		Joins("LEFT JOIN users ON users.id = invoice_applications.user_id")
	base = applyAdminInvoiceFilter(base, filter)

	var total int64
	if err := base.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var rows []InvoiceApplicationListItem
	q := base.Select("invoice_applications.*, users.username AS username, users.email AS user_email").
		Order("CASE WHEN invoice_applications.status = 'pending_review' THEN 0 WHEN invoice_applications.status = 'pending_payment' THEN 1 ELSE 2 END, invoice_applications.id DESC")
	if pageInfo != nil {
		q = q.Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx())
	} else {
		q = q.Limit(10000)
	}
	if err := q.Scan(&rows).Error; err != nil {
		return nil, 0, err
	}
	return rows, total, nil
}

func GetAdminInvoiceStats() (InvoiceAdminStats, error) {
	var stats InvoiceAdminStats

	// 按状态分组聚合，避免全表加载至内存
	type statusAgg struct {
		Status string
		Cnt    int64
		Amt    float64
	}
	var byStatus []statusAgg
	if err := DB.Model(&InvoiceApplication{}).
		Select("status, COUNT(*) AS cnt, COALESCE(SUM(invoice_amount), 0) AS amt").
		Group("status").
		Scan(&byStatus).Error; err != nil {
		return stats, err
	}
	for _, row := range byStatus {
		switch row.Status {
		case InvoiceStatusPendingReview:
			stats.PendingReviewCount = row.Cnt
			stats.PendingReviewAmount = roundCNY(decimal.NewFromFloat(row.Amt))
		case InvoiceStatusPendingPayment:
			stats.PendingPaymentCount = row.Cnt
		case InvoiceStatusIssued:
			stats.TotalIssuedCount = row.Cnt
			stats.TotalIssuedAmount = roundCNY(decimal.NewFromFloat(row.Amt))
		}
	}

	// 本月已开票统计
	nowCST := time.Now().In(invoiceNoLocation)
	monthStart := time.Date(nowCST.Year(), nowCST.Month(), 1, 0, 0, 0, 0, invoiceNoLocation).Unix()
	var monthAgg struct {
		Cnt int64
		Amt float64
	}
	if err := DB.Model(&InvoiceApplication{}).
		Select("COUNT(*) AS cnt, COALESCE(SUM(invoice_amount), 0) AS amt").
		Where("status = ? AND issued_at >= ?", InvoiceStatusIssued, monthStart).
		Scan(&monthAgg).Error; err != nil {
		return stats, err
	}
	stats.MonthIssuedCount = monthAgg.Cnt
	stats.MonthIssuedAmount = roundCNY(decimal.NewFromFloat(monthAgg.Amt))

	// 累计实收税费（排除已退款与未付）
	var taxSum float64
	if err := DB.Model(&InvoiceApplication{}).
		Select("COALESCE(SUM(tax_fee), 0)").
		Where("tax_paid_at > 0 AND tax_refunded = ? AND tax_fee > 0 AND status IN ?", false, []string{InvoiceStatusPendingReview, InvoiceStatusIssued}).
		Scan(&taxSum).Error; err != nil {
		return stats, err
	}
	stats.TotalTaxFeeCollected = roundCNY(decimal.NewFromFloat(taxSum))

	// 待人工退款税费统计（驳回或取消，但已收过在线税费且尚未标记退款）
	var refundAgg struct {
		Cnt int64
		Amt float64
	}
	if err := DB.Model(&InvoiceApplication{}).
		Select("COUNT(*) AS cnt, COALESCE(SUM(tax_fee), 0) AS amt").
		Where("status IN ? AND tax_paid_at > 0 AND tax_fee > 0 AND tax_refunded = ?", []string{InvoiceStatusRejected, InvoiceStatusCancelled}, false).
		Scan(&refundAgg).Error; err != nil {
		return stats, err
	}
	stats.PendingRefundCount = refundAgg.Cnt
	stats.PendingRefundAmount = roundCNY(decimal.NewFromFloat(refundAgg.Amt))

	return stats, nil
}
