package model

import (
	"errors"
	"fmt"
	"maps"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// affiliateRebateHook 在 topup 成功 commit 后调用。
// 由 service 包通过 SetAffiliateRebateHook 注入，避免 model -> service 反向依赖循环。
var affiliateRebateHook func(*TopUp) error

// SetAffiliateRebateHook 注入返利触发器；service 包初始化时调用。
func SetAffiliateRebateHook(h func(*TopUp) error) {
	affiliateRebateHook = h
}

// fireAffiliateRebate 安全触发钩子（仅成功状态）。
func fireAffiliateRebate(topUp *TopUp) {
	if topUp == nil {
		return
	}
	if topUp.Status != common.TopUpStatusSuccess {
		return
	}
	if affiliateRebateHook != nil {
		if err := affiliateRebateHook(topUp); err != nil {
			common.SysLog(fmt.Sprintf("affiliate rebate hook error (topup #%d): %v", topUp.Id, err))
		}
	}
	fireLotteryTickets(topUp)
}

func fireLotteryTickets(topUp *TopUp) {
	if topUp == nil || topUp.TradeNo == "" || topUp.UserId <= 0 {
		return
	}
	if err := GrantLotteryTicketsForSuccessfulTopUp(nil, topUp.UserId, topUp.TradeNo, topUp.Money, topUp.PaymentMethod); err != nil {
		common.SysLog(fmt.Sprintf("lottery ticket grant error (topup #%d trade %s): %v", topUp.Id, topUp.TradeNo, err))
	}
}

// FireAffiliateRebate 公开导出版本，供 controller 包在第三方支付回调成功后触发返利。
// 注意：仅当 topUp.Status 为 success 时才会触发；钩子未注册时为 no-op。
func FireAffiliateRebate(topUp *TopUp) {
	fireAffiliateRebate(topUp)
}

type TopUp struct {
	Id              int     `json:"id"`
	UserId          int     `json:"user_id" gorm:"index"`
	Amount          int64   `json:"amount"`
	Money           float64 `json:"money"`
	TradeNo         string  `json:"trade_no" gorm:"unique;type:varchar(255);index"`
	PaymentMethod   string  `json:"payment_method" gorm:"type:varchar(50)"`
	PaymentProvider string  `json:"payment_provider" gorm:"type:varchar(50);default:''"`
	CreateTime      int64   `json:"create_time"`
	CompleteTime    int64   `json:"complete_time"`
	Status          string  `json:"status"`
	// 本站：充值赠送的额度。下单时按当时的赠送规则算好存进来，到账时和充值额度一起加；
	// 之后改规则不影响已下的单。邀请返利、抽奖次数仍按实付金额 Money 算，不含赠送。
	BonusQuota int `json:"bonus_quota" gorm:"default:0"`

	// 以下两个字段不入库（gorm:"-"），由 controller 按 payment_method 现算后下发。
	// Money 的币种取决于支付渠道，前端不下发就只能猜 —— 原先账单列表把所有金额
	// 都硬编码成 ¥，Stripe 订单会把 $73 显示成 ¥73。收据合并时也要靠它拦混币种。
	CurrencyCode   string `json:"currency_code" gorm:"-"`
	CurrencySymbol string `json:"currency_symbol" gorm:"-"`
}

const (
	PaymentMethodStripe       = "stripe"
	PaymentMethodCreem        = "creem"
	PaymentMethodWaffo        = "waffo"
	PaymentMethodWaffoPancake = "waffo_pancake"
	PaymentMethodBalance      = "balance"
)

const (
	PaymentProviderEpay         = "epay"
	PaymentProviderStripe       = "stripe"
	PaymentProviderCreem        = "creem"
	PaymentProviderWaffo        = "waffo"
	PaymentProviderWaffoPancake = "waffo_pancake"
	PaymentProviderBalance      = "balance"
)

var (
	ErrPaymentMethodMismatch = errors.New("payment method mismatch")
	ErrTopUpNotFound         = errors.New("topup not found")
	ErrTopUpStatusInvalid    = errors.New("topup status invalid")
	// The quota errors reach the web console, so they carry message keys.
	ErrInvalidTopUpQuota        error = common.NewMessage("Invalid top-up quota")
	ErrTopUpQuotaLimitExceeded  error = common.NewMessage("Top-up quota limit exceeded")
	ErrWalletQuotaLimitExceeded error = common.NewMessage("Wallet quota limit exceeded")
)

// topUpBonusQuota 订单上记的赠送额度；异常值（负数）按 0 处理。
func topUpBonusQuota(topUp *TopUp) int {
	if topUp == nil || topUp.BonusQuota < 0 {
		return 0
	}
	return topUp.BonusQuota
}

// topUpSucceededMessage 在线充值成功的日志文案；有赠送时注明其中赠送多少。
func topUpSucceededMessage(quotaToAdd int, bonusQuota int, amount string) *common.Message {
	if bonusQuota > 0 {
		return common.NewMessage("Online top-up succeeded, amount added: {{quota}} (including bonus {{bonus}}), payment amount: {{amount}}", map[string]any{"quota": logger.FormatQuota(quotaToAdd), "bonus": logger.FormatQuota(bonusQuota), "amount": amount})
	}
	return common.NewMessage("Online top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"quota": logger.FormatQuota(quotaToAdd), "amount": amount})
}

func (topUp *TopUp) Insert() error {
	var err error
	err = DB.Create(topUp).Error
	return err
}

func topUpQuotaMaxCurrent(creditedQuota int) (int, error) {
	if creditedQuota <= 0 || creditedQuota > common.MaxWalletQuota {
		return 0, ErrInvalidTopUpQuota
	}
	return common.MaxWalletQuota - creditedQuota, nil
}

// ValidateTopUpQuotaCapacity performs the user-facing pre-payment check. The
// settlement path repeats the same invariant with an atomic conditional
// update, because the wallet balance can change after checkout creation.
func ValidateTopUpQuotaCapacity(userId int, creditedQuota int) error {
	maxCurrentQuota, err := topUpQuotaMaxCurrent(creditedQuota)
	if err != nil {
		return err
	}

	var user User
	if err := DB.Select("quota").Where("id = ?", userId).First(&user).Error; err != nil {
		return err
	}
	if user.Quota > maxCurrentQuota {
		return ErrTopUpQuotaLimitExceeded
	}
	return nil
}

// creditTopUpQuota atomically enforces the wallet ceiling while adding quota.
// Keeping the predicate and increment in one UPDATE prevents two
// concurrent callbacks from both passing a separate read/check.
func creditTopUpQuota(tx *gorm.DB, userId int, creditedQuota int, updates map[string]any) error {
	return creditTopUpQuotaWithRecharged(tx, userId, creditedQuota, 0, 0, updates)
}

// creditTopUpQuotaWithRecharged 在给用户加余额的同时，把其中属于真实付费充值的部分累加到 recharged_quota。
// 赠送额度（满赠 bonus、兑换码、抽奖、签到、返利等）不计入可支付税费的充值余额：
// 只要本次有赠送部分（creditedQuota > rechargedQuota），先把 recharged_quota 压到加钱之前的余额。
// topUpId > 0 时在同一事务里写入 top_up_recharged_credits，表示这笔充值单已计入，补记任务不会再算一次。
func creditTopUpQuotaWithRecharged(tx *gorm.DB, userId int, creditedQuota int, rechargedQuota int, topUpId int, updates map[string]any) error {
	maxCurrentQuota, err := topUpQuotaMaxCurrent(creditedQuota)
	if err != nil {
		return err
	}
	if rechargedQuota < 0 {
		rechargedQuota = 0
	}
	if rechargedQuota > creditedQuota {
		rechargedQuota = creditedQuota
	}
	touchRecharged := true
	if topUpId > 0 {
		inserted, err := markTopUpRechargedCreditTx(tx, topUpId, userId, int64(rechargedQuota), topUpRechargedCreditSourceLive)
		if err != nil {
			return err
		}
		// 已被补记任务计入过（正常流程不会发生）：这次只加余额，recharged_quota 不再动
		touchRecharged = inserted
	}
	if !touchRecharged {
		rechargedQuota = 0
	} else if creditedQuota > rechargedQuota {
		if err := clampRechargedQuotaBeforeGiftTx(tx, userId); err != nil {
			return err
		}
	}

	updateFields := make(map[string]any, len(updates)+2)
	maps.Copy(updateFields, updates)
	updateFields["quota"] = gorm.Expr("quota + ?", creditedQuota)
	if rechargedQuota > 0 {
		updateFields["recharged_quota"] = gorm.Expr("recharged_quota + ?", rechargedQuota)
	}

	result := tx.Model(&User{}).
		Where("id = ? AND quota <= ?", userId, maxCurrentQuota).
		Updates(updateFields)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 1 {
		return nil
	}

	var count int64
	if err := tx.Model(&User{}).Where("id = ?", userId).Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return gorm.ErrRecordNotFound
	}
	return ErrTopUpQuotaLimitExceeded
}

func (topUp *TopUp) Update() error {
	var err error
	err = DB.Save(topUp).Error
	return err
}

func GetTopUpById(id int) *TopUp {
	var topUp *TopUp
	var err error
	err = DB.Where("id = ?", id).First(&topUp).Error
	if err != nil {
		return nil
	}
	return topUp
}

func GetTopUpByTradeNo(tradeNo string) *TopUp {
	var topUp *TopUp
	var err error
	err = DB.Where("trade_no = ?", tradeNo).First(&topUp).Error
	if err != nil {
		return nil
	}
	return topUp
}

func UpdatePendingTopUpStatus(tradeNo string, expectedPaymentProvider string, targetStatus string) error {
	if tradeNo == "" {
		return errors.New("payment order number not provided")
	}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	return DB.Transaction(func(tx *gorm.DB) error {
		topUp := &TopUp{}
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(topUp).Error; err != nil {
			return ErrTopUpNotFound
		}
		if expectedPaymentProvider != "" && topUp.PaymentProvider != expectedPaymentProvider {
			return ErrPaymentMethodMismatch
		}
		if topUp.Status != common.TopUpStatusPending {
			return ErrTopUpStatusInvalid
		}

		topUp.Status = targetStatus
		return tx.Save(topUp).Error
	})
}

// RechargeEpay 原子完成易支付订单：订单行锁、状态校验、成功更新与用户额度增加
// 在同一个事务内完成，因此同一订单的并发/重复回调（包括多实例部署下）最多充值一次。
// alreadyDone=true 表示订单此前已完成，本次为幂等重复回调。
// 进程内的 LockOrder 只是优化，正确性由本函数的数据库行锁保证。
func RechargeEpay(tradeNo string, actualPaymentMethod string, callerIp string) (alreadyDone bool, err error) {
	if tradeNo == "" {
		return false, errors.New("payment order number not provided")
	}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	var quotaToAdd int
	topUp := &TopUp{}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(topUp).Error; err != nil {
			return ErrTopUpNotFound
		}
		if topUp.PaymentProvider != PaymentProviderEpay {
			return ErrPaymentMethodMismatch
		}
		if topUp.Status == common.TopUpStatusSuccess {
			alreadyDone = true
			return nil
		}
		if topUp.Status != common.TopUpStatusPending {
			return ErrTopUpStatusInvalid
		}
		if actualPaymentMethod != "" && topUp.PaymentMethod != actualPaymentMethod {
			topUp.PaymentMethod = actualPaymentMethod
		}
		var quotaErr error
		baseQuota, baseErr := common.WalletQuotaFromDecimalStrict(
			decimal.NewFromInt(topUp.Amount).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
		)
		if baseErr != nil || baseQuota <= 0 {
			return ErrInvalidTopUpQuota
		}
		quotaToAdd, quotaErr = common.WalletQuotaFromDecimalStrict(
			decimal.NewFromInt(int64(baseQuota)).Add(decimal.NewFromInt(int64(topUpBonusQuota(topUp)))),
		)
		if quotaErr != nil || quotaToAdd <= 0 {
			return ErrInvalidTopUpQuota
		}
		topUp.CompleteTime = common.GetTimestamp()
		topUp.Status = common.TopUpStatusSuccess
		if err := tx.Save(topUp).Error; err != nil {
			return err
		}
		// 仅真实付费部分（baseQuota，不含满赠 bonus）计入 recharged_quota
		return creditTopUpQuotaWithRecharged(tx, topUp.UserId, quotaToAdd, baseQuota, topUp.Id, nil)
	})
	if err != nil {
		if !errors.Is(err, ErrTopUpNotFound) && !errors.Is(err, ErrPaymentMethodMismatch) && !errors.Is(err, ErrTopUpStatusInvalid) {
			common.SysError(common.LogText("epay topup failed: %s", err.Error()))
		}
		return false, err
	}
	if alreadyDone {
		return true, nil
	}
	syncCreditUserQuotaCache(topUp.UserId, quotaToAdd, common.LogText("epay topup"))

	common.SysLog(common.LogText("Epay top-up succeeded trade_no=%s user_id=%d quota_to_add=%d money=%.2f", topUp.TradeNo, topUp.UserId, quotaToAdd, topUp.Money))
	RecordTopupLog(topUp.UserId, topUpSucceededMessage(quotaToAdd, topUpBonusQuota(topUp), fmt.Sprintf("%f", topUp.Money)), callerIp, topUp.PaymentMethod, PaymentProviderEpay)
	// 本站定制：邀请返利。事务已提交且不是重复回调（alreadyDone 在上面已返回），只会触发一次。
	fireAffiliateRebate(topUp)
	return false, nil
}

func Recharge(referenceId string, customerId string, callerIp string) (err error) {
	if referenceId == "" {
		return errors.New("payment order number not provided")
	}

	var quota int
	topUp := &TopUp{}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	err = DB.Transaction(func(tx *gorm.DB) error {
		err := lockForUpdate(tx).Where(refCol+" = ?", referenceId).First(topUp).Error
		if err != nil {
			return errors.New("top-up order not found")
		}

		if topUp.PaymentProvider != PaymentProviderStripe {
			return ErrPaymentMethodMismatch
		}

		if topUp.Status != common.TopUpStatusPending {
			return errors.New("invalid top-up order status")
		}

		topUp.CompleteTime = common.GetTimestamp()
		topUp.Status = common.TopUpStatusSuccess
		err = tx.Save(topUp).Error
		if err != nil {
			return err
		}

		quota, err = common.WalletQuotaFromDecimalStrict(
			decimal.NewFromFloat(topUp.Money).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
		)
		if err != nil || quota <= 0 {
			return ErrInvalidTopUpQuota
		}
		return creditTopUpQuotaWithRecharged(tx, topUp.UserId, quota, quota, topUp.Id, map[string]any{
			"stripe_customer": customerId,
		})
	})

	if err != nil {
		common.SysError(common.LogText("topup failed: %s", err.Error()))
		return errors.New("top-up failed")
	}
	syncCreditUserQuotaCache(topUp.UserId, quota, common.LogText("stripe topup"))

	RecordTopupLog(topUp.UserId, common.NewMessage("Online top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"quota": logger.FormatQuota(quota), "amount": topUp.Amount}), callerIp, topUp.PaymentMethod, PaymentMethodStripe)

	fireAffiliateRebate(topUp)

	return nil
}

// topUpQueryWindowSeconds 限制充值记录查询的时间窗口（秒），0 表示不限制。
//
// 本站 12-11：上游 b2e62a44e（04-18）把用户侧充值记录限制在最近 30 天，结果 30 天内没充值的
// 老用户「充值记录」是空的（用户 spring 反馈没有支付记录；当时有 655 个付过款的用户受影响），
// 管理员按用户「开具收据」也只能选 30 天内的订单。查询都按 user_id 走索引，单个用户最多几百条，
// 不需要时间窗口；上游同一提交里的 LIKE 转义和 COUNT 上限这些防刷措施保留。
const topUpQueryWindowSeconds int64 = 0

// topUpQueryCutoff 返回允许查询的最早 create_time（秒级 Unix 时间戳）；不限制时返回 0。
func topUpQueryCutoff() int64 {
	if topUpQueryWindowSeconds <= 0 {
		return 0
	}
	return common.GetTimestamp() - topUpQueryWindowSeconds
}

func GetUserTopUps(userId int, pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	// Start transaction
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	cutoff := topUpQueryCutoff()

	// Get total count within transaction
	err = tx.Model(&TopUp{}).Where("user_id = ? AND create_time >= ?", userId, cutoff).Count(&total).Error
	if err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	// Get paginated topups within same transaction
	err = tx.Where("user_id = ? AND create_time >= ?", userId, cutoff).Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error
	if err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	// Commit transaction
	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}

	return topups, total, nil
}

// GetAllTopUps 获取全平台的充值记录（管理员使用，不限制时间窗口）
func GetAllTopUps(pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	if err = tx.Model(&TopUp{}).Count(&total).Error; err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	if err = tx.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error; err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}

	return topups, total, nil
}

// searchTopUpCountHardLimit 搜索充值记录时 COUNT 的安全上限，
// 防止对超大表执行无界 COUNT 触发 DoS。
const searchTopUpCountHardLimit = 10000

// SearchUserTopUps 按订单号搜索某用户的充值记录
func SearchUserTopUps(userId int, keyword string, pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	query := tx.Model(&TopUp{}).Where("user_id = ? AND create_time >= ?", userId, topUpQueryCutoff())
	if keyword != "" {
		pattern, perr := sanitizeLikePattern(keyword)
		if perr != nil {
			tx.Rollback()
			return nil, 0, perr
		}
		query = query.Where("trade_no LIKE ? ESCAPE '!'", pattern)
	}

	if err = query.Limit(searchTopUpCountHardLimit).Count(&total).Error; err != nil {
		tx.Rollback()
		common.SysError(common.LogText("failed to count search topups: %s", err.Error()))
		return nil, 0, common.NewMessage("Failed to search top-up records")
	}

	if err = query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error; err != nil {
		tx.Rollback()
		common.SysError(common.LogText("failed to search topups: %s", err.Error()))
		return nil, 0, common.NewMessage("Failed to search top-up records")
	}

	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}
	return topups, total, nil
}

// SearchAllTopUps 按订单号搜索全平台充值记录（管理员使用，不限制时间窗口）
func SearchAllTopUps(keyword string, pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	query := tx.Model(&TopUp{})
	if keyword != "" {
		pattern, perr := sanitizeLikePattern(keyword)
		if perr != nil {
			tx.Rollback()
			return nil, 0, perr
		}
		query = query.Where("trade_no LIKE ? ESCAPE '!'", pattern)
	}

	if err = query.Limit(searchTopUpCountHardLimit).Count(&total).Error; err != nil {
		tx.Rollback()
		common.SysError(common.LogText("failed to count search topups: %s", err.Error()))
		return nil, 0, common.NewMessage("Failed to search top-up records")
	}

	if err = query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error; err != nil {
		tx.Rollback()
		common.SysError(common.LogText("failed to search topups: %s", err.Error()))
		return nil, 0, common.NewMessage("Failed to search top-up records")
	}

	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}
	return topups, total, nil
}

// ManualCompleteTopUp 管理员手动完成订单并给用户充值
func ManualCompleteTopUp(tradeNo string, callerIp string) error {
	if tradeNo == "" {
		return common.NewMessage("Order number not provided")
	}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	var userId int
	var quotaToAdd int
	var bonusQuota int
	var payMoney float64
	var paymentMethod string

	err := DB.Transaction(func(tx *gorm.DB) error {
		topUp := &TopUp{}
		// 行级锁，避免并发补单
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(topUp).Error; err != nil {
			return common.NewMessage("Top-up order does not exist")
		}

		// 幂等处理：已成功直接返回
		if topUp.Status == common.TopUpStatusSuccess {
			return nil
		}

		if topUp.Status != common.TopUpStatusPending {
			return common.NewMessage("Order is not pending payment and cannot be completed")
		}

		// 计算应充值额度：
		// - Stripe 订单：Money 代表经分组倍率换算后的美元数量，直接 * QuotaPerUnit
		// - 其他订单（如易支付）：Amount 为美元数量，* QuotaPerUnit
		var quotaErr error
		var baseQuota int
		if topUp.PaymentProvider == PaymentProviderStripe {
			quotaToAdd, quotaErr = common.WalletQuotaFromDecimalStrict(
				decimal.NewFromFloat(topUp.Money).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
			)
			baseQuota = quotaToAdd
		} else {
			baseQuota, quotaErr = common.WalletQuotaFromDecimalStrict(
				decimal.NewFromInt(topUp.Amount).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
			)
			if quotaErr == nil {
				bonusQuota = topUpBonusQuota(topUp)
				quotaToAdd, quotaErr = common.WalletQuotaFromDecimalStrict(
					decimal.NewFromInt(int64(baseQuota)).Add(decimal.NewFromInt(int64(bonusQuota))),
				)
			}
		}
		if quotaErr != nil || quotaToAdd <= 0 || baseQuota <= 0 {
			return ErrInvalidTopUpQuota
		}

		// 标记完成
		topUp.CompleteTime = common.GetTimestamp()
		topUp.Status = common.TopUpStatusSuccess
		if err := tx.Save(topUp).Error; err != nil {
			return err
		}

		// 增加用户额度（立即写库，保持一致性）；仅真实付费部分计入 recharged_quota
		if err := creditTopUpQuotaWithRecharged(tx, topUp.UserId, quotaToAdd, baseQuota, topUp.Id, nil); err != nil {
			return err
		}

		userId = topUp.UserId
		payMoney = topUp.Money
		paymentMethod = topUp.PaymentMethod
		return nil
	})

	if err != nil {
		return err
	}

	// 事务外记录日志，避免阻塞
	syncCreditUserQuotaCache(userId, quotaToAdd, common.LogText("manual topup"))
	if bonusQuota > 0 {
		RecordTopupLog(userId, common.NewMessage("Administrator completed the order, amount added: {{quota}} (including bonus {{bonus}}), payment amount: {{amount}}", map[string]any{"quota": logger.FormatQuota(quotaToAdd), "bonus": logger.FormatQuota(bonusQuota), "amount": fmt.Sprintf("%f", payMoney)}), callerIp, paymentMethod, "admin")
	} else {
		RecordTopupLog(userId, common.NewMessage("Administrator completed the order, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"quota": logger.FormatQuota(quotaToAdd), "amount": fmt.Sprintf("%f", payMoney)}), callerIp, paymentMethod, "admin")
	}

	// 取最新的 topup 状态触发返利（前面 commit 之后的视图）
	if completed := GetTopUpByTradeNo(tradeNo); completed != nil {
		fireAffiliateRebate(completed)
	}
	return nil
}

// offlineTopUpBonusQuota 线下补单的充值赠送：和在线充值同一套档位（按实收金额取不超过它的最高一档），
// 向下取整（宁可少送一点也不多送）。补单弹窗录入的是实收人民币，按 1 元 = $1 额度换算。
func offlineTopUpBonusQuota(dMoney decimal.Decimal) int {
	pct := operation_setting.TopUpBonusPercent(dMoney.IntPart())
	if pct <= 0 || !dMoney.IsPositive() {
		return 0
	}
	bonus := dMoney.Mul(decimal.NewFromFloat(common.QuotaPerUnit)).
		Mul(decimal.NewFromFloat(pct)).
		Div(decimal.NewFromInt(100)).
		Floor()
	value, err := common.WalletQuotaFromDecimalStrict(bonus)
	if err != nil || value < 0 {
		return 0
	}
	return value
}

// CreateOfflineTopUp 管理员为线下转账补一张成功充值单。
// money 是实收人民币（补单弹窗「实收金额（元）」，加余额时 1 元 = $1 额度），计入签到累计；
// creditQuota=true 时同时加余额，并按充值赠送档位加赠金（赠金算赠送：不计入真实充值、不开票）。
func CreateOfflineTopUp(userId int, money float64, paymentMethod string, creditQuota bool) (*TopUp, int, error) {
	if userId <= 0 {
		return nil, 0, errors.New("请选择用户")
	}
	if money < 0.01 {
		return nil, 0, errors.New("金额必须大于 0.01")
	}
	paymentMethod = strings.TrimSpace(paymentMethod)
	if paymentMethod == "" {
		paymentMethod = "offline"
	}

	dMoney := decimal.NewFromFloat(money).Round(2)
	money, _ = dMoney.Float64()
	amount := dMoney.IntPart()
	if amount <= 0 {
		amount = 1
	}

	quotaToAdd := 0
	baseQuota := 0
	bonusQuota := 0
	if creditQuota {
		baseQuota = int(dMoney.Mul(decimal.NewFromFloat(common.QuotaPerUnit)).IntPart())
		if baseQuota <= 0 {
			return nil, 0, errors.New("无效的充值额度")
		}
		bonusQuota = offlineTopUpBonusQuota(dMoney)
		quotaToAdd = baseQuota + bonusQuota
		if err := common.ValidateWalletQuota(quotaToAdd); err != nil {
			return nil, 0, err
		}
	}

	now := common.GetTimestamp()
	topUp := &TopUp{
		UserId:        userId,
		Amount:        amount,
		Money:         money,
		TradeNo:       fmt.Sprintf("OFF%d%d", userId, time.Now().UnixNano()),
		PaymentMethod: paymentMethod,
		CreateTime:    now,
		CompleteTime:  now,
		Status:        common.TopUpStatusSuccess,
		BonusQuota:    bonusQuota,
	}

	err := DB.Transaction(func(tx *gorm.DB) error {
		var user User
		if err := tx.Select("id").Where("id = ?", userId).First(&user).Error; err != nil {
			return errors.New("用户不存在")
		}
		if err := tx.Create(topUp).Error; err != nil {
			return err
		}
		if quotaToAdd > 0 {
			// 只有实收部分计入真实充值，赠金不算
			return creditTopUpQuotaWithRecharged(tx, userId, quotaToAdd, baseQuota, topUp.Id, nil)
		}
		// 只补订单、没加额度：也登记为已处理（计入 0），补记任务不会把它当成真实充值
		_, err := markTopUpRechargedCreditTx(tx, topUp.Id, userId, 0, topUpRechargedCreditSourceLive)
		return err
	})
	if err != nil {
		return nil, 0, err
	}

	if quotaToAdd > 0 {
		syncCreditUserQuotaCache(userId, quotaToAdd, common.LogText("offline topup"))
		if bonusQuota > 0 {
			RecordLog(userId, LogTypeTopup, common.NewMessage("管理员线下充值成功，充值金额: {{quota}}（含赠送 {{bonus}}），支付金额：{{amount}}，订单号：{{trade_no}}", map[string]any{
				"quota":    logger.FormatQuota(quotaToAdd),
				"bonus":    logger.FormatQuota(bonusQuota),
				"amount":   fmt.Sprintf("%.2f", money),
				"trade_no": topUp.TradeNo,
			}))
		} else {
			RecordLog(userId, LogTypeTopup, common.NewMessage("管理员线下充值成功，充值金额: {{quota}}，支付金额：{{amount}}，订单号：{{trade_no}}", map[string]any{
				"quota":    logger.FormatQuota(quotaToAdd),
				"amount":   fmt.Sprintf("%.2f", money),
				"trade_no": topUp.TradeNo,
			}))
		}
	} else {
		RecordLog(userId, LogTypeTopup, common.NewMessage("管理员补记线下充值订单（未加额度），支付金额：{{amount}}，订单号：{{trade_no}}", map[string]any{
			"amount":   fmt.Sprintf("%.2f", money),
			"trade_no": topUp.TradeNo,
		}))
	}
	fireAffiliateRebate(topUp)
	return topUp, quotaToAdd, nil
}

func RechargeCreem(referenceId string, customerEmail string, customerName string, callerIp string) (err error) {
	if referenceId == "" {
		return errors.New("payment order number not provided")
	}

	var quota int
	topUp := &TopUp{}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	err = DB.Transaction(func(tx *gorm.DB) error {
		err := lockForUpdate(tx).Where(refCol+" = ?", referenceId).First(topUp).Error
		if err != nil {
			return errors.New("top-up order not found")
		}

		if topUp.PaymentProvider != PaymentProviderCreem {
			return ErrPaymentMethodMismatch
		}

		if topUp.Status != common.TopUpStatusPending {
			return errors.New("invalid top-up order status")
		}

		topUp.CompleteTime = common.GetTimestamp()
		topUp.Status = common.TopUpStatusSuccess
		err = tx.Save(topUp).Error
		if err != nil {
			return err
		}

		// Creem 直接使用 Amount 作为充值额度（整数）
		quota, err = common.WalletQuotaFromDecimalStrict(decimal.NewFromInt(topUp.Amount))
		if err != nil || quota <= 0 {
			return ErrInvalidTopUpQuota
		}

		// 构建更新字段，优先使用邮箱，如果邮箱为空则使用用户名
		updateFields := map[string]any{}

		// 如果有客户邮箱，尝试更新用户邮箱（仅当用户邮箱为空时）
		if customerEmail != "" {
			// 先检查用户当前邮箱是否为空
			var user User
			err = tx.Where("id = ?", topUp.UserId).First(&user).Error
			if err != nil {
				return err
			}

			// 如果用户邮箱为空，则更新为支付时使用的邮箱
			if user.Email == "" {
				updateFields["email"] = customerEmail
			}
		}

		return creditTopUpQuotaWithRecharged(tx, topUp.UserId, quota, quota, topUp.Id, updateFields)
	})

	if err != nil {
		common.SysError(common.LogText("creem topup failed: %s", err.Error()))
		return errors.New("top-up failed")
	}
	syncCreditUserQuotaCache(topUp.UserId, quota, common.LogText("creem topup"))

	RecordTopupLog(topUp.UserId, common.NewMessage("{{provider}} top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"provider": "Creem", "quota": quota, "amount": fmt.Sprintf("%.2f", topUp.Money)}), callerIp, topUp.PaymentMethod, PaymentMethodCreem)

	fireAffiliateRebate(topUp)

	return nil
}

func RechargeWaffo(tradeNo string, callerIp string) (err error) {
	if tradeNo == "" {
		return errors.New("payment order number not provided")
	}

	var quotaToAdd int
	topUp := &TopUp{}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	err = DB.Transaction(func(tx *gorm.DB) error {
		err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(topUp).Error
		if err != nil {
			return errors.New("top-up order not found")
		}

		if topUp.PaymentProvider != PaymentProviderWaffo {
			return ErrPaymentMethodMismatch
		}

		if topUp.Status == common.TopUpStatusSuccess {
			return nil // 幂等：已成功直接返回
		}

		if topUp.Status != common.TopUpStatusPending {
			return errors.New("invalid top-up order status")
		}

		quotaToAdd, err = common.WalletQuotaFromDecimalStrict(
			decimal.NewFromInt(topUp.Amount).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
		)
		if err != nil || quotaToAdd <= 0 {
			return ErrInvalidTopUpQuota
		}

		topUp.CompleteTime = common.GetTimestamp()
		topUp.Status = common.TopUpStatusSuccess
		if err := tx.Save(topUp).Error; err != nil {
			return err
		}

		return creditTopUpQuotaWithRecharged(tx, topUp.UserId, quotaToAdd, quotaToAdd, topUp.Id, nil)
	})

	if err != nil {
		common.SysError(common.LogText("waffo topup failed: %s", err.Error()))
		return errors.New("top-up failed")
	}
	syncCreditUserQuotaCache(topUp.UserId, quotaToAdd, common.LogText("waffo topup"))

	if quotaToAdd > 0 {
		RecordTopupLog(topUp.UserId, common.NewMessage("{{provider}} top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"provider": "Waffo", "quota": logger.FormatQuota(quotaToAdd), "amount": fmt.Sprintf("%.2f", topUp.Money)}), callerIp, topUp.PaymentMethod, PaymentMethodWaffo)
	}

	fireAffiliateRebate(topUp)

	return nil
}

func RechargeWaffoPancake(tradeNo string) (err error) {
	if tradeNo == "" {
		return errors.New("payment order number not provided")
	}

	var quotaToAdd int
	topUp := &TopUp{}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	err = DB.Transaction(func(tx *gorm.DB) error {
		err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(topUp).Error
		if err != nil {
			return errors.New("top-up order not found")
		}

		if topUp.PaymentProvider != PaymentProviderWaffoPancake {
			return ErrPaymentMethodMismatch
		}

		if topUp.Status == common.TopUpStatusSuccess {
			return nil
		}

		if topUp.Status != common.TopUpStatusPending {
			return errors.New("invalid top-up order status")
		}

		quotaToAdd, err = common.WalletQuotaFromDecimalStrict(
			decimal.NewFromInt(topUp.Amount).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
		)
		if err != nil || quotaToAdd <= 0 {
			return ErrInvalidTopUpQuota
		}

		topUp.CompleteTime = common.GetTimestamp()
		topUp.Status = common.TopUpStatusSuccess
		if err := tx.Save(topUp).Error; err != nil {
			return err
		}

		return creditTopUpQuotaWithRecharged(tx, topUp.UserId, quotaToAdd, quotaToAdd, topUp.Id, nil)
	})

	if err != nil {
		common.SysError(common.LogText("waffo pancake topup failed: %s", err.Error()))
		return errors.New("top-up failed")
	}
	syncCreditUserQuotaCache(topUp.UserId, quotaToAdd, common.LogText("waffo pancake topup"))

	if quotaToAdd > 0 {
		RecordLog(topUp.UserId, LogTypeTopup, common.NewMessage("{{provider}} top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}", map[string]any{"provider": "Waffo Pancake", "quota": logger.FormatQuota(quotaToAdd), "amount": fmt.Sprintf("%.2f", topUp.Money)}))
	}

	fireAffiliateRebate(topUp)

	return nil
}

// GetUserTotalTopUpAmount 获取用户累计成功付费金额(元)
// 包含充值订单(top_ups)和订阅订单(subscription_orders)的实际支付金额
func GetUserTotalTopUpAmount(userId int) (float64, error) {
	var topupTotal float64
	if err := DB.Model(&TopUp{}).
		Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
		Select("COALESCE(SUM(money), 0)").
		Scan(&topupTotal).Error; err != nil {
		return 0, err
	}

	var subTotal float64
	if err := DB.Model(&SubscriptionOrder{}).
		Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
		Select("COALESCE(SUM(money), 0)").
		Scan(&subTotal).Error; err != nil {
		return 0, err
	}

	return topupTotal + subTotal, nil
}
