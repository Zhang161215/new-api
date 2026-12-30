import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { API } from '../../../helpers';
import { formatFullDateTime } from '../utils';
import { PelicanPreview, PelicanThumb } from './PelicanImage';

const STATUS_META = {
  ok: { cls: 'is-ok', label: '正常' },
  abnormal: { cls: 'is-err', label: '异常' },
  none: { cls: 'is-idle', label: '暂无结果' },
};

export const ModelCheckPill = ({ status }) => {
  const { t } = useTranslation();
  const meta = STATUS_META[status] || STATUS_META.none;
  return (
    <span className={`ch-mgr-status-pill ${meta.cls}`}>{t(meta.label)}</span>
  );
};

// 分组详情中的降智检测结论与近 7 天记录
const ModelCheckHistory = ({ group, check }) => {
  const { t } = useTranslation();
  const [latest, setLatest] = useState(null);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLatest(null);
    API.get('/api/group-health', {
      params: { range: 'hour', group },
      skipErrorHandler: true,
    })
      .then((res) => {
        const found = res?.data?.data?.groups?.[0]?.model_check;
        if (!cancelled) setLatest(found || { ...check, history: [] });
      })
      .catch(() => {
        if (!cancelled) setLatest({ ...check, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [group, check]);

  const current = latest || check;
  const rows = latest?.history || [];
  const drawings = latest?.drawings || [];
  let emptyText = t('近 7 天暂无检测记录');
  if (!latest) emptyText = t('加载中...');
  else if (latest.failed) emptyText = t('加载检测记录失败');

  return (
    <section className='ch-mc-detail'>
      <div className='ch-mc-detail-head'>
        <strong>{t('降智检测')}</strong>
        <ModelCheckPill status={current.status} />
        {current.checked_at > 0 && (
          <span className='ch-card-check-time'>
            {t('最近检测')} {formatFullDateTime(current.checked_at)}
          </span>
        )}
      </div>
      <p className='ch-mc-detail-desc'>
        {t(
          '定期核对分组实际返回的模型与所售型号是否一致，GPT 模型另外检测思考能力。',
        )}
      </p>
      <div className='ch-detail-table-wrap ch-mc-detail-table'>
        <table className='ch-detail-table'>
          <thead>
            <tr>
              <th>{t('检测时间')}</th>
              <th>{t('检测模型')}</th>
              <th>{t('模型核对')}</th>
              <th>{t('思考能力')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className='ch-detail-empty'>
                  {emptyText}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.checked_at}>
                <td className='ch-td-time'>
                  {formatFullDateTime(r.checked_at).slice(5, 16)}
                </td>
                <td>{r.model}</td>
                <td>
                  {r.fingerprint ? (
                    <ModelCheckPill status={r.fingerprint} />
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  {r.thinking ? <ModelCheckPill status={r.thinking} /> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {drawings.length > 0 && (
        <div className='ch-pelican'>
          <strong>{t('鹈鹕测试')}</strong>
          <p className='ch-mc-detail-desc'>
            {t(
              '让模型绘制「骑自行车的鹈鹕」，画面越完整说明能力越好。仅供对比，不参与上方结论。',
            )}
          </p>
          <div className='ch-pelican-grid'>
            {drawings.map((d) => (
              <PelicanThumb
                key={`${d.created_at}-${d.svg.length}`}
                drawing={d}
                onOpen={() => setPreview(d)}
              />
            ))}
          </div>
          <PelicanPreview drawing={preview} onClose={() => setPreview(null)} />
        </div>
      )}
    </section>
  );
};

export default ModelCheckHistory;
