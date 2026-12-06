package middleware

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/bits"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
)

/*
本站：Cloudflare 加载不了时的备用人机验证（算力验证 / proof-of-work）

国内一部分网络连不上 challenges.cloudflare.com，Turnstile 验证框出不来，这些用户就登录、注册不了。
前端的验证框在 Cloudflare 加载失败、一直转圈或反复报错时，自动改走这里：
 1. GET /api/captcha/pow 领一道题：随机 salt + 过期时间 + 难度，服务端用 HMAC 签名，不用存状态。
 2. 浏览器在后台找一个 nonce，使 SHA256("<salt>:<nonce>") 的前 bits 位都是 0（默认 18 位，平均约 26 万次哈希，1~3 秒）。
 3. 把 "pow1.<exp>.<bits>.<salt>.<sig>.<nonce>" 当作 turnstile 参数提交，TurnstileCheck 认出前缀后在这里校验。

防护强度不如 Turnstile（脚本也能算），所以另外加了两道：
  - 每道题只能用一次（salt 记到过期为止）；
  - 走备用验证的请求按 IP 单独限流，默认每小时 10 次（POW_CAPTCHA_RATE_LIMIT）。
登录、注册本身还有 CriticalRateLimit。
*/

const (
	powTokenPrefix  = "pow1."
	powChallengeTTL = 5 * time.Minute
	powSaltBytes    = 8
	powSigHexLen    = 32
	powMaxNonceLen  = 12
	powMinBits      = 12
	powMaxBits      = 26
	powRateWindow   = int64(3600)
	powRateMark     = "POW"
)

var (
	powKeyOnce sync.Once
	powKey     []byte

	powUsedMu sync.Mutex
	powUsed   = map[string]int64{} // salt -> 过期时间（unix 秒）
)

func powBits() int {
	b := common.GetEnvOrDefault("POW_CAPTCHA_BITS", 18)
	if b < powMinBits {
		return powMinBits
	}
	if b > powMaxBits {
		return powMaxBits
	}
	return b
}

func powRateLimit() int {
	n := common.GetEnvOrDefault("POW_CAPTCHA_RATE_LIMIT", 10)
	if n <= 0 {
		return 10
	}
	return n
}

// 签名密钥从 SESSION_SECRET 派生：多个容器配的是同一个，A 容器出的题 B 容器也认。
func powSecret() []byte {
	powKeyOnce.Do(func() {
		sum := sha256.Sum256([]byte("synai-pow-captcha:" + common.SessionSecret))
		powKey = sum[:]
	})
	return powKey
}

func powSign(exp int64, bitsNeeded int, salt string) string {
	mac := hmac.New(sha256.New, powSecret())
	_, _ = fmt.Fprintf(mac, "pow1|%d|%d|%s", exp, bitsNeeded, salt)
	return hex.EncodeToString(mac.Sum(nil))[:powSigHexLen]
}

// newPowChallenge 返回题面（不含 nonce）："pow1.<exp>.<bits>.<salt>.<sig>"
func newPowChallenge(now time.Time) (challenge string, salt string, bitsNeeded int, err error) {
	buf := make([]byte, powSaltBytes)
	if _, err = rand.Read(buf); err != nil {
		return "", "", 0, err
	}
	salt = hex.EncodeToString(buf)
	bitsNeeded = powBits()
	exp := now.Add(powChallengeTTL).Unix()
	challenge = fmt.Sprintf("%s%d.%d.%s.%s", powTokenPrefix, exp, bitsNeeded, salt, powSign(exp, bitsNeeded, salt))
	return challenge, salt, bitsNeeded, nil
}

func powLeadingZeroBits(sum [32]byte) int {
	n := 0
	for _, b := range sum {
		if b == 0 {
			n += 8
			continue
		}
		return n + bits.LeadingZeros8(b)
	}
	return n
}

func isHexLower(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

// checkPowToken 只校验格式、签名、过期和算力，不处理「只能用一次」。
func checkPowToken(token string, now time.Time) (salt string, exp int64, err error) {
	if !strings.HasPrefix(token, powTokenPrefix) {
		return "", 0, fmt.Errorf("前缀不对")
	}
	parts := strings.Split(token[len(powTokenPrefix):], ".")
	if len(parts) != 5 {
		return "", 0, fmt.Errorf("格式不对")
	}
	expStr, bitsStr, salt, sig, nonce := parts[0], parts[1], parts[2], parts[3], parts[4]
	exp, err = strconv.ParseInt(expStr, 10, 64)
	if err != nil {
		return "", 0, fmt.Errorf("过期时间不对")
	}
	bitsNeeded, err := strconv.Atoi(bitsStr)
	if err != nil || bitsNeeded < powMinBits || bitsNeeded > powMaxBits {
		return "", 0, fmt.Errorf("难度不对")
	}
	// 题面上的难度不能低于当前配置：防止拿改小难度前领的题来刷
	if bitsNeeded < powBits() {
		return "", 0, fmt.Errorf("难度低于当前要求")
	}
	if len(salt) != powSaltBytes*2 || !isHexLower(salt) {
		return "", 0, fmt.Errorf("salt 不对")
	}
	if len(sig) != powSigHexLen || !isHexLower(sig) {
		return "", 0, fmt.Errorf("签名格式不对")
	}
	if nonce == "" || len(nonce) > powMaxNonceLen {
		return "", 0, fmt.Errorf("nonce 不对")
	}
	for i := 0; i < len(nonce); i++ {
		if nonce[i] < '0' || nonce[i] > '9' {
			return "", 0, fmt.Errorf("nonce 不对")
		}
	}
	if !hmac.Equal([]byte(sig), []byte(powSign(exp, bitsNeeded, salt))) {
		return "", 0, fmt.Errorf("签名不对")
	}
	nowUnix := now.Unix()
	if exp < nowUnix {
		return "", 0, fmt.Errorf("题目已过期")
	}
	if exp > nowUnix+int64(powChallengeTTL/time.Second)+60 {
		return "", 0, fmt.Errorf("过期时间超出范围")
	}
	if powLeadingZeroBits(sha256.Sum256([]byte(salt+":"+nonce))) < bitsNeeded {
		return "", 0, fmt.Errorf("算力不足")
	}
	return salt, exp, nil
}

// powMarkUsed 记下这道题，已经用过就返回 false。开了 Redis 就记在 Redis（多容器共享），否则记在内存。
func powMarkUsed(ctx context.Context, salt string, exp int64, now time.Time) bool {
	ttl := time.Duration(exp-now.Unix()+5) * time.Second
	if ttl < time.Second {
		ttl = time.Second
	}
	if common.RedisEnabled && common.RDB != nil {
		ok, err := common.RDB.SetNX(ctx, "pow_captcha:used:"+salt, 1, ttl).Result()
		if err == nil {
			return ok
		}
		common.SysLog("备用验证记录失败，改用内存: " + err.Error())
	}
	powUsedMu.Lock()
	defer powUsedMu.Unlock()
	nowUnix := now.Unix()
	if len(powUsed) > 1024 {
		for k, v := range powUsed {
			if v < nowUnix {
				delete(powUsed, k)
			}
		}
	}
	if v, ok := powUsed[salt]; ok && v >= nowUnix {
		return false
	}
	powUsed[salt] = exp
	return true
}

func verifyPowToken(c *gin.Context, token string) error {
	now := time.Now()
	salt, exp, err := checkPowToken(token, now)
	if err != nil {
		return err
	}
	if !powMarkUsed(c.Request.Context(), salt, exp, now) {
		return fmt.Errorf("这道题已经用过")
	}
	return nil
}

// powRateAllowed 走备用验证的请求按 IP 单独计数（不管校验成不成功都算一次）。
func powRateAllowed(c *gin.Context) bool {
	limit := powRateLimit()
	if common.RedisEnabled && common.RDB != nil {
		allowed, _, _, err := redisFixedWindowTake(c.Request.Context(), redisIPRateLimitKey(powRateMark, c.ClientIP()), limit, powRateWindow)
		if err == nil {
			return allowed
		}
		common.SysLog("备用验证限流检查失败，改用内存: " + err.Error())
	}
	inMemoryRateLimiter.Init(common.RateLimitKeyExpirationDuration)
	return inMemoryRateLimiter.Request(powRateMark+c.ClientIP(), limit, powRateWindow)
}

// PowCaptchaChallenge GET /api/captcha/pow：只在开启 Turnstile 时提供。
func PowCaptchaChallenge(c *gin.Context) {
	if !common.TurnstileCheckEnabled {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "captcha disabled"})
		return
	}
	challenge, salt, bitsNeeded, err := newPowChallenge(time.Now())
	if err != nil {
		common.SysLog("备用验证出题失败: " + err.Error())
		c.JSON(http.StatusOK, gin.H{"success": false, "message": "internal error"})
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"challenge": challenge,
			"salt":      salt,
			"bits":      bitsNeeded,
			"ttl":       int(powChallengeTTL / time.Second),
		},
	})
}
