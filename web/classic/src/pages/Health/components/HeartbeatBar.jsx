import React from 'react';
import { Tooltip } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import {
  formatBucketRange,
  formatLatency,
  formatPercent,
} from '../utils';

const HeartbeatBar = ({ buckets = [], rangeKey = 'hour', size = 'card' }) => {
  const { t } = useTranslation();

  return (
    <div className={`ch-hb-wrap ch-hb-${size}`}>
      <div className='ch-hb-bars' role='img' aria-label={t('健康状态时间条')}>
        {buckets.map((bucket, idx) => {
          const lat = formatLatency(bucket);
          const rangeLabel = formatBucketRange(bucket, rangeKey);
          const tooltipContent = (
            <div className='ch-hb-tooltip'>
              <div className='ch-hb-tooltip-time'>{rangeLabel}</div>
              {bucket.has_data ? (
                <div className='ch-hb-tooltip-rows'>
                  <div>
                    <span>{t('成功率')}：</span>
                    <strong>{formatPercent(bucket.success_rate)}</strong>
                  </div>
                  <div>
                    <span>
                      {bucket.is_probe ? t('测试延迟') : t('平均延迟')}：
                    </span>
                    <strong>
                      {lat.text}
                      {lat.isTtft ? ` (${t('首字延迟')})` : ''}
                    </strong>
                  </div>
                  <div>
                    <span>{t('缓存命中率')}：</span>
                    <strong>{formatPercent(bucket.cache_hit_rate)}</strong>
                  </div>
                </div>
              ) : (
                <div className='ch-hb-tooltip-empty'>{t('暂无数据')}</div>
              )}
            </div>
          );

          return (
            <Tooltip
              key={bucket.start_ts || idx}
              content={tooltipContent}
              position='top'
              mouseEnterDelay={40}
              className='ch-hb-tooltip-popover'
            >
              <span
                className={`ch-hb-seg ch-hb-seg-${bucket.status || 'no_data'}`}
                onClick={(e) => e.stopPropagation()}
              />
            </Tooltip>
          );
        })}
      </div>
      <div className='ch-hb-axis'>
        <span>{t('过去')}</span>
        <span>{t('现在')}</span>
      </div>
    </div>
  );
};

export default HeartbeatBar;
