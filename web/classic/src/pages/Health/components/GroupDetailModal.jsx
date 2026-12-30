import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Spin } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { API, showError } from '../../../helpers';
import HeartbeatBar from './HeartbeatBar';
import ModelCheckHistory from './ModelCheckHistory';
import {
  formatBucketRange,
  formatLatency,
  formatPercent,
  getStatusMeta,
  getSuccessRateClass,
} from '../utils';

const RANGE_OPTIONS = [
  { key: 'hour', label: '近 24 小时' },
  { key: 'day', label: '近 30 天' },
  { key: 'week', label: '近 12 周' },
];

const MODAL_CACHE_TTL_MS = 60 * 1000;
const detailRangeCache = new Map(); // `${group}:${range}` -> { data, ts }

function readDetailCache(group, rangeKey) {
  const entry = detailRangeCache.get(`${group}:${rangeKey}`);
  if (!entry) return null;
  if (Date.now() - entry.ts > MODAL_CACHE_TTL_MS) {
    detailRangeCache.delete(`${group}:${rangeKey}`);
    return null;
  }
  return entry.data;
}

function writeDetailCache(group, rangeKey, data) {
  if (!group || !data) return;
  detailRangeCache.set(`${group}:${rangeKey}`, { data, ts: Date.now() });
}

const GroupDetailModal = ({
  visible,
  groupItem,
  prefetchedRanges,
  onClose,
}) => {
  const { t } = useTranslation();
  const [rangeKey, setRangeKey] = useState('hour');
  const [cacheByRange, setCacheByRange] = useState({});
  const [loading, setLoading] = useState(false);

  // Hydrate immediately from hour item, page-level prefetched day/week data, and 60s modal cache.
  useEffect(() => {
    if (!visible || !groupItem?.group) return;
    const g = groupItem.group;
    setRangeKey('hour');
    const next = { hour: groupItem };
    const preDay = prefetchedRanges?.day?.[g] || readDetailCache(g, 'day');
    const preWeek = prefetchedRanges?.week?.[g] || readDetailCache(g, 'week');
    if (preDay) next.day = preDay;
    if (preWeek) next.week = preWeek;
    setCacheByRange(next);
  }, [visible, groupItem?.group]);

  // If background prefetch lands while modal is open, merge seamlessly.
  useEffect(() => {
    if (!visible || !groupItem?.group || !prefetchedRanges) return;
    const g = groupItem.group;
    setCacheByRange((prev) => {
      let changed = false;
      const next = { ...prev };
      if (!next.day && prefetchedRanges.day?.[g]) {
        next.day = prefetchedRanges.day[g];
        changed = true;
      }
      if (!next.week && prefetchedRanges.week?.[g]) {
        next.week = prefetchedRanges.week[g];
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [visible, groupItem?.group, prefetchedRanges]);

  useEffect(() => {
    if (!visible || !groupItem?.group) return;
    if (rangeKey === 'hour') {
      setLoading(false);
      return;
    }
    const g = groupItem.group;
    if (cacheByRange[rangeKey] || prefetchedRanges?.[rangeKey]?.[g]) {
      setLoading(false);
      return;
    }

    const cached = readDetailCache(g, rangeKey);
    if (cached) {
      setCacheByRange((prev) => ({ ...prev, [rangeKey]: cached }));
      setLoading(false);
      return;
    }

    let cancelled = false;
    const fetchRange = async () => {
      setLoading(true);
      try {
        const res = await API.get('/api/group-health', {
          params: { range: rangeKey, group: g },
          skipErrorHandler: true,
        });
        if (!cancelled && res?.data?.success) {
          const found = (res.data.data?.groups || [])[0];
          if (found) {
            writeDetailCache(g, rangeKey, found);
            setCacheByRange((prev) => ({ ...prev, [rangeKey]: found }));
          }
        }
      } catch (err) {
        if (!cancelled) {
          showError(t('加载渠道历史数据失败'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    fetchRange();
    return () => {
      cancelled = true;
    };
  }, [visible, groupItem?.group, rangeKey, cacheByRange, t]);

  const activeData =
    cacheByRange[rangeKey] ||
    (rangeKey !== 'hour' && groupItem?.group
      ? prefetchedRanges?.[rangeKey]?.[groupItem.group]
      : null) ||
    groupItem;
  const statusMeta = getStatusMeta(groupItem?.status, t);

  const tableRows = useMemo(() => {
    const buckets = activeData?.buckets || [];
    // Newest non-empty bucket first, matching zzshu.cc detail table.
    return [...buckets].reverse().filter((b) => b.has_data);
  }, [activeData]);

  if (!groupItem) return null;

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      footer={null}
      width={Math.min(660, window.innerWidth - 24)}
      centered
      className='ch-modal ch-detail-modal'
      title={
        <div className='ch-detail-header'>
          <div className='ch-detail-title-row'>
            <span className='ch-detail-name'>{groupItem.name}</span>
            <span className={`ch-status-badge ${statusMeta.cls}`}>
              <span className='ch-status-dot' aria-hidden='true' />
              <span>{statusMeta.label}</span>
            </span>
          </div>
          {groupItem.description ? (
            <div className='ch-detail-desc'>{groupItem.description}</div>
          ) : null}
        </div>
      }
    >
      <div className='ch-detail-body'>
        {visible && groupItem.model_check ? (
          <ModelCheckHistory
            group={groupItem.group}
            check={groupItem.model_check}
          />
        ) : null}

        {/* Time range tabs */}
        <div className='ch-range-tabs' role='tablist'>
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type='button'
              role='tab'
              aria-selected={rangeKey === opt.key}
              className={`ch-range-tab ${rangeKey === opt.key ? 'is-active' : ''}`}
              onClick={() => setRangeKey(opt.key)}
            >
              {t(opt.label)}
            </button>
          ))}
        </div>

        <Spin spinning={loading}>
          <div className='ch-detail-hb'>
            <HeartbeatBar
              buckets={activeData?.buckets || []}
              rangeKey={rangeKey}
              size='modal'
            />
          </div>

          <div className='ch-detail-table-wrap'>
            <table className='ch-detail-table'>
              <thead>
                <tr>
                  <th>{t('时间范围')}</th>
                  <th className='is-num'>{t('成功率')}</th>
                  <th className='is-num'>{t('平均延迟')}</th>
                  <th className='is-num'>{t('缓存命中率')}</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.length > 0 ? (
                  tableRows.map((b) => {
                    const lat = formatLatency(b);
                    const srCls = getSuccessRateClass(b.success_rate, b.has_data);
                    return (
                      <tr key={b.start_ts}>
                        <td className='ch-td-time'>
                          {formatBucketRange(b, rangeKey)}
                        </td>
                        <td className={`is-num ${srCls}`}>
                          {formatPercent(b.success_rate)}
                        </td>
                        <td className='is-num'>
                          <span>{lat.text}</span>
                          {lat.isTtft ? (
                            <span className='ch-ttft-note'>
                              {' '}
                              ({t('首字延迟')})
                            </span>
                          ) : null}
                        </td>
                        <td className='is-num'>
                          {formatPercent(b.cache_hit_rate)}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className='ch-detail-empty'>
                      {t('该时间范围内暂无统计数据')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Spin>
      </div>
    </Modal>
  );
};

export default GroupDetailModal;
