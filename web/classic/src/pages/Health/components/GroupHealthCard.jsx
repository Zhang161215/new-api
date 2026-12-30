import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Clock, Database, KeyRound, List } from 'lucide-react';
import HeartbeatBar from './HeartbeatBar';
import { MODEL_CHECK_STATUS } from './ModelCheckModal';
import {
  formatFullDateTime,
  formatLatency,
  formatPercent,
  formatRatioBadge,
  getStatusMeta,
  getSuccessRateClass,
  renderPlatformIcon,
} from '../utils';

function formatCompactTime(ts) {
  const full = formatFullDateTime(ts);
  if (!full) return '';
  // MM-DD HH:mm:ss keeps footer crisp on compact 4-column cards
  return full.length >= 19 ? full.slice(5) : full;
}

const GroupHealthCard = memo(
  ({ item, onOpenDetail, onOpenCheck, onOpenModels, onCreateToken }) => {
    const { t } = useTranslation();
    const statusMeta = getStatusMeta(item.status, t);
    const latency = formatLatency(item);
    const successCls = getSuccessRateClass(item.success_rate, item.has_data);
    const lastActiveFull = item.last_active_at
      ? formatFullDateTime(item.last_active_at)
      : t('暂无数据');
    const lastActiveCompact = item.last_active_at
      ? formatCompactTime(item.last_active_at)
      : t('暂无数据');

    return (
      <div
        className='ch-card'
        role='button'
        tabIndex={0}
        aria-label={t('查看 {{name}} 的详情', { name: item.name })}
        onClick={() => onOpenDetail(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenDetail(item);
          }
        }}
      >
        {/* Card Header */}
        <div className='ch-card-head'>
          <div className='ch-card-avatar' aria-hidden='true'>
            {renderPlatformIcon(item.platform_key, 19)}
          </div>
          <div className='ch-card-head-main'>
            <div className='ch-card-title-row'>
              <h3 className='ch-card-title' title={item.name}>
                {item.name}
              </h3>
              <span className={`ch-status-badge ${statusMeta.cls}`}>
                <span className='ch-status-dot' aria-hidden='true' />
                <span>{statusMeta.label}</span>
              </span>
            </div>
            <div className='ch-card-badges'>
              {item.platform_key && item.platform_key !== 'other' ? (
                <span className='ch-pill ch-pill-platform'>
                  {t(item.platform)}
                </span>
              ) : null}
              <span className='ch-pill ch-pill-ratio'>
                {t('倍率')} {formatRatioBadge(item.ratio)}
              </span>
              {item.probe_model ? (
                <span
                  className='ch-pill ch-pill-model'
                  title={item.probe_model}
                >
                  {item.probe_model}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* 3 Inset KPI Metric Tiles */}
        <div className='ch-kpi-grid'>
          <div className='ch-kpi-tile ch-kpi-tile-lat'>
            <div className='ch-kpi-label'>
              <Clock size={11} />
              <span>{t('平均延迟')}</span>
            </div>
            <div className='ch-kpi-sub'>{t('近 24 小时')}</div>
            <div
              className={`ch-kpi-val ${!item.has_data ? 'ch-val-muted' : ''}`}
            >
              {latency.text}
            </div>
            {item.has_data && (
              <div className='ch-kpi-hover-tip' role='tooltip'>
                {item.avg_ttft > 0 ? (
                  <div>
                    {t('平均首字延迟')}：{Number(item.avg_ttft).toFixed(2)}s
                  </div>
                ) : null}
                {item.avg_latency > 0 ? (
                  <div>
                    {t('端到端平均耗时')}：{Number(item.avg_latency).toFixed(2)}s
                  </div>
                ) : null}
                {item.avg_tps > 0 ? (
                  <div>
                    {t('平均生成速度')}：{Number(item.avg_tps).toFixed(1)} t/s
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className='ch-kpi-tile'>
            <div className='ch-kpi-label'>
              <Activity size={11} />
              <span>{t('成功率')}</span>
            </div>
            <div className='ch-kpi-sub'>{t('近 24 小时')}</div>
            <div className={`ch-kpi-val ${successCls}`}>
              {item.has_data ? formatPercent(item.success_rate) : '—'}
            </div>
          </div>

          <div className='ch-kpi-tile'>
            <div className='ch-kpi-label'>
              <Database size={11} />
              <span>{t('缓存命中率')}</span>
            </div>
            <div className='ch-kpi-sub'>{t('近 1440 分钟')}</div>
            <div
              className={`ch-kpi-val ${item.cache_hit_rate == null ? 'ch-val-muted' : ''}`}
            >
              {formatPercent(item.cache_hit_rate)}
            </div>
          </div>
        </div>

        {/* Footer: timestamp + action buttons + 24h heartbeat bar */}
        <div className='ch-card-foot'>
          <div className='ch-card-foot-top'>
            <div className='ch-card-time' title={lastActiveFull}>
              <div>{t('近 24 小时')}</div>
              <div className='ch-card-time-val'>{lastActiveCompact}</div>
            </div>
            <div
              className='ch-card-actions'
              onClick={(e) => e.stopPropagation()}
            >
              {item.model_check ? (
                <button
                  type='button'
                  className='ch-action-pill'
                  title={`${t('降智检测')}：${t(MODEL_CHECK_STATUS[item.model_check.status].label)}`}
                  onClick={() => onOpenCheck(item)}
                >
                  <span
                    className={`ch-check-dot is-${item.model_check.status}${item.model_check.running ? ' is-running' : ''}`}
                    aria-hidden='true'
                  />
                  <span>
                    {item.model_check.running ? t('检测中') : t('降智检测')}
                  </span>
                </button>
              ) : null}
              <button
                type='button'
                className='ch-action-pill'
                onClick={() => onOpenModels(item)}
              >
                <List size={12} />
                <span>{t('查看模型')}</span>
              </button>
              <button
                type='button'
                className='ch-action-pill'
                onClick={() => onCreateToken(item)}
              >
                <KeyRound size={12} />
                <span>{t('创建 API 密钥')}</span>
              </button>
            </div>
          </div>

          <HeartbeatBar buckets={item.buckets} rangeKey='hour' size='card' />
        </div>
      </div>
    );
  },
);

export default GroupHealthCard;
