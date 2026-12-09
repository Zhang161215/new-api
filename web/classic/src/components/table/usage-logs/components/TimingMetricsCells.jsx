/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/

import React from 'react';
import { Tooltip } from '@douyinfe/semi-ui';
import { CircleAlert } from 'lucide-react';

const VARIANT_COLORS = {
  success: {
    text: 'var(--semi-color-success)',
    bar: 'rgba(16, 185, 129, 0.85)',
  },
  warning: {
    text: 'var(--semi-color-warning)',
    bar: 'rgba(245, 158, 11, 0.85)',
  },
  danger: {
    text: 'var(--semi-color-danger)',
    bar: 'rgba(239, 68, 68, 0.85)',
  },
  neutral: {
    text: 'var(--semi-color-text-2)',
    bar: 'var(--semi-color-fill-2)',
  },
};

export function formatUseTime(seconds) {
  const sec = Number(seconds);
  if (!Number.isFinite(sec) || sec < 0) return '0.0s';
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const minutes = Math.floor(sec / 60);
  const remainingSeconds = sec % 60;
  return `${minutes}m ${remainingSeconds.toFixed(0)}s`;
}

export function getTimeColor(seconds) {
  if (seconds < 10) return 'success';
  if (seconds < 30) return 'warning';
  return 'danger';
}

export function getFirstResponseTimeColor(seconds) {
  if (seconds < 5) return 'success';
  if (seconds < 10) return 'warning';
  return 'danger';
}

export function getThroughputColor(tokensPerSecond) {
  if (tokensPerSecond >= 30) return 'success';
  if (tokensPerSecond >= 15) return 'warning';
  return 'danger';
}

/**
 * 与新版 new-api 保持一致：输出达到 100 tokens 且耗时 > 0 时按吞吐速度着色，
 * 避免长回复因总时长较长而被误判为慢请求。
 */
export function getResponseTimeColor(seconds, completionTokens) {
  if (completionTokens < 100 || seconds <= 0) return getTimeColor(seconds);
  return getThroughputColor(completionTokens / seconds);
}

export function calcTokensPerSecond(useTimeSec, completionTokens) {
  const sec = Number(useTimeSec);
  const tokens = Number(completionTokens);
  if (!Number.isFinite(sec) || !Number.isFinite(tokens)) return null;
  if (sec <= 0 || tokens <= 0) return null;
  return tokens / sec;
}

export function formatTokensPerSecond(tps) {
  if (tps == null || !Number.isFinite(tps) || tps <= 0) return '—';
  if (tps >= 10) return `${Math.round(tps)} t/s`;
  return `${tps.toFixed(1)} t/s`;
}

function buildStreamStatusTooltip(ss, t) {
  if (!ss) return null;
  const lines = [
    `${t('流状态')}：${t('异常')}`,
    ss.end_reason || 'unknown',
  ];
  if (ss.error_count > 0) {
    lines.push(`${t('软错误')}: ${ss.error_count}`);
  }
  if (ss.end_error) {
    lines.push(ss.end_error);
  }
  return (
    <div style={{ lineHeight: 1.6, display: 'flex', flexDirection: 'column' }}>
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}

export function StreamSpeedCell({
  isStream,
  isTask = false,
  isSyncTask = false,
  useTimeSec = 0,
  completionTokens = 0,
  streamStatus,
  // 本站：流状态异常只给管理员看（和旧版展开行一致）
  showStreamStatus = true,
  t,
}) {
  const showStreamError =
    showStreamStatus &&
    isStream &&
    streamStatus &&
    streamStatus.status !== 'ok';
  const tps = calcTokensPerSecond(useTimeSec, completionTokens);
  const tpsLabel = formatTokensPerSecond(tps);
  const tpsVariant = tps != null ? getThroughputColor(tps) : 'neutral';

  let modeLabel = isStream ? t('流') : t('非流');
  if (isTask) {
    modeLabel = isSyncTask ? t('同步') : t('异步');
  }

  const speedNode = (
    <span
      style={{
        fontSize: 12,
        fontVariantNumeric: 'tabular-nums',
        color: 'var(--semi-color-text-2)',
        opacity: tps != null ? 0.85 : 0.55,
        fontWeight: 450,
        cursor: tps != null ? 'help' : 'default',
      }}
    >
      {tpsLabel}
    </span>
  );

  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        gap: 2,
        minHeight: 32,
        lineHeight: 1.25,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          fontSize: 12,
          fontWeight: 500,
          color: isStream
            ? 'var(--semi-color-info)'
            : 'var(--semi-color-text-2)',
        }}
      >
        <span>{modeLabel}</span>
        {showStreamError && (
          <Tooltip content={buildStreamStatusTooltip(streamStatus, t)}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                color: 'var(--semi-color-danger)',
                cursor: 'pointer',
              }}
            >
              <CircleAlert size={13} strokeWidth={2.4} />
            </span>
          </Tooltip>
        )}
      </span>
      {tps != null ? (
        <Tooltip
          content={
            <div style={{ lineHeight: 1.55, fontSize: 12 }}>
              <div>
                {t('生成速度')}：{tps.toFixed(1)} tokens/s
              </div>
              <div style={{ opacity: 0.82 }}>
                {t('输出')} {Number(completionTokens).toLocaleString()} tokens ÷{' '}
                {formatUseTime(useTimeSec)}
              </div>
            </div>
          }
        >
          {speedNode}
        </Tooltip>
      ) : (
        speedNode
      )}
    </div>
  );
}

export function TimingMetricsCell({
  useTimeSec = 0,
  completionTokens = 0,
  frtMs,
  isStream = false,
  t,
}) {
  const showFirstToken = Boolean(isStream);
  const firstTokenSeconds =
    frtMs != null && Number(frtMs) > 0 ? Number(frtMs) / 1000 : null;
  const firstTokenVariant =
    firstTokenSeconds == null
      ? 'neutral'
      : getFirstResponseTimeColor(firstTokenSeconds);
  const totalTimeVariant = getResponseTimeColor(
    Number(useTimeSec || 0),
    Number(completionTokens || 0),
  );

  const firstTokenLabel =
    firstTokenSeconds == null ? 'N/A' : formatUseTime(firstTokenSeconds);
  const totalTimeLabel = formatUseTime(useTimeSec);

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'stretch',
        gap: 8,
        minHeight: 32,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden='true'
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: 3,
          flexShrink: 0,
          borderRadius: 999,
          overflow: 'hidden',
          background: showFirstToken
            ? 'transparent'
            : VARIANT_COLORS[totalTimeVariant].bar,
        }}
      >
        {showFirstToken && (
          <>
            <span
              style={{
                flex: 1,
                background: VARIANT_COLORS[firstTokenVariant].bar,
              }}
            />
            <span
              style={{
                flex: 1,
                background: VARIANT_COLORS[totalTimeVariant].bar,
              }}
            />
          </>
        )}
      </span>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 2,
          fontSize: 12,
          lineHeight: 1.25,
        }}
      >
        {showFirstToken && (
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <span style={{ color: 'var(--semi-color-text-2)' }}>
              {t('首字')}
            </span>
            <span
              style={{
                fontVariantNumeric: 'tabular-nums',
                fontWeight: 500,
                color: VARIANT_COLORS[firstTokenVariant].text,
              }}
            >
              {firstTokenLabel}
            </span>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ color: 'var(--semi-color-text-2)' }}>
            {t('耗时')}
          </span>
          <span
            style={{
              fontVariantNumeric: 'tabular-nums',
              fontWeight: 500,
              color: VARIANT_COLORS[totalTimeVariant].text,
            }}
          >
            {totalTimeLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
