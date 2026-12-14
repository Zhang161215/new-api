package controller

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

const (
	groupProbeTimeout      = 45 * time.Second
	groupProbeImageTimeout = 15 * time.Second
	groupProbeConcurrency  = 4
	groupProbeRetention    = 100 * 24 * time.Hour
	groupProbeUA           = "Mozilla/5.0 (compatible; synai996-health/1.0)"
	groupProbeClaudeCLIUA  = "claude-cli/2.1.316 (external, cli)"
)

var (
	imageModelPattern       = regexp.MustCompile(`(?i)image|banana|dall-e|flux|midjourney|seedream|imagen|^mj[_-]|video|veo|sora|kling|firefly|hailuo|vidu`)
	datedModelSuffixPattern = regexp.MustCompile(`-\d{4,}$`)
	groupHealthProbeRunning atomic.Bool
	groupHealthLastRunMu    sync.Mutex
	groupHealthLastRunAt    time.Time
)

type GroupProbeRunItem struct {
	Group     string `json:"group"`
	Model     string `json:"model"`
	Kind      string `json:"kind"` // chat | image_upstream
	Success   bool   `json:"success"`
	LatencyMs int64  `json:"latency_ms"`
	TtftMs    int64  `json:"ttft_ms"`
	Error     string `json:"error,omitempty"`
}

// StartGroupHealthProbeTask launches the background periodic active probe loop
// for /health monitoring. Interval and per-group models are read dynamically
// from group_health_setting so admin edits take effect without restarting.
func StartGroupHealthProbeTask() {
	go func() {
		// Wait briefly for DB, caches, and routes to settle after startup.
		time.Sleep(15 * time.Second)
		maybeRunStartupGroupProbe()

		ticker := time.NewTicker(1 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			if !operation_setting.GetGroupHealthSetting().ProbeEnabled {
				continue
			}
			interval := time.Duration(operation_setting.GetGroupHealthProbeIntervalMinutes()) * time.Minute
			groupHealthLastRunMu.Lock()
			due := groupHealthLastRunAt.IsZero() || time.Since(groupHealthLastRunAt) >= interval
			groupHealthLastRunMu.Unlock()
			if !due {
				continue
			}
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			_, _ = RunGroupHealthProbeOnce(ctx)
			cancel()
		}
	}()
}

func maybeRunStartupGroupProbe() {
	if !operation_setting.GetGroupHealthSetting().ProbeEnabled {
		return
	}
	interval := time.Duration(operation_setting.GetGroupHealthProbeIntervalMinutes()) * time.Minute
	latestTs, err := model.GetLatestGroupHealthProbeTime()
	if err == nil && latestTs > 0 && time.Since(time.Unix(latestTs, 0)) < interval {
		groupHealthLastRunMu.Lock()
		groupHealthLastRunAt = time.Unix(latestTs, 0)
		groupHealthLastRunMu.Unlock()
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	_, _ = RunGroupHealthProbeOnce(ctx)
}

// TriggerGroupHealthProbe is an admin-only endpoint (POST /api/group-health/probe)
// to immediately run one active probe cycle across all configured user groups.
func TriggerGroupHealthProbe(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Minute)
	defer cancel()

	items, err := RunGroupHealthProbeOnce(ctx)
	if err != nil {
		c.JSON(http.StatusConflict, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	okCount := 0
	for _, it := range items {
		if it.Success {
			okCount++
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"total":   len(items),
			"success": okCount,
			"failed":  len(items) - okCount,
			"items":   items,
		},
	})
}

// RunGroupHealthProbeOnce executes one active probe pass across all user-usable groups.
func RunGroupHealthProbeOnce(ctx context.Context) ([]GroupProbeRunItem, error) {
	if !groupHealthProbeRunning.CompareAndSwap(false, true) {
		return nil, fmt.Errorf("a group health probe is already running")
	}
	defer groupHealthProbeRunning.Store(false)

	testUserID, err := resolveChannelTestUserID(nil)
	if err != nil {
		common.SysError("group health probe skipped: " + err.Error())
		return nil, err
	}

	usableGroups := setting.GetUserUsableGroupsCopy()
	groupRatios := ratio_setting.GetGroupRatioCopy()
	configuredModels := operation_setting.GetGroupHealthProbeModelMap()

	pricing := model.GetPricing()
	modelsByGroup := make(map[string][]string)
	for _, item := range pricing {
		if common.StringsContains(item.EnableGroup, "all") {
			for g := range usableGroups {
				if g != "auto" {
					modelsByGroup[g] = append(modelsByGroup[g], item.ModelName)
				}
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
	for g := range usableGroups {
		if g == "auto" {
			continue
		}
		if _, hasRatio := groupRatios[g]; !hasRatio && len(modelsByGroup[g]) == 0 {
			continue
		}
		targetGroups = append(targetGroups, g)
	}
	sort.Strings(targetGroups)

	// Grab recent 24h top-model hints (from perf_metrics) so unconfigured groups pick active models.
	topModelHints := map[string]string{}
	if hourMetrics, hmErr := perfmetrics.GetGroupHealthMetrics(perfmetrics.GroupHealthRangeHour, targetGroups); hmErr == nil {
		for g, m := range hourMetrics {
			if m.TopModel != "" {
				topModelHints[g] = m.TopModel
			}
		}
	}

	results := make([]GroupProbeRunItem, len(targetGroups))
	sem := make(chan struct{}, groupProbeConcurrency)
	var wg sync.WaitGroup

	for idx, g := range targetGroups {
		wg.Add(1)
		go func(i int, groupName string) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}
			results[i] = probeSingleGroup(ctx, testUserID, groupName, modelsByGroup[groupName], configuredModels, topModelHints)
		}(idx, g)
	}
	wg.Wait()

	groupHealthLastRunMu.Lock()
	groupHealthLastRunAt = time.Now()
	groupHealthLastRunMu.Unlock()

	perfmetrics.ClearGroupHealthCache()
	_ = model.DeleteGroupHealthProbesBefore(time.Now().Add(-groupProbeRetention).Unix())

	okCnt := 0
	for _, r := range results {
		if r.Success {
			okCnt++
		}
	}
	common.SysLog(fmt.Sprintf("group health probe finished: total=%d ok=%d failed=%d", len(results), okCnt, len(results)-okCnt))
	return results, nil
}

func probeSingleGroup(ctx context.Context, testUserID int, groupName string, models []string, configuredModels map[string]string, topModelHints map[string]string) GroupProbeRunItem {
	probeModel := resolveGroupProbeModel(groupName, models, configuredModels, topModelHints)
	now := time.Now()
	bucketTs := now.Unix() - (now.Unix() % 3600)

	// Image/video groups must NEVER generate paid images; use free upstream /balance or /models check.
	if isImageGroup(groupName, models) || imageModelPattern.MatchString(probeModel) {
		item := probeImageGroup(ctx, groupName, probeModel)
		recordGroupProbeRow(groupName, bucketTs, probeModel, item, now.Unix())
		return item
	}

	if probeModel == "" {
		item := GroupProbeRunItem{
			Group:   groupName,
			Model:   "",
			Kind:    "chat",
			Success: false,
			Error:   "no enabled model",
		}
		recordGroupProbeRow(groupName, bucketTs, "", item, now.Unix())
		return item
	}

	channels, err := model.GetEnabledChannelsForGroup(groupName, probeModel)
	if err != nil || len(channels) == 0 {
		item := GroupProbeRunItem{
			Group:   groupName,
			Model:   probeModel,
			Kind:    "chat",
			Success: false,
			Error:   "no available channel",
		}
		recordGroupProbeRow(groupName, bucketTs, probeModel, item, now.Unix())
		return item
	}

	// Try up to 2 attempts (trying a second channel if available on transient failure).
	maxAttempts := 2
	var lastItem GroupProbeRunItem
	for attempt := 0; attempt < maxAttempts; attempt++ {
		ch := channels[attempt%len(channels)]
		item := probeGroupChatOnce(ctx, testUserID, groupName, probeModel, ch)
		lastItem = item
		if item.Success || !isRetryableProbeError(item.Error) {
			break
		}
		if attempt+1 < maxAttempts {
			select {
			case <-ctx.Done():
				break
			case <-time.After(1 * time.Second):
			}
		}
	}

	recordGroupProbeRow(groupName, bucketTs, probeModel, lastItem, now.Unix())
	return lastItem
}

func probeGroupChatOnce(parentCtx context.Context, testUserID int, groupName string, probeModel string, channel *model.Channel) GroupProbeRunItem {
	ctx, cancel := context.WithTimeout(parentCtx, groupProbeTimeout)
	defer cancel()

	lowModel := strings.ToLower(probeModel)
	isClaude := strings.Contains(lowModel, "claude") || channel.Type == constant.ChannelTypeAnthropic
	isSub2 := strings.Contains(channel.GetBaseURL(), ":8080")

	endpointType := string(constant.EndpointTypeOpenAI)
	switch {
	case channel.Type == constant.ChannelTypeAnthropic:
		endpointType = string(constant.EndpointTypeAnthropic)
	case channel.Type == constant.ChannelTypeGemini:
		endpointType = string(constant.EndpointTypeGemini)
	case channel.Type == constant.ChannelTypeCodex || strings.Contains(lowModel, "codex"):
		endpointType = string(constant.EndpointTypeOpenAIResponse)
	}

	opts := channelTestOptions{
		skipConsumeLog: true,
		maxTokens:      8,
	}
	if isClaude && isSub2 {
		opts.maxTokens = 1
		opts.userAgent = groupProbeClaudeCLIUA
	}
	if strings.HasPrefix(lowModel, "gpt-") || strings.HasPrefix(lowModel, "codex") ||
		strings.HasPrefix(lowModel, "o1") || strings.HasPrefix(lowModel, "o3") || strings.HasPrefix(lowModel, "o4") {
		opts.reasoningEffort = "low"
	}

	start := time.Now()
	res := testChannelWithOptions(ctx, channel, testUserID, probeModel, endpointType, true, opts)
	elapsedMs := time.Since(start).Milliseconds()

	if res.localErr != nil || res.newAPIError != nil {
		errMsg := ""
		if res.newAPIError != nil {
			errMsg = res.newAPIError.Error()
		} else if res.localErr != nil {
			errMsg = res.localErr.Error()
		}
		if len(errMsg) > 220 {
			errMsg = errMsg[:220]
		}
		return GroupProbeRunItem{
			Group:     groupName,
			Model:     probeModel,
			Kind:      "chat",
			Success:   false,
			LatencyMs: elapsedMs,
			Error:     errMsg,
		}
	}

	latMs := res.latencyMs
	if latMs <= 0 {
		latMs = elapsedMs
	}
	return GroupProbeRunItem{
		Group:     groupName,
		Model:     probeModel,
		Kind:      "chat",
		Success:   true,
		LatencyMs: latMs,
		TtftMs:    res.ttftMs,
	}
}

func probeImageGroup(parentCtx context.Context, groupName string, probeModel string) GroupProbeRunItem {
	channels, err := model.GetEnabledChannelsForGroup(groupName, "")
	if err != nil || len(channels) == 0 {
		return GroupProbeRunItem{
			Group:   groupName,
			Model:   probeModel,
			Kind:    "image_upstream",
			Success: false,
			Error:   "no available channel",
		}
	}

	client := &http.Client{Timeout: groupProbeImageTimeout}
	var lastErr string
	var lastMs int64

	for _, ch := range channels {
		base := strings.TrimRight(strings.TrimSpace(ch.GetBaseURL()), "/")
		if base == "" {
			continue
		}
		baseV1 := base
		if !strings.HasSuffix(baseV1, "/v1") {
			baseV1 += "/v1"
		}
		key := firstChannelKey(ch.Key)
		if key == "" {
			continue
		}

		// Try free /v1/balance first, fallback to /v1/models on 401/403/404.
		status, ms, reqErr := probeHTTPGet(parentCtx, client, baseV1+"/balance", key)
		lastMs = ms
		if reqErr == nil && status == http.StatusOK {
			return GroupProbeRunItem{
				Group:     groupName,
				Model:     probeModel,
				Kind:      "image_upstream",
				Success:   true,
				LatencyMs: ms,
			}
		}
		if reqErr == nil && (status == http.StatusUnauthorized || status == http.StatusForbidden || status == http.StatusNotFound) {
			status2, ms2, reqErr2 := probeHTTPGet(parentCtx, client, baseV1+"/models", key)
			lastMs = ms2
			if reqErr2 == nil && status2 == http.StatusOK {
				return GroupProbeRunItem{
					Group:     groupName,
					Model:     probeModel,
					Kind:      "image_upstream",
					Success:   true,
					LatencyMs: ms2,
				}
			}
			if reqErr2 != nil {
				lastErr = reqErr2.Error()
			} else {
				lastErr = fmt.Sprintf("models HTTP %d", status2)
			}
			continue
		}
		if reqErr != nil {
			lastErr = reqErr.Error()
		} else {
			lastErr = fmt.Sprintf("balance HTTP %d", status)
		}
	}

	if len(lastErr) > 220 {
		lastErr = lastErr[:220]
	}
	return GroupProbeRunItem{
		Group:     groupName,
		Model:     probeModel,
		Kind:      "image_upstream",
		Success:   false,
		LatencyMs: lastMs,
		Error:     lastErr,
	}
}

func probeHTTPGet(parentCtx context.Context, client *http.Client, url string, apiKey string) (int, int64, error) {
	ctx, cancel := context.WithTimeout(parentCtx, groupProbeImageTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, 0, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("User-Agent", groupProbeUA)
	t0 := time.Now()
	resp, err := client.Do(req)
	ms := time.Since(t0).Milliseconds()
	if err != nil {
		return 0, ms, err
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()
	return resp.StatusCode, ms, nil
}

func firstChannelKey(raw string) string {
	for _, line := range strings.Split(raw, "\n") {
		for _, part := range strings.Split(line, ",") {
			k := strings.TrimSpace(part)
			if k != "" {
				return k
			}
		}
	}
	return ""
}

func recordGroupProbeRow(groupName string, bucketTs int64, probeModel string, item GroupProbeRunItem, nowTs int64) {
	var successCount int64
	if item.Success {
		successCount = 1
	}
	var ttftSum, ttftCount int64
	if item.Success && item.Kind == "chat" && item.TtftMs > 0 {
		ttftSum = item.TtftMs
		ttftCount = 1
	}
	err := model.UpsertGroupHealthProbe(&model.GroupHealthProbe{
		Group:          groupName,
		BucketTs:       bucketTs,
		ProbeModel:     probeModel,
		ProbeCount:     1,
		SuccessCount:   successCount,
		TotalLatencyMs: max(item.LatencyMs, 0),
		TtftSumMs:      ttftSum,
		TtftCount:      ttftCount,
		LastProbeAt:    nowTs,
		LastSuccess:    item.Success,
		LastError:      item.Error,
	})
	if err != nil {
		common.SysError(fmt.Sprintf("failed to save group health probe group=%s: %v", groupName, err))
	}
}

func isImageGroup(groupName string, models []string) bool {
	lowGroup := strings.ToLower(groupName)
	if strings.Contains(groupName, "生图") || strings.Contains(lowGroup, "image") || strings.Contains(lowGroup, "video") {
		return true
	}
	if len(models) == 0 {
		return false
	}
	for _, m := range models {
		if !imageModelPattern.MatchString(m) {
			return false
		}
	}
	return true
}

func resolveGroupProbeModel(groupName string, models []string, configuredModels map[string]string, topModelHints map[string]string) string {
	if explicit := strings.TrimSpace(configuredModels[groupName]); explicit != "" {
		return explicit
	}
	if len(models) == 0 {
		return strings.TrimSpace(topModelHints[groupName])
	}

	candidates := models
	if !isImageGroup(groupName, models) {
		nonImg := make([]string, 0, len(models))
		for _, m := range models {
			if !imageModelPattern.MatchString(m) {
				nonImg = append(nonImg, m)
			}
		}
		if len(nonImg) > 0 {
			candidates = nonImg
		}
	}

	if hint := strings.TrimSpace(topModelHints[groupName]); hint != "" && common.StringsContains(candidates, hint) {
		// Prefer clean alias over dated snapshot when available (e.g. deepseek-v4.1-flash vs deepseek-v4.1-flash-1017).
		if datedModelSuffixPattern.MatchString(hint) {
			base := datedModelSuffixPattern.ReplaceAllString(hint, "")
			if common.StringsContains(candidates, base) {
				return base
			}
		}
		return hint
	}

	// Prefer non-dated base models over dated snapshot names.
	for _, m := range candidates {
		if !datedModelSuffixPattern.MatchString(m) {
			return m
		}
	}
	return candidates[0]
}

func isRetryableProbeError(errMsg string) bool {
	low := strings.ToLower(errMsg)
	if strings.Contains(low, "401") || strings.Contains(low, "403") || strings.Contains(low, "invalid_api_key") ||
		strings.Contains(low, "model_not_found") || strings.Contains(low, "not supported") {
		return false
	}
	return true
}
