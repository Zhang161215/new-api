package model

import (
	"github.com/QuantumNous/new-api/common"
)

const (
	ModelCheckKindFingerprint = "fingerprint"
	ModelCheckKindThinking    = "thinking"
	ModelCheckKindPelican     = "pelican"

	ModelCheckStatusOK       = "ok"       // 与所售模型一致 / 思考正常
	ModelCheckStatusMismatch = "mismatch" // 复测后仍指向另一个模型
	ModelCheckStatusLow      = "low"      // 复测后答题或思考量仍明显偏低
	ModelCheckStatusUnsure   = "unsure"   // 证据不足，不报警
	ModelCheckStatusError    = "error"    // 请求失败，没有得出结论
	ModelCheckStatusDrawn    = "drawn"    // 鹈鹕测试已画出，只供人工对比
)

// ModelCheck 是一次降智检测的最终结论。Detail 为各轮明细的 JSON，鹈鹕测试存 SVG；列表查询不带 Detail。
type ModelCheck struct {
	Id              int     `json:"id" gorm:"primaryKey"`
	ChannelId       int     `json:"channel_id" gorm:"index:idx_model_check_target,priority:1"`
	ChannelName     string  `json:"channel_name" gorm:"size:255"`
	ChannelGroup    string  `json:"channel_group" gorm:"size:64"`
	ModelName       string  `json:"model_name" gorm:"size:128;index:idx_model_check_target,priority:2"`
	Kind            string  `json:"kind" gorm:"size:16;index:idx_model_check_target,priority:3"`
	Status          string  `json:"status" gorm:"size:16"`
	Expected        string  `json:"expected" gorm:"size:128"`
	Predicted       string  `json:"predicted" gorm:"size:128"`
	Probability     float64 `json:"probability"`
	Correct         int     `json:"correct"`
	Total           int     `json:"total"`
	ReasoningTokens int     `json:"reasoning_tokens"`
	BaselineTokens  int     `json:"baseline_tokens"`
	Rounds          int     `json:"rounds"`
	Quota           int64   `json:"quota"`
	BaseQuota       int64   `json:"base_quota"`
	Message         string  `json:"message" gorm:"size:255"`
	Detail          string  `json:"detail" gorm:"type:text"`
	CreatedAt       int64   `json:"created_at" gorm:"index"`
}

func CreateModelCheck(row *ModelCheck) error {
	return DB.Create(row).Error
}

// GetLatestModelChecks 返回每个渠道、模型、检测项的最近一条结论。
func GetLatestModelChecks() ([]ModelCheck, error) {
	var rows []ModelCheck
	latest := DB.Model(&ModelCheck{}).Select("MAX(id)").Group("channel_id, model_name, kind")
	err := DB.Omit("detail").Where("id IN (?)", latest).Order("id DESC").Find(&rows).Error
	return rows, err
}

func GetRecentModelChecks(limit int) ([]ModelCheck, error) {
	var rows []ModelCheck
	err := DB.Omit("detail").Order("id DESC").Limit(limit).Find(&rows).Error
	return rows, err
}

// GetModelCheckThinkingHistory 返回最近正常的思考 token 数，用作该渠道自己的基准。
func GetModelCheckThinkingHistory(channelId int, modelName string, limit int) ([]int, error) {
	var tokens []int
	err := DB.Model(&ModelCheck{}).
		Where("channel_id = ? AND model_name = ? AND kind = ? AND status = ? AND reasoning_tokens > 0",
			channelId, modelName, ModelCheckKindThinking, ModelCheckStatusOK).
		Order("id DESC").Limit(limit).Pluck("reasoning_tokens", &tokens).Error
	return tokens, err
}

// ModelCheckCostAgg 是一组检测的次数和消耗（分组倍率口径、官方原价口径）。
type ModelCheckCostAgg struct {
	ChannelGroup string
	ModelName    string
	Kind         string
	Checks       int64
	Quota        int64
	BaseQuota    int64
}

const modelCheckCostColumns = "COUNT(*) AS checks, COALESCE(SUM(quota), 0) AS quota, COALESCE(SUM(base_quota), 0) AS base_quota"

// GetModelCheckCostByGroup 返回 since 之后各分组的检测消耗。
func GetModelCheckCostByGroup(since int64) (map[string]ModelCheckCostAgg, error) {
	var rows []ModelCheckCostAgg
	err := DB.Model(&ModelCheck{}).Select("channel_group, "+modelCheckCostColumns).
		Where("created_at >= ?", since).Group("channel_group").Scan(&rows).Error
	result := make(map[string]ModelCheckCostAgg, len(rows))
	for _, row := range rows {
		result[row.ChannelGroup] = row
	}
	return result, err
}

// GetModelCheckCostByKind 返回 since 之后各分组、模型、检测项的消耗，不含请求失败的记录，用来估算单次费用。
func GetModelCheckCostByKind(since int64) ([]ModelCheckCostAgg, error) {
	var rows []ModelCheckCostAgg
	err := DB.Model(&ModelCheck{}).Select("channel_group, model_name, kind, "+modelCheckCostColumns).
		Where("created_at >= ? AND status <> ?", since, ModelCheckStatusError).
		Group("channel_group, model_name, kind").Scan(&rows).Error
	return rows, err
}

func DeleteModelChecksBefore(ts int64) {
	if err := DB.Where("created_at < ?", ts).Delete(&ModelCheck{}).Error; err != nil {
		common.SysError("failed to clean model checks: " + err.Error())
	}
}

// GetModelCheckHistory 返回指定渠道、模型在 since 之后的检测记录，新的在前。
func GetModelCheckHistory(channelIds []int, modelName string, since int64) ([]ModelCheck, error) {
	var rows []ModelCheck
	if len(channelIds) == 0 {
		return rows, nil
	}
	err := DB.Omit("detail").
		Where("channel_id IN ? AND model_name = ? AND kind <> ? AND created_at >= ?", channelIds, modelName, ModelCheckKindPelican, since).
		Order("id desc").Limit(500).Find(&rows).Error
	return rows, err
}

// GetModelCheckDrawings 返回指定渠道、模型最近画出的鹈鹕，新的在前。
func GetModelCheckDrawings(channelIds []int, modelName string, limit int) ([]ModelCheck, error) {
	var rows []ModelCheck
	if len(channelIds) == 0 {
		return rows, nil
	}
	err := DB.Where("channel_id IN ? AND model_name = ? AND kind = ? AND status = ?",
		channelIds, modelName, ModelCheckKindPelican, ModelCheckStatusDrawn).
		Order("id desc").Limit(limit).Find(&rows).Error
	return rows, err
}

func GetModelCheckDrawing(id int) (*ModelCheck, error) {
	var row ModelCheck
	err := DB.Where("id = ? AND kind = ? AND status = ?", id, ModelCheckKindPelican, ModelCheckStatusDrawn).First(&row).Error
	return &row, err
}
