/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/

import React from 'react';
import PromoTag, { PROMO_COLOR } from '../../common/PromoTag';
import { Empty, Skeleton } from '@douyinfe/semi-ui';
import {
  IllustrationNoResult,
  IllustrationNoResultDark,
} from '@douyinfe/semi-illustrations';
import {
  ChevronRight,
  CircleAlert,
  GitBranch,
  KeyRound,
  Route,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { getLogOther, renderQuota } from '../../../helpers';
import {
  LOG_TYPE_META,
  buildSingleLineDetail,
  calcCacheHitRate,
  formatRatioCompact,
  getPromoBaseRatio,
  formatTokenCount,
  getEffectiveGroupRatio,
  getModelProviderIcon,
  getPromptCacheSummary,
  getUpstreamSemanticColor,
} from './UsageLogsColumnDefs';
import {
  calcTokensPerSecond,
  formatTokensPerSecond,
  formatUseTime,
  getFirstResponseTimeColor,
  getResponseTimeColor,
} from './components/TimingMetricsCells';

const TIMING_COLORS = {
  success: 'var(--semi-color-success)',
  warning: 'var(--semi-color-warning)',
  danger: 'var(--semi-color-danger)',
  neutral: 'var(--semi-color-text-2)',
};

const CURRENT_YEAR_PREFIX = `${new Date().getFullYear()}-`;

function formatMobileTimestamp(ts) {
  const str = String(ts || '');
  if (!str) return '';
  if (str.startsWith(CURRENT_YEAR_PREFIX)) {
    return str.slice(CURRENT_YEAR_PREFIX.length);
  }
  return str;
}

const MobileLogCardSkeleton = () => (
  <div className='ul-mcard is-skeleton'>
    <div className='ul-mcard-top'>
      <Skeleton.Title style={{ width: '56%', height: 18, borderRadius: 6 }} />
      <Skeleton.Title style={{ width: '28%', height: 18, borderRadius: 999 }} />
    </div>
    <div className='ul-mcard-meta'>
      <Skeleton.Title style={{ width: '72%', height: 14, borderRadius: 4 }} />
    </div>
    <div className='ul-mcard-metrics'>
      <Skeleton.Title style={{ width: '42%', height: 14, borderRadius: 4 }} />
      <Skeleton.Title style={{ width: '38%', height: 14, borderRadius: 4 }} />
    </div>
  </div>
);

const UsageLogsMobileList = ({
  logs = [],
  loading = false,
  isAdminUser = false,
  billingDisplayMode = 'price',
  showCacheHitRate = true,
  sensitiveVisible = true,
  showUserInfoFunc,
  openChannelAffinityUsageCacheModal,
  openLogDetailsModal,
  t,
}) => {
  if (loading && logs.length === 0) {
    return (
      <div className='ul-mlist'>
        {[0, 1, 2, 3].map((idx) => (
          <Skeleton key={idx} loading active placeholder={<MobileLogCardSkeleton />} />
        ))}
      </div>
    );
  }

  if (!loading && logs.length === 0) {
    return (
      <div className='ul-mlist-empty'>
        <Empty
          image={<IllustrationNoResult style={{ width: 128, height: 128 }} />}
          darkModeImage={
            <IllustrationNoResultDark style={{ width: 128, height: 128 }} />
          }
          description={t('搜索无结果')}
        />
      </div>
    );
  }

  return (
    <div className={`ul-mlist${loading ? ' is-loading' : ''}`}>
      {logs.map((record) => {
        const other = getLogOther(record.other);
        const typeMeta = LOG_TYPE_META[record.type] || {
          label: '未知',
          text: 'var(--semi-color-text-2)',
          bg: 'var(--semi-color-fill-0)',
        };
        const isModelType =
          record.type === 0 ||
          record.type === 2 ||
          record.type === 5 ||
          record.type === 6;
        const isTimingType = record.type === 2 || record.type === 5;
        const isError = record.type === 5;
        const isSubscription = other?.billing_source === 'subscription';

        const modelName = record.model_name || '';
        const modelIcon = modelName ? getModelProviderIcon(modelName, t) : null;
        const modelDotColorClass =
          modelName && !modelIcon
            ? ` ul-color-${getUpstreamSemanticColor(modelName)}`
            : '';
        const modelMapped = Boolean(
          other?.is_model_mapped && other?.upstream_model_name,
        );

        const tokenLabel = record.token_name ? t(record.token_name) : '';
        const shownToken = sensitiveVisible ? tokenLabel : '••••';
        const group = record.group || other?.group || '';
        const shownGroup = sensitiveVisible ? group : '••••';
        const groupRatio = getEffectiveGroupRatio(other);
        const promoBase = getPromoBaseRatio(other);
        const groupColorClass = sensitiveVisible
          ? getUpstreamSemanticColor(group)
          : 'grey';

        const adminInfo = other?.admin_info;
        const rawUseChannel = Array.isArray(adminInfo?.use_channel)
          ? adminInfo.use_channel.map(String).filter(Boolean)
          : [];
        const hasRetryChain = rawUseChannel.length > 1;
        const affinity = adminInfo?.channel_affinity || null;
        const showChannel =
          isAdminUser && isModelType && Number(record.channel || 0) > 0;
        const showUsername = isAdminUser && Boolean(record.username);

        const promptTokens = Number(record.prompt_tokens || 0);
        const completionTokens = Number(record.completion_tokens || 0);
        const hasTokens =
          isModelType && (promptTokens > 0 || completionTokens > 0);
        const cacheSummary = hasTokens ? getPromptCacheSummary(other) : null;
        const cacheRead = cacheSummary?.cacheReadTokens || 0;
        const cacheWrite = cacheSummary?.cacheWriteTokens || 0;
        const hitRate =
          hasTokens && showCacheHitRate
            ? calcCacheHitRate(
                promptTokens,
                cacheRead,
                cacheWrite,
                Boolean(other?.claude),
              )
            : null;

        const isStream = Boolean(record.is_stream);
        const isTask = other?.is_task === true;
        const isSyncTask = other?.task_sync === true;
        let modeLabel = isStream ? t('流') : t('非流');
        if (isTask) {
          modeLabel = isSyncTask ? t('同步') : t('异步');
        }
        const showStreamError =
          isAdminUser &&
          isTimingType &&
          isStream &&
          other?.stream_status &&
          other.stream_status.status !== 'ok';

        const useTimeSec = Number(record.use_time || 0);
        const frtSec =
          isTimingType && isStream && other?.frt != null && Number(other.frt) > 0
            ? Number(other.frt) / 1000
            : null;
        const frtColor =
          frtSec != null
            ? TIMING_COLORS[getFirstResponseTimeColor(frtSec)]
            : TIMING_COLORS.neutral;
        const totalColor =
          TIMING_COLORS[getResponseTimeColor(useTimeSec, completionTokens)];
        const tps = isTimingType
          ? calcTokensPerSecond(useTimeSec, completionTokens)
          : null;
        const showMetricsStrip =
          hasTokens || (isTimingType && (useTimeSec > 0 || showStreamError));

        const showCost =
          isModelType && (record.type !== 5 || Number(record.quota || 0) > 0);
        const detailLine = buildSingleLineDetail(
          record,
          record.content,
          billingDisplayMode,
          t,
        );

        const handleOpenDetails = () => {
          openLogDetailsModal?.(record);
        };

        return (
          <div
            key={record.key ?? record.id}
            className={`ul-mcard${isError ? ' is-error' : ''}`}
            role='button'
            tabIndex={0}
            onClick={handleOpenDetails}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleOpenDetails();
              }
            }}
          >
            {/* Row 1: 模型 / 标题 + 费用 + 类型 */}
            <div className='ul-mcard-top'>
              <div className='ul-mcard-title'>
                {isModelType && modelName ? (
                  <>
                    {modelIcon ? (
                      <span className='ul-mcard-model-icon'>{modelIcon}</span>
                    ) : (
                      <span
                        className={`ul-model-dot${modelDotColorClass}`}
                        aria-hidden='true'
                      />
                    )}
                    <span className='ul-mcard-model-name'>{modelName}</span>
                    {modelMapped ? (
                      <Route
                        size={12}
                        className='ul-mcard-mapped-icon'
                        aria-label={t('模型映射')}
                      />
                    ) : null}
                  </>
                ) : (
                  <span className='ul-mcard-model-name'>
                    {t(typeMeta.label)}
                  </span>
                )}
              </div>

              <div className='ul-mcard-right'>
                {showCost ? (
                  <span className='ul-mcard-cost'>
                    {isSubscription ? (
                      <span
                        className='ul-mcard-sub-dot'
                        title={t('由订阅抵扣')}
                      />
                    ) : null}
                    <span>{renderQuota(record.quota, 6)}</span>
                  </span>
                ) : null}
                <span
                  className='ul-mcard-type'
                  style={{ color: typeMeta.text, background: typeMeta.bg }}
                >
                  {t(typeMeta.label)}
                </span>
              </div>
            </div>

            {/* Row 2: 时间 · 令牌 · 分组 · 管理员渠道/用户 */}
            <div className='ul-mcard-meta'>
              <span className='ul-mcard-time'>
                {formatMobileTimestamp(record.timestamp2string)}
              </span>

              {isModelType && tokenLabel ? (
                <span className='ul-mcard-chip'>
                  <KeyRound size={10} strokeWidth={2.1} />
                  <span className='ul-mcard-chip-text'>{shownToken}</span>
                </span>
              ) : null}

              {isModelType && (group || groupRatio !== null) ? (
                <span
                  className='ul-mcard-group'
                  style={promoBase !== null ? { maxWidth: 200 } : undefined}
                >
                  {group ? (
                    <span className={`ul-group-name ul-color-${groupColorClass}`}>
                      {shownGroup}
                    </span>
                  ) : null}
                  {groupRatio !== null ? (
                    <span
                      className='ul-mcard-ratio'
                      style={
                        promoBase !== null
                          ? { color: PROMO_COLOR, fontWeight: 600 }
                          : undefined
                      }
                    >
                      {formatRatioCompact(groupRatio)}x
                    </span>
                  ) : null}
                  {promoBase !== null ? <PromoTag /> : null}
                </span>
              ) : null}

              {showChannel ? (
                <span className='ul-mcard-chip is-mono'>
                  <span>#{record.channel}</span>
                  {hasRetryChain ? (
                    <GitBranch size={10} color='#f59e0b' />
                  ) : null}
                  {affinity ? (
                    <span
                      className='ul-mcard-affinity-trigger'
                      onClick={(e) => {
                        e.stopPropagation();
                        openChannelAffinityUsageCacheModal?.(affinity);
                      }}
                    >
                      <Sparkles
                        size={10}
                        color='#f59e0b'
                        fill='#f59e0b'
                      />
                    </span>
                  ) : null}
                </span>
              ) : null}

              {showUsername ? (
                <span
                  className='ul-mcard-chip is-user'
                  onClick={(e) => {
                    e.stopPropagation();
                    showUserInfoFunc?.(record.user_id);
                  }}
                >
                  <UserIcon size={10} strokeWidth={2.1} />
                  <span className='ul-mcard-chip-text'>
                    {sensitiveVisible ? record.username : '••••'}
                  </span>
                </span>
              ) : null}
            </div>

            {/* Row 3: Token / 缓存命中率 + 流 / 耗时 / 速度 */}
            {showMetricsStrip ? (
              <div className='ul-mcard-metrics'>
                <div className='ul-mcard-metrics-group'>
                  {hasTokens ? (
                    <span className='ul-mcard-tokens'>
                      {promptTokens.toLocaleString()} /{' '}
                      {completionTokens.toLocaleString()}
                    </span>
                  ) : null}
                  {cacheRead > 0 ? (
                    <span className='ul-mcard-cache'>
                      ↓{formatTokenCount(cacheRead)}
                    </span>
                  ) : null}
                  {cacheWrite > 0 ? (
                    <span className='ul-mcard-cache'>
                      ↑{formatTokenCount(cacheWrite)}
                    </span>
                  ) : null}
                  {hitRate !== null ? (
                    <span className='ul-cache-hit-badge'>
                      {hitRate.toFixed(1)}%
                    </span>
                  ) : null}
                </div>

                {isTimingType ? (
                  <div className='ul-mcard-metrics-group is-timing'>
                    <span
                      className={`ul-mcard-mode${isStream ? ' is-stream' : ''}`}
                    >
                      {modeLabel}
                      {showStreamError ? (
                        <CircleAlert
                          size={11}
                          strokeWidth={2.4}
                          color='var(--semi-color-danger)'
                        />
                      ) : null}
                    </span>
                    {frtSec != null ? (
                      <span className='ul-mcard-stat'>
                        <span className='ul-mcard-stat-k'>{t('首字')}</span>
                        <span style={{ color: frtColor, fontWeight: 600 }}>
                          {formatUseTime(frtSec)}
                        </span>
                      </span>
                    ) : null}
                    {useTimeSec > 0 ? (
                      <span
                        className='ul-mcard-stat'
                        style={{ color: totalColor, fontWeight: 600 }}
                      >
                        {formatUseTime(useTimeSec)}
                      </span>
                    ) : null}
                    {tps != null ? (
                      <span className='ul-mcard-tps'>
                        {formatTokensPerSecond(tps)}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Row 4: 摘要 / 错误信息 + 详情入口 */}
            <div
              className={`ul-mcard-foot${detailLine?.danger ? ' is-danger' : ''}`}
            >
              <span className='ul-mcard-summary'>
                {detailLine ? (
                  <>
                    <span>{detailLine.primary}</span>
                    {detailLine.extraCount > 0 ? (
                      <span className='ul-detail-more'>
                        {' '}
                        +{detailLine.extraCount}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className='ul-mcard-summary-muted'>
                    {t('查看完整详情')}
                  </span>
                )}
              </span>
              <span className='ul-mcard-more'>
                <span>{t('详情')}</span>
                <ChevronRight size={13} />
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default UsageLogsMobileList;
