package main

import "github.com/QuantumNous/new-api/common"

// 本站：工单系统的服务端提示、问题类型、系统消息、通知文案（service/ticket.go、controller/ticket.go）。
// 「Invalid request」「Other」前端 locale 里已有译文，这里不重复。
var ticketMessageTranslations = map[string]map[string]string{
	"zh-CN": {
		"Ticket feature is not enabled":                                       "工单功能未开启",
		"Invalid ticket category":                                             "请选择问题类型",
		"Please describe the problem":                                         "请填写问题描述",
		"Description must be at most {{max}} characters":                      "问题描述最多 {{max}} 字",
		"At most {{max}} images per message":                                  "每条消息最多 {{max}} 张图片",
		"Each image must be at most {{mb}} MB":                                "每张图片不能超过 {{mb}}MB",
		"Only PNG, JPG and static WebP images are supported":                  "只支持 PNG、JPG 和静态 WebP 图片",
		"Image dimensions are too large":                                      "图片尺寸过大",
		"Failed to process the image, please try another one":                 "图片处理失败，请换一张试试",
		"Ticket not found":                                                    "工单不存在",
		"The ticket is closed and cannot be replied to":                       "工单已关闭，无法继续回复",
		"The ticket is not closed":                                            "工单未关闭",
		"You have too many open tickets, please wait for them to be resolved": "您未关闭的工单过多，请等待处理完成后再提交",
		"You have reached today's ticket limit, please try again tomorrow":    "今天提交的工单已达上限，请明天再试",

		"API error":           "调用报错",
		"Top-up not received": "充值未到账",
		"Account issue":       "账号问题",
		"Customer service":    "客服",

		"The user closed the ticket":                                     "用户已关闭工单",
		"Customer service closed the ticket":                             "客服已关闭工单",
		"The ticket was closed automatically because there was no reply": "长时间未回复，系统已自动关闭工单",
		"Customer service reopened the ticket":                           "客服已重新打开工单",
		"New ticket {{ticket_no}}":                                       "新工单 {{ticket_no}}",
		"New reply on ticket {{ticket_no}}":                              "工单 {{ticket_no}} 有新回复",
		"User: {{username}}":                                             "用户：{{username}}",
		"Type: {{category}}":                                             "类型：{{category}}",
		"Description: {{summary}}":                                       "描述：{{summary}}",
		"Customer service replied to your ticket {{ticket_no}}":          "客服回复了您的工单 {{ticket_no}}",
		"Please sign in to the console to view and reply.":               "请登录控制台查看并回复。",
	},
	"zh-TW": {
		"Ticket feature is not enabled":                                       "工單功能未開啟",
		"Invalid ticket category":                                             "請選擇問題類型",
		"Please describe the problem":                                         "請填寫問題描述",
		"Description must be at most {{max}} characters":                      "問題描述最多 {{max}} 字",
		"At most {{max}} images per message":                                  "每則訊息最多 {{max}} 張圖片",
		"Each image must be at most {{mb}} MB":                                "每張圖片不能超過 {{mb}}MB",
		"Only PNG, JPG and static WebP images are supported":                  "只支援 PNG、JPG 和靜態 WebP 圖片",
		"Image dimensions are too large":                                      "圖片尺寸過大",
		"Failed to process the image, please try another one":                 "圖片處理失敗，請換一張試試",
		"Ticket not found":                                                    "工單不存在",
		"The ticket is closed and cannot be replied to":                       "工單已關閉，無法繼續回覆",
		"The ticket is not closed":                                            "工單未關閉",
		"You have too many open tickets, please wait for them to be resolved": "您未關閉的工單過多，請等待處理完成後再提交",
		"You have reached today's ticket limit, please try again tomorrow":    "今天提交的工單已達上限，請明天再試",

		"API error":           "呼叫報錯",
		"Top-up not received": "儲值未到帳",
		"Account issue":       "帳號問題",
		"Customer service":    "客服",

		"The user closed the ticket":                                     "使用者已關閉工單",
		"Customer service closed the ticket":                             "客服已關閉工單",
		"The ticket was closed automatically because there was no reply": "長時間未回覆，系統已自動關閉工單",
		"Customer service reopened the ticket":                           "客服已重新開啟工單",
		"New ticket {{ticket_no}}":                                       "新工單 {{ticket_no}}",
		"New reply on ticket {{ticket_no}}":                              "工單 {{ticket_no}} 有新回覆",
		"User: {{username}}":                                             "使用者：{{username}}",
		"Type: {{category}}":                                             "類型：{{category}}",
		"Description: {{summary}}":                                       "描述：{{summary}}",
		"Customer service replied to your ticket {{ticket_no}}":          "客服回覆了您的工單 {{ticket_no}}",
		"Please sign in to the console to view and reply.":               "請登入控制台查看並回覆。",
	},
}

func init() {
	for lang, translations := range ticketMessageTranslations {
		common.RegisterMessageTranslations(lang, translations)
	}
}
