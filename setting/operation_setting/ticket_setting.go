package operation_setting

import "github.com/QuantumNous/new-api/setting/config"

// TicketSetting 本站：工单系统配置（后台「设置」页的「工单设置」）。
type TicketSetting struct {
	Enabled bool `json:"enabled"`
	// ServiceHours 显示在「我的工单」顶部的客服服务时间说明。
	ServiceHours string `json:"service_hours"`
	// AutoCloseDays 客服回复后用户超过这么多天没回复就自动关闭；<=0 不自动关闭。
	AutoCloseDays int `json:"auto_close_days"`
	// DailyCreateLimit 每人每天最多新建工单数；MaxOpenPerUser 每人同时未关闭的工单数。<=0 不限制。
	DailyCreateLimit int `json:"daily_create_limit"`
	MaxOpenPerUser   int `json:"max_open_per_user"`
	// AttachmentRetentionDays 截图从上传起保留的天数，到期删除文件；<=0 不删除。
	AttachmentRetentionDays int `json:"attachment_retention_days"`
	// NotifyAdmin 新工单、用户回复时通知 root；NotifyUser 客服回复时通知用户。都走各自账号的通知设置。
	NotifyAdmin bool `json:"notify_admin"`
	NotifyUser  bool `json:"notify_user"`
}

var ticketSetting = TicketSetting{
	Enabled:                 false,
	ServiceHours:            "客服服务时间：每日 09:00—22:00，非工作时间可正常提交，我们将在服务时间内尽快为您回复。",
	AutoCloseDays:           3,
	DailyCreateLimit:        5,
	MaxOpenPerUser:          3,
	AttachmentRetentionDays: 30,
	NotifyAdmin:             true,
	NotifyUser:              true,
}

func init() {
	config.GlobalConfig.Register("ticket_setting", &ticketSetting)
}

func GetTicketSetting() *TicketSetting {
	return &ticketSetting
}
