package model

import (
	"fmt"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"golang.org/x/sync/singleflight"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 运营总览用的「按天 × 用户」消耗汇总。
//
// logs 是宽行（一天约 95MB），按月扫一次要从磁盘读好几 GB，冷查询十几秒。
// 过完的天不会再变：算一次存进 ops_usage_daily，之后运营总览和排行只读这张小表，
// 只有「今天」以及刚过零点不到 opsUsageFinalLag 的「昨天」现扫 logs（内存缓存 opsUsageLiveTTL）。
// 天按上海时区切分，day = (unix + 8h) / 86400。

const (
	opsDaySeconds     int64 = 86400
	opsShanghaiOffset int64 = 8 * 3600
	// 一天结束后再等 1 小时才定稿，防止跨零点的请求日志晚写入
	opsUsageFinalLag int64 = 3600
	opsUsageLiveTTL        = 60 * time.Second
	// 预热最近多少天（logs 只留 90 天）
	opsUsageWarmDays int64 = 92
)

type OpsUsageDaily struct {
	Day               int64  `json:"day" gorm:"primaryKey;autoIncrement:false"`
	UserId            int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Username          string `json:"username" gorm:"type:varchar(64)"`
	Requests          int64  `json:"requests"`
	Tokens            int64  `json:"tokens"`
	Quota             int64  `json:"quota"`
	SubscriptionQuota int64  `json:"subscription_quota"`
	WalletQuota       int64  `json:"wallet_quota"`
}

func (OpsUsageDaily) TableName() string { return "ops_usage_daily" }

// OpsUsageDay 标记某天已经汇总过（没有消费的天也要记，免得反复去扫 logs）。
type OpsUsageDay struct {
	Day        int64 `json:"day" gorm:"primaryKey;autoIncrement:false"`
	ComputedAt int64 `json:"computed_at"`
}

func (OpsUsageDay) TableName() string { return "ops_usage_days" }

func OpsDayIndex(ts int64) int64  { return (ts + opsShanghaiOffset) / opsDaySeconds }
func OpsDayStart(day int64) int64 { return day*opsDaySeconds - opsShanghaiOffset }
func OpsDayLabel(day int64) string {
	return time.Unix(day*opsDaySeconds, 0).UTC().Format("01-02")
}

func opsDayFinal(day, now int64) bool {
	return OpsDayStart(day+1)+opsUsageFinalLag <= now
}

var (
	opsUsageGroup  singleflight.Group
	opsUsageLiveMu sync.Mutex
	opsUsageLive   = map[int64]opsUsageLiveEntry{}
)

type opsUsageLiveEntry struct {
	at   time.Time
	rows []OpsUsageDaily
}

// scanOpsUsage 直接扫 logs，[from, to] 内按用户汇总，结果都记在 day 名下。
func scanOpsUsage(day, from, to int64) ([]OpsUsageDaily, error) {
	var rows []OpsUsageDaily
	err := LOG_DB.Table("logs").
		Select(`user_id, MAX(username) AS username, COUNT(*) AS requests,
			COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens,
			COALESCE(SUM(quota), 0) AS quota,
			COALESCE(SUM(CASE WHEN other LIKE ? THEN quota ELSE 0 END), 0) AS subscription_quota,
			COALESCE(SUM(CASE WHEN other LIKE ? THEN quota ELSE 0 END), 0) AS wallet_quota`,
			billingSourceSubscriptionPattern, billingSourceWalletPattern).
		Where("created_at >= ? AND created_at <= ? AND type = ?", from, to, LogTypeConsume).
		Group("user_id").
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].Day = day
	}
	return rows, nil
}

// rollupOpsUsageDay 扫一天的 logs 并落库（覆盖旧数据），多个实例同时算也只是互相覆盖成同样的结果。
func rollupOpsUsageDay(day int64) ([]OpsUsageDaily, error) {
	v, err, _ := opsUsageGroup.Do(fmt.Sprintf("final:%d", day), func() (interface{}, error) {
		rows, err := scanOpsUsage(day, OpsDayStart(day), OpsDayStart(day+1)-1)
		if err != nil {
			return nil, err
		}
		err = DB.Transaction(func(tx *gorm.DB) error {
			if err := tx.Where("day = ?", day).Delete(&OpsUsageDaily{}).Error; err != nil {
				return err
			}
			if len(rows) > 0 {
				if err := tx.Clauses(clause.OnConflict{UpdateAll: true}).CreateInBatches(rows, 200).Error; err != nil {
					return err
				}
			}
			return tx.Clauses(clause.OnConflict{UpdateAll: true}).
				Create(&OpsUsageDay{Day: day, ComputedAt: common.GetTimestamp()}).Error
		})
		if err != nil {
			return nil, err
		}
		return rows, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]OpsUsageDaily), nil
}

// liveOpsUsageDay 还没定稿的天现扫，同一天 60 秒内复用结果。
func liveOpsUsageDay(day int64) ([]OpsUsageDaily, error) {
	opsUsageLiveMu.Lock()
	if e, ok := opsUsageLive[day]; ok && time.Since(e.at) < opsUsageLiveTTL {
		opsUsageLiveMu.Unlock()
		return e.rows, nil
	}
	opsUsageLiveMu.Unlock()

	v, err, _ := opsUsageGroup.Do(fmt.Sprintf("live:%d", day), func() (interface{}, error) {
		rows, err := scanOpsUsage(day, OpsDayStart(day), OpsDayStart(day+1)-1)
		if err != nil {
			return nil, err
		}
		opsUsageLiveMu.Lock()
		for k, e := range opsUsageLive {
			if time.Since(e.at) >= opsUsageLiveTTL {
				delete(opsUsageLive, k)
			}
		}
		opsUsageLive[day] = opsUsageLiveEntry{at: time.Now(), rows: rows}
		opsUsageLiveMu.Unlock()
		return rows, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]OpsUsageDaily), nil
}

// LoadOpsUsage 返回 [start, end] 内「按天 × 用户」的消耗汇总。
// 起止都在上海时区的整天边界上（end 是某天 23:59:59，或者落在今天之内）时走汇总表；
// 否则直接按精确区间扫 logs，结果都记在起始那天名下（只有手工调接口才会走到）。
func LoadOpsUsage(start, end int64) ([]OpsUsageDaily, error) {
	if end < start {
		return nil, nil
	}
	now := common.GetTimestamp()
	fromDay, toDay := OpsDayIndex(start), OpsDayIndex(end)
	todayIdx := OpsDayIndex(now)
	aligned := start == OpsDayStart(fromDay) &&
		(end == OpsDayStart(toDay+1)-1 || toDay >= todayIdx)
	if !aligned {
		return scanOpsUsage(fromDay, start, end)
	}
	if toDay > todayIdx {
		toDay = todayIdx
	}
	if fromDay > toDay {
		return nil, nil
	}

	lastFinal := fromDay - 1
	for d := toDay; d >= fromDay; d-- {
		if opsDayFinal(d, now) {
			lastFinal = d
			break
		}
	}

	var result []OpsUsageDaily
	if lastFinal >= fromDay {
		var marked []int64
		if err := DB.Model(&OpsUsageDay{}).Where("day BETWEEN ? AND ?", fromDay, lastFinal).
			Pluck("day", &marked).Error; err != nil {
			return nil, err
		}
		done := make(map[int64]bool, len(marked))
		for _, d := range marked {
			done[d] = true
		}
		// 缺的天先补算落库，再统一从汇总表读
		for d := fromDay; d <= lastFinal; d++ {
			if done[d] {
				continue
			}
			if _, err := rollupOpsUsageDay(d); err != nil {
				return nil, err
			}
		}
		if err := DB.Where("day BETWEEN ? AND ?", fromDay, lastFinal).Find(&result).Error; err != nil {
			return nil, err
		}
	}
	for d := lastFinal + 1; d <= toDay; d++ {
		rows, err := liveOpsUsageDay(d)
		if err != nil {
			return nil, err
		}
		result = append(result, rows...)
	}
	return result, nil
}

// StartOpsUsageRollup 后台把最近 opsUsageWarmDays 天里还没汇总的天补齐，之后每小时补一次（把昨天定稿）。
// 用户打开运营总览时基本都能直接读汇总表，不用等冷查询。
func StartOpsUsageRollup() {
	go func() {
		time.Sleep(30 * time.Second)
		for {
			warmOpsUsage()
			time.Sleep(time.Hour)
		}
	}()
}

func warmOpsUsage() {
	defer func() {
		if r := recover(); r != nil {
			common.SysError(fmt.Sprintf("ops usage rollup panic: %v", r))
		}
	}()
	now := common.GetTimestamp()
	toDay := OpsDayIndex(now)
	for !opsDayFinal(toDay, now) {
		toDay--
	}
	fromDay := toDay - opsUsageWarmDays + 1
	var marked []int64
	if err := DB.Model(&OpsUsageDay{}).Where("day BETWEEN ? AND ?", fromDay, toDay).
		Pluck("day", &marked).Error; err != nil {
		common.SysError("ops usage rollup: load markers failed: " + err.Error())
		return
	}
	done := make(map[int64]bool, len(marked))
	for _, d := range marked {
		done[d] = true
	}
	filled := 0
	started := time.Now()
	for d := toDay; d >= fromDay; d-- {
		if done[d] {
			continue
		}
		if _, err := rollupOpsUsageDay(d); err != nil {
			common.SysError(fmt.Sprintf("ops usage rollup: day %s failed: %v", OpsDayLabel(d), err))
			return
		}
		filled++
		// 冷数据要从磁盘读，天与天之间歇一下，别和线上请求抢 IO
		time.Sleep(300 * time.Millisecond)
	}
	if filled > 0 {
		common.SysLog(fmt.Sprintf("ops usage rollup: filled %d day(s) in %s", filled, time.Since(started).Round(time.Second)))
	}
}
