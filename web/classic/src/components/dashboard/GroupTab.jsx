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

// 本站：数据看板「分组分析」——各分组的消耗、占比、趋势，展开一行看该分组里各模型的消耗。
// 数据和其他视图共用 /api/data（后端按 use_group 多分了一层）；11-26 前的用量没有记录分组，单独归一类。

import React, { useEffect, useMemo, useState } from 'react';
import { Table, Tag, Tooltip } from '@douyinfe/semi-ui';
import { VChart } from '@visactor/react-vchart';
import { Layers, ListOrdered } from 'lucide-react';
import { API, renderQuota } from '../../helpers';
import {
  byGroup,
  formatInt,
  formatPercent,
  formatTokens,
  groupTimeSeries,
  summarize,
} from '../../helpers/dashboardStats';
import { ChartCard, ChartEmpty, SegmentedTabs, numberColumn } from './parts';
import {
  CHART_OPTION,
  MAX_MODEL_SERIES,
  colorMapFor,
  neutralColor,
  quietAxes,
  surfaceColor,
  textColor,
} from './vizTheme';
import { TOKEN_RULE_TEXT } from './UsageTab';

const UNRECORDED_TIP = '2026-11-26 之前的用量没有记录分组，统一归到这里';
const MODEL_PREVIEW = 10;
// 「未记录分组」用比「其他」更浅的中性灰：两者都不是真实分组，但要能区分开
const UNRECORDED_COLOR = { light: '#dcdad3', dark: '#45443f' };

// 分组的当前倍率 / 描述 / 是否还在用：切标签页不重复请求
let metaCache = null;
let metaPromise = null;
function loadGroupMeta(isAdminUser) {
  if (metaCache && metaCache.admin === isAdminUser) {
    return Promise.resolve(metaCache);
  }
  if (metaPromise) return metaPromise;
  metaPromise = Promise.all([
    API.get('/api/user/self/groups').catch(() => null),
    isAdminUser ? API.get('/api/group/').catch(() => null) : null,
  ])
    .then(([usable, all]) => {
      const usableData = usable?.data?.success ? usable.data.data || {} : null;
      const allData =
        all?.data?.success && Array.isArray(all.data.data)
          ? all.data.data
          : null;
      const meta = { admin: isAdminUser, info: usableData || {}, current: null };
      // 管理员看后台所有分组，普通用户看自己现在能选的分组；拿不到就不标「已停用」
      if (isAdminUser && allData) meta.current = new Set(allData);
      else if (!isAdminUser && usableData)
        meta.current = new Set(Object.keys(usableData));
      metaCache = meta;
      return meta;
    })
    .finally(() => {
      metaPromise = null;
    });
  return metaPromise;
}

function formatRatio(ratio) {
  if (ratio === undefined || ratio === null || ratio === '') return '-';
  if (ratio === 'auto') return 'auto';
  const n = Number(ratio);
  if (!Number.isFinite(n)) return String(ratio);
  return `×${Number(n.toFixed(4))}`;
}

const METRICS = {
  quota: {
    label: '消耗额度',
    format: (v) => renderQuota(v, 2),
    tip: (v) => renderQuota(v, 4),
  },
  count: { label: '调用次数', format: formatInt, tip: formatInt },
};

export default function GroupTab({
  isAdminUser = false,
  showCacheHitRate = true,
  data,
  buckets,
  granularity,
  loading,
  loaded,
  theme,
  t,
}) {
  const [chartTab, setChartTab] = useState('share');
  const [rankBy, setRankBy] = useState('quota');
  const [meta, setMeta] = useState(metaCache);
  const otherLabel = t('其他');
  const emptyLabel = t('未记录分组');

  useEffect(() => {
    let alive = true;
    loadGroupMeta(isAdminUser).then((m) => alive && setMeta(m));
    return () => {
      alive = false;
    };
  }, [isAdminUser]);

  const groups = useMemo(() => byGroup(data, emptyLabel), [data, emptyLabel]);
  const totals = useMemo(() => summarize(data), [data]);
  const topNames = useMemo(
    () => groups.slice(0, MAX_MODEL_SERIES).map((g) => g.group),
    [groups],
  );
  const { rows: timeRows, names } = useMemo(
    () =>
      groupTimeSeries(
        data,
        buckets,
        granularity,
        topNames,
        otherLabel,
        emptyLabel,
      ),
    [data, buckets, granularity, topNames, otherLabel, emptyLabel],
  );
  // 颜色按本次数据的额度排名分配一次，占比图、趋势图、表格共用；「其他」用中性灰，「未记录分组」用更浅的灰
  const colorMap = useMemo(() => {
    const map = colorMapFor(
      names.filter((n) => n !== emptyLabel),
      theme,
      otherLabel,
    );
    map[emptyLabel] = UNRECORDED_COLOR[theme === 'dark' ? 'dark' : 'light'];
    if (!map[otherLabel]) map[otherLabel] = neutralColor(theme);
    return map;
  }, [names, theme, otherLabel, emptyLabel]);
  const colorOf = (name) => colorMap[name] || colorMap[otherLabel];

  const isRetired = (g) =>
    !g.unrecorded && meta?.current ? !meta.current.has(g.group) : false;
  const ratioOf = (g) => meta?.info?.[g.group]?.ratio;
  const descOf = (g) => meta?.info?.[g.group]?.desc;

  const spec = useMemo(() => {
    if (chartTab === 'share') {
      const byQuota = rankBy === 'quota';
      const field = byQuota ? 'quota' : 'count';
      const totalVal = byQuota ? totals.quota : totals.count;
      const fmtVal = byQuota ? (v) => renderQuota(v, 2) : formatInt;
      const tipVal = byQuota ? (v) => renderQuota(v, 4) : formatInt;
      const rank = [...groups]
        .sort((a, b) => b[field] - a[field])
        .filter((g) => g[field] > 0)
        .map((g) => ({
          group: g.group,
          label: isRetired(g)
            ? `${g.group} · ${isAdminUser ? t('已停用') : t('当前不可用')}`
            : g.group,
          value: g[field],
          quota: g.quota,
          count: g.count,
          color: colorOf(g.group),
        }));
      const narrow =
        typeof window !== 'undefined' && window.innerWidth < 640;
      const labelRoom = narrow ? 2.2 : 1.22;
      const rankTip = [
        {
          key: byQuota ? t('消耗额度') : t('调用次数'),
          value: (d) => tipVal(d.value),
        },
        {
          key: byQuota ? t('调用次数') : t('消耗额度'),
          value: (d) =>
            byQuota ? formatInt(d.count) : renderQuota(d.quota, 4),
        },
        {
          key: t('占比'),
          value: (d) => formatPercent(d.value, totalVal),
        },
      ];
      return {
        type: 'bar',
        direction: 'horizontal',
        data: [{ id: 'rank', values: rank }],
        xField: 'value',
        yField: 'label',
        barMaxWidth: 20,
        bar: { style: { fill: (d) => d.color, cornerRadius: [0, 4, 4, 0] } },
        label: {
          visible: true,
          position: 'outside',
          style: { fill: textColor(2), fontSize: narrow ? 11 : 12 },
          formatMethod: (v, d) =>
            `${fmtVal(d.value)}  ${formatPercent(d.value, totalVal)}`,
        },
        axes: [
          {
            orient: 'left',
            type: 'band',
            tick: { visible: false },
            domainLine: { visible: false },
          },
          {
            orient: 'bottom',
            type: 'linear',
            visible: false,
            nice: false,
            min: 0,
            max: (rank[0]?.value || 1) * labelRoom,
          },
        ],
        legends: { visible: false },
        // 鼠标停在柱子外的同一行也会弹「维度」提示，内容要和柱子上的一致，不然显示的是原始额度数字
        tooltip: { mark: { content: rankTip }, dimension: { content: rankTip } },
        background: 'transparent',
      };
    }
    const metric = METRICS[chartTab];
    const base = {
      data: [{ id: 'groups', values: timeRows }],
      xField: 'Time',
      yField: chartTab,
      seriesField: 'Group',
      color: { type: 'ordinal', domain: names, range: names.map(colorOf) },
      axes: quietAxes(metric.format),
      legends: { visible: true, orient: 'top', position: 'start', maxRow: 2 },
      tooltip: {
        mark: {
          content: [
            { key: (d) => d.Group, value: (d) => metric.tip(d[chartTab]) },
          ],
        },
        dimension: {
          content: [{ key: (d) => d.Group, value: (d) => d[chartTab] }],
          updateContent: (items) => {
            const sum = items.reduce((s, i) => s + (Number(i.value) || 0), 0);
            const sorted = items
              .filter((i) => Number(i.value) > 0)
              .sort((a, b) => Number(b.value) - Number(a.value))
              .map((i) => ({ ...i, value: metric.tip(Number(i.value)) }));
            sorted.unshift({
              key: t('合计'),
              value: metric.tip(sum),
              hasShape: false,
            });
            return sorted;
          },
        },
      },
      background: 'transparent',
    };
    if (chartTab === 'count') {
      return {
        ...base,
        type: 'line',
        line: { style: { lineWidth: 2, lineCap: 'round', lineJoin: 'round' } },
        point: { visible: false },
      };
    }
    return {
      ...base,
      type: 'bar',
      stack: true,
      barMaxWidth: 24,
      bar: { style: { stroke: surfaceColor(theme), lineWidth: 2 } },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartTab, rankBy, timeRows, names, colorMap, groups, totals.count, totals.quota, theme, meta, isAdminUser]);

  const tokenFmt = (v) => <span title={formatInt(v)}>{formatTokens(v)}</span>;
  const rateFmt = (v) =>
    v === null || v === undefined ? '-' : `${(v * 100).toFixed(1)}%`;

  const groupName = (g) => {
    const desc = descOf(g);
    const label = (
      <span className='truncate' title={g.group}>
        {g.group}
      </span>
    );
    return (
      <span className='inline-flex items-center gap-2 min-w-0'>
        <span
          className='inline-block h-2.5 w-2.5 shrink-0 rounded-sm'
          style={{ background: colorOf(g.group) }}
        />
        {g.unrecorded ? (
          <Tooltip content={t(UNRECORDED_TIP)}>
            <span className='truncate cursor-help text-semi-color-text-1'>
              {g.group}
            </span>
          </Tooltip>
        ) : desc ? (
          <Tooltip content={desc}>{label}</Tooltip>
        ) : (
          label
        )}
        {isRetired(g) ? (
          <Tag size='small' color='grey' className='shrink-0'>
            {isAdminUser ? t('已停用') : t('当前不可用')}
          </Tag>
        ) : null}
      </span>
    );
  };

  const columns = [
    {
      title: t('分组'),
      dataIndex: 'group',
      fixed: 'left',
      width: 230,
      render: (_, g) => groupName(g),
    },
    {
      title: (
        <Tooltip content={t('后台现在配置的分组倍率，历史消耗按当时的倍率计费')}>
          <span className='cursor-help whitespace-nowrap'>
            {t('当前倍率')}
          </span>
        </Tooltip>
      ),
      dataIndex: 'ratio',
      width: 110,
      align: 'right',
      render: (_, g) => (
        <span className='tabular-nums text-semi-color-text-1'>
          {g.unrecorded ? '-' : formatRatio(ratioOf(g))}
        </span>
      ),
    },
    numberColumn({
      title: t('消耗额度'),
      dataIndex: 'quota',
      format: (v) => renderQuota(v, 2),
      share: (v) => formatPercent(v, totals.quota),
      width: 170,
      defaultSortOrder: 'descend',
    }),
    numberColumn({
      title: t('调用次数'),
      dataIndex: 'count',
      format: formatInt,
      share: (v) => formatPercent(v, totals.count),
      width: 150,
    }),
    numberColumn({
      title: t('平均每次额度'),
      dataIndex: 'avgQuota',
      format: (v) => renderQuota(v, 4),
      width: 140,
    }),
    numberColumn({
      title: (
        <Tooltip content={t(TOKEN_RULE_TEXT)}>
          <span className='cursor-help'>{t('总 Token')}</span>
        </Tooltip>
      ),
      dataIndex: 'total',
      format: tokenFmt,
    }),
    numberColumn({ title: t('输入'), dataIndex: 'input', format: tokenFmt }),
    numberColumn({ title: t('输出'), dataIndex: 'output', format: tokenFmt }),
    numberColumn({
      title: t('缓存读取'),
      dataIndex: 'cacheRead',
      format: tokenFmt,
    }),
    ...(showCacheHitRate
      ? [
          numberColumn({
            title: t('命中率'),
            dataIndex: 'hitRate',
            format: rateFmt,
            width: 110,
          }),
        ]
      : []),
    numberColumn({
      title: t('模型数'),
      dataIndex: 'modelCount',
      format: formatInt,
      width: 100,
    }),
  ];

  // 展开行：这个分组里各模型的消耗（组内占比）。用固定列宽的网格，不跟着外层宽表挤压
  const modelGrid = showCacheHitRate
    ? 'minmax(200px,1fr) 120px 170px 110px 110px 90px'
    : 'minmax(200px,1fr) 120px 170px 110px 110px';
  const expandedRowRender = (g) => {
    const shown = g.models.slice(0, MODEL_PREVIEW);
    const rest = g.models.slice(MODEL_PREVIEW);
    const restQuota = rest.reduce((s, m) => s + m.quota, 0);
    const cell = 'py-1.5 px-2 text-right whitespace-nowrap';
    return (
      <div className='py-1 pl-8 pr-2' style={{ maxWidth: 1000 }}>
        <div className='mb-1 text-xs text-semi-color-text-2'>
          {t('{{group}} 里各模型的消耗', { group: g.group })}
        </div>
        <div
          className='grid items-center text-sm tabular-nums'
          style={{ gridTemplateColumns: modelGrid, minWidth: 760 }}
        >
          <div className='py-1 pr-2 text-xs text-semi-color-text-2'>{t('模型')}</div>
          <div className={`${cell} text-xs text-semi-color-text-2`}>
            {t('消耗额度')}
          </div>
          <div className={`${cell} text-xs text-semi-color-text-2`}>
            {t('组内占比')}
          </div>
          <div className={`${cell} text-xs text-semi-color-text-2`}>
            {t('调用次数')}
          </div>
          <div className={`${cell} text-xs text-semi-color-text-2`}>
            {t('总 Token')}
          </div>
          {showCacheHitRate ? (
            <div className={`${cell} text-xs text-semi-color-text-2`}>
              {t('命中率')}
            </div>
          ) : null}
          {shown.map((m) => (
            <React.Fragment key={m.model}>
              <div
                className='py-1.5 pr-2 truncate border-t border-semi-color-border'
                title={m.model}
              >
                {m.model}
              </div>
              <div className={`${cell} border-t border-semi-color-border`}>
                {renderQuota(m.quota, 2)}
              </div>
              <div className={`${cell} border-t border-semi-color-border`}>
                <span className='inline-flex items-center justify-end gap-2'>
                  <span className='inline-block h-1.5 w-20 rounded-full bg-semi-color-fill-1 overflow-hidden'>
                    <span
                      className='block h-full rounded-full'
                      style={{
                        width: `${g.quota > 0 ? Math.max(2, (m.quota / g.quota) * 100) : 0}%`,
                        background: colorOf(g.group),
                      }}
                    />
                  </span>
                  <span className='inline-block w-12 text-right'>
                    {formatPercent(m.quota, g.quota)}
                  </span>
                </span>
              </div>
              <div className={`${cell} border-t border-semi-color-border`}>
                {formatInt(m.count)}
              </div>
              <div className={`${cell} border-t border-semi-color-border`}>
                {tokenFmt(m.total)}
              </div>
              {showCacheHitRate ? (
                <div className={`${cell} border-t border-semi-color-border`}>
                  {rateFmt(m.hitRate)}
                </div>
              ) : null}
            </React.Fragment>
          ))}
        </div>
        {rest.length > 0 ? (
          <div className='mt-1 text-xs text-semi-color-text-2'>
            {t('其余 {{n}} 个模型合计 {{quota}}', {
              n: rest.length,
              quota: renderQuota(restQuota, 2),
            })}
          </div>
        ) : null}
      </div>
    );
  };

  const hasData = groups.length > 0;
  const hasUnrecorded = groups.some((g) => g.unrecorded);
  const chartHeight =
    chartTab === 'share'
      ? Math.min(560, Math.max(240, groups.length * 34 + 40))
      : 320;

  return (
    <div className='flex flex-col gap-4'>
      <ChartCard
        title={t('分组消耗')}
        icon={<Layers size={16} />}
        subtitle={`${t('分组')} ${groups.length} · ${t('调用')} ${formatInt(totals.count)} · ${renderQuota(totals.quota, 2)}`}
        dimmed={loading && loaded}
        extra={
          <div className='flex items-center gap-2 flex-wrap'>
            {chartTab === 'share' ? (
              <SegmentedTabs
                value={rankBy}
                onChange={setRankBy}
                options={[
                  { value: 'quota', label: t('按额度') },
                  { value: 'count', label: t('按次数') },
                ]}
              />
            ) : null}
            <SegmentedTabs
              value={chartTab}
              onChange={setChartTab}
              options={[
                { value: 'share', label: t('分组占比') },
                { value: 'quota', label: t('消耗趋势') },
                { value: 'count', label: t('调用趋势') },
              ]}
            />
          </div>
        }
      >
        <div style={{ height: chartHeight }}>
          {hasData ? (
            // 横向占比和竖向趋势来回切时，原地更新 spec 会残留横向配置把柱子画歪，所以按视图重建图表
            <VChart key={chartTab} spec={spec} option={CHART_OPTION} />
          ) : (
            <ChartEmpty text={t('所选时间内没有调用')} />
          )}
        </div>
        {hasData && (hasUnrecorded || (chartTab !== 'share' && groups.length > MAX_MODEL_SERIES)) ? (
          <div className='px-1 pt-1 text-xs text-semi-color-text-2'>
            {chartTab !== 'share' && groups.length > MAX_MODEL_SERIES
              ? t(
                  '按消耗额度取前 {{n}} 个分组单独显示，其余合并为「其他」，完整数据见下方明细。',
                  { n: MAX_MODEL_SERIES },
                )
              : null}
            {hasUnrecorded ? ` ${t(UNRECORDED_TIP)}。` : null}
          </div>
        ) : null}
      </ChartCard>

      <ChartCard
        title={t('分组明细')}
        icon={<ListOrdered size={16} />}
        subtitle={t('点击表头排序，展开一行看该分组里各模型的消耗')}
        dimmed={loading && loaded}
        bodyClassName='p-0'
      >
        <Table
          columns={columns}
          dataSource={groups}
          rowKey='group'
          size='small'
          loading={loading && !loaded}
          expandedRowRender={expandedRowRender}
          rowExpandable={(g) => g.models.length > 0}
          pagination={
            groups.length > 20 ? { pageSize: 20, showSizeChanger: false } : false
          }
          scroll={{ x: 1500 }}
          empty={t('所选时间内没有调用')}
        />
      </ChartCard>
    </div>
  );
}
