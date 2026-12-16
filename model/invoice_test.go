package model

import (
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupInvoiceTestDB(t *testing.T) func() {
	t.Helper()
	prevDB := DB
	prevLogDB := LOG_DB
	prevRedis := common.RedisEnabled
	prevBatch := common.BatchUpdateEnabled
	prevQuotaPerUnit := common.QuotaPerUnit
	prevPrice := operation_setting.Price

	dbPath := filepath.Join(t.TempDir(), "invoice_test.db")
	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(
		&User{},
		&Option{},
		&TopUp{},
		&SubscriptionOrder{},
		&Redemption{},
		&Log{},
		&InvoiceApplication{},
		&InvoiceOrderItem{},
		&InvoiceTaxPaymentAttempt{},
	))

	DB = db
	LOG_DB = db
	common.RedisEnabled = false
	common.BatchUpdateEnabled = false
	common.QuotaPerUnit = 500000
	operation_setting.Price = 1.0

	invCfg := operation_setting.GetInvoiceSetting()
	origCfg := *invCfg
	invCfg.Enabled = true
	invCfg.NormalTaxRate = 4
	invCfg.SpecialTaxRate = 11
	invCfg.EligibleDays = 30
	invCfg.MaxOrdersPerApply = 100
	invCfg.IncludeRedemptions = false
	invCfg.IncludeUSDOrders = true

	return func() {
		*invCfg = origCfg
		DB = prevDB
		LOG_DB = prevLogDB
		common.RedisEnabled = prevRedis
		common.BatchUpdateEnabled = prevBatch
		common.QuotaPerUnit = prevQuotaPerUnit
		operation_setting.Price = prevPrice
	}
}

func TestInvoiceLifecycleBalancePayRejectAndReapply(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{
		Username:       "alice_inv",
		Password:       "x",
		Quota:          50_000_000, // $100.00 总余额
		RechargedQuota: 50_000_000, // $100.00 真实充值余额
		Status:         common.UserStatusEnabled,
		Role:           common.RoleCommonUser,
		Email:          "alice@example.com",
	}
	require.NoError(t, DB.Create(user).Error)

	now := time.Now().Unix()
	t1 := &TopUp{UserId: user.Id, Amount: 100, Money: 100, TradeNo: "USR1NO1", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 3600, CompleteTime: now - 3500}
	t2 := &TopUp{UserId: user.Id, Amount: 50, Money: 50, TradeNo: "USR1NO2", PaymentMethod: "wxpay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 7200, CompleteTime: now - 7100}
	// 未支付订单和余额购买订阅不应进入可开票列表
	tPending := &TopUp{UserId: user.Id, Amount: 20, Money: 20, TradeNo: "USR1NO3", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending, CreateTime: now - 100}
	subBal := &SubscriptionOrder{UserId: user.Id, PlanId: 1, Money: 30, TradeNo: "SUBBAL1", PaymentMethod: PaymentMethodBalance, PaymentProvider: PaymentProviderBalance, Status: common.TopUpStatusSuccess, CreateTime: now - 500, CompleteTime: now - 500}
	require.NoError(t, DB.Create(t1).Error)
	require.NoError(t, DB.Create(t2).Error)
	require.NoError(t, DB.Create(tPending).Error)
	require.NoError(t, DB.Create(subBal).Error)

	eligible, err := ListEligibleInvoiceOrders(user.Id)
	require.NoError(t, err)
	require.Len(t, eligible, 2)

	// 创建普票申请（¥150.00 * 4% = ¥6.00，Price=1.0 -> 扣 $6.00 = 3,000,000 quota）
	keys := []string{
		fmt.Sprintf("topup:%d", t1.Id),
		fmt.Sprintf("topup:%d", t2.Id),
	}
	app, items, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    keys,
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitleEnterprise,
		Title:        "测试科技有限公司",
		TaxNo:        "91440116799429165A",
		Category:     "技术服务费",
		Email:        "alice@example.com",
		TaxPayMethod: InvoiceTaxPayBalance,
	})
	require.NoError(t, err)
	require.Len(t, items, 2)
	require.Equal(t, InvoiceStatusPendingReview, app.Status)
	require.InDelta(t, 150.0, app.InvoiceAmount, 0.001)
	require.InDelta(t, 6.0, app.TaxFee, 0.001)
	require.Equal(t, 3_000_000, app.TaxPayQuota)

	// 总余额与真实充值余额应同步扣除 3,000,000
	var reloaded User
	require.NoError(t, DB.First(&reloaded, user.Id).Error)
	require.Equal(t, 47_000_000, reloaded.Quota)
	require.Equal(t, 47_000_000, reloaded.RechargedQuota)

	// 同一批订单不可重复开票
	_, _, err = CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{keys[0]},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitleEnterprise,
		Title:        "重复开票测试",
		TaxNo:        "91440116799429165A",
		Category:     "技术服务费",
		Email:        "alice@example.com",
		TaxPayMethod: InvoiceTaxPayBalance,
	})
	require.ErrorIs(t, err, ErrInvoiceOrderUnavailable)

	// 管理员驳回：应自动释放订单并原额退还总余额与充值余额
	rejected, err := RejectInvoiceApplication(app.Id, 1, "抬头与营业执照不一致", "核对不通过")
	require.NoError(t, err)
	require.Equal(t, InvoiceStatusRejected, rejected.Status)
	require.True(t, rejected.TaxRefunded)

	require.NoError(t, DB.First(&reloaded, user.Id).Error)
	require.Equal(t, 50_000_000, reloaded.Quota)
	require.Equal(t, 50_000_000, reloaded.RechargedQuota)

	// 订单重新可开票，重新申请并开具发票
	eligibleAfter, err := ListEligibleInvoiceOrders(user.Id)
	require.NoError(t, err)
	require.Len(t, eligibleAfter, 2)

	app2, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    keys,
		InvoiceType:  InvoiceTypeSpecial,
		TitleType:    InvoiceTitleEnterprise,
		Title:        "测试科技股份有限公司",
		TaxNo:        "91440116799429165A",
		RegAddress:   "深圳市南山区科技园",
		RegPhone:     "0755-88888888",
		BankName:     "招商银行深圳高新园支行",
		BankAccount:  "755912345678901",
		Category:     "技术服务费",
		Email:        "alice@example.com",
		TaxPayMethod: InvoiceTaxPayBalance,
	})
	require.NoError(t, err)
	require.InDelta(t, 16.5, app2.TaxFee, 0.001)

	issued, _, err := IssueInvoiceApplication(app2.Id, InvoiceIssueInput{
		AdminId:         1,
		InvoiceNo:       "24442000000123456789",
		HasInvoiceNo:    true,
		InvoiceFilePath: "202612/sample.pdf",
		InvoiceFileName: "sample.pdf",
		InvoiceFileMime: "application/pdf",
		InvoiceFileSize: 1024,
	})
	require.NoError(t, err)
	require.Equal(t, InvoiceStatusIssued, issued.Status)
	require.Equal(t, "24442000000123456789", issued.InvoiceNo)

	// 更新发票：移除已上传本地文件、改用外部链接并清空发票号
	updated, oldPath, err := IssueInvoiceApplication(app2.Id, InvoiceIssueInput{
		AdminId:            1,
		InvoiceNo:          "",
		HasInvoiceNo:       true,
		RemoveFile:         true,
		InvoiceDownloadUrl: "https://invoice.example.com/e/123.pdf",
		HasDownloadUrl:     true,
	})
	require.NoError(t, err)
	require.Equal(t, "202612/sample.pdf", oldPath)
	require.Empty(t, updated.InvoiceFilePath)
	require.Equal(t, "https://invoice.example.com/e/123.pdf", updated.InvoiceDownloadUrl)
	require.Empty(t, updated.InvoiceNo)

	// 汇总统计校验（SQL 聚合）
	stats, err := GetAdminInvoiceStats()
	require.NoError(t, err)
	require.Equal(t, int64(0), stats.PendingReviewCount)
	require.Equal(t, int64(1), stats.TotalIssuedCount)
	require.InDelta(t, 150.0, stats.TotalIssuedAmount, 0.001)
	require.InDelta(t, 16.5, stats.TotalTaxFeeCollected, 0.001)
}

func TestInvoiceA2RechargedVsGiftedBalanceRules(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	// 用户初始有 $50 赠送余额（注册/签到/抽奖等），真实充值余额为 $0
	user := &User{
		Username:       "gift_user",
		Password:       "x",
		Quota:          25_000_000, // $50 赠送
		RechargedQuota: 0,
		Status:         common.UserStatusEnabled,
		Role:           common.RoleCommonUser,
	}
	require.NoError(t, DB.Create(user).Error)

	now := time.Now().Unix()
	top := &TopUp{
		UserId:          user.Id,
		Amount:          100,
		Money:           100,
		TradeNo:         "GIFTTOP1",
		PaymentMethod:   "alipay",
		PaymentProvider: PaymentProviderEpay,
		Status:          common.TopUpStatusSuccess,
		CreateTime:      now - 100,
		CompleteTime:    now - 100,
	}
	require.NoError(t, DB.Create(top).Error)

	// 1. 纯赠送余额不能用于支付税费（需 ¥4.00 = $4 = 2,000,000）
	_, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "李四",
		Category:     "技术服务费",
		Email:        "gift@example.com",
		TaxPayMethod: InvoiceTaxPayBalance,
	})
	require.ErrorIs(t, err, ErrInvoiceInsufficientRechargedQuota)

	// 2. 真实易支付充值 $10 + 满赠 $5 bonus -> quota 增加 $15，recharged_quota 仅增加 $10
	epayOrder := &TopUp{
		UserId:          user.Id,
		Amount:          10,
		Money:           10,
		BonusQuota:      2_500_000, // $5 满赠
		TradeNo:         "EPAYBONUS1",
		PaymentMethod:   "alipay",
		PaymentProvider: PaymentProviderEpay,
		Status:          common.TopUpStatusPending,
		CreateTime:      now,
	}
	require.NoError(t, DB.Create(epayOrder).Error)
	alreadyDone, err := RechargeEpay("EPAYBONUS1", "alipay", "127.0.0.1")
	require.NoError(t, err)
	require.False(t, alreadyDone)

	var u User
	require.NoError(t, DB.First(&u, user.Id).Error)
	require.Equal(t, 32_500_000, u.Quota)          // $50 + $10 + $5 = $65
	require.Equal(t, 5_000_000, u.RechargedQuota)  // 仅 $10（不含满赠 $5）

	// 3. A2 常规消耗顺序：先扣赠送余额，再扣充值余额
	// 先消耗 $55（刚好把 $50 + $5 赠送耗尽），recharged_quota 应保持 $10 不变
	require.NoError(t, decreaseUserQuota(user.Id, 27_500_000))
	require.NoError(t, DB.First(&u, user.Id).Error)
	require.Equal(t, 5_000_000, u.Quota)
	require.Equal(t, 5_000_000, u.RechargedQuota)

	// 再消耗 $3（开始动用充值余额），总余额与充值余额同步降为 $7
	require.NoError(t, decreaseUserQuota(user.Id, 1_500_000))
	require.NoError(t, DB.First(&u, user.Id).Error)
	require.Equal(t, 3_500_000, u.Quota)
	require.Equal(t, 3_500_000, u.RechargedQuota)

	// 4. 此时用充值余额付 ¥4.00 ($4 = 2,000,000) 税费应成功，剩下 $3 充值余额
	app, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "李四",
		Category:     "技术服务费",
		Email:        "gift@example.com",
		TaxPayMethod: InvoiceTaxPayBalance,
	})
	require.NoError(t, err)
	require.Equal(t, InvoiceStatusPendingReview, app.Status)
	require.NoError(t, DB.First(&u, user.Id).Error)
	require.Equal(t, 1_500_000, u.Quota)
	require.Equal(t, 1_500_000, u.RechargedQuota)
}

func TestInvoiceBackfillUserRechargedQuotaA2(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	now := time.Now().Unix()
	// 用户1：早年免费领过 $50 测试额度并全部用完，今天刚新充 $20 + $2 满赠（quota=$22, used=$50）
	u1 := &User{Username: "u_old_gift_new_topup", AffCode: "BFU1", Password: "x", Quota: 11_000_000, UsedQuota: 25_000_000, RechargedQuota: 0, Status: 1}
	// 用户2：从未充值，只有 $30 赠送余额
	u2 := &User{Username: "u_pure_gift", AffCode: "BFU2", Password: "x", Quota: 15_000_000, UsedQuota: 0, RechargedQuota: 0, Status: 1}
	// 用户3：充了 $100 + $10 满赠，消费 $5（quota=$105, used=$5）
	u3 := &User{Username: "u_bonus_partial", AffCode: "BFU3", Password: "x", Quota: 52_500_000, UsedQuota: 2_500_000, RechargedQuota: 0, Status: 1}
	require.NoError(t, DB.Create(u1).Error)
	require.NoError(t, DB.Create(u2).Error)
	require.NoError(t, DB.Create(u3).Error)

	require.NoError(t, DB.Create(&TopUp{UserId: u1.Id, Amount: 20, Money: 20, BonusQuota: 1_000_000, TradeNo: "BF1", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now, CompleteTime: now}).Error)
	require.NoError(t, DB.Create(&TopUp{UserId: u3.Id, Amount: 100, Money: 100, BonusQuota: 5_000_000, TradeNo: "BF3", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now, CompleteTime: now}).Error)

	require.NoError(t, BackfillUserRechargedQuotaOnce())

	var r1, r2, r3 User
	require.NoError(t, DB.First(&r1, u1.Id).Error)
	require.NoError(t, DB.First(&r2, u2.Id).Error)
	require.NoError(t, DB.First(&r3, u3.Id).Error)
	require.Equal(t, 10_000_000, r1.RechargedQuota) // $20（不含 $2 满赠，且不被早年消耗的免费测试额度误伤）
	require.Equal(t, 0, r2.RechargedQuota)          // 纯赠送 $0
	require.Equal(t, 50_000_000, r3.RechargedQuota) // $100（$5 消耗先扣了 $10 满赠）
}

func TestInvoiceEpaySafetyRetryAmountMismatchAndLateCallback(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "bob_inv", Password: "x", Quota: 0, RechargedQuota: 0, Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	top := &TopUp{UserId: user.Id, Amount: 200, Money: 200, TradeNo: "USR2NO1", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 100, CompleteTime: now - 100}
	require.NoError(t, DB.Create(top).Error)

	// 1. 创建待支付申请（税费 ¥8.00）
	app, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "张三",
		Category:     "技术服务费",
		Email:        "bob@example.com",
		TaxPayMethod: "epay:alipay",
		TaxTradeNo:   "INVTAX_OLD_1",
	})
	require.NoError(t, err)
	require.Equal(t, InvoiceStatusPendingPayment, app.Status)

	// 2. 用户重新点击继续支付生成新单号 INVTAX_NEW_2
	_, err = UpdateInvoiceTaxTradeNo(app.Id, user.Id, "epay:wxpay", "INVTAX_NEW_2")
	require.NoError(t, err)

	// 3. 金额不匹配回调必须被拦截
	_, err = CompleteInvoiceEpayTax("INVTAX_OLD_1", "alipay", "0.01")
	require.ErrorIs(t, err, ErrInvoiceTaxAmountMismatch)

	// 4. 用户最终在旧标签页付了 INVTAX_OLD_1，回调依然能关联并完成核销，不会丢单
	res, err := CompleteInvoiceEpayTax("INVTAX_OLD_1", "alipay", "8.00")
	require.NoError(t, err)
	require.False(t, res.AlreadyDone)
	require.Equal(t, InvoiceStatusPendingReview, res.App.Status)
	require.Equal(t, "INVTAX_OLD_1", res.App.TaxTradeNo)

	// 5. 管理员驳回在线税费申请 -> 应进入待人工退款统计，标记已退款后清零
	rejected, err := RejectInvoiceApplication(app.Id, 1, "信息有误", "")
	require.NoError(t, err)
	require.False(t, rejected.TaxRefunded)

	statsBefore, err := GetAdminInvoiceStats()
	require.NoError(t, err)
	require.Equal(t, int64(1), statsBefore.PendingRefundCount)
	require.InDelta(t, 8.0, statsBefore.PendingRefundAmount, 0.001)

	marked, err := MarkInvoiceTaxRefunded(app.Id, 1, "支付宝原路退回流水号9988")
	require.NoError(t, err)
	require.True(t, marked.TaxRefunded)
	require.Equal(t, "支付宝原路退回流水号9988", marked.TaxRefundNote)

	statsAfter, err := GetAdminInvoiceStats()
	require.NoError(t, err)
	require.Equal(t, int64(0), statsAfter.PendingRefundCount)

	// 6. 订单释放后重新提交，模拟超时取消后收到延迟支付回调 -> 自动恢复审核
	app2, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "张三",
		Category:     "技术服务费",
		Email:        "bob@example.com",
		TaxPayMethod: "epay:alipay",
		TaxTradeNo:   "INVTAX_LATE_1",
	})
	require.NoError(t, err)
	// 先模拟支付已超时 -> 此时继续支付必须拦截 ErrInvoiceExpired
	require.NoError(t, DB.Model(&InvoiceApplication{}).Where("id = ?", app2.Id).Update("tax_pay_expires_at", now-5).Error)
	_, err = PayPendingInvoiceWithBalance(app2.Id, user.Id)
	require.ErrorIs(t, err, ErrInvoiceExpired)

	expired, err := ExpirePendingPaymentInvoices(now, 10)
	require.NoError(t, err)
	require.Equal(t, 1, expired)

	// 超时取消后，易支付延迟回调到达且订单未被他人占用 -> 自动重锁并恢复至审核中
	lateRes, err := CompleteInvoiceEpayTax("INVTAX_LATE_1", "alipay", "8.00")
	require.NoError(t, err)
	require.True(t, lateRes.LateRecovered)
	require.Equal(t, InvoiceStatusPendingReview, lateRes.App.Status)
}
