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

func TestDrawLotteryTen(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-ten", 13)
	addLotteryBatchPrize(t, 20)

	ten, err := DrawLotteryTen(u.Id, u.Username)
	require.NoError(t, err)
	require.Len(t, ten.Results, 10)
	require.Equal(t, 3, ten.Tickets)
	require.Empty(t, ten.Stopped)
	requireLotteryBatchState(t, u, 3, 10, 10)

	// 同一次十抽批次号相同，单抽没有批次号
	batchId := ten.Results[0].Draw.BatchId
	require.Len(t, batchId, 32)
	var n int64
	require.NoError(t, DB.Model(&LotteryDraw{}).Where("batch_id = ?", batchId).Count(&n).Error)
	require.Equal(t, int64(10), n)
	single, err := DrawLottery(u.Id, u.Username)
	require.NoError(t, err)
	require.Empty(t, single.Draw.BatchId)

	// 不够 10 次：一次都不抽
	_, err = DrawLotteryTen(u.Id, u.Username)
	require.ErrorIs(t, err, ErrLotteryNoTickets)
	requireLotteryBatchState(t, u, 2, 11, 11)
}

func TestDrawLotteryTenStopsWhenSoldOut(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-soldout", 14)
	addLotteryBatchPrize(t, 4)

	ten, err := DrawLotteryTen(u.Id, u.Username)
	require.NoError(t, err)
	require.Len(t, ten.Results, 4)
	require.Equal(t, LotteryStopSoldOut, ten.Stopped)
	require.Equal(t, 10, ten.Tickets)
	requireLotteryBatchState(t, u, 10, 4, 4)

	_, err = DrawLotteryTen(u.Id, u.Username)
	require.ErrorIs(t, err, ErrLotterySoldOut)
	requireLotteryBatchState(t, u, 10, 4, 4)
}

// 返还的次数留在钱包，不会接着抽
func TestDrawLotteryTenKeepsReturnedTickets(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-again", 10)
	require.NoError(t, CreateLotteryPrize(&LotteryPrize{Code: "again", Label: "再抽一次", Weight: 10, ExtraTicket: true, Enabled: true}))
	ten, err := DrawLotteryTen(u.Id, u.Username)
	require.NoError(t, err)
	require.Len(t, ten.Results, 10)
	require.Equal(t, 10, ten.Tickets)
}

// 关掉群播报只改这一个字段，不动次数；没有抽奖记录的用户也能关。
func TestSetLotteryBroadcastOff(t *testing.T) {
	u := newLotteryBatchUser(t, "batch-mute", 7)
	require.NoError(t, SetLotteryBroadcastOff(u.Id, true))
	wallet, err := GetLotteryWallet(u.Id)
	require.NoError(t, err)
	require.True(t, wallet.BroadcastOff)
	require.Equal(t, 7, wallet.Tickets)

	addLotteryBatchPrize(t, 20)
	muted, err := DrawLottery(u.Id, u.Username)
	require.NoError(t, err)
	wallet, err = GetLotteryWallet(u.Id)
	require.NoError(t, err)
	require.True(t, wallet.BroadcastOff, "抽奖不能把开关冲掉")

	require.NoError(t, SetLotteryBroadcastOff(u.Id, false))
	shown, err := DrawLottery(u.Id, u.Username)
	require.NoError(t, err)
	var rows []LotteryDraw
	require.NoError(t, DB.Where("user_id = ?", u.Id).Order("id").Find(&rows).Error)
	require.Len(t, rows, 2)
	require.Equal(t, muted.Draw.Id, rows[0].Id)
	require.True(t, rows[0].NoBroadcast, "重新打开后，关着时抽的仍然不播")
	require.Equal(t, shown.Draw.Id, rows[1].Id)
	require.False(t, rows[1].NoBroadcast)
	wallet, err = GetLotteryWallet(u.Id)
	require.NoError(t, err)
	require.False(t, wallet.BroadcastOff)

	fresh := u.Id + 9999
	require.NoError(t, SetLotteryBroadcastOff(fresh, true))
	wallet, err = GetLotteryWallet(fresh)
	require.NoError(t, err)
	require.True(t, wallet.BroadcastOff)
	require.Zero(t, wallet.Tickets)
	require.Error(t, SetLotteryBroadcastOff(0, true))
}
