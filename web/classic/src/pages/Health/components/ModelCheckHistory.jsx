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

const BAR_SLOTS = 24;

// 一次检测的总结论：任一项异常即为异常
const overallStatus = (r) => {
  const results = [r.fingerprint, r.thinking];
  if (results.includes('abnormal')) return 'abnormal';
  return results.includes('ok') ? 'ok' : 'none';
};

const BAR_CLASS = { ok: 'healthy', abnormal: 'error', none: 'no_data' };

// 分组详情中的降智检测：默认只显示红绿方块，点击方块查看该次时间和结果
const ModelCheckHistory = ({ group, check }) => {
  const { t } = useTranslation();
  const [latest, setLatest] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLatest(null);
    setSelected(null);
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
  // 左旧右新，与下方健康状态条方向一致
  const rows = (latest?.history || []).slice(0, BAR_SLOTS).reverse();
  const picked = rows.find((r) => r.checked_at === selected);
  const drawings = latest?.drawings || [];
  let hint = t('点击方块查看检测时间和结果');
  if (!latest) hint = t('加载中...');
  else if (latest.failed) hint = t('加载检测记录失败');
  else if (rows.length === 0) hint = t('近 7 天暂无检测记录');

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
      <div className='ch-hb-wrap ch-hb-modal'>
        <div className='ch-hb-bars'>
          {Array.from({ length: BAR_SLOTS - rows.length }, (_, i) => (
            <span key={i} className='ch-hb-seg ch-hb-seg-no_data' />
          ))}
          {rows.map((r) => (
            <button
              key={r.checked_at}
              type='button'
              className={`ch-hb-seg ch-mc-seg ch-hb-seg-${BAR_CLASS[overallStatus(r)]}`}
              aria-pressed={selected === r.checked_at}
              aria-label={`${formatFullDateTime(r.checked_at)} ${t(STATUS_META[overallStatus(r)].label)}`}
              onClick={() =>
                setSelected(selected === r.checked_at ? null : r.checked_at)
              }
            />
          ))}
        </div>
        <div className='ch-hb-axis'>
          <span>{t('过去')}</span>
          <span>{t('现在')}</span>
        </div>
      </div>
      <div className='ch-mc-picked' aria-live='polite'>
        {picked ? (
          <>
            <strong>
              {formatFullDateTime(picked.checked_at).slice(5, 16)}
            </strong>
            <span>{picked.model}</span>
            {picked.fingerprint && (
              <span>
                {t('模型核对')} <ModelCheckPill status={picked.fingerprint} />
              </span>
            )}
            {picked.thinking && (
              <span>
                {t('思考能力')} <ModelCheckPill status={picked.thinking} />
              </span>
            )}
          </>
        ) : (
          hint
        )}
      </div>
      {drawings.length > 0 && (
        <div className='ch-pelican'>
          <div className='ch-mc-detail-head'>
            <strong>{t('鹈鹕测试')}</strong>
            <span className='ch-card-check-time'>
              {t('仅供对比，点击图片放大')}
            </span>
          </div>
          <div className='ch-pelican-row'>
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
