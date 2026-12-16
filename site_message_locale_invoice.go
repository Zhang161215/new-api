package main

import "github.com/QuantumNous/new-api/common"

// 本站：开票中心写进日志 content 的文案（model/invoice.go）。classic 直接显示 content 列，没有这里的译文会显示英文。
var invoiceMessageTranslations = map[string]map[string]string{
	"zh-CN": {
		"Paid invoice tax fee with balance for application {{app_no}}: ¥{{tax}} (quota deducted: {{quota}})": "开票申请 {{app_no}} 使用余额支付税费 ¥{{tax}}，扣除额度 {{quota}}",
		"Refunded invoice tax fee for rejected application {{app_no}}: ¥{{tax}} (quota refunded: {{quota}})": "开票申请 {{app_no}} 已驳回，退还税费 ¥{{tax}}，退回额度 {{quota}}",
	},
	"zh-TW": {
		"Paid invoice tax fee with balance for application {{app_no}}: ¥{{tax}} (quota deducted: {{quota}})": "開票申請 {{app_no}} 使用餘額支付稅費 ¥{{tax}}，扣除額度 {{quota}}",
		"Refunded invoice tax fee for rejected application {{app_no}}: ¥{{tax}} (quota refunded: {{quota}})": "開票申請 {{app_no}} 已駁回，退還稅費 ¥{{tax}}，退回額度 {{quota}}",
	},
}

func init() {
	for lang, translations := range invoiceMessageTranslations {
		common.RegisterMessageTranslations(lang, translations)
	}
}
