package controller

import (
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"
)

// 本站：开票抬头、税号的基础校验（前端 web/classic/src/pages/Invoice/invoiceUtils.js 同一套规则）。
// 查不到工商登记，只能拦明显填错的；名称是否与营业执照一致仍由管理员开票前核对。

// 统一社会信用代码（GB 32100-2015）：18 位，字符集不含 I、O、Z、S、V，最后一位是校验码。
const invoiceUSCCCharset = "0123456789ABCDEFGHJKLMNPQRTUWXY"

var invoiceUSCCWeights = [17]int{1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28}

// 抬头允许的标点：括号、间隔号、&、连字符、顿号、点、逗号、撇号
const invoiceTitleAllowedPunct = "()（）·•&＆-－—_、.．,，'’"

// 单位名称常见结尾；不以这些结尾的企业抬头只提示核对，不拦截（机关、事业单位等名称五花八门）
var invoiceOrgNameSuffixes = []string{
	"公司", "厂", "店", "行", "社", "所", "院", "校", "园", "局", "会", "部", "站", "馆", "处",
	"室", "队", "场", "团", "府", "委", "办", "学", "中心", "厅", "房", "铺", "吧", "庄", "庭",
}

// toHalfWidth 把全角字母、数字转成半角（中文输入法下容易输成全角）
func toHalfWidth(r rune) rune {
	if r >= 'Ａ' && r <= 'Ｚ' || r >= 'ａ' && r <= 'ｚ' || r >= '０' && r <= '９' {
		return r - 0xFEE0
	}
	return r
}

// normalizeInvoiceTaxNo 去掉空白、全角转半角、转大写
func normalizeInvoiceTaxNo(s string) string {
	return strings.ToUpper(strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return toHalfWidth(r)
	}, s))
}

// checkInvoiceTaxNo 返回空串表示通过
func checkInvoiceTaxNo(taxNo string) string {
	if taxNo == "" {
		return "请填写纳税人识别号"
	}
	n := utf8.RuneCountInString(taxNo)
	if n != 18 {
		return fmt.Sprintf("纳税人识别号应为 18 位统一社会信用代码（营业执照上的代码），当前 %d 位", n)
	}
	sum := 0
	for i, r := range taxNo {
		idx := strings.IndexRune(invoiceUSCCCharset, r)
		if idx < 0 {
			return "纳税人识别号含有无效字符（只有数字和大写字母，且不会出现 I、O、Z、S、V），请核对"
		}
		if i < 17 {
			sum += idx * invoiceUSCCWeights[i]
		}
	}
	check := (31 - sum%31) % 31
	if invoiceUSCCCharset[check] != taxNo[17] {
		return "纳税人识别号校验未通过，请核对是否有填错的字符"
	}
	return ""
}

func invoiceTitleHasHan(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

func invoiceTitleCharsAllowed(s string, allowSpace bool) bool {
	for _, r := range s {
		switch {
		case unicode.IsLetter(r), unicode.IsDigit(r):
		case allowSpace && r == ' ':
		case strings.ContainsRune(invoiceTitleAllowedPunct, r):
		default:
			return false
		}
	}
	return true
}

// normalizeInvoiceTitle 去首尾空白、全角字母数字转半角；企业抬头的半角括号统一成全角（营业执照上的名称用全角括号）
func normalizeInvoiceTitle(title string, enterprise bool) string {
	title = strings.Map(toHalfWidth, strings.TrimSpace(title))
	if enterprise {
		title = strings.NewReplacer("(", "（", ")", "）").Replace(title)
	}
	return title
}

// checkInvoiceTitle 返回空串表示通过（title 需先经 normalizeInvoiceTitle）
func checkInvoiceTitle(title string, enterprise bool) string {
	if title == "" {
		return "请填写发票抬头"
	}
	n := utf8.RuneCountInString(title)
	if n > 120 {
		return "发票抬头不能超过 120 个字"
	}
	if !enterprise {
		if strings.Contains(title, "公司") {
			return "抬头含「公司」，请改选企业抬头并填写纳税人识别号"
		}
		if n < 2 {
			return "请填写完整的个人姓名"
		}
		if !invoiceTitleCharsAllowed(title, true) {
			return "发票抬头含有不支持的字符"
		}
		return ""
	}
	if strings.ContainsFunc(title, unicode.IsSpace) {
		return "企业抬头不能包含空格，请按营业执照上的名称填写"
	}
	if !invoiceTitleHasHan(title) {
		return "企业抬头请填写营业执照上的中文全称"
	}
	if n < 4 {
		return "企业抬头至少 4 个字，请填写营业执照上的完整名称"
	}
	if !invoiceTitleCharsAllowed(title, false) {
		return "发票抬头含有不支持的字符，请按营业执照上的名称填写"
	}
	return ""
}

// invoiceTitleLooksIncomplete 企业抬头结尾不像单位全称（如「腾讯科技」「腾讯科技（深圳）」「XX科技有限」）。
// 只用于提示，前端提交前二次确认、管理员列表标「抬头待核对」。
func invoiceTitleLooksIncomplete(title string) bool {
	title = strings.TrimSpace(title)
	if title == "" {
		return false
	}
	// 合伙企业：XX投资中心（有限合伙）、XX事务所（特殊普通合伙）
	if strings.HasSuffix(title, "）") || strings.HasSuffix(title, ")") {
		if i := strings.LastIndexAny(title, "（("); i >= 0 && strings.Contains(title[i:], "合伙") {
			return false
		}
	}
	for _, suffix := range invoiceOrgNameSuffixes {
		if strings.HasSuffix(title, suffix) {
			return false
		}
	}
	return true
}

func invoiceHasHanAndMinLen(s string, min int) bool {
	return utf8.RuneCountInString(s) >= min && invoiceTitleHasHan(s)
}

// checkInvoiceRegPhone 座机或手机：只允许数字、连字符、括号、加号、空格和「转」，数字 7～16 位
func checkInvoiceRegPhone(phone string) bool {
	digits := 0
	for _, r := range phone {
		switch {
		case r >= '0' && r <= '9':
			digits++
		case strings.ContainsRune("-－ ()（）+转", r):
		default:
			return false
		}
	}
	return digits >= 7 && digits <= 16
}

// normalizeInvoiceBankAccount 去掉空白和连字符、全角数字转半角
func normalizeInvoiceBankAccount(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || r == '-' || r == '－' {
			return -1
		}
		return toHalfWidth(r)
	}, s)
}

func checkInvoiceBankAccount(account string) bool {
	n := len(account)
	if n < 8 || n > 32 {
		return false
	}
	for i := 0; i < n; i++ {
		if account[i] < '0' || account[i] > '9' {
			return false
		}
	}
	return true
}
