import React from 'react';
import * as LobeIcons from '@lobehub/icons';
import { Server } from 'lucide-react';

export const PLATFORM_ORDER = [
  'anthropic',
  'openai',
  'gemini',
  'zhipu',
  'deepseek',
  'moonshot',
  'xai',
  'qwen',
  'azure',
  'minimax',
  'other',
];

export function renderPlatformIcon(platformKey, size = 18) {
  const pick = (comp, preferColor = true) => {
    if (!comp) return null;
    if (preferColor && comp.Color) {
      const Icon = comp.Color;
      return <Icon size={size} />;
    }
    const Icon = comp;
    return <Icon size={size} />;
  };

  switch (platformKey) {
    case 'anthropic':
      return pick(LobeIcons.Claude, true);
    case 'openai':
      return pick(LobeIcons.OpenAI, false);
    case 'gemini':
      return pick(LobeIcons.Gemini, true);
    case 'zhipu':
      return pick(LobeIcons.Zhipu, true);
    case 'deepseek':
      return pick(LobeIcons.DeepSeek, true);
    case 'moonshot':
      return pick(LobeIcons.Moonshot, false);
    case 'xai':
      return pick(LobeIcons.XAI, false);
    case 'qwen':
      return pick(LobeIcons.Qwen, true);
    case 'azure':
      return pick(LobeIcons.Azure, true) || <Server size={size} />;
    case 'minimax':
      return pick(LobeIcons.Minimax, true);
    default:
      return <Server size={size} />;
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatFullDateTime(ts) {
  if (!ts || ts <= 0) return '';
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatBucketRange(bucket, rangeKey) {
  if (!bucket?.start_ts) return '';
  const start = new Date(bucket.start_ts * 1000);
  if (rangeKey === 'day') {
    return `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())}`;
  }
  if (rangeKey === 'week') {
    const endInclusive = new Date((bucket.end_ts - 1) * 1000);
    return `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())} – ${pad2(endInclusive.getMonth() + 1)}-${pad2(endInclusive.getDate())}`;
  }
  const end = new Date(bucket.end_ts * 1000);
  return `${pad2(start.getMonth() + 1)}-${pad2(start.getDate())} ${pad2(start.getHours())}:${pad2(start.getMinutes())} – ${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
}

export function formatRatioBadge(ratio) {
  const num = Number(ratio);
  if (!Number.isFinite(num)) return 'x1';
  const clean = Number(num.toFixed(4)).toString();
  return `x${clean}`;
}

export function formatLatency(item) {
  if (!item || !item.has_data) return { text: '—', isTtft: false, value: null };
  const ttft = Number(item.avg_ttft || 0);
  const lat = Number(item.avg_latency || 0);
  if (ttft > 0) {
    return { text: `${ttft.toFixed(2)}s`, isTtft: true, value: ttft };
  }
  if (lat > 0) {
    return { text: `${lat.toFixed(2)}s`, isTtft: false, value: lat };
  }
  return { text: '—', isTtft: false, value: null };
}

export function formatPercent(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) < 0) {
    return '—';
  }
  return `${Number(val).toFixed(2)}%`;
}

export function getStatusMeta(status, t) {
  switch (status) {
    case 'healthy':
      return { label: t('正常'), cls: 'ch-status-healthy' };
    case 'error':
      return { label: t('异常'), cls: 'ch-status-error' };
    default:
      return { label: t('暂无数据'), cls: 'ch-status-nodata' };
  }
}

export function getSuccessRateClass(rate, hasData) {
  if (!hasData || rate === null || rate === undefined || rate < 0) {
    return 'ch-val-muted';
  }
  if (rate < 50) return 'ch-val-error';
  if (rate < 80) return 'ch-val-warn';
  return 'ch-val-success';
}
