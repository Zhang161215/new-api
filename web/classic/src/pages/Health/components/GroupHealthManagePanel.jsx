import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Empty,
  InputNumber,
  Select,
  Skeleton,
  Switch,
  Tooltip,
} from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  EyeOff,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { API, showError, showSuccess } from '../../../helpers';
import {
  formatFullDateTime,
  formatRatioBadge,
  renderPlatformIcon,
} from '../utils';

const INTERVAL_PRESETS = [15, 30, 60, 120];

function formatMs(ms) {
  const n = Number(ms || 0);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(2)}s`;
}

function getKindLabel(kind, t) {
  switch (kind) {
    case 'chat':
      return t('流式拨测');
    case 'connectivity':
    case 'image_upstream':
      return t('连通性检查');
    default:
      return '—';
  }
}

function buildDraftFromServer(data) {
  const rows = Array.isArray(data?.groups) ? data.groups : [];
  const models = {};
  const configs = {};
  for (const g of rows) {
    models[g.group] = g.configured_model || '';
    configs[g.group] = {
      visible: g.visible !== false,
      mode: g.mode || 'auto',
      interval_minutes: Number(g.interval_minutes || 0),
    };
  }
  return {
    probeEnabled: Boolean(data?.probe_enabled),
    probeIntervalMinutes: Number(data?.probe_interval_minutes || 30),
    probeModels: models,
    groupConfigs: configs,
  };
}

function serializeDraft(draft) {
  if (!draft) return '';
  return JSON.stringify({
    e: Boolean(draft.probeEnabled),
    i: Number(draft.probeIntervalMinutes || 30),
    m: draft.probeModels || {},
    c: draft.groupConfigs || {},
  });
}

const GroupHealthManagePanel = ({ onConfigSaved, onProbeCompleted }) => {
  const { t } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [probingAll, setProbingAll] = useState(false);
  const [probingGroups, setProbingGroups] = useState({});

  const [serverGroups, setServerGroups] = useState([]);
  const [recentProbes, setRecentProbes] = useState([]);
  const [initialSignature, setInitialSignature] = useState('');
  const [draft, setDraft] = useState({
    probeEnabled: true,
    probeIntervalMinutes: 30,
    probeModels: {},
    groupConfigs: {},
  });

  const [logFilter, setLogFilter] = useState('all'); // all | failed

  const applyServerPayload = useCallback((payload, resetDraft = true) => {
    const groups = Array.isArray(payload?.groups) ? payload.groups : [];
    const recent = Array.isArray(payload?.recent_probes)
      ? payload.recent_probes
      : [];
    setServerGroups(groups);
    setRecentProbes(recent);
    if (resetDraft) {
      const nextDraft = buildDraftFromServer(payload);
      setDraft(nextDraft);
      setInitialSignature(serializeDraft(nextDraft));
    }
  }, []);

  const fetchConfig = useCallback(
    async ({ silent = false, resetDraft = true } = {}) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await API.get('/api/group-health/admin/config', {
          skipErrorHandler: true,
        });
        if (res?.data?.success) {
          applyServerPayload(res.data.data || {}, resetDraft);
        } else {
          showError(res?.data?.message || t('加载监测配置失败'));
        }
      } catch (err) {
        showError(err?.response?.data?.message || t('加载监测配置失败'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyServerPayload, t],
  );

  useEffect(() => {
    fetchConfig({ silent: false, resetDraft: true });
  }, [fetchConfig]);

  const isDirty = useMemo(() => {
    if (!initialSignature) return false;
    return serializeDraft(draft) !== initialSignature;
  }, [draft, initialSignature]);

  const stats = useMemo(() => {
    let visible = 0;
    let hidden = 0;
    let activeChat = 0;
    let connectivity = 0;
    let passive = 0;
    let failed = 0;

    for (const g of serverGroups) {
      const cfg = draft.groupConfigs[g.group] || {
        visible: true,
        mode: 'auto',
        interval_minutes: 0,
      };
      if (cfg.visible) {
        visible += 1;
      } else {
        hidden += 1;
      }
      const mode = cfg.mode || 'auto';
      if (mode === 'passive') {
        passive += 1;
      } else if (mode === 'connectivity' || g.is_image_group) {
        connectivity += 1;
      } else {
        activeChat += 1;
      }
      if (g.last_success === false) {
        failed += 1;
      }
    }
    return {
      total: serverGroups.length,
      visible,
      hidden,
      activeChat,
      connectivity,
      passive,
      failed,
    };
  }, [serverGroups, draft.groupConfigs]);

  const modeOptions = useMemo(
    () => [
      { label: t('自动（推荐）'), value: 'auto' },
      { label: t('主动流式拨测'), value: 'chat' },
      { label: t('免费连通性（$0）'), value: 'connectivity' },
      { label: t('仅真实流量（$0）'), value: 'passive' },
    ],
    [t],
  );

  const imageModeOptions = useMemo(
    () => [
      { label: t('免费连通性（生图防误扣）'), value: 'auto' },
      { label: t('仅真实流量（$0）'), value: 'passive' },
    ],
    [t],
  );

  const updateGroupConfig = (groupName, patch) => {
    setDraft((prev) => ({
      ...prev,
      groupConfigs: {
        ...prev.groupConfigs,
        [groupName]: {
          visible: true,
          mode: 'auto',
          interval_minutes: 0,
          ...(prev.groupConfigs[groupName] || {}),
          ...patch,
        },
      },
    }));
  };

  const updateGroupModel = (groupName, modelName) => {
    setDraft((prev) => ({
      ...prev,
      probeModels: {
        ...prev.probeModels,
        [groupName]: modelName || '',
      },
    }));
  };

  const handleReset = () => {
    if (!serverGroups.length) return;
    fetchConfig({ silent: true, resetDraft: true });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanModels = {};
      for (const [g, m] of Object.entries(draft.probeModels || {})) {
        const trimmed = String(m || '').trim();
        if (g && trimmed) {
          cleanModels[g] = trimmed;
        }
      }
      const cleanConfigs = {};
      for (const [g, cfg] of Object.entries(draft.groupConfigs || {})) {
        if (!g || !cfg) continue;
        cleanConfigs[g] = {
          visible: cfg.visible !== false,
          mode: cfg.mode || 'auto',
          interval_minutes: Number(cfg.interval_minutes || 0),
        };
      }
      const interval = Math.max(
        5,
        Math.min(1440, Number(draft.probeIntervalMinutes) || 30),
      );
      const res = await API.put(
        '/api/group-health/admin/config',
        {
          probe_enabled: Boolean(draft.probeEnabled),
          probe_interval_minutes: interval,
          probe_models: cleanModels,
          group_configs: cleanConfigs,
        },
        { skipErrorHandler: true },
      );
      if (res?.data?.success) {
        applyServerPayload(res.data.data || {}, true);
        showSuccess(t('渠道监测配置已保存并生效'));
        if (onConfigSaved) onConfigSaved();
      } else {
        showError(res?.data?.message || t('保存失败，请重试'));
      }
    } catch (err) {
      showError(err?.response?.data?.message || t('保存失败，请重试'));
    } finally {
      setSaving(false);
    }
  };

  const handleProbeAll = async () => {
    if (probingAll) return;
    setProbingAll(true);
    try {
      const res = await API.post(
        '/api/group-health/probe',
        {},
        { skipErrorHandler: true },
      );
      if (res?.data?.success) {
        const d = res.data.data || {};
        showSuccess(
          t('检测完成：{{ok}}/{{total}} 个分组通过', {
            ok: d.success ?? 0,
            total: d.total ?? 0,
          }),
        );
        await fetchConfig({ silent: true, resetDraft: !isDirty });
        if (onProbeCompleted) onProbeCompleted();
      } else {
        showError(res?.data?.message || t('触发渠道检测失败'));
      }
    } catch (err) {
      showError(err?.response?.data?.message || t('触发渠道检测失败'));
    } finally {
      setProbingAll(false);
    }
  };

  const handleProbeSingle = async (groupName) => {
    if (!groupName || probingGroups[groupName]) return;
    setProbingGroups((prev) => ({ ...prev, [groupName]: true }));
    try {
      const res = await API.post(
        '/api/group-health/probe',
        { group: groupName },
        { skipErrorHandler: true },
      );
      if (res?.data?.success) {
        const item = res.data.data?.items?.[0];
        if (item?.success) {
          const lat = item.ttft_ms || item.latency_ms || 0;
          showSuccess(
            t('{{group}} 探测通过（{{lat}}）', {
              group: groupName,
              lat: formatMs(lat),
            }),
          );
        } else {
          showError(
            t('{{group}} 探测失败：{{err}}', {
              group: groupName,
              err: item?.error || t('未知错误'),
            }),
          );
        }
        await fetchConfig({ silent: true, resetDraft: !isDirty });
        if (onProbeCompleted) onProbeCompleted();
      } else {
        showError(res?.data?.message || t('触发渠道检测失败'));
      }
    } catch (err) {
      showError(err?.response?.data?.message || t('触发渠道检测失败'));
    } finally {
      setProbingGroups((prev) => ({ ...prev, [groupName]: false }));
    }
  };

  const filteredRecent = useMemo(() => {
    if (logFilter === 'failed') {
      return recentProbes.filter(
        (r) => !r.last_success || r.success_count < r.probe_count,
      );
    }
    return recentProbes;
  }, [recentProbes, logFilter]);

  if (loading) {
    return (
      <div className='ch-mgr-wrap'>
        <div className='ch-mgr-card'>
          <Skeleton
            active
            placeholder={
              <div>
                <Skeleton.Title style={{ width: '30%', marginBottom: 14 }} />
                <Skeleton.Paragraph rows={5} />
              </div>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className='ch-mgr-wrap'>
      {/* Global Control Bar */}
      <div className='ch-mgr-card ch-mgr-global'>
        <div className='ch-mgr-global-top'>
          <div className='ch-mgr-global-controls'>
            <div className='ch-mgr-control-item'>
              <Switch
                checked={draft.probeEnabled}
                onChange={(v) =>
                  setDraft((prev) => ({ ...prev, probeEnabled: Boolean(v) }))
                }
              />
              <span className='ch-mgr-control-label'>
                {t('启用定时主动监测')}
              </span>
            </div>

            <div className='ch-mgr-control-item'>
              <span className='ch-mgr-control-label'>
                {t('默认检测间隔')}
              </span>
              <InputNumber
                size='small'
                min={5}
                max={1440}
                step={5}
                suffix={t('分')}
                value={draft.probeIntervalMinutes}
                onChange={(v) =>
                  setDraft((prev) => ({
                    ...prev,
                    probeIntervalMinutes: Number(v) || 30,
                  }))
                }
                style={{ width: 102 }}
              />
              <div className='ch-mgr-presets'>
                {INTERVAL_PRESETS.map((m) => (
                  <button
                    key={m}
                    type='button'
                    className={`ch-mgr-preset-btn ${
                      Number(draft.probeIntervalMinutes) === m
                        ? 'is-active'
                        : ''
                    }`}
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, probeIntervalMinutes: m }))
                    }
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className='ch-mgr-global-actions'>
            {isDirty && (
              <Button
                size='small'
                theme='light'
                type='tertiary'
                icon={<RotateCcw size={13} />}
                onClick={handleReset}
              >
                {t('放弃改动')}
              </Button>
            )}
            <Button
              size='small'
              theme='solid'
              type='primary'
              icon={<Save size={13.5} />}
              loading={saving}
              onClick={handleSave}
            >
              {isDirty ? t('保存全部配置 *') : t('保存全部配置')}
            </Button>
            <Button
              size='small'
              theme='light'
              type='secondary'
              icon={<Play size={13} />}
              loading={probingAll}
              onClick={handleProbeAll}
            >
              {t('立即检测全部')}
            </Button>
            <button
              type='button'
              className={`ch-icon-pill-btn ${refreshing ? 'is-spinning' : ''}`}
              title={t('刷新诊断数据')}
              aria-label={t('刷新诊断数据')}
              onClick={() =>
                fetchConfig({ silent: true, resetDraft: !isDirty })
              }
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        <div className='ch-mgr-summary-row'>
          <span className='ch-mgr-stat-chip'>
            {t('分组总数')} <strong>{stats.total}</strong>
          </span>
          <span className='ch-mgr-stat-chip is-green'>
            {t('公开展示')} <strong>{stats.visible}</strong>
          </span>
          {stats.hidden > 0 && (
            <span className='ch-mgr-stat-chip is-muted'>
              <EyeOff size={12} />
              {t('已隐藏')} <strong>{stats.hidden}</strong>
            </span>
          )}
          <span className='ch-mgr-stat-chip is-blue'>
            {t('主动流式')} <strong>{stats.activeChat}</strong>
          </span>
          <span className='ch-mgr-stat-chip'>
            {t('免费连通性')} <strong>{stats.connectivity}</strong>
          </span>
          {stats.passive > 0 && (
            <span className='ch-mgr-stat-chip'>
              {t('仅真实流量')} <strong>{stats.passive}</strong>
            </span>
          )}
          {stats.failed > 0 && (
            <span className='ch-mgr-stat-chip is-red'>
              <AlertTriangle size={12} />
              {t('最近异常')} <strong>{stats.failed}</strong>
            </span>
          )}
          <span className='ch-mgr-cost-hint'>
            <ShieldCheck size={13} />
            <span>
              {t(
                '生图分组强制走免费连通性检查（$0），主动探测不写使用日志、不稀释缓存命中率；改动分组策略后请点击「保存全部配置」。',
              )}
            </span>
          </span>
        </div>
      </div>

      {/* Per-Group Policy & Live Diagnostics Table */}
      <div className='ch-mgr-card'>
        <div className='ch-mgr-section-head'>
          <div>
            <h2 className='ch-mgr-section-title'>{t('分组监测策略与诊断')}</h2>
            <p className='ch-mgr-section-desc'>
              {t(
                '可逐组控制公开展示、监控模型、探测方式及独立频率（贵/长思考模型可设 60–120 分钟或改为免费连通性节省费用）。',
              )}
            </p>
          </div>
        </div>

        {serverGroups.length === 0 ? (
          <Empty description={t('暂无可配置的分组')} />
        ) : (
          <div className='ch-mgr-table-wrap'>
            <table className='ch-mgr-table'>
              <thead>
                <tr>
                  <th style={{ minWidth: 170 }}>{t('分组 / 可用渠道')}</th>
                  <th style={{ width: 64, textAlign: 'center' }}>
                    {t('公开展示')}
                  </th>
                  <th style={{ width: 152 }}>{t('探测方式')}</th>
                  <th style={{ minWidth: 180 }}>{t('监控模型')}</th>
                  <th style={{ width: 88 }}>{t('间隔(分)')}</th>
                  <th style={{ minWidth: 215 }}>{t('最近探测与诊断')}</th>
                  <th style={{ width: 82, textAlign: 'right' }}>
                    {t('操作')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {serverGroups.map((g) => {
                  const cfg = draft.groupConfigs[g.group] || {
                    visible: true,
                    mode: 'auto',
                    interval_minutes: 0,
                  };
                  const selectedModel = draft.probeModels[g.group] || undefined;
                  const modelOptions = (g.models || []).map((m) => ({
                    label: m,
                    value: m,
                  }));
                  if (
                    selectedModel &&
                    !modelOptions.some((o) => o.value === selectedModel)
                  ) {
                    modelOptions.unshift({
                      label: selectedModel,
                      value: selectedModel,
                    });
                  }
                  const isPassive = cfg.mode === 'passive';
                  const rowProbing = Boolean(probingGroups[g.group]);
                  const selectModeValue =
                    g.is_image_group && cfg.mode !== 'passive'
                      ? 'auto'
                      : cfg.mode || 'auto';

                  return (
                    <tr
                      key={g.group}
                      className={!cfg.visible ? 'is-row-hidden' : ''}
                    >
                      {/* Group + Platform + Enabled Channels */}
                      <td>
                        <div className='ch-mgr-group-cell'>
                          <div className='ch-mgr-plat-icon'>
                            {renderPlatformIcon(g.platform_key, 17)}
                          </div>
                          <div className='ch-mgr-group-meta'>
                            <div className='ch-mgr-group-name-row'>
                              <span className='ch-mgr-group-name'>
                                {g.group}
                              </span>
                              <span className='ch-ratio-badge'>
                                {formatRatioBadge(g.ratio)}
                              </span>
                            </div>
                            <div className='ch-mgr-group-sub'>
                              <span>{t(g.platform)}</span>
                              <span className='ch-mgr-dot'>·</span>
                              <span
                                className={
                                  g.enabled_channels === 0
                                    ? 'ch-mgr-ch-zero'
                                    : ''
                                }
                              >
                                {t('{{n}} 个可用渠道', {
                                  n: g.enabled_channels,
                                })}
                              </span>
                              {g.is_image_group && (
                                <span className='ch-mgr-img-tag'>
                                  {t('生图')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Visible on public /health */}
                      <td style={{ textAlign: 'center' }}>
                        <Switch
                          size='small'
                          checked={cfg.visible !== false}
                          onChange={(checked) =>
                            updateGroupConfig(g.group, {
                              visible: Boolean(checked),
                            })
                          }
                        />
                      </td>

                      {/* Probe Mode */}
                      <td>
                        <Select
                          size='small'
                          value={selectModeValue}
                          optionList={
                            g.is_image_group ? imageModeOptions : modeOptions
                          }
                          onChange={(val) =>
                            updateGroupConfig(g.group, {
                              mode: val || 'auto',
                            })
                          }
                          style={{ width: '100%' }}
                        />
                      </td>

                      {/* Monitor Model */}
                      <td>
                        <Select
                          size='small'
                          filter
                          showClear
                          allowCreate
                          value={selectedModel}
                          placeholder={
                            g.effective_model
                              ? `${t('自动')}：${g.effective_model}`
                              : t('自动选择模型')
                          }
                          optionList={modelOptions}
                          onChange={(val) =>
                            updateGroupModel(g.group, val || '')
                          }
                          style={{ width: '100%' }}
                        />
                      </td>

                      {/* Per-group Interval Override */}
                      <td>
                        <InputNumber
                          size='small'
                          hideButtons
                          min={5}
                          max={1440}
                          step={5}
                          value={
                            cfg.interval_minutes > 0
                              ? cfg.interval_minutes
                              : undefined
                          }
                          disabled={isPassive}
                          placeholder={
                            isPassive
                              ? '—'
                              : t('{{m}}分', {
                                  m: draft.probeIntervalMinutes || 30,
                                })
                          }
                          onChange={(v) =>
                            updateGroupConfig(g.group, {
                              interval_minutes:
                                v === '' || v === null || v === undefined
                                  ? 0
                                  : Number(v) || 0,
                            })
                          }
                          style={{ width: '100%' }}
                        />
                      </td>

                      {/* Latest Probe Diagnostics */}
                      <td>
                        <div className='ch-mgr-diag'>
                          <div className='ch-mgr-diag-top'>
                            {g.last_probe_at > 0 ? (
                              <>
                                <span
                                  className={`ch-mgr-status-pill ${
                                    g.last_success ? 'is-ok' : 'is-err'
                                  }`}
                                >
                                  {g.last_success ? (
                                    <CheckCircle2 size={12} />
                                  ) : (
                                    <XCircle size={12} />
                                  )}
                                  <span>
                                    {g.last_success ? t('通过') : t('失败')}
                                  </span>
                                </span>
                                <span className='ch-mgr-diag-lat'>
                                  {g.last_ttft_ms > 0
                                    ? `${t('首字')} ${formatMs(g.last_ttft_ms)}`
                                    : formatMs(g.last_latency_ms)}
                                </span>
                                {g.last_kind && (
                                  <span className='ch-mgr-kind-tag'>
                                    {getKindLabel(g.last_kind, t)}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className='ch-mgr-status-pill is-idle'>
                                <Clock size={12} />
                                <span>
                                  {isPassive ? t('仅真实流量') : t('待探测')}
                                </span>
                              </span>
                            )}
                          </div>

                          {g.last_probe_at > 0 && (
                            <div className='ch-mgr-diag-meta'>
                              {g.last_channel_id > 0 && (
                                <span className='ch-mgr-ch-meta'>
                                  <Server size={11} />
                                  <span>
                                    #{g.last_channel_id}
                                    {g.last_channel_name
                                      ? ` ${g.last_channel_name}`
                                      : ''}
                                  </span>
                                </span>
                              )}
                              <span>
                                {formatFullDateTime(g.last_probe_at).slice(5)}
                              </span>
                            </div>
                          )}

                          {g.last_error && (
                            <Tooltip content={g.last_error} position='topLeft'>
                              <div className='ch-mgr-diag-error'>
                                {g.last_error}
                              </div>
                            </Tooltip>
                          )}
                        </div>
                      </td>

                      {/* Single-group Immediate Probe */}
                      <td style={{ textAlign: 'right' }}>
                        <Button
                          size='small'
                          theme='light'
                          type='secondary'
                          icon={<Play size={12} />}
                          loading={rowProbing}
                          onClick={() => handleProbeSingle(g.group)}
                        >
                          {t('测一次')}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Probe Logs & Error Diagnostics */}
      <div className='ch-mgr-card'>
        <div className='ch-mgr-section-head'>
          <div>
            <h2 className='ch-mgr-section-title'>{t('最近探测记录')}</h2>
            <p className='ch-mgr-section-desc'>
              {t('按小时聚合展示最近主动探测结果、命中渠道与异常报错原文。')}
            </p>
          </div>
          <div className='ch-range-tabs'>
            <button
              type='button'
              className={`ch-range-tab ${logFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setLogFilter('all')}
            >
              {t('全部')} ({recentProbes.length})
            </button>
            <button
              type='button'
              className={`ch-range-tab ${logFilter === 'failed' ? 'is-active' : ''}`}
              onClick={() => setLogFilter('failed')}
            >
              {t('含异常')} (
              {
                recentProbes.filter(
                  (r) => !r.last_success || r.success_count < r.probe_count,
                ).length
              }
              )
            </button>
          </div>
        </div>

        <div className='ch-mgr-table-wrap ch-mgr-log-scroll'>
          <table className='ch-mgr-table ch-mgr-log-table'>
            <thead>
              <tr>
                <th style={{ width: 148 }}>{t('最后探测时间')}</th>
                <th style={{ minWidth: 140 }}>{t('分组')}</th>
                <th style={{ minWidth: 150 }}>{t('探测模型')}</th>
                <th style={{ width: 96 }}>{t('方式')}</th>
                <th style={{ minWidth: 150 }}>{t('命中渠道')}</th>
                <th style={{ width: 92, textAlign: 'right' }}>
                  {t('本小时通过')}
                </th>
                <th style={{ width: 98, textAlign: 'right' }}>
                  {t('最近延迟')}
                </th>
                <th style={{ minWidth: 220 }}>{t('状态 / 报错')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecent.length === 0 ? (
                <tr>
                  <td colSpan={8} className='ch-detail-empty'>
                    {logFilter === 'failed'
                      ? t('近期无异常探测记录')
                      : t('暂无探测记录')}
                  </td>
                </tr>
              ) : (
                filteredRecent.map((r) => {
                  const hasFailure =
                    !r.last_success || r.success_count < r.probe_count;
                  return (
                    <tr key={`${r.group}-${r.bucket_ts}`}>
                      <td className='ch-td-time'>
                        {formatFullDateTime(r.last_probe_at)}
                      </td>
                      <td>
                        <strong>{r.group}</strong>
                      </td>
                      <td className='ch-mgr-mono'>{r.probe_model || '—'}</td>
                      <td>{getKindLabel(r.last_kind, t)}</td>
                      <td>
                        {r.last_channel_id > 0
                          ? `#${r.last_channel_id}${
                              r.last_channel_name
                                ? ` ${r.last_channel_name}`
                                : ''
                            }`
                          : '—'}
                      </td>
                      <td
                        className={`is-num ${
                          r.success_count === r.probe_count
                            ? 'ch-val-success'
                            : r.success_count === 0
                              ? 'ch-val-error'
                              : 'ch-val-warn'
                        }`}
                      >
                        {r.success_count}/{r.probe_count}
                      </td>
                      <td className='is-num'>
                        {r.last_ttft_ms > 0
                          ? formatMs(r.last_ttft_ms)
                          : formatMs(r.last_latency_ms)}
                      </td>
                      <td>
                        {r.last_error ? (
                          <Tooltip content={r.last_error} position='topLeft'>
                            <div className='ch-mgr-diag-error'>
                              {r.last_error}
                            </div>
                          </Tooltip>
                        ) : hasFailure ? (
                          <span className='ch-val-warn'>
                            {t('本小时曾波动（最近已恢复）')}
                          </span>
                        ) : (
                          <span className='ch-val-success'>{t('正常')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default GroupHealthManagePanel;
