package model

import (
	"path/filepath"
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGroupHealthProbeCostUpsertAndStats(t *testing.T) {
	prevDB := DB
	dbPath := filepath.Join(t.TempDir(), "ghp_cost_test.db")
	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&GroupHealthProbe{}))
	DB = db
	defer func() { DB = prevDB }()

	const bucket1 int64 = 1797000000
	const bucket2 int64 = bucket1 + 3600

	// Same hour upsert accumulates tokens, total_quota, base_quota, and cost_probe_count
	require.NoError(t, UpsertGroupHealthProbe(&GroupHealthProbe{
		Group:                "default",
		BucketTs:             bucket1,
		ProbeModel:           "deepseek-v4.1-flash",
		ProbeCount:           1,
		SuccessCount:         1,
		TotalLatencyMs:       500,
		LastProbeAt:          bucket1 + 60,
		LastSuccess:          true,
		LastKind:             "chat",
		PromptTokens:         20,
		CompletionTokens:     8,
		TotalQuota:           15,
		BaseQuota:            50,
		CostProbeCount:       1,
		LastPromptTokens:     20,
		LastCompletionTokens: 8,
		LastQuota:            15,
		LastBaseQuota:        50,
	}))
	require.NoError(t, UpsertGroupHealthProbe(&GroupHealthProbe{
		Group:                "default",
		BucketTs:             bucket1,
		ProbeModel:           "deepseek-v4.1-flash",
		ProbeCount:           1,
		SuccessCount:         1,
		TotalLatencyMs:       600,
		LastProbeAt:          bucket1 + 1860,
		LastSuccess:          true,
		LastKind:             "chat",
		PromptTokens:         18,
		CompletionTokens:     6,
		TotalQuota:           13,
		BaseQuota:            42,
		CostProbeCount:       1,
		LastPromptTokens:     18,
		LastCompletionTokens: 6,
		LastQuota:            13,
		LastBaseQuota:        42,
	}))
	// Free connectivity probe in another group
	require.NoError(t, UpsertGroupHealthProbe(&GroupHealthProbe{
		Group:          "image",
		BucketTs:       bucket2,
		ProbeModel:     "gpt-image-2",
		ProbeCount:     1,
		SuccessCount:   1,
		TotalLatencyMs: 200,
		LastProbeAt:    bucket2 + 100,
		LastSuccess:    true,
		LastKind:       "connectivity",
		CostProbeCount: 0,
	}))

	stats, err := GetGroupHealthProbeCostStats(bucket1, bucket2, []string{"default", "image"})
	require.NoError(t, err)
	require.Equal(t, int64(2), stats["default"].ProbeCount)
	require.Equal(t, int64(2), stats["default"].CostProbeCount)
	require.Equal(t, int64(38), stats["default"].PromptTokens)
	require.Equal(t, int64(14), stats["default"].CompletionTokens)
	require.Equal(t, int64(28), stats["default"].TotalQuota)
	require.Equal(t, int64(92), stats["default"].BaseQuota)

	require.Equal(t, int64(1), stats["image"].ProbeCount)
	require.Equal(t, int64(0), stats["image"].CostProbeCount)
	require.Equal(t, int64(0), stats["image"].TotalQuota)

	// Verify latest row keeps last probe's individual tokens/quota
	latest, err := GetLatestGroupHealthProbePerGroup([]string{"default"})
	require.NoError(t, err)
	require.Equal(t, int64(18), latest["default"].LastPromptTokens)
	require.Equal(t, int64(6), latest["default"].LastCompletionTokens)
	require.Equal(t, int64(13), latest["default"].LastQuota)
	require.Equal(t, int64(28), latest["default"].TotalQuota)
}
