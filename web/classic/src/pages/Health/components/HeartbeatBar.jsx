import React, { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  formatBucketRange,
  formatLatency,
  formatPercent,
} from '../utils';

const HeartbeatBar = memo(
  ({ buckets = [], rangeKey = 'hour', size = 'card' }) => {
    const { t } = useTranslation();
    const [hoveredIdx, setHoveredIdx] = useState(-1);

    const hoveredBucket =
      hoveredIdx >= 0 && hoveredIdx < buckets.length
        ? buckets[hoveredIdx]
        : null;
    const total = buckets.length || 1;
    const anchorPct =
      hoveredIdx >= 0 ? ((hoveredIdx + 0.5) / total) * 100 : 50;

    // Clamp tooltip alignment near left/right edges so first & last bars never clip outside the card.
    let alignClass = 'is-center';
    if (anchorPct < 24) {
      alignClass = 'is-left';
    } else if (anchorPct > 76) {
      alignClass = 'is-right';
    }

    const hoveredLat = hoveredBucket ? formatLatency(hoveredBucket) : null;

    return (
      <div
        className={`ch-hb-wrap ch-hb-${size}`}
        onMouseLeave={() => setHoveredIdx(-1)}
        onPointerLeave={() => setHoveredIdx(-1)}
      >
        <div
          className='ch-hb-bars'
          role='img'
          aria-label={t('健康状态时间条')}
          onMouseLeave={() => setHoveredIdx(-1)}
        >
          {buckets.map((bucket, idx) => (
            <span
              key={bucket.start_ts || idx}
              className={`ch-hb-seg ch-hb-seg-${bucket.status || 'no_data'}${
                hoveredIdx === idx ? ' is-hovered' : ''
              }`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onClick={(e) => e.stopPropagation()}
            />
          ))}

          {hoveredBucket && (
            <div
              className={`ch-hb-float-tip ${alignClass}`}
              style={{ left: `${anchorPct}%` }}
              role='tooltip'
            >
              <div className='ch-hb-tooltip-time'>
                {formatBucketRange(hoveredBucket, rangeKey)}
              </div>
              {hoveredBucket.has_data ? (
                <div className='ch-hb-tooltip-rows'>
                  <div>
                    <span>{t('成功率')}：</span>
                    <strong>{formatPercent(hoveredBucket.success_rate)}</strong>
                  </div>
                  <div>
                    <span>
                      {hoveredBucket.is_probe
                        ? t('测试延迟')
                        : t('平均延迟')}
                      ：
                    </span>
                    <strong>
                      {hoveredLat.text}
                      {hoveredLat.isTtft ? ` (${t('首字延迟')})` : ''}
                    </strong>
                  </div>
                  <div>
                    <span>{t('缓存命中率')}：</span>
                    <strong>
                      {formatPercent(hoveredBucket.cache_hit_rate)}
                    </strong>
                  </div>
                </div>
              ) : (
                <div className='ch-hb-tooltip-empty'>{t('暂无数据')}</div>
              )}
            </div>
          )}
        </div>
        <div className='ch-hb-axis'>
          <span>{t('过去')}</span>
          <span>{t('现在')}</span>
        </div>
      </div>
    );
  },
);

export default HeartbeatBar;
