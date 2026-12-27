// Package model — 邀请奖励阶梯比例（本站）：累计充值越多，返利比例越高
package model

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
)

const (
	// AffTierBasisInvitees 按「邀请来的用户累计充值」定档（推广业绩），默认。
	AffTierBasisInvitees = "invitees"
	// AffTierBasisSelf 按「邀请人自己累计充值」定档。
	AffTierBasisSelf = "self"

	affTierMaxCount = 10
)

// AffRebateTier 累计充值达到 MinTopUp 后，下一笔起按 Percent 返。
type AffRebateTier struct {
	MinTopUp float64 `json:"min_topup"`
	Percent  float64 `json:"percent"`
}

// AffRebateTierConfig 选项 AffiliateRebateTiers 的内容。没配置或没启用时，一律按 AffiliateRebatePercent 返。
type AffRebateTierConfig struct {
	Enabled bool            `json:"enabled"`
	Basis   string          `json:"basis"`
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
	if cfg.Basis == "" {
		cfg.Basis = AffTierBasisInvitees
	}
	if cfg.Basis != AffTierBasisInvitees && cfg.Basis != AffTierBasisSelf {
		return nil, errors.New("累计充值的统计口径不正确")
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
		cfg = &AffRebateTierConfig{Basis: AffTierBasisInvitees, Tiers: []AffRebateTier{}}
	}
	affRebateTierConfig.Store(cfg)
}

// GetAffRebateTierConfig 当前生效的阶梯配置（只读，不要改返回值）。
func GetAffRebateTierConfig() *AffRebateTierConfig {
	if cfg := affRebateTierConfig.Load(); cfg != nil {
		return cfg
	}
	return &AffRebateTierConfig{Basis: AffTierBasisInvitees, Tiers: []AffRebateTier{}}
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

// SumAffInviteeTopUps 邀请人名下计入奖励的累计充值：同 IP 不计和已撤销的都不算。
func SumAffInviteeTopUps(inviterId int) (float64, error) {
	var total float64
	err := DB.Model(&AffRebate{}).Select("COALESCE(SUM(top_up_money), 0)").
		Where("inviter_id = ? AND status IN ?", inviterId, affRebateCountedStatuses).Scan(&total).Error
	return total, err
}

// SumSelfTopUps 用户自己的累计钱包充值（实付金额）。买订阅也会留一条 top_ups 记录，但 amount 为 0，不算。
func SumSelfTopUps(userId int) (float64, error) {
	var total float64
	err := DB.Model(&TopUp{}).Select("COALESCE(SUM(money), 0)").
		Where("user_id = ? AND status = ? AND amount > 0", userId, common.TopUpStatusSuccess).Scan(&total).Error
	return total, err
}

// AffRebatePercentFor 邀请人现在生效的比例和对应的累计充值。没启用阶梯时不查库，累计返回 0。
func AffRebatePercentFor(inviterId int) (percent float64, total float64, err error) {
	base := common.AffiliateRebatePercent
	cfg := GetAffRebateTierConfig()
	if !cfg.Enabled {
		return base, 0, nil
	}
	if cfg.Basis == AffTierBasisSelf {
		total, err = SumSelfTopUps(inviterId)
	} else {
		total, err = SumAffInviteeTopUps(inviterId)
	}
	if err != nil {
		return base, 0, err
	}
	return cfg.PercentFor(total, base), total, nil
}

// AffInviterStat 管理端「各邀请人等级」一行。
type AffInviterStat struct {
	InviterId    int     `json:"inviter_id"`
	Username     string  `json:"username" gorm:"-"`
	InviteeCount int64   `json:"invitee_count"`
	InviteeTopUp float64 `json:"invitee_topup" gorm:"column:invitee_topup"`
	RebateMoney  float64 `json:"rebate_money"`
	SelfTopUp    float64 `json:"self_topup" gorm:"-"`
}

const affInviterStatLimit = 500

// ListAffInviterStats 有过奖励记录的邀请人，按名下累计充值从高到低，最多 500 人。
func ListAffInviterStats() ([]*AffInviterStat, error) {
	rows := make([]*AffInviterStat, 0)
	if err := DB.Model(&AffRebate{}).
		Select("inviter_id, COUNT(DISTINCT invitee_id) AS invitee_count, COALESCE(SUM(top_up_money), 0) AS invitee_topup, COALESCE(SUM(rebate_money), 0) AS rebate_money").
		Where("status IN ?", affRebateCountedStatuses).
		Group("inviter_id").Order("invitee_topup DESC").Limit(affInviterStatLimit).
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return rows, nil
	}
	ids := make([]int, 0, len(rows))
	byId := make(map[int]*AffInviterStat, len(rows))
	for _, row := range rows {
		ids = append(ids, row.InviterId)
		byId[row.InviterId] = row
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
