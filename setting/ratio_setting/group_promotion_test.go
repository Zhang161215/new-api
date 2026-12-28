package ratio_setting

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func setupPromotionTest(t *testing.T, promotions string) {
	oldRatio, oldGG, oldPromo := GroupRatio2JSONString(), GroupGroupRatio2JSONString(), GroupPromotions2JSONString()
	t.Cleanup(func() {
		_ = UpdateGroupRatioByJSONString(oldRatio)
		_ = UpdateGroupGroupRatioByJSONString(oldGG)
		_ = UpdateGroupPromotionsByJSONString(oldPromo)
	})
	require.NoError(t, UpdateGroupRatioByJSONString(`{"gpt":0.15,"claude":0.5,"pkg":0.3}`))
	require.NoError(t, UpdateGroupGroupRatioByJSONString(`{"vip":{"gpt":0.12,"claude":0.05},"pkg":{"pkg":1}}`))
	require.NoError(t, UpdateGroupPromotionsByJSONString(promotions))
}

func TestGroupPromotionPricing(t *testing.T) {
	now := time.Now().Unix()
	setupPromotionTest(t, fmt.Sprintf(`{
		"gpt":{"ratio":0.1,"start_at":%d,"end_at":%d},
		"claude":{"ratio":0.2,"start_at":%d,"end_at":%d},
		"pkg":{"ratio":0.1,"start_at":%d,"end_at":%d}}`, now-60, now+3600, now-60, now+3600, now-60, now+3600))

	require.Equal(t, 0.1, GetGroupRatio("gpt"))
	require.Equal(t, 0.1, GetGroupRatioCopy()["gpt"])
	require.Contains(t, GroupRatio2JSONString(), "0.15") // 后台设置里仍是原价

	r, special := ResolveWalletGroupRatio("default", "gpt", nil)
	require.Equal(t, 0.1, r)
	require.False(t, special)
	// 专属价比特价贵：用特价；专属价更便宜：保留专属价
	r, special = ResolveWalletGroupRatio("vip", "gpt", nil)
	require.Equal(t, 0.1, r)
	require.False(t, special)
	r, special = ResolveWalletGroupRatio("vip", "claude", nil)
	require.Equal(t, 0.05, r)
	require.True(t, special)

	base, _ := ResolveWalletBaseGroupRatio("default", "gpt")
	require.Equal(t, 0.15, base)
	base, _ = ResolveWalletBaseGroupRatio("vip", "gpt")
	require.Equal(t, 0.12, base)

	// 套餐价不受特价影响
	r, _ = ResolveSubscriptionGroupRatio("pkg", "pkg", map[string]bool{"pkg": true})
	require.Equal(t, 1.0, r)
}

func TestGroupPromotionWindowAndNoRaise(t *testing.T) {
	setupPromotionTest(t, `{"gpt":{"ratio":0.1,"start_at":1000,"end_at":2000}}`)
	for now, want := range map[int64]bool{999: false, 1000: true, 1999: true, 2000: false} {
		_, ok := groupPromotionAt("gpt", now)
		require.Equal(t, want, ok, now)
	}
	require.Equal(t, 0.15, GetGroupRatio("gpt")) // 已过期

	now := time.Now().Unix()
	require.NoError(t, UpdateGroupPromotionsByJSONString(fmt.Sprintf(`{"gpt":{"ratio":0.9,"start_at":%d,"end_at":%d}}`, now-1, now+60)))
	require.Equal(t, 0.15, GetGroupRatio("gpt")) // 特价比原价高时不生效
}

func TestCheckGroupPromotions(t *testing.T) {
	require.NoError(t, CheckGroupPromotions(""))
	require.NoError(t, CheckGroupPromotions(`{"a":{"ratio":0.1,"start_at":1,"end_at":2}}`))
	for _, bad := range []string{
		`[]`, `{"a":{"ratio":0,"start_at":1,"end_at":2}}`,
		`{"a":{"ratio":-1,"start_at":1,"end_at":2}}`,
		`{"a":{"ratio":0.1,"start_at":2,"end_at":2}}`, `{"a":{"ratio":0.1}}`,
	} {
		require.Error(t, CheckGroupPromotions(bad), bad)
	}
}
