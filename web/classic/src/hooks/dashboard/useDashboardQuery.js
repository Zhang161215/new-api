/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API, showError } from '../../helpers';
import { buildBuckets, last24hStart } from '../../helpers/dashboardStats';

const PRESET_KEY = 'dashboard_range_preset';
const LEGACY_GRANULARITY_KEY = 'data_export_default_time';

export const RANGE_PRESETS = [
  { key: 'today', label: '今天', granularity: 'hour' },
  { key: '24h', label: '近 24 小时', granularity: 'hour' },
  { key: '7d', label: '近 7 天', granularity: 'day' },
  { key: '30d', label: '近 30 天', granularity: 'day' },
];

// 缓存当前分组倍率，用于计算参考「标准」1x 官价，避免切换视图重复拉取
let cachedGroupRatios = null;
let groupRatiosPromise = null;
function fetchGroupRatios() {
  if (cachedGroupRatios) return Promise.resolve(cachedGroupRatios);
  if (groupRatiosPromise) return groupRatiosPromise;
  groupRatiosPromise = API.get('/api/user/self/groups')
    .then((res) => {
      const raw = res?.data?.success ? res.data.data || {} : {};
      const ratios = {};
      Object.entries(raw).forEach(([grp, info]) => {
        // 特价只影响现在的请求，历史用量按原倍率还原
        const r = Number(info?.base_ratio ?? info?.ratio);
        if (Number.isFinite(r) && r > 0) ratios[grp] = r;
      });
      cachedGroupRatios = ratios;
      return ratios;
    })
    .catch(() => ({}))
    .finally(() => {
      groupRatiosPromise = null;
    });
  return groupRatiosPromise;
}

function initialPreset() {
  const saved = localStorage.getItem(PRESET_KEY);
  if (RANGE_PRESETS.some((p) => p.key === saved)) return saved;
  const legacy = localStorage.getItem(LEGACY_GRANULARITY_KEY);
  if (legacy === 'day') return '7d';
  if (legacy === 'week') return '30d';
  return '24h';
}

export function presetRange(key) {
  const now = Math.floor(Date.now() / 1000);
  const preset =
    RANGE_PRESETS.find((p) => p.key === key) ||
    RANGE_PRESETS.find((p) => p.key === '24h');
  if (preset.key === '24h') {
    return {
      preset: preset.key,
      start: last24hStart(now),
      end: now,
      granularity: 'hour',
    };
  }
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  day.setDate(
    day.getDate() - ({ today: 0, '7d': 6, '30d': 29 }[preset.key] ?? 0),
  );
  const start = Math.floor(day.getTime() / 1000);
  return {
    preset: preset.key,
    start,
    end: now,
    granularity: preset.granularity,
  };
}

// 看板数据：
// - 普通用户：并行加载 /api/data/self + /api/data/tokens/self（令牌分布）
// - 管理员全站：并行加载 /api/data/ + /api/data/users（用户使用排行）
// - 管理员筛选单用户：并行加载 /api/data/?username=... + /api/data/tokens?username=...（该用户令牌分布）
export function useDashboardQuery({ isAdminUser, enabled = true }) {
  const [query, setQuery] = useState(() => ({
    ...presetRange(initialPreset()),
    username: '',
  }));
  const [quotaData, setQuotaData] = useState([]);
  const [tokenData, setTokenData] = useState([]);
  const [userData, setUserData] = useState([]);
  const [groupRatios, setGroupRatios] = useState(() => cachedGroupRatios || {});
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sideLoading, setSideLoading] = useState(false);
  const seq = useRef(0);
  const lastQueryKeyRef = useRef('');

  useEffect(() => {
    let alive = true;
    fetchGroupRatios().then((r) => alive && setGroupRatios(r));
    return () => {
      alive = false;
    };
  }, []);

  const rangeParams = (q) => {
    const end = q.preset === 'custom' ? q.end : q.end + 3600;
    return `start_timestamp=${q.start}&end_timestamp=${end}`;
  };

  const load = useCallback(
    async (q) => {
      const id = ++seq.current;
      setLoading(true);
      setSideLoading(true);
      try {
        const params = rangeParams(q);
        const mainUrl = isAdminUser
          ? `/api/data/?username=${encodeURIComponent(q.username || '')}&${params}`
          : `/api/data/self?${params}`;
        const fetchUsersRank = isAdminUser && !q.username;
        const sideUrl = fetchUsersRank
          ? `/api/data/users?${params}`
          : isAdminUser
            ? `/api/data/tokens?username=${encodeURIComponent(q.username || '')}&${params}`
            : `/api/data/tokens/self?${params}`;

        const [mainRes, sideRes] = await Promise.all([
          API.get(mainUrl),
          API.get(sideUrl).catch(() => null),
        ]);
        if (id !== seq.current) return;

        const { success, message, data } = mainRes.data;
        if (success) {
          setQuotaData(Array.isArray(data) ? data : []);
        } else {
          showError(message);
        }

        const sideList =
          sideRes?.data?.success && Array.isArray(sideRes.data.data)
            ? sideRes.data.data
            : [];
        if (fetchUsersRank) {
          setUserData(sideList);
          setTokenData([]);
        } else {
          setTokenData(sideList);
        }
      } catch (err) {
        if (id === seq.current) showError(err?.message || String(err));
      } finally {
        if (id === seq.current) {
          setLoading(false);
          setSideLoading(false);
          setLoaded(true);
        }
      }
    },
    [isAdminUser],
  );

  useEffect(() => {
    if (!enabled) return;
    const key = `${isAdminUser ? 'a' : 'u'}|${query.start}|${query.end}|${query.preset}|${query.username || ''}|${query.refreshTick || 0}`;
    if (lastQueryKeyRef.current === key) return;
    lastQueryKeyRef.current = key;
    load(query);
  }, [enabled, isAdminUser, query, load]);

  const applyPreset = useCallback((key) => {
    localStorage.setItem(PRESET_KEY, key);
    setQuery((q) => ({ ...presetRange(key), username: q.username }));
  }, []);

  const applyCustom = useCallback((next) => {
    setQuery((q) => ({ ...q, ...next, preset: next.preset || 'custom' }));
  }, []);

  const refresh = useCallback(() => {
    setQuery((q) =>
      q.preset === 'custom'
        ? { ...q, refreshTick: (q.refreshTick || 0) + 1 }
        : {
            ...presetRange(q.preset),
            granularity: q.granularity,
            username: q.username,
            refreshTick: (q.refreshTick || 0) + 1,
          },
    );
  }, []);

  const buckets = useMemo(
    () => buildBuckets(query.start, query.end, query.granularity),
    [query.start, query.end, query.granularity],
  );

  const rangeMinutes = useMemo(() => {
    const now = Math.floor(Date.now() / 1000);
    return Math.max(1, (Math.min(query.end, now) - query.start) / 60);
  }, [query.start, query.end]);

  return {
    query,
    quotaData,
    tokenData,
    userData,
    groupRatios,
    loading,
    loaded,
    sideLoading,
    buckets,
    rangeMinutes,
    applyPreset,
    applyCustom,
    refresh,
  };
}
