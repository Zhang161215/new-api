package middleware

import "fmt"

// 本站定制路由的访问令牌规则（上游 rc.43 起作用域访问令牌只能调用声明过的路由，未声明一律 403）。
// 单独放一个文件，避免和上游的 accessTokenRouteRules 大表冲突。
// 只影响作用域访问令牌；浏览器会话不受影响，旧版访问令牌（过渡期内）对非 session 规则照常放行。
var siteAccessTokenRouteRules = map[string]accessTokenRouteRule{
	// 抽奖（用户）
	"GET /api/lottery":                   accessTokenAnyRule,
	"GET /api/lottery/history":           accessTokenScopeRule("wallet:read"),
	"GET /api/lottery/tickets":           accessTokenScopeRule("wallet:read"),
	"POST /api/lottery/draw":             accessTokenScopeRule("wallet:write"),
	"POST /api/lottery/draw/ten":         accessTokenScopeRule("wallet:write"),
	"POST /api/lottery/draws/:id/redeem": accessTokenScopeRule("wallet:write"),
	"POST /api/lottery/notice/ack":       accessTokenScopeRule("wallet:write"),
	"POST /api/lottery/broadcast":        accessTokenScopeRule("wallet:write"),

	// 抽奖（管理）
	"GET /api/lottery/admin/overview":          accessTokenScopeRule("billing:read"),
	"GET /api/lottery/admin/codes":             accessTokenScopeRule("billing:read"),
	"GET /api/lottery/admin/users":             accessTokenScopeRule("billing:read"),
	"GET /api/lottery/admin/wallets":           accessTokenScopeRule("billing:read"),
	"GET /api/lottery/admin/draws":             accessTokenScopeRule("billing:read"),
	"GET /api/lottery/admin/tickets":           accessTokenScopeRule("billing:read"),
	"GET /api/lottery/admin/gifts":             accessTokenScopeRule("billing:read"),
	"PUT /api/lottery/admin/config":            accessTokenScopeRule("billing:write"),
	"POST /api/lottery/admin/prizes":           accessTokenScopeRule("billing:write"),
	"PUT /api/lottery/admin/prizes/:id":        accessTokenScopeRule("billing:write"),
	"DELETE /api/lottery/admin/prizes/:id":     accessTokenScopeRule("billing:write"),
	"POST /api/lottery/admin/prizes/:id/stock": accessTokenScopeRule("billing:write"),
	"DELETE /api/lottery/admin/codes/:id":      accessTokenScopeRule("billing:write"),
	"POST /api/lottery/admin/grant-tickets":    accessTokenScopeRule("billing:write"),
	"POST /api/lottery/admin/gifts/grant":      accessTokenScopeRule("billing:write"),

	// 邀请返利
	"GET /api/user/affiliate/summary":              accessTokenScopeRule("wallet:read"),
	"GET /api/user/affiliate/history":              accessTokenScopeRule("wallet:read"),
	"GET /api/user/affiliate/config":               accessTokenScopeRule("wallet:read"),
	"GET /api/user/affiliate/overview":             accessTokenScopeRule("wallet:read"),
	"GET /api/user/affiliate/invitees":             accessTokenScopeRule("wallet:read"),
	"POST /api/user/affiliate/codes":               accessTokenScopeRule("wallet:write"),
	"DELETE /api/user/affiliate/codes/:id":         accessTokenScopeRule("wallet:write"),
	"POST /api/user/affiliate/transfer_all":        accessTokenScopeRule("wallet:write"),
	"GET /api/user/:id/invites":                    accessTokenScopeRule("user:read"),
	"GET /api/affiliate-rebates":                   accessTokenScopeRule("billing:read"),
	"PUT /api/affiliate-rebates/rates/:user_id":    accessTokenScopeRule("billing:write"),
	"DELETE /api/affiliate-rebates/rates/:user_id": accessTokenScopeRule("billing:write"),
	"GET /api/affiliate-rebates/tiers":             accessTokenScopeRule("billing:read"),
	"POST /api/affiliate-rebates/:id/release":      accessTokenScopeRule("billing:write"),
	"POST /api/affiliate-rebates/:id/revoke":       accessTokenScopeRule("billing:write"),
	"POST /api/affiliate-rebates/:id/approve":      accessTokenScopeRule("billing:write"),

	// 收据、线下充值
	"GET /api/user/topup/receipt/:trade_no": accessTokenScopeRule("wallet:read"),
	"POST /api/user/topup/receipt/merge":    accessTokenScopeRule("wallet:read"),
	"POST /api/user/topup/offline":          accessTokenScopeRule("billing:write"),
	"POST /api/user/receipt/manual":         accessTokenScopeRule("billing:write"),

	// 订阅管理补充接口
	"DELETE /api/subscription/admin/plans/:id":                        accessTokenScopeRule("billing:write"),
	"PUT /api/subscription/admin/user_subscriptions/:id/end_time":     accessTokenScopeRule("billing:write"),
	"POST /api/subscription/admin/user_subscriptions/:id/reset_quota": accessTokenScopeRule("billing:write"),

	// 运营分析
	"GET /api/analytics/station-overview": accessTokenScopeRule("log:read"),
	"GET /api/analytics/ops-costs":        accessTokenScopeRule("log:read"),
	"POST /api/analytics/ops-costs":       accessTokenScopeRule("billing:write"),
	"PUT /api/analytics/ops-costs":        accessTokenScopeRule("billing:write"),
	"DELETE /api/analytics/ops-costs/:id": accessTokenScopeRule("billing:write"),
	"GET /api/analytics/daily-ranking":    accessTokenAnyRule,

	// 提示词安全审核（root）
	"GET /api/prompt_audit/config":       accessTokenScopeRule("option:read"),
	"GET /api/prompt_audit/logs":         accessTokenScopeRule("option:read"),
	"GET /api/prompt_audit/stat":         accessTokenScopeRule("option:read"),
	"DELETE /api/prompt_audit/logs":      accessTokenScopeRule("option:write"),
	"POST /api/prompt_audit/test":        accessTokenScopeRule("option:write"),
	"POST /api/prompt_audit/test_notify": accessTokenScopeRule("option:write"),

	// 工单（用户）：自己的工单归到个人资料范围
	"GET /api/ticket/config":             accessTokenScopeRule("profile:read"),
	"GET /api/ticket/self":               accessTokenScopeRule("profile:read"),
	"GET /api/ticket/self/unread":        accessTokenScopeRule("profile:read"),
	"GET /api/ticket/self/:id":           accessTokenScopeRule("profile:read"),
	"POST /api/ticket":                   accessTokenScopeRule("profile:write"),
	"POST /api/ticket/self/:id/messages": accessTokenScopeRule("profile:write"),
	"POST /api/ticket/self/:id/close":    accessTokenScopeRule("profile:write"),

	// 工单（管理）：归到用户管理范围
	"GET /api/ticket/admin":               accessTokenScopeRule("user:read"),
	"GET /api/ticket/admin/stats":         accessTokenScopeRule("user:read"),
	"GET /api/ticket/admin/:id":           accessTokenScopeRule("user:read"),
	"GET /api/ticket/admin/:id/context":   accessTokenScopeRule("user:read"),
	"POST /api/ticket/admin/:id/messages": accessTokenScopeRule("user:write"),
	"POST /api/ticket/admin/:id/close":    accessTokenScopeRule("user:write"),
	"POST /api/ticket/admin/:id/reopen":   accessTokenScopeRule("user:write"),
	"POST /api/ticket/admin/batch-close":  accessTokenScopeRule("user:write"),

	// 开票中心（用户）
	"GET /api/invoice/overview":         accessTokenScopeRule("wallet:read"),
	"GET /api/invoice/self":             accessTokenScopeRule("wallet:read"),
	"GET /api/invoice/self/:id":         accessTokenScopeRule("wallet:read"),
	"GET /api/invoice/file/:id":         accessTokenScopeRule("wallet:read"),
	"POST /api/invoice":                 accessTokenScopeRule("wallet:write"),
	"POST /api/invoice/self/:id/pay":    accessTokenScopeRule("wallet:write"),
	"POST /api/invoice/self/:id/cancel": accessTokenScopeRule("wallet:write"),

	// 开票中心（管理）
	"GET /api/invoice/admin":                    accessTokenScopeRule("billing:read"),
	"GET /api/invoice/admin/stats":              accessTokenScopeRule("billing:read"),
	"GET /api/invoice/admin/export":             accessTokenScopeRule("billing:read"),
	"GET /api/invoice/admin/config":             accessTokenScopeRule("billing:read"),
	"GET /api/invoice/admin/:id":                accessTokenScopeRule("billing:read"),
	"PUT /api/invoice/admin/config":             accessTokenScopeRule("billing:write"),
	"POST /api/invoice/admin/:id/issue":         accessTokenScopeRule("billing:write"),
	"POST /api/invoice/admin/:id/reject":        accessTokenScopeRule("billing:write"),
	"POST /api/invoice/admin/:id/cancel":        accessTokenScopeRule("billing:write"),
	"POST /api/invoice/admin/:id/mark-refunded": accessTokenScopeRule("billing:write"),
	"PUT /api/invoice/admin/:id/note":           accessTokenScopeRule("billing:write"),

	// classic 仍在用、上游已删的接口
	"POST /api/option/migrate_console_setting": accessTokenScopeRule("option:write"),
	"DELETE /api/log/":                         accessTokenScopeRule("ops:write"),
	"GET /api/pricing/status":                  accessTokenAnyRule,
	"GET /api/group-health":                    accessTokenAnyRule,
	"POST /api/group-health/probe":             accessTokenScopeRule("ops:write"),
	"GET /api/group-health/admin/config":       accessTokenScopeRule("option:read"),
	"PUT /api/group-health/admin/config":       accessTokenScopeRule("option:write"),
	"GET /api/model-check":                     accessTokenScopeRule("option:read"),
	"PUT /api/model-check/config":              accessTokenScopeRule("option:write"),
	"POST /api/model-check/run":                accessTokenScopeRule("ops:write"),
}

func init() {
	for key, rule := range siteAccessTokenRouteRules {
		if _, ok := accessTokenRouteRules[key]; ok {
			panic(fmt.Sprintf("access token route %s is declared twice (site rules)", key))
		}
		accessTokenRouteRules[key] = rule
	}
}
