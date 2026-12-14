package controller

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

type groupHealthAdminGroupItem struct {
	Group                    string   `json:"group"`
	Description              string   `json:"description"`
	PlatformKey              string   `json:"platform_key"`
	Platform                 string   `json:"platform"`
	Ratio                    float64  `json:"ratio"`
	EnabledChannels          int      `json:"enabled_channels"`
	Models                   []string `json:"models"`
	IsImageGroup             bool     `json:"is_image_group"`
	Visible                  bool     `json:"visible"`
	Mode                     string   `json:"mode"`
	EffectiveMode            string   `json:"effective_mode"`
	ConfiguredModel          string   `json:"configured_model"`
	EffectiveModel           string   `json:"effective_model"`
	IntervalMinutes          int      `json:"interval_minutes"`
	EffectiveIntervalMinutes int      `json:"effective_interval_minutes"`
	LastProbeAt              int64    `json:"last_probe_at"`
	LastSuccess              *bool    `json:"last_success"`
	LastKind                 string   `json:"last_kind"`
	LastLatencyMs            int64    `json:"last_latency_ms"`
	LastTtftMs               int64    `json:"last_ttft_ms"`
	LastChannelId            int      `json:"last_channel_id"`
	LastChannelName          string   `json:"last_channel_name"`
	LastError                string   `json:"last_error"`
	HourProbeCount           int64    `json:"hour_probe_count"`
	HourSuccessCount         int64    `json:"hour_success_count"`
}

type groupHealthAdminRecentProbe struct {
	Group           string  `json:"group"`
	BucketTs        int64   `json:"bucket_ts"`
	ProbeModel      string  `json:"probe_model"`
	ProbeCount      int64   `json:"probe_count"`
	SuccessCount    int64   `json:"success_count"`
	SuccessRate     float64 `json:"success_rate"`
	AvgLatencyMs    int64   `json:"avg_latency_ms"`
	AvgTtftMs       int64   `json:"avg_ttft_ms"`
	LastProbeAt     int64   `json:"last_probe_at"`
	LastSuccess     bool    `json:"last_success"`
	LastError       string  `json:"last_error"`
	LastChannelId   int     `json:"last_channel_id"`
	LastChannelName string  `json:"last_channel_name"`
	LastKind        string  `json:"last_kind"`
	LastLatencyMs   int64   `json:"last_latency_ms"`
	LastTtftMs      int64   `json:"last_ttft_ms"`
}

// GetGroupHealthAdminConfig returns full per-group monitoring configuration,
// enabled channel counts, latest probe diagnostics, and recent probe history (Admin only).
func GetGroupHealthAdminConfig(c *gin.Context) {
	targetGroups, modelsByGroup, usableGroups := collectHealthManageableGroups()
	groupRatios := ratio_setting.GetGroupRatioCopy()
	configuredModels := operation_setting.GetGroupHealthProbeModelMap()
	groupConfigs := operation_setting.GetGroupHealthGroupConfigMap()
	globalInterval := operation_setting.GetGroupHealthProbeIntervalMinutes()

	pricing := model.GetPricing()
	vendors := model.GetVendors()
	vendorNameByID := make(map[int]string, len(vendors))
	for _, v := range vendors {
		vendorNameByID[v.ID] = v.Name
	}
	modelVendorByName := make(map[string]string, len(pricing))
	for _, item := range pricing {
		if item.VendorID > 0 {
			if vn, ok := vendorNameByID[item.VendorID]; ok && vn != "" {
				modelVendorByName[item.ModelName] = vn
			}
		}
		if modelVendorByName[item.ModelName] == "" && item.OwnerBy != "" {
			modelVendorByName[item.ModelName] = item.OwnerBy
		}
	}

	topModelHints := map[string]string{}
	if hourMetrics, hmErr := perfmetrics.GetGroupHealthMetrics(perfmetrics.GroupHealthRangeHour, targetGroups); hmErr == nil {
		for g, m := range hourMetrics {
			if m.TopModel != "" {
				topModelHints[g] = m.TopModel
			}
		}
	}

	channelCounts, _ := model.GetEnabledChannelCountsByGroup(targetGroups)
	latestProbes, _ := model.GetLatestGroupHealthProbePerGroup(targetGroups)
	recentRows, _ := model.GetRecentGroupHealthProbes(40)

	nowBucketTs := time.Now().Unix() - (time.Now().Unix() % 3600)

	items := make([]groupHealthAdminGroupItem, 0, len(targetGroups))
	for _, g := range targetGroups {
		models := modelsByGroup[g]
		if models == nil {
			models = []string{}
		}
		cfg := groupConfigs[g]
		visible := true
		if cfg.Visible != nil {
			visible = *cfg.Visible
		}
		mode := operation_setting.NormalizeGroupHealthMode(cfg.Mode)
		effectiveModel := resolveGroupProbeModel(g, models, configuredModels, topModelHints)
		effectiveMode := resolveEffectiveProbeMode(g, models, effectiveModel, mode)
		effectiveInterval := globalInterval
		if cfg.IntervalMinutes >= 5 {
			effectiveInterval = cfg.IntervalMinutes
		}

		plat := classifyGroupPlatform(g, usableGroups[g], effectiveModel, models, modelVendorByName)
		ratio, hasRatio := groupRatios[g]
		if !hasRatio {
			ratio = 1
		}

		item := groupHealthAdminGroupItem{
			Group:                    g,
			Description:              strings.TrimSpace(usableGroups[g]),
			PlatformKey:              plat.Key,
			Platform:                 plat.Label,
			Ratio:                    ratio,
			EnabledChannels:          channelCounts[g],
			Models:                   models,
			IsImageGroup:             isImageGroup(g, models),
			Visible:                  visible,
			Mode:                     mode,
			EffectiveMode:            effectiveMode,
			ConfiguredModel:          configuredModels[g],
			EffectiveModel:           effectiveModel,
			IntervalMinutes:          cfg.IntervalMinutes,
			EffectiveIntervalMinutes: effectiveInterval,
		}

		if lp, ok := latestProbes[g]; ok && lp.LastProbeAt > 0 {
			okVal := lp.LastSuccess
			item.LastProbeAt = lp.LastProbeAt
			item.LastSuccess = &okVal
			item.LastKind = lp.LastKind
			item.LastChannelId = lp.LastChannelId
			item.LastChannelName = lp.LastChannelName
			item.LastError = lp.LastError
			if lp.LastLatencyMs > 0 {
				item.LastLatencyMs = lp.LastLatencyMs
			} else if lp.ProbeCount > 0 {
				item.LastLatencyMs = lp.TotalLatencyMs / lp.ProbeCount
			}
			if lp.LastSuccess {
				if lp.LastTtftMs > 0 {
					item.LastTtftMs = lp.LastTtftMs
				} else if lp.TtftCount > 0 {
					item.LastTtftMs = lp.TtftSumMs / lp.TtftCount
				}
			}
			if lp.BucketTs == nowBucketTs {
				item.HourProbeCount = lp.ProbeCount
				item.HourSuccessCount = lp.SuccessCount
			}
		}

		items = append(items, item)
	}

	recent := make([]groupHealthAdminRecentProbe, 0, len(recentRows))
	for _, r := range recentRows {
		var avgLat, avgTtft int64
		if r.ProbeCount > 0 {
			avgLat = r.TotalLatencyMs / r.ProbeCount
		}
		if r.TtftCount > 0 {
			avgTtft = r.TtftSumMs / r.TtftCount
		}
		var rate float64
		if r.ProbeCount > 0 {
			rate = float64(r.SuccessCount) * 100.0 / float64(r.ProbeCount)
		}
		lastLat := r.LastLatencyMs
		if lastLat <= 0 {
			lastLat = avgLat
		}
		var lastTtft int64
		if r.LastSuccess {
			lastTtft = r.LastTtftMs
			if lastTtft <= 0 {
				lastTtft = avgTtft
			}
		}
		recent = append(recent, groupHealthAdminRecentProbe{
			Group:           r.Group,
			BucketTs:        r.BucketTs,
			ProbeModel:      r.ProbeModel,
			ProbeCount:      r.ProbeCount,
			SuccessCount:    r.SuccessCount,
			SuccessRate:     rate,
			AvgLatencyMs:    avgLat,
			AvgTtftMs:       avgTtft,
			LastProbeAt:     r.LastProbeAt,
			LastSuccess:     r.LastSuccess,
			LastError:       r.LastError,
			LastChannelId:   r.LastChannelId,
			LastChannelName: r.LastChannelName,
			LastKind:        r.LastKind,
			LastLatencyMs:   lastLat,
			LastTtftMs:      lastTtft,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"probe_enabled":          operation_setting.GetGroupHealthSetting().ProbeEnabled,
			"probe_interval_minutes": globalInterval,
			"groups":                 items,
			"recent_probes":          recent,
		},
	})
}

type updateGroupHealthAdminConfigRequest struct {
	ProbeEnabled         *bool                                            `json:"probe_enabled"`
	ProbeIntervalMinutes *int                                             `json:"probe_interval_minutes"`
	ProbeModels          map[string]string                                `json:"probe_models"`
	GroupConfigs         map[string]operation_setting.GroupHealthGroupConfig `json:"group_configs"`
}

// UpdateGroupHealthAdminConfig atomically updates global & per-group monitoring settings.
func UpdateGroupHealthAdminConfig(c *gin.Context) {
	var req updateGroupHealthAdminConfigRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "Invalid request payload: " + err.Error(),
		})
		return
	}

	updates := make(map[string]string)

	if req.ProbeEnabled != nil {
		updates["group_health_setting.probe_enabled"] = strconv.FormatBool(*req.ProbeEnabled)
	}
	if req.ProbeIntervalMinutes != nil {
		interval := *req.ProbeIntervalMinutes
		if interval < 5 {
			interval = 5
		} else if interval > 1440 {
			interval = 1440
		}
		updates["group_health_setting.probe_interval_minutes"] = strconv.Itoa(interval)
	}
	if req.ProbeModels != nil {
		cleaned := make(map[string]string, len(req.ProbeModels))
		for k, v := range req.ProbeModels {
			k = strings.TrimSpace(k)
			v = strings.TrimSpace(v)
			if k != "" && v != "" {
				cleaned[k] = v
			}
		}
		raw, err := json.Marshal(cleaned)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
			return
		}
		updates["group_health_setting.probe_models"] = string(raw)
	}
	if req.GroupConfigs != nil {
		cleaned := make(map[string]operation_setting.GroupHealthGroupConfig, len(req.GroupConfigs))
		for k, cfg := range req.GroupConfigs {
			k = strings.TrimSpace(k)
			if k == "" {
				continue
			}
			mode := operation_setting.NormalizeGroupHealthMode(cfg.Mode)
			interval := cfg.IntervalMinutes
			if interval < 0 {
				interval = 0
			} else if interval > 0 && interval < 5 {
				interval = 5
			} else if interval > 1440 {
				interval = 1440
			}
			isDefaultVisible := cfg.Visible == nil || *cfg.Visible
			// Omit completely default entries to keep the option JSON compact.
			if isDefaultVisible && mode == operation_setting.GroupHealthModeAuto && interval == 0 {
				continue
			}
			entry := operation_setting.GroupHealthGroupConfig{
				IntervalMinutes: interval,
			}
			if !isDefaultVisible {
				f := false
				entry.Visible = &f
			}
			if mode != operation_setting.GroupHealthModeAuto {
				entry.Mode = mode
			}
			cleaned[k] = entry
		}
		raw, err := json.Marshal(cleaned)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
			return
		}
		updates["group_health_setting.group_configs"] = string(raw)
	}

	for key, val := range updates {
		if err := model.UpdateOption(key, val); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"success": false,
				"message": err.Error(),
			})
			return
		}
		recordManageAudit(c, "option.update", map[string]any{"key": key})
	}

	perfmetrics.ClearGroupHealthCache()
	GetGroupHealthAdminConfig(c)
}
