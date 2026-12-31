package controller

import (
	"math/rand/v2"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestModelCheckExpected(t *testing.T) {
	reference := []string{"gpt-6-astra", "gpt-6.3-astra", "claude-opus-5.5", "claude-haiku-4.5", "deepseek-v4.1-flash-1214"}
	cases := map[string]string{
		"gpt-6.3-astra":             "gpt-6.3-astra",
		"gpt-6.1-sol":               "gpt-6-astra",
		"claude-opus-5-5":           "claude-opus-5.5",
		"claude-opus-5.5":           "claude-opus-5.5",
		"claude-haiku-4-5-20251001": "claude-haiku-4.5",
		"deepseek-v4.1-flash-1214":  "deepseek-v4.1-flash-1214",
		"gpt-reserve":               "",
	}
	for name, want := range cases {
		assert.Equal(t, want, modelCheckExpected(name, reference), name)
	}
}

func TestConcludeFingerprint(t *testing.T) {
	match := modelCheckRound{Verdict: "match", Predicted: "a", Probability: 0.9}
	otherB := modelCheckRound{Verdict: "other", Predicted: "b", Probability: 0.9}
	otherC := modelCheckRound{Verdict: "other", Predicted: "c", Probability: 0.9}
	unsure := modelCheckRound{Verdict: "unsure", Predicted: "a", Probability: 0.3}
	cases := []struct {
		name   string
		rounds []modelCheckRound
		status string
		done   bool
	}{
		{"first match passes", []modelCheckRound{match}, model.ModelCheckStatusOK, true},
		{"one suspicious round never alerts", []modelCheckRound{otherB}, model.ModelCheckStatusUnsure, false},
		{"two rounds agreeing confirm", []modelCheckRound{otherB, otherB}, model.ModelCheckStatusMismatch, true},
		{"different names do not confirm", []modelCheckRound{otherB, otherC, unsure}, model.ModelCheckStatusUnsure, true},
		{"confirm across a match", []modelCheckRound{otherB, match, otherB}, model.ModelCheckStatusMismatch, true},
		{"recover after a suspicious round", []modelCheckRound{otherB, match, match}, model.ModelCheckStatusOK, true},
		{"split result stays unsure", []modelCheckRound{otherB, unsure, match}, model.ModelCheckStatusUnsure, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			status, _, done := concludeFingerprint(tc.rounds)
			assert.Equal(t, tc.status, status)
			assert.Equal(t, tc.done, done)
		})
	}
}

func TestJudgeThinkingRound(t *testing.T) {
	assert.Equal(t, "ok", judgeThinkingRound(2, 3, 900, 0))
	assert.Equal(t, "low", judgeThinkingRound(1, 3, 900, 0))
	assert.Equal(t, "low", judgeThinkingRound(3, 3, 300, 1000))
	assert.Equal(t, "ok", judgeThinkingRound(3, 3, 400, 1000))
	assert.Equal(t, "ok", judgeThinkingRound(3, 3, 0, 1000), "upstream does not report reasoning tokens")
}

func TestThinkingQuestionAnswerIsReachable(t *testing.T) {
	first, answer := newThinkingQuestion(rand.New(rand.NewPCG(1, 2)))
	again, same := newThinkingQuestion(rand.New(rand.NewPCG(1, 2)))
	assert.Equal(t, first, again)
	assert.Equal(t, answer, same)
	found := modelCheckAnswer.FindStringSubmatch("过程略\n**答案：** 512")
	require.Len(t, found, 2)
	assert.Equal(t, "512", found[1])
}

func TestModelCheckReplyText(t *testing.T) {
	cases := map[string]string{
		"openai":    "data: {\"choices\":[{\"delta\":{\"content\":\"1, 2\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"reasoning_content\":\"9\"}}]}\n\ndata: [DONE]\n",
		"responses": "event: x\ndata: {\"type\":\"response.reasoning_summary_text.delta\",\"delta\":\"9\"}\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"1, 2\"}\n",
		"claude":    "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"9\"}}\n\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"1, 2\"}}\n",
		"gemini":    "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"9\",\"thought\":true},{\"text\":\"1, 2\"}]}}]}\n",
	}
	for name, body := range cases {
		assert.Equal(t, "1, 2", modelCheckReplyText([]byte(body)), name)
	}
}

func TestBuildTestRequestCarriesPrompt(t *testing.T) {
	opts := channelTestOptions{prompt: `写 "300" 个数`, reasoningEffort: "high", maxTokens: 8192}
	responses, ok := buildTestRequestWithOptions("m", string(constant.EndpointTypeOpenAIResponse), nil, true, opts).(*dto.OpenAIResponsesRequest)
	require.True(t, ok)
	assert.JSONEq(t, `[{"role":"user","content":"写 \"300\" 个数"}]`, string(responses.Input))
	require.NotNil(t, responses.Reasoning)
	assert.Equal(t, "high", responses.Reasoning.Effort)

	probe, ok := buildTestRequestWithOptions("m", string(constant.EndpointTypeOpenAIResponse), nil, true, channelTestOptions{reasoningEffort: "low"}).(*dto.OpenAIResponsesRequest)
	require.True(t, ok)
	assert.JSONEq(t, `[{"role":"user","content":"hi"}]`, string(probe.Input))
	assert.Nil(t, probe.Reasoning, "existing health probes keep their request unchanged")
}

func TestSummarizeGroupModelChecks(t *testing.T) {
	channels := []*model.Channel{{Id: 1}, {Id: 2}}
	rows := []model.ModelCheck{
		{ChannelId: 1, ModelName: "m", Kind: "fingerprint", Status: "ok", CreatedAt: 10},
		{ChannelId: 2, ModelName: "m", Kind: "fingerprint", Status: "error", CreatedAt: 30},
		{ChannelId: 2, ModelName: "old-model", Kind: "fingerprint", Status: "mismatch", CreatedAt: 40},
		{ChannelId: 9, ModelName: "m", Kind: "fingerprint", Status: "mismatch", CreatedAt: 50},
	}
	view := summarizeGroupModelChecks("g", channels, "m", rows)
	assert.Equal(t, "ok", view.Status, "other models and channels outside the group are ignored")
	assert.EqualValues(t, 10, view.CheckedAt)
	assert.Len(t, view.Checks, 2)

	rows = append(rows, model.ModelCheck{ChannelId: 2, ModelName: "m", Kind: "thinking", Status: "low", CreatedAt: 60})
	assert.Equal(t, "abnormal", summarizeGroupModelChecks("g", channels, "m", rows).Status)
	assert.Equal(t, "none", summarizeGroupModelChecks("g", channels, "m", nil).Status)
}

func TestMergeModelChecksByHour(t *testing.T) {
	hours := mergeModelChecksByHour([]model.ModelCheck{
		{ModelName: "m", Kind: "fingerprint", Status: "error", CreatedAt: 7300},
		{ModelName: "m", Kind: "thinking", Status: "ok", CreatedAt: 3700},
		{ModelName: "m", Kind: "fingerprint", Status: "ok", CreatedAt: 3690},
		{ModelName: "m", Kind: "fingerprint", Status: "mismatch", CreatedAt: 3680},
		{ModelName: "m", Kind: "fingerprint", Status: "ok", CreatedAt: 3670},
	})
	assert.Equal(t, []modelCheckHour{
		{CheckedAt: 7300, Model: "m", Fingerprint: "none"},
		{CheckedAt: 3700, Model: "m", Fingerprint: "abnormal", Thinking: "ok"},
	}, hours)
}

func TestExtractPelicanSVG(t *testing.T) {
	const ns = `xmlns="http://www.w3.org/2000/svg"`
	assert.Equal(t, `<svg `+ns+` viewBox="0 0 9 9"><circle r="1"/></svg>`,
		extractPelicanSVG("Here:\n```svg\n<svg viewBox=\"0 0 9 9\"><circle r=\"1\"/></svg>\n```"))
	assert.Equal(t, `<svg `+ns+`></svg>`, extractPelicanSVG(`<svg `+ns+`></svg>`))
	assert.Empty(t, extractPelicanSVG("I cannot draw"))
	assert.Empty(t, extractPelicanSVG(`<svg><g></svg>`), "broken markup cannot be displayed")
	assert.Empty(t, extractPelicanSVG("<svg>"+strings.Repeat("a", pelicanMaxSVGBytes)+"</svg>"))
}

func TestModelCheckLastRunsRetriesFailedChecksEarly(t *testing.T) {
	const now = 1_000_000
	hour := int64(time.Hour.Seconds())
	latest := []model.ModelCheck{
		{ChannelId: 1, ModelName: "m", Kind: model.ModelCheckKindFingerprint, Status: model.ModelCheckStatusOK, CreatedAt: now - 60},
		{ChannelId: 1, ModelName: "m", Kind: model.ModelCheckKindThinking, Status: model.ModelCheckStatusError, CreatedAt: now},
		{ChannelId: 2, ModelName: "m", Kind: model.ModelCheckKindFingerprint, Status: model.ModelCheckStatusError, CreatedAt: now},
		{ChannelId: 2, ModelName: "m", Kind: model.ModelCheckKindThinking, Status: model.ModelCheckStatusOK, CreatedAt: now - 6*hour},
		{ChannelId: 3, ModelName: "m", Kind: model.ModelCheckKindPelican, Status: model.ModelCheckStatusDrawn, CreatedAt: now},
	}
	assert.Equal(t, map[string]int64{"1/m": now - 60, "2/m": now - 5*hour}, modelCheckLastRuns(latest, 6*time.Hour))
	assert.Equal(t, int64(now), modelCheckLastRuns(latest, time.Hour)["2/m"])
}

func TestModelCheckCostIsAddedToProbeCost(t *testing.T) {
	probes := map[string]model.GroupHealthProbeCostAgg{"a": {ProbeCount: 4, TotalQuota: 100, BaseQuota: 200}, "gone": {TotalQuota: 7}}
	checks := map[string]model.ModelCheckCostAgg{"a": {Checks: 3, Quota: 1000, BaseQuota: 3000}, "b": {Checks: 1, Quota: 50, BaseQuota: 50}, "gone": {Quota: 9}}
	bucket := buildCostBucket([]string{"a", "b"}, probes, checks)
	assert.Equal(t, int64(1150), bucket.TotalQuota)
	assert.Equal(t, int64(3250), bucket.BaseQuota)
	assert.Equal(t, int64(4), bucket.ProbeCount)
	assert.Equal(t, int64(4), bucket.CheckCount)
	assert.InDelta(t, quotaToUSD(1050), bucket.CheckCostUSD, 1e-9)

	round := estimateModelCheckRound([]model.ModelCheckCostAgg{
		{ChannelGroup: "a", ModelName: "m", Kind: model.ModelCheckKindFingerprint, Checks: 2, Quota: 1000, BaseQuota: 2000},
		{ChannelGroup: "a", ModelName: "m", Kind: model.ModelCheckKindPelican, Checks: 1, Quota: 300, BaseQuota: 600},
		{ChannelGroup: "a", ModelName: "other", Kind: model.ModelCheckKindFingerprint, Checks: 1, Quota: 9999},
	}, "a", "m", 3)
	assert.InDelta(t, quotaToUSD(1500), round.USD, 1e-9)
	assert.InDelta(t, quotaToUSD(3000), round.BaseUSD, 1e-9)
	assert.InDelta(t, quotaToUSD(300), round.PelicanUSD, 1e-9)
}

func TestGroupPelicanIsDrawnOncePerRound(t *testing.T) {
	channels := []*model.Channel{{Id: 1}, {Id: 2}, {Id: 3}}
	order := func(latest ...model.ModelCheck) []int {
		ids := []int{}
		for _, ch := range pelicanChannelOrder(channels, 2, "m", latest) {
			ids = append(ids, ch.Id)
		}
		return ids
	}
	assert.Equal(t, []int{2, 1, 3}, order())
	assert.Equal(t, []int{1, 3, 2}, order(model.ModelCheck{ChannelId: 2, ModelName: "m", Kind: model.ModelCheckKindPelican, Status: model.ModelCheckStatusUnsure}))

	times := []int64{}
	for _, d := range pickGroupDrawings([]model.ModelCheck{{CreatedAt: 10_026}, {CreatedAt: 10_000}, {CreatedAt: 5_041}, {CreatedAt: 5_000}}) {
		times = append(times, d.CreatedAt)
	}
	assert.Equal(t, []int64{10_026, 5_041}, times)
}
