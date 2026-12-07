package operation_setting

import (
	"errors"
	"fmt"
	"strings"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

type PaymentSetting struct {
	AmountOptions  []int           `json:"amount_options"`
	AmountDiscount map[int]float64 `json:"amount_discount"` // 充值金额对应的折扣，例如 100 元 0.9 表示 100 元充值享受 9 折优惠
	// 本站：充值赠送（百分比）。键是充值数量门槛，值是赠送百分比，取不超过充值数量的最高一档；
	// 例如 {"100": 2, "500": 5}：充 100～499 送 2%，充 500 及以上送 5%。不配置就不送。
	AmountBonus map[int]float64 `json:"amount_bonus"`

	ComplianceConfirmed    bool   `json:"compliance_confirmed"`
	ComplianceTermsVersion string `json:"compliance_terms_version"`
	ComplianceConfirmedAt  int64  `json:"compliance_confirmed_at"`
	ComplianceConfirmedBy  int    `json:"compliance_confirmed_by"`
	ComplianceConfirmedIP  string `json:"compliance_confirmed_ip"`

	// 易支付签名方式：MD5 使用 EpayKey；RSA 使用商户私钥签名请求、平台公钥验证回调。
	EpaySignType           string `json:"epay_sign_type"`
	EpayMerchantPrivateKey string `json:"epay_merchant_private_key"`
	EpayPlatformPublicKey  string `json:"epay_platform_public_key"`
}

const CurrentComplianceTermsVersion = "v1"

const (
	EpaySignTypeMD5 = "MD5"
	EpaySignTypeRSA = "RSA"

	EpaySignTypeOptionKey           = "payment_setting.epay_sign_type"
	EpayMerchantPrivateKeyOptionKey = "payment_setting.epay_merchant_private_key"
	EpayPlatformPublicKeyOptionKey  = "payment_setting.epay_platform_public_key"
)

// 默认配置
var paymentSetting = PaymentSetting{
	AmountOptions:  []int{10, 20, 50, 100, 200, 500},
	AmountDiscount: map[int]float64{},
	AmountBonus:    map[int]float64{},
	// 没有保存过签名方式的站点按 MD5 运行，升级后行为不变。
	EpaySignType: EpaySignTypeMD5,
}

func init() {
	// 注册到全局配置管理器
	config.GlobalConfig.Register("payment_setting", &paymentSetting)
}

func GetPaymentSetting() *PaymentSetting {
	return &paymentSetting
}

// TopUpBonusMaxPercent 赠送比例上限，防止后台把 5 误填成 500。
const TopUpBonusMaxPercent = 100.0

// TopUpBonusPercent 返回充值 amount 可得的赠送百分比：取不超过 amount 的最高一档，
// 该档填 0 或负数表示不送；没有任何一档满足时返回 0。
func TopUpBonusPercent(amount int64) float64 {
	best, pct := 0, 0.0
	for threshold, p := range paymentSetting.AmountBonus {
		if threshold > 0 && int64(threshold) <= amount && threshold > best {
			best, pct = threshold, p
		}
	}
	if pct <= 0 {
		return 0
	}
	if pct > TopUpBonusMaxPercent {
		return TopUpBonusMaxPercent
	}
	return pct
}

// ValidateAmountBonus 校验后台保存的充值赠送配置：门槛为正整数，比例在 0～100 之间。
func ValidateAmountBonus(value string) error {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	var bonus map[int]float64
	if err := common.Unmarshal([]byte(value), &bonus); err != nil {
		return errors.New("充值赠送配置不是合法的 JSON，格式如 {\"100\": 2, \"500\": 5}")
	}
	for threshold, pct := range bonus {
		if threshold <= 0 {
			return fmt.Errorf("充值赠送的门槛必须大于 0：%d", threshold)
		}
		if pct < 0 || pct > TopUpBonusMaxPercent {
			return fmt.Errorf("充值赠送比例要在 0～%g 之间：充 %d 填了 %g", TopUpBonusMaxPercent, threshold, pct)
		}
	}
	return nil
}

func IsPaymentComplianceConfirmed() bool {
	return paymentSetting.ComplianceConfirmed &&
		paymentSetting.ComplianceTermsVersion == CurrentComplianceTermsVersion
}

// ValidateEpaySignOption checks a change to the Epay signing settings against
// the saved ones. While RSA is active, both keys must parse; under MD5 only a
// newly entered key is checked.
func ValidateEpaySignOption(key, value string) error {
	if key != EpaySignTypeOptionKey && key != EpayMerchantPrivateKeyOptionKey && key != EpayPlatformPublicKeyOptionKey {
		return nil
	}
	// Saved values are written under OptionMapRWMutex by the option update path.
	common.OptionMapRWMutex.RLock()
	signType := paymentSetting.EpaySignType
	privateKey := paymentSetting.EpayMerchantPrivateKey
	publicKey := paymentSetting.EpayPlatformPublicKey
	common.OptionMapRWMutex.RUnlock()
	switch key {
	case EpaySignTypeOptionKey:
		if value != EpaySignTypeMD5 && value != EpaySignTypeRSA {
			return common.NewMessage("Epay signature type must be MD5 or RSA")
		}
		signType = value
	case EpayMerchantPrivateKeyOptionKey:
		privateKey = value
	case EpayPlatformPublicKeyOptionKey:
		publicKey = value
	}
	rsaActive := signType == EpaySignTypeRSA
	if rsaActive || (key == EpayMerchantPrivateKeyOptionKey && strings.TrimSpace(value) != "") {
		if _, err := epay.ParseRSAPrivateKey(privateKey); err != nil {
			return common.NewMessage("The Epay merchant private key is missing or invalid")
		}
	}
	if rsaActive || (key == EpayPlatformPublicKeyOptionKey && strings.TrimSpace(value) != "") {
		if _, err := epay.ParseRSAPublicKey(publicKey); err != nil {
			return common.NewMessage("The Epay platform public key is missing or invalid")
		}
	}
	return nil
}
