package controller

import (
	"errors"
	"mime/multipart"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// 本站：工单系统接口。用户侧 /api/ticket、/api/ticket/self/*，管理侧 /api/ticket/admin/*。

// 文字 2000 字 + 3 张 3MB 图片，留足 multipart 包装的余量。
const ticketRequestMaxBytes = 12 << 20

type ticketView struct {
	Id            int    `json:"id"`
	TicketNo      string `json:"ticket_no"`
	Category      string `json:"category"`
	CategoryLabel string `json:"category_label"`
	Summary       string `json:"summary"`
	Status        int    `json:"status"`
	MessageCount  int    `json:"message_count"`
	LastMessageAt int64  `json:"last_message_at"`
	CreatedAt     int64  `json:"created_at"`
	ClosedAt      int64  `json:"closed_at"`
	// Unread 用户侧表示客服有新回复，管理侧表示用户有新消息。
	Unread bool             `json:"unread"`
	User   *ticketUserBrief `json:"user,omitempty"`
}

type ticketUserBrief struct {
	Id       int    `json:"id"`
	Username string `json:"username"`
	Email    string `json:"email"`
}

type ticketImageView struct {
	Id      int    `json:"id"`
	Url     string `json:"url"`
	Width   int    `json:"width"`
	Height  int    `json:"height"`
	Expired bool   `json:"expired"`
}

type ticketMessageView struct {
	Id         int               `json:"id"`
	Role       string            `json:"role"`
	Event      string            `json:"event,omitempty"`
	SenderName string            `json:"sender_name"`
	Content    string            `json:"content"`
	Images     []ticketImageView `json:"images"`
	CreatedAt  int64             `json:"created_at"`
}

func newTicketView(t *model.Ticket, lang string, admin bool) ticketView {
	unread := t.UserUnread
	if admin {
		unread = t.AdminUnread
	}
	return ticketView{
		Id:            t.Id,
		TicketNo:      t.TicketNo,
		Category:      t.Category,
		CategoryLabel: service.TicketCategoryLabel(t.Category, lang),
		Summary:       t.Summary,
		Status:        t.Status,
		MessageCount:  t.MessageCount,
		LastMessageAt: t.LastMessageAt,
		CreatedAt:     t.CreatedAt,
		ClosedAt:      t.ClosedAt,
		Unread:        unread,
	}
}

func ticketIdParam(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiError(c, service.TicketErrorMessage(model.ErrTicketNotFound))
		return 0, false
	}
	return id, true
}

func ticketListFilter(c *gin.Context) model.TicketListFilter {
	status, _ := strconv.Atoi(c.Query("status"))
	return model.TicketListFilter{
		Keyword:  c.Query("keyword"),
		Status:   status,
		Category: c.Query("category"),
	}
}

// readTicketSubmission 同时接受 multipart（带图）和 JSON（纯文字）。
func readTicketSubmission(c *gin.Context) (category, content string, files []*multipart.FileHeader, err error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, ticketRequestMaxBytes)
	if strings.HasPrefix(c.ContentType(), "multipart/") {
		form, formErr := c.MultipartForm()
		if formErr != nil {
			return "", "", nil, common.NewMessage("Invalid request")
		}
		return c.PostForm("category"), c.PostForm("content"), form.File["images"], nil
	}
	var body struct {
		Category string `json:"category"`
		Content  string `json:"content"`
	}
	if decodeErr := common.DecodeJson(c.Request.Body, &body); decodeErr != nil {
		return "", "", nil, common.NewMessage("Invalid request")
	}
	return body.Category, body.Content, nil, nil
}

// buildTicketMessages 组装对话。用户侧看不到客服的用户名，统一显示「客服」。
func buildTicketMessages(c *gin.Context, ticket *model.Ticket, admin bool) ([]ticketMessageView, error) {
	messages, attachments, err := model.GetTicketMessages(ticket.Id)
	if err != nil {
		return nil, err
	}
	lang := common.RequestLanguage(c)
	names := map[int]string{}
	senderName := func(id int) string {
		if name, ok := names[id]; ok {
			return name
		}
		name := ""
		if user, err := model.GetUserById(id, false); err == nil {
			name = user.Username
		}
		names[id] = name
		return name
	}
	views := make([]ticketMessageView, 0, len(messages))
	for _, msg := range messages {
		view := ticketMessageView{
			Id:        msg.Id,
			Role:      msg.Role,
			Event:     msg.Event,
			Content:   msg.Content,
			Images:    []ticketImageView{},
			CreatedAt: msg.CreatedAt,
		}
		switch msg.Role {
		case model.TicketRoleUser:
			view.SenderName = senderName(msg.SenderId)
		case model.TicketRoleAdmin:
			view.SenderName = common.NewMessage("Customer service").Localized(lang)
			if admin {
				view.SenderName = senderName(msg.SenderId)
			}
		case model.TicketRoleSystem:
			view.Content = service.TicketEventLabel(msg.Event, lang)
			if admin && msg.SenderId > 0 {
				view.SenderName = senderName(msg.SenderId)
			}
		}
		for _, att := range attachments[msg.Id] {
			img := ticketImageView{Id: att.Id, Width: att.Width, Height: att.Height, Expired: att.ExpiredAt > 0}
			if !img.Expired {
				img.Url = service.TicketAttachmentURL(att.Id)
			}
			view.Images = append(view.Images, img)
		}
		views = append(views, view)
	}
	return views, nil
}

// ---------------- 用户侧 ----------------

// GetTicketConfig GET /api/ticket/config
func GetTicketConfig(c *gin.Context) {
	setting := operation_setting.GetTicketSetting()
	lang := common.RequestLanguage(c)
	categories := make([]gin.H, 0, len(model.TicketCategories))
	for _, key := range model.TicketCategories {
		categories = append(categories, gin.H{"key": key, "label": service.TicketCategoryLabel(key, lang)})
	}
	common.ApiSuccess(c, gin.H{
		"enabled":       setting.Enabled,
		"service_hours": setting.ServiceHours,
		"categories":    categories,
		"max_images":    model.TicketMaxImages,
		"max_image_mb":  service.TicketImageMaxBytes >> 20,
		"max_content":   model.TicketMaxContentRunes,
	})
}

func ticketEnabled(c *gin.Context) bool {
	if operation_setting.GetTicketSetting().Enabled {
		return true
	}
	common.ApiError(c, service.TicketDisabledError())
	return false
}

// GetSelfTickets GET /api/ticket/self
func GetSelfTickets(c *gin.Context) {
	if !ticketEnabled(c) {
		return
	}
	pageInfo := common.GetPageQuery(c)
	tickets, total, err := model.GetUserTickets(c.GetInt("id"), ticketListFilter(c), pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	lang := common.RequestLanguage(c)
	items := make([]ticketView, 0, len(tickets))
	for _, t := range tickets {
		items = append(items, newTicketView(t, lang, false))
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(items)
	common.ApiSuccess(c, pageInfo)
}

// CreateSelfTicket POST /api/ticket
func CreateSelfTicket(c *gin.Context) {
	if !ticketEnabled(c) {
		return
	}
	category, content, files, err := readTicketSubmission(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	ticket, masked, err := service.CreateTicket(c.GetInt("id"), category, content, files)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket": newTicketView(ticket, common.RequestLanguage(c), false), "masked": masked})
}

// GetSelfTicket GET /api/ticket/self/:id
func GetSelfTicket(c *gin.Context) {
	if !ticketEnabled(c) {
		return
	}
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	ticket, err := model.GetUserTicket(id, c.GetInt("id"))
	if err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	messages, err := buildTicketMessages(c, ticket, false)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if ticket.UserUnread {
		_ = model.MarkTicketReadByUser(ticket.Id)
		ticket.UserUnread = false
	}
	common.ApiSuccess(c, gin.H{"ticket": newTicketView(ticket, common.RequestLanguage(c), false), "messages": messages})
}

// ReplySelfTicket POST /api/ticket/self/:id/messages
func ReplySelfTicket(c *gin.Context) {
	if !ticketEnabled(c) {
		return
	}
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	ticket, err := model.GetUserTicket(id, c.GetInt("id"))
	if err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	_, content, files, err := readTicketSubmission(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	msg, masked, err := service.ReplyTicket(ticket, c.GetInt("id"), model.TicketRoleUser, content, files)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"message_id": msg.Id, "masked": masked})
}

// CloseSelfTicket POST /api/ticket/self/:id/close
func CloseSelfTicket(c *gin.Context) {
	if !ticketEnabled(c) {
		return
	}
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	userId := c.GetInt("id")
	if _, err := model.GetUserTicket(id, userId); err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	if err := model.CloseTicket(id, userId, model.TicketRoleUser); err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	common.ApiSuccess(c, nil)
}

// GetSelfTicketUnread GET /api/ticket/self/unread —— 侧边栏角标。功能关闭时返回 0，不报错。
func GetSelfTicketUnread(c *gin.Context) {
	if !operation_setting.GetTicketSetting().Enabled {
		common.ApiSuccess(c, gin.H{"count": 0})
		return
	}
	count, err := model.CountUserUnreadTickets(c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"count": count})
}

// ---------------- 管理侧（功能开关不影响管理员查看） ----------------

// GetAdminTickets GET /api/ticket/admin
func GetAdminTickets(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	items, total, err := model.GetAdminTickets(ticketListFilter(c), pageInfo)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	lang := common.RequestLanguage(c)
	views := make([]ticketView, 0, len(items))
	for _, item := range items {
		view := newTicketView(&item.Ticket, lang, true)
		view.User = &ticketUserBrief{Id: item.UserId, Username: item.Username, Email: item.Email}
		views = append(views, view)
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(views)
	common.ApiSuccess(c, pageInfo)
}

// GetAdminTicketStats GET /api/ticket/admin/stats —— 侧边栏角标：待处理数、有未读消息的工单数。
func GetAdminTicketStats(c *gin.Context) {
	pending, unread, err := model.CountAdminTicketStats()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"pending": pending, "unread": unread})
}

// GetAdminTicket GET /api/ticket/admin/:id
func GetAdminTicket(c *gin.Context) {
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	ticket, err := model.GetTicketById(id)
	if err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	messages, err := buildTicketMessages(c, ticket, true)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if ticket.AdminUnread {
		_ = model.MarkTicketReadByAdmin(ticket.Id)
		ticket.AdminUnread = false
	}
	view := newTicketView(ticket, common.RequestLanguage(c), true)
	if owner, err := model.GetUserById(ticket.UserId, false); err == nil {
		view.User = &ticketUserBrief{Id: owner.Id, Username: owner.Username, Email: owner.Email}
	}
	common.ApiSuccess(c, gin.H{"ticket": view, "messages": messages})
}

// GetAdminTicketContext GET /api/ticket/admin/:id/context —— 右侧用户面板。
func GetAdminTicketContext(c *gin.Context) {
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	ticket, err := model.GetTicketById(id)
	if err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	ctx, err := model.GetTicketUserContext(ticket.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	lang := common.RequestLanguage(c)
	recent := make([]ticketView, 0, len(ctx.Tickets.Recent))
	for _, t := range ctx.Tickets.Recent {
		recent = append(recent, newTicketView(t, lang, true))
	}
	// 金额币种随支付渠道（Stripe 是美元），不补的话前端只能猜
	FillTopUpCurrency(ctx.RecentTopups)
	common.ApiSuccess(c, gin.H{
		"user":          ctx.User,
		"stats":         ctx.Stats,
		"topup_totals":  ticketTopupTotals(ctx.Stats.TopupByMethod),
		"tickets":       gin.H{"total": ctx.Tickets.Total, "open": ctx.Tickets.Open, "recent": recent},
		"recent_topups": ctx.RecentTopups,
	})
}

type ticketCurrencyTotal struct {
	CurrencyCode   string  `json:"currency_code"`
	CurrencySymbol string  `json:"currency_symbol"`
	Amount         float64 `json:"amount"`
}

// ticketTopupTotals 把按支付方式汇总的金额换成按币种汇总（币种规则同收据），金额大的在前。
// stats.topup_total 是不分币种直接相加的，人民币和美元混在一起时不能直接显示。
func ticketTopupTotals(byMethod map[string]float64) []ticketCurrencyTotal {
	totals := make([]ticketCurrencyTotal, 0, 2)
	index := map[string]int{}
	for method, amount := range byMethod {
		if amount == 0 {
			continue
		}
		code, symbol := receiptCurrency(method)
		if i, ok := index[code]; ok {
			totals[i].Amount += amount
			continue
		}
		index[code] = len(totals)
		totals = append(totals, ticketCurrencyTotal{CurrencyCode: code, CurrencySymbol: symbol, Amount: amount})
	}
	sort.Slice(totals, func(i, j int) bool {
		if totals[i].Amount != totals[j].Amount {
			return totals[i].Amount > totals[j].Amount
		}
		return totals[i].CurrencyCode < totals[j].CurrencyCode
	})
	return totals
}

// ReplyAdminTicket POST /api/ticket/admin/:id/messages
func ReplyAdminTicket(c *gin.Context) {
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	ticket, err := model.GetTicketById(id)
	if err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	_, content, files, err := readTicketSubmission(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	msg, masked, err := service.ReplyTicket(ticket, c.GetInt("id"), model.TicketRoleAdmin, content, files)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"message_id": msg.Id, "masked": masked})
}

// CloseAdminTicket POST /api/ticket/admin/:id/close
func CloseAdminTicket(c *gin.Context) {
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	if err := model.CloseTicket(id, c.GetInt("id"), model.TicketRoleAdmin); err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	common.ApiSuccess(c, nil)
}

// ReopenAdminTicket POST /api/ticket/admin/:id/reopen
func ReopenAdminTicket(c *gin.Context) {
	id, ok := ticketIdParam(c)
	if !ok {
		return
	}
	if err := model.ReopenTicket(id, c.GetInt("id")); err != nil {
		common.ApiError(c, service.TicketErrorMessage(err))
		return
	}
	common.ApiSuccess(c, nil)
}

// BatchCloseAdminTickets POST /api/ticket/admin/batch-close {"ids":[1,2]}
func BatchCloseAdminTickets(c *gin.Context) {
	var body struct {
		Ids []int `json:"ids"`
	}
	if err := common.DecodeJson(c.Request.Body, &body); err != nil || len(body.Ids) == 0 || len(body.Ids) > 100 {
		common.ApiErrorT(c, "Invalid request")
		return
	}
	adminId := c.GetInt("id")
	closed := 0
	for _, id := range body.Ids {
		if err := model.CloseTicket(id, adminId, model.TicketRoleAdmin); err != nil {
			if errors.Is(err, model.ErrTicketNotFound) {
				continue
			}
			common.ApiError(c, err)
			return
		}
		closed++
	}
	common.ApiSuccess(c, gin.H{"closed": closed})
}

// ---------------- 截图 ----------------

// GetTicketAttachment GET /api/ticket/attachment/:id?exp=&sig= —— 签名地址，不需要登录头。
func GetTicketAttachment(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 || !service.VerifyTicketAttachmentURL(id, c.Query("exp"), c.Query("sig")) {
		c.Status(http.StatusForbidden)
		return
	}
	att, err := model.GetTicketAttachment(id)
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	path, err := service.OpenTicketAttachment(att)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.Status(http.StatusGone)
			return
		}
		c.Status(http.StatusInternalServerError)
		return
	}
	c.Header("Content-Type", "image/jpeg")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	c.Header("Cache-Control", "private, max-age=3600")
	c.File(path)
}
