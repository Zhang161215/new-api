package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"math"
	"mime/multipart"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/bytedance/gopkg/util/gopool"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

// 本站：工单系统的业务编排——截图校验压缩落盘、API Key 打码、通知、定时清理。

const (
	TicketImageMaxBytes = 3 << 20
	// 解码前先看尺寸，挡住「小文件、超大分辨率」的解压炸弹；容器只有 3G 内存。
	ticketImageMaxSide   = 16384
	ticketImageMaxPixels = 40_000_000
	// 压缩后最多 600 万像素：4K 截图约缩到 3264×1836，长截图按面积等比缩放，字仍然看得清。
	ticketImageTargetPixels = 6_000_000
	ticketImageJPEGQuality  = 85

	NotifyTypeTicket = "ticket"

	ticketTaskInterval = 10 * time.Minute
	ticketTaskBatch    = 200
)

var (
	errTicketDisabled        = common.NewMessage("Ticket feature is not enabled")
	errTicketCategory        = common.NewMessage("Invalid ticket category")
	errTicketContentEmpty    = common.NewMessage("Please describe the problem")
	errTicketContentTooLong  = common.NewMessage("Description must be at most {{max}} characters", map[string]any{"max": model.TicketMaxContentRunes})
	errTicketTooManyImages   = common.NewMessage("At most {{max}} images per message", map[string]any{"max": model.TicketMaxImages})
	errTicketImageTooLarge   = common.NewMessage("Each image must be at most {{mb}} MB", map[string]any{"mb": TicketImageMaxBytes >> 20})
	errTicketImageType       = common.NewMessage("Only PNG, JPG and static WebP images are supported")
	errTicketImageDimensions = common.NewMessage("Image dimensions are too large")
	errTicketImageProcess    = common.NewMessage("Failed to process the image, please try another one")
	errTicketNotFound        = common.NewMessage("Ticket not found")
	errTicketClosed          = common.NewMessage("The ticket is closed and cannot be replied to")
	errTicketNotClosed       = common.NewMessage("The ticket is not closed")
	errTicketOpenLimit       = common.NewMessage("You have too many open tickets, please wait for them to be resolved")
	errTicketDailyLimit      = common.NewMessage("You have reached today's ticket limit, please try again tomorrow")
)

// ticketCategoryLabels 问题类型的英文原文，按读者语言渲染。
var ticketCategoryLabels = map[string]string{
	"api_error": "API error",
	"topup":     "Top-up not received",
	"account":   "Account issue",
	"other":     "Other",
}

var ticketEventLabels = map[string]string{
	model.TicketEventClosedByUser:  "The user closed the ticket",
	model.TicketEventClosedByAdmin: "Customer service closed the ticket",
	model.TicketEventAutoClosed:    "The ticket was closed automatically because there was no reply",
	model.TicketEventReopened:      "Customer service reopened the ticket",
}

// 新版令牌 sk- 后 48 位，sk-ant-、sk-proj- 等也一并覆盖。
var ticketSecretPattern = regexp.MustCompile(`sk-[A-Za-z0-9_\-]{20,}`)

var ticketAttachmentDir = func() string {
	if dir := strings.TrimSpace(os.Getenv("TICKET_ATTACHMENT_DIR")); dir != "" {
		return dir
	}
	// 容器工作目录是 /data（挂载宿主机 /opt/new-api/data），新旧两个容器共用。
	return "tickets"
}()

var ticketMonthLocation = time.FixedZone("CST", 8*3600)

func TicketCategoryLabel(category, lang string) string {
	return common.NewMessage(ticketCategoryLabels[category]).Localized(lang)
}

func TicketEventLabel(event, lang string) string {
	label, ok := ticketEventLabels[event]
	if !ok {
		return event
	}
	return common.NewMessage(label).Localized(lang)
}

func TicketDisabledError() error {
	return errTicketDisabled
}

// TicketErrorMessage 把 model 层的哨兵错误换成用户能看懂的提示，其他错误原样返回。
func TicketErrorMessage(err error) error {
	switch {
	case errors.Is(err, model.ErrTicketNotFound):
		return errTicketNotFound
	case errors.Is(err, model.ErrTicketClosed):
		return errTicketClosed
	case errors.Is(err, model.ErrTicketNotClosed):
		return errTicketNotClosed
	case errors.Is(err, model.ErrTicketOpenLimit):
		return errTicketOpenLimit
	case errors.Is(err, model.ErrTicketDailyLimit):
		return errTicketDailyLimit
	}
	return err
}

// MaskTicketSecrets 把内容里的 API Key 换成 sk-abcd****wxyz，返回是否有替换。
func MaskTicketSecrets(content string) (string, bool) {
	masked := false
	out := ticketSecretPattern.ReplaceAllStringFunc(content, func(key string) string {
		masked = true
		body := strings.TrimPrefix(key, "sk-")
		return "sk-" + body[:4] + "****" + body[len(body)-4:]
	})
	return out, masked
}

type ticketImage struct {
	data          []byte
	width, height int
	sum           string
}

func isAcceptedTicketImage(raw []byte) bool {
	switch {
	case bytes.HasPrefix(raw, []byte("\x89PNG\r\n\x1a\n")):
		return true
	case bytes.HasPrefix(raw, []byte{0xFF, 0xD8, 0xFF}):
		return true
	case len(raw) >= 12 && string(raw[0:4]) == "RIFF" && string(raw[8:12]) == "WEBP":
		// VP8X 扩展头第 1 个标志字节的 0x02 位是动画标志，动图一律拒绝。
		animated := len(raw) >= 21 && string(raw[12:16]) == "VP8X" && raw[20]&0x02 != 0
		return !animated
	}
	return false
}

// processTicketImage 按文件头认格式（不信扩展名和 Content-Type），先看尺寸再解码，
// 最后统一重新编码成 JPEG：去掉 EXIF（可能带定位）和夹带的其他内容，透明背景垫白。
func processTicketImage(raw []byte) (*ticketImage, error) {
	if len(raw) > TicketImageMaxBytes {
		return nil, errTicketImageTooLarge
	}
	if !isAcceptedTicketImage(raw) {
		return nil, errTicketImageType
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, errTicketImageType
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > ticketImageMaxSide || cfg.Height > ticketImageMaxSide ||
		int64(cfg.Width)*int64(cfg.Height) > ticketImageMaxPixels {
		return nil, errTicketImageDimensions
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, errTicketImageProcess
	}
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if pixels := width * height; pixels > ticketImageTargetPixels {
		scale := math.Sqrt(float64(ticketImageTargetPixels) / float64(pixels))
		width = max(1, int(float64(width)*scale))
		height = max(1, int(float64(height)*scale))
	}
	canvas := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(canvas, canvas.Bounds(), image.White, image.Point{}, draw.Src)
	if width == bounds.Dx() && height == bounds.Dy() {
		draw.Draw(canvas, canvas.Bounds(), src, bounds.Min, draw.Over)
	} else {
		draw.BiLinear.Scale(canvas, canvas.Bounds(), src, bounds, draw.Over, nil)
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, canvas, &jpeg.Options{Quality: ticketImageJPEGQuality}); err != nil {
		return nil, errTicketImageProcess
	}
	sum := sha256.Sum256(buf.Bytes())
	return &ticketImage{data: buf.Bytes(), width: width, height: height, sum: hex.EncodeToString(sum[:])}, nil
}

func ticketAttachmentFullPath(storagePath string) string {
	return filepath.Join(ticketAttachmentDir, filepath.FromSlash(storagePath))
}

func removeTicketFiles(inputs []model.TicketAttachmentInput) {
	for _, in := range inputs {
		if err := os.Remove(ticketAttachmentFullPath(in.StoragePath)); err != nil && !os.IsNotExist(err) {
			common.SysError(common.LogText("failed to remove ticket attachment %s: %s", in.StoragePath, err.Error()))
		}
	}
}

func saveTicketImages(images []*ticketImage) ([]model.TicketAttachmentInput, error) {
	month := time.Now().In(ticketMonthLocation).Format("200601")
	if err := os.MkdirAll(filepath.Join(ticketAttachmentDir, month), 0o750); err != nil {
		return nil, err
	}
	inputs := make([]model.TicketAttachmentInput, 0, len(images))
	for _, img := range images {
		name := make([]byte, 16)
		if _, err := rand.Read(name); err != nil {
			removeTicketFiles(inputs)
			return nil, err
		}
		storagePath := month + "/" + hex.EncodeToString(name) + ".jpg"
		if err := os.WriteFile(ticketAttachmentFullPath(storagePath), img.data, 0o640); err != nil {
			removeTicketFiles(inputs)
			return nil, err
		}
		inputs = append(inputs, model.TicketAttachmentInput{
			StoragePath: storagePath,
			Mime:        "image/jpeg",
			Size:        int64(len(img.data)),
			Width:       img.width,
			Height:      img.height,
			Sha256:      img.sum,
		})
	}
	return inputs, nil
}

// prepareTicketMessage 校验文字和图片，图片压缩后落盘。返回打码后的内容、是否打过码、已落盘的附件。
// 调用方入库失败时要用 removeTicketFiles 删掉落盘的文件。
func prepareTicketMessage(content string, files []*multipart.FileHeader, requireContent bool) (string, bool, []model.TicketAttachmentInput, error) {
	content = strings.TrimSpace(content)
	if utf8.RuneCountInString(content) > model.TicketMaxContentRunes {
		return "", false, nil, errTicketContentTooLong
	}
	if content == "" && (requireContent || len(files) == 0) {
		return "", false, nil, errTicketContentEmpty
	}
	if len(files) > model.TicketMaxImages {
		return "", false, nil, errTicketTooManyImages
	}
	images := make([]*ticketImage, 0, len(files))
	for _, fh := range files {
		if fh.Size > TicketImageMaxBytes {
			return "", false, nil, errTicketImageTooLarge
		}
		f, err := fh.Open()
		if err != nil {
			return "", false, nil, errTicketImageProcess
		}
		raw, err := io.ReadAll(io.LimitReader(f, TicketImageMaxBytes+1))
		_ = f.Close()
		if err != nil {
			return "", false, nil, errTicketImageProcess
		}
		img, err := processTicketImage(raw)
		if err != nil {
			return "", false, nil, err
		}
		images = append(images, img)
	}
	masked, wasMasked := MaskTicketSecrets(content)
	inputs, err := saveTicketImages(images)
	if err != nil {
		return "", false, nil, err
	}
	return masked, wasMasked, inputs, nil
}

// CreateTicket 用户新建工单。返回的 bool 表示内容里的 API Key 被自动打码了，前端可提示一下。
func CreateTicket(userId int, category, content string, files []*multipart.FileHeader) (*model.Ticket, bool, error) {
	if !model.IsValidTicketCategory(category) {
		return nil, false, errTicketCategory
	}
	content, masked, inputs, err := prepareTicketMessage(content, files, true)
	if err != nil {
		return nil, false, err
	}
	setting := operation_setting.GetTicketSetting()
	ticket, err := model.CreateTicket(userId, category, content, inputs, model.TicketCreateLimits{
		MaxOpen:  setting.MaxOpenPerUser,
		DailyMax: setting.DailyCreateLimit,
	})
	if err != nil {
		removeTicketFiles(inputs)
		return nil, false, TicketErrorMessage(err)
	}
	notifyTicketAdmin(ticket, true)
	return ticket, masked, nil
}

// ReplyTicket 用户或管理员回复；调用方负责确认工单归属。
func ReplyTicket(ticket *model.Ticket, senderId int, role, content string, files []*multipart.FileHeader) (*model.TicketMessage, bool, error) {
	if ticket.Status == model.TicketStatusClosed {
		return nil, false, errTicketClosed
	}
	content, masked, inputs, err := prepareTicketMessage(content, files, false)
	if err != nil {
		return nil, false, err
	}
	msg, err := model.AddTicketMessage(ticket.Id, senderId, role, content, inputs)
	if err != nil {
		removeTicketFiles(inputs)
		return nil, false, TicketErrorMessage(err)
	}
	if role == model.TicketRoleUser {
		notifyTicketAdmin(ticket, false)
	} else {
		notifyTicketUser(ticket)
	}
	return msg, masked, nil
}

// ---- 截图访问：带签名的临时地址，<img src> 直接可用，不需要登录头 ----

func ticketAttachmentSignature(id int, exp int64) string {
	key := sha256.Sum256([]byte("ticket-attachment|" + common.SessionSecret))
	mac := hmac.New(sha256.New, key[:])
	_, _ = fmt.Fprintf(mac, "%d:%d", id, exp)
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

// TicketAttachmentURL 生成 1～1 小时 10 分钟内有效的地址。过期时间按 10 分钟取整，
// 同一张图短时间内地址不变，浏览器能用上缓存。
func TicketAttachmentURL(id int) string {
	now := time.Now().Unix()
	exp := (now/600+1)*600 + 3600
	return fmt.Sprintf("/api/ticket/attachment/%d?exp=%d&sig=%s", id, exp, ticketAttachmentSignature(id, exp))
}

func VerifyTicketAttachmentURL(id int, expRaw, sig string) bool {
	exp, err := strconv.ParseInt(expRaw, 10, 64)
	if err != nil || exp < time.Now().Unix() {
		return false
	}
	return hmac.Equal([]byte(sig), []byte(ticketAttachmentSignature(id, exp)))
}

// OpenTicketAttachment 返回附件文件路径；文件已过期清理时返回 os.ErrNotExist。
func OpenTicketAttachment(att *model.TicketAttachment) (string, error) {
	if att.ExpiredAt > 0 {
		return "", os.ErrNotExist
	}
	path := ticketAttachmentFullPath(att.StoragePath)
	if _, err := os.Stat(path); err != nil {
		return "", err
	}
	return path, nil
}

// ---- 通知 ----

// sendTicketNotice 按收件人的通知方式排版：邮件是 HTML，要转义用户写的内容；Bark/Gotify/Webhook 用纯文本。
func sendTicketNotice(user *model.User, subject string, lines []string) {
	setting := user.GetSetting()
	var content string
	if setting.NotifyType == "" || setting.NotifyType == dto.NotifyTypeEmail {
		escaped := make([]string, len(lines))
		for i, line := range lines {
			escaped[i] = html.EscapeString(line)
		}
		content = strings.Join(escaped, "<br>")
	} else {
		content = strings.Join(lines, "\n")
	}
	if err := NotifyUser(user.Id, user.Email, setting, dto.NewNotify(NotifyTypeTicket, subject, content, nil)); err != nil {
		common.SysLog(common.LogText("failed to send ticket notice to user %d: %s", user.Id, err.Error()))
	}
}

// notifyTicketAdmin 新工单或用户回复时通知 root（站长）。同一人 10 分钟最多 2 条，由 NotifyUser 的通知限流兜住。
func notifyTicketAdmin(ticket *model.Ticket, isNew bool) {
	if !operation_setting.GetTicketSetting().NotifyAdmin {
		return
	}
	gopool.Go(func() {
		var roots []*model.User
		if err := model.DB.Where("role = ? AND status = ?", common.RoleRootUser, common.UserStatusEnabled).Find(&roots).Error; err != nil {
			common.SysLog(common.LogText("failed to query root users for ticket notice: %s", err.Error()))
			return
		}
		username := ""
		if owner, err := model.GetUserById(ticket.UserId, false); err == nil {
			username = owner.Username
		}
		for _, root := range roots {
			lang := root.GetSetting().Language
			key := "New reply on ticket {{ticket_no}}"
			if isNew {
				key = "New ticket {{ticket_no}}"
			}
			subject := common.NewMessage(key, map[string]any{"ticket_no": ticket.TicketNo}).Localized(lang)
			sendTicketNotice(root, subject, []string{
				common.NewMessage("User: {{username}}", map[string]any{"username": username}).Localized(lang),
				common.NewMessage("Type: {{category}}", map[string]any{"category": TicketCategoryLabel(ticket.Category, lang)}).Localized(lang),
				common.NewMessage("Description: {{summary}}", map[string]any{"summary": ticket.Summary}).Localized(lang),
			})
		}
	})
}

// notifyTicketUser 客服回复后通知用户，按用户自己的通知设置发。
func notifyTicketUser(ticket *model.Ticket) {
	if !operation_setting.GetTicketSetting().NotifyUser {
		return
	}
	gopool.Go(func() {
		user, err := model.GetUserById(ticket.UserId, true)
		if err != nil {
			return
		}
		lang := user.GetSetting().Language
		subject := common.NewMessage("Customer service replied to your ticket {{ticket_no}}", map[string]any{"ticket_no": ticket.TicketNo}).Localized(lang)
		sendTicketNotice(user, subject, []string{
			subject,
			common.NewMessage("Description: {{summary}}", map[string]any{"summary": ticket.Summary}).Localized(lang),
			common.NewMessage("Please sign in to the console to view and reply.").Localized(lang),
		})
	})
}

// ---- 定时任务：超时自动关闭、截图到期清理 ----

var (
	ticketTaskOnce    sync.Once
	ticketTaskRunning atomic.Bool
)

func StartTicketMaintenanceTask() {
	ticketTaskOnce.Do(func() {
		if !common.IsMasterNode {
			return
		}
		gopool.Go(func() {
			ticker := time.NewTicker(ticketTaskInterval)
			defer ticker.Stop()
			RunTicketMaintenance(time.Now())
			for range ticker.C {
				RunTicketMaintenance(time.Now())
			}
		})
	})
}

// RunTicketMaintenance 跑一轮维护。工单功能关着也照常清理已有截图，避免关掉开关后文件一直留着。
func RunTicketMaintenance(now time.Time) {
	if !ticketTaskRunning.CompareAndSwap(false, true) {
		return
	}
	defer ticketTaskRunning.Store(false)
	ctx := context.Background()
	setting := operation_setting.GetTicketSetting()

	if setting.Enabled && setting.AutoCloseDays > 0 {
		before := now.Add(-time.Duration(setting.AutoCloseDays) * 24 * time.Hour).Unix()
		closed, err := model.AutoCloseStaleTickets(before, ticketTaskBatch)
		if err != nil {
			logger.LogWarn(ctx, fmt.Sprintf("ticket auto close failed: %v", err))
		} else if closed > 0 {
			logger.LogInfo(ctx, fmt.Sprintf("ticket auto closed: %d", closed))
		}
	}

	if setting.AttachmentRetentionDays > 0 {
		before := now.Add(-time.Duration(setting.AttachmentRetentionDays) * 24 * time.Hour).Unix()
		expired, err := model.GetExpiredTicketAttachments(before, ticketTaskBatch)
		if err != nil {
			logger.LogWarn(ctx, fmt.Sprintf("ticket attachment cleanup query failed: %v", err))
			return
		}
		for _, att := range expired {
			if err := os.Remove(ticketAttachmentFullPath(att.StoragePath)); err != nil && !os.IsNotExist(err) {
				logger.LogWarn(ctx, fmt.Sprintf("ticket attachment %d remove failed: %v", att.Id, err))
				continue
			}
			if err := model.MarkTicketAttachmentExpired(att.Id); err != nil {
				logger.LogWarn(ctx, fmt.Sprintf("ticket attachment %d mark expired failed: %v", att.Id, err))
			}
		}
	}
}
