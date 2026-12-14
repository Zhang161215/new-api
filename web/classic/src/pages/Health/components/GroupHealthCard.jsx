import React from 'react';
import { Tooltip } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { Activity, Clock, Database, KeyRound, List } from 'lucide-react';
import HeartbeatBar from './HeartbeatBar';
import {
  formatFullDateTime,
  formatLatency,
  formatPercent,
  formatRatioBadge,
  getStatusMeta,
  getSuccessRateClass,
  renderPlatformIcon,
} from '../utils';

const GroupHealthCard = ({
  item,
  onOpenDetail,
  onOpenModels,
  onCreateToken,
}) => {
  const { t } = useTranslation();
  const statusMeta = getStatusMeta(item.status, t);
  const latency = formatLatency(item);
  const successCls = getSuccessRateClass(item.success_rate, item.has_data);
  const lastActiveStr = item.last_active_at
    ? formatFullDateTime(item.last_active_at)
    : t('暂无数据');

  const latencyTooltip = item.has_data ? (
    <div className='ch-metric-tip'>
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
  ) : null;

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
          {renderPlatformIcon(item.platform_key, 22)}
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
              <span className='ch-pill ch-pill-model' title={item.probe_model}>
                {item.probe_model}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* 3 Inset KPI Metric Tiles */}
      <div className='ch-kpi-grid'>
        {latencyTooltip ? (
          <Tooltip content={latencyTooltip} position='top'>
            <div className='ch-kpi-tile'>
              <div className='ch-kpi-label'>
                <Clock size={12.5} />
                <span>{t('平均延迟')}</span>
              </div>
              <div className='ch-kpi-sub'>{t('近 24 小时')}</div>
              <div className='ch-kpi-val'>{latency.text}</div>
            </div>
          </Tooltip>
        ) : (
          <div className='ch-kpi-tile'>
            <div className='ch-kpi-label'>
              <Clock size={12.5} />
              <span>{t('平均延迟')}</span>
            </div>
            <div className='ch-kpi-sub'>{t('近 24 小时')}</div>
            <div className='ch-kpi-val ch-val-muted'>{latency.text}</div>
          </div>
        )}

        <div className='ch-kpi-tile'>
          <div className='ch-kpi-label'>
            <Activity size={12.5} />
            <span>{t('成功率')}</span>
          </div>
          <div className='ch-kpi-sub'>{t('近 24 小时')}</div>
          <div className={`ch-kpi-val ${successCls}`}>
            {item.has_data ? formatPercent(item.success_rate) : '—'}
          </div>
        </div>

        <div className='ch-kpi-tile'>
          <div className='ch-kpi-label'>
            <Database size={12.5} />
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
          <div className='ch-card-time'>
            <div>{t('近 24 小时')}</div>
            <div className='ch-card-time-val'>{lastActiveStr}</div>
          </div>
          <div
            className='ch-card-actions'
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type='button'
              className='ch-action-pill'
              onClick={() => onOpenModels(item)}
            >
              <List size={13} />
              <span>{t('查看模型')}</span>
            </button>
            <button
              type='button'
              className='ch-action-pill'
              onClick={() => onCreateToken(item)}
            >
              <KeyRound size={13} />
              <span>{t('创建 API 密钥')}</span>
            </button>
          </div>
        </div>

        <HeartbeatBar buckets={item.buckets} rangeKey='hour' size='card' />
      </div>
    </div>
  );
};

export default GroupHealthCard;
