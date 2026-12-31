import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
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
  CalendarDays,
  CheckCircle2,
  Clock,
  Coins,
  EyeOff,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { API, showError, showInfo, showSuccess } from '../../../helpers';
import { ModelCheckLog, ModelCheckResult } from './ModelCheckResult';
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

function formatCostUSD(usd) {
  const n = Number(usd || 0);
  if (!Number.isFinite(n) || n <= 0) return '$0.00';
  if (n < 0.0001) return '<$0.0001';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

function formatCostCNY(usd, rate) {
  const n = Number(usd || 0) * (Number(rate) > 0 ? Number(rate) : 1);
  if (!Number.isFinite(n) || n <= 0) return '¥0.00';
  if (n < 0.001) return '<¥0.001';
  if (n < 0.1) return `¥${n.toFixed(3)}`;
  return `¥${n.toFixed(2)}`;
}

function formatTokensCompact(tokens) {
  const n = Number(tokens || 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

const EMPTY_COST_BUCKET = {
  probe_count: 0,
  cost_probe_count: 0,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  total_quota: 0,
  base_quota: 0,
  cost_usd: 0,
  base_cost_usd: 0,
  check_count: 0,
  check_cost_usd: 0,
};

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
      model_check: Boolean(g.model_check),
      model_check_public: Boolean(g.model_check_public),
      model_pelican: Boolean(g.model_pelican),
    };
  }
  return {
    modelCheckIntervalHours: Number(data?.model_check_interval_hours || 6),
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
    h: Number(draft.modelCheckIntervalHours || 6),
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
  const [costSummary, setCostSummary] = useState({
    usd_to_cny: 1,
    today: EMPTY_COST_BUCKET,
    last_24h: EMPTY_COST_BUCKET,
    last_7d: EMPTY_COST_BUCKET,
    last_30d: EMPTY_COST_BUCKET,
    estimated_daily_usd: 0,
    estimated_monthly_usd: 0,
    estimated_daily_base_usd: 0,
    estimated_monthly_base_usd: 0,
  });
  const [modelProbeEstimates, setModelProbeEstimates] = useState({});
  const [initialSignature, setInitialSignature] = useState('');
  const [draft, setDraft] = useState({
    probeEnabled: true,
    probeIntervalMinutes: 30,
    modelCheckIntervalHours: 6,
    probeModels: {},
    groupConfigs: {},
  });

  const [logFilter, setLogFilter] = useState('all'); // all | failed
  const [recentChecks, setRecentChecks] = useState([]);
  const [checkCost, setCheckCost] = useState({ day_usd: 0, week_usd: 0 });

  const applyServerPayload = useCallback((payload, resetDraft = true) => {
    const groups = Array.isArray(payload?.groups) ? payload.groups : [];
    const recent = Array.isArray(payload?.recent_probes)
      ? payload.recent_probes
      : [];
    setServerGroups(groups);
    setRecentProbes(recent);
    setRecentChecks(payload?.recent_model_checks || []);
    setCheckCost(payload?.model_check_cost || { day_usd: 0, week_usd: 0 });
    if (payload?.cost_summary) {
      setCostSummary({
        usd_to_cny: Number(payload.cost_summary.usd_to_cny || 1),
        today: { ...EMPTY_COST_BUCKET, ...(payload.cost_summary.today || {}) },
        last_24h: {
          ...EMPTY_COST_BUCKET,
          ...(payload.cost_summary.last_24h || {}),
        },
        last_7d: {
          ...EMPTY_COST_BUCKET,
          ...(payload.cost_summary.last_7d || {}),
        },
        last_30d: {
          ...EMPTY_COST_BUCKET,
          ...(payload.cost_summary.last_30d || {}),
        },
        estimated_daily_usd: Number(
          payload.cost_summary.estimated_daily_usd || 0,
        ),
        estimated_monthly_usd: Number(
          payload.cost_summary.estimated_monthly_usd || 0,
        ),
        estimated_daily_base_usd: Number(
          payload.cost_summary.estimated_daily_base_usd || 0,
        ),
        estimated_monthly_base_usd: Number(
          payload.cost_summary.estimated_monthly_base_usd || 0,
        ),
      });
    }
    if (
      payload?.model_probe_estimates &&
      typeof payload.model_probe_estimates === 'object'
    ) {
      setModelProbeEstimates(payload.model_probe_estimates);
    }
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

  // 降智检测在后台进行，未完成时每 5 秒取一次结果
  const checking = serverGroups.some((g) => g.model_check_result?.running);
  useEffect(() => {
    if (!checking) return undefined;
    const timer = setTimeout(
      () => fetchConfig({ silent: true, resetDraft: !isDirty }),
      5000,
    );
    return () => clearTimeout(timer);
  }, [checking, serverGroups, isDirty, fetchConfig]);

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

  // Live projected daily/monthly cost reflecting any unsaved edits to global interval, per-group mode/model/interval.
  const liveCostEstimate = useMemo(() => {
    const byGroup = {};
    let totalDailyUSD = 0;
    let totalDailyBaseUSD = 0;
    let totalCheckDailyUSD = 0;
    let paidGroupCount = 0;
    const globalInterval = Math.max(
      5,
      Math.min(1440, Number(draft.probeIntervalMinutes) || 30),
    );

    for (const g of serverGroups) {
      const cfg = draft.groupConfigs[g.group] || {
        visible: true,
        mode: 'auto',
        interval_minutes: 0,
      };
      const mode = cfg.mode || 'auto';
      const isFreeMode =
        mode === 'passive' || mode === 'connectivity' || g.is_image_group;

      if (isFreeMode || !draft.probeEnabled) {
        byGroup[g.group] = {
          isFree: isFreeMode,
          singleUSD: 0,
          dailyUSD: 0,
          monthlyUSD: 0,
          runsPerDay: 0,
          measured: false,
        };
        continue;
      }

      const effInterval =
        Number(cfg.interval_minutes) >= 5
          ? Math.min(1440, Number(cfg.interval_minutes))
          : globalInterval;
      const runsPerDay = 1440 / effInterval;
      const draftModel = String(draft.probeModels[g.group] || '').trim();
      const targetModel = draftModel || g.effective_model || '';
      const sameModelAsMeasured =
        targetModel === g.effective_model && Number(g.avg_probe_cost_usd) > 0;

      let singleUSD = 0;
      let singleBaseUSD = 0;
      let measured = false;
      if (sameModelAsMeasured) {
        singleUSD = Number(g.avg_probe_cost_usd || 0);
        singleBaseUSD =
          Number(g.avg_probe_base_cost_usd || 0) ||
          (Number(g.ratio) > 0 ? singleUSD / Number(g.ratio) : singleUSD);
        measured = true;
      } else {
        singleBaseUSD = Number(modelProbeEstimates[targetModel] || 0);
        const ratio = Number(g.ratio) > 0 ? Number(g.ratio) : 1;
        singleUSD = singleBaseUSD * ratio;
      }

      // 降智检测跟随拨测触发，实际间隔不会短于拨测间隔；按最近 7 天实测均价估算
      let checkDailyUSD = 0;
      let checkDailyBaseUSD = 0;
      if (cfg.model_check && targetModel === g.effective_model) {
        const round = g.model_check_round || {};
        const rounds =
          1440 /
          Math.max((Number(draft.modelCheckIntervalHours) || 6) * 60, effInterval);
        const pelican = cfg.model_pelican ? 1 : 0;
        checkDailyUSD =
          rounds *
          (Number(round.usd || 0) + pelican * Number(round.pelican_usd || 0));
        checkDailyBaseUSD =
          rounds *
          (Number(round.base_usd || 0) +
            pelican * Number(round.pelican_base_usd || 0));
      }
      const checkUnpriced = Boolean(cfg.model_check) && checkDailyUSD === 0;

      const dailyUSD = singleUSD * runsPerDay + checkDailyUSD;
      const dailyBaseUSD = singleBaseUSD * runsPerDay + checkDailyBaseUSD;
      totalCheckDailyUSD += checkDailyUSD;
      totalDailyUSD += dailyUSD;
      totalDailyBaseUSD += dailyBaseUSD;
      paidGroupCount += 1;

      byGroup[g.group] = {
        isFree: false,
        singleUSD,
        dailyUSD,
        monthlyUSD: dailyUSD * 30,
        runsPerDay,
        measured,
        checkDailyUSD,
        checkUnpriced,
      };
    }

    return {
      byGroup,
      dailyUSD: totalDailyUSD,
      checkDailyUSD: totalCheckDailyUSD,
      monthlyUSD: totalDailyUSD * 30,
      dailyBaseUSD: totalDailyBaseUSD,
      monthlyBaseUSD: totalDailyBaseUSD * 30,
      paidGroupCount,
    };
  }, [
    serverGroups,
    draft.probeEnabled,
    draft.probeIntervalMinutes,
    draft.modelCheckIntervalHours,
    draft.probeModels,
    draft.groupConfigs,
    modelProbeEstimates,
  ]);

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
          model_check: Boolean(cfg.model_check),
          model_check_public: Boolean(cfg.model_check_public),
          model_pelican: Boolean(cfg.model_pelican),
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
          model_check_interval_hours: Number(draft.modelCheckIntervalHours) || 6,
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
          const costPart =
            Number(item.cost_usd || 0) > 0
              ? ` · ${formatCostUSD(item.cost_usd)}`
              : '';
          showSuccess(
            t('{{group}} 探测通过（{{lat}}{{cost}}）', {
              group: groupName,
              lat: formatMs(lat),
              cost: costPart,
            }),
          );
          if (
            serverGroups.find((g) => g.group === groupName)?.model_check &&
            item.kind === 'chat'
          ) {
            showInfo(t('降智检测已开始，约需几分钟，结果会自动更新'));
          }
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

            <div className='ch-mgr-control-item'>
              <span className='ch-mgr-control-label'>
                {t('降智检测间隔')}
              </span>
              <InputNumber
                size='small'
                min={1}
                max={168}
                suffix={t('小时')}
                value={draft.modelCheckIntervalHours}
                onChange={(v) =>
                  setDraft((prev) => ({
                    ...prev,
                    modelCheckIntervalHours: Number(v) || 6,
                  }))
                }
                style={{ width: 102 }}
              />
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

      {/* Monitoring Consumption Overview Cards */}
      <div className='ch-mgr-cost-grid'>
        <Tooltip
          content={
            <div className='ch-mgr-cost-tip'>
              <div>
                {t('按分组倍率折算')}：{formatCostUSD(costSummary.today.cost_usd)}（
                {formatCostCNY(costSummary.today.cost_usd, costSummary.usd_to_cny)}）
              </div>
              <div>
                {t('1x 官价基准')}：{formatCostUSD(costSummary.today.base_cost_usd)}
              </div>
              <div>
                {t('输入 / 输出 Token')}：↑
                {formatTokensCompact(costSummary.today.prompt_tokens)} / ↓
                {formatTokensCompact(costSummary.today.completion_tokens)}
              </div>
              {costSummary.today.check_count > 0 && (
                <div>
                  {t('其中降智检测')}：{formatCostUSD(costSummary.today.check_cost_usd)}（
                  {costSummary.today.check_count} {t('次')}）
                </div>
              )}
            </div>
          }
          position='top'
        >
          <div className='ch-mgr-cost-card'>
            <div className='ch-mgr-cost-head'>
              <span className='ch-mgr-cost-icon is-blue'>
                <Coins size={14} />
              </span>
              <span>{t('今日实测消耗')}</span>
            </div>
            <div className='ch-mgr-cost-val'>
              <span>{formatCostUSD(costSummary.today.cost_usd)}</span>
              <span className='ch-mgr-cost-cny'>
                ≈ {formatCostCNY(costSummary.today.cost_usd, costSummary.usd_to_cny)}
              </span>
            </div>
            <div className='ch-mgr-cost-sub'>
              {costSummary.today.check_cost_usd > 0
                ? t('{{n}} 次探测 · 含降智检测 {{usd}}', {
                    n: costSummary.today.probe_count,
                    usd: formatCostUSD(costSummary.today.check_cost_usd),
                  })
                : t('{{n}} 次探测 · {{tok}} tok', {
                    n: costSummary.today.probe_count,
                    tok: formatTokensCompact(costSummary.today.total_tokens),
                  })}
            </div>
          </div>
        </Tooltip>

        <Tooltip
          content={
            <div className='ch-mgr-cost-tip'>
              <div>
                {t('近 7 天分组折算')}：{formatCostUSD(costSummary.last_7d.cost_usd)}（
                {formatCostCNY(costSummary.last_7d.cost_usd, costSummary.usd_to_cny)}）
              </div>
              <div>
                {t('1x 官价基准')}：{formatCostUSD(costSummary.last_7d.base_cost_usd)}
              </div>
              <div>
                {t('输入 / 输出 Token')}：↑
                {formatTokensCompact(costSummary.last_7d.prompt_tokens)} / ↓
                {formatTokensCompact(costSummary.last_7d.completion_tokens)}
              </div>
              {costSummary.last_7d.check_count > 0 && (
                <div>
                  {t('其中降智检测')}：{formatCostUSD(costSummary.last_7d.check_cost_usd)}（
                  {costSummary.last_7d.check_count} {t('次')}）
                </div>
              )}
            </div>
          }
          position='top'
        >
          <div className='ch-mgr-cost-card'>
            <div className='ch-mgr-cost-head'>
              <span className='ch-mgr-cost-icon is-teal'>
                <CalendarDays size={14} />
              </span>
              <span>{t('近 7 天实测消耗')}</span>
            </div>
            <div className='ch-mgr-cost-val'>
              <span>{formatCostUSD(costSummary.last_7d.cost_usd)}</span>
              <span className='ch-mgr-cost-cny'>
                ≈ {formatCostCNY(costSummary.last_7d.cost_usd, costSummary.usd_to_cny)}
              </span>
            </div>
            <div className='ch-mgr-cost-sub'>
              {costSummary.last_7d.check_cost_usd > 0
                ? t('{{n}} 次探测 · 含降智检测 {{usd}}', {
                    n: costSummary.last_7d.probe_count,
                    usd: formatCostUSD(costSummary.last_7d.check_cost_usd),
                  })
                : t('{{n}} 次探测 · {{tok}} tok', {
                    n: costSummary.last_7d.probe_count,
                    tok: formatTokensCompact(costSummary.last_7d.total_tokens),
                  })}
            </div>
          </div>
        </Tooltip>

        <Tooltip
          content={
            <div className='ch-mgr-cost-tip'>
              <div>
                {t('近 30 天分组折算')}：{formatCostUSD(costSummary.last_30d.cost_usd)}（
                {formatCostCNY(costSummary.last_30d.cost_usd, costSummary.usd_to_cny)}）
              </div>
              <div>
                {t('1x 官价基准')}：{formatCostUSD(costSummary.last_30d.base_cost_usd)}
              </div>
              <div>
                {t('输入 / 输出 Token')}：↑
                {formatTokensCompact(costSummary.last_30d.prompt_tokens)} / ↓
                {formatTokensCompact(costSummary.last_30d.completion_tokens)}
              </div>
              {costSummary.last_30d.check_count > 0 && (
                <div>
                  {t('其中降智检测')}：{formatCostUSD(costSummary.last_30d.check_cost_usd)}（
                  {costSummary.last_30d.check_count} {t('次')}）
                </div>
              )}
            </div>
          }
          position='top'
        >
          <div className='ch-mgr-cost-card'>
            <div className='ch-mgr-cost-head'>
              <span className='ch-mgr-cost-icon is-purple'>
                <TrendingUp size={14} />
              </span>
              <span>{t('近 30 天实测消耗')}</span>
            </div>
            <div className='ch-mgr-cost-val'>
              <span>{formatCostUSD(costSummary.last_30d.cost_usd)}</span>
              <span className='ch-mgr-cost-cny'>
                ≈ {formatCostCNY(costSummary.last_30d.cost_usd, costSummary.usd_to_cny)}
              </span>
            </div>
            <div className='ch-mgr-cost-sub'>
              {costSummary.last_30d.check_cost_usd > 0
                ? t('{{n}} 次探测 · 含降智检测 {{usd}}', {
                    n: costSummary.last_30d.probe_count,
                    usd: formatCostUSD(costSummary.last_30d.check_cost_usd),
                  })
                : t('{{n}} 次探测 · {{tok}} tok', {
                    n: costSummary.last_30d.probe_count,
                    tok: formatTokensCompact(costSummary.last_30d.total_tokens),
                  })}
            </div>
          </div>
        </Tooltip>

        <Tooltip
          content={
            <div className='ch-mgr-cost-tip'>
              <div>
                {t('按当前页面策略实时估算（有实测均值优先用实测，否则按模型定价估算）')}
              </div>
              <div>
                {t('预计日耗（分组倍率）')}：{formatCostUSD(liveCostEstimate.dailyUSD)}（
                {formatCostCNY(liveCostEstimate.dailyUSD, costSummary.usd_to_cny)}）
              </div>
              <div>
                {t('预计月耗（分组倍率）')}：{formatCostUSD(liveCostEstimate.monthlyUSD)}（
                {formatCostCNY(liveCostEstimate.monthlyUSD, costSummary.usd_to_cny)}）
              </div>
              {liveCostEstimate.checkDailyUSD > 0 && (
                <div>
                  {t('其中降智检测')}：{formatCostUSD(liveCostEstimate.checkDailyUSD)}/{t('天')}
                </div>
              )}
              <div>
                {t('1x 官价月耗参考')}：{formatCostUSD(liveCostEstimate.monthlyBaseUSD)}
              </div>
            </div>
          }
          position='top'
        >
          <div className='ch-mgr-cost-card'>
            <div className='ch-mgr-cost-head'>
              <span className='ch-mgr-cost-icon is-amber'>
                <Sparkles size={14} />
              </span>
              <span>{t('预计日耗 / 月耗')}</span>
              {isDirty && (
                <span className='ch-mgr-draft-pill'>{t('实时预览')}</span>
              )}
            </div>
            <div className='ch-mgr-cost-val'>
              <span>
                {formatCostUSD(liveCostEstimate.dailyUSD)}
                <small className='ch-mgr-cost-unit'>/{t('天')}</small>
              </span>
              <span className='ch-mgr-cost-cny'>
                ≈ {formatCostCNY(liveCostEstimate.dailyUSD, costSummary.usd_to_cny)}
              </span>
            </div>
            <div className='ch-mgr-cost-sub'>
              {!draft.probeEnabled
                ? t('定时主动监测已关闭（$0）')
                : liveCostEstimate.paidGroupCount === 0
                  ? t('当前全部分组均为免费模式')
                  : t('月均 ≈ {{usd}}（{{cny}}）· {{n}} 组付费拨测', {
                      usd: formatCostUSD(liveCostEstimate.monthlyUSD),
                      cny: formatCostCNY(
                        liveCostEstimate.monthlyUSD,
                        costSummary.usd_to_cny,
                      ),
                      n: liveCostEstimate.paidGroupCount,
                    })}
            </div>
          </div>
        </Tooltip>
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
                  <th style={{ minWidth: 172 }}>{t('分组 / 可用渠道')}</th>
                  <th style={{ width: 56, textAlign: 'center' }}>
                    {t('公开展示')}
                  </th>
                  <th style={{ width: 122 }}>{t('探测方式')}</th>
                  <th style={{ minWidth: 146, maxWidth: 176 }}>
                    {t('监控模型')}
                  </th>
                  <th style={{ width: 66, textAlign: 'center' }}>
                    {t('间隔(分)')}
                  </th>
                  <th style={{ minWidth: 172 }}>{t('最近探测与诊断')}</th>
                  <th style={{ width: 124 }}>{t('降智检测')}</th>
                  <th style={{ width: 122, textAlign: 'right' }}>
                    {t('监测消耗')}
                  </th>
                  <th style={{ width: 74, textAlign: 'right' }}>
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
                  const canCheck =
                    !g.is_image_group &&
                    !isPassive &&
                    cfg.mode !== 'connectivity';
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
                          style={{ width: 120 }}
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
                          style={{ width: '100%', maxWidth: 168 }}
                        />
                      </td>

                      {/* Per-group Interval Override */}
                      <td>
                        <InputNumber
                          className='ch-mgr-interval-input'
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
                          style={{ width: 60 }}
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

                      {/* 降智检测：随该分组的主动拨测执行 */}
                      <td>
                        {canCheck ? (
                          <div className='ch-mc-cell'>
                            <div className='ch-mc-row'>
                              <Switch
                                size='small'
                                checked={Boolean(cfg.model_check)}
                                aria-label={t('{{group}} 启用降智检测', {
                                  group: g.group,
                                })}
                                onChange={(checked) =>
                                  updateGroupConfig(g.group, {
                                    model_check: Boolean(checked),
                                  })
                                }
                              />
                              {cfg.model_check && (
                                <ModelCheckResult result={g.model_check_result} />
                              )}
                            </div>
                            {cfg.model_check && (
                              <Checkbox
                                checked={Boolean(cfg.model_check_public)}
                                onChange={(e) =>
                                  updateGroupConfig(g.group, {
                                    model_check_public: Boolean(
                                      e.target.checked,
                                    ),
                                  })
                                }
                              >
                                <span className='ch-mc-public'>
                                  {t('展示到状态页')}
                                </span>
                              </Checkbox>
                            )}
                            {cfg.model_check && (
                              <Checkbox
                                checked={Boolean(cfg.model_pelican)}
                                onChange={(e) =>
                                  updateGroupConfig(g.group, {
                                    model_pelican: Boolean(e.target.checked),
                                  })
                                }
                              >
                                <span className='ch-mc-public'>
                                  {t('鹈鹕测试')}
                                </span>
                              </Checkbox>
                            )}
                          </div>
                        ) : (
                          <Tooltip
                            content={t('仅支持使用主动流式拨测的文本分组')}
                          >
                            <span className='ch-mgr-cost-cell-sub'>
                              {t('不适用')}
                            </span>
                          </Tooltip>
                        )}
                      </td>

                      {/* Per-group Monitoring Cost */}
                      <td className='is-num'>
                        {(() => {
                          const est = liveCostEstimate.byGroup[g.group] || {
                            isFree: false,
                            singleUSD: 0,
                            dailyUSD: 0,
                            monthlyUSD: 0,
                            measured: false,
                          };
                          const hasMeasured24h = Number(g.day24_cost_usd || 0) > 0;
                          const hasMeasured30d = Number(g.day30_cost_usd || 0) > 0;
                          return (
                            <Tooltip
                              position='topRight'
                              content={
                                <div className='ch-mgr-cost-tip'>
                                  <div>
                                    {t('今日实测')}：{formatCostUSD(g.today_cost_usd)}（
                                    {Number(g.today_check_cost_usd || 0) > 0 &&
                                      `${t('含降智检测')} ${formatCostUSD(g.today_check_cost_usd)} · `}
                                    {g.today_probe_count || 0} {t('次')} ·{' '}
                                    {formatTokensCompact(g.today_tokens)} tok）
                                  </div>
                                  <div>
                                    {t('近 24h 实测')}：{formatCostUSD(g.day24_cost_usd)}（
                                    {Number(g.day24_check_cost_usd || 0) > 0 &&
                                      `${t('含降智检测')} ${formatCostUSD(g.day24_check_cost_usd)} · `}
                                    {g.day24_probe_count || 0} {t('次')} ·{' '}
                                    {formatTokensCompact(g.day24_tokens)} tok）
                                  </div>
                                  <div>
                                    {t('近 7 天实测')}：{formatCostUSD(g.day7_cost_usd)}（
                                    {Number(g.day7_check_cost_usd || 0) > 0 &&
                                      `${t('含降智检测')} ${formatCostUSD(g.day7_check_cost_usd)} · `}
                                    {g.day7_probe_count || 0} {t('次')} ·{' '}
                                    {formatTokensCompact(g.day7_tokens)} tok）
                                  </div>
                                  <div>
                                    {t('近 30 天实测')}：{formatCostUSD(g.day30_cost_usd)}（
                                    {Number(g.day30_check_cost_usd || 0) > 0 &&
                                      `${t('含降智检测')} ${formatCostUSD(g.day30_check_cost_usd)} · `}
                                    {g.day30_probe_count || 0} {t('次')}）
                                  </div>
                                  {Number(g.last_cost_usd || 0) > 0 && (
                                    <div>
                                      {t('最近单次')}：{formatCostUSD(g.last_cost_usd)}（↑
                                      {g.last_prompt_tokens || 0} / ↓
                                      {g.last_completion_tokens || 0} tok）
                                    </div>
                                  )}
                                  {!est.isFree && draft.probeEnabled && (
                                    <div>
                                      {t('当前策略预计')}：{formatCostUSD(est.dailyUSD)}/
                                      {t('天')} · {formatCostUSD(est.monthlyUSD)}/{t('月')}
                                      {est.measured ? ` (${t('实测均值')})` : ` (${t('定价估算')})`}
                                    </div>
                                  )}
                                  {est.checkUnpriced && (
                                    <div>{t('降智检测完成首次检测后计入预计')}</div>
                                  )}
                                </div>
                              }
                            >
                              <div className='ch-mgr-cost-cell'>
                                {est.isFree && !hasMeasured24h ? (
                                  <>
                                    <span className='ch-mgr-cost-free'>
                                      $0 {t('免费')}
                                    </span>
                                    <span className='ch-mgr-cost-cell-sub'>
                                      {hasMeasured30d
                                        ? `${t('30天')} ${formatCostUSD(g.day30_cost_usd)}`
                                        : t('无 Token 消耗')}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className='ch-mgr-cost-main'>
                                      {hasMeasured24h
                                        ? `${t('24h')} ${formatCostUSD(g.day24_cost_usd)}`
                                        : draft.probeEnabled
                                          ? `≈ ${formatCostUSD(est.dailyUSD)}/${t('天')}`
                                          : '$0.00'}
                                    </span>
                                    <span className='ch-mgr-cost-cell-sub'>
                                      {hasMeasured24h
                                        ? `${formatTokensCompact(g.day24_tokens)} tok · ≈${formatCostUSD(est.dailyUSD)}/${t('天')}`
                                        : draft.probeEnabled
                                          ? `${t('月均')} ${formatCostUSD(est.monthlyUSD)}`
                                          : t('已关闭定时')}
                                    </span>
                                  </>
                                )}
                              </div>
                            </Tooltip>
                          );
                        })()}
                      </td>

                      {/* Single-group Immediate Probe */}
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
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

      <ModelCheckLog rows={recentChecks} cost={checkCost} />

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
                <th style={{ minWidth: 112 }}>{t('分组')}</th>
                <th style={{ minWidth: 142 }}>{t('探测模型')}</th>
                <th style={{ width: 98 }}>{t('方式')}</th>
                <th style={{ minWidth: 140 }}>{t('命中渠道')}</th>
                <th style={{ width: 84, textAlign: 'right' }}>
                  {t('本小时通过')}
                </th>
                <th style={{ width: 84, textAlign: 'right' }}>
                  {t('最近延迟')}
                </th>
                <th style={{ width: 112, textAlign: 'right' }}>
                  {t('本小时消耗')}
                </th>
                <th style={{ minWidth: 186 }}>{t('状态 / 报错')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecent.length === 0 ? (
                <tr>
                  <td colSpan={9} className='ch-detail-empty'>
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
                      <td className='ch-mgr-mono ch-td-nowrap'>
                        {r.probe_model || '—'}
                      </td>
                      <td className='ch-td-nowrap'>
                        {getKindLabel(r.last_kind, t)}
                      </td>
                      <td className='ch-td-nowrap'>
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
                      <td className='is-num'>
                        {Number(r.cost_usd || 0) > 0 ||
                        Number(r.prompt_tokens || 0) +
                          Number(r.completion_tokens || 0) >
                          0 ? (
                          <div className='ch-mgr-cost-cell'>
                            <span className='ch-mgr-cost-main'>
                              {formatCostUSD(r.cost_usd)}
                            </span>
                            <span className='ch-mgr-cost-cell-sub'>
                              ↑{formatTokensCompact(r.prompt_tokens)} / ↓
                              {formatTokensCompact(r.completion_tokens)}
                            </span>
                          </div>
                        ) : r.last_kind === 'connectivity' ||
                          r.last_kind === 'image_upstream' ? (
                          <span className='ch-mgr-cost-free'>$0</span>
                        ) : (
                          <span className='ch-mgr-cost-cell-sub'>—</span>
                        )}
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
