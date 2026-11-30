import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Avatar,
  Button,
  DatePicker,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import { IconCalendar, IconRefresh } from '@douyinfe/semi-icons';
import { VChart } from '@visactor/react-vchart';
import { Copy, Flame, Search, TrendingDown, Users, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import dayjs from 'dayjs';
import { PAYMENT_METHOD_MAP } from '../../constants/payment.constants';
import CostCard, { CostLedgerPanel } from './CostCard';
import OfflineTopupModal from './OfflineTopupModal';
import { listOpsCosts } from './costApi';
import './ops.css';

const { Text } = Typography;

// 不直接用上游 DATE_RANGE_PRESETS：它的「本周 / 本月」结束在周末 / 月末，趋势图会拖一串未来日期的 0。
// 运营总览所有预设都截止到今天。
const endOfToday = () => dayjs().endOf('day').toDate();
const DATE_RANGE_PRESETS = [
  {
    text: '今天',
    start: () => dayjs().startOf('day').toDate(),
    end: endOfToday,
  },
  {
    text: '近 7 天',
    start: () => dayjs().subtract(6, 'day').startOf('day').toDate(),
    end: endOfToday,
  },
  {
    text: '近 30 天',
    start: () => dayjs().subtract(29, 'day').startOf('day').toDate(),
    end: endOfToday,
  },
  {
    text: '本月',
    start: () => dayjs().startOf('month').toDate(),
    end: endOfToday,
  },
];

// 右上角快捷按钮。选中哪个由 quickKey 明确记住，不再拿日期反推：
// 以前「本周」按自然周算，周一那天和「今天」是同一段日期，按钮点了不亮、数据也不变。
// 「本周」= 含今天在内的最近 7 天，对比上一个 7 天。
const QUICK_RANGES = [
  {
    key: 'today',
    label: '今日',
    text: '今天',
    preset: '今天',
    compare: '较昨日',
  },
  {
    key: 'week',
    label: '本周',
    text: '本周',
    preset: '近 7 天',
    compare: '较上周',
    title: '最近 7 天（含今天）',
  },
  {
    key: 'month',
    label: '当月',
    text: '本月',
    preset: '本月',
    compare: '较上月',
  },
];

const presetDates = (text) => {
  const preset = DATE_RANGE_PRESETS.find((item) => item.text === text);
  return [preset.start(), preset.end()];
};

const quickRangeDates = (key) =>
  presetDates(QUICK_RANGES.find((item) => item.key === key).preset);

const SORT_OPTIONS = [
  { value: 'quota', label: '按金额' },
  { value: 'tokens', label: '按Token' },
  { value: 'requests', label: '按请求数' },
];

const MEDAL = ['🥇', '🥈', '🥉'];
const CHART_OPTION = { fallbacks: true };
const OPTIONAL_REQ = { skipErrorHandler: true };
const CACHE_TTL = 3 * 60 * 1000;
const CACHE_PREFIX = 'ops-console:v9:';
const CHANNEL_COLORS = ['#286aff', '#0cb58a', '#ff9648', '#9166ee', '#12bde6'];

const memCache = new Map();
const inflight = new Map();

const cacheGet = (key) => {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.at < CACHE_TTL) return mem.data;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.at > CACHE_TTL) return null;
    memCache.set(key, parsed);
    return parsed.data;
  } catch {
    return null;
  }
};

const cacheSet = (key, data) => {
  const rec = { at: Date.now(), data };
  memCache.set(key, rec);
  try {
    sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify(rec));
  } catch {
    /* ignore */
  }
};

const cachedGet = async (url, bypass = false) => {
  if (!bypass) {
    const hit = cacheGet(url);
    if (hit != null) return { data: hit };
    if (inflight.has(url)) return inflight.get(url);
  }
  const req = API.get(url, OPTIONAL_REQ)
    .then((res) => {
      if (res?.data) cacheSet(url, res.data);
      return res;
    })
    .catch(() => null)
    .finally(() => inflight.delete(url));
  inflight.set(url, req);
  return req;
};

const quotaToUsd = (quota) => {
  const per = parseFloat(localStorage.getItem('quota_per_unit') || '500000');
  return Number(quota || 0) / (per || 500000);
};

// 运营总览所有金额统一按人民币算，不跟站点的美元展示设置走：
// - 到账（top_ups.money）本身就是用户实付的人民币；成本记录也按人民币存（见 CostCard）。
// - 消耗是额度（美元口径），乘站点充值价 Price（每 1 美元额度卖多少元，现在是 1）折成人民币。
const sitePrice = () => {
  try {
    const status = JSON.parse(localStorage.getItem('status') || '{}');
    const price = Number(status?.price);
    return price > 0 ? price : 1;
  } catch {
    return 1;
  }
};

const quotaToYuan = (quota) => quotaToUsd(quota) * sitePrice();

const yuan = (amount, digits = 2) => `¥${Number(amount || 0).toFixed(digits)}`;

const renderMoney = (quota, digits = 2) => yuan(quotaToYuan(quota), digits);

const formatMoney = (amount, digits = 2) => yuan(amount, digits);

const formatTokens = (tokens) => {
  if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1)}M`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}K`;
  return String(tokens || 0);
};

const SEMI_AVATAR = [
  'amber',
  'blue',
  'cyan',
  'green',
  'indigo',
  'lime',
  'orange',
  'pink',
  'purple',
  'red',
  'teal',
  'violet',
];

const stringToColor = (str) => {
  let hash = 0;
  for (let i = 0; i < (str || '').length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return SEMI_AVATAR[Math.abs(hash) % SEMI_AVATAR.length];
};

const shanghaiYmd = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const pick = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: pick('year'), m: pick('month'), d: pick('day') };
};

const shanghaiDayFromTs = (ts) => {
  const { m, d } = shanghaiYmd(new Date(Number(ts || 0) * 1000));
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const formatDotDate = (ts) => {
  const { y, m, d } = shanghaiYmd(new Date(Number(ts || 0) * 1000));
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
};

const formatClock = (ts) =>
  new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(Number(ts || 0) * 1000));

const shanghaiDayStartTs = (value) => {
  const { y, m, d } = shanghaiYmd(new Date(value));
  return Math.floor(
    new Date(
      `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+08:00`,
    ).getTime() / 1000,
  );
};

const defaultDateRange = () => [
  DATE_RANGE_PRESETS[0].start(),
  DATE_RANGE_PRESETS[0].end(),
];

const boundsFromDates = (range) => {
  const from = range?.[0] || defaultDateRange()[0];
  const to = range?.[1] || defaultDateRange()[1];
  let start = shanghaiDayStartTs(from);
  let end = shanghaiDayStartTs(to) + 86399;
  if (start > end) {
    const nextStart = shanghaiDayStartTs(to);
    end = start + 86399;
    start = nextStart;
  }
  return { start, end };
};

const sameDay = (a, b) => {
  const left = shanghaiYmd(new Date(a));
  const right = shanghaiYmd(new Date(b));
  return left.y === right.y && left.m === right.m && left.d === right.d;
};

const pad2 = (n) => String(n).padStart(2, '0');

const formatRangeTrigger = (range) => {
  const from = shanghaiYmd(new Date(range?.[0] || Date.now()));
  const to = shanghaiYmd(new Date(range?.[1] || Date.now()));
  if (from.y === to.y && from.m === to.m && from.d === to.d) {
    return `${from.y}.${pad2(from.m)}.${pad2(from.d)}`;
  }
  const left = `${pad2(from.m)}.${pad2(from.d)}`;
  const right =
    from.y === to.y
      ? `${pad2(to.m)}.${pad2(to.d)}`
      : `${to.y}.${pad2(to.m)}.${pad2(to.d)}`;
  return `${left} – ${right}`;
};

const sameRange = (range, dates) =>
  sameDay(range[0], dates[0]) && sameDay(range[1], dates[1]);

// 日期面板里选的区间如果正好是某个快捷按钮的日期，就当作点了那个按钮
const matchQuickKey = (range) => {
  if (!range?.[0] || !range?.[1]) return null;
  const hit = QUICK_RANGES.find((item) =>
    sameRange(range, quickRangeDates(item.key)),
  );
  return hit?.key || null;
};

const datePresetLabel = (range, quickKey) => {
  const quick = QUICK_RANGES.find((item) => item.key === quickKey);
  if (quick) return quick.text;
  if (!range?.[0] || !range?.[1]) return '自定义';
  const hit = DATE_RANGE_PRESETS.find((preset) =>
    sameRange(range, [preset.start(), preset.end()]),
  );
  return hit?.text || '自定义';
};

const previousBoundsFromRange = (range, quickKey) => {
  const { start, end } = boundsFromDates(range);
  if (quickKey === 'today') {
    return { start: start - 86400, end: start - 1, text: '较昨日' };
  }
  if (quickKey === 'month') {
    const { y, m } = shanghaiYmd(new Date(start * 1000));
    let py = y;
    let pm = m - 1;
    if (pm < 1) {
      pm = 12;
      py -= 1;
    }
    const prevStart = shanghaiDayStartTs(
      new Date(`${py}-${pad2(pm)}-01T12:00:00+08:00`),
    );
    return { start: prevStart, end: start - 1, text: '较上月' };
  }
  const days = Math.max(1, Math.round((end - start + 1) / 86400));
  return {
    start: start - days * 86400,
    end: start - 1,
    text: quickKey === 'week' ? '较上周' : '较上期',
  };
};

const MetricDelta = ({ value, oldValue, label, invertColor = false }) => {
  const old = Number(oldValue);
  if (!Number.isFinite(old) || old === 0) {
    return (
      <div className='metric-compare'>
        <span className='delta muted'>—</span>
        <span>{label}</span>
      </div>
    );
  }
  const delta = ((Number(value || 0) - old) / old) * 100;
  const isNegative = invertColor ? delta > 0 : delta < 0;
  return (
    <div className='metric-compare num'>
      <span className={`delta${isNegative ? ' down' : ''}`}>
        {delta >= 0 ? '↑' : '↓'} {Math.abs(delta).toFixed(1)}%
      </span>
      <span>{label}</span>
    </div>
  );
};

const listDays = (start, end) => {
  const days = [];
  for (let ts = start; ts <= end; ts += 86400) {
    days.push({
      date: shanghaiDayFromTs(ts),
      start: ts,
      end: Math.min(ts + 86399, end),
    });
  }
  return days;
};

const channelLabel = (method, isSub = false) => {
  const key = String(method || '').trim();
  if (!key) return isSub ? '订阅' : '其他';
  return (
    PAYMENT_METHOD_MAP[key] || PAYMENT_METHOD_MAP[key.toLowerCase()] || key
  );
};

// 服务端按 payment_method 分组，这里换成中文渠道名再合并（alipay / 支付宝 这类同名的并成一行）
const mergeChannels = (rows = []) => {
  const merged = new Map();
  rows.forEach((row) => {
    const name = channelLabel(row.payment_method, row.is_sub);
    const cur = merged.get(name) || { name, value: 0, count: 0 };
    cur.value += Number(row.value || 0);
    cur.count += Number(row.count || 0);
    merged.set(name, cur);
  });
  return [...merged.values()]
    .sort((a, b) => b.value - a.value)
    .map((item, index) => ({
      ...item,
      color: CHANNEL_COLORS[index % CHANNEL_COLORS.length],
    }));
};

const normalizeOrders = (rows = []) =>
  rows.map((item) => ({
    trade_no: item.trade_no,
    type: item.is_sub ? '订阅' : '充值',
    channel: channelLabel(item.payment_method, item.is_sub),
    money: Number(item.money || 0),
    status: String(item.status || ''),
    create_time: Number(item.create_time || 0),
    username: item.username || (item.user_id ? `#${item.user_id}` : '—'),
  }));

const moneyLabel = (value) => {
  const n = Number(value || 0);
  return n ? yuan(n) : '';
};

const lineSpec = (values, dayCount) => {
  const singleDay = dayCount <= 1;
  const showLabels = dayCount <= 10;
  if (singleDay) {
    return {
      type: 'bar',
      autoFit: true,
      background: 'transparent',
      padding: { top: 24, right: 16, bottom: 26, left: 48 },
      data: [{ id: 'trend', values }],
      xField: ['date', 'type'],
      yField: 'amount',
      seriesField: 'type',
      color: ['#286aff', '#0cb58a'],
      legends: { visible: false },
      barMaxWidth: 44,
      bar: { style: { cornerRadius: [6, 6, 0, 0] } },
      label: {
        visible: true,
        position: 'top',
        formatMethod: (text, datum) => moneyLabel(datum?.amount ?? text),
        style: { fontSize: 11, fontWeight: 600 },
      },
      tooltip: {
        mark: {
          content: [
            {
              key: (d) => d?.type,
              value: (d) => yuan(d?.amount),
            },
          ],
        },
      },
      axes: [
        { orient: 'bottom', type: 'band' },
        { orient: 'left', type: 'linear', min: 0 },
      ],
    };
  }
  return {
    type: 'area',
    autoFit: true,
    background: 'transparent',
    padding: { top: 22, right: 14, bottom: 26, left: 48 },
    data: [{ id: 'trend', values }],
    xField: 'date',
    yField: 'amount',
    seriesField: 'type',
    stack: false,
    color: ['#286aff', '#0cb58a'],
    legends: { visible: false },
    point: {
      visible: dayCount <= 14,
      style: {
        size: dayCount <= 7 ? 5 : 3.5,
        fill: '#fff',
        stroke: (datum) => (datum?.type === '到账金额' ? '#0cb58a' : '#286aff'),
        lineWidth: 1.6,
      },
    },
    line: { style: { curveType: 'monotone', lineWidth: 2.2 } },
    area: {
      visible: true,
      style: {
        fillOpacity: (datum) => (datum?.type === '到账金额' ? 0.08 : 0.12),
      },
    },
    label: {
      visible: showLabels,
      position: 'top',
      formatMethod: (text, datum) => moneyLabel(datum?.amount ?? text),
      style: { fontSize: 10, fontWeight: 600 },
      overlap: false,
    },
    tooltip: {
      dimension: {
        content: [
          {
            key: (d) => d?.type,
            value: (d) => yuan(d?.amount),
          },
        ],
      },
    },
    axes: [
      { orient: 'bottom', type: 'band', trimPadding: true },
      { orient: 'left', type: 'linear', min: 0 },
    ],
  };
};

const barSpec = (values) => ({
  type: 'bar',
  autoFit: true,
  background: 'transparent',
  padding: { top: 22, right: 14, bottom: 26, left: 36 },
  data: [{ id: 'orders', values }],
  xField: 'date',
  yField: 'count',
  seriesField: 'type',
  color: ['#9b79ef'],
  legends: { visible: false },
  barMaxWidth: 28,
  bar: { style: { cornerRadius: [4, 4, 0, 0], fill: '#9b79ef' } },
  label: {
    visible: values.length <= 14,
    position: 'top',
    formatMethod: (text) => (Number(text) > 0 ? text : ''),
    style: { fontSize: 10, fontWeight: 600 },
  },
  axes: [
    { orient: 'bottom', type: 'band' },
    { orient: 'left', type: 'linear', min: 0 },
  ],
});

const normalizeDailyRevenue = (rows = []) =>
  (rows || []).map((item) => ({
    date: item.date,
    topup: Number(item.topup || 0),
    subscription: Number(item.subscription || 0),
    orders: Number(item.orders || 0),
  }));

// station-overview 一次返回整页数据（消耗 / 大户榜 / 营收 / 上期对比），这里只做展示用的整理
const normalizeOverview = (src = {}) => {
  const revenue = src.revenue || {};
  return {
    consume: {
      quota: 0,
      subscription_quota: 0,
      wallet_quota: 0,
      unmarked_quota: 0,
      requests: 0,
      users: 0,
      ...(src.consume || {}),
    },
    consume_daily: src.consume_daily || [],
    revenue: {
      ...revenue,
      channels: mergeChannels(revenue.channels || []),
      orders: normalizeOrders(revenue.orders || []),
      daily: normalizeDailyRevenue(revenue.daily || []),
    },
    top_users: src.top_users || [],
    total_users: Number(src.total_users || 0),
  };
};

const percentText = (value, total, digits = 1) => {
  if (!total) return '—';
  const pct = (Number(value || 0) / total) * 100;
  if (pct > 0 && pct < 0.1) return `${pct.toFixed(2)}%`;
  return `${pct.toFixed(digits)}%`;
};

const orderStatus = (status) => {
  if (status === 'success') return { cls: 'paid', text: '已支付' };
  if (status === 'pending') return { cls: 'pending', text: '待支付' };
  return { cls: 'failed', text: status === 'expired' ? '已过期' : '支付失败' };
};

const DailyRanking = () => {
  const { t } = useTranslation();
  const [dateRange, setDateRange] = useState(defaultDateRange);
  const [quickKey, setQuickKey] = useState('today'); // 'today' | 'week' | 'month' | null（自定义）
  const [mainTab, setMainTab] = useState('overview'); // 'overview' | 'ranking' | 'costs'
  const [chartMode, setChartMode] = useState('trend'); // 'trend' | 'orders'
  const [rightBottomTab, setRightBottomTab] = useState('users'); // 'users' | 'channels'
  const [sort, setSort] = useState('quota');
  const [rankKeyword, setRankKeyword] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [myRank, setMyRank] = useState(0);
  const [totalUsers, setTotalUsers] = useState(0);
  const [overview, setOverview] = useState(null);
  const [costItems, setCostItems] = useState([]);
  const [previous, setPrevious] = useState(null);
  const [offlineOpen, setOfflineOpen] = useState(false);

  const loadCosts = useCallback(async () => {
    try {
      setCostItems(await listOpsCosts());
    } catch {
      setCostItems([]);
    }
  }, []);

  useEffect(() => {
    loadCosts();
  }, [loadCosts]);

  // 运营总览只打一个接口：station-overview 带上期区间，消耗读服务端「按天 × 用户」汇总表，
  // 营收按订单完成时间（老订单没有完成时间的用下单时间）在服务端算好。
  const loadOverview = useCallback(
    async (bypass = false) => {
      const { start, end } = boundsFromDates(dateRange);
      const prevBounds = previousBoundsFromRange(dateRange, quickKey);
      const url =
        `/api/analytics/station-overview?start_timestamp=${start}&end_timestamp=${end}` +
        `&compare_start=${prevBounds.start}&compare_end=${prevBounds.end}`;

      const apply = (res) => {
        if (!res?.data?.success || !res.data.data) return false;
        const src = res.data.data;
        const next = normalizeOverview(src);
        const cmp = src.compare || {};
        setOverview(next);
        setPrevious({
          consumeQuota: Number(cmp.quota || 0),
          income: Number(cmp.income || 0),
          paid: Number(cmp.paid || 0),
          users: Number(cmp.users || 0),
          text: prevBounds.text,
        });
        setRows(next.top_users);
        setTotalUsers(next.total_users);
        setMyRank(next.top_users.find((item) => item.is_self)?.rank || 0);
        return true;
      };

      if (!bypass) {
        const hit = cacheGet(url);
        if (hit && apply(hit)) {
          setLoading(false);
          return;
        }
      }
      setLoading(true);
      try {
        const res = await cachedGet(url, bypass);
        if (!apply(res)) {
          showError(res?.data?.message || t('运营数据加载失败'));
        }
      } catch (e) {
        console.error(e);
        showError(t('运营数据加载失败'));
      } finally {
        setLoading(false);
      }
    },
    [dateRange, quickKey, t],
  );

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  const handleRefresh = () => {
    // 页面跨天开着：快捷区间按今天重新算，日期变了 effect 会自己重新加载
    if (quickKey) {
      const dates = quickRangeDates(quickKey);
      if (!sameRange(dateRange, dates)) {
        setDateRange(dates);
        loadCosts();
        return;
      }
    }
    loadOverview(true);
    loadCosts();
  };

  const consume = overview?.consume || {};
  const revenue = overview?.revenue || {};
  const users = Number(consume.users || totalUsers || 0);
  const income =
    Number(revenue.topup_amount || 0) +
    Number(revenue.subscription_amount || 0);
  const paidCount = Number(revenue.paid || 0);
  const { start, end } = boundsFromDates(dateRange);
  const rangeLabel = datePresetLabel(dateRange, quickKey);
  const prevBounds = previousBoundsFromRange(dateRange, quickKey);
  const compareLabel = previous?.text || prevBounds.text;

  // 成本支出统一跟随当前所选日期区间，环比上期同口径
  const periodCostItems = useMemo(
    () =>
      costItems.filter((item) => {
        const ts = Number(item.occurred_at || 0);
        return ts >= start && ts <= end;
      }),
    [costItems, start, end],
  );
  const periodCostTotal = useMemo(
    () =>
      periodCostItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [periodCostItems],
  );
  const prevCostTotal = useMemo(
    () =>
      costItems
        .filter((item) => {
          const ts = Number(item.occurred_at || 0);
          return ts >= prevBounds.start && ts <= prevBounds.end;
        })
        .reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [costItems, prevBounds.start, prevBounds.end],
  );
  const netBalance = income - periodCostTotal;

  const consumeYuan = quotaToYuan(consume.quota);
  const burnRatio = income > 0 ? consumeYuan / income : null;
  const prevConsumeYuan = quotaToYuan(previous?.consumeQuota);
  const prevIncome = Number(previous?.income || 0);

  const sortedRows = useMemo(() => {
    const kw = rankKeyword.trim().toLowerCase();
    const copy = rows.filter((item) => {
      if (!kw) return true;
      return (
        String(item.username || '')
          .toLowerCase()
          .includes(kw) || String(item.user_id || '').includes(kw)
      );
    });
    copy.sort((a, b) => {
      if (sort === 'tokens') {
        return Number(b.total_tokens || 0) - Number(a.total_tokens || 0);
      }
      if (sort === 'requests') {
        return Number(b.request_count || 0) - Number(a.request_count || 0);
      }
      const aQuota =
        Number(a.total_quota || 0) ||
        Number(a.subscription_quota || 0) + Number(a.wallet_quota || 0);
      const bQuota =
        Number(b.total_quota || 0) ||
        Number(b.subscription_quota || 0) + Number(b.wallet_quota || 0);
      return bQuota - aQuota;
    });
    return copy.map((item, index) => ({ ...item, rank: index + 1 }));
  }, [rows, sort, rankKeyword]);

  const trendDays = useMemo(() => listDays(start, end), [start, end]);

  const consumeLine = useMemo(() => {
    const consumeMap = new Map(
      (overview?.consume_daily || []).map((item) => [
        item.date,
        Number(item.quota || 0),
      ]),
    );
    const cashMap = new Map(
      (revenue.daily || []).map((item) => [
        item.date,
        Number(item.topup || 0) + Number(item.subscription || 0),
      ]),
    );
    if (
      ![...consumeMap.values()].some((value) => value > 0) &&
      Number(consume.quota || 0) > 0 &&
      trendDays.length
    ) {
      consumeMap.set(
        trendDays[trendDays.length - 1].date,
        Number(consume.quota),
      );
    }
    const values = [];
    trendDays.forEach((day) => {
      values.push({
        date: day.date,
        type: '消耗金额',
        amount: quotaToYuan(consumeMap.get(day.date) || 0),
      });
      values.push({
        date: day.date,
        type: '到账金额',
        amount: cashMap.get(day.date) || 0,
      });
    });
    return lineSpec(values, trendDays.length);
  }, [overview, revenue.daily, consume.quota, trendDays]);

  const orderBars = useMemo(
    () =>
      barSpec(
        (revenue.daily || []).map((item) => ({
          date: item.date,
          type: '付费订单',
          count: Number(item.orders || 0),
        })),
      ),
    [revenue.daily],
  );

  const hasConsumeTrend =
    Number(consume.quota || 0) > 0 ||
    income > 0 ||
    (overview?.consume_daily || []).some(
      (item) => Number(item.quota || 0) > 0,
    ) ||
    (revenue.daily || []).some(
      (item) => Number(item.topup || 0) + Number(item.subscription || 0) > 0,
    );
  const hasOrders = (revenue.daily || []).some(
    (item) => Number(item.orders || 0) > 0,
  );
  const avgTopup = Number(revenue.topup_count || 0)
    ? Number(revenue.topup_amount || 0) / Number(revenue.topup_count || 0)
    : 0;
  const successRate = Number(revenue.online_attempts || 0)
    ? `${((Number(revenue.online_paid || 0) / Number(revenue.online_attempts || 0)) * 100).toFixed(1)}%`
    : '—';

  const copyTradeNo = (tradeNo) => {
    if (!tradeNo) return;
    navigator.clipboard?.writeText(String(tradeNo)).catch(() => {});
    showSuccess(`${t('已复制订单号')} ${tradeNo}`);
  };

  const columns = [
    {
      title: '#',
      dataIndex: 'rank',
      width: 56,
      render: (rank) =>
        rank <= 3 ? (
          <span style={{ fontSize: 18 }}>{MEDAL[rank - 1]}</span>
        ) : (
          <Text type='tertiary'>{rank}</Text>
        ),
    },
    {
      title: t('用户'),
      dataIndex: 'username',
      width: 180,
      render: (text, record) => (
        <Space>
          <Avatar size='extra-small' color={stringToColor(text)}>
            {(text || '?')[0].toUpperCase()}
          </Avatar>
          <Text strong={record.is_self}>
            {text}
            {record.is_self && (
              <Tag color='light-blue' size='small' style={{ marginLeft: 6 }}>
                我
              </Tag>
            )}
          </Text>
        </Space>
      ),
    },
    {
      title: t('请求数'),
      dataIndex: 'request_count',
      width: 100,
      render: (val) => (
        <span className='num'>{Number(val || 0).toLocaleString()}</span>
      ),
    },
    {
      title: 'Token',
      dataIndex: 'total_tokens',
      width: 100,
      render: (val) => <span className='num'>{formatTokens(val)}</span>,
    },
    {
      title: t('消耗金额'),
      dataIndex: 'total_quota',
      width: 300,
      render: (val, record) => {
        const sub = Number(record.subscription_quota || 0);
        const wallet = Number(record.wallet_quota || 0);
        const total = Number(val || 0) || sub + wallet;
        return (
          <span className='num'>
            <span style={{ fontWeight: 700 }}>{renderMoney(total)}</span>
            <span style={{ marginLeft: 8, fontSize: 12 }}>
              (
              <span style={{ color: '#7C3AED', fontWeight: 600 }}>
                {t('订')} {renderMoney(sub)}
              </span>
              <span style={{ opacity: 0.45 }}> / </span>
              <span style={{ color: '#0F9D8A', fontWeight: 600 }}>
                {t('余')} {renderMoney(wallet)}
              </span>
              )
            </span>
          </span>
        );
      },
    },
  ];

  const isBusy = loading;
  const topUsers = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const aQ =
        Number(a.total_quota || 0) ||
        Number(a.subscription_quota || 0) + Number(a.wallet_quota || 0);
      const bQ =
        Number(b.total_quota || 0) ||
        Number(b.subscription_quota || 0) + Number(b.wallet_quota || 0);
      return bQ - aQ;
    });
    return copy.slice(0, 6);
  }, [rows]);
  const topUserMaxQuota = useMemo(
    () =>
      topUsers.reduce((m, item) => {
        const q =
          Number(item.total_quota || 0) ||
          Number(item.subscription_quota || 0) + Number(item.wallet_quota || 0);
        return Math.max(m, q);
      }, 0),
    [topUsers],
  );
  const channelTotal = useMemo(
    () =>
      (revenue.channels || []).reduce(
        (sum, item) => sum + Number(item.value || 0),
        0,
      ),
    [revenue.channels],
  );

  return (
    <div
      className={`ops-console mt-[60px] px-4${
        mainTab === 'overview' ? ' is-overview-fit' : ' pb-8'
      }`}
    >
      <div className='page-header'>
        <div className='page-title'>
          <h1>{t('运营总览')}</h1>
          <span className='header-range-pill num'>
            {formatRangeTrigger(dateRange)}
          </span>
        </div>
        <div className='date-tools'>
          <div className='segments'>
            {[
              { key: 'overview', label: t('数据概览') },
              { key: 'ranking', label: t('用量排行') },
              {
                key: 'costs',
                label: t('成本账本'),
                badge: periodCostItems.length,
              },
            ].map((item) => (
              <button
                key={item.key}
                className={mainTab === item.key ? 'active' : ''}
                onClick={() => setMainTab(item.key)}
                type='button'
              >
                <span>{item.label}</span>
                {item.badge > 0 ? (
                  <span className='seg-badge num'>{item.badge}</span>
                ) : null}
              </button>
            ))}
          </div>
          <div className='range-tabs'>
            {QUICK_RANGES.map((item) => (
              <button
                key={item.key}
                className={quickKey === item.key ? 'active' : ''}
                type='button'
                title={item.title ? t(item.title) : undefined}
                onClick={() => {
                  setQuickKey(item.key);
                  setDateRange(quickRangeDates(item.key));
                }}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
          <DatePicker
            className='ops-datepicker'
            dropdownClassName='ops-datepicker-panel'
            type='dateRange'
            format='yyyy-MM-dd'
            value={dateRange}
            size='small'
            position='bottomRight'
            autoAdjustOverflow
            presetPosition='top'
            showClear={false}
            getPopupContainer={() => document.body}
            triggerRender={() => (
              <button
                className={`ops-date-trigger${!quickKey ? ' active' : ''}`}
                type='button'
                title={t('选择自定义日期区间')}
              >
                <IconCalendar size='small' />
                <span className='num'>{formatRangeTrigger(dateRange)}</span>
              </button>
            )}
            presets={DATE_RANGE_PRESETS.map((preset) => ({
              text: t(preset.text),
              start: preset.start(),
              end: preset.end(),
            }))}
            onChange={(dates) => {
              if (!dates || dates.length !== 2 || !dates[0] || !dates[1]) {
                setQuickKey('today');
                setDateRange(defaultDateRange());
                return;
              }
              setQuickKey(matchQuickKey(dates));
              setDateRange(dates);
            }}
          />
          <button
            className='btn primary'
            type='button'
            onClick={handleRefresh}
            disabled={isBusy}
          >
            <IconRefresh
              size='small'
              spin={isBusy}
              style={{ marginRight: 4 }}
            />
            {isBusy ? t('加载中') : t('刷新')}
          </button>
        </div>
      </div>

      <div className='page-body'>
        {isBusy ? (
          <div className='ops-top-progress' aria-hidden='true' />
        ) : null}

        {mainTab === 'costs' ? (
          <CostLedgerPanel
            items={costItems}
            start={start}
            end={end}
            income={income}
            rangeLabel={rangeLabel}
            formatMoney={formatMoney}
            onChanged={loadCosts}
          />
        ) : mainTab === 'ranking' ? (
          <article className='card rank-card'>
            <div className='rank-toolbar'>
              <div>
                <h2 className='panel-title'>
                  {t('用量排行')}{' '}
                  <span className='tiny-label num'>
                    {formatRangeTrigger(dateRange)}
                  </span>
                </h2>
                <p className='panel-sub'>
                  {t(
                    '统计所选区间内各用户消耗金额、请求数与 Token（订阅 / 余额直出）',
                  )}
                </p>
              </div>
              <Space wrap>
                {myRank > 0 && (
                  <Tag color='orange'>
                    {t('我的排名')} #{myRank}
                  </Tag>
                )}
                <Input
                  size='small'
                  prefix={<Search size={13} />}
                  placeholder={t('搜用户名 / ID')}
                  value={rankKeyword}
                  onChange={setRankKeyword}
                  showClear
                  style={{ width: 160 }}
                />
                <Select
                  value={sort}
                  onChange={setSort}
                  optionList={SORT_OPTIONS}
                  style={{ width: 112 }}
                  size='small'
                />
                <Button
                  icon={<IconRefresh />}
                  onClick={() => loadOverview(true)}
                  loading={loading}
                  size='small'
                >
                  {t('刷新')}
                </Button>
              </Space>
            </div>
            <Table
              dataSource={sortedRows}
              columns={columns}
              rowKey='user_id'
              loading={loading}
              pagination={false}
              size='small'
              rowClassName={(record) => (record.is_self ? 'ops-rank-self' : '')}
            />
          </article>
        ) : overview ? (
          <>
            <section className='metrics-grid'>
              {[
                {
                  key: 'income',
                  label: t('到账合计'),
                  value: formatMoney(income),
                  icon: <Wallet size={18} />,
                  color: 'green',
                  deltaValue: income,
                  deltaOld: prevIncome,
                  meta: [
                    `${t('充值')} ${formatMoney(revenue.topup_amount)}`,
                    `${t('订阅')} ${formatMoney(revenue.subscription_amount)}`,
                    avgTopup > 0
                      ? `${t('均单')} ${formatMoney(avgTopup)}`
                      : null,
                  ].filter(Boolean),
                },
                {
                  key: 'consume',
                  label: t('总消耗金额'),
                  value: renderMoney(consume.quota),
                  icon: <Flame size={18} />,
                  color: 'blue',
                  deltaValue: consumeYuan,
                  deltaOld: prevConsumeYuan,
                  meta: [
                    `${t('订阅')} ${percentText(consume.subscription_quota, consume.quota)}`,
                    `${t('余额')} ${percentText(consume.wallet_quota, consume.quota)}`,
                    burnRatio != null
                      ? `${t('消耗/到账')} ${(burnRatio * 100).toFixed(0)}%`
                      : null,
                  ].filter(Boolean),
                },
                {
                  key: 'cost',
                  label: t('成本支出'),
                  value: formatMoney(periodCostTotal),
                  icon: <TrendingDown size={18} />,
                  color: 'rose',
                  deltaValue: periodCostTotal,
                  deltaOld: prevCostTotal,
                  invertColor: true,
                  highlightMeta: `${t('结余')} ${netBalance >= 0 ? '+' : '−'}${formatMoney(Math.abs(netBalance))}`,
                  highlightTone: netBalance >= 0 ? 'ok' : 'down',
                  meta: [`${t('本期')} ${periodCostItems.length} ${t('笔')}`],
                  onClick: () => setMainTab('costs'),
                },
                {
                  key: 'users',
                  label: t('活跃用户'),
                  value: users.toLocaleString(),
                  icon: <Users size={18} />,
                  color: 'purple',
                  deltaValue: users,
                  deltaOld: Number(previous?.users || 0),
                  meta: [
                    `${t('付费订单')} ${paidCount} ${t('笔')}`,
                    successRate !== '—'
                      ? `${t('支付成功率')} ${successRate}`
                      : `${t('付费')} ${Number(revenue.payer_count || 0)} ${t('人')}`,
                  ],
                },
              ].map((item) => (
                <article
                  className={`card metric${item.onClick ? ' is-clickable' : ''}`}
                  key={item.key}
                  onClick={item.onClick}
                  title={item.onClick ? t('点击进入成本账本') : undefined}
                >
                  <div className='metric-top'>
                    <span className={`metric-icon ${item.color}`}>
                      {item.icon}
                    </span>
                    <div className='metric-body'>
                      <p className='metric-label'>{item.label}</p>
                      <div className='metric-value-row'>
                        <div className='metric-value num'>{item.value}</div>
                        <MetricDelta
                          value={item.deltaValue}
                          oldValue={item.deltaOld}
                          label={t(compareLabel)}
                          invertColor={item.invertColor}
                        />
                      </div>
                    </div>
                  </div>
                  <div className='metric-meta num'>
                    {item.highlightMeta ? (
                      <span className={`tone-${item.highlightTone}`}>
                        {item.highlightMeta}
                      </span>
                    ) : null}
                    {item.meta.map((text, idx) => (
                      <span key={idx}>{text}</span>
                    ))}
                  </div>
                </article>
              ))}
            </section>

            <section className='overview-main-grid'>
              <article className='card panel trend-panel'>
                <div className='panel-head'>
                  <div>
                    <h2 className='panel-title'>
                      {chartMode === 'trend'
                        ? t('收支与消耗趋势')
                        : t('付费订单趋势')}
                    </h2>
                    <p className='panel-sub'>
                      {chartMode === 'trend'
                        ? trendDays.length <= 1
                          ? t('单日计费消耗与实际到账对比')
                          : t('同区间对比计费消耗金额与实际到账金额')
                        : t('按日统计支付成功的充值与订阅订单数')}
                    </p>
                  </div>
                  <div className='panel-head-right'>
                    {chartMode === 'trend' ? (
                      <div className='legend'>
                        <span>
                          <i className='line-dot' />
                          {t('消耗')}
                        </span>
                        <span>
                          <i
                            className='line-dot'
                            style={{ background: '#0cb58a' }}
                          />
                          {t('到账')}
                        </span>
                      </div>
                    ) : (
                      <div className='legend'>
                        <span>
                          <i
                            className='line-dot'
                            style={{ background: '#9b79ef' }}
                          />
                          {t('付费订单')}
                        </span>
                      </div>
                    )}
                    <div className='mini-switch'>
                      <button
                        type='button'
                        className={chartMode === 'trend' ? 'active' : ''}
                        onClick={() => setChartMode('trend')}
                      >
                        {t('收支')}
                      </button>
                      <button
                        type='button'
                        className={chartMode === 'orders' ? 'active' : ''}
                        onClick={() => setChartMode('orders')}
                      >
                        {t('订单')}
                      </button>
                    </div>
                  </div>
                </div>
                <div className='chart-shell'>
                  <div className='chart-inner'>
                    {chartMode === 'trend' ? (
                      hasConsumeTrend ? (
                        <VChart
                          key={`consume-${start}-${end}-${trendDays.length}`}
                          spec={consumeLine}
                          option={CHART_OPTION}
                        />
                      ) : (
                        <div className='empty-state'>
                          {t('该时段暂无消耗趋势')}
                        </div>
                      )
                    ) : hasOrders ? (
                      <VChart
                        key={`orders-${start}-${end}`}
                        spec={orderBars}
                        option={CHART_OPTION}
                      />
                    ) : (
                      <div className='empty-state'>
                        {t('该时段暂无付费订单')}
                      </div>
                    )}
                  </div>
                </div>
              </article>

              <CostCard
                items={costItems}
                start={start}
                end={end}
                formatMoney={formatMoney}
                onChanged={loadCosts}
                onOpenLedger={() => setMainTab('costs')}
              />
            </section>

            <section className='overview-bottom-grid'>
              <article className='card bottom-card orders-card'>
                <div className='panel-head'>
                  <div className='orders-head-left'>
                    <h2 className='panel-title'>{t('最近订单')}</h2>
                    <span className='ratio-pill num'>
                      {t('共')} {Number(revenue.order_total || 0)} {t('笔')}
                    </span>
                    {paidCount > 0 ? (
                      <span className='ratio-pill ok num'>
                        {t('已支付')} {paidCount}
                      </span>
                    ) : null}
                    {Number(revenue.pending || 0) > 0 ? (
                      <span className='ratio-pill warn num'>
                        {t('待支付')} {revenue.pending}
                      </span>
                    ) : null}
                  </div>
                  <Button size='small' onClick={() => setOfflineOpen(true)}>
                    + {t('记线下充值')}
                  </Button>
                </div>
                <div className='ops-table-scroll'>
                  {(revenue.orders || []).length ? (
                    <table className='order-table'>
                      <thead>
                        <tr>
                          <th>{t('用户')}</th>
                          <th>{t('订单号')}</th>
                          <th>{t('类型')}</th>
                          <th>{t('渠道')}</th>
                          <th style={{ textAlign: 'right' }}>{t('金额')}</th>
                          <th style={{ textAlign: 'center' }}>{t('状态')}</th>
                          <th style={{ textAlign: 'right' }}>{t('时间')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(revenue.orders || []).slice(0, 10).map((item) => {
                          const st = orderStatus(item.status);
                          return (
                            <tr key={item.trade_no}>
                              <td className='order-user' title={item.username}>
                                {item.username}
                              </td>
                              <td className='order-no-cell'>
                                <button
                                  type='button'
                                  className='ops-copy-btn num'
                                  title={`${t('点击复制')} ${item.trade_no}`}
                                  onClick={() => copyTradeNo(item.trade_no)}
                                >
                                  <span>{item.trade_no}</span>
                                  <Copy size={11} />
                                </button>
                              </td>
                              <td>{item.type}</td>
                              <td className='muted-cell'>
                                {item.channel || '—'}
                              </td>
                              <td className='amount-cell num'>
                                {formatMoney(item.money)}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <span className={`status ${st.cls}`}>
                                  {st.text}
                                </span>
                              </td>
                              <td className='num'>
                                {formatClock(item.create_time)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <div className='empty-state'>{t('当前区间暂无订单')}</div>
                  )}
                </div>
              </article>

              <article className='card bottom-card highlight-card'>
                <div className='panel-head'>
                  <div className='orders-head-left'>
                    <h2 className='panel-title'>
                      {rightBottomTab === 'users'
                        ? t('消耗大户 TOP')
                        : t('支付渠道分布')}
                    </h2>
                  </div>
                  <div className='panel-head-right'>
                    <div className='mini-switch'>
                      <button
                        type='button'
                        className={rightBottomTab === 'users' ? 'active' : ''}
                        onClick={() => setRightBottomTab('users')}
                      >
                        {t('大户')}
                      </button>
                      <button
                        type='button'
                        className={
                          rightBottomTab === 'channels' ? 'active' : ''
                        }
                        onClick={() => setRightBottomTab('channels')}
                      >
                        {t('渠道')}
                      </button>
                    </div>
                    {rightBottomTab === 'users' ? (
                      <button
                        type='button'
                        className='ops-text-button ghost'
                        onClick={() => setMainTab('ranking')}
                      >
                        {t('全部 →')}
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className='ops-table-scroll'>
                  {rightBottomTab === 'users' ? (
                    topUsers.length ? (
                      <div className='top-user-list'>
                        {topUsers.map((u, idx) => {
                          const totalQ =
                            Number(u.total_quota || 0) ||
                            Number(u.subscription_quota || 0) +
                              Number(u.wallet_quota || 0);
                          const pct = topUserMaxQuota
                            ? Math.max(4, (totalQ / topUserMaxQuota) * 100)
                            : 0;
                          return (
                            <div
                              className='top-user-row'
                              key={u.user_id || idx}
                            >
                              <span className={`rank rank-${idx + 1}`}>
                                {idx + 1}
                              </span>
                              <div className='top-user-info'>
                                <div className='top-user-line'>
                                  <strong title={u.username}>
                                    {u.username}
                                  </strong>
                                  <span className='muted-cell num'>
                                    {Number(
                                      u.request_count || 0,
                                    ).toLocaleString()}{' '}
                                    {t('次')}
                                  </span>
                                  <strong className='top-user-money num'>
                                    {renderMoney(totalQ)}
                                  </strong>
                                </div>
                                <div className='mini-bar'>
                                  <i style={{ width: `${pct}%` }} />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className='empty-state'>
                        {t('当前区间暂无用户消耗')}
                      </div>
                    )
                  ) : (revenue.channels || []).length ? (
                    <div className='top-user-list'>
                      {(revenue.channels || []).map((ch) => {
                        const pct = channelTotal
                          ? Math.max(
                              4,
                              (Number(ch.value || 0) / channelTotal) * 100,
                            )
                          : 0;
                        return (
                          <div className='top-user-row' key={ch.name}>
                            <i
                              className='dot'
                              style={{ background: ch.color, marginTop: 0 }}
                            />
                            <div className='top-user-info'>
                              <div className='top-user-line'>
                                <strong>{ch.name}</strong>
                                <span className='muted-cell num'>
                                  {ch.count} {t('笔')} ·{' '}
                                  {percentText(ch.value, channelTotal)}
                                </span>
                                <strong className='top-user-money num'>
                                  {formatMoney(ch.value)}
                                </strong>
                              </div>
                              <div className='mini-bar'>
                                <i
                                  style={{
                                    width: `${pct}%`,
                                    background: ch.color,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className='empty-state'>
                      {t('当前区间暂无到账渠道数据')}
                    </div>
                  )}
                </div>
              </article>
            </section>

            <footer className='main-footer'>
              <span>
                {t(
                  '到账仅含已支付订单；消耗为计费额度。成本需手工记账，结余为到账减支出。',
                )}
              </span>
              <span className='num'>
                {t('数据截至')} {formatDotDate(end)}
              </span>
            </footer>
          </>
        ) : loading ? (
          <div className='ops-skeleton-grid'>
            {Array.from({ length: 4 }).map((_, i) => (
              <div className='card ops-skeleton-card' key={i} />
            ))}
          </div>
        ) : (
          <div className='page-body-placeholder' />
        )}
      </div>

      <OfflineTopupModal
        visible={offlineOpen}
        onCancel={() => setOfflineOpen(false)}
        onSuccess={() => {
          setOfflineOpen(false);
          loadOverview(true);
        }}
        t={t}
      />
    </div>
  );
};

export default DailyRanking;
