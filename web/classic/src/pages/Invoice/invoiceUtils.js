/*
Copyright (C) 2025 QuantumNous
开票中心共用常量、格式化与状态映射工具
*/

import { API, copy, showError, showSuccess, timestamp2string } from '../../helpers';

export const INVOICE_BADGE_EVENT = 'synai-invoice-badge-refresh';

export function emitInvoiceBadgeRefresh() {
  try {
    window.dispatchEvent(new CustomEvent(INVOICE_BADGE_EVENT));
  } catch {
    // ignore
  }
}

export const INVOICE_STATUS_META = {
  pending_payment: {
    label: '待支付税费',
    color: '#d97706',
    bg: 'rgba(245, 158, 11, 0.12)',
    semiColor: 'orange',
  },
  pending_review: {
    label: '审核中',
    color: '#2563eb',
    bg: 'rgba(37, 99, 235, 0.1)',
    semiColor: 'blue',
  },
  issued: {
    label: '已开票',
    color: '#059669',
    bg: 'rgba(16, 185, 129, 0.12)',
    semiColor: 'green',
  },
  rejected: {
    label: '已驳回',
    color: '#dc2626',
    bg: 'rgba(239, 68, 68, 0.12)',
    semiColor: 'red',
  },
  cancelled: {
    label: '已取消',
    color: '#6b7280',
    bg: 'rgba(107, 114, 128, 0.12)',
    semiColor: 'grey',
  },
};

export function getInvoiceStatusMeta(status) {
  return (
    INVOICE_STATUS_META[status] || {
      label: status || '未知',
      color: '#6b7280',
      bg: 'rgba(107, 114, 128, 0.12)',
      semiColor: 'grey',
    }
  );
}

export function formatCNY(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '¥0.00';
  return `¥${num.toFixed(2)}`;
}

export function formatUSD(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '$0.00';
  return `$${num.toFixed(2)}`;
}

export function formatInvoiceTime(ts) {
  if (!ts || Number(ts) <= 0) return '-';
  return timestamp2string(Number(ts));
}

export function formatInvoiceTypeLabel(invoiceType, t = (s) => s) {
  return invoiceType === 'special' ? t('增值税专用发票') : t('增值税普通发票');
}

export function formatTitleTypeLabel(titleType, t = (s) => s) {
  return titleType === 'personal' ? t('个人') : t('企业');
}

export function formatTaxPayMethodLabel(method, t = (s) => s) {
  if (!method || method === 'free') return t('免税费');
  if (method === 'balance') return t('余额支付');
  if (method.startsWith('epay:')) {
    const raw = method.slice(5).toLowerCase();
    if (raw === 'alipay') return t('支付宝');
    if (raw === 'wxpay' || raw === 'wechat') return t('微信支付');
    if (raw === 'qqpay') return t('QQ钱包');
    return `${t('在线支付')} (${raw})`;
  }
  return method;
}

// 基于已锁定税费（CNY）按整数分换算需扣除的美元余额，与后端 CalcInvoiceTaxQuotaFromFee 保持一致。
export function calcClientTaxUSDFromFee(taxFeeCNY, taxQuotaPrice = 1) {
  const feeCents = Math.round(Number(taxFeeCNY || 0) * 100);
  if (!Number.isFinite(feeCents) || feeCents <= 0) {
    return 0;
  }
  const unitPrice = Number(taxQuotaPrice) > 0 ? Number(taxQuotaPrice) : 1;
  // 使用放大后的整数运算减少 IEEE-754 边界误差
  const usdCents = Math.round(feeCents / unitPrice);
  return Math.max(1, usdCents) / 100;
}

export function calcClientTaxFee(orderAmountCNY, taxRatePct, taxQuotaPrice = 1) {
  const amtCents = Math.round(Number(orderAmountCNY || 0) * 100);
  const rateBasis = Math.round(Number(taxRatePct || 0) * 100); // 4% -> 400
  if (
    !Number.isFinite(amtCents) ||
    amtCents <= 0 ||
    !Number.isFinite(rateBasis) ||
    rateBasis <= 0
  ) {
    return { taxFee: 0, taxUSD: 0 };
  }
  const taxCents = Math.round((amtCents * rateBasis) / 10000);
  if (taxCents <= 0) {
    return { taxFee: 0, taxUSD: 0 };
  }
  const taxFee = taxCents / 100;
  const taxUSD = calcClientTaxUSDFromFee(taxFee, taxQuotaPrice);
  return { taxFee, taxUSD };
}

export function formatRemainingPayTime(expiresAt, t = (s) => s) {
  const exp = Number(expiresAt || 0);
  if (!exp) return '';
  const diff = exp - Math.floor(Date.now() / 1000);
  if (diff <= 0) return t('已超时');
  const mins = Math.ceil(diff / 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0
      ? t('剩余 {{h}} 小时 {{m}} 分钟', { h: hrs, m: rem })
      : t('剩余 {{h}} 小时', { h: hrs });
  }
  return t('剩余约 {{m}} 分钟', { m: mins });
}

export function submitEpayPostForm(url, params) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = url;
  form.style.display = 'none';
  Object.entries(params || {}).forEach(([k, v]) => {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = k;
    input.value = String(v ?? '');
    form.appendChild(input);
  });
  document.body.appendChild(form);
  form.submit();
}

function parseFilenameFromContentDisposition(headerValue) {
  if (!headerValue) return '';
  const utf8Match = /filename\*=UTF-8''([^;\n]+)/i.exec(headerValue);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename="?([^";\n]+)"?/i.exec(headerValue);
  return plainMatch && plainMatch[1] ? plainMatch[1].trim() : '';
}

// 本站面板走 Bearer Token 鉴权，不能直接用 <a href="/api/..."> 裸导航（会 401）；
// 统一通过 API.get(..., { responseType: 'blob' }) 携带 Authorization 头拉取后触发下载。
export async function downloadAuthorizedBlob(url, fallbackFilename, t = (s) => s) {
  try {
    const res = await API.get(url, {
      responseType: 'blob',
      disableDuplicate: true,
    });
    const contentType = res.headers?.['content-type'] || '';
    if (contentType.includes('application/json')) {
      const text = await res.data.text();
      try {
        const json = JSON.parse(text);
        showError(json?.message || t('下载失败'));
      } catch {
        showError(t('下载失败'));
      }
      return false;
    }
    const headerName = parseFilenameFromContentDisposition(
      res.headers?.['content-disposition'],
    );
    const filename = headerName || fallbackFilename || 'download';
    const blobUrl = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    return true;
  } catch (err) {
    const status = err?.response?.status;
    if (status === 404) {
      showError(t('发票文件不存在或已被移除'));
    } else if (status === 403) {
      showError(t('无权下载该文件'));
    } else {
      showError(t('下载失败，请稍后重试'));
    }
    return false;
  }
}

export async function triggerInvoiceDownload(app, t = (s) => s) {
  if (!app) return;
  const url = app.download_url || app.invoice_download_url;
  if (!url) return;
  if (url.startsWith('/api/')) {
    const fallbackName =
      app.invoice_file_name || `invoice-${app.application_no || app.id}.pdf`;
    await downloadAuthorizedBlob(url, fallbackName, t);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function buildAllBillingCopyText(app, t = (s) => s) {
  if (!app) return '';
  const lines = [
    `${t('申请单号')}：#${app.id} (${app.application_no || ''})`,
    `${t('发票类型')}：${formatInvoiceTypeLabel(app.invoice_type, t)}`,
    `${t('抬头类型')}：${formatTitleTypeLabel(app.title_type, t)}`,
    `${t('发票抬头')}：${app.title || ''}`,
  ];
  if (app.tax_no) lines.push(`${t('纳税人识别号')}：${app.tax_no}`);
  if (app.invoice_type === 'special') {
    if (app.reg_address) lines.push(`${t('注册地址')}：${app.reg_address}`);
    if (app.reg_phone) lines.push(`${t('注册电话')}：${app.reg_phone}`);
    if (app.bank_name) lines.push(`${t('开户银行')}：${app.bank_name}`);
    if (app.bank_account) lines.push(`${t('银行账号')}：${app.bank_account}`);
  }
  lines.push(`${t('开票类目')}：${app.category || ''}`);
  lines.push(`${t('开票金额')}：${formatCNY(app.invoice_amount)}`);
  lines.push(`${t('接收邮箱')}：${app.email || ''}`);
  return lines.join('\n');
}

export async function copyInvoiceText(text, label = '', t = (s) => s) {
  if (!text) return;
  const ok = await copy(String(text));
  if (ok) {
    showSuccess(label ? `${t('已复制')}${label}` : t('已复制'));
  } else {
    showError(t('复制失败，请手动复制'));
  }
}
