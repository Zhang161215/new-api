package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

// channelGroupFilter 带 in_channel=true 时只保留渠道里有的分组（日志筛选用），不带则全部保留。
func channelGroupFilter(c *gin.Context) (func(string) bool, error) {
	if c.Query("in_channel") != "true" {
		return func(string) bool { return true }, nil
	}
	names, err := model.GetChannelGroupNames()
	if err != nil {
		return nil, err
	}
	return func(name string) bool { return names[name] }, nil
}

func GetGroups(c *gin.Context) {
	keep, err := channelGroupFilter(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	groupNames := make([]string, 0)
	for groupName := range ratio_setting.GetGroupRatioCopy() {
		if !keep(groupName) {
			continue
		}
		groupNames = append(groupNames, groupName)
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    groupNames,
	})
}

func GetUserGroups(c *gin.Context) {
	keep, err := channelGroupFilter(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	usableGroups := make(map[string]map[string]any)
	userGroup := ""
	userId := c.GetInt("id")
	userGroup, _ = model.GetUserGroup(userId, false)
	userUsableGroups := service.GetUserUsableGroups(userGroup)
	activeGroups, _ := model.GetActiveSubscriptionUpgradeGroups(userId)
	for groupName, _ := range ratio_setting.GetGroupRatioCopy() {
		// UserUsableGroups contains the groups that the user can use
		if desc, ok := userUsableGroups[groupName]; ok && keep(groupName) {
			info := map[string]any{
				"ratio": service.GetUserGroupRatioWithActiveSubs(userGroup, groupName, activeGroups),
				"desc":  desc,
			}
			// 正在享受特价：带上原倍率和结束时间，令牌页显示用。被套餐覆盖的不算
			if promotion, ok := ratio_setting.ActiveGroupPromotion(groupName); ok &&
				!ratio_setting.UsingGroupCoveredByActiveSubs(groupName, activeGroups) {
				if base, _ := ratio_setting.ResolveWalletBaseGroupRatio(userGroup, groupName); promotion.Ratio < base {
					info["base_ratio"] = base
					info["promo_end_at"] = promotion.EndAt
				}
			}
			usableGroups[groupName] = info
		}
	}
	if _, ok := userUsableGroups["auto"]; ok {
		usableGroups["auto"] = map[string]any{
			"ratio": "auto",
			"desc":  setting.GetUsableGroupDescription("auto"),
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    usableGroups,
	})
}
