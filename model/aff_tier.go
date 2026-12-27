// Package model — 邀请奖励阶梯比例（本站）：累计充值越多，返利比例越高
package model

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"sync/atomic"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const affTierMaxCount = 10

// AffRebateTier 邀请人自己的累计钱包充值达到 MinTopUp 后，下一笔起按 Percent 返。
type AffRebateTier struct {
	MinTopUp float64 `json:"min_topup"`
	Percent  float64 `json:"percent"`
}

// AffRebateTierConfig 选项 AffiliateRebateTiers 的内容。没配置或没启用时，一律按 AffiliateRebatePercent 返。
type AffRebateTierConfig struct {
	Enabled bool            `json:"enabled"`
	Tiers   []AffRebateTier `json:"tiers"`
}

var affRebateTierConfig atomic.Pointer[AffRebateTierConfig]

// ParseAffRebateTierConfig 解析并校验；空串等于没配置。
func ParseAffRebateTierConfig(raw string) (*AffRebateTierConfig, error) {
	cfg := &AffRebateTierConfig{}
	if strings.TrimSpace(raw) != "" {
		if err := common.UnmarshalJsonStr(raw, cfg); err != nil {
			return nil, errors.New("阶梯比例格式不正确")
		}
	}
	if cfg.Tiers == nil {
		cfg.Tiers = []AffRebateTier{}
	}
	if len(cfg.Tiers) > affTierMaxCount {
		return nil, fmt.Errorf("阶梯最多 %d 档", affTierMaxCount)
	}
	if cfg.Enabled && len(cfg.Tiers) == 0 {
		return nil, errors.New("启用阶梯比例前，至少要添加一档")
	}
	for i, tier := range cfg.Tiers {
		if !(tier.MinTopUp > 0) || math.IsInf(tier.MinTopUp, 0) {
			return nil, fmt.Errorf("第 %d 档的累计充值必须大于 0", i+1)
		}
		if !(tier.Percent > 0 && tier.Percent <= 100) {
			return nil, fmt.Errorf("第 %d 档的比例必须在 0 到 100 之间", i+1)
		}
		if i > 0 && tier.MinTopUp <= cfg.Tiers[i-1].MinTopUp {
			return nil, fmt.Errorf("第 %d 档的累计充值必须大于上一档", i+1)
		}
		if i > 0 && tier.Percent <= cfg.Tiers[i-1].Percent {
			return nil, fmt.Errorf("第 %d 档的比例必须大于上一档", i+1)
		}
	}
	return cfg, nil
}

// SetAffRebateTierConfig 选项加载 / 更新时调用。内容有问题就当没启用，不影响基础比例。
func SetAffRebateTierConfig(raw string) {
	cfg, err := ParseAffRebateTierConfig(raw)
	if err != nil {
		common.SysError("invalid AffiliateRebateTiers, tiers disabled: " + err.Error())
		cfg = &AffRebateTierConfig{Tiers: []AffRebateTier{}}
	}
	affRebateTierConfig.Store(cfg)
}

// GetAffRebateTierConfig 当前生效的阶梯配置（只读，不要改返回值）。
func GetAffRebateTierConfig() *AffRebateTierConfig {
	if cfg := affRebateTierConfig.Load(); cfg != nil {
		return cfg
	}
	return &AffRebateTierConfig{Tiers: []AffRebateTier{}}
}

// PercentFor 累计充值 total 对应的比例；比例不会低于基础比例 base。
func (cfg *AffRebateTierConfig) PercentFor(total, base float64) float64 {
	percent := base
	if !cfg.Enabled {
		return percent
	}
	for _, tier := range cfg.Tiers {
		// 金额累加有浮点误差，差不到半分钱算达到
		if total+0.005 >= tier.MinTopUp && tier.Percent > percent {
			percent = tier.Percent
		}
	}
	return percent
}

// SumSelfTopUps 用户自己的累计钱包充值（实付金额）。买订阅也会留一条 top_ups 记录，但 amount 为 0，不算。
func SumSelfTopUps(userId int) (float64, error) {
	var total float64
	err := DB.Model(&TopUp{}).Select("COALESCE(SUM(money), 0)").
		Where("user_id = ? AND status = ? AND amount > 0", userId, common.TopUpStatusSuccess).Scan(&total).Error
	return total, err
}

// AffCustomRate 手动给某个邀请人设的固定比例，优先于基础比例和阶梯；0 表示不给奖励。
type AffCustomRate struct {
	UserId     int     `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Percent    float64 `json:"percent"`
	Remark     string  `json:"remark" gorm:"type:varchar(255)"`
	OperatorId int     `json:"operator_id"`
	UpdatedAt  int64   `json:"updated_at"`
}

func (AffCustomRate) TableName() string {
	return "aff_custom_rates"
}

// GetAffCustomRate 没设置过返回 nil。
func GetAffCustomRate(userId int) (*AffCustomRate, error) {
	var rows []AffCustomRate
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return &rows[0], nil
}

// SetAffCustomRate 新增或覆盖。
func SetAffCustomRate(rate *AffCustomRate) error {
	if !(rate.Percent >= 0 && rate.Percent <= 100) {
		return errors.New("比例必须在 0 到 100 之间")
	}
	if utf8.RuneCountInString(rate.Remark) > 100 {
		return errors.New("备注最多 100 个字")
	}
	var count int64
	if err := DB.Model(&User{}).Where("id = ?", rate.UserId).Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return errors.New("用户不存在")
	}
	rate.UpdatedAt = common.GetTimestamp()
	return DB.Save(rate).Error
}

// DeleteAffCustomRate 取消手动比例，恢复按规则算。返回是否真的删了。
func DeleteAffCustomRate(userId int) (bool, error) {
	res := DB.Where("user_id = ?", userId).Delete(&AffCustomRate{})
	return res.RowsAffected > 0, res.Error
}

// AffRate 邀请人现在生效的比例。
type AffRate struct {
	Percent float64
	Total   float64 // 自己的累计钱包充值；手动比例或没启用阶梯时不查，为 0
	Custom  bool    // 手动设置的
}

// AffRateFor 优先级：手动设置 > 阶梯 > 基础比例。出错时 Percent 仍是基础比例。
func AffRateFor(inviterId int) (AffRate, error) {
	rate := AffRate{Percent: common.AffiliateRebatePercent}
	custom, err := GetAffCustomRate(inviterId)
	if err != nil {
		return rate, err
	}
	if custom != nil {
		return AffRate{Percent: custom.Percent, Custom: true}, nil
	}
	cfg := GetAffRebateTierConfig()
	if !cfg.Enabled {
		return rate, nil
	}
	total, err := SumSelfTopUps(inviterId)
	if err != nil {
		return rate, err
	}
	rate.Total = total
	rate.Percent = cfg.PercentFor(total, rate.Percent)
	return rate, nil
}

// AffInviterStat 管理端「各邀请人的比例」一行。
type AffInviterStat struct {
	InviterId     int      `json:"inviter_id"`
	Username      string   `json:"username" gorm:"-"`
	InviteeCount  int64    `json:"invitee_count"`
	InviteeTopUp  float64  `json:"invitee_topup" gorm:"column:invitee_topup"`
	RebateMoney   float64  `json:"rebate_money"`
	SelfTopUp     float64  `json:"self_topup" gorm:"-"`
	CustomPercent *float64 `json:"custom_percent" gorm:"-"` // nil = 按规则
	CustomRemark  string   `json:"custom_remark" gorm:"-"`
}

const affInviterStatLimit = 500

// ListAffInviterStats 手动设过比例的人排最前，其余是有过奖励记录的邀请人（按好友累计充值从高到低，最多 500 人）。
func ListAffInviterStats() ([]*AffInviterStat, error) {
	var customs []AffCustomRate
	if err := DB.Order("updated_at DESC").Find(&customs).Error; err != nil {
		return nil, err
	}
	var stats []*AffInviterStat
	if err := DB.Model(&AffRebate{}).
		Select("inviter_id, COUNT(DISTINCT invitee_id) AS invitee_count, COALESCE(SUM(top_up_money), 0) AS invitee_topup, COALESCE(SUM(rebate_money), 0) AS rebate_money").
		Where("status IN ?", affRebateCountedStatuses).
		Group("inviter_id").Order("invitee_topup DESC").Scan(&stats).Error; err != nil {
		return nil, err
	}
	statBy := make(map[int]*AffInviterStat, len(stats))
	for _, stat := range stats {
		statBy[stat.InviterId] = stat
	}
	rows := make([]*AffInviterStat, 0, len(stats)+len(customs))
	byId := make(map[int]*AffInviterStat, len(stats)+len(customs))
	add := func(row *AffInviterStat) {
		rows = append(rows, row)
		byId[row.InviterId] = row
	}
	for i := range customs {
		row := statBy[customs[i].UserId]
		if row == nil {
			row = &AffInviterStat{InviterId: customs[i].UserId}
		}
		row.CustomPercent = &customs[i].Percent
		row.CustomRemark = customs[i].Remark
		add(row)
	}
	for _, stat := range stats {
		if len(rows) >= affInviterStatLimit {
			break
		}
		if stat.CustomPercent == nil {
			add(stat)
		}
	}
	if len(rows) == 0 {
		return rows, nil
	}
	ids := make([]int, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.InviterId)
	}
	var users []User
	if err := DB.Unscoped().Model(&User{}).Select("id, username").Where("id IN ?", ids).Find(&users).Error; err != nil {
		return nil, err
	}
	for _, u := range users {
		byId[u.Id].Username = u.Username
	}
	var selfs []struct {
		UserId int
		Total  float64
	}
	if err := DB.Model(&TopUp{}).Select("user_id, COALESCE(SUM(money), 0) AS total").
		Where("user_id IN ? AND status = ? AND amount > 0", ids, common.TopUpStatusSuccess).
		Group("user_id").Scan(&selfs).Error; err != nil {
		return nil, err
	}
	for _, s := range selfs {
		byId[s.UserId].SelfTopUp = s.Total
	}
	return rows, nil
}
