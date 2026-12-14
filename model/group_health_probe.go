package model

import (
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GroupHealthProbe stores hourly aggregated active health probe results per user group.
// Cache hit rates remain sourced from real-traffic perf_metrics so probes never dilute cache stats.
type GroupHealthProbe struct {
	Id             int    `json:"id" gorm:"primaryKey"`
	Group          string `json:"group" gorm:"column:group;size:64;uniqueIndex:idx_ghp_group_bucket,priority:1"`
	BucketTs       int64  `json:"bucket_ts" gorm:"uniqueIndex:idx_ghp_group_bucket,priority:2;index:idx_ghp_bucket_ts"`
	ProbeModel     string `json:"probe_model" gorm:"size:128;default:''"`
	ProbeCount     int64  `json:"-" gorm:"default:0"`
	SuccessCount   int64  `json:"-" gorm:"default:0"`
	TotalLatencyMs int64  `json:"-" gorm:"default:0"`
	TtftSumMs      int64  `json:"-" gorm:"default:0"`
	TtftCount      int64  `json:"-" gorm:"default:0"`
	LastProbeAt    int64  `json:"last_probe_at" gorm:"default:0"`
	LastSuccess    bool   `json:"last_success" gorm:"default:false"`
	LastError      string `json:"-" gorm:"size:255;default:''"`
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
			"probe_model":      row.ProbeModel,
			"probe_count":      gorm.Expr("group_health_probes.probe_count + ?", row.ProbeCount),
			"success_count":    gorm.Expr("group_health_probes.success_count + ?", row.SuccessCount),
			"total_latency_ms": gorm.Expr("group_health_probes.total_latency_ms + ?", row.TotalLatencyMs),
			"ttft_sum_ms":      gorm.Expr("group_health_probes.ttft_sum_ms + ?", row.TtftSumMs),
			"ttft_count":       gorm.Expr("group_health_probes.ttft_count + ?", row.TtftCount),
			"last_probe_at":    row.LastProbeAt,
			"last_success":     row.LastSuccess,
			"last_error":       row.LastError,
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

func DeleteGroupHealthProbesBefore(cutoffTs int64) error {
	if cutoffTs <= 0 {
		return nil
	}
	return DB.Where("bucket_ts < ?", cutoffTs).Delete(&GroupHealthProbe{}).Error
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
