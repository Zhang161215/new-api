import React, { useState } from 'react';
import { Tooltip } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { API, showError } from '../../../helpers';
import { formatFullDateTime } from '../utils';
import { PelicanPreview } from './PelicanImage';

const CHECK_META = {
  ok: { cls: 'is-ok', fingerprint: '一致', thinking: '正常' },
  mismatch: { cls: 'is-err', fingerprint: '疑似换模型' },
  low: { cls: 'is-err', thinking: '思考偏低' },
  unsure: { cls: 'is-warn', fingerprint: '无法判断', pelican: '未画出' },
  drawn: { cls: 'is-ok', pelican: '已画出' },
  error: {
    cls: 'is-idle',
    fingerprint: '请求失败',
    thinking: '请求失败',
    pelican: '请求失败',
  },
};

const quotaPerUnit = () =>
  Number(localStorage.getItem('quota_per_unit')) || 500000;
const formatUSD = (value) => `$${Number(value || 0).toFixed(3)}`;

const describeCheck = (check, t) => {
  if (check.status === 'error') return check.message;
  if (check.kind === 'pelican') {
    return check.status === 'drawn' ? '' : t('回答中没有可显示的 SVG');
  }
  if (check.kind === 'thinking') {
    const text = t('答对 {{correct}}/{{total}}，思考 {{tokens}} token', {
      correct: check.correct,
      total: check.total,
      tokens: check.reasoning_tokens,
    });
    return check.baseline_tokens > 0
      ? `${text}${t('（平时约 {{n}}）', { n: check.baseline_tokens })}`
      : text;
  }
  if (!check.predicted) return t('回答不符合检测要求');
  return t('识别为 {{model}}，置信度 {{p}}%，共 {{n}} 轮', {
    model: check.predicted,
    p: Math.min(99, Math.round(Number(check.probability || 0) * 100)),
    n: check.rounds,
  });
};

const checkLabel = (check, t) =>
  t((CHECK_META[check.status] || CHECK_META.unsure)[check.kind] || '无法判断');

// 分组汇总结论，悬停查看各渠道明细
export const ModelCheckResult = ({ result }) => {
  const { t } = useTranslation();
  const checks = result?.checks || [];
  let label = t('待检测');
  let cls = 'is-idle';
  if (result?.running) {
    label = t('检测中');
  } else if (result?.status === 'abnormal') {
    label = t('异常');
    cls = 'is-err';
  } else if (result?.status === 'ok') {
    label = t('正常');
    cls = 'is-ok';
  } else if (checks.length > 0) {
    label = t('无结论');
    cls = 'is-warn';
  }
  const pill = <span className={`ch-mgr-status-pill ${cls}`}>{label}</span>;
  if (checks.length === 0) return pill;
  return (
    <Tooltip
      position='topRight'
      content={
        <div className='ch-mgr-cost-tip'>
          {checks.map((c) => (
            <div key={c.id}>
              #{c.channel_id} {c.channel_name} · {checkLabel(c, t)}：
              {describeCheck(c, t)}
            </div>
          ))}
        </div>
      }
    >
      {pill}
    </Tooltip>
  );
};

const KIND_LABELS = {
  fingerprint: '模型核对',
  thinking: '思考能力',
  pelican: '鹈鹕测试',
};

export const ModelCheckLog = ({ rows, cost }) => {
  const { t } = useTranslation();
  const [preview, setPreview] = useState(null);

  const openDrawing = async (id) => {
    try {
      const res = await API.get('/api/group-health/admin/drawing', {
        params: { id },
        skipErrorHandler: true,
      });
      setPreview(res.data.data);
    } catch {
      showError(t('加载图片失败'));
    }
  };

  return (
    <div className='ch-mgr-card'>
      <div className='ch-mgr-section-head'>
        <div>
          <h2 className='ch-mgr-section-title'>{t('降智检测记录')}</h2>
          <p className='ch-mgr-section-desc'>
            {t(
              '核对渠道实际返回的模型与所售型号是否一致，GPT 模型另外检测思考能力。首次异常会换题复测，确认后才标记。',
            )}
          </p>
        </div>
        <span className='ch-mgr-stat-chip'>
          {t('检测消耗')}{' '}
          <strong>
            {t('24 小时 {{day}}，7 天 {{week}}', {
              day: formatUSD(cost.day_usd),
              week: formatUSD(cost.week_usd),
            })}
          </strong>
        </span>
      </div>
      <div className='ch-mgr-table-wrap ch-mgr-log-scroll'>
        <table className='ch-mgr-table ch-mc-table'>
          <thead>
            <tr>
              <th style={{ width: 164 }}>{t('检测时间')}</th>
              <th style={{ width: '14%' }}>{t('分组')}</th>
              <th style={{ width: '18%' }}>{t('渠道')}</th>
              <th style={{ width: '15%' }}>{t('模型')}</th>
              <th style={{ width: 84 }}>{t('检测类型')}</th>
              <th>{t('结果')}</th>
              <th style={{ width: 72, textAlign: 'right' }}>{t('消耗')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className='ch-detail-empty'>
                  {t('暂无检测记录')}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className='ch-td-time'>
                  {formatFullDateTime(r.created_at)}
                </td>
                <td>{r.channel_group}</td>
                <td>
                  #{r.channel_id} {r.channel_name}
                </td>
                <td className='ch-mgr-mono'>{r.model_name}</td>
                <td>{t(KIND_LABELS[r.kind] || r.kind)}</td>
                <td>
                  <span
                    className={`ch-mgr-status-pill ${(CHECK_META[r.status] || CHECK_META.unsure).cls}`}
                  >
                    {checkLabel(r, t)}
                  </span>
                  {r.status === 'drawn' ? (
                    <button
                      type='button'
                      className='ch-mc-view'
                      onClick={() => openDrawing(r.id)}
                    >
                      {t('查看图片')}
                    </button>
                  ) : (
                    <div className='ch-mc-text'>{describeCheck(r, t)}</div>
                  )}
                </td>
                <td className='is-num'>
                  {formatUSD(r.quota / quotaPerUnit())}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PelicanPreview drawing={preview} onClose={() => setPreview(null)} />
    </div>
  );
};
