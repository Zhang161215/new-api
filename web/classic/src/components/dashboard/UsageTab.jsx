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

import React, { useMemo, useState } from 'react';
import { Tag } from '@douyinfe/semi-ui';
import { VChart } from '@visactor/react-vchart';
import { ArrowLeft } from 'lucide-react';
import { renderQuota } from '../../helpers';
import {
  byGroup,
  byModel,
  byToken,
  byUser,
  formatInt,
  formatPercent,
  formatTokens,
  summarize,
  timeSeries,
} from '../../helpers/dashboardStats';
import { ChartEmpty, DistributionCard, SegmentedTabs } from './parts';
import {
  CHART_OPTION,
  adaptiveBarMaxWidth,
  quietAxes,
  seriesColors,
  surfaceColor,
  verticalBarGradient,
} from './vizTheme';

export const TOKEN_RULE_TEXT =
  'Token 口径：输入 = 非缓存输入 + 缓存读取 + 缓存创建，总 Token = 输入 + 输出。各家协议对缓存的计法不同（Claude 的输入不含缓存，OpenAI / Gemini 含缓存），看板统一换算成这一口径。';

const DONUT_PALETTE = {
  light: [
    '#2563eb',
    '#15803d',
    '#a16207',
    '#b91c1c',
    '#1e293b',
    '#0284c7',
    '#7c3aed',
    '#0d9488',
    '#db2777',
    '#64748b',
  ],
  dark: [
    '#3b82f6',
    '#22c55e',
    '#eab308',
    '#ef4444',
    '#94a3b8',
    '#38bdf8',
    '#a78bfa',
    '#2dd4bf',
    '#f472b6',
    '#64748b',
  ],
};

function paletteAt(idx, theme) {
  const list = DONUT_PALETTE[theme === 'dark' ? 'dark' : 'light'];
  return list[idx % list.length];
}

function formatCompactQuota(q) {
  if (!(q > 0)) return '$0.00';
  const usd = q / 500000;
  if (usd < 0.01) return renderQuota(q, 4);
  if (usd < 1) return renderQuota(q, 3);
  return renderQuota(q, 2);
}

export default function UsageTab({
  showCacheHitRate = true,
  isAdminUser = false,
  activeUsername = '',
  data,
  tokenData = [],
  userData = [],
  groupRatios = {},
  buckets,
  granularity,
  loading,
  loaded,
  sideLoading = false,
  theme,
  onSelectUser,
  onClearUser,
  t,
}) {
  const [modelMode, setModelMode] = useState('token');
  const [groupMode, setGroupMode] = useState('token');
  const [thirdMode, setThirdMode] = useState('token');
  const [trendMode, setTrendMode] = useState('tokens');

  const emptyGroupLabel = t('未记录分组');
  const emptyTokenLabel = t('未记录令牌');

  // 管理员全站视角：左下卡片显示「用户使用排行」（点击某用户可下钻看其令牌分布）；
  // 普通用户或管理员筛选单个用户时：左下卡片显示「令牌分布」
  const showUserRankCard = isAdminUser && !activeUsername;

  const totals = useMemo(
    () => summarize(data, groupRatios),
    [data, groupRatios],
  );
  const series = useMemo(
    () => timeSeries(data, buckets, granularity),
    [data, buckets, granularity],
  );
  const models = useMemo(
    () => byModel(data, groupRatios),
    [data, groupRatios],
  );
  const groups = useMemo(
    () => byGroup(data, emptyGroupLabel, groupRatios),
    [data, emptyGroupLabel, groupRatios],
  );
  const tokens = useMemo(
    () => byToken(tokenData, emptyTokenLabel, groupRatios),
    [tokenData, emptyTokenLabel, groupRatios],
  );
  const users = useMemo(() => byUser(userData), [userData]);

  // 当存在分组折扣倍率（标准 1x 参考价明显大于实际消耗）时展示「标准」列，否则展示「占比」
  const hasStandardCol = totals.stdQuota > totals.quota * 1.01;
  const isDark = theme === 'dark';

  const modelRows = useMemo(
    () =>
      models.map((m, i) => ({
        key: m.model,
        label: m.model,
        count: m.count,
        total: m.total,
        quota: m.quota,
        stdQuota: m.stdQuota,
        color: paletteAt(i, theme),
      })),
    [models, theme],
  );

  const groupRows = useMemo(
    () =>
      groups.map((g, i) => ({
        key: g.group,
        label: g.group,
        count: g.count,
        total: g.total,
        quota: g.quota,
        stdQuota: g.stdQuota,
        color: g.unrecorded
          ? isDark
            ? '#525866'
            : '#cbd5e1'
          : paletteAt(i, theme),
      })),
    [groups, theme, isDark],
  );

  const userRows = useMemo(
    () =>
      users.map((u, i) => ({
        key: u.user,
        label: u.user,
        tooltip: `${u.user} · ${t('点击查看该用户用量与令牌分布')}`,
        count: u.count,
        total: u.total,
        quota: u.quota,
        stdQuota: u.quota,
        color: paletteAt(i, theme),
      })),
    [users, theme, t],
  );

  const tokenRows = useMemo(
    () =>
      tokens.map((tok, i) => ({
        key: tok.key,
        label: tok.tokenName,
        tooltip: tok.tokenName,
        badge: tok.deleted ? (
          <Tag size='small' color='grey' className='shrink-0'>
            {t('已删')}
          </Tag>
        ) : null,
        count: tok.count,
        total: tok.total,
        quota: tok.quota,
        stdQuota: tok.stdQuota,
        color: tok.unrecorded
          ? isDark
            ? '#525866'
            : '#cbd5e1'
          : paletteAt(i, theme),
      })),
    [tokens, theme, isDark, t],
  );

  // 右下角「Token 使用趋势」双轴组合图（输入/输出/缓存创建/缓存读取 折线面积 + 虚线缓存命中率右轴）
  const tokenTrendSpec = useMemo(() => {
    const labelIn = t('输入');
    const labelOut = t('输出');
    const labelCacheWrite = t('缓存创建');
    const labelCacheRead = t('缓存读取');
    const labelHitRate = t('缓存命中率');

    const metricColors = isDark
      ? {
          [labelIn]: '#3b82f6',
          [labelOut]: '#22c55e',
          [labelCacheWrite]: '#f59e0b',
          [labelCacheRead]: '#a78bfa',
          [labelHitRate]: '#e2e8f0',
        }
      : {
          [labelIn]: '#3b82f6',
          [labelOut]: '#10b981',
          [labelCacheWrite]: '#f59e0b',
          [labelCacheRead]: '#8b5cf6',
          [labelHitRate]: '#1e293b',
        };

    const tokenSeriesValues = [];
    const hitSeriesValues = [];
    series.forEach((r) => {
      tokenSeriesValues.push(
        { label: r.label, metric: labelIn, value: r.uncached },
        { label: r.label, metric: labelOut, value: r.output },
        { label: r.label, metric: labelCacheWrite, value: r.writeIn },
        { label: r.label, metric: labelCacheRead, value: r.readIn },
      );
      const rate =
        r.input > 0 ? Number(((r.readIn / r.input) * 100).toFixed(1)) : 0;
      hitSeriesValues.push({
        label: r.label,
        metric: labelHitRate,
        hitPct: rate,
      });
    });

    const showPoints = series.length <= 28;
    const surf = surfaceColor(theme);
    const domain = showCacheHitRate
      ? [labelIn, labelOut, labelCacheWrite, labelCacheRead, labelHitRate]
      : [labelIn, labelOut, labelCacheWrite, labelCacheRead];

    const seriesList = [
      {
        type: 'area',
        id: 'tokenAreas',
        dataId: 'tokenData',
        xField: 'label',
        yField: 'value',
        seriesField: 'metric',
        stack: false,
        line: {
          style: {
            lineWidth: 1.8,
            curveType: 'monotone',
          },
        },
        area: {
          style: {
            fillOpacity: 0.14,
            curveType: 'monotone',
          },
        },
        point: {
          visible: showPoints,
          style: {
            size: 3.5,
            fill: surf,
            lineWidth: 1.5,
          },
        },
      },
    ];

    const axesList = [
      {
        orient: 'left',
        seriesId: ['tokenAreas'],
        label: {
          style: { fontSize: 11 },
          formatMethod: (v) => formatTokens(v),
        },
        grid: {
          style: { lineDash: [3, 3], lineWidth: 1, strokeOpacity: 0.6 },
        },
        domainLine: { visible: false },
        tick: { visible: false },
      },
      {
        orient: 'bottom',
        label: {
          autoHide: true,
          autoRotate: false,
          style: { fontSize: 10.5 },
        },
        domainLine: { visible: false },
        tick: { visible: false },
      },
    ];

    const dataList = [{ id: 'tokenData', values: tokenSeriesValues }];

    if (showCacheHitRate) {
      dataList.push({ id: 'hitData', values: hitSeriesValues });
      seriesList.push({
        type: 'line',
        id: 'hitRateLine',
        dataId: 'hitData',
        xField: 'label',
        yField: 'hitPct',
        seriesField: 'metric',
        line: {
          style: {
            lineWidth: 1.8,
            lineDash: [4, 4],
            curveType: 'monotone',
          },
        },
        point: {
          visible: series.length <= 36,
          style: {
            size: 4,
            fill: metricColors[labelHitRate],
            stroke: surf,
            lineWidth: 1.2,
          },
        },
      });
      axesList.push({
        orient: 'right',
        seriesId: ['hitRateLine'],
        min: 0,
        max: 100,
        label: {
          style: { fontSize: 11 },
          formatMethod: (v) => `${v}%`,
        },
        grid: { visible: false },
        domainLine: { visible: false },
        tick: { visible: false },
      });
    }

    return {
      type: 'common',
      data: dataList,
      series: seriesList,
      axes: axesList,
      color: {
        type: 'ordinal',
        domain,
        range: domain.map((k) => metricColors[k]),
      },
      legends: {
        visible: true,
        orient: 'top',
        position: 'middle',
        padding: { bottom: 6 },
        item: {
          label: { style: { fontSize: 11.5 } },
        },
      },
      tooltip: {
        dimension: {
          updateContent: (items) =>
            items.map((item) => {
              const raw = Number(item.value) || 0;
              if (item.key === labelHitRate) {
                return { ...item, value: `${raw.toFixed(1)}%` };
              }
              return { ...item, value: formatTokens(raw) };
            }),
        },
        mark: {
          content: [
            {
              key: (d) => d.metric,
              value: (d) =>
                d.metric === labelHitRate
                  ? `${Number(d.hitPct || 0).toFixed(1)}%`
                  : formatTokens(d.value),
            },
          ],
        },
      },
      crosshair: {
        xField: { visible: true },
      },
      background: 'transparent',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, theme, showCacheHitRate]);

  // 切换为「消费趋势」时的渐变柱状图
  const spendTrendSpec = useMemo(() => {
    const color = seriesColors(theme)[0];
    return {
      type: 'bar',
      data: [{ id: 'd', values: series }],
      xField: 'label',
      yField: 'quota',
      barMaxWidth: adaptiveBarMaxWidth(series.length),
      bar: {
        style: {
          fill: verticalBarGradient(color, 0.7),
          cornerRadius: [5, 5, 0, 0],
        },
      },
      axes: quietAxes((v) => renderQuota(v, 2)),
      legends: { visible: false },
      tooltip: {
        mark: {
          title: { value: (d) => d.label },
          content: [
            { key: t('消耗额度'), value: (d) => renderQuota(d.quota, 4) },
            { key: t('请求次数'), value: (d) => formatInt(d.count) },
            { key: t('总 Token'), value: (d) => formatTokens(d.total) },
          ],
        },
        dimension: {
          title: { value: (d) => d.label },
          content: [
            { key: t('消耗额度'), value: (d) => renderQuota(d.quota, 4) },
            { key: t('请求次数'), value: (d) => formatInt(d.count) },
            { key: t('总 Token'), value: (d) => formatTokens(d.total) },
          ],
        },
      },
      crosshair: {
        xField: {
          visible: true,
          line: { type: 'rect', style: { fillOpacity: 0.06 } },
        },
      },
      background: 'transparent',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, theme]);

  const hasData = totals.count > 0 || totals.quota > 0;

  return (
    <div className='dash-bento-grid'>
      {/* 1. 左上：模型分布 */}
      <DistributionCard
        title={t('模型分布')}
        nameColTitle={t('模型')}
        rows={modelRows}
        mode={modelMode}
        onModeChange={setModelMode}
        showStandard={hasStandardCol}
        emptyText={t('所选时间内没有调用')}
        loading={loading && !loaded}
        dimmed={loading && loaded}
        formatCount={formatInt}
        formatToken={formatTokens}
        formatQuota={formatCompactQuota}
        formatShare={formatPercent}
        t={t}
      />

      {/* 2. 右上：分组使用分布 */}
      <DistributionCard
        title={t('分组使用分布')}
        nameColTitle={t('分组')}
        rows={groupRows}
        mode={groupMode}
        onModeChange={setGroupMode}
        showStandard={hasStandardCol}
        emptyText={t('所选时间内没有调用')}
        loading={loading && !loaded}
        dimmed={loading && loaded}
        formatCount={formatInt}
        formatToken={formatTokens}
        formatQuota={formatCompactQuota}
        formatShare={formatPercent}
        t={t}
      />

      {/* 3. 左下：管理员全站显示「用户使用排行」（支持点击下钻）；用户端 / 管理员单用户视图显示「令牌分布」 */}
      {showUserRankCard ? (
        <DistributionCard
          title={t('用户使用排行')}
          hint={t('点击用户下钻')}
          nameColTitle={t('用户')}
          rows={userRows}
          mode={thirdMode}
          onModeChange={setThirdMode}
          showStandard={false}
          emptyText={t('所选时间内没有用量')}
          loading={sideLoading && !loaded}
          dimmed={sideLoading && loaded}
          onRowClick={(row) => onSelectUser?.(row.key)}
          formatCount={formatInt}
          formatToken={formatTokens}
          formatQuota={formatCompactQuota}
          formatShare={formatPercent}
          t={t}
        />
      ) : (
        <DistributionCard
          title={t('令牌分布')}
          headerAction={
            isAdminUser && activeUsername ? (
              <button
                type='button'
                className='dash-bento-link'
                onClick={onClearUser}
              >
                <ArrowLeft size={12} />
                <span>{t('返回用户排行')}</span>
              </button>
            ) : null
          }
          nameColTitle={t('令牌')}
          rows={tokenRows}
          mode={thirdMode}
          onModeChange={setThirdMode}
          showStandard={hasStandardCol}
          emptyText={t('所选时间内没有令牌调用记录')}
          loading={sideLoading && !loaded}
          dimmed={sideLoading && loaded}
          formatCount={formatInt}
          formatToken={formatTokens}
          formatQuota={formatCompactQuota}
          formatShare={formatPercent}
          t={t}
        />
      )}

      {/* 4. 右下：Token 使用趋势 / 消费趋势 */}
      <section className='dash-bento-card'>
        <div className='dash-bento-head'>
          <div className='dash-bento-title-wrap'>
            <h3 className='dash-bento-title'>
              {trendMode === 'tokens' ? t('Token 使用趋势') : t('消费趋势')}
            </h3>
          </div>
          <SegmentedTabs
            variant='xs'
            value={trendMode}
            onChange={setTrendMode}
            options={[
              { value: 'tokens', label: t('Token 趋势') },
              { value: 'quota', label: t('消费趋势') },
            ]}
          />
        </div>
        <div
          className={`dash-bento-body ${loading && loaded ? 'is-dimmed' : ''}`}
        >
          <div style={{ height: 208 }}>
            {hasData ? (
              <VChart
                key={`${trendMode}-${showCacheHitRate ? 'hr' : 'nohr'}-${theme}`}
                spec={trendMode === 'tokens' ? tokenTrendSpec : spendTrendSpec}
                option={CHART_OPTION}
              />
            ) : (
              <ChartEmpty text={t('所选时间内没有用量')} />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
