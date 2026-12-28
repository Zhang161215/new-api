package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func newLotteryBatchUser(t *testing.T, name string, tickets int) *User {
	t.Helper()
	setupLotteryTables(t)
	u := &User{Username: name, AffCode: name, Password: "x", Quota: 1000, Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
	require.NoError(t, DB.Create(u).Error)
	t.Cleanup(func() { DB.Unscoped().Where("id = ?", u.Id).Delete(&User{}) })
	require.NoError(t, AdminGrantLotteryTickets(u.Id, tickets, "batch-"+name))
	return u
}

func addLotteryBatchPrize(t *testing.T, stock int) {
	t.Helper()
	prize := LotteryPrize{Code: "q1", Label: "$1.00", Weight: 10, QuotaAmount: 1, Enabled: true, RedemptionName: "lottery-q1"}
	require.NoError(t, CreateLotteryPrize(&prize))
	_, err := GenerateLotteryPrizeStock(&prize, stock, 1)
	require.NoError(t, err)
}

func requireLotteryBatchState(t *testing.T, u *User, tickets, draws, won int) {
	t.Helper()
	wallet, err := GetLotteryWallet(u.Id)
	require.NoError(t, err)
	require.Equal(t, tickets, wallet.Tickets)
	var n, used int64
	require.NoError(t, DB.Model(&LotteryDraw{}).Where("user_id = ?", u.Id).Count(&n).Error)
	require.Equal(t, int64(draws), n)
	require.NoError(t, DB.Model(&Redemption{}).Where("used_user_id = ? AND status = ?", u.Id, common.RedemptionCodeStatusUsed).Count(&used).Error)
	require.Equal(t, int64(won), used)
	var user User
	require.NoError(t, DB.First(&user, u.Id).Error)
	require.Equal(t, 1000+won*lotteryAmountToQuota(1), user.Quota)
}

func TestDrawLotteryBatchTenAndAll(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-ten", 13)
	addLotteryBatchPrize(t, 20)

	ten, err := DrawLotteryBatch(u.Id, u.Username, 10)
	require.NoError(t, err)
	require.Len(t, ten.Results, 10)
	require.Equal(t, 3, ten.Tickets)
	require.Empty(t, ten.Stopped)
	requireLotteryBatchState(t, u, 3, 10, 10)

	// 不够 10 次：一次都不抽
	_, err = DrawLotteryBatch(u.Id, u.Username, 10)
	require.ErrorIs(t, err, ErrLotteryNoTickets)
	requireLotteryBatchState(t, u, 3, 10, 10)

	all, err := DrawLotteryBatch(u.Id, u.Username, 0)
	require.NoError(t, err)
	require.Len(t, all.Results, 3)
	require.Empty(t, all.Stopped)
	requireLotteryBatchState(t, u, 0, 13, 13)

	_, err = DrawLotteryBatch(u.Id, u.Username, 0)
	require.ErrorIs(t, err, ErrLotteryNoTickets)
	_, err = DrawLotteryBatch(u.Id, u.Username, LotteryBatchMax+1)
	require.Error(t, err)
}

func TestDrawLotteryBatchStopsWhenSoldOut(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-soldout", 10)
	addLotteryBatchPrize(t, 4)

	batch, err := DrawLotteryBatch(u.Id, u.Username, 10)
	require.NoError(t, err)
	require.Len(t, batch.Results, 4)
	require.Equal(t, LotteryStopSoldOut, batch.Stopped)
	require.Equal(t, 6, batch.Tickets)
	requireLotteryBatchState(t, u, 6, 4, 4)

	_, err = DrawLotteryBatch(u.Id, u.Username, 0)
	require.ErrorIs(t, err, ErrLotterySoldOut)
	requireLotteryBatchState(t, u, 6, 4, 4)
}

// 一直抽中「再抽一次」也不会死循环
func TestDrawLotteryBatchCapsExtraTickets(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-again", 1)
	require.NoError(t, CreateLotteryPrize(&LotteryPrize{Code: "again", Label: "再抽一次", Weight: 10, ExtraTicket: true, Enabled: true}))
	batch, err := DrawLotteryBatch(u.Id, u.Username, 0)
	require.NoError(t, err)
	require.Len(t, batch.Results, LotteryBatchMax)
	require.Equal(t, 1, batch.Tickets)
}
