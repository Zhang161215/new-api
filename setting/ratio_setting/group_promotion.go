package ratio_setting

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/types"
)

// GroupPromotion 分组的临时特价：StartAt <= 现在 < EndAt 时按 Ratio 计费，到点自动恢复原倍率。
type GroupPromotion struct {
	Ratio   float64 `json:"ratio"`
	StartAt int64   `json:"start_at"`
	EndAt   int64   `json:"end_at"`
}

// 选项 GroupPromotions：分组名 → 特价。没有配置就是空。
var groupPromotionMap = types.NewRWMap[string, GroupPromotion]()

func GroupPromotions2JSONString() string {
	return groupPromotionMap.MarshalJSONString()
}

func UpdateGroupPromotionsByJSONString(jsonStr string) error {
	if strings.TrimSpace(jsonStr) == "" {
		jsonStr = "{}"
	}
	return types.LoadFromJsonString(groupPromotionMap, jsonStr)
}

// CheckGroupPromotions 保存前校验。
func CheckGroupPromotions(jsonStr string) error {
	if strings.TrimSpace(jsonStr) == "" {
		return nil
	}
	promotions := make(map[string]GroupPromotion)
	if err := common.UnmarshalJsonStr(jsonStr, &promotions); err != nil {
		return errors.New("分组特价格式不正确")
	}
	for name, p := range promotions {
		if !(p.Ratio > 0) {
			return fmt.Errorf("分组「%s」的特价倍率必须大于 0", name)
		}
		if p.StartAt <= 0 || p.EndAt <= p.StartAt {
			return fmt.Errorf("分组「%s」的特价结束时间必须晚于开始时间", name)
		}
	}
	return nil
}

// ActiveGroupPromotion 分组此刻生效的特价。
func ActiveGroupPromotion(name string) (GroupPromotion, bool) {
	return groupPromotionAt(name, time.Now().Unix())
}

func groupPromotionAt(name string, now int64) (GroupPromotion, bool) {
	p, ok := groupPromotionMap.Get(name)
	if !ok || !(p.Ratio > 0) || now < p.StartAt || now >= p.EndAt {
		return GroupPromotion{}, false
	}
	return p, true
}

// PromotionBaseRatio 钱包按 ratio 计费时，如果用的是特价就返回原倍率，否则返回 0。
// 只比对倍率、不看时间：请求开始时用了特价，刚好到期也要认得出来。
func PromotionBaseRatio(userGroup, usingGroup string, ratio float64) float64 {
	p, ok := groupPromotionMap.Get(usingGroup)
	if !ok || p.Ratio != ratio {
		return 0
	}
	if base, _ := ResolveWalletBaseGroupRatio(userGroup, usingGroup); ratio < base {
		return base
	}
	return 0
}

// ApplyGroupPromotion 特价只降不升：比 ratio 低才用特价。
func ApplyGroupPromotion(name string, ratio float64) float64 {
	if p, ok := ActiveGroupPromotion(name); ok && p.Ratio < ratio {
		return p.Ratio
	}
	return ratio
}
