package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestDashboardInputTokens(t *testing.T) {
	claude := NewLogOther()
	claude.SetPublic("claude", true)
	anthropic := NewLogOther()
	anthropic.SetPublic("usage_semantic", "anthropic")
	openai := NewLogOther()
	openai.SetPublic("cache_tokens", 300)

	p := RecordConsumeLogParams{PromptTokens: 100, CompletionTokens: 20}
	require.Equal(t, 100+300+40, dashboardInputTokens(p, claude, 300, 40))
	require.Equal(t, 100+300+40, dashboardInputTokens(p, anthropic, 300, 40))
	// OpenAI / Gemini 的 prompt 已含缓存
	require.Equal(t, 100, dashboardInputTokens(p, openai, 300, 40))
	require.Equal(t, 100, dashboardInputTokens(p, nil, 300, 40))
	// 结算路径给出的确切值优先
	p.InputTokensTotal = 999
	require.Equal(t, 999, dashboardInputTokens(p, openai, 300, 40))
}

// 看板缓存聚合与落库都要带上输入 / 输出两列（PG / MySQL 的建列与查询见 br-work/dbmatrix-dash.sh）。
func TestQuotaDataInputOutputAggregateAndPersist(t *testing.T) {
	truncateTables(t)
	CacheQuotaDataLock.Lock()
	CacheQuotaData = make(map[string]*QuotaData)
	CacheQuotaDataLock.Unlock()

	base := QuotaDataLogParams{UserID: 9, Username: "u9", ModelName: "m", CreatedAt: 7200 + 10, Quota: 5,
		TokenUsed: 150, InputTokens: 120, OutputTokens: 30, CacheReadTokens: 100, CacheCreationTokens: 10}
	LogQuotaData(base)
	LogQuotaData(base)
	SaveQuotaDataCache()
	LogQuotaData(base) // 第二次落库走 increaseQuotaData
	SaveQuotaDataCache()

	rows, err := GetQuotaDataByUserId(9, 0, 1<<40)
	require.NoError(t, err)
	require.Len(t, rows, 1)
	require.Equal(t, 3, rows[0].Count)
	require.Equal(t, 450, rows[0].TokenUsed)
	require.EqualValues(t, 360, rows[0].InputTokens)
	require.EqualValues(t, 90, rows[0].OutputTokens)
	require.EqualValues(t, 300, rows[0].CacheReadTokens)

	all, err := GetAllQuotaDates(0, 1<<40, "")
	require.NoError(t, err)
	require.Len(t, all, 1)
	require.EqualValues(t, 360, all[0].InputTokens)
	byUser, err := GetQuotaDataGroupByUser(0, 1<<40)
	require.NoError(t, err)
	require.Len(t, byUser, 1)
	require.EqualValues(t, 90, byUser[0].OutputTokens)
}

// 本站：数据看板「分组分析」——同一模型同一小时在不同分组的用量要分开返回，并带上 use_group
func TestQuotaDataSplitByGroup(t *testing.T) {
	truncateTables(t)
	CacheQuotaDataLock.Lock()
	CacheQuotaData = make(map[string]*QuotaData)
	CacheQuotaDataLock.Unlock()

	a := QuotaDataLogParams{UserID: 9, Username: "u9", ModelName: "m", UseGroup: "ga", CreatedAt: 7200 + 10, Quota: 5,
		TokenUsed: 150, InputTokens: 120, OutputTokens: 30}
	b := a
	b.UseGroup = "gb"
	b.Quota = 7
	LogQuotaData(a)
	LogQuotaData(a)
	LogQuotaData(b)
	SaveQuotaDataCache()

	byGroup := func(rows []*QuotaData) map[string]*QuotaData {
		m := map[string]*QuotaData{}
		for _, r := range rows {
			m[r.UseGroup] = r
		}
		return m
	}
	self, err := GetQuotaDataByUserId(9, 0, 1<<40)
	require.NoError(t, err)
	require.Len(t, self, 2)
	g := byGroup(self)
	require.Equal(t, 2, g["ga"].Count)
	require.Equal(t, 10, g["ga"].Quota)
	require.Equal(t, 7, g["gb"].Quota)

	all, err := GetAllQuotaDates(0, 1<<40, "")
	require.NoError(t, err)
	require.Len(t, all, 2)
	require.Equal(t, 10, byGroup(all)["ga"].Quota)

	one, err := GetAllQuotaDates(0, 1<<40, "u9")
	require.NoError(t, err)
	require.Len(t, one, 2)
	require.Equal(t, 7, byGroup(one)["gb"].Quota)
}

func TestQuotaDataGroupByToken(t *testing.T) {
	truncateTables(t)
	CacheQuotaDataLock.Lock()
	CacheQuotaData = make(map[string]*QuotaData)
	CacheQuotaDataLock.Unlock()

	t1 := Token{UserId: 9, Key: "tok-key-1", Name: "Claude Code 主力", Status: common.TokenStatusEnabled}
	t2 := Token{UserId: 9, Key: "tok-key-2", Name: "已删测试令牌", Status: common.TokenStatusEnabled}
	t3 := Token{UserId: 10, Key: "tok-key-3", Name: "其他用户令牌", Status: common.TokenStatusEnabled}
	require.NoError(t, DB.Create(&t1).Error)
	require.NoError(t, DB.Create(&t2).Error)
	require.NoError(t, DB.Create(&t3).Error)
	require.NoError(t, DB.Delete(&t2).Error) // 软删除后仍能带出名称与删除标记

	LogQuotaData(QuotaDataLogParams{
		UserID: 9, Username: "u9", ModelName: "claude-sonnet-4-5", UseGroup: "claude-pro",
		TokenID: t1.Id, CreatedAt: 7200 + 5, Quota: 100, TokenUsed: 500, InputTokens: 400, OutputTokens: 100,
	})
	LogQuotaData(QuotaDataLogParams{
		UserID: 9, Username: "u9", ModelName: "gpt-4o", UseGroup: "claude-pro",
		TokenID: t1.Id, CreatedAt: 7200 + 20, Quota: 50, TokenUsed: 200, InputTokens: 150, OutputTokens: 50,
	})
	LogQuotaData(QuotaDataLogParams{
		UserID: 9, Username: "u9", ModelName: "deepseek-chat", UseGroup: "default",
		TokenID: t2.Id, CreatedAt: 7200 + 30, Quota: 30, TokenUsed: 120, InputTokens: 100, OutputTokens: 20,
	})
	LogQuotaData(QuotaDataLogParams{
		UserID: 10, Username: "u10", ModelName: "gpt-4o", UseGroup: "default",
		TokenID: t3.Id, CreatedAt: 7200 + 40, Quota: 80, TokenUsed: 300, InputTokens: 200, OutputTokens: 100,
	})
	SaveQuotaDataCache()

	// 用户 9 只看到自己的 2 个令牌（t1 两个模型在同一小时同一分组聚合为一条）
	selfRows, err := GetQuotaDataGroupByToken(0, 1<<40, "", 9)
	require.NoError(t, err)
	require.Len(t, selfRows, 2)
	byId := map[int]*TokenQuotaData{}
	for _, r := range selfRows {
		byId[r.TokenID] = r
	}
	require.Equal(t, "Claude Code 主力", byId[t1.Id].TokenName)
	require.False(t, byId[t1.Id].TokenDeleted)
	require.Equal(t, 150, byId[t1.Id].Quota)
	require.Equal(t, 2, byId[t1.Id].Count)
	require.Equal(t, "已删测试令牌", byId[t2.Id].TokenName)
	require.True(t, byId[t2.Id].TokenDeleted)
	require.Equal(t, 30, byId[t2.Id].Quota)

	// 管理员全站可以看到 3 个令牌
	allRows, err := GetQuotaDataGroupByToken(0, 1<<40, "", 0)
	require.NoError(t, err)
	require.Len(t, allRows, 3)

	// 管理员按 username 过滤只返回 u10
	u10Rows, err := GetQuotaDataGroupByToken(0, 1<<40, "u10", 0)
	require.NoError(t, err)
	require.Len(t, u10Rows, 1)
	require.Equal(t, "其他用户令牌", u10Rows[0].TokenName)
}
