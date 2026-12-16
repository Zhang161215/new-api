package model

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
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

	prevMainType := common.MainDatabaseType()
	prevLogType := common.LogDatabaseType()

	tables := []any{
		&User{},
		&Option{},
		&TopUp{},
		&SubscriptionOrder{},
		&Redemption{},
		&Log{},
		&InvoiceApplication{},
		&InvoiceOrderItem{},
		&InvoiceTaxPaymentAttempt{},
		&TopUpRechargedCredit{},
	}
	var db *gorm.DB
	var err error
	// TEST_POSTGRES_DSN 设了就在 PostgreSQL 上跑（线上是 PostgreSQL：事务里一报错整个事务作废，SQLite 测不出来）
	if dsn := os.Getenv("TEST_POSTGRES_DSN"); dsn != "" {
		db, err = gorm.Open(postgres.Open(dsn), &gorm.Config{})
		require.NoError(t, err)
		require.NoError(t, db.Migrator().DropTable(tables...))
		common.SetDatabaseTypes(common.DatabaseTypePostgreSQL, common.DatabaseTypePostgreSQL)
	} else {
		dbPath := filepath.Join(t.TempDir(), "invoice_test.db")
		db, err = gorm.Open(sqlite.Open(dbPath), &gorm.Config{})
		require.NoError(t, err)
		common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	}
	require.NoError(t, db.AutoMigrate(tables...))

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

	prevUSDRate := operation_setting.USDExchangeRate
	operation_setting.USDExchangeRate = 7

	return func() {
		*invCfg = origCfg
		operation_setting.USDExchangeRate = prevUSDRate
		common.SetDatabaseTypes(prevMainType, prevLogType)
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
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
	require.Equal(t, 32_500_000, u.Quota)         // $50 + $10 + $5 = $65
	require.Equal(t, 5_000_000, u.RechargedQuota) // 仅 $10（不含满赠 $5）

	// 3. A2 常规消耗顺序：先扣赠送余额，再扣充值余额（可用充值余额 = min(recharged_quota, quota)）
	// 先消耗 $55（刚好把 $50 + $5 赠送耗尽），可用充值余额应保持 $10 不变
	require.NoError(t, decreaseUserQuota(user.Id, 27_500_000))
	total, recharged, _, err := GetUserAvailableRechargedQuota(user.Id)
	require.NoError(t, err)
	require.Equal(t, 5_000_000, total)
	require.Equal(t, 5_000_000, recharged)

	// 再消耗 $3（开始动用充值余额），可用充值余额跟着总余额降为 $7
	require.NoError(t, decreaseUserQuota(user.Id, 1_500_000))
	total, recharged, _, err = GetUserAvailableRechargedQuota(user.Id)
	require.NoError(t, err)
	require.Equal(t, 3_500_000, total)
	require.Equal(t, 3_500_000, recharged)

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
	total, recharged, _, err = GetUserAvailableRechargedQuota(user.Id)
	require.NoError(t, err)
	require.Equal(t, 1_500_000, total)
	require.Equal(t, 1_500_000, recharged)
}

func TestInvoiceRechargedSyncBackfillsHistoryA2(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	now := time.Now().Unix()
	// 用户1：早年免费领过 $50 测试额度并全部用完，后来充 $20 + $2 满赠（quota=$22, used=$50）
	u1 := &User{Username: "u_old_gift_new_topup", AffCode: "BFU1", Password: "x", Quota: 11_000_000, UsedQuota: 25_000_000, Status: 1}
	// 用户2：从未充值，只有 $30 赠送余额
	u2 := &User{Username: "u_pure_gift", AffCode: "BFU2", Password: "x", Quota: 15_000_000, Status: 1}
	// 用户3：充了 $100 + $10 满赠，消费 $5（quota=$105, used=$5）
	u3 := &User{Username: "u_bonus_partial", AffCode: "BFU3", Password: "x", Quota: 52_500_000, UsedQuota: 2_500_000, Status: 1}
	// 用户4：线下补单 ¥30 但没加额度（只补订单），不能算真实充值
	u4 := &User{Username: "u_offline_uncredited", AffCode: "BFU4", Password: "x", Quota: 5_000_000, Status: 1}
	for _, u := range []*User{u1, u2, u3, u4} {
		require.NoError(t, DB.Create(u).Error)
	}

	old := now - 3600
	require.NoError(t, DB.Create(&TopUp{UserId: u1.Id, Amount: 20, Money: 20, BonusQuota: 1_000_000, TradeNo: "BF1", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: old, CompleteTime: old}).Error)
	require.NoError(t, DB.Create(&TopUp{UserId: u3.Id, Amount: 100, Money: 100, BonusQuota: 5_000_000, TradeNo: "BF3", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: old, CompleteTime: old}).Error)
	require.NoError(t, DB.Create(&TopUp{UserId: u3.Id, Amount: 0, Money: 30, TradeNo: "SUBUSR3", PaymentMethod: "alipay", Status: common.TopUpStatusSuccess, CreateTime: old, CompleteTime: old}).Error)
	off := &TopUp{UserId: u4.Id, Amount: 30, Money: 30, TradeNo: "OFF4X", PaymentMethod: "offline", Status: common.TopUpStatusSuccess, CreateTime: old, CompleteTime: old}
	require.NoError(t, DB.Create(off).Error)
	RecordLog(u4.Id, LogTypeTopup, common.NewMessage("管理员补记线下充值订单（未加额度），支付金额：{{amount}}，订单号：{{trade_no}}", map[string]any{"amount": "30.00", "trade_no": "OFF4X"}))
	// 刚完成不到 60 秒的单先不补记（旧版本容器可能还没写完日志）
	fresh := &TopUp{UserId: u2.Id, Amount: 10, Money: 10, TradeNo: "BF2FRESH", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now, CompleteTime: now}
	require.NoError(t, DB.Create(fresh).Error)

	n, err := SyncTopUpRechargedQuota(now, 1000)
	require.NoError(t, err)
	require.Equal(t, 4, n)

	eff := func(id int) int {
		_, r, _, err := GetUserAvailableRechargedQuota(id)
		require.NoError(t, err)
		return r
	}
	require.Equal(t, 10_000_000, eff(u1.Id)) // $20（不含 $2 满赠，且不被早年消耗的免费测试额度误伤）
	require.Equal(t, 0, eff(u2.Id))          // 纯赠送 $0（新单还没到 60 秒）
	require.Equal(t, 50_000_000, eff(u3.Id)) // $100（$5 消耗先扣了 $10 满赠）
	require.Equal(t, 0, eff(u4.Id))          // 线下只补单未加额度

	// 再跑一次不会重复加；过了 60 秒新单补上
	n, err = SyncTopUpRechargedQuota(now, 1000)
	require.NoError(t, err)
	require.Equal(t, 0, n)
	n, err = SyncTopUpRechargedQuota(now+61, 1000)
	require.NoError(t, err)
	require.Equal(t, 1, n)
	require.Equal(t, 5_000_000, eff(u2.Id))
	require.Equal(t, 10_000_000, eff(u1.Id))
}

// 新代码到账时同事务登记，补记任务不会再加一遍；旧版本容器完成的单（没登记）会被补上。
func TestInvoiceRechargedLiveCreditAndOldBinaryCatchUp(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "live_user", AffCode: "LIVE1", Password: "x", Status: 1}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	require.NoError(t, DB.Create(&TopUp{UserId: user.Id, Amount: 10, Money: 10, TradeNo: "LIVE10", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending, CreateTime: now - 300}).Error)
	_, err := RechargeEpay("LIVE10", "alipay", "127.0.0.1")
	require.NoError(t, err)

	// 旧版本容器完成的单：额度加了，recharged_quota 没加，也没登记
	require.NoError(t, DB.Create(&TopUp{UserId: user.Id, Amount: 20, Money: 20, TradeNo: "OLDBIN20", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 300, CompleteTime: now - 200}).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Update("quota", gorm.Expr("quota + ?", 10_000_000)).Error)

	n, err := SyncTopUpRechargedQuota(now+3600, 1000)
	require.NoError(t, err)
	require.Equal(t, 1, n) // 只补旧版本的那一单
	var u User
	require.NoError(t, DB.First(&u, user.Id).Error)
	require.Equal(t, 15_000_000, u.Quota)
	require.Equal(t, 15_000_000, u.RechargedQuota)
}

// 退款、预扣并发结算都不能吃掉真实充值余额（旧实现扣费时就压低 recharged_quota，退款补不回来）。
func TestInvoiceRechargedQuotaNotErodedByRefunds(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "paid_only", AffCode: "PAID1", Password: "x", Quota: 10_000_000, RechargedQuota: 10_000_000, Status: 1}
	require.NoError(t, DB.Create(user).Error)
	eff := func() (int, int) {
		total, r, _, err := GetUserAvailableRechargedQuota(user.Id)
		require.NoError(t, err)
		return total, r
	}

	// 请求 A 预扣 $10，期间请求 B 结算（更新 used_quota），之后 A 全额退回
	require.NoError(t, DecreaseUserQuota(user.Id, 5_000_000, true))
	UpdateUserUsedQuota(user.Id, 100)
	require.NoError(t, IncreaseUserQuota(user.Id, 5_000_000, true))
	total, r := eff()
	require.Equal(t, 10_000_000, total)
	require.Equal(t, 10_000_000, r)

	// 视频任务先扣 $6，失败后退回
	require.NoError(t, DecreaseUserQuota(user.Id, 3_000_000, true))
	_, r = eff()
	require.Equal(t, 7_000_000, r)
	require.NoError(t, IncreaseUserQuota(user.Id, 3_000_000, true))
	_, r = eff()
	require.Equal(t, 10_000_000, r)

	// 真正用掉 $4 后，可用充值余额跟着降
	require.NoError(t, DecreaseUserQuota(user.Id, 2_000_000, true))
	total, r = eff()
	require.Equal(t, 8_000_000, total)
	require.Equal(t, 8_000_000, r)
}

// 真实充值用完后再拿到的赠送额度（兑换码、管理员调高、返利转入）不能算真实充值；满赠部分也不能。
func TestInvoiceGiftAfterPaidConsumedNotCounted(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "gift_later", AffCode: "GIFT2", Password: "x", Quota: 10_000_000, RechargedQuota: 10_000_000, Status: 1, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)
	eff := func() int {
		_, r, _, err := GetUserAvailableRechargedQuota(user.Id)
		require.NoError(t, err)
		return r
	}

	require.NoError(t, DecreaseUserQuota(user.Id, 10_000_000, true)) // 充值全部用完
	require.Equal(t, 0, eff())

	// 兑换码 $5
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return creditTopUpQuota(tx, user.Id, 2_500_000, nil) }))
	require.Equal(t, 0, eff())

	// 管理员调高 $5
	_, err := AdjustUserQuota(user.Id, common.RoleRootUser, "add", 2_500_000)
	require.NoError(t, err)
	require.Equal(t, 0, eff())

	// 返利转入 $1
	withAffClaimMinUsedUSD(t, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Update("aff_quota", 500_000).Error)
	_, err = TransferAllAffQuotaToQuota(user.Id)
	require.NoError(t, err)
	require.Equal(t, 0, eff())

	// 再真实充值 $10（满赠 $2）：只有 $10 算真实充值
	now := time.Now().Unix()
	require.NoError(t, DB.Create(&TopUp{UserId: user.Id, Amount: 10, Money: 10, BonusQuota: 1_000_000, TradeNo: "GIFT2PAY", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending, CreateTime: now}).Error)
	_, err = RechargeEpay("GIFT2PAY", "alipay", "127.0.0.1")
	require.NoError(t, err)
	require.Equal(t, 5_000_000, eff())
}

// 管理员线下补单录入的是实收人民币，开票金额不能再按美元乘汇率。
func TestInvoiceOfflineOrderInvoicedInCNY(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "offline_cny", AffCode: "OFFC1", Password: "x", Status: 1, Role: common.RoleRootUser}
	require.NoError(t, DB.Create(user).Error)
	top, _, err := CreateOfflineTopUp(user.Id, 1000, "offline", true)
	require.NoError(t, err)
	usdt, _, err := CreateOfflineTopUp(user.Id, 700, "usdt", true)
	require.NoError(t, err)

	orders, err := ListEligibleInvoiceOrders(user.Id)
	require.NoError(t, err)
	got := map[int]float64{}
	for _, o := range orders {
		got[o.OrderRefId] = o.Amount
	}
	require.InDelta(t, 1000.0, got[top.Id], 0.001)
	require.InDelta(t, 700.0, got[usdt.Id], 0.001)

	// 加了额度的线下单同事务计入真实充值，补记任务不会再加
	n, err := SyncTopUpRechargedQuota(time.Now().Unix()+3600, 1000)
	require.NoError(t, err)
	require.Equal(t, 0, n)
	_, r, _, err := GetUserAvailableRechargedQuota(user.Id)
	require.NoError(t, err)
	require.Equal(t, 850_000_000, r)
}

// 超时取消后才付款、且订单已被别的申请占用：必须记告警并应答成功，不能让回调永远失败。
// 线上是 PostgreSQL，旧实现靠撞唯一约束判断，事务作废后告警写不进去（用 TEST_POSTGRES_DSN 跑能复现）。
func TestInvoiceLatePaymentAfterCancelWhenOrdersTaken(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "late_taken", AffCode: "LATE1", Password: "x", Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	top := &TopUp{UserId: user.Id, Amount: 100, Money: 100, TradeNo: "LATE1TOP", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 100, CompleteTime: now - 100}
	require.NoError(t, DB.Create(top).Error)
	in := InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "王五",
		Category:     "技术服务费",
		Email:        "late@example.com",
		TaxPayMethod: "epay:alipay",
		TaxTradeNo:   "INVTAX_LATE_A",
	}
	appA, _, err := CreateInvoiceApplication(in)
	require.NoError(t, err)
	require.NoError(t, DB.Model(&InvoiceApplication{}).Where("id = ?", appA.Id).Update("tax_pay_expires_at", now-5).Error)
	expired, err := ExpirePendingPaymentInvoices(now, 10)
	require.NoError(t, err)
	require.Equal(t, 1, expired)

	// 用户重新提交了申请 B，占用了同一笔订单
	in.TaxTradeNo = "INVTAX_LATE_B"
	appB, _, err := CreateInvoiceApplication(in)
	require.NoError(t, err)

	// A 的延迟付款到了
	res, err := CompleteInvoiceEpayTax("INVTAX_LATE_A", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.NeedsManualAlert)
	require.Equal(t, InvoiceStatusCancelled, res.App.Status)
	require.Contains(t, res.App.AdminNote, "请人工原路退款")
	require.Greater(t, res.App.TaxPaidAt, int64(0))

	// 易支付重发同一笔回调：幂等，不重复告警
	res, err = CompleteInvoiceEpayTax("INVTAX_LATE_A", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.AlreadyDone)
	require.False(t, res.NeedsManualAlert)

	// B 不受影响，仍持有订单，正常支付
	resB, err := CompleteInvoiceEpayTax("INVTAX_LATE_B", "alipay", "4.00")
	require.NoError(t, err)
	require.Equal(t, InvoiceStatusPendingReview, resB.App.Status)
	require.Equal(t, appB.Id, resB.App.Id)

	// 待人工退款里能看到 A
	stats, err := GetAdminInvoiceStats()
	require.NoError(t, err)
	require.Equal(t, int64(1), stats.PendingRefundCount)
}

// 驳回之后又收到付款：记告警待人工退款并应答成功；驳回前已付的那笔重发回调仍是幂等。
func TestInvoiceLatePaymentAfterReject(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "late_reject", AffCode: "LATE2", Password: "x", Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	top := &TopUp{UserId: user.Id, Amount: 100, Money: 100, TradeNo: "LATE2TOP", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 100, CompleteTime: now - 100}
	require.NoError(t, DB.Create(top).Error)
	app, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "赵六",
		Category:     "技术服务费",
		Email:        "reject@example.com",
		TaxPayMethod: "epay:alipay",
		TaxTradeNo:   "INVTAX_REJ_1",
	})
	require.NoError(t, err)
	_, err = UpdateInvoiceTaxTradeNo(app.Id, user.Id, "epay:wxpay", "INVTAX_REJ_2")
	require.NoError(t, err)
	_, err = CompleteInvoiceEpayTax("INVTAX_REJ_2", "wxpay", "4.00")
	require.NoError(t, err)
	_, err = RejectInvoiceApplication(app.Id, 1, "抬头有误", "")
	require.NoError(t, err)

	// 已付的那笔重发：幂等
	res, err := CompleteInvoiceEpayTax("INVTAX_REJ_2", "wxpay", "4.00")
	require.NoError(t, err)
	require.True(t, res.AlreadyDone)
	require.False(t, res.NeedsManualAlert)

	// 旧收银台又付了一笔：告警，不报错
	res, err = CompleteInvoiceEpayTax("INVTAX_REJ_1", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.NeedsManualAlert)
	require.Equal(t, InvoiceStatusRejected, res.App.Status)
	require.Contains(t, res.App.AdminNote, "驳回后收到税费支付")

	res, err = CompleteInvoiceEpayTax("INVTAX_REJ_1", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.AlreadyDone)
	require.False(t, res.NeedsManualAlert)

	stats, err := GetAdminInvoiceStats()
	require.NoError(t, err)
	require.Equal(t, int64(1), stats.PendingRefundCount)
}

// 发起在线支付后改用余额付，又在旧收银台付了：必须按重复支付告警，不能当成重发回调吞掉。
func TestInvoiceBalancePayThenOldCashierPaymentAlerts(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "dup_bal", AffCode: "DUP1", Password: "x", Quota: 50_000_000, RechargedQuota: 50_000_000, Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	top := &TopUp{UserId: user.Id, Amount: 100, Money: 100, TradeNo: "DUP1TOP", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 100, CompleteTime: now - 100}
	require.NoError(t, DB.Create(top).Error)
	app, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "孙八",
		Category:     "技术服务费",
		Email:        "dup@example.com",
		TaxPayMethod: "epay:alipay",
		TaxTradeNo:   "INVTAX_DUP_1",
	})
	require.NoError(t, err)
	paid, err := PayPendingInvoiceWithBalance(app.Id, user.Id)
	require.NoError(t, err)
	require.Empty(t, paid.TaxTradeNo)

	res, err := CompleteInvoiceEpayTax("INVTAX_DUP_1", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.NeedsManualAlert)
	require.Contains(t, res.App.AdminNote, "重复支付")
	require.Equal(t, InvoiceStatusPendingReview, res.App.Status)

	res, err = CompleteInvoiceEpayTax("INVTAX_DUP_1", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.AlreadyDone)
	require.False(t, res.NeedsManualAlert)
}

// 余额付税费的申请被驳回（自动退回余额）后，旧收银台又付了一笔：要重新出现在「待人工退款」里。
func TestInvoiceLatePaymentAfterBalanceRejectShowsPendingRefund(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	user := &User{Username: "late_bal", AffCode: "LATE3", Password: "x", Quota: 50_000_000, RechargedQuota: 50_000_000, Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)
	now := time.Now().Unix()
	top := &TopUp{UserId: user.Id, Amount: 100, Money: 100, TradeNo: "LATE3TOP", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusSuccess, CreateTime: now - 100, CompleteTime: now - 100}
	require.NoError(t, DB.Create(top).Error)
	app, _, err := CreateInvoiceApplication(InvoiceCreateInput{
		UserId:       user.Id,
		OrderKeys:    []string{fmt.Sprintf("topup:%d", top.Id)},
		InvoiceType:  InvoiceTypeNormal,
		TitleType:    InvoiceTitlePersonal,
		Title:        "钱七",
		Category:     "技术服务费",
		Email:        "bal@example.com",
		TaxPayMethod: "epay:alipay",
		TaxTradeNo:   "INVTAX_BAL_1",
	})
	require.NoError(t, err)
	_, err = PayPendingInvoiceWithBalance(app.Id, user.Id)
	require.NoError(t, err)
	rejected, err := RejectInvoiceApplication(app.Id, 1, "抬头有误", "")
	require.NoError(t, err)
	require.True(t, rejected.TaxRefunded)

	res, err := CompleteInvoiceEpayTax("INVTAX_BAL_1", "alipay", "4.00")
	require.NoError(t, err)
	require.True(t, res.NeedsManualAlert)
	require.False(t, res.App.TaxRefunded)
	stats, err := GetAdminInvoiceStats()
	require.NoError(t, err)
	require.Equal(t, int64(1), stats.PendingRefundCount)
	marked, err := MarkInvoiceTaxRefunded(app.Id, 1, "已原路退回")
	require.NoError(t, err)
	require.True(t, marked.TaxRefunded)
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

	// 3. 金额不匹配的回调：申请不推进，记告警并应答成功（不再让易支付无限重试）
	mismatch, err := CompleteInvoiceEpayTax("INVTAX_OLD_1", "alipay", "0.01")
	require.NoError(t, err)
	require.True(t, mismatch.AmountMismatch)
	require.True(t, mismatch.NeedsManualAlert)
	require.Equal(t, InvoiceStatusPendingPayment, mismatch.App.Status)
	require.Contains(t, mismatch.App.AdminNote, "不一致")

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

// 线下补单按充值赠送档位送赠金：赠金加到余额，但不算真实充值、不进开票金额。
func TestOfflineTopUpBonusIsGiftNotRecharged(t *testing.T) {
	cleanup := setupInvoiceTestDB(t)
	defer cleanup()

	ps := operation_setting.GetPaymentSetting()
	oldBonus := ps.AmountBonus
	ps.AmountBonus = map[int]float64{100: 2, 500: 3, 1000: 5}
	defer func() { ps.AmountBonus = oldBonus }()

	user := &User{Username: "offline_bonus", AffCode: "OFFB1", Password: "x", Status: 1, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(user).Error)

	top, quota, err := CreateOfflineTopUp(user.Id, 1000, "offline", true)
	require.NoError(t, err)
	require.Equal(t, 25_000_000, top.BonusQuota) // ¥1000 命中 5% 档，送 $50
	require.Equal(t, 525_000_000, quota)

	var u User
	require.NoError(t, DB.First(&u, user.Id).Error)
	require.Equal(t, 525_000_000, u.Quota)
	require.Equal(t, 500_000_000, u.RechargedQuota)

	// 不到最低档不送；只补订单不加额度时也不送
	small, quota, err := CreateOfflineTopUp(user.Id, 99.5, "usdt", true)
	require.NoError(t, err)
	require.Equal(t, 0, small.BonusQuota)
	require.Equal(t, 49_750_000, quota)
	noCredit, quota, err := CreateOfflineTopUp(user.Id, 600, "offline", false)
	require.NoError(t, err)
	require.Equal(t, 0, noCredit.BonusQuota)
	require.Equal(t, 0, quota)

	// 开票金额按实收：1000 + 99.5 + 600（只补订单的也有实收，可开票）
	orders, err := ListEligibleInvoiceOrders(user.Id)
	require.NoError(t, err)
	got := map[int]float64{}
	for _, o := range orders {
		got[o.OrderRefId] = o.Amount
	}
	require.InDelta(t, 1000.0, got[top.Id], 0.001)
	require.InDelta(t, 99.5, got[small.Id], 0.001)

	// 补记任务不会重复计入，赠金也不会被算进真实充值
	n, err := SyncTopUpRechargedQuota(time.Now().Unix()+3600, 1000)
	require.NoError(t, err)
	require.Equal(t, 0, n)
	_, r, _, err := GetUserAvailableRechargedQuota(user.Id)
	require.NoError(t, err)
	require.Equal(t, 549_750_000, r)
}
