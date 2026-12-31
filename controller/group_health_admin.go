package controller

import (
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

const (
	probeEstimatePromptTokens     = 18
	probeEstimateCompletionTokens = 8
)

var groupHealthCostLocation = time.FixedZone("CST", 8*3600)

type groupHealthCostBucket struct {
	ProbeCount       int64   `json:"probe_count"`
	CostProbeCount   int64   `json:"cost_probe_count"`
	PromptTokens     int64   `json:"prompt_tokens"`
	CompletionTokens int64   `json:"completion_tokens"`
	TotalTokens      int64   `json:"total_tokens"`
	TotalQuota       int64   `json:"total_quota"`
	BaseQuota        int64   `json:"base_quota"`
	CostUSD          float64 `json:"cost_usd"`
	BaseCostUSD      float64 `json:"base_cost_usd"`
	// 降智检测部分，已计入上面的 TotalQuota / CostUSD
	CheckCount   int64   `json:"check_count"`
	CheckCostUSD float64 `json:"check_cost_usd"`
}

type groupHealthAdminCostSummary struct {
	UsdToCny                float64               `json:"usd_to_cny"`
	Today                   groupHealthCostBucket `json:"today"`
	Last24h                 groupHealthCostBucket `json:"last_24h"`
	Last7d                  groupHealthCostBucket `json:"last_7d"`
	Last30d                 groupHealthCostBucket `json:"last_30d"`
	EstimatedDailyUSD       float64               `json:"estimated_daily_usd"`
	EstimatedMonthlyUSD     float64               `json:"estimated_monthly_usd"`
	EstimatedDailyBaseUSD   float64               `json:"estimated_daily_base_usd"`
	EstimatedMonthlyBaseUSD float64               `json:"estimated_monthly_base_usd"`
}

func quotaToUSD(q int64) float64 {
	if q <= 0 {
		return 0
	}
	unit := common.QuotaPerUnit
	if unit <= 0 {
		unit = 500000
	}
	return float64(q) / unit
}

// buildCostBucket 合计拨测与降智检测的消耗，两者都只统计 groups 内的分组。
func buildCostBucket(groups []string, probes map[string]model.GroupHealthProbeCostAgg, checks map[string]model.ModelCheckCostAgg) groupHealthCostBucket {
	var b groupHealthCostBucket
	var checkQuota int64
	for _, g := range groups {
		r, check := probes[g], checks[g]
		b.CheckCount += check.Checks
		checkQuota += check.Quota
		b.TotalQuota += check.Quota
		b.BaseQuota += check.BaseQuota
		b.ProbeCount += r.ProbeCount
		b.CostProbeCount += r.CostProbeCount
		b.PromptTokens += r.PromptTokens
		b.CompletionTokens += r.CompletionTokens
		b.TotalQuota += r.TotalQuota
		b.BaseQuota += r.BaseQuota
	}
	b.TotalTokens = b.PromptTokens + b.CompletionTokens
	b.CheckCostUSD = quotaToUSD(checkQuota)
	b.CostUSD = quotaToUSD(b.TotalQuota)
	b.BaseCostUSD = quotaToUSD(b.BaseQuota)
	return b
}

// modelCheckRoundCost 是一个分组检测一轮（组内每个渠道各测一次，鹈鹕全组画一张）的预计费用。
type modelCheckRoundCost struct {
	USD            float64 `json:"usd"`
	BaseUSD        float64 `json:"base_usd"`
	PelicanUSD     float64 `json:"pelican_usd"`
	PelicanBaseUSD float64 `json:"pelican_base_usd"`
}

// estimateModelCheckRound 按各检测项的实测均价乘以渠道数估算；没有记录的检测项按 0 计。
func estimateModelCheckRound(costs []model.ModelCheckCostAgg, group, modelName string, channels int) modelCheckRoundCost {
	var round modelCheckRoundCost
	for _, row := range costs {
		if row.ChannelGroup != group || row.ModelName != modelName || row.Checks == 0 {
			continue
		}
		scale := float64(channels) / float64(row.Checks)
		if row.Kind == model.ModelCheckKindPelican {
			scale = 1 / float64(row.Checks)
		}
		usd, baseUSD := quotaToUSD(row.Quota)*scale, quotaToUSD(row.BaseQuota)*scale
		if row.Kind == model.ModelCheckKindPelican {
			round.PelicanUSD += usd
			round.PelicanBaseUSD += baseUSD
			continue
		}
		round.USD += usd
		round.BaseUSD += baseUSD
	}
	return round
}

// estimateModelSingleProbeBaseUSD estimates the 1x official USD cost of a single minimal
// active chat probe (approx 18 prompt + 8 completion tokens) for the given model.
func estimateModelSingleProbeBaseUSD(modelName string) float64 {
	modelName = strings.TrimSpace(modelName)
	if modelName == "" || imageModelPattern.MatchString(modelName) {
		return 0
	}
	unit := common.QuotaPerUnit
	if unit <= 0 {
		unit = 500000
	}
	if billing_setting.GetBillingMode(modelName) == billing_setting.BillingModeTieredExpr {
		if expr, ok := billing_setting.GetBillingExpr(modelName); ok && strings.TrimSpace(expr) != "" {
			snap := &billingexpr.BillingSnapshot{
				ExprString:   expr,
				ExprHash:     billingexpr.ExprHashString(expr),
				GroupRatio:   1,
				QuotaPerUnit: unit,
			}
			res, err := billingexpr.ComputeTieredQuota(snap, billingexpr.TokenParams{
				P:   probeEstimatePromptTokens,
				C:   probeEstimateCompletionTokens,
				Len: probeEstimatePromptTokens,
			})
			if err == nil && res.ActualQuotaBeforeGroup > 0 {
				v := res.ActualQuotaBeforeGroup / unit
				if !math.IsNaN(v) && !math.IsInf(v, 0) && v > 0 {
					return v
				}
			}
		}
	}
	if price, ok := ratio_setting.GetModelPrice(modelName, false); ok && price > 0 {
		return price
	}
	modelRatio, hasRatio, _ := ratio_setting.GetModelRatio(modelName)
	if !hasRatio || modelRatio <= 0 {
		return 0
	}
	completionRatio := ratio_setting.GetCompletionRatio(modelName)
	if completionRatio <= 0 {
		completionRatio = 1
	}
	baseQuota := (float64(probeEstimatePromptTokens) + float64(probeEstimateCompletionTokens)*completionRatio) * modelRatio
	if baseQuota <= 0 {
		return 0
	}
	return baseQuota / unit
}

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
	LastPromptTokens         int64    `json:"last_prompt_tokens"`
	LastCompletionTokens     int64    `json:"last_completion_tokens"`
	LastCostUSD              float64  `json:"last_cost_usd"`
	LastBaseCostUSD          float64  `json:"last_base_cost_usd"`
	TodayCostUSD             float64  `json:"today_cost_usd"`
	TodayBaseCostUSD         float64  `json:"today_base_cost_usd"`
	TodayTokens              int64    `json:"today_tokens"`
	TodayProbeCount          int64    `json:"today_probe_count"`
	Day24CostUSD             float64  `json:"day24_cost_usd"`
	Day24BaseCostUSD         float64  `json:"day24_base_cost_usd"`
	Day24Tokens              int64    `json:"day24_tokens"`
	Day24ProbeCount          int64    `json:"day24_probe_count"`
	Day24CostProbeCount      int64    `json:"day24_cost_probe_count"`
	Day7CostUSD              float64  `json:"day7_cost_usd"`
	Day7BaseCostUSD          float64  `json:"day7_base_cost_usd"`
	Day7Tokens               int64    `json:"day7_tokens"`
	Day7ProbeCount           int64    `json:"day7_probe_count"`
	Day30CostUSD             float64  `json:"day30_cost_usd"`
	Day30BaseCostUSD         float64  `json:"day30_base_cost_usd"`
	Day30Tokens              int64    `json:"day30_tokens"`
	Day30ProbeCount          int64    `json:"day30_probe_count"`
	AvgProbeCostUSD          float64  `json:"avg_probe_cost_usd"`
	AvgProbeBaseCostUSD      float64  `json:"avg_probe_base_cost_usd"`
	EstimatedSingleProbeUSD  float64  `json:"estimated_single_probe_usd"`
	EstimatedDailyUSD        float64  `json:"estimated_daily_usd"`

	ModelCheck       bool                `json:"model_check"`
	ModelCheckPublic bool                `json:"model_check_public"`
	ModelPelican     bool                `json:"model_pelican"`
	ModelCheckResult groupModelCheckView `json:"model_check_result"`
	ModelCheckRound  modelCheckRoundCost `json:"model_check_round"`
	// 以下费用已计入同时段的 *CostUSD
	TodayCheckCostUSD float64 `json:"today_check_cost_usd"`
	Day24CheckCostUSD float64 `json:"day24_check_cost_usd"`
	Day7CheckCostUSD  float64 `json:"day7_check_cost_usd"`
	Day30CheckCostUSD float64 `json:"day30_check_cost_usd"`
}

type groupHealthAdminRecentProbe struct {
	Group                string  `json:"group"`
	BucketTs             int64   `json:"bucket_ts"`
	ProbeModel           string  `json:"probe_model"`
	ProbeCount           int64   `json:"probe_count"`
	SuccessCount         int64   `json:"success_count"`
	SuccessRate          float64 `json:"success_rate"`
	AvgLatencyMs         int64   `json:"avg_latency_ms"`
	AvgTtftMs            int64   `json:"avg_ttft_ms"`
	LastProbeAt          int64   `json:"last_probe_at"`
	LastSuccess          bool    `json:"last_success"`
	LastError            string  `json:"last_error"`
	LastChannelId        int     `json:"last_channel_id"`
	LastChannelName      string  `json:"last_channel_name"`
	LastKind             string  `json:"last_kind"`
	LastLatencyMs        int64   `json:"last_latency_ms"`
	LastTtftMs           int64   `json:"last_ttft_ms"`
	PromptTokens         int64   `json:"prompt_tokens"`
	CompletionTokens     int64   `json:"completion_tokens"`
	TotalQuota           int64   `json:"total_quota"`
	CostUSD              float64 `json:"cost_usd"`
	BaseCostUSD          float64 `json:"base_cost_usd"`
	LastPromptTokens     int64   `json:"last_prompt_tokens"`
	LastCompletionTokens int64   `json:"last_completion_tokens"`
	LastCostUSD          float64 `json:"last_cost_usd"`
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
	latestChecks, _ := model.GetLatestModelChecks()
	recentChecks, _ := model.GetRecentModelChecks(60)

	now := time.Now()
	nowTs := now.Unix()
	nowBucketTs := nowTs - (nowTs % 3600)
	nowCST := now.In(groupHealthCostLocation)
	todayStartTs := time.Date(nowCST.Year(), nowCST.Month(), nowCST.Day(), 0, 0, 0, 0, groupHealthCostLocation).Unix()
	day24StartTs := nowBucketTs - 23*3600
	day7StartTs := nowBucketTs - 7*24*3600
	day30StartTs := nowBucketTs - 30*24*3600

	todayCostMap, _ := model.GetGroupHealthProbeCostStats(todayStartTs, nowBucketTs, targetGroups)
	day24CostMap, _ := model.GetGroupHealthProbeCostStats(day24StartTs, nowBucketTs, targetGroups)
	day7CostMap, _ := model.GetGroupHealthProbeCostStats(day7StartTs, nowBucketTs, targetGroups)
	day30CostMap, _ := model.GetGroupHealthProbeCostStats(day30StartTs, nowBucketTs, targetGroups)

	todayCheckMap, _ := model.GetModelCheckCostByGroup(todayStartTs)
	day24CheckMap, _ := model.GetModelCheckCostByGroup(day24StartTs)
	day7CheckMap, _ := model.GetModelCheckCostByGroup(day7StartTs)
	day30CheckMap, _ := model.GetModelCheckCostByGroup(day30StartTs)
	checkCostsByKind, _ := model.GetModelCheckCostByKind(day7StartTs)

	probeEnabled := operation_setting.GetGroupHealthSetting().ProbeEnabled
	modelProbeEstimates := make(map[string]float64)
	getModelBaseEstimate := func(m string) float64 {
		m = strings.TrimSpace(m)
		if m == "" {
			return 0
		}
		if v, ok := modelProbeEstimates[m]; ok {
			return v
		}
		v := estimateModelSingleProbeBaseUSD(m)
		modelProbeEstimates[m] = v
		return v
	}

	var estDailyTotalUSD, estDailyBaseTotalUSD float64

	items := make([]groupHealthAdminGroupItem, 0, len(targetGroups))
	for _, g := range targetGroups {
		models := modelsByGroup[g]
		if models == nil {
			models = []string{}
		}
		for _, m := range models {
			getModelBaseEstimate(m)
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
		if effectiveModel != "" {
			getModelBaseEstimate(effectiveModel)
		}

		plat := classifyGroupPlatform(g, usableGroups[g], effectiveModel, models, modelVendorByName)
		ratio, hasRatio := groupRatios[g]
		if !hasRatio {
			ratio = 1
		}

		tAgg := todayCostMap[g]
		d24Agg := day24CostMap[g]
		d7Agg := day7CostMap[g]
		d30Agg := day30CostMap[g]

		var avgProbeUSD, avgProbeBaseUSD float64
		if d7Agg.CostProbeCount > 0 {
			avgProbeUSD = quotaToUSD(d7Agg.TotalQuota) / float64(d7Agg.CostProbeCount)
			avgProbeBaseUSD = quotaToUSD(d7Agg.BaseQuota) / float64(d7Agg.CostProbeCount)
		} else if d30Agg.CostProbeCount > 0 {
			avgProbeUSD = quotaToUSD(d30Agg.TotalQuota) / float64(d30Agg.CostProbeCount)
			avgProbeBaseUSD = quotaToUSD(d30Agg.BaseQuota) / float64(d30Agg.CostProbeCount)
		}

		var estSingleUSD, estSingleBaseUSD, estDailyUSD float64
		if effectiveMode == operation_setting.GroupHealthModeChat {
			if avgProbeUSD > 0 {
				estSingleUSD = avgProbeUSD
				estSingleBaseUSD = avgProbeBaseUSD
			} else {
				estSingleBaseUSD = getModelBaseEstimate(effectiveModel)
				estSingleUSD = estSingleBaseUSD * ratio
			}
			if probeEnabled && effectiveInterval > 0 {
				runsPerDay := 1440.0 / float64(effectiveInterval)
				estDailyUSD = estSingleUSD * runsPerDay
				estDailyTotalUSD += estDailyUSD
				estDailyBaseTotalUSD += estSingleBaseUSD * runsPerDay
			}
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
			TodayCostUSD:             quotaToUSD(tAgg.TotalQuota + todayCheckMap[g].Quota),
			TodayBaseCostUSD:         quotaToUSD(tAgg.BaseQuota + todayCheckMap[g].BaseQuota),
			TodayTokens:              tAgg.PromptTokens + tAgg.CompletionTokens,
			TodayProbeCount:          tAgg.ProbeCount,
			Day24CostUSD:             quotaToUSD(d24Agg.TotalQuota + day24CheckMap[g].Quota),
			Day24BaseCostUSD:         quotaToUSD(d24Agg.BaseQuota + day24CheckMap[g].BaseQuota),
			Day24Tokens:              d24Agg.PromptTokens + d24Agg.CompletionTokens,
			Day24ProbeCount:          d24Agg.ProbeCount,
			Day24CostProbeCount:      d24Agg.CostProbeCount,
			Day7CostUSD:              quotaToUSD(d7Agg.TotalQuota + day7CheckMap[g].Quota),
			Day7BaseCostUSD:          quotaToUSD(d7Agg.BaseQuota + day7CheckMap[g].BaseQuota),
			Day7Tokens:               d7Agg.PromptTokens + d7Agg.CompletionTokens,
			Day7ProbeCount:           d7Agg.ProbeCount,
			Day30CostUSD:             quotaToUSD(d30Agg.TotalQuota + day30CheckMap[g].Quota),
			Day30BaseCostUSD:         quotaToUSD(d30Agg.BaseQuota + day30CheckMap[g].BaseQuota),
			Day30Tokens:              d30Agg.PromptTokens + d30Agg.CompletionTokens,
			Day30ProbeCount:          d30Agg.ProbeCount,
			AvgProbeCostUSD:          avgProbeUSD,
			AvgProbeBaseCostUSD:      avgProbeBaseUSD,
			EstimatedSingleProbeUSD:  estSingleUSD,
			EstimatedDailyUSD:        estDailyUSD,
			ModelCheck:               cfg.ModelCheck,
			ModelCheckPublic:         cfg.ModelCheckPublic,
			ModelPelican:             cfg.ModelPelican,
			TodayCheckCostUSD:        quotaToUSD(todayCheckMap[g].Quota),
			Day24CheckCostUSD:        quotaToUSD(day24CheckMap[g].Quota),
			Day7CheckCostUSD:         quotaToUSD(day7CheckMap[g].Quota),
			Day30CheckCostUSD:        quotaToUSD(day30CheckMap[g].Quota),
			ModelCheckResult:         groupModelCheckView{Status: "none", Checks: []model.ModelCheck{}},
		}
		if cfg.ModelCheck && effectiveModel != "" {
			checkChannels, _ := model.GetEnabledChannelsForGroup(g, effectiveModel)
			item.ModelCheckResult = summarizeGroupModelChecks(g, checkChannels, effectiveModel, latestChecks)
			item.ModelCheckRound = estimateModelCheckRound(checkCostsByKind, g, effectiveModel, len(checkChannels))
			if probeEnabled && effectiveMode == operation_setting.GroupHealthModeChat {
				// 检测跟随拨测触发，实际间隔不会短于拨测间隔
				roundsPerDay := 1440 / float64(max(operation_setting.GetModelCheckIntervalHours()*60, effectiveInterval))
				roundUSD, roundBaseUSD := item.ModelCheckRound.USD, item.ModelCheckRound.BaseUSD
				if cfg.ModelPelican {
					roundUSD += item.ModelCheckRound.PelicanUSD
					roundBaseUSD += item.ModelCheckRound.PelicanBaseUSD
				}
				item.EstimatedDailyUSD += roundUSD * roundsPerDay
				estDailyTotalUSD += roundUSD * roundsPerDay
				estDailyBaseTotalUSD += roundBaseUSD * roundsPerDay
			}
		}

		if lp, ok := latestProbes[g]; ok && lp.LastProbeAt > 0 {
			okVal := lp.LastSuccess
			item.LastProbeAt = lp.LastProbeAt
			item.LastSuccess = &okVal
			item.LastKind = lp.LastKind
			item.LastChannelId = lp.LastChannelId
			item.LastChannelName = lp.LastChannelName
			item.LastError = lp.LastError
			item.LastPromptTokens = lp.LastPromptTokens
			item.LastCompletionTokens = lp.LastCompletionTokens
			item.LastCostUSD = quotaToUSD(lp.LastQuota)
			item.LastBaseCostUSD = quotaToUSD(lp.LastBaseQuota)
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
			Group:                r.Group,
			BucketTs:             r.BucketTs,
			ProbeModel:           r.ProbeModel,
			ProbeCount:           r.ProbeCount,
			SuccessCount:         r.SuccessCount,
			SuccessRate:          rate,
			AvgLatencyMs:         avgLat,
			AvgTtftMs:            avgTtft,
			LastProbeAt:          r.LastProbeAt,
			LastSuccess:          r.LastSuccess,
			LastError:            r.LastError,
			LastChannelId:        r.LastChannelId,
			LastChannelName:      r.LastChannelName,
			LastKind:             r.LastKind,
			LastLatencyMs:        lastLat,
			LastTtftMs:           lastTtft,
			PromptTokens:         r.PromptTokens,
			CompletionTokens:     r.CompletionTokens,
			TotalQuota:           r.TotalQuota,
			CostUSD:              quotaToUSD(r.TotalQuota),
			BaseCostUSD:          quotaToUSD(r.BaseQuota),
			LastPromptTokens:     r.LastPromptTokens,
			LastCompletionTokens: r.LastCompletionTokens,
			LastCostUSD:          quotaToUSD(r.LastQuota),
		})
	}

	costSummary := groupHealthAdminCostSummary{
		UsdToCny:                operation_setting.EffectiveInvoiceTaxQuotaPrice(),
		Today:                   buildCostBucket(targetGroups, todayCostMap, todayCheckMap),
		Last24h:                 buildCostBucket(targetGroups, day24CostMap, day24CheckMap),
		Last7d:                  buildCostBucket(targetGroups, day7CostMap, day7CheckMap),
		Last30d:                 buildCostBucket(targetGroups, day30CostMap, day30CheckMap),
		EstimatedDailyUSD:       estDailyTotalUSD,
		EstimatedMonthlyUSD:     estDailyTotalUSD * 30,
		EstimatedDailyBaseUSD:   estDailyBaseTotalUSD,
		EstimatedMonthlyBaseUSD: estDailyBaseTotalUSD * 30,
	}

	if recentChecks == nil {
		recentChecks = []model.ModelCheck{}
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"model_check_interval_hours": operation_setting.GetModelCheckIntervalHours(),
			"recent_model_checks":        recentChecks,
			"model_check_cost":           gin.H{"day_usd": costSummary.Last24h.CheckCostUSD, "week_usd": costSummary.Last7d.CheckCostUSD},

			"probe_enabled":          probeEnabled,
			"probe_interval_minutes": globalInterval,
			"groups":                 items,
			"recent_probes":          recent,
			"cost_summary":           costSummary,
			"model_probe_estimates":  modelProbeEstimates,
		},
	})
}

type updateGroupHealthAdminConfigRequest struct {
	ProbeEnabled            *bool                                               `json:"probe_enabled"`
	ProbeIntervalMinutes    *int                                                `json:"probe_interval_minutes"`
	ModelCheckIntervalHours *int                                                `json:"model_check_interval_hours"`
	ProbeModels             map[string]string                                   `json:"probe_models"`
	GroupConfigs            map[string]operation_setting.GroupHealthGroupConfig `json:"group_configs"`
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
	if req.ModelCheckIntervalHours != nil {
		updates["group_health_setting.model_check_interval_hours"] = strconv.Itoa(min(max(*req.ModelCheckIntervalHours, 1), 168))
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
			if isDefaultVisible && mode == operation_setting.GroupHealthModeAuto && interval == 0 && !cfg.ModelCheck && !cfg.ModelCheckPublic && !cfg.ModelPelican {
				continue
			}
			entry := operation_setting.GroupHealthGroupConfig{
				IntervalMinutes:  interval,
				ModelCheck:       cfg.ModelCheck,
				ModelCheckPublic: cfg.ModelCheckPublic,
				ModelPelican:     cfg.ModelPelican,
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
