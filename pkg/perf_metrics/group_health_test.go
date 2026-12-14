package perfmetrics

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupGroupHealthTestDB(t *testing.T) {
	t.Helper()
	t.Setenv("SQL_DSN", "")
	oldDB, oldPath, oldMaster, oldRedis := model.DB, common.SQLitePath, common.IsMasterNode, common.RedisEnabled
	oldType, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
	common.SQLitePath, common.IsMasterNode, common.RedisEnabled = filepath.Join(t.TempDir(), "group-health.db"), false, false
	hotBuckets.Clear()
	ClearGroupHealthCache()
	t.Cleanup(func() {
		model.DB, common.SQLitePath, common.IsMasterNode, common.RedisEnabled = oldDB, oldPath, oldMaster, oldRedis
		common.SetDatabaseTypes(oldType, oldLogType)
		hotBuckets.Clear()
		ClearGroupHealthCache()
	})
	require.NoError(t, model.InitDB())
	sqlDB, err := model.DB.DB()
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })
	require.NoError(t, model.DB.AutoMigrate(&model.PerfMetric{}, &model.GroupHealthProbe{}))
}

func TestGroupHealthActiveProbeAndModelOverride(t *testing.T) {
	setupGroupHealthTestDB(t)

	now := time.Now()
	curHour := now.Unix() - now.Unix()%3600

	// Historical perf_metrics for "default": broken snapshot model failed 9/9, real model succeeded 2/2.
	require.NoError(t, model.UpsertPerfMetric(&model.PerfMetric{
		ModelName:      "deepseek-v4.1-flash-1017",
		Group:          "default",
		BucketTs:       curHour - 3600,
		RequestCount:   9,
		SuccessCount:   0,
		TotalLatencyMs: 60000,
	}))
	require.NoError(t, model.UpsertPerfMetric(&model.PerfMetric{
		ModelName:      "deepseek-v4.1-flash",
		Group:          "default",
		BucketTs:       curHour - 3600,
		RequestCount:   2,
		SuccessCount:   2,
		TotalLatencyMs: 8000,
		TtftSumMs:      2000,
		TtftCount:      2,
		PromptTokens:   20000,
		CacheTokens:    12000,
	}))

	// Active probes: current hour probed "default" (deepseek-v4.1-flash) & idle "Grok" (no user traffic at all).
	require.NoError(t, model.UpsertGroupHealthProbe(&model.GroupHealthProbe{
		Group:          "default",
		BucketTs:       curHour,
		ProbeModel:     "deepseek-v4.1-flash",
		ProbeCount:     1,
		SuccessCount:   1,
		TotalLatencyMs: 2400,
		TtftSumMs:      900,
		TtftCount:      1,
		LastProbeAt:    now.Unix() - 30,
		LastSuccess:    true,
	}))
	require.NoError(t, model.UpsertGroupHealthProbe(&model.GroupHealthProbe{
		Group:          "Grok",
		BucketTs:       curHour,
		ProbeModel:     "grok-4.5",
		ProbeCount:     1,
		SuccessCount:   1,
		TotalLatencyMs: 4200,
		TtftSumMs:      1500,
		TtftCount:      1,
		LastProbeAt:    now.Unix() - 20,
		LastSuccess:    true,
	}))

	res, err := getGroupHealthMetricsAt(now, GroupHealthRangeHour, []string{"default", "Grok"}, map[string]string{
		"default": "deepseek-v4.1-flash",
	})
	require.NoError(t, err)

	ds := res["default"]
	assert.True(t, ds.HasData)
	assert.True(t, ds.HasProbe)
	assert.Equal(t, "healthy", ds.Status)
	assert.Equal(t, 100.0, ds.SuccessRate) // Broken deepseek-v4.1-flash-1017 excluded!
	require.NotNil(t, ds.CacheHitRate)
	assert.InDelta(t, 60.0, *ds.CacheHitRate, 0.05) // Preserved from real traffic, undiluted by probe!
	assert.True(t, ds.Buckets[23].IsProbe)
	assert.Equal(t, "healthy", ds.Buckets[23].Status)

	grok := res["Grok"]
	assert.True(t, grok.HasData)
	assert.True(t, grok.HasProbe)
	assert.Equal(t, "healthy", grok.Status)
	assert.Equal(t, 100.0, grok.SuccessRate)
	assert.Equal(t, 1.5, grok.AvgTtft)
	assert.Nil(t, grok.CacheHitRate) // No real user traffic -> nil instead of fake 0%
	assert.True(t, grok.Buckets[23].IsProbe)
}

func TestGroupHealthRangesAndCacheHitRate(t *testing.T) {
	setupGroupHealthTestDB(t)

	now := time.Now()
	curHour := now.Unix() - now.Unix()%3600

	// Seed historical metrics:
	// 1. "claude-vip": healthy, has cache tokens (80% hit rate) across recent hours & 5 days ago & 3 weeks ago.
	// 2. "gpt-bad": failing in recent hours (30% success rate), no prompt tokens recorded -> nil cache hit rate.
	rows := []model.PerfMetric{
		{
			ModelName:      "claude-sonnet-4-5",
			Group:          "claude-vip",
			BucketTs:       curHour - 2*3600,
			RequestCount:   20,
			SuccessCount:   19,
			TotalLatencyMs: 120000,
			TtftSumMs:      24000,
			TtftCount:      20,
			OutputTokens:   10000,
			GenerationMs:   100000,
			PromptTokens:   100000,
			CacheTokens:    80000,
		},
		{
			ModelName:      "claude-opus-4-1",
			Group:          "claude-vip",
			BucketTs:       curHour - 3600,
			RequestCount:   5,
			SuccessCount:   5,
			TotalLatencyMs: 40000,
			TtftSumMs:      10000,
			TtftCount:      5,
			PromptTokens:   20000,
			CacheTokens:    16000,
		},
		{
			ModelName:      "claude-sonnet-4-5",
			Group:          "claude-vip",
			BucketTs:       curHour - 5*24*3600,
			RequestCount:   10,
			SuccessCount:   10,
			TotalLatencyMs: 50000,
			PromptTokens:   50000,
			CacheTokens:    25000,
		},
		{
			ModelName:      "claude-sonnet-4-5",
			Group:          "claude-vip",
			BucketTs:       curHour - 21*24*3600,
			RequestCount:   10,
			SuccessCount:   9,
			TotalLatencyMs: 60000,
			PromptTokens:   40000,
			CacheTokens:    10000,
		},
		{
			ModelName:      "gpt-4.1",
			Group:          "gpt-bad",
			BucketTs:       curHour - 3600,
			RequestCount:   10,
			SuccessCount:   3,
			TotalLatencyMs: 90000,
		},
	}
	for i := range rows {
		require.NoError(t, model.UpsertPerfMetric(&rows[i]))
	}

	// Also record a live hot-bucket sample with cache tokens via RecordRelayResult.
	info := &relaycommon.RelayInfo{
		OriginModelName:         "claude-sonnet-4-5",
		UsingGroup:              "claude-vip",
		StartTime:               now.Add(-2 * time.Second),
		FirstResponseTime:       now.Add(-1500 * time.Millisecond),
		IsStream:                true,
		PerformanceOutputTokens: 100,
		PerformancePromptTokens: 10000,
		PerformanceCacheTokens:  9000,
	}
	info.SetFirstResponseTime()
	RecordRelayResult(context.Background(), info, nil)

	// Non-streaming request must still count toward requests/success, but MUST NOT dilute cache hit rate.
	nonStreamInfo := &relaycommon.RelayInfo{
		OriginModelName:         "claude-sonnet-4-5",
		UsingGroup:              "claude-vip",
		StartTime:               now.Add(-1 * time.Second),
		IsStream:                false,
		PerformanceOutputTokens: 50,
		PerformancePromptTokens: 50000,
		PerformanceCacheTokens:  0,
	}
	RecordRelayResult(context.Background(), nonStreamInfo, nil)
	ClearGroupHealthCache()

	groups := []string{"claude-vip", "gpt-bad", "empty-group"}

	// 1. Hour range (24 buckets)
	hourRes, err := getGroupHealthMetricsAt(now, GroupHealthRangeHour, groups, nil)
	require.NoError(t, err)

	claude := hourRes["claude-vip"]
	assert.True(t, claude.HasData)
	assert.Equal(t, "healthy", claude.Status)
	assert.Equal(t, "claude-sonnet-4-5", claude.TopModel)
	assert.Len(t, claude.Buckets, 24)
	assert.InDelta(t, 96.30, claude.SuccessRate, 0.05) // 26/27 (including non-stream success)
	require.NotNil(t, claude.CacheHitRate)
	// Non-stream 50000/0 excluded: (80000 + 16000 + 9000) / (100000 + 20000 + 10000) = 105000 / 130000 = 80.77%
	assert.InDelta(t, 80.77, *claude.CacheHitRate, 0.05)
	assert.Equal(t, "healthy", claude.Buckets[23].Status)

	gptBad := hourRes["gpt-bad"]
	assert.True(t, gptBad.HasData)
	assert.Equal(t, "error", gptBad.Status)
	assert.Equal(t, 30.0, gptBad.SuccessRate)
	assert.Nil(t, gptBad.CacheHitRate) // No prompt tokens -> nil instead of fake 0%

	empty := hourRes["empty-group"]
	assert.False(t, empty.HasData)
	assert.Equal(t, "no_data", empty.Status)
	assert.Len(t, empty.Buckets, 24)

	// Privacy check: JSON output must not contain raw request/success/token counts.
	rawJSON, err := json.Marshal(claude)
	require.NoError(t, err)
	assert.NotContains(t, string(rawJSON), "request_count")
	assert.NotContains(t, string(rawJSON), "success_count")
	assert.NotContains(t, string(rawJSON), "prompt_tokens")

	// 2. Day range (30 buckets)
	dayRes, err := getGroupHealthMetricsAt(now, GroupHealthRangeDay, []string{"claude-vip"}, nil)
	require.NoError(t, err)
	assert.Len(t, dayRes["claude-vip"].Buckets, 30)
	assert.True(t, dayRes["claude-vip"].HasData)
	require.NotNil(t, dayRes["claude-vip"].CacheHitRate)

	// 3. Week range (12 buckets)
	weekRes, err := getGroupHealthMetricsAt(now, GroupHealthRangeWeek, []string{"claude-vip"}, nil)
	require.NoError(t, err)
	assert.Len(t, weekRes["claude-vip"].Buckets, 12)
	assert.True(t, weekRes["claude-vip"].HasData)
	require.NotNil(t, weekRes["claude-vip"].CacheHitRate)

	// 4. FlushAll persists hot prompt/cache tokens into DB without losing them.
	FlushAll()
	var persisted model.PerfMetric
	require.NoError(t, model.DB.Where("model_name = ? AND bucket_ts = ?", "claude-sonnet-4-5", curHour).First(&persisted).Error)
	assert.Equal(t, int64(10000), persisted.PromptTokens)
	assert.Equal(t, int64(9000), persisted.CacheTokens)
}
