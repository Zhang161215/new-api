package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCheckInvoiceTaxNo(t *testing.T) {
	// 真实的统一社会信用代码（国标示例、腾讯科技（深圳）有限公司）
	for _, ok := range []string{"91350100M000100Y43", "91440300708461136T"} {
		assert.Empty(t, checkInvoiceTaxNo(ok), ok)
	}
	assert.Equal(t, "91440300708461136T", normalizeInvoiceTaxNo(" ９１４４０３００ 708461136t "), "空格、全角、小写都整理掉")

	assert.Contains(t, checkInvoiceTaxNo("91440300708461136X"), "校验未通过", "最后一位校验码不对")
	assert.Contains(t, checkInvoiceTaxNo("91440300708461163T"), "校验未通过", "中间两位写反")
	assert.Contains(t, checkInvoiceTaxNo("91310000MA1FL0000X"), "校验未通过")
	assert.Contains(t, checkInvoiceTaxNo("440300708461136"), "当前 15 位", "旧 15 位税号不再接受")
	assert.Contains(t, checkInvoiceTaxNo("91440300708461136T12"), "当前 20 位")
	assert.Contains(t, checkInvoiceTaxNo("91440300708461I36T"), "无效字符", "统一社会信用代码不含 I")
	assert.Equal(t, "请填写纳税人识别号", checkInvoiceTaxNo(""))
}

func TestCheckInvoiceTitle(t *testing.T) {
	for _, ok := range []string{"腾讯科技（深圳）有限公司", "北京某某律师事务所", "某某投资中心（有限合伙）", "深圳市南山区张三便利店"} {
		assert.Empty(t, checkInvoiceTitle(normalizeInvoiceTitle(ok, true), true), ok)
	}
	assert.Equal(t, "腾讯科技（深圳）有限公司", normalizeInvoiceTitle(" 腾讯科技(深圳)有限公司 ", true), "半角括号统一成全角")

	assert.Contains(t, checkInvoiceTitle("腾讯", true), "至少 4 个字")
	assert.Contains(t, checkInvoiceTitle("Tencent Ltd", true), "空格")
	assert.Contains(t, checkInvoiceTitle("TencentLtd", true), "中文全称")
	assert.Contains(t, checkInvoiceTitle("12345678", true), "中文全称")
	assert.Contains(t, checkInvoiceTitle("腾讯 科技有限公司", true), "空格")
	assert.Contains(t, checkInvoiceTitle("腾讯科技有限公司😀", true), "不支持的字符")

	// 个人抬头
	assert.Empty(t, checkInvoiceTitle("张三", false))
	assert.Empty(t, checkInvoiceTitle("阿依古丽·买买提", false))
	assert.Empty(t, checkInvoiceTitle("John Smith", false))
	assert.Contains(t, checkInvoiceTitle("腾讯科技有限公司", false), "改选企业抬头")
	assert.Contains(t, checkInvoiceTitle("张", false), "完整的个人姓名")
}

func TestInvoiceTitleLooksIncomplete(t *testing.T) {
	for _, incomplete := range []string{"腾讯科技", "深圳腾讯", "腾讯科技（深圳）", "某某科技有限", "某某科技有限公"} {
		assert.True(t, invoiceTitleLooksIncomplete(incomplete), incomplete)
	}
	for _, full := range []string{"腾讯科技（深圳）有限公司", "某某集团", "某某市财政局", "某某大学", "某某投资企业（有限合伙）", "某某会计师事务所（特殊普通合伙）", "某某人民政府", "某某研究中心"} {
		assert.False(t, invoiceTitleLooksIncomplete(full), full)
	}
}

func TestValidateCreateInvoiceRequestHeader(t *testing.T) {
	cfg := operation_setting.InvoiceSetting{MaxOrdersPerApply: 100, AllowSpecial: true, AllowPersonal: true, Categories: []string{"技术服务费"}}
	base := func() createInvoiceRequest {
		return createInvoiceRequest{
			OrderKeys: []string{"topup:1"}, InvoiceType: model.InvoiceTypeNormal, TitleType: model.InvoiceTitleEnterprise,
			Title: "腾讯科技(深圳)有限公司", TaxNo: " 91440300708461136t", Category: "技术服务费", Email: "a@example.com",
		}
	}

	req := base()
	msg, ok := validateCreateInvoiceRequest(&req, cfg)
	require.True(t, ok, msg)
	assert.Equal(t, "腾讯科技（深圳）有限公司", req.Title)
	assert.Equal(t, "91440300708461136T", req.TaxNo)

	req = base()
	req.TaxNo = "91310000MA1FL0000X"
	msg, ok = validateCreateInvoiceRequest(&req, cfg)
	assert.False(t, ok)
	assert.Contains(t, msg, "校验未通过")

	req = base()
	req.Title = "腾讯"
	_, ok = validateCreateInvoiceRequest(&req, cfg)
	assert.False(t, ok)

	// 专票：电话、开户行、账号格式
	req = base()
	req.InvoiceType = model.InvoiceTypeSpecial
	req.RegAddress, req.RegPhone, req.BankName, req.BankAccount = "深圳市南山区科技园", "0755-86013388", "招商银行深圳分行", "7559 0000 1234 5678"
	msg, ok = validateCreateInvoiceRequest(&req, cfg)
	require.True(t, ok, msg)
	assert.Equal(t, "7559000012345678", req.BankAccount, "账号去掉空格再存")

	req.RegPhone = "无"
	msg, ok = validateCreateInvoiceRequest(&req, cfg)
	assert.False(t, ok)
	assert.Contains(t, msg, "注册电话")

	req.RegPhone, req.BankAccount = "13800138000", "62220abc"
	msg, ok = validateCreateInvoiceRequest(&req, cfg)
	assert.False(t, ok)
	assert.Contains(t, msg, "银行账号")
}
