package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"html"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/bytedance/gopkg/util/gopool"
)

// 本站：开票中心业务服务——电子发票文件校验落盘、邮件/站内通知、待支付税费超时自动取消。

const (
	InvoiceFileMaxBytes    = 10 << 20 // 10MB，足够覆盖常见电子发票 PDF / OFD / 扫描图
	NotifyTypeInvoice      = "invoice"
	invoiceMaintainTick    = 1 * time.Minute
	invoiceMaintainBatchSz = 100
	// 每分钟最多补记的充值单数；线上历史约 4000 单，首次上线几分钟内补完
	invoiceRechargedSyncMaxRows = 2000
)

var invoiceFileDir = func() string {
	if dir := strings.TrimSpace(os.Getenv("INVOICE_FILE_DIR")); dir != "" {
		return dir
	}
	// 容器工作目录是 /data（挂载宿主机 /opt/new-api/data），新旧版本容器共用。
	return "invoices"
}()

var invoiceMonthLocation = time.FixedZone("CST", 8*3600)

type SavedInvoiceFile struct {
	StoragePath string
	FileName    string
	Mime        string
	Size        int64
}

func InvoiceFileFullPath(storagePath string) string {
	cleaned := filepath.Clean(filepath.FromSlash(storagePath))
	if strings.HasPrefix(cleaned, "..") || filepath.IsAbs(cleaned) {
		return ""
	}
	return filepath.Join(invoiceFileDir, cleaned)
}

func RemoveInvoiceFile(storagePath string) {
	if strings.TrimSpace(storagePath) == "" {
		return
	}
	full := InvoiceFileFullPath(storagePath)
	if full == "" {
		return
	}
	if err := os.Remove(full); err != nil && !os.IsNotExist(err) {
		common.SysError(common.LogText("failed to remove invoice file %s: %s", storagePath, err.Error()))
	}
}

func detectInvoiceFileType(raw []byte, origName string) (ext string, mimeType string, ok bool) {
	lowerName := strings.ToLower(strings.TrimSpace(origName))
	switch {
	case bytes.HasPrefix(raw, []byte("%PDF-")):
		return ".pdf", "application/pdf", true
	case bytes.HasPrefix(raw, []byte{0x50, 0x4B, 0x03, 0x04}) && strings.HasSuffix(lowerName, ".ofd"):
		// 中国数电票 OFD 本质上是 ZIP 容器
		return ".ofd", "application/ofd", true
	case bytes.HasPrefix(raw, []byte("\x89PNG\r\n\x1a\n")):
		return ".png", "image/png", true
	case bytes.HasPrefix(raw, []byte{0xFF, 0xD8, 0xFF}):
		return ".jpg", "image/jpeg", true
	default:
		return "", "", false
	}
}

// SaveUploadedInvoiceFile 校验并持久化管理员上传的电子发票文件（PDF / OFD / PNG / JPG）。
func SaveUploadedInvoiceFile(fh *multipart.FileHeader) (*SavedInvoiceFile, error) {
	if fh == nil {
		return nil, nil
	}
	if fh.Size > InvoiceFileMaxBytes {
		return nil, fmt.Errorf("发票文件不能超过 %dMB", InvoiceFileMaxBytes>>20)
	}
	f, err := fh.Open()
	if err != nil {
		return nil, fmt.Errorf("读取上传文件失败")
	}
	raw, err := io.ReadAll(io.LimitReader(f, InvoiceFileMaxBytes+1))
	_ = f.Close()
	if err != nil {
		return nil, fmt.Errorf("读取上传文件失败")
	}
	if len(raw) == 0 {
		return nil, fmt.Errorf("上传的发票文件为空")
	}
	if int64(len(raw)) > InvoiceFileMaxBytes {
		return nil, fmt.Errorf("发票文件不能超过 %dMB", InvoiceFileMaxBytes>>20)
	}

	ext, mimeType, ok := detectInvoiceFileType(raw, fh.Filename)
	if !ok {
		return nil, fmt.Errorf("仅支持 PDF、OFD、PNG 或 JPG 格式的电子发票文件")
	}

	month := time.Now().In(invoiceMonthLocation).Format("200601")
	dir := filepath.Join(invoiceFileDir, month)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	randBytes := make([]byte, 16)
	if _, err := rand.Read(randBytes); err != nil {
		return nil, err
	}
	storagePath := month + "/" + hex.EncodeToString(randBytes) + ext
	fullPath := InvoiceFileFullPath(storagePath)
	if err := os.WriteFile(fullPath, raw, 0o640); err != nil {
		return nil, err
	}

	safeName := filepath.Base(strings.TrimSpace(fh.Filename))
	if safeName == "" || safeName == "." || safeName == "/" {
		safeName = "invoice" + ext
	}
	return &SavedInvoiceFile{
		StoragePath: storagePath,
		FileName:    safeName,
		Mime:        mimeType,
		Size:        int64(len(raw)),
	}, nil
}

// ---- 邮件与站内通知 ----

func invoiceTypeChinese(t string) string {
	if t == model.InvoiceTypeSpecial {
		return "增值税专用发票"
	}
	return "增值税普通发票"
}

func sendDirectInvoiceEmail(to string, subject string, lines []string) {
	to = strings.TrimSpace(to)
	if to == "" || common.SMTPServer == "" {
		return
	}
	escaped := make([]string, len(lines))
	for i, line := range lines {
		escaped[i] = "<p style='margin:6px 0;line-height:1.6'>" + html.EscapeString(line) + "</p>"
	}
	body := fmt.Sprintf("<div style='font-family:system-ui,-apple-system,sans-serif;color:#1f2937'>%s</div>", strings.Join(escaped, ""))
	if err := common.SendEmail(subject, to, body); err != nil {
		common.SysLog(common.LogText("failed to send invoice email to %s: %s", to, err.Error()))
	}
}

// NotifyInvoiceAdmin 新开票申请进入待审核状态时通知管理员（root）。
func NotifyInvoiceAdmin(app *model.InvoiceApplication) {
	if app == nil || !operation_setting.GetInvoiceSettingSnapshot().NotifyAdmin {
		return
	}
	gopool.Go(func() {
		var roots []*model.User
		if err := model.DB.Where("role = ? AND status = ?", common.RoleRootUser, common.UserStatusEnabled).Find(&roots).Error; err != nil {
			return
		}
		username := ""
		if u, err := model.GetUserById(app.UserId, false); err == nil && u != nil {
			username = u.Username
		}
		subject := fmt.Sprintf("[%s] 新开票申请 #%d 待审核", common.SystemName, app.Id)
		lines := []string{
			fmt.Sprintf("申请单号：#%d（%s）", app.Id, app.ApplicationNo),
			fmt.Sprintf("申请用户：%s（ID: %d）", username, app.UserId),
			fmt.Sprintf("发票类型：%s", invoiceTypeChinese(app.InvoiceType)),
			fmt.Sprintf("发票抬头：%s", app.Title),
			fmt.Sprintf("开票金额：¥%.2f（税费：¥%.2f）", app.InvoiceAmount, app.TaxFee),
			"请登录控制台「开票管理」及时审核并开具电子发票。",
		}
		content := strings.Join(lines, "\n")
		for _, root := range roots {
			st := root.GetSetting()
			_ = NotifyUser(root.Id, root.Email, st, dto.NewNotify(NotifyTypeInvoice, subject, content, nil))
		}
	})
}

// NotifyInvoiceAdminAlert 税费延迟回调无法恢复或检测到重复付款时通知管理员介入处理/退款。
func NotifyInvoiceAdminAlert(app *model.InvoiceApplication, alertMsg string) {
	if app == nil {
		return
	}
	gopool.Go(func() {
		var roots []*model.User
		if err := model.DB.Where("role = ? AND status = ?", common.RoleRootUser, common.UserStatusEnabled).Find(&roots).Error; err != nil {
			return
		}
		subject := fmt.Sprintf("[%s] 开票税费异常提醒 #%d", common.SystemName, app.Id)
		lines := []string{
			fmt.Sprintf("申请单号：#%d（%s）", app.Id, app.ApplicationNo),
			fmt.Sprintf("用户 ID：%d", app.UserId),
			fmt.Sprintf("发票抬头：%s", app.Title),
			fmt.Sprintf("异常说明：%s", alertMsg),
			"请尽快前往控制台「开票管理」核对交易流水并处理退款。",
		}
		content := strings.Join(lines, "\n")
		for _, root := range roots {
			st := root.GetSetting()
			_ = NotifyUser(root.Id, root.Email, st, dto.NewNotify(NotifyTypeInvoice, subject, content, nil))
		}
	})
}

func invoiceConsoleURL() string {
	addr := strings.TrimRight(strings.TrimSpace(system_setting.ServerAddress), "/")
	if addr == "" {
		return ""
	}
	return addr + "/console/invoice"
}

// NotifyInvoiceUserIssued 管理员开具发票后通知用户，并向接收邮箱发送通知邮件。
func NotifyInvoiceUserIssued(app *model.InvoiceApplication, sendEmail bool) {
	if app == nil {
		return
	}
	cfg := operation_setting.GetInvoiceSettingSnapshot()
	if !cfg.NotifyUser && !sendEmail {
		return
	}
	gopool.Go(func() {
		subject := fmt.Sprintf("[%s] 您的开票申请 #%d 已开具", common.SystemName, app.Id)
		lines := []string{
			fmt.Sprintf("您好，您的开票申请 #%d（%s）已开具完成。", app.Id, app.ApplicationNo),
			fmt.Sprintf("发票类型：%s", invoiceTypeChinese(app.InvoiceType)),
			fmt.Sprintf("发票抬头：%s", app.Title),
			fmt.Sprintf("开票金额：¥%.2f", app.InvoiceAmount),
		}
		if app.InvoiceNo != "" {
			lines = append(lines, fmt.Sprintf("发票号码：%s", app.InvoiceNo))
		}
		if app.InvoiceDownloadUrl != "" {
			lines = append(lines, fmt.Sprintf("电子发票链接：%s", app.InvoiceDownloadUrl))
		}
		if consoleURL := invoiceConsoleURL(); consoleURL != "" {
			lines = append(lines, fmt.Sprintf("您也可随时登录控制台「开票中心」下载电子发票：%s", consoleURL))
		} else {
			lines = append(lines, "您也可随时登录控制台「开票中心」下载电子发票。")
		}

		if sendEmail && app.Email != "" {
			sendDirectInvoiceEmail(app.Email, subject, lines)
		}
		if cfg.NotifyUser {
			if user, err := model.GetUserById(app.UserId, true); err == nil && user != nil {
				st := user.GetSetting()
				_ = NotifyUser(user.Id, user.Email, st, dto.NewNotify(NotifyTypeInvoice, subject, strings.Join(lines, "\n"), nil))
			}
		}
	})
}

// NotifyInvoiceUserRejected 管理员驳回申请后通知用户。
func NotifyInvoiceUserRejected(app *model.InvoiceApplication) {
	if app == nil || !operation_setting.GetInvoiceSettingSnapshot().NotifyUser {
		return
	}
	gopool.Go(func() {
		subject := fmt.Sprintf("[%s] 您的开票申请 #%d 已被驳回", common.SystemName, app.Id)
		lines := []string{
			fmt.Sprintf("您好，您的开票申请 #%d（%s）未通过审核。", app.Id, app.ApplicationNo),
			fmt.Sprintf("发票抬头：%s", app.Title),
			fmt.Sprintf("驳回原因：%s", app.RejectReason),
			"关联订单已自动释放，您可在「开票中心」修正信息后重新提交。",
		}
		if app.TaxRefunded && app.TaxPayQuota > 0 {
			lines = append(lines, fmt.Sprintf("使用余额支付的税费（¥%.2f）已自动原额退回您的账户余额。", app.TaxFee))
		}
		if app.Email != "" {
			sendDirectInvoiceEmail(app.Email, subject, lines)
		}
		if user, err := model.GetUserById(app.UserId, true); err == nil && user != nil {
			st := user.GetSetting()
			_ = NotifyUser(user.Id, user.Email, st, dto.NewNotify(NotifyTypeInvoice, subject, strings.Join(lines, "\n"), nil))
		}
	})
}

// ---- 定时维护任务：真实充值余额补记、待支付税费超时自动取消 ----

var (
	invoiceTaskOnce    sync.Once
	invoiceTaskRunning atomic.Bool
)

func StartInvoiceMaintenanceTask() {
	invoiceTaskOnce.Do(func() {
		if !common.IsMasterNode {
			return
		}
		gopool.Go(func() {
			ticker := time.NewTicker(invoiceMaintainTick)
			defer ticker.Stop()
			RunInvoiceMaintenance(time.Now())
			for range ticker.C {
				RunInvoiceMaintenance(time.Now())
			}
		})
	})
}

func RunInvoiceMaintenance(now time.Time) {
	if !invoiceTaskRunning.CompareAndSwap(false, true) {
		return
	}
	defer invoiceTaskRunning.Store(false)
	// 真实充值余额补记：首次上线即历史回填，之后只补旧版本容器（灰度切流前、回滚期间）完成的充值单。
	// 开票功能关闭时也要跑，保证打开时余额口径已经是准的。
	if synced, err := model.SyncTopUpRechargedQuota(now.Unix(), invoiceRechargedSyncMaxRows); err != nil {
		logger.LogWarn(context.Background(), fmt.Sprintf("invoice recharged quota sync failed: %v", err))
	} else if synced > 0 {
		logger.LogInfo(context.Background(), fmt.Sprintf("invoice recharged quota synced: %d top-ups", synced))
	}
	cancelled, err := model.ExpirePendingPaymentInvoices(now.Unix(), invoiceMaintainBatchSz)
	if err != nil {
		logger.LogWarn(context.Background(), fmt.Sprintf("invoice expire pending payment failed: %v", err))
		return
	}
	if cancelled > 0 {
		logger.LogInfo(context.Background(), fmt.Sprintf("invoice pending payment auto-cancelled: %d", cancelled))
	}
}
