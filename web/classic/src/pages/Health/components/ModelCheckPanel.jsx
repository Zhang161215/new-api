import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  InputNumber,
  Skeleton,
  Switch,
  Tooltip,
} from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { Play, RefreshCw, Save } from 'lucide-react';
import { API, showError, showSuccess } from '../../../helpers';
import { formatFullDateTime } from '../utils';

const POLL_MS = 5000;

const STATUS_META = {
  ok: { cls: 'is-ok', fingerprint: '一致', thinking: '正常' },
  mismatch: { cls: 'is-err', fingerprint: '疑似换模型' },
  low: { cls: 'is-err', thinking: '思考偏低' },
  unsure: { cls: 'is-warn', fingerprint: '无法判断' },
  error: { cls: 'is-idle', fingerprint: '请求失败', thinking: '请求失败' },
};

const quotaPerUnit = () =>
  Number(localStorage.getItem('quota_per_unit')) || 500000;
const formatUSD = (value) => `$${Number(value || 0).toFixed(3)}`;
const formatPercent = (value) => `${Math.min(99, Math.round(Number(value || 0) * 100))}%`;

const describeCheck = (check, t) => {
  if (check.status === 'error') return check.message;
  if (check.kind === 'thinking') {
    const base = t('答对 {{correct}}/{{total}}，思考 {{tokens}} token', {
      correct: check.correct,
      total: check.total,
      tokens: check.reasoning_tokens,
    });
    return check.baseline_tokens > 0
      ? `${base}${t('（平时约 {{n}}）', { n: check.baseline_tokens })}`
      : base;
  }
  if (!check.predicted) return t('回答不符合检测要求');
  return t('识别为 {{model}}，置信度 {{p}}，共 {{n}} 轮', {
    model: check.predicted,
    p: formatPercent(check.probability),
    n: check.rounds,
  });
};

const CheckResult = ({ check, emptyText }) => {
  const { t } = useTranslation();
  if (!check) return <span className='ch-mgr-cost-cell-sub'>{emptyText}</span>;
  const meta = STATUS_META[check.status] || STATUS_META.unsure;
  const text = describeCheck(check, t);
  return (
    <div className='ch-mgr-diag'>
      <div className='ch-mgr-diag-top'>
        <span className={`ch-mgr-status-pill ${meta.cls}`}>
          {t(meta[check.kind] || '无法判断')}
        </span>
        <span className='ch-mgr-diag-meta'>
          {formatFullDateTime(check.created_at).slice(5)}
        </span>
      </div>
      <Tooltip content={text} position='topLeft'>
        <div className='ch-mc-text'>{text}</div>
      </Tooltip>
    </div>
  );
};

const ModelCheckPanel = () => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState('');
  const [logFilter, setLogFilter] = useState('all');

  const load = useCallback(
    async (resetDraft) => {
      try {
        const res = await API.get('/api/model-check', {
          skipErrorHandler: true,
          disableDuplicate: true,
        });
        if (!res?.data?.success) {
          throw new Error(res?.data?.message || t('加载降智检测数据失败'));
        }
        setData(res.data.data);
        if (resetDraft) setDraft(res.data.data.config);
      } catch (err) {
        showError(
          err?.response?.data?.message ||
            err?.message ||
            t('加载降智检测数据失败'),
        );
      }
    },
    [t],
  );

  useEffect(() => {
    load(true);
  }, [load]);

  const targets = data?.targets || [];
  const runningCount = targets.filter((x) => x.running).length;
  const waiting =
    runningCount > 0 ||
    (data && !data.reference.ready && !data.reference.error);

  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => load(false), POLL_MS);
    return () => clearTimeout(timer);
  }, [waiting, data, load]);

  const isDirty =
    data && draft && JSON.stringify(draft) !== JSON.stringify(data.config);

  const recent = useMemo(() => {
    const rows = data?.recent || [];
    return logFilter === 'abnormal'
      ? rows.filter((r) => r.status === 'mismatch' || r.status === 'low')
      : rows;
  }, [data, logFilter]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await API.put('/api/model-check/config', draft, {
        skipErrorHandler: true,
      });
      if (!res?.data?.success) {
        showError(res?.data?.message || t('保存失败，请重试'));
        return;
      }
      setData(res.data.data);
      setDraft(res.data.data.config);
      showSuccess(t('降智检测配置已保存'));
    } catch (err) {
      showError(err?.response?.data?.message || t('保存失败，请重试'));
    } finally {
      setSaving(false);
    }
  };

  const run = async (target) => {
    const key = target ? `${target.channel_id}/${target.model}` : 'all';
    setStarting(key);
    try {
      const res = await API.post(
        '/api/model-check/run',
        target ? { channel_id: target.channel_id, model: target.model } : {},
        { skipErrorHandler: true },
      );
      if (!res?.data?.success) {
        showError(res?.data?.message || t('启动检测失败'));
        return;
      }
      showSuccess(t('已开始检测，完成后自动显示结果'));
      await load(false);
    } catch (err) {
      showError(err?.response?.data?.message || t('启动检测失败'));
    } finally {
      setStarting('');
    }
  };

  if (!data || !draft) {
    return (
      <div className='ch-mgr-wrap'>
        <div className='ch-mgr-card'>
          <Skeleton active placeholder={<Skeleton.Paragraph rows={5} />} />
        </div>
      </div>
    );
  }

  const abnormal = targets.filter(
    (x) => x.fingerprint?.status === 'mismatch' || x.thinking?.status === 'low',
  ).length;

  return (
    <div className='ch-mgr-wrap'>
      <div className='ch-mgr-card ch-mgr-global'>
        <div className='ch-mgr-global-top'>
          <div className='ch-mgr-global-controls'>
            <div className='ch-mgr-control-item'>
              <Switch
                checked={draft.enabled}
                aria-label={t('启用定时检测')}
                onChange={(v) => setDraft({ ...draft, enabled: v })}
              />
              <span className='ch-mgr-control-label'>{t('启用定时检测')}</span>
            </div>
            <div className='ch-mgr-control-item'>
              <span className='ch-mgr-control-label'>{t('检测间隔')}</span>
              <InputNumber
                size='small'
                min={1}
                max={168}
                suffix={t('小时')}
                value={draft.interval_hours}
                onChange={(v) =>
                  setDraft({ ...draft, interval_hours: Number(v) || 6 })
                }
                style={{ width: 110 }}
              />
            </div>
            <div className='ch-mgr-control-item'>
              <span className='ch-mgr-control-label'>
                {t('每个渠道检测模型数')}
              </span>
              <InputNumber
                size='small'
                min={1}
                max={5}
                value={draft.models_per_channel}
                onChange={(v) =>
                  setDraft({ ...draft, models_per_channel: Number(v) || 2 })
                }
                style={{ width: 80 }}
              />
            </div>
            <div className='ch-mgr-control-item'>
              <Switch
                checked={draft.thinking_enabled}
                aria-label={t('检测 GPT 思考能力')}
                onChange={(v) => setDraft({ ...draft, thinking_enabled: v })}
              />
              <span className='ch-mgr-control-label'>
                {t('检测 GPT 思考能力')}
              </span>
            </div>
          </div>
          <div className='ch-mgr-global-actions'>
            <Button
              size='small'
              theme='solid'
              type='primary'
              icon={<Save size={13.5} />}
              loading={saving}
              disabled={!isDirty}
              onClick={save}
            >
              {t('保存配置')}
            </Button>
            <Button
              size='small'
              theme='light'
              type='secondary'
              icon={<Play size={13} />}
              loading={starting === 'all'}
              disabled={targets.length === 0 || !data.reference.ready}
              onClick={() => run(null)}
            >
              {t('立即检测全部')}
            </Button>
            <button
              type='button'
              className='ch-icon-pill-btn'
              title={t('刷新')}
              aria-label={t('刷新')}
              onClick={() => load(false)}
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>
        <div className='ch-mgr-summary-row'>
          <span className='ch-mgr-stat-chip'>
            {t('检测项')} <strong>{targets.length}</strong>
          </span>
          <span
            className={`ch-mgr-stat-chip ${abnormal > 0 ? 'is-red' : 'is-green'}`}
          >
            {t('当前异常')} <strong>{abnormal}</strong>
          </span>
          {runningCount > 0 && (
            <span className='ch-mgr-stat-chip is-blue'>
              {t('检测中')} <strong>{runningCount}</strong>
            </span>
          )}
          <span className='ch-mgr-stat-chip'>
            {t('检测消耗')}{' '}
            <strong>
              {t('24 小时 {{day}}，7 天 {{week}}', {
                day: formatUSD(data.cost.day_usd),
                week: formatUSD(data.cost.week_usd),
              })}
            </strong>
          </span>
          <span className='ch-mgr-cost-hint'>
            {data.reference.ready
              ? t('参考库收录 {{n}} 个模型，更新于 {{date}}', {
                  n: data.reference.models,
                  date: String(data.reference.built_at).slice(0, 10),
                })
              : data.reference.error
                ? t('参考库加载失败：{{err}}', { err: data.reference.error })
                : t('正在加载参考库')}
          </span>
        </div>
      </div>

      <div className='ch-mgr-card'>
        <div className='ch-mgr-section-head'>
          <div>
            <h2 className='ch-mgr-section-title'>{t('渠道检测结果')}</h2>
            <p className='ch-mgr-section-desc'>
              {t(
                '检测各渠道近 3 天用量最高的模型。首次结果异常时自动换题复测，确认后才标记为异常；检测不会自动禁用渠道。',
              )}
            </p>
          </div>
        </div>
        <div className='ch-mgr-table-wrap'>
          <table className='ch-mgr-table ch-mc-table'>
            <thead>
              <tr>
                <th style={{ width: '23%' }}>{t('渠道')}</th>
                <th style={{ width: '18%' }}>{t('模型')}</th>
                <th style={{ width: '26%' }}>{t('模型核对')}</th>
                <th style={{ width: '24%' }}>{t('思考能力')}</th>
                <th style={{ width: '9%', textAlign: 'right' }}>{t('操作')}</th>
              </tr>
            </thead>
            <tbody>
              {targets.length === 0 && (
                <tr>
                  <td colSpan={5} className='ch-detail-empty'>
                    {t('近 3 天没有渠道产生用量')}
                  </td>
                </tr>
              )}
              {targets.map((x) => {
                const key = `${x.channel_id}/${x.model}`;
                const isGpt = x.model.toLowerCase().startsWith('gpt-');
                return (
                  <tr key={key}>
                    <td>
                      <div className='ch-mgr-group-name'>
                        #{x.channel_id} {x.channel_name}
                      </div>
                      <div className='ch-mgr-group-sub'>
                        {(x.groups || []).join('、')}
                      </div>
                    </td>
                    <td>
                      <div className='ch-mgr-mono'>{x.model}</div>
                      <div className='ch-mgr-group-sub'>
                        {t('近 3 天 {{n}} 次请求', { n: x.requests })}
                      </div>
                    </td>
                    <td>
                      <CheckResult
                        check={x.fingerprint}
                        emptyText={
                          x.supported ? t('尚未检测') : t('参考库未收录该模型')
                        }
                      />
                    </td>
                    <td>
                      <CheckResult
                        check={x.thinking}
                        emptyText={isGpt ? t('尚未检测') : t('不适用')}
                      />
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Button
                        size='small'
                        theme='light'
                        type='secondary'
                        loading={x.running || starting === key}
                        disabled={
                          !data.reference.ready || (!x.supported && !isGpt)
                        }
                        onClick={() => run(x)}
                      >
                        {x.running ? t('检测中') : t('检测')}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className='ch-mgr-card'>
        <div className='ch-mgr-section-head'>
          <h2 className='ch-mgr-section-title'>{t('检测记录')}</h2>
          <div className='ch-range-tabs'>
            {[
              ['all', '全部'],
              ['abnormal', '仅异常'],
            ].map(([value, label]) => (
              <button
                key={value}
                type='button'
                aria-pressed={logFilter === value}
                className={`ch-range-tab ${logFilter === value ? 'is-active' : ''}`}
                onClick={() => setLogFilter(value)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>
        <div className='ch-mgr-table-wrap ch-mgr-log-scroll'>
          <table className='ch-mgr-table ch-mc-table'>
            <thead>
              <tr>
                <th style={{ width: '23%' }}>{t('渠道')}</th>
                <th style={{ width: '18%' }}>{t('模型')}</th>
                <th style={{ width: '12%' }}>{t('检测类型')}</th>
                <th style={{ width: '38%' }}>{t('结果')}</th>
                <th style={{ width: '9%', textAlign: 'right' }}>{t('消耗')}</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 && (
                <tr>
                  <td colSpan={5} className='ch-detail-empty'>
                    {t('暂无检测记录')}
                  </td>
                </tr>
              )}
              {recent.map((r) => (
                <tr key={r.id}>
                  <td>
                    #{r.channel_id} {r.channel_name}
                  </td>
                  <td className='ch-mgr-mono'>{r.model_name}</td>
                  <td>
                    {r.kind === 'thinking' ? t('思考能力') : t('模型核对')}
                  </td>
                  <td>
                    <CheckResult check={r} />
                  </td>
                  <td className='is-num'>
                    {formatUSD(r.quota / quotaPerUnit())}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default ModelCheckPanel;
