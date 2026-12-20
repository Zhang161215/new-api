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

import React, { useContext, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@douyinfe/semi-ui';
import {
  Box,
  Calendar,
  CircleDollarSign,
  FileText,
  Gauge,
  Globe,
  User,
  X,
} from 'lucide-react';
import { isAdmin, renderQuota } from '../../helpers';
import {
  cacheHitRate,
  formatInt,
  formatRate,
  formatTokens,
  summarize,
} from '../../helpers/dashboardStats';
import { StatusContext } from '../../context/Status';
import { useActualTheme } from '../../context/Theme';
import { useIsMobile } from '../../hooks/common/useIsMobile';

import RangeBar from './RangeBar';
import UsageTab, { TOKEN_RULE_TEXT } from './UsageTab';
import { HeroKpiStrip } from './parts';
import { ensureVChartTheme } from './vizTheme';

import { useDashboardQuery } from '../../hooks/dashboard/useDashboardQuery';

const pad2 = (n) => String(n).padStart(2, '0');
function formatDateOnly(ts) {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// 统一单页数据看板：
// 顶部 4 列 KPI 条 + 极简筛选栏 + 2×2 分布/趋势 Bento（模型分布 / 分组使用分布 / 用户排行或令牌分布 / Token 使用趋势）。
const Dashboard = () => {
  const { t } = useTranslation();
  const [statusState] = useContext(StatusContext);
  const theme = useActualTheme();
  const isMobile = useIsMobile();
  const isAdminUser = isAdmin();

  const dash = useDashboardQuery({ isAdminUser, enabled: true });

  useEffect(() => {
    ensureVChartTheme();
  }, []);

  // 本站：缓存命中率管理员始终可见，普通用户看后台「日志设置」开关（默认不显示）
  const showCacheHitRate =
    isAdminUser || statusState?.status?.log_show_cache_hit_rate === true;

  const totals = useMemo(
    () => summarize(dash.quotaData, dash.groupRatios),
    [dash.quotaData, dash.groupRatios],
  );
  const hit = cacheHitRate(totals);
  const hasDiscount = totals.stdQuota > totals.quota * 1.01;
  const cacheTotal = totals.readIn + totals.writeIn;

  const heroItems = [
    {
      key: 'requests',
      icon: <FileText size={16} />,
      label: t('总请求数'),
      value: formatInt(totals.count),
      sub: `${t('所选范围内')} · RPM ${formatRate(totals.count / dash.rangeMinutes)}`,
    },
    {
      key: 'tokens',
      icon: <Box size={16} />,
      label: t('总 Token'),
      value: formatTokens(totals.total),
      sub: `${t('输入')}: ${formatTokens(totals.uncached)}  ${t('输出')}: ${formatTokens(totals.output)}  ${t('缓存')}: ${formatTokens(cacheTotal)}`,
      help: t(TOKEN_RULE_TEXT),
    },
    {
      key: 'spend',
      icon: <CircleDollarSign size={16} />,
      label: t('总消费'),
      value: renderQuota(totals.quota, 4),
      isSpend: true,
      sub: hasDiscount ? (
        <Tooltip content={t('按当前分组倍率反推的 1x 官价参考')}>
          <span className='cursor-help'>
            {t('标准')}{' '}
            <span className='dash-strike'>
              {renderQuota(totals.stdQuota, 4)}
            </span>
          </span>
        </Tooltip>
      ) : (
        `${t('平均每次')} ${totals.count > 0 ? renderQuota(totals.quota / totals.count, 4) : '-'}`
      ),
    },
    showCacheHitRate
      ? {
          key: 'hitRate',
          icon: <Gauge size={16} />,
          label: t('缓存命中率'),
          value: hit === null ? '-' : `${(hit * 100).toFixed(1)}%`,
          sub: `${t('缓存读取')} ${formatTokens(totals.readIn)} · ${totals.modelCount} ${t('模型')}`,
          help: t('命中率 = 缓存读取 / 输入'),
        }
      : {
          key: 'avgTokens',
          icon: <Gauge size={16} />,
          label: t('平均每次 Token'),
          value:
            totals.count > 0 ? formatTokens(totals.total / totals.count) : '-',
          sub: `${t('涉及模型')} ${totals.modelCount} · ${t('缓存读取')} ${formatTokens(totals.readIn)}`,
        },
  ];

  const dateSpanLabel = `${formatDateOnly(dash.query.start)} / ${formatDateOnly(dash.query.end)}`;
  const activeUsername = dash.query.username || '';

  return (
    <div className='dash-page'>
      {/* Compact Header matching Reference Style */}
      <header className='dash-header'>
        <div className='dash-header-left'>
          <div className='dash-title-row'>
            <h1 className='dash-title'>{t('数据看板')}</h1>
            <span className='dash-date-badge'>
              <Calendar size={13} />
              <span>{dateSpanLabel}</span>
            </span>
          </div>
        </div>
        <div className='dash-header-nav'>
          {isAdminUser ? (
            <span
              className={`dash-scope-chip ${activeUsername ? 'is-user' : ''}`}
            >
              {activeUsername ? <User size={12} /> : <Globe size={12} />}
              <span>
                {activeUsername
                  ? `${t('用户')}：${activeUsername}`
                  : t('全站数据')}
              </span>
              {activeUsername ? (
                <button
                  type='button'
                  className='dash-scope-clear'
                  aria-label={t('清除用户筛选')}
                  onClick={() =>
                    dash.applyCustom({ username: '', preset: dash.query.preset })
                  }
                >
                  <X size={11} />
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
      </header>

      {/* Top Unified 4-Column KPI Summary Strip */}
      <HeroKpiStrip items={heroItems} loading={dash.loading && !dash.loaded} />

      {/* Minimal Reference-Style Filter Bar */}
      <RangeBar
        query={dash.query}
        isAdminUser={isAdminUser}
        loading={dash.loading || dash.sideLoading}
        onPreset={dash.applyPreset}
        onCustom={dash.applyCustom}
        onRefresh={dash.refresh}
        isMobile={isMobile}
        t={t}
      />

      {/* Unified 2x2 Bento Distribution & Trend Grid */}
      <UsageTab
        showCacheHitRate={showCacheHitRate}
        isAdminUser={isAdminUser}
        activeUsername={activeUsername}
        data={dash.quotaData}
        tokenData={dash.tokenData}
        userData={dash.userData}
        groupRatios={dash.groupRatios}
        buckets={dash.buckets}
        granularity={dash.query.granularity}
        loading={dash.loading}
        loaded={dash.loaded}
        sideLoading={dash.sideLoading}
        theme={theme}
        onSelectUser={(username) =>
          dash.applyCustom({ username, preset: dash.query.preset })
        }
        onClearUser={() =>
          dash.applyCustom({ username: '', preset: dash.query.preset })
        }
        t={t}
      />
    </div>
  );
};

export default Dashboard;
