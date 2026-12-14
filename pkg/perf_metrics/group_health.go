package perfmetrics

import (
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

const (
	GroupHealthRangeHour = "hour"
	GroupHealthRangeDay  = "day"
	GroupHealthRangeWeek = "week"

	groupHealthHourBuckets = 24
	groupHealthDayBuckets  = 30
	groupHealthWeekBuckets = 12

	groupHealthHourCacheTTL = 30 * time.Second
	groupHealthLongCacheTTL = 60 * time.Second
)

// GroupHealthBucket represents a single time-bucket (hour/day/week) in the
// public channel/group health timeline. Raw request counts are intentionally
// omitted from JSON output to avoid exposing site traffic volume.
type GroupHealthBucket struct {
	StartTs      int64    `json:"start_ts"`
	EndTs        int64    `json:"end_ts"`
	HasData      bool     `json:"has_data"`
	Status       string   `json:"status"` // healthy | degraded | error | no_data
	SuccessRate  float64  `json:"success_rate"`
	AvgLatency   float64  `json:"avg_latency"`
	AvgTtft      float64  `json:"avg_ttft"`
	AvgTps       float64  `json:"avg_tps"`
	CacheHitRate *float64 `json:"cache_hit_rate"`
}

// GroupHealthMetrics holds aggregated health metrics for one group in a range.
type GroupHealthMetrics struct {
	Group        string              `json:"group"`
	Status       string              `json:"status"` // healthy | error | no_data
	HasData      bool                `json:"has_data"`
	SuccessRate  float64             `json:"success_rate"`
	AvgLatency   float64             `json:"avg_latency"`
	AvgTtft      float64             `json:"avg_ttft"`
	AvgTps       float64             `json:"avg_tps"`
	CacheHitRate *float64            `json:"cache_hit_rate"`
	LastActiveAt int64               `json:"last_active_at"`
	TopModel     string              `json:"-"`
	Buckets      []GroupHealthBucket `json:"buckets"`
}

type bucketSlot struct {
	startTs int64
	endTs   int64
}

type groupHealthCacheEntry struct {
	expiresAt time.Time
	rows      map[string]map[int64]counters // group -> bucketTs -> counters
	topModels map[string]string             // group -> highest-traffic model (hour window only)
}

var (
	groupHealthCache     = map[string]groupHealthCacheEntry{}
	groupHealthCacheLock sync.Mutex
)

// NormalizeGroupHealthRange normalizes query range parameter to hour/day/week.
func NormalizeGroupHealthRange(r string) string {
	switch strings.ToLower(strings.TrimSpace(r)) {
	case GroupHealthRangeDay, "30d", "days":
		return GroupHealthRangeDay
	case GroupHealthRangeWeek, "12w", "weeks":
		return GroupHealthRangeWeek
	default:
		return GroupHealthRangeHour
	}
}

// GetGroupHealthMetrics aggregates perf_metrics per group for the given range
// (hour=24h, day=30d, week=12w) across the supplied groups.
func GetGroupHealthMetrics(rangeKey string, groups []string) (map[string]GroupHealthMetrics, error) {
	return getGroupHealthMetricsAt(time.Now(), rangeKey, groups)
}

func getGroupHealthMetricsAt(now time.Time, rangeKey string, groups []string) (map[string]GroupHealthMetrics, error) {
	rangeKey = NormalizeGroupHealthRange(rangeKey)
	if len(groups) == 0 {
		return map[string]GroupHealthMetrics{}, nil
	}

	slots := buildBucketSlots(now, rangeKey)
	if len(slots) == 0 {
		return map[string]GroupHealthMetrics{}, nil
	}
	windowStart := slots[0].startTs
	windowEnd := slots[len(slots)-1].endTs - 1

	var rawByGroup map[string]map[int64]counters
	var topModels map[string]string
	var err error

	if rangeKey == GroupHealthRangeHour && statusBucketSeconds() == 3600 {
		raw := loadRawWindow()
		rawByGroup = make(map[string]map[int64]counters)
		topModels = make(map[string]string)
		modelReqByGroup := make(map[string]map[string]int64)
		for modelName, grpMap := range raw.data {
			for grp, tsMap := range grpMap {
				if _, ok := rawByGroup[grp]; !ok {
					rawByGroup[grp] = make(map[int64]counters)
				}
				if _, ok := modelReqByGroup[grp]; !ok {
					modelReqByGroup[grp] = make(map[string]int64)
				}
				for ts, c := range tsMap {
					if ts < windowStart || ts > windowEnd {
						continue
					}
					cur := rawByGroup[grp][ts]
					cur.merge(c)
					rawByGroup[grp][ts] = cur
					modelReqByGroup[grp][modelName] += c.requestCount
				}
			}
		}
		for grp, mCounts := range modelReqByGroup {
			bestModel := ""
			var bestCount int64
			for m, cnt := range mCounts {
				if cnt > bestCount || (cnt == bestCount && m < bestModel) {
					bestModel = m
					bestCount = cnt
				}
			}
			if bestModel != "" {
				topModels[grp] = bestModel
			}
		}
	} else {
		rawByGroup, err = loadLongRangeGroupBuckets(rangeKey, windowStart, windowEnd, groups)
		if err != nil {
			return nil, err
		}
	}

	result := make(map[string]GroupHealthMetrics, len(groups))
	for _, grp := range groups {
		tsMap := rawByGroup[grp]
		metrics := assembleGroupHealthMetrics(grp, slots, tsMap)
		if topModels != nil {
			metrics.TopModel = topModels[grp]
		}
		result[grp] = metrics
	}
	return result, nil
}

func loadLongRangeGroupBuckets(rangeKey string, startTs int64, endTs int64, groups []string) (map[string]map[int64]counters, error) {
	sortedGroups := make([]string, len(groups))
	copy(sortedGroups, groups)
	sort.Strings(sortedGroups)

	cacheKey := fmt.Sprintf("%s:%d:%s", rangeKey, startTs, strings.Join(sortedGroups, ","))
	now := time.Now()

	groupHealthCacheLock.Lock()
	if entry, ok := groupHealthCache[cacheKey]; ok && now.Before(entry.expiresAt) {
		rows := entry.rows
		groupHealthCacheLock.Unlock()
		return rows, nil
	}
	groupHealthCacheLock.Unlock()

	dbRows, err := model.GetPerfMetricsGroupBuckets(startTs, endTs, sortedGroups)
	if err != nil {
		return nil, err
	}

	groupSet := make(map[string]struct{}, len(sortedGroups))
	for _, g := range sortedGroups {
		groupSet[g] = struct{}{}
	}

	merged := make(map[string]map[int64]counters, len(sortedGroups))
	addRow := func(grp string, ts int64, c counters) {
		if c.requestCount == 0 || ts < startTs || ts > endTs {
			return
		}
		if _, ok := groupSet[grp]; !ok {
			return
		}
		if _, ok := merged[grp]; !ok {
			merged[grp] = make(map[int64]counters)
		}
		cur := merged[grp][ts]
		cur.merge(c)
		merged[grp][ts] = cur
	}

	for _, r := range dbRows {
		addRow(r.GroupName, r.BucketTs, counters{
			requestCount:   r.RequestCount,
			successCount:   r.SuccessCount,
			totalLatencyMs: r.TotalLatencyMs,
			ttftSumMs:      r.TtftSumMs,
			ttftCount:      r.TtftCount,
			outputTokens:   r.OutputTokens,
			generationMs:   r.GenerationMs,
			promptTokens:   r.PromptTokens,
			cacheTokens:    r.CacheTokens,
		})
	}

	// Merge hot in-memory buckets so the current hour is reflected immediately.
	hotBuckets.Range(func(key, value any) bool {
		k := key.(bucketKey)
		addRow(k.group, k.bucketTs, value.(*atomicBucket).snapshot())
		return true
	})

	groupHealthCacheLock.Lock()
	// Bound cache size cleanly to prevent unbounded growth across arbitrary group subsets.
	if len(groupHealthCache) > 128 {
		for k, v := range groupHealthCache {
			if now.After(v.expiresAt) {
				delete(groupHealthCache, k)
			}
		}
		if len(groupHealthCache) > 128 {
			groupHealthCache = map[string]groupHealthCacheEntry{}
		}
	}
	ttl := groupHealthLongCacheTTL
	if rangeKey == GroupHealthRangeHour {
		ttl = groupHealthHourCacheTTL
	}
	groupHealthCache[cacheKey] = groupHealthCacheEntry{
		expiresAt: now.Add(ttl),
		rows:      merged,
	}
	groupHealthCacheLock.Unlock()

	return merged, nil
}

func buildBucketSlots(now time.Time, rangeKey string) []bucketSlot {
	localNow := now.In(time.Local)
	switch rangeKey {
	case GroupHealthRangeDay:
		todayStart := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.Local)
		slots := make([]bucketSlot, groupHealthDayBuckets)
		for i := 0; i < groupHealthDayBuckets; i++ {
			dayStart := todayStart.AddDate(0, 0, -(groupHealthDayBuckets-1)+i)
			dayEnd := dayStart.AddDate(0, 0, 1)
			slots[i] = bucketSlot{startTs: dayStart.Unix(), endTs: dayEnd.Unix()}
		}
		return slots

	case GroupHealthRangeWeek:
		// Align to Monday 00:00 in local timezone.
		weekday := int(localNow.Weekday())
		daysSinceMonday := (weekday + 6) % 7
		thisMonday := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.Local).
			AddDate(0, 0, -daysSinceMonday)
		slots := make([]bucketSlot, groupHealthWeekBuckets)
		for i := 0; i < groupHealthWeekBuckets; i++ {
			wStart := thisMonday.AddDate(0, 0, (-(groupHealthWeekBuckets-1)+i)*7)
			wEnd := wStart.AddDate(0, 0, 7)
			slots[i] = bucketSlot{startTs: wStart.Unix(), endTs: wEnd.Unix()}
		}
		return slots

	default:
		// 24 hourly buckets ending at current hour.
		hourStartTs := now.Unix() - (now.Unix() % 3600)
		startTs := hourStartTs - int64(groupHealthHourBuckets-1)*3600
		slots := make([]bucketSlot, groupHealthHourBuckets)
		for i := 0; i < groupHealthHourBuckets; i++ {
			s := startTs + int64(i)*3600
			slots[i] = bucketSlot{startTs: s, endTs: s + 3600}
		}
		return slots
	}
}

func assembleGroupHealthMetrics(group string, slots []bucketSlot, tsMap map[int64]counters) GroupHealthMetrics {
	slotCounters := make([]counters, len(slots))
	var total counters
	var lastActiveTs int64

	for ts, c := range tsMap {
		if c.requestCount <= 0 {
			continue
		}
		idx := findSlotIndex(slots, ts)
		if idx < 0 {
			continue
		}
		slotCounters[idx].merge(c)
		total.merge(c)
		if ts > lastActiveTs {
			lastActiveTs = ts
		}
	}

	buckets := make([]GroupHealthBucket, len(slots))
	latestBucketIdx := -1
	for i, slot := range slots {
		v := slotCounters[i]
		if v.requestCount <= 0 {
			buckets[i] = GroupHealthBucket{
				StartTs:     slot.startTs,
				EndTs:       slot.endTs,
				HasData:     false,
				Status:      "no_data",
				SuccessRate: statusNoData,
			}
			continue
		}
		latestBucketIdx = i
		sr := availabilityOf(v)
		buckets[i] = GroupHealthBucket{
			StartTs:      slot.startTs,
			EndTs:        slot.endTs,
			HasData:      true,
			Status:       bucketStatusOf(sr),
			SuccessRate:  sr,
			AvgLatency:   avgSeconds(v.totalLatencyMs, v.requestCount),
			AvgTtft:      avgSeconds(v.ttftSumMs, v.ttftCount),
			AvgTps:       throughputOf(v),
			CacheHitRate: cacheHitRatePtr(v),
		}
	}

	if total.requestCount <= 0 {
		return GroupHealthMetrics{
			Group:       group,
			Status:      "no_data",
			HasData:     false,
			SuccessRate: statusNoData,
			Buckets:     buckets,
		}
	}

	overallSR := availabilityOf(total)
	status := "healthy"
	if overallSR < 80 {
		status = "error"
	} else if latestBucketIdx >= 0 && buckets[latestBucketIdx].SuccessRate < 50 {
		status = "error"
	}

	return GroupHealthMetrics{
		Group:        group,
		Status:       status,
		HasData:      true,
		SuccessRate:  overallSR,
		AvgLatency:   avgSeconds(total.totalLatencyMs, total.requestCount),
		AvgTtft:      avgSeconds(total.ttftSumMs, total.ttftCount),
		AvgTps:       throughputOf(total),
		CacheHitRate: cacheHitRatePtr(total),
		LastActiveAt: lastActiveTs,
		Buckets:      buckets,
	}
}

func findSlotIndex(slots []bucketSlot, ts int64) int {
	// Binary search over contiguous sorted [startTs, endTs) slots.
	lo, hi := 0, len(slots)-1
	for lo <= hi {
		mid := lo + (hi-lo)/2
		if ts < slots[mid].startTs {
			hi = mid - 1
		} else if ts >= slots[mid].endTs {
			lo = mid + 1
		} else {
			return mid
		}
	}
	return -1
}

func bucketStatusOf(successRate float64) string {
	if successRate < 50 {
		return "error"
	}
	if successRate < 80 {
		return "degraded"
	}
	return "healthy"
}

func cacheHitRatePtr(v counters) *float64 {
	if v.promptTokens <= 0 {
		return nil
	}
	rate := float64(v.cacheTokens) / float64(v.promptTokens) * 100
	if rate < 0 {
		rate = 0
	} else if rate > 100 {
		rate = 100
	}
	r := round(rate, 2)
	return &r
}

// ClearGroupHealthCache clears in-memory caches (intended for tests).
func ClearGroupHealthCache() {
	rawCacheLock.Lock()
	rawCache = nil
	rawCacheTime = time.Time{}
	rawCacheLock.Unlock()

	groupHealthCacheLock.Lock()
	groupHealthCache = map[string]groupHealthCacheEntry{}
	groupHealthCacheLock.Unlock()

	common.SysLog("cleared group health cache")
}
