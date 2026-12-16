package controller

import (
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupTicketContextTest(t *testing.T) {
	t.Helper()
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousType, previousLogType := common.MainDatabaseType(), common.LogDatabaseType()
	previousMaster, previousCache, previousRedis, previousSQLite := common.IsMasterNode, common.MemoryCacheEnabled, common.RedisEnabled, common.SQLitePath
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousType, previousLogType)
		common.IsMasterNode, common.MemoryCacheEnabled, common.RedisEnabled, common.SQLitePath = previousMaster, previousCache, previousRedis, previousSQLite
	})
	t.Setenv("SQL_DSN", "")
	t.Setenv("LOG_SQL_DSN", "")
	common.IsMasterNode, common.MemoryCacheEnabled, common.RedisEnabled = false, false, false
	common.SQLitePath = filepath.Join(t.TempDir(), "ticket-context.db")
	require.NoError(t, model.InitDB())
	sqlDB, err := model.DB.DB()
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })
	model.LOG_DB = model.DB
	common.SetLogDatabaseType(common.MainDatabaseType())
	require.NoError(t, model.DB.AutoMigrate(&model.User{}, &model.TopUp{}, &model.SubscriptionOrder{}, &model.Ticket{}, &model.TicketMessage{}, &model.TicketAttachment{}))
}

// 右侧用户面板的「最近充值」要带上币种：Stripe 订单是美元，易支付是人民币。
// 之前前端把金额一律写成 ¥，$73 会显示成 ¥73。
func TestGetAdminTicketContextFillsTopUpCurrency(t *testing.T) {
	gin.SetMode(gin.TestMode)
	setupTicketContextTest(t)

	user := &model.User{Username: "ctx-currency", Email: "ctx@example.com", Password: "x", AffCode: "tkCtx1", Status: common.UserStatusEnabled}
	require.NoError(t, model.DB.Create(user).Error)
	ticket, err := model.CreateTicket(user.Id, "topup", "充值没到账", nil, model.TicketCreateLimits{})
	require.NoError(t, err)
	require.NoError(t, model.DB.Create(&model.TopUp{UserId: user.Id, Money: 20, TradeNo: "ctx-epay-1", PaymentMethod: "alipay", Status: common.TopUpStatusSuccess}).Error)
	require.NoError(t, model.DB.Create(&model.TopUp{UserId: user.Id, Money: 73, TradeNo: "ctx-stripe-1", PaymentMethod: "stripe", Status: common.TopUpStatusSuccess}).Error)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest("GET", "/api/ticket/admin/"+strconv.Itoa(ticket.Id)+"/context", nil)
	c.Params = gin.Params{{Key: "id", Value: strconv.Itoa(ticket.Id)}}
	GetAdminTicketContext(c)

	var resp struct {
		Success bool `json:"success"`
		Data    struct {
			RecentTopups []struct {
				TradeNo        string `json:"trade_no"`
				CurrencyCode   string `json:"currency_code"`
				CurrencySymbol string `json:"currency_symbol"`
			} `json:"recent_topups"`
			TopupTotals []struct {
				CurrencyCode   string  `json:"currency_code"`
				CurrencySymbol string  `json:"currency_symbol"`
				Amount         float64 `json:"amount"`
			} `json:"topup_totals"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &resp), w.Body.String())
	require.True(t, resp.Success, w.Body.String())
	require.Len(t, resp.Data.RecentTopups, 2)

	got := map[string][2]string{}
	for _, topup := range resp.Data.RecentTopups {
		got[topup.TradeNo] = [2]string{topup.CurrencyCode, topup.CurrencySymbol}
	}
	assert.Equal(t, [2]string{"USD", "$"}, got["ctx-stripe-1"])
	assert.Equal(t, [2]string{"CNY", "¥"}, got["ctx-epay-1"])

	// 累计充值按币种分开：¥20 + $73 不能加成 ¥93；美元金额大，排在前面
	require.Len(t, resp.Data.TopupTotals, 2)
	assert.Equal(t, "USD", resp.Data.TopupTotals[0].CurrencyCode)
	assert.Equal(t, "$", resp.Data.TopupTotals[0].CurrencySymbol)
	assert.InDelta(t, 73, resp.Data.TopupTotals[0].Amount, 0.001)
	assert.Equal(t, "CNY", resp.Data.TopupTotals[1].CurrencyCode)
	assert.InDelta(t, 20, resp.Data.TopupTotals[1].Amount, 0.001)
}

func TestTicketTopupTotalsMergesSameCurrency(t *testing.T) {
	totals := ticketTopupTotals(map[string]float64{"alipay": 100, "wxpay": 50, "offline": 200, "creem": 30, "stripe": 0})
	require.Len(t, totals, 2, "支付宝、微信和线下补单（录入实收人民币）都是人民币，合成一条；金额为 0 的渠道不显示")
	assert.Equal(t, "CNY", totals[0].CurrencyCode)
	assert.InDelta(t, 350, totals[0].Amount, 0.001)
	assert.Equal(t, "USD", totals[1].CurrencyCode)
	assert.InDelta(t, 30, totals[1].Amount, 0.001)
	assert.Empty(t, ticketTopupTotals(nil))
}
