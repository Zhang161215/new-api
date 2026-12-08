package model

import (
	"regexp"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupTicketTables(t *testing.T) (*User, *User) {
	t.Helper()
	require.NoError(t, DB.AutoMigrate(&User{}, &TopUp{}, &SubscriptionOrder{}, &Ticket{}, &TicketMessage{}, &TicketAttachment{}))
	t.Cleanup(func() {
		DB.Exec("DELETE FROM tickets")
		DB.Exec("DELETE FROM ticket_messages")
		DB.Exec("DELETE FROM ticket_attachments")
		DB.Exec("DELETE FROM users")
	})
	alice := &User{Username: "alice", Email: "alice@example.com", Password: "x", AffCode: "tkA1", Status: common.UserStatusEnabled}
	bob := &User{Username: "bob", Email: "bob@example.com", Password: "x", AffCode: "tkB1", Status: common.UserStatusEnabled}
	require.NoError(t, DB.Create(alice).Error)
	require.NoError(t, DB.Create(bob).Error)
	return alice, bob
}

func ticketMessageEvents(t *testing.T, ticketId int) []string {
	t.Helper()
	var events []string
	require.NoError(t, DB.Model(&TicketMessage{}).Where("ticket_id = ? AND role = ?", ticketId, TicketRoleSystem).Order("id").Pluck("event", &events).Error)
	return events
}

func TestTicketLifecycle(t *testing.T) {
	alice, _ := setupTicketTables(t)
	const adminId = 9999

	ticket, err := CreateTicket(alice.Id, "topup", "支付成功了，但是并没有到账", []TicketAttachmentInput{{StoragePath: "202612/a.jpg", Mime: "image/jpeg", Size: 10}}, TicketCreateLimits{})
	require.NoError(t, err)
	assert.Regexp(t, regexp.MustCompile(`^TK-\d{8}-0001$`), ticket.TicketNo)
	assert.Equal(t, TicketStatusPendingAdmin, ticket.Status)
	assert.True(t, ticket.AdminUnread)

	second, err := CreateTicket(alice.Id, "other", "second", nil, TicketCreateLimits{})
	require.NoError(t, err)
	assert.Regexp(t, regexp.MustCompile(`^TK-\d{8}-0002$`), second.TicketNo, "同一天编号递增")

	_, err = AddTicketMessage(ticket.Id, adminId, TicketRoleAdmin, "麻烦提供下订单号", nil)
	require.NoError(t, err)
	got, err := GetTicketById(ticket.Id)
	require.NoError(t, err)
	assert.Equal(t, TicketStatusPendingUser, got.Status)
	assert.True(t, got.UserUnread)
	assert.False(t, got.AdminUnread)
	assert.Equal(t, 2, got.MessageCount)

	_, err = AddTicketMessage(ticket.Id, alice.Id, TicketRoleUser, "USR123", nil)
	require.NoError(t, err)
	got, _ = GetTicketById(ticket.Id)
	assert.Equal(t, TicketStatusPendingAdmin, got.Status)
	assert.True(t, got.AdminUnread)

	require.NoError(t, CloseTicket(ticket.Id, alice.Id, TicketRoleUser))
	require.NoError(t, CloseTicket(ticket.Id, alice.Id, TicketRoleUser), "重复关闭不报错")
	got, _ = GetTicketById(ticket.Id)
	assert.Equal(t, TicketStatusClosed, got.Status)
	assert.Equal(t, alice.Id, got.ClosedBy)

	_, err = AddTicketMessage(ticket.Id, alice.Id, TicketRoleUser, "还在吗", nil)
	require.ErrorIs(t, err, ErrTicketClosed, "关闭后不能回复")

	require.NoError(t, ReopenTicket(ticket.Id, adminId))
	require.ErrorIs(t, ReopenTicket(ticket.Id, adminId), ErrTicketNotClosed)
	got, _ = GetTicketById(ticket.Id)
	assert.Equal(t, TicketStatusPendingAdmin, got.Status)
	assert.Zero(t, got.ClosedAt)
	assert.Equal(t, []string{TicketEventClosedByUser, TicketEventReopened}, ticketMessageEvents(t, ticket.Id))

	messages, attachments, err := GetTicketMessages(ticket.Id)
	require.NoError(t, err)
	require.Len(t, messages, 5)
	assert.Len(t, attachments[messages[0].Id], 1, "首条消息带的截图")
}

func TestTicketOwnershipAndSearch(t *testing.T) {
	alice, bob := setupTicketTables(t)
	ticket, err := CreateTicket(alice.Id, "api_error", "调用报错 500", nil, TicketCreateLimits{})
	require.NoError(t, err)

	_, err = GetUserTicket(ticket.Id, bob.Id)
	require.ErrorIs(t, err, ErrTicketNotFound, "别人的工单按不存在处理")
	_, err = GetUserTicket(ticket.Id, alice.Id)
	require.NoError(t, err)

	page := &common.PageInfo{Page: 1, PageSize: 20}
	items, total, err := GetAdminTickets(TicketListFilter{Keyword: "alice@example"}, page)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	assert.Equal(t, "alice", items[0].Username)
	assert.Equal(t, ticket.TicketNo, items[0].TicketNo)

	_, total, err = GetAdminTickets(TicketListFilter{Keyword: "bob"}, page)
	require.NoError(t, err)
	assert.EqualValues(t, 0, total)

	_, total, err = GetUserTickets(bob.Id, TicketListFilter{Keyword: ticket.TicketNo}, page)
	require.NoError(t, err)
	assert.EqualValues(t, 0, total, "用户列表只查自己的")
	list, total, err := GetUserTickets(alice.Id, TicketListFilter{Keyword: "500", Status: TicketStatusPendingAdmin}, page)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	assert.Equal(t, ticket.Id, list[0].Id)
}

func TestTicketCreateLimits(t *testing.T) {
	alice, _ := setupTicketTables(t)

	first, err := CreateTicket(alice.Id, "other", "one", nil, TicketCreateLimits{MaxOpen: 1, DailyMax: 2})
	require.NoError(t, err)
	_, err = CreateTicket(alice.Id, "other", "two", nil, TicketCreateLimits{MaxOpen: 1, DailyMax: 2})
	require.ErrorIs(t, err, ErrTicketOpenLimit)

	require.NoError(t, CloseTicket(first.Id, alice.Id, TicketRoleUser))
	_, err = CreateTicket(alice.Id, "other", "two", nil, TicketCreateLimits{MaxOpen: 1, DailyMax: 2})
	require.NoError(t, err, "关掉一个后可以再提")
	_, err = CreateTicket(alice.Id, "other", "three", nil, TicketCreateLimits{MaxOpen: 5, DailyMax: 2})
	require.ErrorIs(t, err, ErrTicketDailyLimit)
}

func TestAutoCloseStaleTicketsOnlyOnce(t *testing.T) {
	alice, _ := setupTicketTables(t)
	stale, err := CreateTicket(alice.Id, "other", "stale", nil, TicketCreateLimits{})
	require.NoError(t, err)
	fresh, err := CreateTicket(alice.Id, "other", "fresh", nil, TicketCreateLimits{})
	require.NoError(t, err)
	_, err = AddTicketMessage(stale.Id, 9999, TicketRoleAdmin, "reply", nil)
	require.NoError(t, err)
	_, err = AddTicketMessage(fresh.Id, 9999, TicketRoleAdmin, "reply", nil)
	require.NoError(t, err)

	old := time.Now().Add(-4 * 24 * time.Hour).Unix()
	require.NoError(t, DB.Model(&Ticket{}).Where("id = ?", stale.Id).Update("last_message_at", old).Error)
	before := time.Now().Add(-3 * 24 * time.Hour).Unix()

	closed, err := AutoCloseStaleTickets(before, 100)
	require.NoError(t, err)
	assert.Equal(t, 1, closed)
	closed, err = AutoCloseStaleTickets(before, 100)
	require.NoError(t, err)
	assert.Equal(t, 0, closed, "新旧两个容器都跑也只关一次")

	got, _ := GetTicketById(stale.Id)
	assert.Equal(t, TicketStatusClosed, got.Status)
	assert.Zero(t, got.ClosedBy)
	assert.Equal(t, []string{TicketEventAutoClosed}, ticketMessageEvents(t, stale.Id))
	got, _ = GetTicketById(fresh.Id)
	assert.Equal(t, TicketStatusPendingUser, got.Status)
}
