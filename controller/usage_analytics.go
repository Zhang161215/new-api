package controller

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
	"golang.org/x/sync/errgroup"
)

// ========== Daily Ranking (all users) ==========

type DailyRankingItem struct {
	Rank              int    `json:"rank"`
	UserId            int    `json:"user_id"`
	Username          string `json:"username"`
	RequestCount      int    `json:"request_count"`
	TotalTokens       int    `json:"total_tokens"`
	TotalQuota        int    `json:"total_quota"`
	SubscriptionQuota int    `json:"subscription_quota"`
	WalletQuota       int    `json:"wallet_quota"`
	IsSelf            bool   `json:"is_self"`
}

// maskUsername hides the middle part of a username for non-admin users.
// "abcdefgh" → "ab****gh", short names get fully masked.
func maskUsername(name string) string {
	runes := []rune(name)
	n := len(runes)
	if n <= 2 {
		return "**"
	}
	if n <= 4 {
		return string(runes[:1]) + "****" + string(runes[n-1:])
	}
	return string(runes[:2]) + "****" + string(runes[n-2:])
}

// parsePeriodRange 按上海时区取「今日 / 本周 / 本月」起点。
// week = 含今天在内的最近 7 天；month = 本月 1 号 0 点。
func parsePeriodRange(raw string) (start, end int64) {
	loc, _ := time.LoadLocation("Asia/Shanghai")
	now := time.Now().In(loc)
	end = now.Unix()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	switch raw {
	case "week":
		start = today.AddDate(0, 0, -6).Unix()
	case "month":
		start = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc).Unix()
	default:
		start = today.Unix()
	}
	return
}

// parseAnalyticsRange 优先使用前端显式传入的 start_timestamp / end_timestamp，未传时回退 range=today|week|month。
func parseAnalyticsRange(c *gin.Context) (start, end int64, rangeKey string) {
	rangeKey = c.DefaultQuery("range", "today")
	s, sErr := strconv.ParseInt(strings.TrimSpace(c.Query("start_timestamp")), 10, 64)
	e, eErr := strconv.ParseInt(strings.TrimSpace(c.Query("end_timestamp")), 10, 64)
	if sErr == nil && eErr == nil && s > 0 && e >= s {
		return s, e, "custom"
	}
	start, end = parsePeriodRange(rangeKey)
	return start, end, rangeKey
}

// opsUsageAgg 把「按天 × 用户」汇总按用户合并，同时算出全站合计和逐日消耗。
type opsUsageAgg struct {
	users  map[int]*DailyRankingItem
	byDay  map[string]int64
	quota  int64
	sub    int64
	wallet int64
	reqs   int64
	tokens int64
}

func aggregateOpsUsage(rows []model.OpsUsageDaily) *opsUsageAgg {
	agg := &opsUsageAgg{users: map[int]*DailyRankingItem{}, byDay: map[string]int64{}}
	for _, r := range rows {
		u := agg.users[r.UserId]
		if u == nil {
			u = &DailyRankingItem{UserId: r.UserId}
			agg.users[r.UserId] = u
		}
		if r.Username != "" {
			u.Username = r.Username
		}
		u.RequestCount += int(r.Requests)
		u.TotalTokens += int(r.Tokens)
		u.TotalQuota += int(r.Quota)
		u.SubscriptionQuota += int(r.SubscriptionQuota)
		u.WalletQuota += int(r.WalletQuota)
		agg.byDay[model.OpsDayLabel(r.Day)] += r.Quota
		agg.quota += r.Quota
		agg.sub += r.SubscriptionQuota
		agg.wallet += r.WalletQuota
		agg.reqs += r.Requests
		agg.tokens += r.Tokens
	}
	return agg
}

// ranked 按 sortBy 取前 limit 名（同分按 user_id 排，保证每次顺序一致）。
func (a *opsUsageAgg) ranked(sortBy string, limit int) []DailyRankingItem {
	list := make([]DailyRankingItem, 0, len(a.users))
	for _, u := range a.users {
		list = append(list, *u)
	}
	key := func(u DailyRankingItem) int {
		switch sortBy {
		case "tokens":
			return u.TotalTokens
		case "requests":
			return u.RequestCount
		}
		return u.TotalQuota
	}
	sort.Slice(list, func(i, j int) bool {
		ki, kj := key(list[i]), key(list[j])
		if ki != kj {
			return ki > kj
		}
		return list[i].UserId < list[j].UserId
	})
	if limit > 0 && len(list) > limit {
		list = list[:limit]
	}
	for i := range list {
		list[i].Rank = i + 1
	}
	return list
}

// GetDailyRanking returns period usage ranking visible to all logged-in users.
// GET /api/analytics/daily-ranking?sort=quota&limit=50&range=today|week|month&start_timestamp=...&end_timestamp=...
func GetDailyRanking(c *gin.Context) {
	sortBy := c.DefaultQuery("sort", "quota")
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "50"))
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	startTimestamp, endTimestamp, rangeKey := parseAnalyticsRange(c)

	currentUserId := c.GetInt("id")
	currentRole := c.GetInt("role")
	isAdmin := currentRole >= 10
	// 排行榜接口对所有登录用户开放；普通用户最多查 31 天（含结束那天），
	// 起点对齐到上海时区零点，这样仍然走汇总表，不会退化成按精确区间扫 logs。
	if !isAdmin && endTimestamp-startTimestamp > 31*86400 {
		startTimestamp = model.OpsDayStart(model.OpsDayIndex(endTimestamp) - 30)
	}

	rows, err := model.LoadOpsUsage(startTimestamp, endTimestamp)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	agg := aggregateOpsUsage(rows)
	items := agg.ranked(sortBy, limit)

	myRank := 0
	var sumSub, sumWallet, sumQuota int
	for i := range items {
		if items[i].UserId == currentUserId {
			items[i].IsSelf = true
			myRank = items[i].Rank
		} else if !isAdmin {
			items[i].Username = maskUsername(items[i].Username)
		}
		sumSub += items[i].SubscriptionQuota
		sumWallet += items[i].WalletQuota
		sumQuota += items[i].TotalQuota
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"items":       items,
			"my_rank":     myRank,
			"total_users": len(agg.users),
			"range":       rangeKey,
			"start":       startTimestamp,
			"end":         endTimestamp,
			// 仅排行榜前 N 的合计，全站总额看 station-overview
			"subscription_quota": sumSub,
			"wallet_quota":       sumWallet,
			"total_quota":        sumQuota,
		},
	})
}

type opsTopUpRow struct {
	Id            int     `json:"-"`
	UserId        int     `json:"user_id"`
	Username      string  `json:"username"`
	Money         float64 `json:"money"`
	TradeNo       string  `json:"trade_no"`
	PaymentMethod string  `json:"payment_method"`
	Status        string  `json:"status"`
	CreateTime    int64   `json:"-"`
	CompleteTime  int64   `json:"-"`
	// PaidAt 统计用时间：有完成时间用完成时间，没有（待支付 / 11-26 前老回调没写）就用下单时间
	PaidAt int64 `json:"create_time" gorm:"-"`
	IsSub  bool  `json:"is_sub" gorm:"-"`
}

// loadOpsTopUps 取 [lo, hi] 内的订单（按 PaidAt 落区间）。
// 订阅成功时也会写一条 top_ups（upsertSubscriptionTopUpTx），只读这一张表，不和 subscription_orders 重复加。
func loadOpsTopUps(lo, hi int64) ([]opsTopUpRow, error) {
	var rows []opsTopUpRow
	err := model.DB.Table("top_ups").
		Select(`top_ups.id, top_ups.user_id, users.username, top_ups.money, top_ups.trade_no,
			top_ups.payment_method, top_ups.status, top_ups.create_time, top_ups.complete_time`).
		Joins("LEFT JOIN users ON users.id = top_ups.user_id").
		Where(`(top_ups.complete_time > 0 AND top_ups.complete_time BETWEEN ? AND ?)
			OR (top_ups.complete_time <= 0 AND top_ups.create_time BETWEEN ? AND ?)`, lo, hi, lo, hi).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].PaidAt = rows[i].CompleteTime
		if rows[i].PaidAt <= 0 {
			rows[i].PaidAt = rows[i].CreateTime
		}
		rows[i].IsSub = strings.HasPrefix(strings.ToLower(rows[i].TradeNo), "sub")
	}
	return rows, nil
}

type opsRevenueChannel struct {
	PaymentMethod string  `json:"payment_method"`
	IsSub         bool    `json:"is_sub"`
	Value         float64 `json:"value"`
	Count         int     `json:"count"`
}

type opsRevenueDay struct {
	Date         string  `json:"date"`
	Topup        float64 `json:"topup"`
	Subscription float64 `json:"subscription"`
	Orders       int     `json:"orders"`
}

// isOnlinePayment 走在线支付的充值单（用来算支付成功率），手工 / 线下 / USDT 不算。
func isOnlinePayment(row opsTopUpRow) bool {
	if row.IsSub {
		return false
	}
	switch strings.TrimSpace(row.PaymentMethod) {
	case "", "manual", "admin", "offline", "usdt":
		return false
	}
	return true
}

// buildOpsRevenue 汇总 [start, end] 内的订单，逐日桶覆盖区间内每一天（没订单的天补 0）。
func buildOpsRevenue(all []opsTopUpRow, start, end int64) gin.H {
	days := make([]*opsRevenueDay, 0)
	byDay := map[string]*opsRevenueDay{}
	for d := model.OpsDayIndex(start); d <= model.OpsDayIndex(end); d++ {
		b := &opsRevenueDay{Date: model.OpsDayLabel(d)}
		days = append(days, b)
		byDay[b.Date] = b
	}
	channels := map[string]*opsRevenueChannel{}
	payers := map[int]bool{}
	orders := make([]opsTopUpRow, 0)
	var topupAmount, subAmount, maxSingle float64
	var topupN, subN, paid, pending, failed, onlineAttempts, onlinePaid int

	for _, row := range all {
		if row.PaidAt < start || row.PaidAt > end {
			continue
		}
		orders = append(orders, row)
		switch row.Status {
		case common.TopUpStatusPending:
			pending++
		case common.TopUpStatusFailed, common.TopUpStatusExpired:
			failed++
		}
		online := isOnlinePayment(row)
		if online {
			onlineAttempts++
		}
		if row.Status != common.TopUpStatusSuccess {
			continue
		}
		if online {
			onlinePaid++
		}
		paid++
		if row.UserId > 0 {
			payers[row.UserId] = true
		}
		b := byDay[model.OpsDayLabel(model.OpsDayIndex(row.PaidAt))]
		if b != nil {
			b.Orders++
		}
		if row.IsSub {
			subAmount += row.Money
			subN++
			if b != nil {
				b.Subscription += row.Money
			}
		} else {
			topupAmount += row.Money
			topupN++
			if row.Money > maxSingle {
				maxSingle = row.Money
			}
			if b != nil {
				b.Topup += row.Money
			}
		}
		key := strings.TrimSpace(row.PaymentMethod)
		if row.IsSub {
			key = "sub:" + key
		}
		ch := channels[key]
		if ch == nil {
			ch = &opsRevenueChannel{PaymentMethod: strings.TrimSpace(row.PaymentMethod), IsSub: row.IsSub}
			channels[key] = ch
		}
		ch.Value += row.Money
		ch.Count++
	}

	sort.Slice(orders, func(i, j int) bool {
		if orders[i].PaidAt != orders[j].PaidAt {
			return orders[i].PaidAt > orders[j].PaidAt
		}
		return orders[i].Id > orders[j].Id
	})
	latest := orders
	if len(latest) > 10 {
		latest = latest[:10]
	}
	channelList := make([]opsRevenueChannel, 0, len(channels))
	for _, ch := range channels {
		channelList = append(channelList, *ch)
	}
	sort.Slice(channelList, func(i, j int) bool { return channelList[i].Value > channelList[j].Value })

	return gin.H{
		"topup_amount":        topupAmount,
		"subscription_amount": subAmount,
		"topup_count":         topupN,
		"subscription_count":  subN,
		"payer_count":         len(payers),
		"paid":                paid,
		"pending":             pending,
		"failed":              failed,
		"max_single":          maxSingle,
		"online_attempts":     onlineAttempts,
		"online_paid":         onlinePaid,
		"channels":            channelList,
		"orders":              latest,
		"order_total":         len(orders),
		"daily":               days,
		"income":              topupAmount + subAmount,
	}
}

// parseCompareRange 对比区间（上期），前端按快捷按钮算好传进来；没传就取紧挨着的等长区间。
func parseCompareRange(c *gin.Context, start, end int64) (int64, int64) {
	s, sErr := strconv.ParseInt(strings.TrimSpace(c.Query("compare_start")), 10, 64)
	e, eErr := strconv.ParseInt(strings.TrimSpace(c.Query("compare_end")), 10, 64)
	if sErr == nil && eErr == nil && s > 0 && e >= s {
		return s, e
	}
	return start - (end - start + 1), start - 1
}

// GetStationOverview 运营总览一次性数据：消耗（全站合计 / 逐日 / 大户榜）、营收（订单 / 渠道 / 逐日）、上期对比。
// 消耗读 ops_usage_daily 汇总表（只有今天现扫 logs），订单表很小直接全量取区间。
// GET /api/analytics/station-overview?start_timestamp=...&end_timestamp=...&compare_start=...&compare_end=...
func GetStationOverview(c *gin.Context) {
	start, end, rangeKey := parseAnalyticsRange(c)
	cmpStart, cmpEnd := parseCompareRange(c, start, end)

	var curRows, cmpRows []model.OpsUsageDaily
	var topups []opsTopUpRow
	g := new(errgroup.Group)
	g.Go(func() (err error) { curRows, err = model.LoadOpsUsage(start, end); return })
	g.Go(func() (err error) { cmpRows, err = model.LoadOpsUsage(cmpStart, cmpEnd); return })
	g.Go(func() (err error) {
		topups, err = loadOpsTopUps(min(start, cmpStart), max(end, cmpEnd))
		return
	})
	if err := g.Wait(); err != nil {
		common.ApiError(c, err)
		return
	}

	cur := aggregateOpsUsage(curRows)
	prev := aggregateOpsUsage(cmpRows)

	consumeDaily := make([]gin.H, 0)
	for d := model.OpsDayIndex(start); d <= model.OpsDayIndex(end); d++ {
		label := model.OpsDayLabel(d)
		consumeDaily = append(consumeDaily, gin.H{"date": label, "quota": cur.byDay[label]})
	}

	unmarked := cur.quota - cur.sub - cur.wallet
	if unmarked < 0 {
		unmarked = 0
	}
	topUsers := cur.ranked("quota", 50)
	for i := range topUsers {
		topUsers[i].IsSelf = topUsers[i].UserId == c.GetInt("id")
	}
	revenue := buildOpsRevenue(topups, start, end)
	prevRevenue := buildOpsRevenue(topups, cmpStart, cmpEnd)

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"range": rangeKey,
			"start": start,
			"end":   end,
			"consume": gin.H{
				"quota":              cur.quota,
				"subscription_quota": cur.sub,
				"wallet_quota":       cur.wallet,
				"unmarked_quota":     unmarked,
				"requests":           cur.reqs,
				"tokens":             cur.tokens,
				"users":              len(cur.users),
			},
			"consume_daily": consumeDaily,
			"top_users":     topUsers,
			"total_users":   len(cur.users),
			"revenue":       revenue,
			"compare": gin.H{
				"start":  cmpStart,
				"end":    cmpEnd,
				"quota":  prev.quota,
				"users":  len(prev.users),
				"income": prevRevenue["income"],
				"paid":   prevRevenue["paid"],
			},
		},
	})
}
