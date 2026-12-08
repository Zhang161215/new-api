package model

import (
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// 本站：工单系统。用户提交问题，管理员（目前只有站长一人）在后台回复。
//
// 状态只有三个：
//
//	1 待客服处理：用户新建、用户回复、管理员重开之后
//	2 待用户回复：管理员回复之后
//	3 已关闭：用户关闭、管理员关闭、待用户回复超时自动关闭
//
// 已关闭的工单用户不能再回复，只能由管理员重开。
const (
	TicketStatusPendingAdmin = 1
	TicketStatusPendingUser  = 2
	TicketStatusClosed       = 3
)

const (
	TicketRoleUser   = "user"
	TicketRoleAdmin  = "admin"
	TicketRoleSystem = "system"
)

// 系统消息的事件码，前端可按事件码自己出文案；接口也会按读者语言渲染好 content。
const (
	TicketEventClosedByUser  = "closed_by_user"
	TicketEventClosedByAdmin = "closed_by_admin"
	TicketEventAutoClosed    = "auto_closed"
	TicketEventReopened      = "reopened"
)

// TicketCategories 问题类型，顺序即前端展示顺序。
var TicketCategories = []string{"api_error", "topup", "account", "other"}

const (
	TicketMaxContentRunes = 2000
	TicketSummaryRunes    = 100
	TicketMaxImages       = 3
)

var (
	ErrTicketNotFound      = errors.New("ticket not found")
	ErrTicketClosed        = errors.New("ticket is closed")
	ErrTicketNotClosed     = errors.New("ticket is not closed")
	ErrTicketOpenLimit     = errors.New("too many open tickets")
	ErrTicketDailyLimit    = errors.New("daily ticket limit reached")
	ErrTicketNumberExhaust = errors.New("failed to allocate ticket number")
)

type Ticket struct {
	Id            int    `json:"id"`
	TicketNo      string `json:"ticket_no" gorm:"type:varchar(32);uniqueIndex"`
	UserId        int    `json:"user_id" gorm:"index"`
	Category      string `json:"category" gorm:"type:varchar(32);index"`
	Summary       string `json:"summary" gorm:"type:varchar(255)"`
	Status        int    `json:"status" gorm:"index"`
	MessageCount  int    `json:"message_count"`
	LastMessageAt int64  `json:"last_message_at" gorm:"index"`
	// UserUnread：管理员回复或关闭后置真，用户打开详情后清零；AdminUnread 反之。
	UserUnread  bool  `json:"user_unread"`
	AdminUnread bool  `json:"admin_unread"`
	ClosedAt    int64 `json:"closed_at"`
	// ClosedBy 关闭人的用户 id；0 表示超时自动关闭。
	ClosedBy  int   `json:"closed_by"`
	CreatedAt int64 `json:"created_at" gorm:"index"`
	UpdatedAt int64 `json:"updated_at"`
}

type TicketMessage struct {
	Id       int    `json:"id"`
	TicketId int    `json:"ticket_id" gorm:"index"`
	SenderId int    `json:"sender_id"`
	Role     string `json:"role" gorm:"type:varchar(16)"`
	// Event 只有系统消息才有，取值见 TicketEvent*。
	Event     string `json:"event" gorm:"type:varchar(32)"`
	Content   string `json:"content" gorm:"type:text"`
	CreatedAt int64  `json:"created_at"`
}

type TicketAttachment struct {
	Id          int    `json:"id"`
	TicketId    int    `json:"ticket_id" gorm:"index"`
	MessageId   int    `json:"message_id" gorm:"index"`
	UploaderId  int    `json:"uploader_id"`
	StoragePath string `json:"-" gorm:"type:varchar(255)"`
	Mime        string `json:"mime" gorm:"type:varchar(32)"`
	Size        int64  `json:"size"`
	Width       int    `json:"width"`
	Height      int    `json:"height"`
	Sha256      string `json:"-" gorm:"type:varchar(64)"`
	CreatedAt   int64  `json:"created_at" gorm:"index"`
	// ExpiredAt 文件被清理的时间；非 0 表示图片已过期，只留记录。
	ExpiredAt int64 `json:"expired_at"`
}

// TicketAttachmentInput 是已经落盘的图片，model 层只负责入库。
type TicketAttachmentInput struct {
	StoragePath string
	Mime        string
	Size        int64
	Width       int
	Height      int
	Sha256      string
}

type TicketCreateLimits struct {
	MaxOpen  int
	DailyMax int
}

type TicketListFilter struct {
	Keyword  string
	Status   int
	Category string
}

// TicketListItem 管理员列表多带用户名和邮箱。
type TicketListItem struct {
	Ticket
	Username string `json:"username,omitempty"`
	Email    string `json:"email,omitempty"`
}

var ticketNoLocation = time.FixedZone("CST", 8*3600)

func IsValidTicketCategory(category string) bool {
	return slices.Contains(TicketCategories, category)
}

// TicketSummary 截取首条描述作为列表摘要。
func TicketSummary(content string) string {
	content = strings.Join(strings.Fields(content), " ")
	runes := []rune(content)
	if len(runes) > TicketSummaryRunes {
		return string(runes[:TicketSummaryRunes]) + "…"
	}
	return content
}

func ticketDayStart(now time.Time) int64 {
	local := now.In(ticketNoLocation)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, ticketNoLocation).Unix()
}

// nextTicketNo 取北京时间当天已有的最大编号加一：TK-20261207-0010。
// 并发时可能撞号，由唯一索引兜底、调用方重试。
func nextTicketNo(tx *gorm.DB, now time.Time) (string, error) {
	prefix := "TK-" + now.In(ticketNoLocation).Format("20060102") + "-"
	var last []string
	if err := tx.Model(&Ticket{}).
		Where("ticket_no LIKE ?", prefix+"%").
		Order("ticket_no DESC").
		Limit(1).
		Pluck("ticket_no", &last).Error; err != nil {
		return "", err
	}
	seq := 1
	if len(last) > 0 {
		if n, err := strconv.Atoi(strings.TrimPrefix(last[0], prefix)); err == nil {
			seq = n + 1
		}
	}
	return fmt.Sprintf("%s%04d", prefix, seq), nil
}

func createTicketAttachments(tx *gorm.DB, ticketId, messageId, uploaderId int, inputs []TicketAttachmentInput, now int64) error {
	for _, in := range inputs {
		att := TicketAttachment{
			TicketId:    ticketId,
			MessageId:   messageId,
			UploaderId:  uploaderId,
			StoragePath: in.StoragePath,
			Mime:        in.Mime,
			Size:        in.Size,
			Width:       in.Width,
			Height:      in.Height,
			Sha256:      in.Sha256,
			CreatedAt:   now,
		}
		if err := tx.Create(&att).Error; err != nil {
			return err
		}
	}
	return nil
}

// CreateTicket 新建工单和首条消息。limits 里为 0 的项不限制。
func CreateTicket(userId int, category, content string, attachments []TicketAttachmentInput, limits TicketCreateLimits) (*Ticket, error) {
	var created *Ticket
	var lastErr error
	for range 5 {
		lastErr = DB.Transaction(func(tx *gorm.DB) error {
			now := time.Now()
			if limits.MaxOpen > 0 {
				var open int64
				if err := tx.Model(&Ticket{}).Where("user_id = ? AND status <> ?", userId, TicketStatusClosed).Count(&open).Error; err != nil {
					return err
				}
				if open >= int64(limits.MaxOpen) {
					return ErrTicketOpenLimit
				}
			}
			if limits.DailyMax > 0 {
				var today int64
				if err := tx.Model(&Ticket{}).Where("user_id = ? AND created_at >= ?", userId, ticketDayStart(now)).Count(&today).Error; err != nil {
					return err
				}
				if today >= int64(limits.DailyMax) {
					return ErrTicketDailyLimit
				}
			}
			ticketNo, err := nextTicketNo(tx, now)
			if err != nil {
				return err
			}
			ts := now.Unix()
			ticket := &Ticket{
				TicketNo:      ticketNo,
				UserId:        userId,
				Category:      category,
				Summary:       TicketSummary(content),
				Status:        TicketStatusPendingAdmin,
				MessageCount:  1,
				LastMessageAt: ts,
				AdminUnread:   true,
				CreatedAt:     ts,
				UpdatedAt:     ts,
			}
			if err := tx.Create(ticket).Error; err != nil {
				return err
			}
			msg := &TicketMessage{TicketId: ticket.Id, SenderId: userId, Role: TicketRoleUser, Content: content, CreatedAt: ts}
			if err := tx.Create(msg).Error; err != nil {
				return err
			}
			if err := createTicketAttachments(tx, ticket.Id, msg.Id, userId, attachments, ts); err != nil {
				return err
			}
			created = ticket
			return nil
		})
		if lastErr == nil {
			return created, nil
		}
		if !isUniqueViolation(lastErr) {
			return nil, lastErr
		}
	}
	return nil, fmt.Errorf("%w: %v", ErrTicketNumberExhaust, lastErr)
}

func GetTicketById(id int) (*Ticket, error) {
	var ticket Ticket
	if err := DB.Where("id = ?", id).First(&ticket).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTicketNotFound
		}
		return nil, err
	}
	return &ticket, nil
}

// GetUserTicket 只返回属于该用户的工单；别人的工单一律按不存在处理。
func GetUserTicket(id, userId int) (*Ticket, error) {
	ticket, err := GetTicketById(id)
	if err != nil {
		return nil, err
	}
	if ticket.UserId != userId {
		return nil, ErrTicketNotFound
	}
	return ticket, nil
}

func applyTicketFilter(query *gorm.DB, filter TicketListFilter, admin bool) *gorm.DB {
	if filter.Status > 0 {
		query = query.Where("tickets.status = ?", filter.Status)
	}
	if filter.Category != "" {
		query = query.Where("tickets.category = ?", filter.Category)
	}
	keyword := strings.TrimSpace(filter.Keyword)
	if keyword == "" {
		return query
	}
	like := "%" + keyword + "%"
	if !admin {
		return query.Where("tickets.ticket_no LIKE ? OR tickets.summary LIKE ?", like, like)
	}
	return query.Where(
		"tickets.ticket_no LIKE ? OR tickets.summary LIKE ? OR tickets.user_id IN (?)",
		like, like,
		DB.Model(&User{}).Select("id").Where("username LIKE ? OR email LIKE ?", like, like),
	)
}

func GetUserTickets(userId int, filter TicketListFilter, pageInfo *common.PageInfo) ([]*Ticket, int64, error) {
	// Session 让同一个查询条件可以先 Count 再 Find，互不污染。
	query := applyTicketFilter(DB.Model(&Ticket{}).Where("tickets.user_id = ?", userId), filter, false).Session(&gorm.Session{})
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	tickets := make([]*Ticket, 0)
	err := query.Order("tickets.last_message_at DESC, tickets.id DESC").
		Offset(pageInfo.GetStartIdx()).Limit(pageInfo.GetPageSize()).
		Find(&tickets).Error
	return tickets, total, err
}

func GetAdminTickets(filter TicketListFilter, pageInfo *common.PageInfo) ([]*TicketListItem, int64, error) {
	query := applyTicketFilter(DB.Model(&Ticket{}), filter, true).Session(&gorm.Session{})
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	items := make([]*TicketListItem, 0)
	err := query.Select("tickets.*, users.username AS username, users.email AS email").
		Joins("LEFT JOIN users ON users.id = tickets.user_id").
		Order("tickets.last_message_at DESC, tickets.id DESC").
		Offset(pageInfo.GetStartIdx()).Limit(pageInfo.GetPageSize()).
		Scan(&items).Error
	return items, total, err
}

func GetTicketMessages(ticketId int) ([]*TicketMessage, map[int][]*TicketAttachment, error) {
	messages := make([]*TicketMessage, 0)
	if err := DB.Where("ticket_id = ?", ticketId).Order("id ASC").Find(&messages).Error; err != nil {
		return nil, nil, err
	}
	var attachments []*TicketAttachment
	if err := DB.Where("ticket_id = ?", ticketId).Order("id ASC").Find(&attachments).Error; err != nil {
		return nil, nil, err
	}
	byMessage := make(map[int][]*TicketAttachment, len(attachments))
	for _, att := range attachments {
		byMessage[att.MessageId] = append(byMessage[att.MessageId], att)
	}
	return messages, byMessage, nil
}

func GetTicketAttachment(id int) (*TicketAttachment, error) {
	var att TicketAttachment
	if err := DB.Where("id = ?", id).First(&att).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTicketNotFound
		}
		return nil, err
	}
	return &att, nil
}

func lockTicket(tx *gorm.DB, id int) (*Ticket, error) {
	var ticket Ticket
	if err := lockForUpdate(tx).Where("id = ?", id).First(&ticket).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTicketNotFound
		}
		return nil, err
	}
	return &ticket, nil
}

// AddTicketMessage 用户或管理员回复。用户回复后状态回到「待客服处理」，管理员回复后变为「待用户回复」。
func AddTicketMessage(ticketId, senderId int, role, content string, attachments []TicketAttachmentInput) (*TicketMessage, error) {
	if role != TicketRoleUser && role != TicketRoleAdmin {
		return nil, fmt.Errorf("invalid ticket message role %q", role)
	}
	var msg *TicketMessage
	err := DB.Transaction(func(tx *gorm.DB) error {
		ticket, err := lockTicket(tx, ticketId)
		if err != nil {
			return err
		}
		if ticket.Status == TicketStatusClosed {
			return ErrTicketClosed
		}
		now := common.GetTimestamp()
		msg = &TicketMessage{TicketId: ticketId, SenderId: senderId, Role: role, Content: content, CreatedAt: now}
		if err := tx.Create(msg).Error; err != nil {
			return err
		}
		if err := createTicketAttachments(tx, ticketId, msg.Id, senderId, attachments, now); err != nil {
			return err
		}
		updates := map[string]any{
			"message_count":   gorm.Expr("message_count + 1"),
			"last_message_at": now,
			"updated_at":      now,
		}
		if role == TicketRoleUser {
			updates["status"] = TicketStatusPendingAdmin
			updates["admin_unread"] = true
			updates["user_unread"] = false
		} else {
			updates["status"] = TicketStatusPendingUser
			updates["user_unread"] = true
			updates["admin_unread"] = false
		}
		return tx.Model(&Ticket{}).Where("id = ?", ticketId).Updates(updates).Error
	})
	if err != nil {
		return nil, err
	}
	return msg, nil
}

// CloseTicket 关闭工单。已关闭的直接返回成功，重复点击不报错。
func CloseTicket(ticketId, operatorId int, role string) error {
	event := TicketEventClosedByUser
	if role == TicketRoleAdmin {
		event = TicketEventClosedByAdmin
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		ticket, err := lockTicket(tx, ticketId)
		if err != nil {
			return err
		}
		if ticket.Status == TicketStatusClosed {
			return nil
		}
		now := common.GetTimestamp()
		updates := map[string]any{
			"status":       TicketStatusClosed,
			"closed_at":    now,
			"closed_by":    operatorId,
			"updated_at":   now,
			"admin_unread": false,
		}
		if role == TicketRoleAdmin {
			updates["user_unread"] = true
		}
		if err := tx.Model(&Ticket{}).Where("id = ?", ticketId).Updates(updates).Error; err != nil {
			return err
		}
		return tx.Create(&TicketMessage{TicketId: ticketId, SenderId: operatorId, Role: TicketRoleSystem, Event: event, CreatedAt: now}).Error
	})
}

// ReopenTicket 只有管理员能重开，重开后回到「待客服处理」。
func ReopenTicket(ticketId, adminId int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		ticket, err := lockTicket(tx, ticketId)
		if err != nil {
			return err
		}
		if ticket.Status != TicketStatusClosed {
			return ErrTicketNotClosed
		}
		now := common.GetTimestamp()
		if err := tx.Model(&Ticket{}).Where("id = ?", ticketId).Updates(map[string]any{
			"status":      TicketStatusPendingAdmin,
			"closed_at":   0,
			"closed_by":   0,
			"updated_at":  now,
			"user_unread": true,
		}).Error; err != nil {
			return err
		}
		return tx.Create(&TicketMessage{TicketId: ticketId, SenderId: adminId, Role: TicketRoleSystem, Event: TicketEventReopened, CreatedAt: now}).Error
	})
}

// AutoCloseStaleTickets 关闭「待用户回复」超过 before 时间点的工单，返回关闭数量。
// 发版时新旧两个容器都会跑这个任务，所以用带条件的 UPDATE，同一张工单只会被关一次。
func AutoCloseStaleTickets(before int64, limit int) (int, error) {
	var ids []int
	if err := DB.Model(&Ticket{}).
		Where("status = ? AND last_message_at < ?", TicketStatusPendingUser, before).
		Order("id ASC").Limit(limit).
		Pluck("id", &ids).Error; err != nil {
		return 0, err
	}
	closed := 0
	for _, id := range ids {
		err := DB.Transaction(func(tx *gorm.DB) error {
			now := common.GetTimestamp()
			result := tx.Model(&Ticket{}).
				Where("id = ? AND status = ? AND last_message_at < ?", id, TicketStatusPendingUser, before).
				Updates(map[string]any{"status": TicketStatusClosed, "closed_at": now, "closed_by": 0, "updated_at": now})
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected == 0 {
				return nil
			}
			closed++
			return tx.Create(&TicketMessage{TicketId: id, Role: TicketRoleSystem, Event: TicketEventAutoClosed, CreatedAt: now}).Error
		})
		if err != nil {
			return closed, err
		}
	}
	return closed, nil
}

// GetExpiredTicketAttachments 返回上传时间早于 before、文件还没清理的附件。
func GetExpiredTicketAttachments(before int64, limit int) ([]*TicketAttachment, error) {
	attachments := make([]*TicketAttachment, 0)
	err := DB.Where("expired_at = ? AND created_at < ?", 0, before).Order("id ASC").Limit(limit).Find(&attachments).Error
	return attachments, err
}

func MarkTicketAttachmentExpired(id int) error {
	return DB.Model(&TicketAttachment{}).Where("id = ? AND expired_at = ?", id, 0).Update("expired_at", common.GetTimestamp()).Error
}

func MarkTicketReadByUser(ticketId int) error {
	return DB.Model(&Ticket{}).Where("id = ? AND user_unread = ?", ticketId, true).Update("user_unread", false).Error
}

func MarkTicketReadByAdmin(ticketId int) error {
	return DB.Model(&Ticket{}).Where("id = ? AND admin_unread = ?", ticketId, true).Update("admin_unread", false).Error
}

func CountUserUnreadTickets(userId int) (int64, error) {
	var count int64
	err := DB.Model(&Ticket{}).Where("user_id = ? AND user_unread = ?", userId, true).Count(&count).Error
	return count, err
}

// CountAdminTicketStats 返回待处理数（状态 1）和有新消息未读的工单数。
func CountAdminTicketStats() (pending int64, unread int64, err error) {
	if err = DB.Model(&Ticket{}).Where("status = ?", TicketStatusPendingAdmin).Count(&pending).Error; err != nil {
		return
	}
	err = DB.Model(&Ticket{}).Where("admin_unread = ?", true).Count(&unread).Error
	return
}

// TicketUserContext 管理员工单详情右侧的用户面板。
type TicketUserContext struct {
	User struct {
		Id           int    `json:"id"`
		Username     string `json:"username"`
		DisplayName  string `json:"display_name"`
		Email        string `json:"email"`
		Status       int    `json:"status"`
		Group        string `json:"group"`
		Quota        int    `json:"quota"`
		UsedQuota    int    `json:"used_quota"`
		RequestCount int    `json:"request_count"`
		CreatedAt    int64  `json:"created_at"`
		LastLoginAt  int64  `json:"last_login_at"`
	} `json:"user"`
	Stats struct {
		// TopupTotal 累计成功付费金额（元），含订阅订单，口径同签到门槛。
		TopupTotal float64 `json:"topup_total"`
		// TopupByMethod 同一口径按支付方式分开的金额：各渠道收的币种不同（Stripe、线下是美元），
		// 换成币种由 controller 做（币种规则在 controller/receipt.go）。
		TopupByMethod map[string]float64 `json:"-"`
		// BonusTotal 累计充值赠送额度（quota）。
		BonusTotal int64 `json:"bonus_total"`
	} `json:"stats"`
	Tickets struct {
		Total  int64     `json:"total"`
		Open   int64     `json:"open"`
		Recent []*Ticket `json:"recent"`
	} `json:"tickets"`
	RecentTopups []*TopUp `json:"recent_topups"`
}

// getUserPaidAmountByMethod 按支付方式汇总用户成功付费金额，口径同 GetUserTotalTopUpAmount（充值 + 订阅）。
func getUserPaidAmountByMethod(userId int) (map[string]float64, error) {
	type row struct {
		PaymentMethod string
		Total         float64
	}
	totals := map[string]float64{}
	for _, table := range []any{&TopUp{}, &SubscriptionOrder{}} {
		var rows []row
		if err := DB.Model(table).
			Select("payment_method, COALESCE(SUM(money), 0) AS total").
			Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
			Group("payment_method").
			Scan(&rows).Error; err != nil {
			return nil, err
		}
		for _, r := range rows {
			totals[r.PaymentMethod] += r.Total
		}
	}
	return totals, nil
}

func GetTicketUserContext(userId int) (*TicketUserContext, error) {
	ctx := &TicketUserContext{}
	user, err := GetUserById(userId, false)
	if err != nil {
		return nil, err
	}
	u := &ctx.User
	u.Id, u.Username, u.DisplayName, u.Email = user.Id, user.Username, user.DisplayName, user.Email
	u.Status, u.Group, u.Quota, u.UsedQuota = user.Status, user.Group, user.Quota, user.UsedQuota
	u.RequestCount, u.CreatedAt, u.LastLoginAt = user.RequestCount, user.CreatedAt, user.LastLoginAt

	if ctx.Stats.TopupTotal, err = GetUserTotalTopUpAmount(userId); err != nil {
		return nil, err
	}
	if ctx.Stats.TopupByMethod, err = getUserPaidAmountByMethod(userId); err != nil {
		return nil, err
	}
	if err = DB.Model(&TopUp{}).
		Where("user_id = ? AND status = ?", userId, common.TopUpStatusSuccess).
		Select("COALESCE(SUM(bonus_quota), 0)").
		Scan(&ctx.Stats.BonusTotal).Error; err != nil {
		return nil, err
	}
	if err = DB.Model(&Ticket{}).Where("user_id = ?", userId).Count(&ctx.Tickets.Total).Error; err != nil {
		return nil, err
	}
	if err = DB.Model(&Ticket{}).Where("user_id = ? AND status <> ?", userId, TicketStatusClosed).Count(&ctx.Tickets.Open).Error; err != nil {
		return nil, err
	}
	ctx.Tickets.Recent = make([]*Ticket, 0)
	if err = DB.Where("user_id = ?", userId).Order("id DESC").Limit(10).Find(&ctx.Tickets.Recent).Error; err != nil {
		return nil, err
	}
	ctx.RecentTopups = make([]*TopUp, 0)
	if err = DB.Where("user_id = ?", userId).Order("id DESC").Limit(5).Find(&ctx.RecentTopups).Error; err != nil {
		return nil, err
	}
	return ctx, nil
}
