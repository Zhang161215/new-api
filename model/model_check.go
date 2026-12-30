package model

import (
	"github.com/QuantumNous/new-api/common"
)

const (
	ModelCheckKindFingerprint = "fingerprint"
	ModelCheckKindThinking    = "thinking"

	ModelCheckStatusOK       = "ok"       // 与所售模型一致 / 思考正常
	ModelCheckStatusMismatch = "mismatch" // 复测后仍指向另一个模型
	ModelCheckStatusLow      = "low"      // 复测后答题或思考量仍明显偏低
	ModelCheckStatusUnsure   = "unsure"   // 证据不足，不报警
	ModelCheckStatusError    = "error"    // 请求失败，没有得出结论
)

// ModelCheck 是一次降智检测的最终结论。Detail 为各轮明细的 JSON。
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

// ModelCheckTarget 是某渠道近期有真实用量的一个模型。
type ModelCheckTarget struct {
	ChannelId int    `gorm:"column:channel_id"`
	ModelName string `gorm:"column:model_name"`
	Requests  int64  `gorm:"column:requests"`
}

func CreateModelCheck(row *ModelCheck) error {
	return DB.Create(row).Error
}

// GetModelCheckUsage 按用量从高到低返回各渠道的模型。
func GetModelCheckUsage(since int64) ([]ModelCheckTarget, error) {
	var rows []ModelCheckTarget
	err := DB.Model(&QuotaData{}).
		Select("channel_id, model_name, SUM(count) AS requests").
		Where("created_at >= ? AND channel_id > 0", since).
		Group("channel_id, model_name").
		Order("requests DESC, channel_id ASC, model_name ASC").
		Scan(&rows).Error
	return rows, err
}

// GetLatestModelChecks 返回每个渠道、模型、检测项的最近一条结论。
func GetLatestModelChecks() ([]ModelCheck, error) {
	var rows []ModelCheck
	latest := DB.Model(&ModelCheck{}).Select("MAX(id)").Group("channel_id, model_name, kind")
	err := DB.Where("id IN (?)", latest).Order("id DESC").Find(&rows).Error
	return rows, err
}

func GetRecentModelChecks(limit int) ([]ModelCheck, error) {
	var rows []ModelCheck
	err := DB.Order("id DESC").Limit(limit).Find(&rows).Error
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

// GetModelCheckQuotaSince 返回检测消耗（分组倍率口径、官方原价口径）。
func GetModelCheckQuotaSince(since int64) (quota int64, baseQuota int64, err error) {
	var sum struct {
		Quota     int64
		BaseQuota int64
	}
	err = DB.Model(&ModelCheck{}).
		Select("COALESCE(SUM(quota), 0) AS quota, COALESCE(SUM(base_quota), 0) AS base_quota").
		Where("created_at >= ?", since).Scan(&sum).Error
	return sum.Quota, sum.BaseQuota, err
}

func DeleteModelChecksBefore(ts int64) {
	if err := DB.Where("created_at < ?", ts).Delete(&ModelCheck{}).Error; err != nil {
		common.SysError("failed to clean model checks: " + err.Error())
	}
}
