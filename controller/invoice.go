package controller

import (
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
)

// 本站：开票中心接口（用户侧 /api/invoice/*，管理侧 /api/invoice/admin/*，易支付回调 /api/invoice/epay/*）。

var invoiceEmailRegex = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

type invoicePayMethodOption struct {
	Key   string `json:"key"`
	Type  string `json:"type"`
	Name  string `json:"name"`
	Color string `json:"color,omitempty"`
}

func availableInvoiceTaxPayMethods(cfg operation_setting.InvoiceSetting) []invoicePayMethodOption {
	methods := make([]invoicePayMethodOption, 0, 4)
	if cfg.AllowBalanceTaxPay {
		methods = append(methods, invoicePayMethodOption{
			Key:  model.InvoiceTaxPayBalance,
			Type: "balance",
			Name: "余额",
		})
	}
	if cfg.AllowEpayTaxPay && isEpayTopUpEnabled() {
		epayMethods := operation_setting.PayMethods
		if len(epayMethods) == 0 && operation_setting.PayAddress != "" && operation_setting.EpayId != "" {
			epayMethods = []map[string]string{{"name": "支付宝", "type": "alipay"}}
		}
		for _, m := range epayMethods {
			mt := strings.TrimSpace(m["type"])
			if mt == "" || mt == "stripe" || mt == "creem" || mt == "waffo" || mt == "waffo_pancake" {
				continue
			}
			name := strings.TrimSpace(m["name"])
			if name == "" {
				name = mt
			}
			methods = append(methods, invoicePayMethodOption{
				Key:   "epay:" + mt,
				Type:  mt,
				Name:  name,
				Color: m["color"],
			})
		}
	}
	return methods
}

func invoiceEnabledForUser(c *gin.Context) bool {
	if operation_setting.GetInvoiceSettingSnapshot().Enabled {
		return true
	}
	if c.GetInt("role") >= common.RoleAdminUser {
		return true
	}
	common.ApiErrorMsg(c, "开票功能暂未开放")
	return false
}

func invoiceAppView(app *model.InvoiceApplication, includeAdminNote bool) gin.H {
	hasFile := strings.TrimSpace(app.InvoiceFilePath) != ""
	downloadURL := ""
	if app.Status == model.InvoiceStatusIssued {
		if hasFile {
			downloadURL = fmt.Sprintf("/api/invoice/file/%d", app.Id)
		} else if app.InvoiceDownloadUrl != "" {
			downloadURL = app.InvoiceDownloadUrl
		}
	}
	view := gin.H{
		"id":                   app.Id,
		"application_no":       app.ApplicationNo,
		"user_id":              app.UserId,
		"invoice_type":         app.InvoiceType,
		"title_type":           app.TitleType,
		"title":                app.Title,
		"tax_no":               app.TaxNo,
		"title_needs_check":    app.TitleType == model.InvoiceTitleEnterprise && invoiceTitleLooksIncomplete(app.Title),
		"reg_address":          app.RegAddress,
		"reg_phone":            app.RegPhone,
		"bank_name":            app.BankName,
		"bank_account":         app.BankAccount,
		"category":             app.Category,
		"email":                app.Email,
		"currency":             app.Currency,
		"order_count":          app.OrderCount,
		"order_amount":         app.OrderAmount,
		"tax_rate":             app.TaxRate,
		"tax_fee":              app.TaxFee,
		"invoice_amount":       app.InvoiceAmount,
		"tax_pay_method":       app.TaxPayMethod,
		"tax_trade_no":         app.TaxTradeNo,
		"tax_pay_usd":          app.TaxPayUSD,
		"tax_pay_quota":        app.TaxPayQuota,
		"tax_paid_at":          app.TaxPaidAt,
		"tax_pay_expires_at":   app.TaxPayExpires,
		"tax_refunded":         app.TaxRefunded,
		"tax_refunded_at":      app.TaxRefundedAt,
		"tax_refunded_by":      app.TaxRefundedBy,
		"tax_refund_note":      app.TaxRefundNote,
		"needs_manual_refund":  (app.Status == model.InvoiceStatusRejected || app.Status == model.InvoiceStatusCancelled) && app.TaxPaidAt > 0 && app.TaxFee > 0 && !app.TaxRefunded,
		"status":               app.Status,
		"invoice_no":           app.InvoiceNo,
		"invoice_file_name":    app.InvoiceFileName,
		"invoice_file_mime":    app.InvoiceFileMime,
		"invoice_file_size":    app.InvoiceFileSize,
		"invoice_download_url": app.InvoiceDownloadUrl,
		"has_file":             hasFile,
		"download_url":         downloadURL,
		"reject_reason":        app.RejectReason,
		"reviewed_by":          app.ReviewedBy,
		"reviewed_at":          app.ReviewedAt,
		"issued_at":            app.IssuedAt,
		"created_at":           app.CreatedAt,
		"updated_at":           app.UpdatedAt,
	}
	if includeAdminNote {
		view["admin_note"] = app.AdminNote
	}
	return view
}

// GetInvoiceOverview GET /api/invoice/overview
func GetInvoiceOverview(c *gin.Context) {
	if !invoiceEnabledForUser(c) {
		return
	}
	userId := c.GetInt("id")
	// 顺手清理可能已超时的待支付单，保证用户刷新立刻看到订单释放
	_, _ = model.ExpirePendingPaymentInvoices(time.Now().Unix(), 50)

	cfg := operation_setting.GetInvoiceSettingSnapshot()
	eligible, err := model.ListEligibleInvoiceOrders(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	summary, err := model.GetUserInvoiceSummary(userId, eligible)
	if err != nil {
		common.ApiError(c, err)
		return
	}

	userQuota, userRechargedQuota, userEmail, _ := model.GetUserAvailableRechargedQuota(userId)
	quotaPerUnit := common.QuotaPerUnit
	if quotaPerUnit <= 0 {
		quotaPerUnit = 500000
	}
	userBalanceUSD := float64(userQuota) / quotaPerUnit
	userRechargedBalanceUSD := float64(userRechargedQuota) / quotaPerUnit

	var lastHeader gin.H
	if last := model.GetLastUserInvoiceHeader(userId); last != nil {
		lastHeader = gin.H{
			"invoice_type": last.InvoiceType,
			"title_type":   last.TitleType,
			"title":        last.Title,
			"tax_no":       last.TaxNo,
			"reg_address":  last.RegAddress,
			"reg_phone":    last.RegPhone,
			"bank_name":    last.BankName,
			"bank_account": last.BankAccount,
			"category":     last.Category,
			"email":        last.Email,
		}
	}

	common.ApiSuccess(c, gin.H{
		"config": gin.H{
			"enabled":              cfg.Enabled,
			"normal_tax_rate":      cfg.NormalTaxRate,
			"special_tax_rate":     cfg.SpecialTaxRate,
			"allow_special":        cfg.AllowSpecial,
			"allow_personal":       cfg.AllowPersonal,
			"min_amount":           cfg.MinAmount,
			"min_tax_fee":          cfg.MinTaxFee,
			"eligible_days":        cfg.EligibleDays,
			"max_orders_per_apply": cfg.MaxOrdersPerApply,
			"categories":           cfg.Categories,
			"pay_expire_minutes":   cfg.PayExpireMinutes,
			"risk_notice_items":    cfg.RiskNoticeItems,
			"tax_quota_price":      operation_setting.EffectiveInvoiceTaxQuotaPrice(),
			"usd_exchange_rate":    operation_setting.EffectiveInvoiceUSDExchangeRate(),
			"tax_pay_methods":      availableInvoiceTaxPayMethods(cfg),
			"include_redemptions":  cfg.IncludeRedemptions,
			"include_usd_orders":   cfg.IncludeUSDOrders,
		},
		"summary":                    summary,
		"eligible_orders":            eligible,
		"user_quota":                 userQuota,
		"user_balance_usd":           userBalanceUSD,
		"user_recharged_quota":       userRechargedQuota,
		"user_recharged_balance_usd": userRechargedBalanceUSD,
		"user_email":                 userEmail,
		"last_header":                lastHeader,
	})
}

// GetSelfInvoices GET /api/invoice/self
func GetSelfInvoices(c *gin.Context) {
	if !invoiceEnabledForUser(c) {
		return
	}
	userId := c.GetInt("id")
	pageInfo := common.GetPageQuery(c)
	status := strings.TrimSpace(c.Query("status"))

	apps, total, err := model.GetUserInvoiceApplications(userId, status, pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	views := make([]gin.H, 0, len(apps))
	for i := range apps {
		views = append(views, invoiceAppView(&apps[i], false))
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(views)
	common.ApiSuccess(c, pageInfo)
}

// GetSelfInvoiceDetail GET /api/invoice/self/:id
func GetSelfInvoiceDetail(c *gin.Context) {
	if !invoiceEnabledForUser(c) {
		return
	}
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	app, items, err := model.GetInvoiceApplicationById(id)
	if err != nil {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	if app.UserId != c.GetInt("id") {
		common.ApiErrorMsg(c, "无权查看该开票申请")
		return
	}
	common.ApiSuccess(c, gin.H{
		"application": invoiceAppView(app, false),
		"orders":      items,
	})
}

type createInvoiceRequest struct {
	OrderKeys    []string `json:"order_keys"`
	InvoiceType  string   `json:"invoice_type"`
	TitleType    string   `json:"title_type"`
	Title        string   `json:"title"`
	TaxNo        string   `json:"tax_no"`
	RegAddress   string   `json:"reg_address"`
	RegPhone     string   `json:"reg_phone"`
	BankName     string   `json:"bank_name"`
	BankAccount  string   `json:"bank_account"`
	Category     string   `json:"category"`
	Email        string   `json:"email"`
	TaxPayMethod string   `json:"tax_pay_method"`
}

func validateCreateInvoiceRequest(req *createInvoiceRequest, cfg operation_setting.InvoiceSetting) (string, bool) {
	if len(req.OrderKeys) == 0 {
		return "请至少选择一笔可开票订单", false
	}
	if len(req.OrderKeys) > cfg.MaxOrdersPerApply {
		return fmt.Sprintf("单次申请最多选择 %d 笔订单", cfg.MaxOrdersPerApply), false
	}
	if req.InvoiceType != model.InvoiceTypeNormal && req.InvoiceType != model.InvoiceTypeSpecial {
		return "无效的发票类型", false
	}
	if req.InvoiceType == model.InvoiceTypeSpecial && !cfg.AllowSpecial {
		return "当前暂不支持申请增值税专用发票", false
	}
	if req.TitleType != model.InvoiceTitleEnterprise && req.TitleType != model.InvoiceTitlePersonal {
		return "无效的抬头类型", false
	}
	if req.InvoiceType == model.InvoiceTypeSpecial && req.TitleType != model.InvoiceTitleEnterprise {
		return "增值税专用发票仅支持企业抬头", false
	}
	if req.TitleType == model.InvoiceTitlePersonal && !cfg.AllowPersonal {
		return "当前仅支持企业抬头开票", false
	}

	enterprise := req.TitleType == model.InvoiceTitleEnterprise
	req.Title = normalizeInvoiceTitle(req.Title, enterprise)
	req.TaxNo = normalizeInvoiceTaxNo(req.TaxNo)
	req.RegAddress = strings.TrimSpace(req.RegAddress)
	req.RegPhone = strings.TrimSpace(req.RegPhone)
	req.BankName = strings.TrimSpace(req.BankName)
	req.BankAccount = normalizeInvoiceBankAccount(req.BankAccount)
	req.Category = strings.TrimSpace(req.Category)
	req.Email = strings.TrimSpace(req.Email)

	if msg := checkInvoiceTitle(req.Title, enterprise); msg != "" {
		return msg, false
	}
	if enterprise {
		if msg := checkInvoiceTaxNo(req.TaxNo); msg != "" {
			return msg, false
		}
	} else {
		req.TaxNo = ""
	}
	if req.InvoiceType == model.InvoiceTypeSpecial {
		if !invoiceHasHanAndMinLen(req.RegAddress, 5) {
			return "专票请填写完整的注册地址", false
		}
		if !checkInvoiceRegPhone(req.RegPhone) {
			return "专票请填写正确的注册电话（座机或手机号）", false
		}
		if !invoiceHasHanAndMinLen(req.BankName, 4) {
			return "专票请填写开户银行全称（精确到支行）", false
		}
		if !checkInvoiceBankAccount(req.BankAccount) {
			return "专票银行账号应为 8～32 位数字", false
		}
	} else {
		req.RegAddress = ""
		req.RegPhone = ""
		req.BankName = ""
		req.BankAccount = ""
	}
	if !lo.Contains(cfg.Categories, req.Category) {
		return "请选择有效的开票类目", false
	}
	if !invoiceEmailRegex.MatchString(req.Email) {
		return "请填写有效的接收邮箱", false
	}
	return "", true
}

func startInvoiceEpayPurchase(c *gin.Context, app *model.InvoiceApplication, epayType string) (string, map[string]string, error) {
	if app == nil || app.TaxFee < 0.01 {
		return "", nil, errors.New("本次税费金额过低，无法发起在线支付")
	}
	client := GetEpayClient()
	if client == nil {
		return "", nil, errors.New("站点暂未配置在线支付通道")
	}
	if !operation_setting.ContainsPayMethod(epayType) {
		return "", nil, errors.New("所选支付方式不可用")
	}
	callBackAddress := service.GetCallbackAddress()
	returnUrl, err := url.Parse(callBackAddress + "/api/invoice/epay/return")
	if err != nil {
		return "", nil, errors.New("支付回调地址配置错误")
	}
	notifyUrl, err := url.Parse(callBackAddress + "/api/invoice/epay/notify")
	if err != nil {
		return "", nil, errors.New("支付回调地址配置错误")
	}
	uri, params, err := client.Purchase(&epay.PurchaseArgs{
		Type:           epayType,
		ServiceTradeNo: app.TaxTradeNo,
		Name:           fmt.Sprintf("INVTAX-%s", app.ApplicationNo),
		Money:          strconv.FormatFloat(app.TaxFee, 'f', 2, 64),
		Device:         epay.PC,
		NotifyUrl:      notifyUrl,
		ReturnUrl:      returnUrl,
	})
	if err != nil {
		return "", nil, errors.New("发起税费支付失败，请稍后重试")
	}
	return uri, params, nil
}

// CreateSelfInvoice POST /api/invoice
func CreateSelfInvoice(c *gin.Context) {
	if !invoiceEnabledForUser(c) {
		return
	}
	var req createInvoiceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "请求参数格式错误")
		return
	}
	cfg := operation_setting.GetInvoiceSettingSnapshot()
	if msg, ok := validateCreateInvoiceRequest(&req, cfg); !ok {
		common.ApiErrorMsg(c, msg)
		return
	}

	userId := c.GetInt("id")
	taxRate := cfg.NormalTaxRate
	if req.InvoiceType == model.InvoiceTypeSpecial {
		taxRate = cfg.SpecialTaxRate
	}

	payMethod := strings.TrimSpace(req.TaxPayMethod)
	taxTradeNo := ""
	epayType := ""

	if taxRate > 0 {
		allowed := availableInvoiceTaxPayMethods(cfg)
		matched := false
		for _, m := range allowed {
			if m.Key == payMethod {
				matched = true
				break
			}
		}
		if !matched {
			common.ApiErrorMsg(c, "请选择可用的税费支付方式")
			return
		}
		if strings.HasPrefix(payMethod, "epay:") {
			if !requirePaymentCompliance(c) {
				return
			}
			epayType = strings.TrimPrefix(payMethod, "epay:")
			taxTradeNo = fmt.Sprintf("INVTAX%dNO%s%d", userId, strings.ToUpper(common.GetRandomString(6)), time.Now().Unix())
		}
	} else {
		payMethod = model.InvoiceTaxPayFree
	}

	app, items, err := model.CreateInvoiceApplication(model.InvoiceCreateInput{
		UserId:       userId,
		OrderKeys:    req.OrderKeys,
		InvoiceType:  req.InvoiceType,
		TitleType:    req.TitleType,
		Title:        req.Title,
		TaxNo:        req.TaxNo,
		RegAddress:   req.RegAddress,
		RegPhone:     req.RegPhone,
		BankName:     req.BankName,
		BankAccount:  req.BankAccount,
		Category:     req.Category,
		Email:        req.Email,
		TaxPayMethod: payMethod,
		TaxTradeNo:   taxTradeNo,
	})
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvoiceInsufficientRechargedQuota):
			common.ApiErrorMsg(c, "可用充值余额不足（仅支持使用真实充值余额支付税费，赠送/签到/抽奖/返利等余额不可用于支付税费），请先充值或更换在线支付")
		case errors.Is(err, model.ErrInvoiceInsufficientQuota):
			common.ApiErrorMsg(c, "账户可用充值余额不足以支付本次税费，请先充值或更换支付方式")
		case errors.Is(err, model.ErrInvoiceOrderUnavailable):
			common.ApiErrorMsg(c, "所选订单中包含不可开票或已申请过的订单，请刷新页面后重试")
		case errors.Is(err, model.ErrInvoiceMinAmount):
			common.ApiErrorMsg(c, fmt.Sprintf("单次开票金额不能低于 ¥%.2f", cfg.MinAmount))
		case errors.Is(err, model.ErrInvoiceTooManyOrders):
			common.ApiErrorMsg(c, fmt.Sprintf("单次申请最多选择 %d 笔订单", cfg.MaxOrdersPerApply))
		case errors.Is(err, model.ErrInvoiceTooManyPending):
			common.ApiErrorMsg(c, "当前待支付税费的申请过多，请先完成支付或取消旧申请后再提交")
		default:
			common.ApiError(c, err)
		}
		return
	}

	resp := gin.H{
		"application": invoiceAppView(app, false),
		"orders":      items,
	}

	if app.Status == model.InvoiceStatusPendingPayment && epayType != "" {
		payURL, payParams, payErr := startInvoiceEpayPurchase(c, app, epayType)
		if payErr != nil {
			// 发起第三方支付失败则立即取消申请并释放锁定订单，避免用户卡单
			_, _ = model.CancelInvoiceApplication(app.Id, userId)
			common.ApiErrorMsg(c, payErr.Error())
			return
		}
		resp["payment"] = gin.H{
			"url":    payURL,
			"params": payParams,
		}
	} else if app.Status == model.InvoiceStatusPendingReview {
		service.NotifyInvoiceAdmin(app)
	}

	common.ApiSuccess(c, resp)
}

type paySelfInvoiceRequest struct {
	TaxPayMethod string `json:"tax_pay_method"`
}

// PaySelfInvoice POST /api/invoice/self/:id/pay
func PaySelfInvoice(c *gin.Context) {
	if !invoiceEnabledForUser(c) {
		return
	}
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	var req paySelfInvoiceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "请求参数格式错误")
		return
	}

	cfg := operation_setting.GetInvoiceSettingSnapshot()
	userId := c.GetInt("id")
	payMethod := strings.TrimSpace(req.TaxPayMethod)
	allowed := availableInvoiceTaxPayMethods(cfg)
	matched := false
	for _, m := range allowed {
		if m.Key == payMethod {
			matched = true
			break
		}
	}
	if !matched {
		common.ApiErrorMsg(c, "请选择可用的税费支付方式")
		return
	}

	if payMethod == model.InvoiceTaxPayBalance {
		app, err := model.PayPendingInvoiceWithBalance(id, userId)
		if err != nil {
			switch {
			case errors.Is(err, model.ErrInvoiceInsufficientRechargedQuota):
				common.ApiErrorMsg(c, "可用充值余额不足（仅支持使用真实充值余额支付税费，赠送/签到/抽奖/返利等余额不可用于支付税费）")
			case errors.Is(err, model.ErrInvoiceInsufficientQuota):
				common.ApiErrorMsg(c, "账户可用充值余额不足以支付本次税费")
			case errors.Is(err, model.ErrInvoiceExpired):
				_, _ = model.ExpirePendingPaymentInvoices(time.Now().Unix(), 50)
				common.ApiErrorMsg(c, "该申请支付已超时，订单已自动释放，请刷新后重新提交")
			case errors.Is(err, model.ErrInvoiceNotFound):
				common.ApiErrorMsg(c, "开票申请不存在")
			case errors.Is(err, model.ErrInvoiceStatusInvalid):
				common.ApiErrorMsg(c, "当前申请状态无需支付税费")
			default:
				common.ApiError(c, err)
			}
			return
		}
		service.NotifyInvoiceAdmin(app)
		common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, false)})
		return
	}

	if strings.HasPrefix(payMethod, "epay:") {
		if !requirePaymentCompliance(c) {
			return
		}
		epayType := strings.TrimPrefix(payMethod, "epay:")
		tradeNo := fmt.Sprintf("INVTAX%dNO%s%d", userId, strings.ToUpper(common.GetRandomString(6)), time.Now().Unix())
		app, err := model.UpdateInvoiceTaxTradeNo(id, userId, payMethod, tradeNo)
		if err != nil {
			if errors.Is(err, model.ErrInvoiceExpired) {
				_, _ = model.ExpirePendingPaymentInvoices(time.Now().Unix(), 50)
				common.ApiErrorMsg(c, "该申请支付已超时，订单已自动释放，请刷新后重新提交")
				return
			}
			common.ApiErrorMsg(c, "当前申请状态不支持重新支付")
			return
		}
		payURL, payParams, payErr := startInvoiceEpayPurchase(c, app, epayType)
		if payErr != nil {
			common.ApiErrorMsg(c, payErr.Error())
			return
		}
		common.ApiSuccess(c, gin.H{
			"application": invoiceAppView(app, false),
			"payment": gin.H{
				"url":    payURL,
				"params": payParams,
			},
		})
		return
	}

	common.ApiErrorMsg(c, "不支持的支付方式")
}

// CancelSelfInvoice POST /api/invoice/self/:id/cancel
func CancelSelfInvoice(c *gin.Context) {
	if !invoiceEnabledForUser(c) {
		return
	}
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	app, err := model.CancelInvoiceApplication(id, c.GetInt("id"))
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvoiceNotFound):
			common.ApiErrorMsg(c, "开票申请不存在")
		case errors.Is(err, model.ErrInvoiceStatusInvalid):
			common.ApiErrorMsg(c, "仅待支付税费的申请可取消")
		default:
			common.ApiError(c, err)
		}
		return
	}
	common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, false)})
}

// DownloadInvoiceFile GET /api/invoice/file/:id
func DownloadInvoiceFile(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	app, _, err := model.GetInvoiceApplicationById(id)
	if err != nil {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	userId := c.GetInt("id")
	role := c.GetInt("role")
	if app.UserId != userId && role < common.RoleAdminUser {
		c.AbortWithStatus(http.StatusForbidden)
		return
	}
	if app.InvoiceFilePath == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	fullPath := service.InvoiceFileFullPath(app.InvoiceFilePath)
	if fullPath == "" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	if _, err := os.Stat(fullPath); err != nil {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	ext := filepath.Ext(app.InvoiceFilePath)
	downloadName := app.InvoiceFileName
	if downloadName == "" {
		if ext == "" {
			ext = ".pdf"
		}
		downloadName = fmt.Sprintf("invoice-%s%s", app.ApplicationNo, ext)
	}
	fallbackASCII := fmt.Sprintf("invoice-%s%s", app.ApplicationNo, ext)
	mimeType := app.InvoiceFileMime
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Type", mimeType)
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q; filename*=UTF-8''%s",
		fallbackASCII,
		url.PathEscape(downloadName),
	))
	c.File(fullPath)
}

func extractInvoiceEpayParams(c *gin.Context) (map[string]string, error) {
	if c.Request.Method == http.MethodPost {
		if err := c.Request.ParseForm(); err != nil {
			return nil, err
		}
		return lo.Reduce(lo.Keys(c.Request.PostForm), func(r map[string]string, t string, i int) map[string]string {
			r[t] = c.Request.PostForm.Get(t)
			return r
		}, map[string]string{}), nil
	}
	return lo.Reduce(lo.Keys(c.Request.URL.Query()), func(r map[string]string, t string, i int) map[string]string {
		r[t] = c.Request.URL.Query().Get(t)
		return r
	}, map[string]string{}), nil
}

// InvoiceEpayNotify GET/POST /api/invoice/epay/notify
func InvoiceEpayNotify(c *gin.Context) {
	if !isEpayWebhookEnabled() {
		_, _ = c.Writer.Write([]byte("fail"))
		return
	}
	params, err := extractInvoiceEpayParams(c)
	if err != nil {
		_, _ = c.Writer.Write([]byte("fail"))
		return
	}
	client := GetEpayClient()
	if client == nil || len(params) == 0 {
		_, _ = c.Writer.Write([]byte("fail"))
		return
	}
	verifyInfo, err := client.Verify(params)
	if err != nil || !verifyInfo.VerifyStatus {
		_, _ = c.Writer.Write([]byte("fail"))
		return
	}
	if verifyInfo.TradeStatus == epay.StatusTradeSuccess {
		LockOrder(verifyInfo.ServiceTradeNo)
		defer UnlockOrder(verifyInfo.ServiceTradeNo)
		res, err := model.CompleteInvoiceEpayTax(verifyInfo.ServiceTradeNo, verifyInfo.Type, verifyInfo.Money)
		if err != nil {
			logger.LogError(c.Request.Context(), common.LogText("invoice epay notify failed trade_no=%s money=%s err=%v", verifyInfo.ServiceTradeNo, verifyInfo.Money, err))
			_, _ = c.Writer.Write([]byte("fail"))
			return
		}
		if res != nil && res.App != nil {
			if res.NeedsManualAlert {
				service.NotifyInvoiceAdminAlert(res.App, res.AlertMessage)
			} else if !res.AlreadyDone {
				service.NotifyInvoiceAdmin(res.App)
			}
		}
	}
	_, _ = c.Writer.Write([]byte("success"))
}

// InvoiceEpayReturn GET/POST /api/invoice/epay/return
// 同步回跳时即完成验签核销（与订阅支付一致），避免异步通知延迟导致用户落地页仍看到“待支付”。
func InvoiceEpayReturn(c *gin.Context) {
	params, err := extractInvoiceEpayParams(c)
	if err != nil || len(params) == 0 {
		c.Redirect(http.StatusFound, "/console/invoice")
		return
	}
	client := GetEpayClient()
	if client == nil {
		c.Redirect(http.StatusFound, "/console/invoice?pay=fail")
		return
	}
	verifyInfo, err := client.Verify(params)
	if err != nil || !verifyInfo.VerifyStatus {
		c.Redirect(http.StatusFound, "/console/invoice?pay=fail")
		return
	}
	if verifyInfo.TradeStatus == epay.StatusTradeSuccess {
		LockOrder(verifyInfo.ServiceTradeNo)
		defer UnlockOrder(verifyInfo.ServiceTradeNo)
		res, completeErr := model.CompleteInvoiceEpayTax(verifyInfo.ServiceTradeNo, verifyInfo.Type, verifyInfo.Money)
		if completeErr != nil {
			logger.LogError(c.Request.Context(), common.LogText("invoice epay return complete failed trade_no=%s money=%s err=%v", verifyInfo.ServiceTradeNo, verifyInfo.Money, completeErr))
			c.Redirect(http.StatusFound, "/console/invoice?pay=fail")
			return
		}
		if res != nil && res.App != nil {
			if res.NeedsManualAlert {
				service.NotifyInvoiceAdminAlert(res.App, res.AlertMessage)
				// 钱收到了但申请没推进（重复支付、金额不符、申请已关闭）：告诉用户等人工核对，别显示「支付成功」
				c.Redirect(http.StatusFound, "/console/invoice?pay=abnormal")
				return
			} else if !res.AlreadyDone {
				service.NotifyInvoiceAdmin(res.App)
			}
		}
		c.Redirect(http.StatusFound, "/console/invoice?pay=success")
		return
	}
	c.Redirect(http.StatusFound, "/console/invoice?pay=pending")
}

// ---- Admin APIs ----

func parseAdminInvoiceFilter(c *gin.Context) model.InvoiceListFilter {
	status := strings.TrimSpace(c.Query("status"))
	pendingRefund := status == "pending_refund" || c.Query("pending_refund") == "1" || c.Query("pending_refund") == "true"
	startTime, _ := strconv.ParseInt(strings.TrimSpace(c.Query("start_time")), 10, 64)
	endTime, _ := strconv.ParseInt(strings.TrimSpace(c.Query("end_time")), 10, 64)
	return model.InvoiceListFilter{
		Status:        status,
		InvoiceType:   strings.TrimSpace(c.Query("invoice_type")),
		Keyword:       strings.TrimSpace(c.Query("keyword")),
		StartTime:     startTime,
		EndTime:       endTime,
		PendingRefund: pendingRefund,
	}
}

// GetAdminInvoices GET /api/invoice/admin
func GetAdminInvoices(c *gin.Context) {
	_, _ = model.ExpirePendingPaymentInvoices(time.Now().Unix(), 50)
	pageInfo := common.GetPageQuery(c)
	filter := parseAdminInvoiceFilter(c)
	rows, total, err := model.GetAdminInvoiceApplications(filter, pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	items := make([]gin.H, 0, len(rows))
	for i := range rows {
		view := invoiceAppView(&rows[i].InvoiceApplication, true)
		view["username"] = rows[i].Username
		view["user_email"] = rows[i].UserEmail
		items = append(items, view)
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(items)
	common.ApiSuccess(c, pageInfo)
}

// GetAdminInvoiceStats GET /api/invoice/admin/stats
func GetAdminInvoiceStats(c *gin.Context) {
	stats, err := model.GetAdminInvoiceStats()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, stats)
}

// GetAdminInvoiceDetail GET /api/invoice/admin/:id
func GetAdminInvoiceDetail(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	app, items, err := model.GetInvoiceApplicationById(id)
	if err != nil {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	view := invoiceAppView(app, true)
	if user, err := model.GetUserById(app.UserId, false); err == nil && user != nil {
		view["username"] = user.Username
		view["user_email"] = user.Email
	}
	common.ApiSuccess(c, gin.H{
		"application": view,
		"orders":      items,
	})
}

// AdminIssueInvoice POST /api/invoice/admin/:id/issue
// 支持 multipart/form-data（上传电子发票 PDF/OFD/图片）或 JSON（仅填写外部下载链接/发票号）。
func AdminIssueInvoice(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, service.InvoiceFileMaxBytes+(1<<20))

	var (
		invoiceNo          string
		hasInvoiceNo       bool
		invoiceDownloadURL string
		hasDownloadURL     bool
		adminNote          string
		hasAdminNote       bool
		removeFile         bool
		sendEmail          = true
		savedFile          *service.SavedInvoiceFile
	)

	if strings.HasPrefix(c.ContentType(), "multipart/") {
		form, formErr := c.MultipartForm()
		if formErr != nil {
			common.ApiErrorMsg(c, "上传内容解析失败，请确认文件大小不超过 10MB")
			return
		}
		if vals, ok := form.Value["invoice_no"]; ok {
			hasInvoiceNo = true
			if len(vals) > 0 {
				invoiceNo = strings.TrimSpace(vals[0])
			}
		}
		if vals, ok := form.Value["invoice_download_url"]; ok {
			hasDownloadURL = true
			if len(vals) > 0 {
				invoiceDownloadURL = strings.TrimSpace(vals[0])
			}
		}
		if vals, ok := form.Value["admin_note"]; ok {
			hasAdminNote = true
			if len(vals) > 0 {
				adminNote = strings.TrimSpace(vals[0])
			}
		}
		if rawRemove := strings.TrimSpace(c.PostForm("remove_file")); rawRemove == "true" || rawRemove == "1" {
			removeFile = true
		}
		if rawSend := strings.TrimSpace(c.PostForm("send_email")); rawSend != "" {
			sendEmail = rawSend == "true" || rawSend == "1"
		}
		if files := form.File["file"]; len(files) > 0 {
			sf, saveErr := service.SaveUploadedInvoiceFile(files[0])
			if saveErr != nil {
				common.ApiErrorMsg(c, saveErr.Error())
				return
			}
			savedFile = sf
		}
	} else {
		var body struct {
			InvoiceNo          *string `json:"invoice_no"`
			InvoiceDownloadUrl *string `json:"invoice_download_url"`
			AdminNote          *string `json:"admin_note"`
			RemoveFile         bool    `json:"remove_file"`
			SendEmail          *bool   `json:"send_email"`
		}
		if err := c.ShouldBindJSON(&body); err != nil {
			common.ApiErrorMsg(c, "请求参数格式错误")
			return
		}
		if body.InvoiceNo != nil {
			hasInvoiceNo = true
			invoiceNo = strings.TrimSpace(*body.InvoiceNo)
		}
		if body.InvoiceDownloadUrl != nil {
			hasDownloadURL = true
			invoiceDownloadURL = strings.TrimSpace(*body.InvoiceDownloadUrl)
		}
		if body.AdminNote != nil {
			hasAdminNote = true
			adminNote = strings.TrimSpace(*body.AdminNote)
		}
		removeFile = body.RemoveFile
		if body.SendEmail != nil {
			sendEmail = *body.SendEmail
		}
	}

	if invoiceDownloadURL != "" {
		u, parseErr := url.Parse(invoiceDownloadURL)
		if parseErr != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			if savedFile != nil {
				service.RemoveInvoiceFile(savedFile.StoragePath)
			}
			common.ApiErrorMsg(c, "外部下载链接必须是有效的 http/https 地址")
			return
		}
	}

	in := model.InvoiceIssueInput{
		AdminId:            c.GetInt("id"),
		InvoiceNo:          invoiceNo,
		HasInvoiceNo:       hasInvoiceNo,
		InvoiceDownloadUrl: invoiceDownloadURL,
		HasDownloadUrl:     hasDownloadURL,
		AdminNote:          adminNote,
		HasAdminNote:       hasAdminNote,
		RemoveFile:         removeFile,
	}
	if savedFile != nil {
		in.InvoiceFilePath = savedFile.StoragePath
		in.InvoiceFileName = savedFile.FileName
		in.InvoiceFileMime = savedFile.Mime
		in.InvoiceFileSize = savedFile.Size
	}

	app, oldFilePath, err := model.IssueInvoiceApplication(id, in)
	if err != nil {
		if savedFile != nil {
			service.RemoveInvoiceFile(savedFile.StoragePath)
		}
		switch {
		case errors.Is(err, model.ErrInvoiceNotFound):
			common.ApiErrorMsg(c, "开票申请不存在")
		case errors.Is(err, model.ErrInvoiceStatusInvalid):
			common.ApiErrorMsg(c, "当前申请状态不允许开具发票")
		default:
			common.ApiErrorMsg(c, err.Error())
		}
		return
	}

	if oldFilePath != "" && oldFilePath != app.InvoiceFilePath {
		service.RemoveInvoiceFile(oldFilePath)
	}
	service.NotifyInvoiceUserIssued(app, sendEmail)

	common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, true)})
}

// AdminRejectInvoice POST /api/invoice/admin/:id/reject
func AdminRejectInvoice(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	var body struct {
		Reason    string `json:"reason"`
		AdminNote string `json:"admin_note"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		common.ApiErrorMsg(c, "请求参数格式错误")
		return
	}
	if strings.TrimSpace(body.Reason) == "" {
		common.ApiErrorMsg(c, "请填写驳回原因")
		return
	}

	app, err := model.RejectInvoiceApplication(id, c.GetInt("id"), body.Reason, body.AdminNote)
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvoiceNotFound):
			common.ApiErrorMsg(c, "开票申请不存在")
		case errors.Is(err, model.ErrInvoiceStatusInvalid):
			common.ApiErrorMsg(c, "仅审核中的申请可驳回")
		default:
			common.ApiError(c, err)
		}
		return
	}

	service.NotifyInvoiceUserRejected(app)
	common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, true)})
}

// AdminCancelInvoice POST /api/invoice/admin/:id/cancel
func AdminCancelInvoice(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	app, err := model.CancelInvoiceApplication(id, 0)
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvoiceNotFound):
			common.ApiErrorMsg(c, "开票申请不存在")
		case errors.Is(err, model.ErrInvoiceStatusInvalid):
			common.ApiErrorMsg(c, "仅待支付税费的申请可取消")
		default:
			common.ApiError(c, err)
		}
		return
	}
	common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, true)})
}

// AdminMarkInvoiceTaxRefunded POST /api/invoice/admin/:id/mark-refunded
func AdminMarkInvoiceTaxRefunded(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	var body struct {
		Note string `json:"note"`
	}
	_ = c.ShouldBindJSON(&body)

	app, err := model.MarkInvoiceTaxRefunded(id, c.GetInt("id"), body.Note)
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvoiceNotFound):
			common.ApiErrorMsg(c, "开票申请不存在")
		case errors.Is(err, model.ErrInvoiceStatusInvalid):
			common.ApiErrorMsg(c, "当前申请无需人工退款或已标记退款")
		default:
			common.ApiError(c, err)
		}
		return
	}
	common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, true)})
}

// AdminUpdateInvoiceNote PUT /api/invoice/admin/:id/note
func AdminUpdateInvoiceNote(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	var body struct {
		AdminNote string `json:"admin_note"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		common.ApiErrorMsg(c, "请求参数格式错误")
		return
	}
	app, err := model.UpdateInvoiceAdminNote(id, body.AdminNote)
	if err != nil {
		common.ApiErrorMsg(c, "开票申请不存在")
		return
	}
	common.ApiSuccess(c, gin.H{"application": invoiceAppView(app, true)})
}

func safeInvoiceCSVCell(v string) string {
	s := strings.ReplaceAll(v, "\r\n", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	if s != "" && (s[0] == '=' || s[0] == '+' || s[0] == '-' || s[0] == '@' || s[0] == '\t') {
		return "'" + s
	}
	return s
}

func invoiceStatusLabelCN(st string) string {
	switch st {
	case model.InvoiceStatusPendingPayment:
		return "待支付税费"
	case model.InvoiceStatusPendingReview:
		return "审核中"
	case model.InvoiceStatusIssued:
		return "已开票"
	case model.InvoiceStatusRejected:
		return "已驳回"
	case model.InvoiceStatusCancelled:
		return "已取消"
	default:
		return st
	}
}

// AdminExportInvoices GET /api/invoice/admin/export
func AdminExportInvoices(c *gin.Context) {
	filter := parseAdminInvoiceFilter(c)
	rows, _, err := model.GetAdminInvoiceApplications(filter, nil)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	ids := make([]int, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.Id)
	}
	itemsMap, _ := model.GetInvoiceOrderItemsByAppIds(ids)

	cst := time.FixedZone("CST", 8*3600)
	fmtTime := func(ts int64) string {
		if ts <= 0 {
			return ""
		}
		return time.Unix(ts, 0).In(cst).Format("2006-01-02 15:04:05")
	}

	filename := fmt.Sprintf("invoices-%s.csv", time.Now().In(cst).Format("20060102-1504"))
	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	_, _ = c.Writer.Write([]byte("\xEF\xBB\xBF"))

	w := csv.NewWriter(c.Writer)
	_ = w.Write([]string{
		"申请ID", "申请单号", "状态", "用户名", "发票类型", "抬头类型", "发票抬头", "纳税人识别号",
		"注册地址", "注册电话", "开户银行", "银行账号", "开票类目", "接收邮箱",
		"订单数", "开票金额(CNY)", "税率(%)", "税费(CNY)", "税费支付方式", "税费退款状态",
		"关联订单", "发票号码", "申请时间", "税费支付时间", "开票时间", "驳回原因", "内部备注",
	})
	for _, r := range rows {
		invType := "增值税普通发票"
		if r.InvoiceType == model.InvoiceTypeSpecial {
			invType = "增值税专用发票"
		}
		titleType := "企业"
		if r.TitleType == model.InvoiceTitlePersonal {
			titleType = "个人"
		}
		refundLabel := ""
		if r.TaxPaidAt > 0 && r.TaxFee > 0 {
			if r.TaxRefunded {
				refundLabel = "已退还"
			} else if r.Status == model.InvoiceStatusRejected || r.Status == model.InvoiceStatusCancelled {
				refundLabel = "待人工退款"
			}
		}
		orderNos := make([]string, 0, len(itemsMap[r.Id]))
		for _, it := range itemsMap[r.Id] {
			orderNos = append(orderNos, fmt.Sprintf("%s(¥%.2f)", it.OrderNo, it.OrderAmount))
		}
		_ = w.Write([]string{
			fmt.Sprintf("#%d", r.Id),
			safeInvoiceCSVCell(r.ApplicationNo),
			invoiceStatusLabelCN(r.Status),
			safeInvoiceCSVCell(r.Username),
			invType,
			titleType,
			safeInvoiceCSVCell(r.Title),
			safeInvoiceCSVCell(r.TaxNo),
			safeInvoiceCSVCell(r.RegAddress),
			safeInvoiceCSVCell(r.RegPhone),
			safeInvoiceCSVCell(r.BankName),
			safeInvoiceCSVCell(r.BankAccount),
			safeInvoiceCSVCell(r.Category),
			safeInvoiceCSVCell(r.Email),
			strconv.Itoa(r.OrderCount),
			fmt.Sprintf("%.2f", r.InvoiceAmount),
			fmt.Sprintf("%.2f", r.TaxRate),
			fmt.Sprintf("%.2f", r.TaxFee),
			safeInvoiceCSVCell(r.TaxPayMethod),
			refundLabel,
			safeInvoiceCSVCell(strings.Join(orderNos, " ; ")),
			safeInvoiceCSVCell(r.InvoiceNo),
			fmtTime(r.CreatedAt),
			fmtTime(r.TaxPaidAt),
			fmtTime(r.IssuedAt),
			safeInvoiceCSVCell(r.RejectReason),
			safeInvoiceCSVCell(r.AdminNote),
		})
	}
	w.Flush()
}

// GetAdminInvoiceConfig GET /api/invoice/admin/config
func GetAdminInvoiceConfig(c *gin.Context) {
	cfg := operation_setting.GetInvoiceSettingSnapshot()
	common.ApiSuccess(c, gin.H{
		"config":          cfg,
		"tax_quota_price": operation_setting.EffectiveInvoiceTaxQuotaPrice(),
		"epay_available":  isEpayTopUpEnabled(),
	})
}

// UpdateAdminInvoiceConfig PUT /api/invoice/admin/config
func UpdateAdminInvoiceConfig(c *gin.Context) {
	var req operation_setting.InvoiceSetting
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "配置参数格式错误")
		return
	}
	if req.NormalTaxRate < 0 || req.NormalTaxRate > 50 || req.SpecialTaxRate < 0 || req.SpecialTaxRate > 50 {
		common.ApiErrorMsg(c, "税率须在 0%～50% 之间")
		return
	}
	if req.MinAmount < 0 {
		common.ApiErrorMsg(c, "最低开票金额不能为负数")
		return
	}
	if req.MinTaxFee < 0 || req.MinTaxFee > 10000 {
		common.ApiErrorMsg(c, "单次最低税费须在 0～10000 元之间")
		return
	}
	if req.EligibleDays < 0 || req.EligibleDays > 3650 {
		common.ApiErrorMsg(c, "可开票订单天数须在 0～3650 之间")
		return
	}
	if req.MaxOrdersPerApply < 1 || req.MaxOrdersPerApply > 500 {
		common.ApiErrorMsg(c, "单次申请订单上限须在 1～500 之间")
		return
	}
	if req.PayExpireMinutes < 5 || req.PayExpireMinutes > 1440 {
		common.ApiErrorMsg(c, "税费支付超时时间须在 5～1440 分钟之间")
		return
	}
	if (req.NormalTaxRate > 0 || (req.AllowSpecial && req.SpecialTaxRate > 0)) &&
		!req.AllowBalanceTaxPay && !req.AllowEpayTaxPay {
		common.ApiErrorMsg(c, "税率大于 0 时，请至少开启一种税费支付方式（充值余额或易支付）")
		return
	}

	catsJSON, _ := json.Marshal(req.Categories)
	risksJSON, _ := json.Marshal(req.RiskNoticeItems)

	updates := map[string]string{
		"invoice_setting.enabled":               strconv.FormatBool(req.Enabled),
		"invoice_setting.normal_tax_rate":       strconv.FormatFloat(req.NormalTaxRate, 'f', -1, 64),
		"invoice_setting.special_tax_rate":      strconv.FormatFloat(req.SpecialTaxRate, 'f', -1, 64),
		"invoice_setting.allow_special":         strconv.FormatBool(req.AllowSpecial),
		"invoice_setting.allow_personal":        strconv.FormatBool(req.AllowPersonal),
		"invoice_setting.min_amount":            strconv.FormatFloat(req.MinAmount, 'f', -1, 64),
		"invoice_setting.min_tax_fee":           strconv.FormatFloat(req.MinTaxFee, 'f', -1, 64),
		"invoice_setting.eligible_days":         strconv.Itoa(req.EligibleDays),
		"invoice_setting.max_orders_per_apply":  strconv.Itoa(req.MaxOrdersPerApply),
		"invoice_setting.categories":            string(catsJSON),
		"invoice_setting.allow_balance_tax_pay": strconv.FormatBool(req.AllowBalanceTaxPay),
		"invoice_setting.allow_epay_tax_pay":    strconv.FormatBool(req.AllowEpayTaxPay),
		"invoice_setting.pay_expire_minutes":    strconv.Itoa(req.PayExpireMinutes),
		"invoice_setting.include_redemptions":   strconv.FormatBool(req.IncludeRedemptions),
		"invoice_setting.include_usd_orders":    strconv.FormatBool(req.IncludeUSDOrders),
		"invoice_setting.risk_notice_items":     string(risksJSON),
		"invoice_setting.notify_admin":          strconv.FormatBool(req.NotifyAdmin),
		"invoice_setting.notify_user":           strconv.FormatBool(req.NotifyUser),
	}
	for k, v := range updates {
		if err := model.UpdateOption(k, v); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	common.ApiSuccess(c, gin.H{
		"config": operation_setting.GetInvoiceSettingSnapshot(),
	})
}
