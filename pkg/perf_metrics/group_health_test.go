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
	require.NoError(t, model.DB.AutoMigrate(&model.PerfMetric{}))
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
	ClearGroupHealthCache()

	groups := []string{"claude-vip", "gpt-bad", "empty-group"}

	// 1. Hour range (24 buckets)
	hourRes, err := getGroupHealthMetricsAt(now, GroupHealthRangeHour, groups)
	require.NoError(t, err)

	claude := hourRes["claude-vip"]
	assert.True(t, claude.HasData)
	assert.Equal(t, "healthy", claude.Status)
	assert.Equal(t, "claude-sonnet-4-5", claude.TopModel)
	assert.Len(t, claude.Buckets, 24)
	assert.InDelta(t, 96.15, claude.SuccessRate, 0.05) // 25/26
	require.NotNil(t, claude.CacheHitRate)
	// (80000 + 16000 + 9000) / (100000 + 20000 + 10000) = 105000 / 130000 = 80.77%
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
	dayRes, err := getGroupHealthMetricsAt(now, GroupHealthRangeDay, []string{"claude-vip"})
	require.NoError(t, err)
	assert.Len(t, dayRes["claude-vip"].Buckets, 30)
	assert.True(t, dayRes["claude-vip"].HasData)
	require.NotNil(t, dayRes["claude-vip"].CacheHitRate)

	// 3. Week range (12 buckets)
	weekRes, err := getGroupHealthMetricsAt(now, GroupHealthRangeWeek, []string{"claude-vip"})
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
