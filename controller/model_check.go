package controller

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/xml"
	"fmt"
	"io"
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
	modelCheckMaxRounds    = 3
	modelCheckConfident    = 0.75
	modelCheckBaselineMin  = 5

	modelCheckRetryAfter = time.Hour // 请求失败、没有结论时的补测间隔

	pelicanMaxSVGBytes = 60000 // MySQL TEXT 上限 65535 字节
	pelicanPrompt      = "Generate an SVG of a pelican riding a bicycle. Reply with only the SVG code."
)

var (
	modelCheckReference struct {
		sync.Mutex
		detector *lmfpd.Detector
		models   []string
		loadedAt time.Time
	}
	modelCheckRunning sync.Map // "channelId/model" -> true
	modelCheckSlots   = make(chan struct{}, 2)

	claudeVersionPattern = regexp.MustCompile(`(\d)-(\d)`)
	longDatePattern      = regexp.MustCompile(`-\d{8}$`)
	pelicanSVG           = regexp.MustCompile(`(?s)<svg\b.*</svg>`)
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
		if ref.detector != nil {
			return ref.detector, ref.models, nil
		}
		return nil, nil, err
	}
	ref.detector, ref.models, ref.loadedAt = detector, models, time.Now()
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
func askModelForCheck(ctx context.Context, channel *model.Channel, userId int, row *model.ModelCheck, prompt, effort string) testResult {
	ctx, cancel := context.WithTimeout(ctx, modelCheckTimeout)
	defer cancel()
	lowName := strings.ToLower(row.ModelName)
	opts := channelTestOptions{
		skipConsumeLog: true,
		maxTokens:      8192,
		prompt:         prompt,
		usingGroup:     row.ChannelGroup,
	}
	if row.Kind == model.ModelCheckKindPelican {
		opts.maxTokens = 16384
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
	return testChannelWithOptions(ctx, channel, userId, row.ModelName, string(endpoint), true, opts)
}

// askAllForCheck 同时发出同一轮的几道题，费用累加到 row；任一失败时返回错误信息。
func askAllForCheck(ctx context.Context, channel *model.Channel, userId int, row *model.ModelCheck, prompts []string, effort string) ([]testResult, string) {
	results := make([]testResult, len(prompts))
	var wg sync.WaitGroup
	for i, prompt := range prompts {
		wg.Go(func() {
			defer func() {
				if r := recover(); r != nil {
					results[i] = testResult{localErr: fmt.Errorf("model check panic: %v", r)}
				}
			}()
			results[i] = askModelForCheck(ctx, channel, userId, row, prompt, effort)
		})
	}
	wg.Wait()
	failure := ""
	for _, res := range results {
		row.Quota += int64(max(res.quota, 0))
		row.BaseQuota += int64(max(res.baseQuota, 0))
		if failure == "" {
			failure = modelCheckFailure(res)
		}
	}
	return results, failure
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
		prompts := make([]string, len(challenges))
		for i, challenge := range challenges {
			prompts[i] = challenge.Prompt
		}
		results, failure := askAllForCheck(ctx, channel, userId, row, prompts, "low")
		if failure != "" {
			row.Status, row.Message = model.ModelCheckStatusError, failure
			return
		}
		outputs := make([]lmfpd.Output, len(challenges))
		for i, challenge := range challenges {
			outputs[i] = lmfpd.Output{Text: results[i].text, ExpectedCount: challenge.ExpectedCount}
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
		round := modelCheckRound{Total: 3}
		prompts, answers := make([]string, round.Total), make([]int, round.Total)
		for i := range prompts {
			prompts[i], answers[i] = newThinkingQuestion(rng)
		}
		results, failure := askAllForCheck(ctx, channel, userId, row, prompts, "high")
		if failure != "" {
			row.Status, row.Message = model.ModelCheckStatusError, failure
			return
		}
		tokens := make([]int, 0, round.Total)
		for i, res := range results {
			tokens = append(tokens, res.reasoningTokens)
			found := modelCheckAnswer.FindAllStringSubmatch(res.text, -1)
			if len(found) > 0 && found[len(found)-1][1] == strconv.Itoa(answers[i]) {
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

// extractPelicanSVG 取出回答里的 SVG；格式不完整、无法显示时返回空串。
func extractPelicanSVG(text string) string {
	svg := pelicanSVG.FindString(text)
	if svg == "" || len(svg) > pelicanMaxSVGBytes {
		return ""
	}
	if !strings.Contains(svg, `xmlns="http://www.w3.org/2000/svg"`) {
		svg = strings.Replace(svg, "<svg", `<svg xmlns="http://www.w3.org/2000/svg"`, 1)
	}
	decoder := xml.NewDecoder(strings.NewReader(svg))
	for {
		if _, err := decoder.Token(); err == io.EOF {
			return svg
		} else if err != nil {
			return ""
		}
	}
}

func runPelicanCheck(ctx context.Context, channel *model.Channel, userId int, row *model.ModelCheck) {
	res := askModelForCheck(ctx, channel, userId, row, pelicanPrompt, "")
	row.Rounds = 1
	row.Quota, row.BaseQuota = int64(max(res.quota, 0)), int64(max(res.baseQuota, 0))
	if msg := modelCheckFailure(res); msg != "" {
		row.Status, row.Message = model.ModelCheckStatusError, msg
		return
	}
	if row.Detail = extractPelicanSVG(res.text); row.Detail == "" {
		row.Status = model.ModelCheckStatusUnsure
		return
	}
	row.Status = model.ModelCheckStatusDrawn
}

// checkChannelModel 检测一个渠道的一个模型并保存结论。调用前须已占用 modelCheckRunning。
func checkChannelModel(ctx context.Context, channel *model.Channel, userId int, group, modelName string) {
	key := modelCheckKey(channel.Id, modelName)
	defer modelCheckRunning.Delete(key)
	defer func() {
		if r := recover(); r != nil {
			common.SysError(fmt.Sprintf("model check panic: channel=%d model=%s: %v", channel.Id, modelName, r))
		}
	}()
	modelCheckSlots <- struct{}{}
	defer func() { <-modelCheckSlots }()

	base := model.ModelCheck{ChannelId: channel.Id, ChannelName: channel.Name, ChannelGroup: group, ModelName: modelName}
	save := func(row model.ModelCheck) {
		row.CreatedAt = time.Now().Unix()
		if err := model.CreateModelCheck(&row); err != nil {
			common.SysError("failed to save model check: " + err.Error())
		}
	}
	failed := false
	detector, reference, err := loadModelCheckReference()
	if err != nil {
		common.SysError("model check reference unavailable: " + err.Error())
	} else if expected := modelCheckExpected(modelName, reference); expected != "" {
		row := base
		row.Kind, row.Expected = model.ModelCheckKindFingerprint, expected
		runFingerprintCheck(ctx, channel, userId, &row, detector)
		save(row)
		failed = row.Status == model.ModelCheckStatusError
	}
	if failed {
		return
	}
	var wg sync.WaitGroup
	run := func(kind string, check func(context.Context, *model.Channel, int, *model.ModelCheck)) {
		wg.Go(func() {
			defer func() {
				if r := recover(); r != nil {
					common.SysError(fmt.Sprintf("model check panic: channel=%d model=%s: %v", channel.Id, modelName, r))
				}
			}()
			row := base
			row.Kind = kind
			check(ctx, channel, userId, &row)
			save(row)
		})
	}
	if strings.HasPrefix(strings.ToLower(modelName), "gpt-") {
		run(model.ModelCheckKindThinking, runThinkingCheck)
	}
	wg.Wait()
}

func modelPelicanKey(group, modelName string) string {
	return "pelican/" + group + "/" + modelName
}

// pelicanChannelOrder 决定由哪个渠道代表分组画图：拨测用的渠道优先，上次没画成的排到最后。
func pelicanChannelOrder(channels []*model.Channel, probeChannelId int, modelName string, latest []model.ModelCheck) []*model.Channel {
	failed := map[int]int{}
	for _, row := range latest {
		if row.Kind == model.ModelCheckKindPelican && row.ModelName == modelName && row.Status != model.ModelCheckStatusDrawn {
			failed[row.ChannelId] = 2
		}
	}
	rank := func(ch *model.Channel) int {
		if ch.Id == probeChannelId {
			return failed[ch.Id]
		}
		return failed[ch.Id] + 1
	}
	ordered := slices.Clone(channels)
	slices.SortStableFunc(ordered, func(a, b *model.Channel) int { return rank(a) - rank(b) })
	return ordered
}

// drawGroupPelican 为分组画一张鹈鹕，画不出来时换下一个渠道。调用前须已占用 modelPelicanKey。
func drawGroupPelican(ctx context.Context, channels []*model.Channel, userId int, group, modelName string) {
	defer modelCheckRunning.Delete(modelPelicanKey(group, modelName))
	defer func() {
		if r := recover(); r != nil {
			common.SysError(fmt.Sprintf("model pelican panic: group=%s model=%s: %v", group, modelName, r))
		}
	}()
	modelCheckSlots <- struct{}{}
	defer func() { <-modelCheckSlots }()
	for _, ch := range channels {
		row := model.ModelCheck{ChannelId: ch.Id, ChannelName: ch.Name, ChannelGroup: group, ModelName: modelName, Kind: model.ModelCheckKindPelican}
		runPelicanCheck(ctx, ch, userId, &row)
		row.CreatedAt = time.Now().Unix()
		if err := model.CreateModelCheck(&row); err != nil {
			common.SysError("failed to save model check: " + err.Error())
		}
		if row.Status == model.ModelCheckStatusDrawn {
			return
		}
	}
}

func modelCheckKey(channelId int, modelName string) string {
	return strconv.Itoa(channelId) + "/" + modelName
}

// modelCheckLastRuns 返回各渠道、模型最近一次检测的时间，用来判断是否到期；鹈鹕测试按分组计，不算在内。
// 模型核对请求失败时整轮没有结论，时间前移，让它在 modelCheckRetryAfter 后补测，不必等满一个间隔。
func modelCheckLastRuns(latest []model.ModelCheck, interval time.Duration) map[string]int64 {
	lastRun := make(map[string]int64, len(latest))
	for _, row := range latest {
		if row.Kind == model.ModelCheckKindPelican {
			continue
		}
		ranAt := row.CreatedAt
		if row.Status == model.ModelCheckStatusError {
			ranAt -= int64(max(interval-modelCheckRetryAfter, 0).Seconds())
		}
		key := modelCheckKey(row.ChannelId, row.ModelName)
		lastRun[key] = max(lastRun[key], ranAt)
	}
	return lastRun
}

// startGroupModelChecks 在分组拨测通过后，对该分组提供监控模型的每个渠道做降智检测。
// 检测在后台进行；force 为 false 时跳过间隔内已检测过的渠道。
func startGroupModelChecks(items []GroupProbeRunItem, userId int, force bool) {
	configs := operation_setting.GetGroupHealthGroupConfigMap()
	var latest []model.ModelCheck
	var lastRun map[string]int64
	interval := time.Duration(operation_setting.GetModelCheckIntervalHours()) * time.Hour
	dueBefore := time.Now().Add(-interval).Unix()
	for _, item := range items {
		cfg := configs[item.Group]
		if !cfg.ModelCheck || cfg.Mode == operation_setting.GroupHealthModePassive || item.Kind != "chat" || !item.Success {
			continue
		}
		if lastRun == nil {
			var err error
			latest, err = model.GetLatestModelChecks()
			if err != nil {
				common.SysError("model check skipped: " + err.Error())
				return
			}
			lastRun = modelCheckLastRuns(latest, interval)
		}
		channels, err := model.GetEnabledChannelsForGroup(item.Group, item.Model)
		if err != nil {
			common.SysError("model check skipped: " + err.Error())
			continue
		}
		for _, ch := range channels {
			key := modelCheckKey(ch.Id, item.Model)
			if !force && lastRun[key] > dueBefore {
				continue
			}
			if _, busy := modelCheckRunning.LoadOrStore(key, true); busy {
				continue
			}
			go checkChannelModel(context.Background(), ch, userId, item.Group, item.Model)
		}
		if !cfg.ModelPelican || len(channels) == 0 {
			continue
		}
		var lastDrawn int64
		for _, row := range latest {
			if row.Kind == model.ModelCheckKindPelican && row.ModelName == item.Model &&
				slices.ContainsFunc(channels, func(ch *model.Channel) bool { return ch.Id == row.ChannelId }) {
				lastDrawn = max(lastDrawn, row.CreatedAt)
			}
		}
		if !force && lastDrawn > dueBefore {
			continue
		}
		if _, busy := modelCheckRunning.LoadOrStore(modelPelicanKey(item.Group, item.Model), true); !busy {
			go drawGroupPelican(context.Background(), pelicanChannelOrder(channels, item.ChannelId, item.Model, latest), userId, item.Group, item.Model)
		}
	}
}

// groupModelCheckView 汇总一个分组当前监控模型的降智检测结果。
type groupModelCheckView struct {
	Status    string             `json:"status"` // ok | abnormal | none
	CheckedAt int64              `json:"checked_at"`
	Running   bool               `json:"running"`
	Checks    []model.ModelCheck `json:"checks"`
}

// summarizeGroupModelChecks 只统计仍在该分组启用的渠道；任一渠道确认异常即为异常。
func summarizeGroupModelChecks(group string, channels []*model.Channel, modelName string, latest []model.ModelCheck) groupModelCheckView {
	view := groupModelCheckView{Status: "none", Checks: []model.ModelCheck{}}
	_, view.Running = modelCheckRunning.Load(modelPelicanKey(group, modelName))
	for _, ch := range channels {
		if _, running := modelCheckRunning.Load(modelCheckKey(ch.Id, modelName)); running {
			view.Running = true
		}
		for _, row := range latest {
			if row.ChannelId != ch.Id || row.ModelName != modelName || row.Kind == model.ModelCheckKindPelican {
				continue
			}
			view.Checks = append(view.Checks, row)
			switch row.Status {
			case model.ModelCheckStatusMismatch, model.ModelCheckStatusLow:
				view.Status = "abnormal"
			case model.ModelCheckStatusOK:
				if view.Status == "none" {
					view.Status = "ok"
				}
			default:
				continue
			}
			view.CheckedAt = max(view.CheckedAt, row.CreatedAt)
		}
	}
	return view
}

const modelCheckHistoryWindow = 7 * 24 * time.Hour

// modelCheckHour 是一小时内组内各渠道合并后的公开结论，不含渠道信息；空字符串表示没有做该项检测。
type modelCheckHour struct {
	CheckedAt   int64  `json:"checked_at"`
	Model       string `json:"model"`
	Fingerprint string `json:"fingerprint"` // ok | abnormal | none | ""
	Thinking    string `json:"thinking"`    // ok | abnormal | none | ""
}

// mergeModelChecksByHour 按小时合并检测记录（rows 新的在前），任一渠道异常即为异常。
func mergeModelChecksByHour(rows []model.ModelCheck) []modelCheckHour {
	hours := []modelCheckHour{}
	for _, row := range rows {
		if n := len(hours); n == 0 || hours[n-1].CheckedAt/3600 != row.CreatedAt/3600 {
			hours = append(hours, modelCheckHour{CheckedAt: row.CreatedAt, Model: row.ModelName})
		}
		hour := &hours[len(hours)-1]
		result := &hour.Fingerprint
		if row.Kind == model.ModelCheckKindThinking {
			result = &hour.Thinking
		}
		switch row.Status {
		case model.ModelCheckStatusMismatch, model.ModelCheckStatusLow:
			*result = "abnormal"
		case model.ModelCheckStatusOK:
			if *result != "abnormal" {
				*result = "ok"
			}
		default:
			if *result == "" {
				*result = "none"
			}
		}
	}
	return hours
}

// modelCheckDrawing 是状态页展示的一张鹈鹕，不含渠道信息。
type modelCheckDrawing struct {
	CreatedAt int64  `json:"created_at"`
	Model     string `json:"model"`
	SVG       string `json:"svg"`
}

const (
	modelPelicanShown    = 6
	modelPelicanRoundGap = 5 * 60 // 秒；旧记录里同一轮每个渠道各有一张，相隔不到 5 分钟
)

// pickGroupDrawings 每轮检测只留最新的一张（rows 新的在前）。
func pickGroupDrawings(rows []model.ModelCheck) []modelCheckDrawing {
	var drawings []modelCheckDrawing
	for _, row := range rows {
		n := len(drawings)
		if n >= modelPelicanShown {
			break
		}
		if n > 0 && drawings[n-1].CreatedAt-row.CreatedAt < modelPelicanRoundGap {
			continue
		}
		drawings = append(drawings, modelCheckDrawing{CreatedAt: row.CreatedAt, Model: row.ModelName, SVG: row.Detail})
	}
	return drawings
}

// GetModelCheckDrawing 返回一条鹈鹕测试的 SVG（管理员）。
func GetModelCheckDrawing(c *gin.Context) {
	id, _ := strconv.Atoi(c.Query("id"))
	row, err := model.GetModelCheckDrawing(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "Drawing not found"})
		return
	}
	common.ApiSuccess(c, modelCheckDrawing{CreatedAt: row.CreatedAt, Model: row.ModelName, SVG: row.Detail})
}
