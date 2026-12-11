package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 本站 12-11：用户侧充值记录不再只显示最近 30 天（用户 spring 反馈「没有支付记录」）。
// 40 天前、400 天前的订单在用户列表、用户搜索、管理员按用户查询里都要查得到。
func TestUserTopUpHistoryShowsOldRecords(t *testing.T) {
	truncateTables(t)

	user := insertUserForPaymentGuardTest(t, 701, 0)
	now := common.GetTimestamp()
	day := int64(24 * 60 * 60)
	orders := []TopUp{
		{UserId: user.Id, Amount: 10, Money: 10, TradeNo: "HISTWINDOW-RECENT", PaymentMethod: "alipay", CreateTime: now - day, Status: common.TopUpStatusSuccess},
		{UserId: user.Id, Amount: 20, Money: 20, TradeNo: "HISTWINDOW-40D", PaymentMethod: "alipay", CreateTime: now - 40*day, Status: common.TopUpStatusSuccess},
		{UserId: user.Id, Amount: 30, Money: 30, TradeNo: "HISTWINDOW-400D", PaymentMethod: "wxpay", CreateTime: now - 400*day, Status: common.TopUpStatusSuccess},
	}
	for i := range orders {
		require.NoError(t, DB.Create(&orders[i]).Error)
	}

	page := &common.PageInfo{Page: 1, PageSize: 10}

	list, total, err := GetUserTopUps(user.Id, page)
	require.NoError(t, err)
	assert.EqualValues(t, 3, total)
	require.Len(t, list, 3)
	tradeNos := []string{list[0].TradeNo, list[1].TradeNo, list[2].TradeNo}
	assert.ElementsMatch(t, []string{"HISTWINDOW-RECENT", "HISTWINDOW-40D", "HISTWINDOW-400D"}, tradeNos)

	// 不带 % 是完整匹配订单号
	found, total, err := SearchUserTopUps(user.Id, "HISTWINDOW-400D", page)
	require.NoError(t, err)
	assert.EqualValues(t, 1, total)
	require.Len(t, found, 1)
	assert.Equal(t, "HISTWINDOW-400D", found[0].TradeNo)

	// 带 % 的模糊搜索也能搜到 40 天前的
	found, total, err = SearchUserTopUps(user.Id, "HISTWINDOW-40%", page)
	require.NoError(t, err)
	assert.EqualValues(t, 2, total)
	assert.Len(t, found, 2)

	// 搜索的 LIKE 防护仍然生效
	_, _, err = SearchUserTopUps(user.Id, "%%", page)
	assert.Error(t, err)
}
