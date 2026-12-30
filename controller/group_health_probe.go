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
	imageModelPattern         = regexp.MustCompile(`(?i)image|banana|dall-e|flux|midjourney|seedream|imagen|^mj[_-]|video|veo|sora|kling|firefly|hailuo|vidu`)
	datedModelSuffixPattern   = regexp.MustCompile(`-\d{4,}$`)
	groupHealthProbeRunning   atomic.Bool
	groupHealthGroupInFlight  sync.Map // groupName -> bool
	groupHealthLastRunMu      sync.Mutex
	groupHealthLastRunByGroup = map[string]time.Time{}
)

type GroupProbeRunItem struct {
	Group            string  `json:"group"`
	Model            string  `json:"model"`
	Kind             string  `json:"kind"` // chat | connectivity | image_upstream | skipped
	Success          bool    `json:"success"`
	Skipped          bool    `json:"skipped,omitempty"`
	LatencyMs        int64   `json:"latency_ms"`
	TtftMs           int64   `json:"ttft_ms"`
	PromptTokens     int64   `json:"prompt_tokens,omitempty"`
	CompletionTokens int64   `json:"completion_tokens,omitempty"`
	Quota            int64   `json:"quota,omitempty"`
	BaseQuota        int64   `json:"base_quota,omitempty"`
	CostUSD          float64 `json:"cost_usd,omitempty"`
	ChannelId        int     `json:"channel_id,omitempty"`
	ChannelName      string  `json:"channel_name,omitempty"`
	Error            string  `json:"error,omitempty"`
	ProbedAt         int64   `json:"probed_at,omitempty"`
}

// StartGroupHealthProbeTask launches the background periodic active probe loop
// for /health monitoring. Interval, per-group modes, and models are read dynamically
// from group_health_setting so admin edits take effect immediately without restarting.
func StartGroupHealthProbeTask() {
	go func() {
		// Wait briefly for DB, caches, and routes to settle after startup.
		time.Sleep(15 * time.Second)
		hydrateGroupProbeLastRuns()
		runDueGroupHealthProbes()

		ticker := time.NewTicker(1 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			runDueGroupHealthProbes()
		}
	}()
}

func hydrateGroupProbeLastRuns() {
	latestMap, err := model.GetLatestGroupHealthProbePerGroup(nil)
	if err != nil {
		return
	}
	groupHealthLastRunMu.Lock()
	defer groupHealthLastRunMu.Unlock()
	for g, row := range latestMap {
		if row.LastProbeAt > 0 {
			groupHealthLastRunByGroup[g] = time.Unix(row.LastProbeAt, 0)
		}
	}
}

func runDueGroupHealthProbes() {
	if !operation_setting.GetGroupHealthSetting().ProbeEnabled {
		return
	}
	targetGroups, _, _ := collectHealthManageableGroups()
	if len(targetGroups) == 0 {
		return
	}
	now := time.Now()
	dueGroups := make([]string, 0, len(targetGroups))

	groupHealthLastRunMu.Lock()
	for _, g := range targetGroups {
		if operation_setting.GetGroupHealthMode(g) == operation_setting.GroupHealthModePassive {
			continue
		}
		interval := time.Duration(operation_setting.GetGroupHealthEffectiveIntervalMinutes(g)) * time.Minute
		lastRun, ok := groupHealthLastRunByGroup[g]
		if !ok || now.Sub(lastRun) >= interval {
			dueGroups = append(dueGroups, g)
		}
	}
	groupHealthLastRunMu.Unlock()

	if len(dueGroups) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	_, _ = RunGroupHealthProbeForGroups(ctx, dueGroups, false)
}

type triggerGroupHealthProbeRequest struct {
	Group string `json:"group"`
}

// TriggerGroupHealthProbe is an admin-only endpoint (POST /api/group-health/probe)
// to immediately run an active probe across all groups, or a single specified group.
func TriggerGroupHealthProbe(c *gin.Context) {
	targetGroup := strings.TrimSpace(c.Query("group"))
	if targetGroup == "" && c.Request.Body != nil {
		var req triggerGroupHealthProbeRequest
		if err := c.ShouldBindJSON(&req); err == nil {
			targetGroup = strings.TrimSpace(req.Group)
		}
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Minute)
	defer cancel()

	var items []GroupProbeRunItem
	var err error
	if targetGroup != "" {
		items, err = RunGroupHealthProbeForGroups(ctx, []string{targetGroup}, true)
	} else {
		items, err = RunGroupHealthProbeOnce(ctx)
		if userId, userErr := resolveChannelTestUserID(c); err == nil && userErr == nil {
			// 管理员点「立即检测全部」时，降智检测不受间隔限制
			startGroupModelChecks(items, userId, true)
		}
	}
	if err != nil {
		c.JSON(http.StatusConflict, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}

	okCount := 0
	skippedCount := 0
	for _, it := range items {
		if it.Skipped {
			skippedCount++
			continue
		}
		if it.Success {
			okCount++
		}
	}
	tested := len(items) - skippedCount
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"total":   tested,
			"success": okCount,
			"failed":  tested - okCount,
			"skipped": skippedCount,
			"items":   items,
		},
	})
}

func collectHealthManageableGroups() ([]string, map[string][]string, map[string]string) {
	usableGroups := setting.GetUserUsableGroupsCopy()
	groupRatios := ratio_setting.GetGroupRatioCopy()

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
	return targetGroups, modelsByGroup, usableGroups
}

// RunGroupHealthProbeOnce executes one active probe pass across all non-passive user-usable groups.
func RunGroupHealthProbeOnce(ctx context.Context) ([]GroupProbeRunItem, error) {
	targetGroups, _, _ := collectHealthManageableGroups()
	return RunGroupHealthProbeForGroups(ctx, targetGroups, false)
}

// RunGroupHealthProbeForGroups probes the specified subset of groups.
// When singleManual is true, probes only that group immediately (even if configured passive)
// without taking the global full-sweep lock.
func RunGroupHealthProbeForGroups(ctx context.Context, requestedGroups []string, singleManual bool) ([]GroupProbeRunItem, error) {
	if !singleManual {
		if !groupHealthProbeRunning.CompareAndSwap(false, true) {
			return nil, fmt.Errorf("a group health probe is already running")
		}
		defer groupHealthProbeRunning.Store(false)
	}

	testUserID, err := resolveChannelTestUserID(nil)
	if err != nil {
		common.SysError("group health probe skipped: " + err.Error())
		return nil, err
	}

	allGroups, modelsByGroup, _ := collectHealthManageableGroups()
	allGroupSet := make(map[string]struct{}, len(allGroups))
	for _, g := range allGroups {
		allGroupSet[g] = struct{}{}
	}

	targetGroups := make([]string, 0, len(requestedGroups))
	seen := make(map[string]struct{}, len(requestedGroups))
	for _, g := range requestedGroups {
		g = strings.TrimSpace(g)
		if g == "" {
			continue
		}
		if _, dup := seen[g]; dup {
			continue
		}
		seen[g] = struct{}{}
		if _, ok := allGroupSet[g]; !ok && !singleManual {
			continue
		}
		targetGroups = append(targetGroups, g)
	}
	if len(targetGroups) == 0 {
		return []GroupProbeRunItem{}, nil
	}

	configuredModels := operation_setting.GetGroupHealthProbeModelMap()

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
			if _, loaded := groupHealthGroupInFlight.LoadOrStore(groupName, true); loaded {
				results[i] = GroupProbeRunItem{
					Group:   groupName,
					Kind:    "skipped",
					Skipped: true,
					Error:   "probe already running for this group",
				}
				return
			}
			defer groupHealthGroupInFlight.Delete(groupName)

			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}
			results[i] = probeSingleGroup(ctx, testUserID, groupName, modelsByGroup[groupName], configuredModels, topModelHints, singleManual)
		}(idx, g)
	}
	wg.Wait()

	now := time.Now()
	groupHealthLastRunMu.Lock()
	for _, r := range results {
		if !r.Skipped && r.Group != "" {
			groupHealthLastRunByGroup[r.Group] = now
		}
	}
	groupHealthLastRunMu.Unlock()

	perfmetrics.ClearGroupHealthCache()
	if !singleManual {
		_ = model.DeleteGroupHealthProbesBefore(now.Add(-groupProbeRetention).Unix())
		model.DeleteModelChecksBefore(now.Add(-modelCheckRetention).Unix())
	}
	startGroupModelChecks(results, testUserID, singleManual)

	okCnt := 0
	testedCnt := 0
	for _, r := range results {
		if r.Skipped {
			continue
		}
		testedCnt++
		if r.Success {
			okCnt++
		}
	}
	common.SysLog(fmt.Sprintf("group health probe finished: total=%d ok=%d failed=%d", testedCnt, okCnt, testedCnt-okCnt))
	return results, nil
}

func resolveEffectiveProbeMode(groupName string, models []string, probeModel string, configuredMode string) string {
	mode := operation_setting.NormalizeGroupHealthMode(configuredMode)
	if mode == operation_setting.GroupHealthModePassive {
		return operation_setting.GroupHealthModePassive
	}
	// Image/video groups or image models ALWAYS use free connectivity checks, never paid image generation.
	if isImageGroup(groupName, models) || imageModelPattern.MatchString(probeModel) {
		return operation_setting.GroupHealthModeConnectivity
	}
	if mode == operation_setting.GroupHealthModeConnectivity {
		return operation_setting.GroupHealthModeConnectivity
	}
	return operation_setting.GroupHealthModeChat
}

func probeSingleGroup(ctx context.Context, testUserID int, groupName string, models []string, configuredModels map[string]string, topModelHints map[string]string, forceManual bool) GroupProbeRunItem {
	probeModel := resolveGroupProbeModel(groupName, models, configuredModels, topModelHints)
	configuredMode := operation_setting.GetGroupHealthMode(groupName)
	effectiveMode := resolveEffectiveProbeMode(groupName, models, probeModel, configuredMode)

	if effectiveMode == operation_setting.GroupHealthModePassive && !forceManual {
		return GroupProbeRunItem{
			Group:   groupName,
			Model:   probeModel,
			Kind:    "skipped",
			Skipped: true,
		}
	}
	// When admin manually clicks "probe once" on a passive group, test safely via effective non-passive mode.
	if effectiveMode == operation_setting.GroupHealthModePassive && forceManual {
		if isImageGroup(groupName, models) || imageModelPattern.MatchString(probeModel) {
			effectiveMode = operation_setting.GroupHealthModeConnectivity
		} else {
			effectiveMode = operation_setting.GroupHealthModeChat
		}
	}

	now := time.Now()
	bucketTs := now.Unix() - (now.Unix() % 3600)

	if effectiveMode == operation_setting.GroupHealthModeConnectivity {
		item := probeUpstreamConnectivity(ctx, groupName, probeModel)
		item.ProbedAt = now.Unix()
		recordGroupProbeRow(groupName, bucketTs, probeModel, item, now.Unix())
		return item
	}

	if probeModel == "" {
		item := GroupProbeRunItem{
			Group:    groupName,
			Model:    "",
			Kind:     "chat",
			Success:  false,
			Error:    "no enabled model",
			ProbedAt: now.Unix(),
		}
		recordGroupProbeRow(groupName, bucketTs, "", item, now.Unix())
		return item
	}

	channels, err := model.GetEnabledChannelsForGroup(groupName, probeModel)
	if err != nil || len(channels) == 0 {
		item := GroupProbeRunItem{
			Group:    groupName,
			Model:    probeModel,
			Kind:     "chat",
			Success:  false,
			Error:    "no available channel",
			ProbedAt: now.Unix(),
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

	lastItem.ProbedAt = time.Now().Unix()
	recordGroupProbeRow(groupName, bucketTs, probeModel, lastItem, lastItem.ProbedAt)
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
		usingGroup:     groupName,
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
			Group:       groupName,
			Model:       probeModel,
			Kind:        "chat",
			Success:     false,
			LatencyMs:   elapsedMs,
			ChannelId:   channel.Id,
			ChannelName: channel.Name,
			Error:       errMsg,
		}
	}

	latMs := res.latencyMs
	if latMs <= 0 {
		latMs = elapsedMs
	}
	quotaPerUnit := common.QuotaPerUnit
	if quotaPerUnit <= 0 {
		quotaPerUnit = 500000
	}
	return GroupProbeRunItem{
		Group:            groupName,
		Model:            probeModel,
		Kind:             "chat",
		Success:          true,
		LatencyMs:        latMs,
		TtftMs:           res.ttftMs,
		PromptTokens:     int64(max(res.promptTokens, 0)),
		CompletionTokens: int64(max(res.completionTokens, 0)),
		Quota:            int64(max(res.quota, 0)),
		BaseQuota:        int64(max(res.baseQuota, 0)),
		CostUSD:          float64(max(res.quota, 0)) / quotaPerUnit,
		ChannelId:        channel.Id,
		ChannelName:      channel.Name,
	}
}

func probeUpstreamConnectivity(parentCtx context.Context, groupName string, probeModel string) GroupProbeRunItem {
	channels, err := model.GetEnabledChannelsForGroup(groupName, "")
	if err != nil || len(channels) == 0 {
		return GroupProbeRunItem{
			Group:   groupName,
			Model:   probeModel,
			Kind:    "connectivity",
			Success: false,
			Error:   "no available channel",
		}
	}

	client := &http.Client{Timeout: groupProbeImageTimeout}
	var lastErr string
	var lastMs int64
	var lastChId int
	var lastChName string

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
		lastChId = ch.Id
		lastChName = ch.Name

		// Try free /v1/balance first, fallback to /v1/models on 401/403/404.
		status, ms, reqErr := probeHTTPGet(parentCtx, client, baseV1+"/balance", key)
		lastMs = ms
		if reqErr == nil && status == http.StatusOK {
			return GroupProbeRunItem{
				Group:       groupName,
				Model:       probeModel,
				Kind:        "connectivity",
				Success:     true,
				LatencyMs:   ms,
				ChannelId:   ch.Id,
				ChannelName: ch.Name,
			}
		}
		if reqErr == nil && (status == http.StatusUnauthorized || status == http.StatusForbidden || status == http.StatusNotFound) {
			status2, ms2, reqErr2 := probeHTTPGet(parentCtx, client, baseV1+"/models", key)
			lastMs = ms2
			if reqErr2 == nil && status2 == http.StatusOK {
				return GroupProbeRunItem{
					Group:       groupName,
					Model:       probeModel,
					Kind:        "connectivity",
					Success:     true,
					LatencyMs:   ms2,
					ChannelId:   ch.Id,
					ChannelName: ch.Name,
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
		Group:       groupName,
		Model:       probeModel,
		Kind:        "connectivity",
		Success:     false,
		LatencyMs:   lastMs,
		ChannelId:   lastChId,
		ChannelName: lastChName,
		Error:       lastErr,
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
	chName := item.ChannelName
	if len(chName) > 120 {
		chName = chName[:120]
	}
	var costProbeCount int64
	if item.Success && item.Kind == "chat" {
		costProbeCount = 1
	}
	err := model.UpsertGroupHealthProbe(&model.GroupHealthProbe{
		Group:                groupName,
		BucketTs:             bucketTs,
		ProbeModel:           probeModel,
		ProbeCount:           1,
		SuccessCount:         successCount,
		TotalLatencyMs:       max(item.LatencyMs, 0),
		TtftSumMs:            ttftSum,
		TtftCount:            ttftCount,
		LastProbeAt:          nowTs,
		LastSuccess:          item.Success,
		LastError:            item.Error,
		LastChannelId:        item.ChannelId,
		LastChannelName:      chName,
		LastKind:             item.Kind,
		LastLatencyMs:        max(item.LatencyMs, 0),
		LastTtftMs:           max(item.TtftMs, 0),
		PromptTokens:         max(item.PromptTokens, 0),
		CompletionTokens:     max(item.CompletionTokens, 0),
		TotalQuota:           max(item.Quota, 0),
		BaseQuota:            max(item.BaseQuota, 0),
		CostProbeCount:       costProbeCount,
		LastPromptTokens:     max(item.PromptTokens, 0),
		LastCompletionTokens: max(item.CompletionTokens, 0),
		LastQuota:            max(item.Quota, 0),
		LastBaseQuota:        max(item.BaseQuota, 0),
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
