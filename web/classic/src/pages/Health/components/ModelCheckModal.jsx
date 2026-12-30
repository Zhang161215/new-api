import React, { useEffect, useState } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { API } from '../../../helpers';
import { formatFullDateTime } from '../utils';
import { PelicanPreview, PelicanThumb } from './PelicanImage';

export const MODEL_CHECK_STATUS = {
  ok: { cls: 'is-ok', label: '正常' },
  abnormal: { cls: 'is-err', label: '异常' },
  none: { cls: 'is-idle', label: '暂无结果' },
};

const ModelCheckPill = ({ status }) => {
  const { t } = useTranslation();
  const meta = MODEL_CHECK_STATUS[status] || MODEL_CHECK_STATUS.none;
  return (
    <span className={`ch-mgr-status-pill ${meta.cls}`}>{t(meta.label)}</span>
  );
};

const BAR_SLOTS = 24;

// 同一小时的结果会合并，检测过程中时间会更新，用小时作标识
const hourOf = (r) => Math.floor(r.checked_at / 3600);

// 一次检测的总结论：任一项异常即为异常
const overallStatus = (r) => {
  const results = [r.fingerprint, r.thinking];
  if (results.includes('abnormal')) return 'abnormal';
  return results.includes('ok') ? 'ok' : 'none';
};

const BAR_CLASS = { ok: 'healthy', abnormal: 'error', none: 'no_data' };

// 降智检测弹窗内容：默认只显示红绿方块，点击方块查看该次时间和结果
const ModelCheckContent = ({ group, check }) => {
  const { t } = useTranslation();
  const [latest, setLatest] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let timer;
    const load = async () => {
      let next;
      try {
        const res = await API.get('/api/group-health', {
          params: { range: 'hour', group },
          skipErrorHandler: true,
        });
        next = res?.data?.data?.groups?.[0]?.model_check || {
          ...check,
          running: false,
        };
      } catch {
        next = null;
      }
      if (cancelled) return;
      setLatest((prev) => next || prev || { ...check, failed: true });
      // 检测未完成时每 5 秒取一次结果
      if (next ? next.running : check.running) timer = setTimeout(load, 5000);
    };
    setLatest(null);
    setSelected(null);
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [group, check]);

  const current = latest || check;
  // 左旧右新，与卡片上的健康状态条方向一致
  const rows = (latest?.history || []).slice(0, BAR_SLOTS).reverse();
  const picked = rows.find((r) => hourOf(r) === selected);
  const drawings = latest?.drawings || [];
  let hint = t('点击方块查看检测时间和结果');
  if (!latest) hint = t('加载中...');
  else if (latest.failed) hint = t('加载检测记录失败');
  else if (rows.length === 0 && latest.running)
    hint = t('首次检测需要几分钟，请稍候');
  else if (rows.length === 0) hint = t('近 7 天暂无检测记录');

  return (
    <section className='ch-mc-detail'>
      <div className='ch-mc-detail-head'>
        <strong>{t('检测结果')}</strong>
        <ModelCheckPill status={current.status} />
        {current.running && (
          <span className='ch-mc-running'>
            {t('检测中，结果会自动更新')}
          </span>
        )}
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
              key={hourOf(r)}
              type='button'
              className={`ch-hb-seg ch-mc-seg ch-hb-seg-${BAR_CLASS[overallStatus(r)]}`}
              aria-pressed={selected === hourOf(r)}
              aria-label={`${formatFullDateTime(r.checked_at)} ${t(MODEL_CHECK_STATUS[overallStatus(r)].label)}`}
              onClick={() =>
                setSelected(selected === hourOf(r) ? null : hourOf(r))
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

const ModelCheckModal = ({ groupItem, onClose }) => {
  const { t } = useTranslation();
  return (
    <Modal
      visible={Boolean(groupItem)}
      onCancel={onClose}
      footer={null}
      centered
      width={Math.min(660, window.innerWidth - 24)}
      className='ch-modal'
      title={groupItem ? `${groupItem.name} · ${t('降智检测')}` : ''}
    >
      {groupItem && (
        <ModelCheckContent
          group={groupItem.group}
          check={groupItem.model_check}
        />
      )}
    </Modal>
  );
};

export default ModelCheckModal;
