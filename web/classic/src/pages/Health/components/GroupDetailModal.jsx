import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Spin } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { API, showError } from '../../../helpers';
import HeartbeatBar from './HeartbeatBar';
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

const GroupDetailModal = ({ visible, groupItem, onClose }) => {
  const { t } = useTranslation();
  const [rangeKey, setRangeKey] = useState('hour');
  const [cacheByRange, setCacheByRange] = useState({});
  const [loading, setLoading] = useState(false);

  // Reset when switching to a different group or opening modal.
  useEffect(() => {
    if (visible && groupItem) {
      setRangeKey('hour');
      setCacheByRange({ hour: groupItem });
    }
  }, [visible, groupItem]);

  useEffect(() => {
    if (!visible || !groupItem?.group) return;
    if (cacheByRange[rangeKey]) return;

    let cancelled = false;
    const fetchRange = async () => {
      setLoading(true);
      try {
        const res = await API.get('/api/group-health', {
          params: { range: rangeKey, group: groupItem.group },
          skipErrorHandler: true,
        });
        if (!cancelled && res?.data?.success) {
          const found = (res.data.data?.groups || [])[0];
          if (found) {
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

  const activeData = cacheByRange[rangeKey] || groupItem;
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
      width={660}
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
