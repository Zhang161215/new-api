package controller

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	lmfpd "github.com/Ikaleio/dubias/sdk/go"
	"github.com/MoeForge/moego/ojson"
	"github.com/gin-gonic/gin"
)

const (
	maxModelCheckBodyBytes = 4 << 20
	modelCheckTimeout      = 180 * time.Second
	modelCheckRetention    = 90 * 24 * time.Hour
	modelCheckUsageWindow  = 3 * 24 * time.Hour
	modelCheckMaxRounds    = 3
	modelCheckConfident    = 0.75
	modelCheckBaselineMin  = 5
)

var (
	modelCheckReference struct {
		sync.Mutex
		detector *lmfpd.Detector
		models   []string
		loadedAt time.Time
		loading  bool
		err      string
	}
	modelCheckRunning sync.Map // "channelId/model" -> 开始时间
	modelCheckSlots   = make(chan struct{}, 2)

	claudeVersionPattern = regexp.MustCompile(`(\d)-(\d)`)
	longDatePattern      = regexp.MustCompile(`-\d{8}$`)
	modelCheckAnswer     = regexp.MustCompile(`答案\s*[：:]\s*\**\s*(-?\d+)`)
)

// modelCheckRound 是一轮检测的明细，存进 ModelCheck.Detail。
type modelCheckRound struct {
	Verdict         string  `json:"verdict"` // match | other | unsure | ok | low
	Predicted       string  `json:"predicted,omitempty"`
	Probability     float64 `json:"probability,omitempty"`
	ExpectedProb    float64 `json:"expected_probability,omitempty"`
	Correct         int     `json:"correct,omitempty"`
	Total           int     `json:"total,omitempty"`
	ReasoningTokens int     `json:"reasoning_tokens,omitempty"`
}

// loadModelCheckReference 返回指纹参考库；本地有缓存时不联网。
func loadModelCheckReference() (*lmfpd.Detector, []string, error) {
	ref := &modelCheckReference
	ref.Lock()
	defer ref.Unlock()
	if ref.detector != nil && time.Since(ref.loadedAt) < 24*time.Hour {
		return ref.detector, ref.models, nil
	}
	path := os.Getenv("MODEL_CHECK_DATA_FILE")
	if path == "" {
		path = filepath.Join("model-check", "data.bin")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	detector, err := lmfpd.Load(ctx, lmfpd.LoadOptions{Cache: path})
	var models []string
	if err == nil {
		models, err = readModelCheckReferenceModels(path)
	}
	if err != nil {
		ref.err = err.Error()
		if ref.detector != nil {
			return ref.detector, ref.models, nil
		}
		return nil, nil, err
	}
	ref.detector, ref.models, ref.loadedAt, ref.err = detector, models, time.Now(), ""
	return detector, models, nil
}

// readModelCheckReferenceModels 从 SDK 缓存文件头（4 字节长度 + bundle.json）读出收录的模型。
func readModelCheckReferenceModels(path string) ([]string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(data) < 4 {
		return nil, fmt.Errorf("model check reference cache is damaged")
	}
	size := uint64(binary.LittleEndian.Uint32(data))
	if size+4 > uint64(len(data)) {
		return nil, fmt.Errorf("model check reference cache is damaged")
	}
	var bundle struct {
		Models []struct {
			Id string `json:"id"`
		} `json:"models"`
	}
	if err := common.Unmarshal(data[4:4+size], &bundle); err != nil {
		return nil, err
	}
	models := make([]string, 0, len(bundle.Models))
	for _, m := range bundle.Models {
		models = append(models, m.Id)
	}
	return models, nil
}

// modelCheckExpected 把站内模型名换成参考库里的名字，没有收录时返回空串。
func modelCheckExpected(modelName string, reference []string) string {
	name := longDatePattern.ReplaceAllString(strings.ToLower(strings.TrimSpace(modelName)), "")
	if strings.HasPrefix(name, "claude-") {
		name = claudeVersionPattern.ReplaceAllString(name, "$1.$2")
	}
	// 两者同一底模，数字习惯分不开，参考库只收录 gpt-6-astra。
	if name == "gpt-6.1-sol" {
		name = "gpt-6-astra"
	}
	if slices.Contains(reference, name) {
		return name
	}
	return ""
}

// modelCheckReplyText 从流式或非流式响应中取出回答正文，不含思考内容。
func modelCheckReplyText(body []byte) string {
	var text strings.Builder
	streamed := false
	for line := range bytes.SplitSeq(body, []byte{'\n'}) {
		payload, ok := bytes.CutPrefix(bytes.TrimSpace(line), []byte("data:"))
		if !ok {
			continue
		}
		streamed = true
		payload = bytes.TrimSpace(payload)
		switch ojson.GetBytes(payload, "type").String() {
		case "response.output_text.delta":
			text.WriteString(ojson.GetBytes(payload, "delta").String())
			continue
		case "content_block_delta":
			text.WriteString(ojson.GetBytes(payload, "delta.text").String())
			continue
		}
		text.WriteString(ojson.GetBytes(payload, "choices.0.delta.content").String())
		for _, part := range ojson.GetBytes(payload, "candidates.0.content.parts").Array() {
			if !part.Get("thought").Bool() {
				text.WriteString(part.Get("text").String())
			}
		}
	}
	if !streamed {
		text.WriteString(ojson.GetBytes(body, "choices.0.message.content").String())
	}
	return text.String()
}

// askModelForCheck 走站内渠道测试链路发一次请求，不写使用日志。
func askModelForCheck(ctx context.Context, channel *model.Channel, userId int, modelName, prompt, effort string) testResult {
	ctx, cancel := context.WithTimeout(ctx, modelCheckTimeout)
	defer cancel()
	lowName := strings.ToLower(modelName)
	opts := channelTestOptions{
		skipConsumeLog: true,
		maxTokens:      8192,
		prompt:         prompt,
	}
	if groups := channel.GetGroups(); len(groups) > 0 {
		opts.usingGroup = groups[0]
	}
	endpoint := constant.EndpointTypeOpenAI
	switch {
	case channel.Type == constant.ChannelTypeAnthropic:
		endpoint = constant.EndpointTypeAnthropic
		if strings.Contains(channel.GetBaseURL(), ":8080") {
			opts.userAgent = groupProbeClaudeCLIUA
		}
	case channel.Type == constant.ChannelTypeGemini:
		endpoint = constant.EndpointTypeGemini
	case channel.Type == constant.ChannelTypeCodex || strings.HasPrefix(lowName, "gpt-"):
		endpoint = constant.EndpointTypeOpenAIResponse
		opts.reasoningEffort = effort
	}
	return testChannelWithOptions(ctx, channel, userId, modelName, string(endpoint), true, opts)
}

func modelCheckFailure(res testResult) string {
	msg := ""
	if res.newAPIError != nil {
		msg = res.newAPIError.Error()
	} else if res.localErr != nil {
		msg = res.localErr.Error()
	}
	if runes := []rune(msg); len(runes) > 200 {
		msg = string(runes[:200])
	}
	return msg
}

// judgeFingerprintRound 给一轮指纹结果定性。单轮指向别的模型只算疑似。
func judgeFingerprintRound(analysis *lmfpd.Analysis, expected string) modelCheckRound {
	round := modelCheckRound{Verdict: "unsure", Predicted: analysis.Prediction}
	if analysis.Decision != "scored" || analysis.Probability == nil {
		return round
	}
	round.Probability = *analysis.Probability
	for _, r := range analysis.Results {
		if r.Model == expected && r.Probability != nil {
			round.ExpectedProb = *r.Probability
		}
	}
	switch {
	case round.Predicted == expected && round.Probability >= 0.5:
		round.Verdict = "match"
	case round.Predicted != expected && round.Probability >= modelCheckConfident && round.ExpectedProb < 0.1:
		round.Verdict = "other"
	}
	return round
}

// concludeFingerprint 汇总已完成的各轮；done 为 false 时需要换题再测。
func concludeFingerprint(rounds []modelCheckRound) (status string, final modelCheckRound, done bool) {
	matches, others := 0, 0
	votes := map[string]int{}
	for _, r := range rounds {
		switch r.Verdict {
		case "match":
			matches++
		case "other":
			others++
			votes[r.Predicted]++
			if votes[r.Predicted] >= 2 {
				return model.ModelCheckStatusMismatch, r, true
			}
		}
		final = r
	}
	if matches >= 2 || (matches == 1 && others == 0) {
		for _, r := range rounds {
			if r.Verdict == "match" {
				final = r
			}
		}
		return model.ModelCheckStatusOK, final, true
	}
	return model.ModelCheckStatusUnsure, final, len(rounds) >= modelCheckMaxRounds
}

func runFingerprintCheck(ctx context.Context, channel *model.Channel, userId int, row *model.ModelCheck, detector *lmfpd.Detector) {
	var rounds []modelCheckRound
	for {
		challenges, err := lmfpd.GenerateChallenges(3)
		if err != nil {
			row.Status, row.Message = model.ModelCheckStatusError, err.Error()
			return
		}
		outputs := make([]lmfpd.Output, 0, len(challenges))
		for _, challenge := range challenges {
			res := askModelForCheck(ctx, channel, userId, row.ModelName, challenge.Prompt, "low")
			row.Quota += int64(max(res.quota, 0))
			row.BaseQuota += int64(max(res.baseQuota, 0))
			if msg := modelCheckFailure(res); msg != "" {
				row.Status, row.Message = model.ModelCheckStatusError, msg
				return
			}
			outputs = append(outputs, lmfpd.Output{Text: res.text, ExpectedCount: challenge.ExpectedCount})
		}
		analysis, err := detector.Analyze(outputs, true)
		if err != nil {
			row.Status, row.Message = model.ModelCheckStatusError, err.Error()
			return
		}
		rounds = append(rounds, judgeFingerprintRound(analysis, row.Expected))
		status, final, done := concludeFingerprint(rounds)
		row.Status, row.Predicted, row.Probability, row.Rounds = status, final.Predicted, final.Probability, len(rounds)
		if detail, err := common.Marshal(rounds); err == nil {
			row.Detail = string(detail)
		}
		if done {
			return
		}
	}
}

// newThinkingQuestion 生成需要逐步推算的题目，答案由程序算出。
func newThinkingQuestion(rng *rand.Rand) (string, int) {
	const steps = 24
	x, a, b, m := 101+rng.IntN(800), 11+rng.IntN(80), 5+rng.IntN(90), 907+2*rng.IntN(40)
	prompt := fmt.Sprintf("令 x = %d。重复执行 %d 次：如果 x 是偶数，把 x 改为 x/2 + %d；如果 x 是奇数，把 x 改为 (3x + %d) 除以 %d 的余数。求最后的 x。不要使用工具，最后一行只写“答案：数字”。", x, steps, a, b, m)
	for range steps {
		if x%2 == 0 {
			x = x/2 + a
		} else {
			x = (3*x + b) % m
		}
	}
	return prompt, x
}

func medianInt(values []int) int {
	if len(values) == 0 {
		return 0
	}
	sorted := slices.Clone(values)
	slices.Sort(sorted)
	return sorted[len(sorted)/2]
}

// judgeThinkingRound 判断一轮答题：错两题以上，或思考量不到该渠道平时的 40%，算偏低。
// 上游没有返回思考 token 时只看答题对错。
func judgeThinkingRound(correct, total, tokens, baseline int) string {
	if total-correct >= 2 || (tokens > 0 && float64(tokens) < 0.4*float64(baseline)) {
		return "low"
	}
	return "ok"
}

func runThinkingCheck(ctx context.Context, channel *model.Channel, userId int, row *model.ModelCheck) {
	history, err := model.GetModelCheckThinkingHistory(channel.Id, row.ModelName, 20)
	if err != nil {
		row.Status, row.Message = model.ModelCheckStatusError, err.Error()
		return
	}
	if len(history) >= modelCheckBaselineMin {
		row.BaselineTokens = medianInt(history)
	}
	rng := rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64()))
	var rounds []modelCheckRound
	for range 2 {
		var tokens []int
		round := modelCheckRound{Total: 3}
		for range round.Total {
			prompt, answer := newThinkingQuestion(rng)
			res := askModelForCheck(ctx, channel, userId, row.ModelName, prompt, "high")
			row.Quota += int64(max(res.quota, 0))
			row.BaseQuota += int64(max(res.baseQuota, 0))
			if msg := modelCheckFailure(res); msg != "" {
				row.Status, row.Message = model.ModelCheckStatusError, msg
				return
			}
			tokens = append(tokens, res.reasoningTokens)
			found := modelCheckAnswer.FindAllStringSubmatch(res.text, -1)
			if len(found) > 0 && found[len(found)-1][1] == strconv.Itoa(answer) {
				round.Correct++
			}
		}
		round.ReasoningTokens = medianInt(tokens)
		round.Verdict = judgeThinkingRound(round.Correct, round.Total, round.ReasoningTokens, row.BaselineTokens)
		rounds = append(rounds, round)
		row.Correct, row.Total, row.ReasoningTokens, row.Rounds = round.Correct, round.Total, round.ReasoningTokens, len(rounds)
		if detail, err := common.Marshal(rounds); err == nil {
			row.Detail = string(detail)
		}
		if round.Verdict == "ok" {
			row.Status = model.ModelCheckStatusOK
			return
		}
	}
	row.Status = model.ModelCheckStatusLow
}

// checkChannelModel 检测一个渠道的一个模型并保存结论。调用前须已占用 modelCheckRunning。
func checkChannelModel(ctx context.Context, channel *model.Channel, userId int, modelName string) {
	key := modelCheckKey(channel.Id, modelName)
	defer modelCheckRunning.Delete(key)
	defer func() {
		if r := recover(); r != nil {
			common.SysError(fmt.Sprintf("model check panic: channel=%d model=%s: %v", channel.Id, modelName, r))
		}
	}()
	modelCheckSlots <- struct{}{}
	defer func() { <-modelCheckSlots }()

	base := model.ModelCheck{ChannelId: channel.Id, ChannelName: channel.Name, ModelName: modelName}
	if groups := channel.GetGroups(); len(groups) > 0 {
		base.ChannelGroup = groups[0]
	}
	var rows []model.ModelCheck
	detector, reference, err := loadModelCheckReference()
	if err != nil {
		common.SysError("model check reference unavailable: " + err.Error())
	} else if expected := modelCheckExpected(modelName, reference); expected != "" {
		row := base
		row.Kind, row.Expected = model.ModelCheckKindFingerprint, expected
		runFingerprintCheck(ctx, channel, userId, &row, detector)
		rows = append(rows, row)
	}
	failed := len(rows) > 0 && rows[0].Status == model.ModelCheckStatusError
	if !failed && operation_setting.GetModelCheckSetting().ThinkingEnabled && strings.HasPrefix(strings.ToLower(modelName), "gpt-") {
		row := base
		row.Kind = model.ModelCheckKindThinking
		runThinkingCheck(ctx, channel, userId, &row)
		rows = append(rows, row)
	}
	for i := range rows {
		rows[i].CreatedAt = time.Now().Unix()
		if err := model.CreateModelCheck(&rows[i]); err != nil {
			common.SysError("failed to save model check: " + err.Error())
		}
	}
}

func modelCheckKey(channelId int, modelName string) string {
	return strconv.Itoa(channelId) + "/" + modelName
}

// modelCheckTarget 是需要检测的渠道与模型。
type modelCheckTarget struct {
	channel  *model.Channel
	model    string
	requests int64
}

// collectModelCheckTargets 取每个启用渠道近三天用量最高、且渠道现在仍提供的文本模型。
func collectModelCheckTargets(perChannel int) ([]modelCheckTarget, error) {
	usage, err := model.GetModelCheckUsage(time.Now().Add(-modelCheckUsageWindow).Unix())
	if err != nil {
		return nil, err
	}
	channels, err := model.GetAllChannels(0, 0, true, false)
	if err != nil {
		return nil, err
	}
	byId := make(map[int]*model.Channel, len(channels))
	for _, ch := range channels {
		if ch.Status == common.ChannelStatusEnabled {
			byId[ch.Id] = ch
		}
	}
	picked := map[int]int{}
	var targets []modelCheckTarget
	for _, u := range usage {
		ch := byId[u.ChannelId]
		if ch == nil || picked[u.ChannelId] >= perChannel || imageModelPattern.MatchString(u.ModelName) ||
			strings.HasPrefix(u.ModelName, "codex-") || !slices.Contains(ch.GetModels(), u.ModelName) {
			continue
		}
		picked[u.ChannelId]++
		targets = append(targets, modelCheckTarget{channel: ch, model: u.ModelName, requests: u.Requests})
	}
	return targets, nil
}

// StartModelCheckTask 每 5 分钟找出到期的渠道检测一次，只在主节点运行。
func StartModelCheckTask() {
	if !common.IsMasterNode {
		return
	}
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			runDueModelChecks()
		}
	}()
}

func runDueModelChecks() {
	cfg := operation_setting.GetModelCheckSetting()
	if !cfg.Enabled {
		return
	}
	targets, err := collectModelCheckTargets(cfg.ModelsPerChannel)
	if err != nil {
		common.SysError("model check skipped: " + err.Error())
		return
	}
	latest, err := model.GetLatestModelChecks()
	if err != nil {
		common.SysError("model check skipped: " + err.Error())
		return
	}
	userId, err := resolveChannelTestUserID(nil)
	if err != nil {
		common.SysError("model check skipped: " + err.Error())
		return
	}
	lastRun := map[string]int64{}
	for _, row := range latest {
		key := modelCheckKey(row.ChannelId, row.ModelName)
		lastRun[key] = max(lastRun[key], row.CreatedAt)
	}
	dueBefore := time.Now().Add(-time.Duration(cfg.IntervalHours) * time.Hour).Unix()
	var wg sync.WaitGroup
	for _, t := range targets {
		key := modelCheckKey(t.channel.Id, t.model)
		if lastRun[key] > dueBefore {
			continue
		}
		if _, busy := modelCheckRunning.LoadOrStore(key, time.Now().Unix()); busy {
			continue
		}
		wg.Go(func() { checkChannelModel(context.Background(), t.channel, userId, t.model) })
	}
	wg.Wait()
	model.DeleteModelChecksBefore(time.Now().Add(-modelCheckRetention).Unix())
}

// warmModelCheckReference 在后台加载参考库，避免页面首次打开时等待下载。
func warmModelCheckReference() {
	ref := &modelCheckReference
	if !ref.TryLock() {
		return
	}
	start := ref.detector == nil && !ref.loading
	if start {
		ref.loading = true
	}
	ref.Unlock()
	if !start {
		return
	}
	go func() {
		_, _, _ = loadModelCheckReference()
		ref.Lock()
		ref.loading = false
		ref.Unlock()
	}()
}

type modelCheckTargetView struct {
	ChannelId   int               `json:"channel_id"`
	ChannelName string            `json:"channel_name"`
	Groups      []string          `json:"groups"`
	Model       string            `json:"model"`
	Requests    int64             `json:"requests"`
	Running     bool              `json:"running"`
	Supported   bool              `json:"supported"`
	Fingerprint *model.ModelCheck `json:"fingerprint"`
	Thinking    *model.ModelCheck `json:"thinking"`
}

// GetModelCheckOverview 返回降智检测的配置、各渠道最新结论和最近记录（仅管理员）。
func GetModelCheckOverview(c *gin.Context) {
	cfg := operation_setting.GetModelCheckSetting()
	targets, err := collectModelCheckTargets(cfg.ModelsPerChannel)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	latest, err := model.GetLatestModelChecks()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	recent, err := model.GetRecentModelChecks(100)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	now := time.Now().Unix()
	dayQuota, _, err := model.GetModelCheckQuotaSince(now - 86400)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	weekQuota, _, err := model.GetModelCheckQuotaSince(now - 7*86400)
	if err != nil {
		common.ApiError(c, err)
		return
	}

	warmModelCheckReference()
	var reference []string
	builtAt, refErr, ready := "", "", false
	if modelCheckReference.TryLock() {
		reference, refErr = modelCheckReference.models, modelCheckReference.err
		if ready = modelCheckReference.detector != nil; ready {
			builtAt = modelCheckReference.detector.BuiltAt()
		}
		modelCheckReference.Unlock()
	}

	latestByKey := make(map[string]*model.ModelCheck, len(latest))
	for i := range latest {
		row := &latest[i]
		latestByKey[modelCheckKey(row.ChannelId, row.ModelName)+"/"+row.Kind] = row
	}
	views := make([]modelCheckTargetView, 0, len(targets))
	for _, t := range targets {
		key := modelCheckKey(t.channel.Id, t.model)
		_, running := modelCheckRunning.Load(key)
		views = append(views, modelCheckTargetView{
			ChannelId:   t.channel.Id,
			ChannelName: t.channel.Name,
			Groups:      t.channel.GetGroups(),
			Model:       t.model,
			Requests:    t.requests,
			Running:     running,
			Supported:   !ready || modelCheckExpected(t.model, reference) != "",
			Fingerprint: latestByKey[key+"/"+model.ModelCheckKindFingerprint],
			Thinking:    latestByKey[key+"/"+model.ModelCheckKindThinking],
		})
	}
	slices.SortStableFunc(views, func(a, b modelCheckTargetView) int { return a.ChannelId - b.ChannelId })
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"config":  cfg,
		"targets": views,
		"recent":  recent,
		"cost":    gin.H{"day_usd": quotaToUSD(dayQuota), "week_usd": quotaToUSD(weekQuota)},
		"reference": gin.H{
			"ready": ready, "built_at": builtAt, "models": len(reference), "error": refErr,
		},
	}})
}

type updateModelCheckConfigRequest struct {
	Enabled          bool `json:"enabled"`
	IntervalHours    int  `json:"interval_hours"`
	ModelsPerChannel int  `json:"models_per_channel"`
	ThinkingEnabled  bool `json:"thinking_enabled"`
}

func UpdateModelCheckConfig(c *gin.Context) {
	var req updateModelCheckConfigRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	if req.IntervalHours < 1 || req.IntervalHours > 168 || req.ModelsPerChannel < 1 || req.ModelsPerChannel > 5 {
		common.ApiErrorMsg(c, "检测间隔须为 1 至 168 小时，每个渠道须检测 1 至 5 个模型")
		return
	}
	updates := []struct{ key, value string }{
		{"model_check_setting.interval_hours", strconv.Itoa(req.IntervalHours)},
		{"model_check_setting.models_per_channel", strconv.Itoa(req.ModelsPerChannel)},
		{"model_check_setting.thinking_enabled", strconv.FormatBool(req.ThinkingEnabled)},
		{"model_check_setting.enabled", strconv.FormatBool(req.Enabled)},
	}
	for _, u := range updates {
		if err := model.UpdateOption(u.key, u.value); err != nil {
			common.ApiError(c, err)
			return
		}
		recordManageAudit(c, "option.update", map[string]any{"key": u.key})
	}
	GetModelCheckOverview(c)
}

type runModelCheckRequest struct {
	ChannelId int    `json:"channel_id"`
	Model     string `json:"model"`
}

// RunModelCheck 立即在后台检测；不指定渠道时检测列表里的全部渠道。
func RunModelCheck(c *gin.Context) {
	var req runModelCheckRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	targets, err := collectModelCheckTargets(operation_setting.GetModelCheckSetting().ModelsPerChannel)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userId, err := resolveChannelTestUserID(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	started := 0
	for _, t := range targets {
		if req.ChannelId > 0 && (t.channel.Id != req.ChannelId || t.model != req.Model) {
			continue
		}
		if _, busy := modelCheckRunning.LoadOrStore(modelCheckKey(t.channel.Id, t.model), time.Now().Unix()); busy {
			continue
		}
		started++
		go checkChannelModel(context.Background(), t.channel, userId, t.model)
	}
	if started == 0 {
		common.ApiErrorMsg(c, "没有可检测的渠道，或检测正在进行")
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"started": started}})
}
