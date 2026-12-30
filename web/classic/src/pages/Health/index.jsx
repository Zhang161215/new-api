import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Dropdown, Empty, Skeleton } from '@douyinfe/semi-ui';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Check,
  ChevronsUpDown,
  Play,
  RefreshCw,
  ScanSearch,
  SlidersHorizontal,
} from 'lucide-react';
import { API, isAdmin, showError, showSuccess } from '../../helpers';
import GroupHealthCard from './components/GroupHealthCard';
import GroupDetailModal from './components/GroupDetailModal';
import SupportedModelsModal from './components/SupportedModelsModal';
import GroupHealthManagePanel from './components/GroupHealthManagePanel';
import ModelCheckPanel from './components/ModelCheckPanel';
import { PLATFORM_ORDER, renderPlatformIcon } from './utils';
import './health.css';

const ADMIN_TABS = ['manage', 'check'];
const TAB_TITLES = {
  overview: '渠道状态',
  manage: '渠道监测管理',
  check: '降智检测',
};
const TAB_SUBTITLES = {
  overview:
    '仅展示服务健康概况，不公开站点请求数量、逐请求记录或内部渠道信息。',
  manage:
    '管理各分组公开展示、监控模型、探测方式、独立间隔，并查看最近主动探测与故障诊断。',
  check:
    '核对各渠道实际返回的模型与所售型号是否一致，并检测 GPT 思考能力是否下降。',
};

const REFRESH_INTERVALS = [60, 120, 300];

const METRIC_SORTS = [
  {
    key: 'ratio',
    label: '倍率',
    options: [
      { dir: 'asc', label: '从低到高' },
      { dir: 'desc', label: '从高到低' },
    ],
  },
  {
    key: 'success_rate',
    label: '成功率',
    options: [
      { dir: 'desc', label: '从高到低' },
      { dir: 'asc', label: '从低到高' },
    ],
  },
  {
    key: 'cache_hit_rate',
    label: '缓存命中率',
    options: [
      { dir: 'desc', label: '从高到低' },
      { dir: 'asc', label: '从低到高' },
    ],
  },
  {
    key: 'latency',
    label: '平均延迟',
    options: [
      { dir: 'asc', label: '从低到高' },
      { dir: 'desc', label: '从高到低' },
    ],
  },
];

const STATUS_SORT_OPTIONS = [
  { dir: 'healthy_first', label: '正常在前' },
  { dir: 'error_first', label: '异常在前' },
];

function getComparableLatency(item) {
  if (!item?.has_data) return null;
  const ttft = Number(item.avg_ttft || 0);
  if (ttft > 0) return ttft;
  const lat = Number(item.avg_latency || 0);
  return lat > 0 ? lat : null;
}

function compareNullableNumber(a, b, dir) {
  const aValid = a !== null && a !== undefined && Number.isFinite(a);
  const bValid = b !== null && b !== undefined && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1; // Always push missing values to the end
  if (!bValid) return -1;
  return dir === 'asc' ? a - b : b - a;
}

function statusRank(status, statusSortDir) {
  if (statusSortDir === 'error_first') {
    if (status === 'error') return 0;
    if (status === 'no_data') return 1;
    return 2;
  }
  // healthy_first
  if (status === 'healthy') return 0;
  if (status === 'error') return 1;
  return 2;
}

// Isolated countdown component so ticking every 1s never re-renders cards or dropdowns.
const RefreshCountdown = memo(({ intervalSec, active, resetKey, onExpire }) => {
  const [countdown, setCountdown] = useState(intervalSec);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    setCountdown(intervalSec);
  }, [intervalSec, resetKey]);

  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => {
      if (document.hidden) return;
      setCountdown((prev) => {
        if (prev <= 1) {
          onExpireRef.current?.();
          return intervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [intervalSec, active]);

  return (
    <span className='ch-countdown' aria-live='off'>
      {countdown}s
    </span>
  );
});

const HealthPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const isConsole = location.pathname.startsWith('/console');
  const adminUser = isAdmin();

  const initialTab = useMemo(() => {
    if (!adminUser) return 'overview';
    const params = new URLSearchParams(location.search);
    const tab = params.get('tab');
    return ADMIN_TABS.includes(tab) ? tab : 'overview';
  }, [adminUser, location.search]);

  const [activeTab, setActiveTab] = useState(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const switchTab = useCallback(
    (nextTab) => {
      if (ADMIN_TABS.includes(nextTab) && !adminUser) return;
      setActiveTab(nextTab);
      const params = new URLSearchParams(location.search);
      if (ADMIN_TABS.includes(nextTab)) {
        params.set('tab', nextTab);
      } else {
        params.delete('tab');
      }
      const searchStr = params.toString();
      navigate(`${location.pathname}${searchStr ? `?${searchStr}` : ''}`, {
        replace: true,
      });
    },
    [adminUser, location.pathname, location.search, navigate],
  );

  const [groups, setGroups] = useState([]);
  const [overallStatus, setOverallStatus] = useState('no_data');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [probingNow, setProbingNow] = useState(false);

  const [selectedPlatform, setSelectedPlatform] = useState('all');
  const [metricSort, setMetricSort] = useState({ key: 'ratio', dir: 'asc' });
  const [statusSort, setStatusSort] = useState('healthy_first');
  const [refreshInterval, setRefreshInterval] = useState(60);
  const [countdownResetKey, setCountdownResetKey] = useState(0);
  const [prefetchedRanges, setPrefetchedRanges] = useState({
    day: null,
    week: null,
  });

  const [detailGroup, setDetailGroup] = useState(null);
  const [modelsGroup, setModelsGroup] = useState(null);
  const mountedRef = useRef(true);
  const prefetchStartedRef = useRef(false);

  const prefetchLongRanges = useCallback(async () => {
    try {
      const [dayRes, weekRes] = await Promise.all([
        API.get('/api/group-health', {
          params: { range: 'day' },
          skipErrorHandler: true,
        }),
        API.get('/api/group-health', {
          params: { range: 'week' },
          skipErrorHandler: true,
        }),
      ]);
      if (!mountedRef.current) return;
      const toMap = (res) => {
        if (!res?.data?.success) return null;
        const m = {};
        for (const g of res.data.data?.groups || []) {
          if (g?.group) m[g.group] = g;
        }
        return m;
      };
      setPrefetchedRanges({
        day: toMap(dayRes),
        week: toMap(weekRes),
      });
    } catch {
      // Non-blocking background prefetch; modal will fall back on demand if needed.
    }
  }, []);

  const fetchHealth = useCallback(
    async ({ silent = false, refreshLong = false } = {}) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await API.get('/api/group-health', {
          params: { range: 'hour' },
          skipErrorHandler: true,
        });
        if (!mountedRef.current) return;
        if (res?.data?.success) {
          const payload = res.data.data || {};
          setGroups(Array.isArray(payload.groups) ? payload.groups : []);
          setOverallStatus(payload.overall_status || 'no_data');
          if (!prefetchStartedRef.current || refreshLong) {
            prefetchStartedRef.current = true;
            prefetchLongRanges();
          }
        } else if (!silent) {
          showError(res?.data?.message || t('加载渠道状态失败'));
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (!silent) {
          showError(t('加载渠道状态失败'));
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [t, prefetchLongRanges],
  );

  useEffect(() => {
    mountedRef.current = true;
    fetchHealth({ silent: false });
    return () => {
      mountedRef.current = false;
    };
  }, [fetchHealth]);

  const handleAutoRefresh = useCallback(() => {
    fetchHealth({ silent: true, refreshLong: true });
  }, [fetchHealth]);

  const handleManualRefresh = () => {
    setCountdownResetKey((k) => k + 1);
    fetchHealth({ silent: true, refreshLong: true });
  };

  const handleTriggerProbe = async () => {
    if (probingNow) return;
    setProbingNow(true);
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
        setCountdownResetKey((k) => k + 1);
        await fetchHealth({ silent: true, refreshLong: true });
      } else {
        showError(res?.data?.message || t('触发渠道检测失败'));
      }
    } catch (e) {
      showError(e?.response?.data?.message || t('触发渠道检测失败'));
    } finally {
      setProbingNow(false);
    }
  };

  // Build platform pills with counts in canonical order.
  const platformPills = useMemo(() => {
    const map = new Map();
    for (const g of groups) {
      const key = g.platform_key || 'other';
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          label: g.platform || '其他',
          count: 1,
        });
      }
    }
    const ordered = [];
    for (const key of PLATFORM_ORDER) {
      if (map.has(key)) {
        ordered.push(map.get(key));
        map.delete(key);
      }
    }
    for (const rest of map.values()) {
      ordered.push(rest);
    }
    return ordered;
  }, [groups]);

  // If the selected platform disappears after refresh, fall back to 'all'.
  useEffect(() => {
    if (
      selectedPlatform !== 'all' &&
      !platformPills.some((p) => p.key === selectedPlatform)
    ) {
      setSelectedPlatform('all');
    }
  }, [selectedPlatform, platformPills]);

  const filteredAndSortedGroups = useMemo(() => {
    const list =
      selectedPlatform === 'all'
        ? [...groups]
        : groups.filter(
            (g) => (g.platform_key || 'other') === selectedPlatform,
          );

    list.sort((a, b) => {
      const sDiff =
        statusRank(a.status, statusSort) - statusRank(b.status, statusSort);
      if (sDiff !== 0) return sDiff;

      let mDiff = 0;
      switch (metricSort.key) {
        case 'ratio':
          mDiff = compareNullableNumber(
            Number(a.ratio),
            Number(b.ratio),
            metricSort.dir,
          );
          break;
        case 'success_rate':
          mDiff = compareNullableNumber(
            a.has_data ? Number(a.success_rate) : null,
            b.has_data ? Number(b.success_rate) : null,
            metricSort.dir,
          );
          break;
        case 'cache_hit_rate':
          mDiff = compareNullableNumber(
            a.cache_hit_rate != null ? Number(a.cache_hit_rate) : null,
            b.cache_hit_rate != null ? Number(b.cache_hit_rate) : null,
            metricSort.dir,
          );
          break;
        case 'latency':
          mDiff = compareNullableNumber(
            getComparableLatency(a),
            getComparableLatency(b),
            metricSort.dir,
          );
          break;
        default:
          break;
      }
      if (mDiff !== 0) return mDiff;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    return list;
  }, [groups, selectedPlatform, metricSort, statusSort]);

  const handleCreateToken = useCallback(
    (item) => {
      navigate(`/console/token?create=${encodeURIComponent(item.group)}`);
    },
    [navigate],
  );

  const overallMeta = useMemo(() => {
    if (overallStatus === 'partial_error') {
      return { label: t('部分异常'), cls: 'ch-status-error' };
    }
    if (overallStatus === 'healthy') {
      return { label: t('全部正常'), cls: 'ch-status-healthy' };
    }
    return { label: t('暂无数据'), cls: 'ch-status-nodata' };
  }, [overallStatus, t]);

  return (
    <div className={`ch-page ${isConsole ? 'ch-page-console' : ''}`}>
      <div className='ch-container'>
        {/* Top Header */}
        <div className='ch-header'>
          <div className='ch-header-left'>
            <h1 className='ch-title'>{t(TAB_TITLES[activeTab])}</h1>
            <p className='ch-subtitle'>{t(TAB_SUBTITLES[activeTab])}</p>
          </div>

          <div className='ch-header-right'>
            {adminUser && (
              <div className='ch-view-switch' role='tablist'>
                <button
                  type='button'
                  role='tab'
                  aria-selected={activeTab === 'overview'}
                  className={`ch-view-tab ${activeTab === 'overview' ? 'is-active' : ''}`}
                  onClick={() => switchTab('overview')}
                >
                  <Activity size={13.5} />
                  <span>{t('状态总览')}</span>
                </button>
                <button
                  type='button'
                  role='tab'
                  aria-selected={activeTab === 'manage'}
                  className={`ch-view-tab ${activeTab === 'manage' ? 'is-active' : ''}`}
                  onClick={() => switchTab('manage')}
                >
                  <SlidersHorizontal size={13.5} />
                  <span>{t('监测管理')}</span>
                </button>
                <button
                  type='button'
                  role='tab'
                  aria-selected={activeTab === 'check'}
                  className={`ch-view-tab ${activeTab === 'check' ? 'is-active' : ''}`}
                  onClick={() => switchTab('check')}
                >
                  <ScanSearch size={13.5} />
                  <span>{t('降智检测')}</span>
                </button>
              </div>
            )}

            {activeTab === 'overview' && (
              <>
                <span className={`ch-overall-status ${overallMeta.cls}`}>
                  <span className='ch-status-dot' aria-hidden='true' />
                  <span>{overallMeta.label}</span>
                </span>

                {adminUser && (
                  <button
                    type='button'
                    className={`ch-action-pill ${probingNow ? 'is-disabled' : ''}`}
                    disabled={probingNow}
                    onClick={handleTriggerProbe}
                  >
                    <Play size={12.5} />
                    <span>{probingNow ? t('检测中...') : t('立即检测')}</span>
                  </button>
                )}

                <button
                  type='button'
                  className={`ch-icon-pill-btn ${refreshing ? 'is-spinning' : ''}`}
                  title={t('刷新')}
                  aria-label={t('刷新')}
                  onClick={handleManualRefresh}
                >
                  <RefreshCw size={14} />
                </button>

                <Dropdown
                  trigger='click'
                  position='bottomRight'
                  render={
                    <Dropdown.Menu className='ch-dropdown-menu'>
                      {REFRESH_INTERVALS.map((sec) => (
                        <Dropdown.Item
                          key={sec}
                          active={refreshInterval === sec}
                          onClick={() => setRefreshInterval(sec)}
                        >
                          <span className='ch-dd-item'>
                            <span>{sec}s</span>
                            {refreshInterval === sec ? (
                              <Check size={13} />
                            ) : null}
                          </span>
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  }
                >
                  <button
                    type='button'
                    className='ch-interval-pill'
                    aria-label={t('自动刷新间隔')}
                  >
                    <span>{refreshInterval}s</span>
                    <ChevronsUpDown size={13} />
                  </button>
                </Dropdown>

                <RefreshCountdown
                  intervalSec={refreshInterval}
                  active={activeTab === 'overview'}
                  resetKey={countdownResetKey}
                  onExpire={handleAutoRefresh}
                />
              </>
            )}
          </div>
        </div>

        {activeTab === 'check' && adminUser ? (
          <ModelCheckPanel />
        ) : activeTab === 'manage' && adminUser ? (
          <GroupHealthManagePanel
            onConfigSaved={() =>
              fetchHealth({ silent: true, refreshLong: true })
            }
            onProbeCompleted={() =>
              fetchHealth({ silent: true, refreshLong: true })
            }
          />
        ) : (
          <>
            <div className='ch-filter-row'>
              {/* Platform Filter Pills */}
              <div
                className='ch-platform-bar'
                role='group'
                aria-label={t('平台')}
              >
                <button
                  type='button'
                  aria-pressed={selectedPlatform === 'all'}
                  className={`ch-plat-pill ${selectedPlatform === 'all' ? 'is-active' : ''}`}
                  onClick={() => setSelectedPlatform('all')}
                >
                  <span>{t('全部平台')}</span>
                  <span className='ch-plat-count'>{groups.length}</span>
                </button>

                {platformPills.map((p) => {
                  const active = selectedPlatform === p.key;
                  return (
                    <button
                      key={p.key}
                      type='button'
                      aria-pressed={active}
                      className={`ch-plat-pill ${active ? 'is-active' : ''}`}
                      onClick={() => setSelectedPlatform(p.key)}
                    >
                      {p.key !== 'other' ? (
                        <span className='ch-plat-icon' aria-hidden='true'>
                          {renderPlatformIcon(p.key, 14)}
                        </span>
                      ) : null}
                      <span>{t(p.label)}</span>
                      <span className='ch-plat-count'>{p.count}</span>
                    </button>
                  );
                })}
              </div>

              {/* Multi-Dimension Sort Row */}
              <div className='ch-sort-bar'>
                {METRIC_SORTS.map((cfg) => {
                  const isActive = metricSort.key === cfg.key;
                  const currentDir = isActive
                    ? metricSort.dir
                    : cfg.options[0].dir;
                  const currentDirLabel =
                    cfg.options.find((o) => o.dir === currentDir)?.label ||
                    cfg.options[0].label;

                  return (
                    <Dropdown
                      key={cfg.key}
                      trigger='click'
                      position='bottomRight'
                      render={
                        <Dropdown.Menu className='ch-dropdown-menu'>
                          {cfg.options.map((opt) => {
                            const selected =
                              isActive && metricSort.dir === opt.dir;
                            return (
                              <Dropdown.Item
                                key={opt.dir}
                                active={selected}
                                onClick={() =>
                                  setMetricSort({ key: cfg.key, dir: opt.dir })
                                }
                              >
                                <span className='ch-dd-item'>
                                  <span>
                                    {t(cfg.label)} {t(opt.label)}
                                  </span>
                                  {selected ? <Check size={13} /> : null}
                                </span>
                              </Dropdown.Item>
                            );
                          })}
                        </Dropdown.Menu>
                      }
                    >
                      <button
                        type='button'
                        className={`ch-sort-pill ${isActive ? 'is-active' : ''}`}
                        aria-label={t('按{{label}}排序', {
                          label: t(cfg.label),
                        })}
                      >
                        <span className='ch-sort-label'>{t(cfg.label)}</span>
                        <span className='ch-sort-dir'>
                          {t(currentDirLabel)}
                        </span>
                        <ChevronsUpDown size={12.5} />
                      </button>
                    </Dropdown>
                  );
                })}

                <Dropdown
                  trigger='click'
                  position='bottomRight'
                  render={
                    <Dropdown.Menu className='ch-dropdown-menu'>
                      {STATUS_SORT_OPTIONS.map((opt) => {
                        const selected = statusSort === opt.dir;
                        return (
                          <Dropdown.Item
                            key={opt.dir}
                            active={selected}
                            onClick={() => setStatusSort(opt.dir)}
                          >
                            <span className='ch-dd-item'>
                              <span>
                                {t('状态')} {t(opt.label)}
                              </span>
                              {selected ? <Check size={13} /> : null}
                            </span>
                          </Dropdown.Item>
                        );
                      })}
                    </Dropdown.Menu>
                  }
                >
                  <button
                    type='button'
                    className='ch-sort-pill is-active'
                    aria-label={t('按状态排序')}
                  >
                    <span className='ch-sort-label'>{t('状态')}</span>
                    <span className='ch-sort-dir'>
                      {t(
                        STATUS_SORT_OPTIONS.find((o) => o.dir === statusSort)
                          ?.label || '正常在前',
                      )}
                    </span>
                    <ChevronsUpDown size={12.5} />
                  </button>
                </Dropdown>
              </div>
            </div>

            {/* Cards Grid / Loading / Empty */}
            {loading ? (
              <div className='ch-grid'>
                {[1, 2, 3, 4].map((idx) => (
                  <div key={idx} className='ch-card ch-card-skeleton'>
                    <Skeleton
                      active
                      placeholder={
                        <div>
                          <Skeleton.Title
                            style={{ width: '42%', marginBottom: 12 }}
                          />
                          <Skeleton.Paragraph rows={3} />
                        </div>
                      }
                    />
                  </div>
                ))}
              </div>
            ) : filteredAndSortedGroups.length === 0 ? (
              <div className='ch-empty-wrap'>
                <Empty description={t('暂无可展示的渠道状态数据')} />
              </div>
            ) : (
              <div className='ch-grid'>
                {filteredAndSortedGroups.map((item) => (
                  <GroupHealthCard
                    key={item.group}
                    item={item}
                    onOpenDetail={setDetailGroup}
                    onOpenModels={setModelsGroup}
                    onCreateToken={handleCreateToken}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Modals */}
      <GroupDetailModal
        visible={Boolean(detailGroup)}
        groupItem={detailGroup}
        prefetchedRanges={prefetchedRanges}
        onClose={() => setDetailGroup(null)}
      />

      <SupportedModelsModal
        visible={Boolean(modelsGroup)}
        groupItem={modelsGroup}
        onClose={() => setModelsGroup(null)}
      />
    </div>
  );
};

export default HealthPage;
