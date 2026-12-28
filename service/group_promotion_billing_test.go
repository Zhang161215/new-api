package service

import (
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

// 特价期内：普通用户和有专属折扣的用户，钱包都按特价预扣和结算；过期后恢复原倍率。
func TestGroupPromotionWalletBilling(t *testing.T) {
	oldRatio, oldGG, oldPromo := ratio_setting.GroupRatio2JSONString(), ratio_setting.GroupGroupRatio2JSONString(), ratio_setting.GroupPromotions2JSONString()
	t.Cleanup(func() {
		_ = ratio_setting.UpdateGroupRatioByJSONString(oldRatio)
		_ = ratio_setting.UpdateGroupGroupRatioByJSONString(oldGG)
		_ = ratio_setting.UpdateGroupPromotionsByJSONString(oldPromo)
	})
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":1,"gpt":0.2}`))
	require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(`{"vip":{"gpt":0.16}}`))

	bill := func(userGroup string) (float64, int) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		info := &relaycommon.RelayInfo{UserId: 987654, UserGroup: userGroup, UsingGroup: "gpt"}
		info.PriceData.GroupRatioInfo = HandleGroupRatio(c, info)
		pre := int(100000 * info.PriceData.GroupRatioInfo.GroupRatio)
		pre = switchRatioForFundingFallback(c, info, pre, true)
		return info.PriceData.GroupRatioInfo.GroupRatio, pre
	}
	check := func(userGroup string, ratio float64) {
		t.Helper()
		got, pre := bill(userGroup)
		require.InDelta(t, ratio, got, 1e-9)
		require.InDelta(t, 100000*ratio, pre, 1)
	}

	now := time.Now().Unix()
	require.NoError(t, ratio_setting.UpdateGroupPromotionsByJSONString(fmt.Sprintf(`{"gpt":{"ratio":0.1,"start_at":%d,"end_at":%d}}`, now-10, now+600)))
	check("default", 0.1)
	check("vip", 0.1)

	require.NoError(t, ratio_setting.UpdateGroupPromotionsByJSONString(fmt.Sprintf(`{"gpt":{"ratio":0.1,"start_at":%d,"end_at":%d}}`, now-600, now-10)))
	check("default", 0.2)
	check("vip", 0.16)
}
