package perfmetrics

import (
	"fmt"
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
	IsProbe      bool     `json:"is_probe"`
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
	HasProbe     bool                `json:"has_probe"`
	SuccessRate  float64             `json:"success_rate"`
	AvgLatency   float64             `json:"avg_latency"`
	AvgTtft      float64             `json:"avg_ttft"`
	AvgTps       float64             `json:"avg_tps"`
	CacheHitRate *float64            `json:"cache_hit_rate"`
	LastActiveAt int64               `json:"last_active_at"`
	ProbeModel   string              `json:"-"`
	TopModel     string              `json:"-"`
	Buckets      []GroupHealthBucket `json:"buckets"`
}

type bucketSlot struct {
	startTs int64
	endTs   int64
}

type probeCounters struct {
	probeCount     int64
	successCount   int64
	totalLatencyMs int64
	ttftSumMs      int64
	ttftCount      int64
	lastProbeAt    int64
	lastSuccess    bool
	probeModel     string
}

func (p *probeCounters) merge(v probeCounters) {
	p.probeCount += v.probeCount
	p.successCount += v.successCount
	p.totalLatencyMs += v.totalLatencyMs
	p.ttftSumMs += v.ttftSumMs
	p.ttftCount += v.ttftCount
	if v.lastProbeAt >= p.lastProbeAt && v.lastProbeAt > 0 {
		p.lastProbeAt = v.lastProbeAt
		p.lastSuccess = v.lastSuccess
		if v.probeModel != "" {
			p.probeModel = v.probeModel
		}
	}
}

type groupHealthCacheEntry struct {
	expiresAt time.Time
	rows      map[string]map[int64]counters // group -> bucketTs -> counters
}

type groupHealthProbeCacheEntry struct {
	expiresAt time.Time
	rows      map[string]map[int64]probeCounters // group -> bucketTs -> probeCounters
}

var (
	groupHealthCache      = map[string]groupHealthCacheEntry{}
	groupHealthProbeCache = map[string]groupHealthProbeCacheEntry{}
	groupHealthCacheLock  sync.Mutex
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

// GetGroupHealthMetrics aggregates group health metrics without explicit probe model overrides.
func GetGroupHealthMetrics(rangeKey string, groups []string) (map[string]GroupHealthMetrics, error) {
	return getGroupHealthMetricsAt(time.Now(), rangeKey, groups, nil)
}

// GetGroupHealthMetricsWithProbes merges scheduled active probes (primary for availability
// and test latency) with real-traffic perf_metrics (primary for cache hit rate and historical
// fallback for buckets recorded before active probing started).
func GetGroupHealthMetricsWithProbes(rangeKey string, groups []string, probeModels map[string]string) (map[string]GroupHealthMetrics, error) {
	return getGroupHealthMetricsAt(time.Now(), rangeKey, groups, probeModels)
}

func getGroupHealthMetricsAt(now time.Time, rangeKey string, groups []string, probeModels map[string]string) (map[string]GroupHealthMetrics, error) {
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

	// 1. Load real-traffic perf_metrics (all models for cache hit rate; optionally model-filtered for fallback).
	var realByGroup map[string]map[int64]counters
	var fallbackByGroup map[string]map[int64]counters
	var topModels map[string]string
	var err error

	if rangeKey == GroupHealthRangeHour && statusBucketSeconds() == 3600 {
		raw := loadRawWindow()
		realByGroup = make(map[string]map[int64]counters)
		fallbackByGroup = make(map[string]map[int64]counters)
		topModels = make(map[string]string)
		modelReqByGroup := make(map[string]map[string]int64)
		for modelName, grpMap := range raw.data {
			for grp, tsMap := range grpMap {
				if _, ok := realByGroup[grp]; !ok {
					realByGroup[grp] = make(map[int64]counters)
				}
				if _, ok := fallbackByGroup[grp]; !ok {
					fallbackByGroup[grp] = make(map[int64]counters)
				}
				if _, ok := modelReqByGroup[grp]; !ok {
					modelReqByGroup[grp] = make(map[string]int64)
				}
				explicitModel := ""
				if probeModels != nil {
					explicitModel = strings.TrimSpace(probeModels[grp])
				}
				for ts, c := range tsMap {
					if ts < windowStart || ts > windowEnd {
						continue
					}
					cur := realByGroup[grp][ts]
					cur.merge(c)
					realByGroup[grp][ts] = cur
					if explicitModel == "" || modelName == explicitModel {
						fb := fallbackByGroup[grp][ts]
						fb.merge(c)
						fallbackByGroup[grp][ts] = fb
					}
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
		realByGroup, err = loadLongRangeGroupBuckets(rangeKey, windowStart, windowEnd)
		if err != nil {
			return nil, err
		}
		fallbackByGroup = realByGroup
	}

	// 2. Load active scheduled probes for the window (cached per range+window, table may not exist in isolated unit tests).
	probesByGroup := loadGroupProbeBuckets(rangeKey, windowStart, windowEnd)

	result := make(map[string]GroupHealthMetrics, len(groups))
	for _, grp := range groups {
		metrics := assembleGroupHealthMetrics(
			grp,
			slots,
			probesByGroup[grp],
			fallbackByGroup[grp],
			realByGroup[grp],
		)
		if topModels != nil {
			metrics.TopModel = topModels[grp]
		}
		result[grp] = metrics
	}
	return result, nil
}

func loadGroupProbeBuckets(rangeKey string, startTs int64, endTs int64) map[string]map[int64]probeCounters {
	if model.DB == nil || !model.DB.Migrator().HasTable(&model.GroupHealthProbe{}) {
		return map[string]map[int64]probeCounters{}
	}

	cacheKey := fmt.Sprintf("probe:%s:%d", rangeKey, startTs)
	now := time.Now()

	groupHealthCacheLock.Lock()
	if entry, ok := groupHealthProbeCache[cacheKey]; ok && now.Before(entry.expiresAt) {
		rows := entry.rows
		groupHealthCacheLock.Unlock()
		return rows
	}
	groupHealthCacheLock.Unlock()

	probeRows, pErr := model.GetGroupHealthProbes(startTs, endTs, nil)
	if pErr != nil {
		common.SysError("group health probes query failed: " + pErr.Error())
		return map[string]map[int64]probeCounters{}
	}

	probesByGroup := make(map[string]map[int64]probeCounters)
	for _, pr := range probeRows {
		if pr.ProbeCount <= 0 {
			continue
		}
		if _, ok := probesByGroup[pr.Group]; !ok {
			probesByGroup[pr.Group] = make(map[int64]probeCounters)
		}
		cur := probesByGroup[pr.Group][pr.BucketTs]
		cur.merge(probeCounters{
			probeCount:     pr.ProbeCount,
			successCount:   pr.SuccessCount,
			totalLatencyMs: pr.TotalLatencyMs,
			ttftSumMs:      pr.TtftSumMs,
			ttftCount:      pr.TtftCount,
			lastProbeAt:    pr.LastProbeAt,
			lastSuccess:    pr.LastSuccess,
			probeModel:     pr.ProbeModel,
		})
		probesByGroup[pr.Group][pr.BucketTs] = cur
	}

	ttl := groupHealthLongCacheTTL
	if rangeKey == GroupHealthRangeHour {
		ttl = groupHealthHourCacheTTL
	}
	groupHealthCacheLock.Lock()
	if len(groupHealthProbeCache) > 32 {
		groupHealthProbeCache = map[string]groupHealthProbeCacheEntry{}
	}
	groupHealthProbeCache[cacheKey] = groupHealthProbeCacheEntry{
		expiresAt: now.Add(ttl),
		rows:      probesByGroup,
	}
	groupHealthCacheLock.Unlock()

	return probesByGroup
}

func loadLongRangeGroupBuckets(rangeKey string, startTs int64, endTs int64) (map[string]map[int64]counters, error) {
	cacheKey := fmt.Sprintf("%s:%d", rangeKey, startTs)
	now := time.Now()

	groupHealthCacheLock.Lock()
	if entry, ok := groupHealthCache[cacheKey]; ok && now.Before(entry.expiresAt) {
		rows := entry.rows
		groupHealthCacheLock.Unlock()
		return rows, nil
	}
	groupHealthCacheLock.Unlock()

	dbRows, err := model.GetPerfMetricsGroupBuckets(startTs, endTs, nil)
	if err != nil {
		return nil, err
	}

	merged := make(map[string]map[int64]counters)
	addRow := func(grp string, ts int64, c counters) {
		if c.requestCount == 0 || ts < startTs || ts > endTs || grp == "" {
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

func assembleGroupHealthMetrics(
	group string,
	slots []bucketSlot,
	probeMap map[int64]probeCounters,
	fallbackMap map[int64]counters,
	realMap map[int64]counters,
) GroupHealthMetrics {
	slotProbes := make([]probeCounters, len(slots))
	slotFallback := make([]counters, len(slots))
	slotReal := make([]counters, len(slots))

	var totalReal counters
	var totalProbes probeCounters
	var lastRealTs int64

	for ts, p := range probeMap {
		if p.probeCount <= 0 {
			continue
		}
		idx := findSlotIndex(slots, ts)
		if idx < 0 {
			continue
		}
		slotProbes[idx].merge(p)
		totalProbes.merge(p)
	}

	for ts, c := range fallbackMap {
		if c.requestCount <= 0 {
			continue
		}
		idx := findSlotIndex(slots, ts)
		if idx < 0 {
			continue
		}
		slotFallback[idx].merge(c)
		if ts > lastRealTs {
			lastRealTs = ts
		}
	}

	for ts, c := range realMap {
		if c.requestCount <= 0 {
			continue
		}
		idx := findSlotIndex(slots, ts)
		if idx < 0 {
			continue
		}
		slotReal[idx].merge(c)
		totalReal.merge(c)
	}

	// Combine effective availability/latency counters across all slots (prefer active probe
	// per slot when present; fall back to historical perf_metrics for earlier pre-probe slots).
	var effectiveTotal counters
	buckets := make([]GroupHealthBucket, len(slots))
	latestBucketIdx := -1

	for i, slot := range slots {
		p := slotProbes[i]
		fb := slotFallback[i]
		realC := slotReal[i]

		if p.probeCount > 0 {
			latestBucketIdx = i
			pc := counters{
				requestCount:   p.probeCount,
				successCount:   p.successCount,
				totalLatencyMs: p.totalLatencyMs,
				ttftSumMs:      p.ttftSumMs,
				ttftCount:      p.ttftCount,
			}
			effectiveTotal.merge(pc)
			sr := availabilityOf(pc)
			buckets[i] = GroupHealthBucket{
				StartTs:      slot.startTs,
				EndTs:        slot.endTs,
				HasData:      true,
				IsProbe:      true,
				Status:       bucketStatusOf(sr),
				SuccessRate:  sr,
				AvgLatency:   avgSeconds(pc.totalLatencyMs, pc.requestCount),
				AvgTtft:      avgSeconds(pc.ttftSumMs, pc.ttftCount),
				AvgTps:       throughputOf(realC),
				CacheHitRate: cacheHitRatePtr(realC),
			}
			continue
		}

		if fb.requestCount > 0 {
			latestBucketIdx = i
			effectiveTotal.merge(fb)
			sr := availabilityOf(fb)
			buckets[i] = GroupHealthBucket{
				StartTs:      slot.startTs,
				EndTs:        slot.endTs,
				HasData:      true,
				IsProbe:      false,
				Status:       bucketStatusOf(sr),
				SuccessRate:  sr,
				AvgLatency:   avgSeconds(fb.totalLatencyMs, fb.requestCount),
				AvgTtft:      avgSeconds(fb.ttftSumMs, fb.ttftCount),
				AvgTps:       throughputOf(fb),
				CacheHitRate: cacheHitRatePtr(realC),
			}
			continue
		}

		buckets[i] = GroupHealthBucket{
			StartTs:      slot.startTs,
			EndTs:        slot.endTs,
			HasData:      false,
			IsProbe:      false,
			Status:       "no_data",
			SuccessRate:  statusNoData,
			CacheHitRate: cacheHitRatePtr(realC),
		}
	}

	if effectiveTotal.requestCount <= 0 {
		return GroupHealthMetrics{
			Group:        group,
			Status:       "no_data",
			HasData:      false,
			HasProbe:     false,
			SuccessRate:  statusNoData,
			CacheHitRate: cacheHitRatePtr(totalReal),
			Buckets:      buckets,
		}
	}

	overallSR := availabilityOf(effectiveTotal)
	hasProbe := totalProbes.probeCount > 0
	status := "healthy"
	if hasProbe {
		// Active probe drives real-time status: fail immediately if latest probe failed
		// or if overall probe success rate dropped below 50%.
		if !totalProbes.lastSuccess {
			status = "error"
		} else if availabilityOf(counters{requestCount: totalProbes.probeCount, successCount: totalProbes.successCount}) < 50 {
			status = "error"
		}
	} else {
		if overallSR < 80 {
			status = "error"
		} else if latestBucketIdx >= 0 && buckets[latestBucketIdx].SuccessRate < 50 {
			status = "error"
		}
	}

	lastActive := lastRealTs
	if totalProbes.lastProbeAt > 0 {
		lastActive = totalProbes.lastProbeAt
	}

	return GroupHealthMetrics{
		Group:        group,
		Status:       status,
		HasData:      true,
		HasProbe:     hasProbe,
		SuccessRate:  overallSR,
		AvgLatency:   avgSeconds(effectiveTotal.totalLatencyMs, effectiveTotal.requestCount),
		AvgTtft:      avgSeconds(effectiveTotal.ttftSumMs, effectiveTotal.ttftCount),
		AvgTps:       throughputOf(totalReal),
		CacheHitRate: cacheHitRatePtr(totalReal),
		LastActiveAt: lastActive,
		ProbeModel:   totalProbes.probeModel,
		Buckets:      buckets,
	}
}

func findSlotIndex(slots []bucketSlot, ts int64) int {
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

// ClearGroupHealthCache clears in-memory caches (intended for tests and post-probe refresh).
func ClearGroupHealthCache() {
	rawCacheLock.Lock()
	rawCache = nil
	rawCacheTime = time.Time{}
	rawCacheLock.Unlock()

	groupHealthCacheLock.Lock()
	groupHealthCache = map[string]groupHealthCacheEntry{}
	groupHealthProbeCache = map[string]groupHealthProbeCacheEntry{}
	groupHealthCacheLock.Unlock()
}
