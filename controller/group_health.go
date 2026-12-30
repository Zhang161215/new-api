package controller

import (
	"maps"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

type groupHealthPlatform struct {
	Key   string
	Label string
}

var groupHealthPlatforms = map[string]groupHealthPlatform{
	"anthropic": {Key: "anthropic", Label: "Anthropic"},
	"openai":    {Key: "openai", Label: "OpenAI"},
	"gemini":    {Key: "gemini", Label: "Gemini"},
	"zhipu":     {Key: "zhipu", Label: "智谱GLM"},
	"deepseek":  {Key: "deepseek", Label: "DeepSeek"},
	"moonshot":  {Key: "moonshot", Label: "Moonshot"},
	"xai":       {Key: "xai", Label: "xAI"},
	"qwen":      {Key: "qwen", Label: "通义千问"},
	"azure":     {Key: "azure", Label: "Azure"},
	"minimax":   {Key: "minimax", Label: "MiniMax"},
	"other":     {Key: "other", Label: "其他"},
}

type groupHealthCardResponse struct {
	Group        string                          `json:"group"`
	Name         string                          `json:"name"`
	Description  string                          `json:"description"`
	PlatformKey  string                          `json:"platform_key"`
	Platform     string                          `json:"platform"`
	Ratio        float64                         `json:"ratio"`
	ProbeModel   string                          `json:"probe_model"`
	Models       []string                        `json:"models"`
	Status       string                          `json:"status"`
	HasData      bool                            `json:"has_data"`
	SuccessRate  float64                         `json:"success_rate"`
	AvgLatency   float64                         `json:"avg_latency"`
	AvgTtft      float64                         `json:"avg_ttft"`
	AvgTps       float64                         `json:"avg_tps"`
	CacheHitRate *float64                        `json:"cache_hit_rate"`
	LastActiveAt int64                           `json:"last_active_at"`
	Buckets      []perfmetrics.GroupHealthBucket `json:"buckets"`
	ModelCheck   *groupHealthModelCheck          `json:"model_check,omitempty"`
}

// groupHealthModelCheck 是公开展示的降智检测结论，不含渠道和识别明细。
type groupHealthModelCheck struct {
	Status    string `json:"status"` // ok | abnormal | none
	CheckedAt int64  `json:"checked_at"`
	Running   bool   `json:"running"`
	// History 只在查询单个分组时返回，按小时合并组内各渠道的结论。
	History  []modelCheckHour    `json:"history,omitempty"`
	Drawings []modelCheckDrawing `json:"drawings,omitempty"`
}

type groupHealthSummaryResponse struct {
	Total   int `json:"total"`
	Healthy int `json:"healthy"`
	Error   int `json:"error"`
	NoData  int `json:"no_data"`
}

// GetGroupHealth 返回当前用户可见分组的渠道健康概况（不公开请求数量、逐请求日志或内部渠道信息）。
// 支持 range=hour(默认24小时) | day(近30天) | week(近12周)，可选 group 参数只查单个分组详情。
func GetGroupHealth(c *gin.Context) {
	rangeKey := perfmetrics.NormalizeGroupHealthRange(c.Query("range"))
	filterGroup := strings.TrimSpace(c.Query("group"))

	var userGroup string
	groupRatios := map[string]float64{}
	maps.Copy(groupRatios, ratio_setting.GetGroupRatioCopy())
	if userId, exists := c.Get("id"); exists {
		if user, err := model.GetUserCache(userId.(int)); err == nil {
			userGroup = user.Group
			for g := range groupRatios {
				if ratio, ok := ratio_setting.GetGroupGroupRatio(userGroup, g); ok {
					groupRatios[g] = ratio_setting.ApplyGroupPromotion(g, ratio)
				}
			}
		}
	}

	usableGroups := service.GetUserUsableGroups(userGroup)

	// Build supported models per group from pricing cache (only enabled abilities).
	pricing := model.GetPricing()
	vendors := model.GetVendors()
	vendorNameByID := make(map[int]string, len(vendors))
	for _, v := range vendors {
		vendorNameByID[v.ID] = v.Name
	}

	modelsByGroup := make(map[string][]string)
	modelVendorByName := make(map[string]string)
	allEnabledModels := make([]string, 0, len(pricing))
	for _, item := range pricing {
		allEnabledModels = append(allEnabledModels, item.ModelName)
		if item.VendorID > 0 {
			if vn, ok := vendorNameByID[item.VendorID]; ok && vn != "" {
				modelVendorByName[item.ModelName] = vn
			}
		}
		if modelVendorByName[item.ModelName] == "" && item.OwnerBy != "" {
			modelVendorByName[item.ModelName] = item.OwnerBy
		}
		if common.StringsContains(item.EnableGroup, "all") {
			for g := range usableGroups {
				if g == "auto" {
					continue
				}
				modelsByGroup[g] = append(modelsByGroup[g], item.ModelName)
			}
			continue
		}
		for _, g := range item.EnableGroup {
			if _, ok := usableGroups[g]; ok && g != "auto" {
				modelsByGroup[g] = append(modelsByGroup[g], item.ModelName)
			}
		}
	}
	for g := range modelsByGroup {
		sort.Strings(modelsByGroup[g])
	}

	targetGroups := make([]string, 0, len(usableGroups))
	if filterGroup != "" {
		if filterGroup == "auto" {
			c.JSON(http.StatusNotFound, gin.H{
				"success": false,
				"message": "Group not found",
			})
			return
		}
		if _, ok := usableGroups[filterGroup]; !ok || !operation_setting.IsGroupHealthVisible(filterGroup) {
			c.JSON(http.StatusForbidden, gin.H{
				"success": false,
				"message": "Group is not available",
			})
			return
		}
		targetGroups = append(targetGroups, filterGroup)
	} else {
		for g := range usableGroups {
			if g == "auto" {
				continue
			}
			if !operation_setting.IsGroupHealthVisible(g) {
				continue
			}
			// Only include groups that have a configured ratio or active models so
			// internal/unconfigured placeholders do not clutter the health board.
			if _, hasRatio := groupRatios[g]; !hasRatio && len(modelsByGroup[g]) == 0 {
				continue
			}
			targetGroups = append(targetGroups, g)
		}
		sort.Strings(targetGroups)
	}

	configuredModels := operation_setting.GetGroupHealthProbeModelMap()
	metricsMap, err := perfmetrics.GetGroupHealthMetricsWithProbes(rangeKey, targetGroups, configuredModels)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	// For day/week detail queries, also grab 24h metrics to determine current status
	// and top probe model consistently with the card view.
	var hourMetricsMap map[string]perfmetrics.GroupHealthMetrics
	if rangeKey != perfmetrics.GroupHealthRangeHour && len(targetGroups) > 0 {
		if hm, hmErr := perfmetrics.GetGroupHealthMetricsWithProbes(perfmetrics.GroupHealthRangeHour, targetGroups, configuredModels); hmErr == nil {
			hourMetricsMap = hm
		}
	}

	topModelHints := make(map[string]string, len(targetGroups))
	for _, g := range targetGroups {
		if m, ok := metricsMap[g]; ok && m.TopModel != "" {
			topModelHints[g] = m.TopModel
		} else if hourMetricsMap != nil {
			if hm, ok := hourMetricsMap[g]; ok && hm.TopModel != "" {
				topModelHints[g] = hm.TopModel
			}
		}
	}

	groupConfigs := operation_setting.GetGroupHealthGroupConfigMap()
	var latestChecks []model.ModelCheck
	for _, g := range targetGroups {
		if groupConfigs[g].ModelCheck && groupConfigs[g].ModelCheckPublic {
			latestChecks, _ = model.GetLatestModelChecks()
			break
		}
	}

	cards := make([]groupHealthCardResponse, 0, len(targetGroups))
	summary := groupHealthSummaryResponse{Total: len(targetGroups)}

	for _, g := range targetGroups {
		m := metricsMap[g]
		models := modelsByGroup[g]
		if models == nil {
			models = []string{}
		}

		currentStatus := m.Status
		if hourMetricsMap != nil {
			if hm, ok := hourMetricsMap[g]; ok {
				currentStatus = hm.Status
			}
		}

		probeModel := resolveGroupProbeModel(g, models, configuredModels, topModelHints)
		if configuredModels[g] == "" && m.ProbeModel != "" {
			probeModel = m.ProbeModel
		}

		plat := classifyGroupPlatform(g, usableGroups[g], probeModel, models, modelVendorByName)
		ratio, hasRatio := groupRatios[g]
		if !hasRatio {
			ratio = 1
		}

		switch currentStatus {
		case "healthy":
			summary.Healthy++
		case "error":
			summary.Error++
		default:
			summary.NoData++
		}

		cards = append(cards, groupHealthCardResponse{
			Group:        g,
			Name:         g,
			Description:  strings.TrimSpace(usableGroups[g]),
			PlatformKey:  plat.Key,
			Platform:     plat.Label,
			Ratio:        ratio,
			ProbeModel:   probeModel,
			Models:       models,
			Status:       currentStatus,
			HasData:      m.HasData,
			SuccessRate:  m.SuccessRate,
			AvgLatency:   m.AvgLatency,
			AvgTtft:      m.AvgTtft,
			AvgTps:       m.AvgTps,
			CacheHitRate: m.CacheHitRate,
			LastActiveAt: m.LastActiveAt,
			Buckets:      m.Buckets,
		})
		if cfg := groupConfigs[g]; cfg.ModelCheck && cfg.ModelCheckPublic && probeModel != "" {
			checkChannels, _ := model.GetEnabledChannelsForGroup(g, probeModel)
			view := summarizeGroupModelChecks(checkChannels, probeModel, latestChecks)
			check := &groupHealthModelCheck{Status: view.Status, CheckedAt: view.CheckedAt, Running: view.Running}
			if filterGroup != "" {
				channelIds := make([]int, 0, len(checkChannels))
				for _, ch := range checkChannels {
					channelIds = append(channelIds, ch.Id)
				}
				rows, _ := model.GetModelCheckHistory(channelIds, probeModel, time.Now().Add(-modelCheckHistoryWindow).Unix())
				check.History = mergeModelChecksByHour(rows)
				if cfg.ModelPelican {
					drawings, _ := model.GetModelCheckDrawings(channelIds, probeModel, 6)
					for _, d := range drawings {
						check.Drawings = append(check.Drawings, modelCheckDrawing{CreatedAt: d.CreatedAt, Model: d.ModelName, SVG: d.Detail})
					}
				}
			}
			cards[len(cards)-1].ModelCheck = check
		}
	}

	overallStatus := "no_data"
	if summary.Error > 0 {
		overallStatus = "partial_error"
	} else if summary.Healthy > 0 {
		overallStatus = "healthy"
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"range":                  rangeKey,
			"updated_at":             time.Now().Unix(),
			"probe_enabled":          operation_setting.GetGroupHealthSetting().ProbeEnabled,
			"probe_interval_minutes": operation_setting.GetGroupHealthProbeIntervalMinutes(),
			"overall_status":         overallStatus,
			"summary":                summary,
			"groups":                 cards,
		},
	})
}

func classifyGroupPlatform(groupName, groupDesc, probeModel string, models []string, vendorByModel map[string]string) groupHealthPlatform {
	// 1. Explicit group name / description hints take precedence for dedicated channels.
	if key := detectPlatformFromText(groupName); key != "" {
		return groupHealthPlatforms[key]
	}

	// 2. Dominant platform across supported models (>= 60% majority).
	if len(models) > 0 {
		counts := map[string]int{}
		for _, m := range models {
			k := detectPlatformFromModel(m, vendorByModel[m])
			if k != "" {
				counts[k]++
			}
		}
		bestKey := ""
		bestCount := 0
		for k, cnt := range counts {
			if cnt > bestCount || (cnt == bestCount && k < bestKey) {
				bestKey = k
				bestCount = cnt
			}
		}
		if bestKey != "" && bestCount*10 >= len(models)*6 {
			return groupHealthPlatforms[bestKey]
		}
	}

	// 3. Fallback to description hint or active probe model when models are mixed.
	if key := detectPlatformFromText(groupDesc); key != "" {
		return groupHealthPlatforms[key]
	}
	if probeModel != "" {
		if key := detectPlatformFromModel(probeModel, vendorByModel[probeModel]); key != "" {
			return groupHealthPlatforms[key]
		}
	}
	return groupHealthPlatforms["other"]
}

func detectPlatformFromText(text string) string {
	s := strings.ToLower(strings.TrimSpace(text))
	if s == "" {
		return ""
	}
	switch {
	case strings.Contains(s, "azure"):
		return "azure"
	case strings.Contains(s, "claude") || strings.Contains(s, "anthropic"):
		return "anthropic"
	case strings.Contains(s, "openai") || strings.Contains(s, "gpt") || strings.Contains(s, "codex"):
		return "openai"
	case strings.Contains(s, "gemini") || strings.Contains(s, "vertex") || strings.Contains(s, "google"):
		return "gemini"
	case strings.Contains(s, "deepseek"):
		return "deepseek"
	case strings.Contains(s, "glm") || strings.Contains(s, "zhipu") || strings.Contains(s, "智谱"):
		return "zhipu"
	case strings.Contains(s, "moonshot") || strings.Contains(s, "kimi"):
		return "moonshot"
	case strings.Contains(s, "grok") || strings.Contains(s, "xai"):
		return "xai"
	case strings.Contains(s, "minimax"):
		return "minimax"
	case strings.Contains(s, "qwen") || strings.Contains(s, "通义"):
		return "qwen"
	default:
		return ""
	}
}

func detectPlatformFromModel(modelName, vendorName string) string {
	m := strings.ToLower(strings.TrimSpace(modelName))
	v := strings.ToLower(strings.TrimSpace(vendorName))
	switch {
	case strings.Contains(m, "claude") || strings.Contains(v, "anthropic") || strings.Contains(v, "claude"):
		return "anthropic"
	case strings.Contains(m, "gpt") || strings.Contains(m, "codex") || strings.Contains(m, "dall-e") ||
		strings.Contains(m, "whisper") || strings.Contains(m, "sora") || strings.Contains(m, "tts-") ||
		strings.HasPrefix(m, "o1") || strings.HasPrefix(m, "o3") || strings.HasPrefix(m, "o4") ||
		strings.Contains(m, "text-embedding") || strings.Contains(v, "openai"):
		return "openai"
	case strings.Contains(m, "gemini") || strings.Contains(m, "gemma") || strings.Contains(m, "imagen") ||
		strings.Contains(m, "veo") || strings.Contains(v, "google") || strings.Contains(v, "gemini"):
		return "gemini"
	case strings.Contains(m, "deepseek") || strings.Contains(v, "deepseek"):
		return "deepseek"
	case strings.Contains(m, "glm") || strings.Contains(m, "cogview") || strings.Contains(m, "cogvideo") ||
		strings.Contains(v, "zhipu") || strings.Contains(v, "智谱"):
		return "zhipu"
	case strings.Contains(m, "moonshot") || strings.Contains(m, "kimi") || strings.Contains(v, "moonshot"):
		return "moonshot"
	case strings.Contains(m, "grok") || strings.Contains(v, "xai"):
		return "xai"
	case strings.Contains(m, "minimax") || strings.Contains(m, "abab") || strings.Contains(v, "minimax"):
		return "minimax"
	case strings.Contains(m, "qwen") || strings.Contains(m, "qwq") || strings.Contains(m, "qvq") ||
		strings.Contains(v, "qwen") || strings.Contains(v, "alibaba") || strings.Contains(v, "通义"):
		return "qwen"
	default:
		return ""
	}
}
