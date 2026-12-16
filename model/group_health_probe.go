package model

import (
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GroupHealthProbe stores hourly aggregated active health probe results per user group.
// Cache hit rates remain sourced from real-traffic perf_metrics so probes never dilute cache stats.
type GroupHealthProbe struct {
	Id              int    `json:"id" gorm:"primaryKey"`
	Group           string `json:"group" gorm:"column:group;size:64;uniqueIndex:idx_ghp_group_bucket,priority:1"`
	BucketTs        int64  `json:"bucket_ts" gorm:"uniqueIndex:idx_ghp_group_bucket,priority:2;index:idx_ghp_bucket_ts"`
	ProbeModel      string `json:"probe_model" gorm:"size:128;default:''"`
	ProbeCount      int64  `json:"probe_count" gorm:"default:0"`
	SuccessCount    int64  `json:"success_count" gorm:"default:0"`
	TotalLatencyMs  int64  `json:"total_latency_ms" gorm:"default:0"`
	TtftSumMs       int64  `json:"ttft_sum_ms" gorm:"default:0"`
	TtftCount       int64  `json:"ttft_count" gorm:"default:0"`
	LastProbeAt     int64  `json:"last_probe_at" gorm:"default:0;index:idx_ghp_last_probe_at"`
	LastSuccess     bool   `json:"last_success" gorm:"default:false"`
	LastError       string `json:"last_error" gorm:"size:255;default:''"`
	LastChannelId   int    `json:"last_channel_id" gorm:"default:0"`
	LastChannelName string `json:"last_channel_name" gorm:"size:128;default:''"`
	LastKind             string `json:"last_kind" gorm:"size:32;default:''"`
	LastLatencyMs        int64  `json:"last_latency_ms" gorm:"default:0"`
	LastTtftMs           int64  `json:"last_ttft_ms" gorm:"default:0"`
	PromptTokens         int64  `json:"prompt_tokens" gorm:"default:0"`
	CompletionTokens     int64  `json:"completion_tokens" gorm:"default:0"`
	TotalQuota           int64  `json:"total_quota" gorm:"default:0"`
	BaseQuota            int64  `json:"base_quota" gorm:"default:0"`
	CostProbeCount       int64  `json:"cost_probe_count" gorm:"default:0"`
	LastPromptTokens     int64  `json:"last_prompt_tokens" gorm:"default:0"`
	LastCompletionTokens int64  `json:"last_completion_tokens" gorm:"default:0"`
	LastQuota            int64  `json:"last_quota" gorm:"default:0"`
	LastBaseQuota        int64  `json:"last_base_quota" gorm:"default:0"`
}

type GroupHealthProbeCostAgg struct {
	Group            string `gorm:"column:group_name"`
	ProbeCount       int64  `gorm:"column:probe_count"`
	SuccessCount     int64  `gorm:"column:success_count"`
	CostProbeCount   int64  `gorm:"column:cost_probe_count"`
	PromptTokens     int64  `gorm:"column:prompt_tokens"`
	CompletionTokens int64  `gorm:"column:completion_tokens"`
	TotalQuota       int64  `gorm:"column:total_quota"`
	BaseQuota        int64  `gorm:"column:base_quota"`
}

func (GroupHealthProbe) TableName() string {
	return "group_health_probes"
}

func UpsertGroupHealthProbe(row *GroupHealthProbe) error {
	if row == nil || row.Group == "" || row.ProbeCount <= 0 {
		return nil
	}
	return DB.Clauses(clause.OnConflict{
		Columns: []clause.Column{
			{Name: "group"},
			{Name: "bucket_ts"},
		},
		DoUpdates: clause.Assignments(map[string]any{
			"probe_model":       row.ProbeModel,
			"probe_count":       gorm.Expr("group_health_probes.probe_count + ?", row.ProbeCount),
			"success_count":     gorm.Expr("group_health_probes.success_count + ?", row.SuccessCount),
			"total_latency_ms":  gorm.Expr("group_health_probes.total_latency_ms + ?", row.TotalLatencyMs),
			"ttft_sum_ms":       gorm.Expr("group_health_probes.ttft_sum_ms + ?", row.TtftSumMs),
			"ttft_count":        gorm.Expr("group_health_probes.ttft_count + ?", row.TtftCount),
			"last_probe_at":     row.LastProbeAt,
			"last_success":      row.LastSuccess,
			"last_error":        row.LastError,
			"last_channel_id":   row.LastChannelId,
			"last_channel_name": row.LastChannelName,
			"last_kind":              row.LastKind,
			"last_latency_ms":        row.LastLatencyMs,
			"last_ttft_ms":           row.LastTtftMs,
			"prompt_tokens":          gorm.Expr("group_health_probes.prompt_tokens + ?", row.PromptTokens),
			"completion_tokens":      gorm.Expr("group_health_probes.completion_tokens + ?", row.CompletionTokens),
			"total_quota":            gorm.Expr("group_health_probes.total_quota + ?", row.TotalQuota),
			"base_quota":             gorm.Expr("group_health_probes.base_quota + ?", row.BaseQuota),
			"cost_probe_count":       gorm.Expr("group_health_probes.cost_probe_count + ?", row.CostProbeCount),
			"last_prompt_tokens":     row.LastPromptTokens,
			"last_completion_tokens": row.LastCompletionTokens,
			"last_quota":             row.LastQuota,
			"last_base_quota":        row.LastBaseQuota,
		}),
	}).Create(row).Error
}

func GetGroupHealthProbes(startTs int64, endTs int64, groups []string) ([]GroupHealthProbe, error) {
	var rows []GroupHealthProbe
	query := DB.Model(&GroupHealthProbe{}).
		Where("bucket_ts >= ? AND bucket_ts <= ?", startTs, endTs)
	if groups != nil {
		if len(groups) == 0 {
			return rows, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	err := query.Order("bucket_ts ASC").Find(&rows).Error
	return rows, err
}

func GetLatestGroupHealthProbeTime() (int64, error) {
	var ts int64
	err := DB.Model(&GroupHealthProbe{}).Select("COALESCE(MAX(last_probe_at), 0)").Scan(&ts).Error
	return ts, err
}

// GetLatestGroupHealthProbePerGroup returns the latest probe record for each group.
func GetLatestGroupHealthProbePerGroup(groups []string) (map[string]GroupHealthProbe, error) {
	result := make(map[string]GroupHealthProbe)
	if DB == nil || !DB.Migrator().HasTable(&GroupHealthProbe{}) {
		return result, nil
	}
	var rows []GroupHealthProbe
	query := DB.Model(&GroupHealthProbe{}).Where("last_probe_at > 0")
	if groups != nil {
		if len(groups) == 0 {
			return result, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	// Limit scan to recent rows ordered newest first and pick the first per group.
	if err := query.Order("last_probe_at DESC").Limit(500).Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, r := range rows {
		if _, exists := result[r.Group]; !exists {
			result[r.Group] = r
		}
	}
	return result, nil
}

// GetRecentGroupHealthProbes returns recent hourly probe records ordered by last_probe_at DESC.
func GetRecentGroupHealthProbes(limit int) ([]GroupHealthProbe, error) {
	if limit <= 0 {
		limit = 30
	}
	if limit > 200 {
		limit = 200
	}
	if DB == nil || !DB.Migrator().HasTable(&GroupHealthProbe{}) {
		return []GroupHealthProbe{}, nil
	}
	var rows []GroupHealthProbe
	err := DB.Model(&GroupHealthProbe{}).
		Where("last_probe_at > 0").
		Order("last_probe_at DESC").
		Limit(limit).
		Find(&rows).Error
	return rows, err
}

// GetGroupHealthProbeCostStats aggregates active probe counts, tokens, and quota
// by group within [startTs, endTs] (using bucket_ts).
func GetGroupHealthProbeCostStats(startTs int64, endTs int64, groups []string) (map[string]GroupHealthProbeCostAgg, error) {
	result := make(map[string]GroupHealthProbeCostAgg)
	if DB == nil || !DB.Migrator().HasTable(&GroupHealthProbe{}) {
		return result, nil
	}
	query := DB.Model(&GroupHealthProbe{}).
		Select(
			commonGroupCol + " AS group_name, " +
				"COALESCE(SUM(probe_count), 0) AS probe_count, " +
				"COALESCE(SUM(success_count), 0) AS success_count, " +
				"COALESCE(SUM(cost_probe_count), 0) AS cost_probe_count, " +
				"COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, " +
				"COALESCE(SUM(completion_tokens), 0) AS completion_tokens, " +
				"COALESCE(SUM(total_quota), 0) AS total_quota, " +
				"COALESCE(SUM(base_quota), 0) AS base_quota",
		).
		Where("bucket_ts >= ? AND bucket_ts <= ?", startTs, endTs)
	if groups != nil {
		if len(groups) == 0 {
			return result, nil
		}
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	var rows []GroupHealthProbeCostAgg
	if err := query.Group(commonGroupCol).Scan(&rows).Error; err != nil {
		return nil, err
	}
	for _, r := range rows {
		result[r.Group] = r
	}
	return result, nil
}

func DeleteGroupHealthProbesBefore(cutoffTs int64) error {
	if cutoffTs <= 0 {
		return nil
	}
	return DB.Where("bucket_ts < ?", cutoffTs).Delete(&GroupHealthProbe{}).Error
}

// GetEnabledChannelCountsByGroup returns the number of distinct enabled channels serving each group.
func GetEnabledChannelCountsByGroup(groups []string) (map[string]int, error) {
	counts := make(map[string]int)
	if len(groups) == 0 {
		return counts, nil
	}
	type row struct {
		GroupName string `gorm:"column:group_name"`
		Cnt       int    `gorm:"column:cnt"`
	}
	var rows []row
	err := DB.Table("abilities").
		Select("abilities."+commonGroupCol+" AS group_name, COUNT(DISTINCT abilities.channel_id) AS cnt").
		Joins("JOIN channels ON channels.id = abilities.channel_id").
		Where("abilities."+commonGroupCol+" IN ? AND abilities.enabled = ? AND channels.status = ?", groups, true, common.ChannelStatusEnabled).
		Group("abilities." + commonGroupCol).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		counts[r.GroupName] = r.Cnt
	}
	return counts, nil
}

// GetEnabledChannelsForGroup returns enabled channels serving (group, modelName)
// ordered by priority DESC, weight DESC. When modelName is empty, returns all
// enabled channels participating in the group.
func GetEnabledChannelsForGroup(group string, modelName string) ([]*Channel, error) {
	if group == "" {
		return nil, nil
	}
	q := DB.Table("abilities").
		Select("abilities.channel_id").
		Joins("JOIN channels ON channels.id = abilities.channel_id").
		Where("abilities."+commonGroupCol+" = ? AND abilities.enabled = ? AND channels.status = ?", group, true, common.ChannelStatusEnabled)
	if modelName != "" {
		q = q.Where("abilities.model = ?", modelName)
	}
	var ids []int
	if err := q.Order("abilities.priority DESC, abilities.weight DESC").Pluck("abilities.channel_id", &ids).Error; err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return nil, nil
	}
	// Preserve priority ordering while deduplicating channel IDs.
	seen := make(map[int]struct{}, len(ids))
	uniq := make([]int, 0, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		uniq = append(uniq, id)
	}
	var channels []*Channel
	if err := DB.Where("id IN ? AND status = ?", uniq, common.ChannelStatusEnabled).Find(&channels).Error; err != nil {
		return nil, err
	}
	byID := make(map[int]*Channel, len(channels))
	for _, ch := range channels {
		byID[ch.Id] = ch
	}
	ordered := make([]*Channel, 0, len(uniq))
	for _, id := range uniq {
		if ch, ok := byID[id]; ok {
			ordered = append(ordered, ch)
		}
	}
	return ordered, nil
}
