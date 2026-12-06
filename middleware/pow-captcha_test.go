package middleware

import (
	"context"
	"crypto/sha256"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// solvePowForTest 模拟浏览器：找一个 nonce 让 SHA256("<salt>:<nonce>") 前 bits 位为 0
func solvePowForTest(t *testing.T, salt string, bitsNeeded int) string {
	t.Helper()
	for n := 0; n < 1<<26; n++ {
		nonce := strconv.Itoa(n)
		if powLeadingZeroBits(sha256.Sum256([]byte(salt+":"+nonce))) >= bitsNeeded {
			return nonce
		}
	}
	t.Fatal("没解出来")
	return ""
}

func TestPowCaptchaRoundTrip(t *testing.T) {
	t.Setenv("POW_CAPTCHA_BITS", "12")
	common.RedisEnabled = false
	now := time.Now()
	challenge, salt, bitsNeeded, err := newPowChallenge(now)
	if err != nil {
		t.Fatal(err)
	}
	if bitsNeeded != 12 || !strings.HasPrefix(challenge, powTokenPrefix) {
		t.Fatalf("题面不对: %s bits=%d", challenge, bitsNeeded)
	}
	nonce := solvePowForTest(t, salt, bitsNeeded)
	token := challenge + "." + nonce

	gotSalt, exp, err := checkPowToken(token, now)
	if err != nil {
		t.Fatalf("正确答案被拒: %v", err)
	}
	if gotSalt != salt {
		t.Fatalf("salt 不一致")
	}
	if !powMarkUsed(context.Background(), gotSalt, exp, now) {
		t.Fatal("第一次使用应当成功")
	}
	if powMarkUsed(context.Background(), gotSalt, exp, now) {
		t.Fatal("同一道题第二次使用应当被拒")
	}

	// 错误的 nonce
	bad := ""
	for n := 0; ; n++ {
		s := strconv.Itoa(n)
		if powLeadingZeroBits(sha256.Sum256([]byte(salt+":"+s))) < bitsNeeded {
			bad = s
			break
		}
	}
	if _, _, err := checkPowToken(challenge+"."+bad, now); err == nil {
		t.Fatal("算力不足的答案应当被拒")
	}

	// 过期
	if _, _, err := checkPowToken(token, now.Add(powChallengeTTL+time.Minute)); err == nil {
		t.Fatal("过期的题应当被拒")
	}

	// 篡改难度 / salt / 签名
	parts := strings.Split(strings.TrimPrefix(token, powTokenPrefix), ".")
	tampered := []string{
		powTokenPrefix + strings.Join([]string{parts[0], "13", parts[2], parts[3], parts[4]}, "."),
		powTokenPrefix + strings.Join([]string{parts[0], parts[1], "0000000000000000", parts[3], parts[4]}, "."),
		powTokenPrefix + strings.Join([]string{parts[0], parts[1], parts[2], strings.Repeat("0", powSigHexLen), parts[4]}, "."),
		powTokenPrefix + strings.Join([]string{strconv.FormatInt(now.Add(time.Hour).Unix(), 10), parts[1], parts[2], parts[3], parts[4]}, "."),
		challenge,
		challenge + ".12a",
		"pow1.1.2.3",
	}
	for _, tk := range tampered {
		if _, _, err := checkPowToken(tk, now); err == nil {
			t.Fatalf("篡改过的 token 应当被拒: %s", tk)
		}
	}

	// 调高难度后，旧的低难度题作废
	t.Setenv("POW_CAPTCHA_BITS", "14")
	if _, _, err := checkPowToken(token, now); err == nil {
		t.Fatal("难度低于当前要求的题应当被拒")
	}
}

func TestPowLeadingZeroBits(t *testing.T) {
	var sum [32]byte
	if powLeadingZeroBits(sum) != 256 {
		t.Fatal("全 0 应为 256")
	}
	sum[0] = 0x01
	if powLeadingZeroBits(sum) != 7 {
		t.Fatal("0x01 应为 7")
	}
	sum[0] = 0
	sum[1] = 0x20
	if powLeadingZeroBits(sum) != 10 {
		t.Fatal("0x00 0x20 应为 10")
	}
}
