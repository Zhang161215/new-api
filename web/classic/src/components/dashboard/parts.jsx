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

import React, { useId, useState } from 'react';
import { Skeleton, Tooltip } from '@douyinfe/semi-ui';
import { IconHelpCircle } from '@douyinfe/semi-icons';
import { BarChart2, ChevronRight, Search, X } from 'lucide-react';
import './dashboard.css';

// 卡片：统一轻盈卡片容器 + 柔和图标底色 + 右侧操作区；刷新时保留旧内容半透明，不闪骨架屏
export function ChartCard({
  title,
  icon,
  iconTone = 'blue',
  subtitle,
  extra,
  children,
  dimmed,
  className = '',
  bodyClassName = '',
}) {
  const isFlush = bodyClassName.includes('p-0');
  return (
    <section className={`dash-card ${className}`}>
      <div className='dash-card-head'>
        <div className='dash-card-title-group'>
          {icon ? (
            <span className={`dash-icon-badge is-${iconTone}`}>{icon}</span>
          ) : null}
          <div className='dash-card-titles'>
            <h3 className='dash-card-title'>{title}</h3>
            {subtitle ? (
              <span className='dash-card-subtitle' title={subtitle}>
                {subtitle}
              </span>
            ) : null}
          </div>
        </div>
        {extra ? <div className='dash-card-extra'>{extra}</div> : null}
      </div>
      <div
        className={`dash-card-body ${isFlush ? 'is-flush' : ''} ${
          dimmed ? 'is-dimmed' : ''
        } ${bodyClassName}`}
      >
        {children}
      </div>
    </section>
  );
}

// 胶囊 / 圆角分段切换控件
export function SegmentedTabs({ value, onChange, options, variant = 'default' }) {
  const variantClass =
    variant === 'pill' ? 'is-pill' : variant === 'xs' ? 'is-xs' : '';
  return (
    <div className={`dash-seg ${variantClass}`} role='tablist'>
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type='button'
            role='tab'
            aria-selected={active}
            className={`dash-seg-btn ${active ? 'is-active' : ''}`}
            onClick={() => onChange(o.value)}
          >
            {o.icon || null}
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// 统一风格搜索输入框（替代默认 Semi small Input，统一高度/圆角/图标间距/聚焦光晕与清除按钮）
export function SearchInput({
  value,
  onChange,
  onEnterPress,
  onBlur,
  onClear,
  placeholder,
  size = 'default',
  className = '',
  style,
  ariaLabel,
}) {
  const handleClear = () => {
    onChange?.('');
    onClear?.();
  };
  return (
    <div
      className={`dash-search ${size === 'sm' ? 'is-sm' : ''} ${className}`}
      style={style}
    >
      <span className='dash-search-icon' aria-hidden='true'>
        <Search size={13.5} />
      </span>
      <input
        type='text'
        className='dash-search-input'
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        onChange={(e) => onChange?.(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnterPress?.(e);
          if (e.key === 'Escape' && value) handleClear();
        }}
        onBlur={onBlur}
      />
      {value ? (
        <button
          type='button'
          className='dash-search-clear'
          aria-label='Clear'
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  );
}

// 平滑曲线 + 底部柔光渐变迷你趋势图（使用单调斜率防过冲）
export function Sparkline({ values, color = '#2563eb', width = 92, height = 34 }) {
  const gradId = useId();
  const list = (values || []).map((v) => (Number.isFinite(v) ? v : 0));
  if (list.length < 2 || list.every((v) => v === 0)) return null;

  const padX = 4;
  const padY = 5;
  const max = Math.max(...list);
  const min = Math.min(...list);
  const span = max - min || 1;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const step = innerW / (list.length - 1);

  const pts = list.map((v, i) => ({
    x: padX + i * step,
    y: padY + innerH - ((v - min) / span) * innerH,
  }));

  // Fritsch-Carlson 单调分段三次插值，平滑且不会在急转处产生过冲
  const deltas = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    deltas.push((pts[i + 1].y - pts[i].y) / step);
  }
  const tangents = [deltas[0]];
  for (let i = 1; i < pts.length - 1; i += 1) {
    if (deltas[i - 1] * deltas[i] <= 0) {
      tangents.push(0);
    } else {
      tangents.push((deltas[i - 1] + deltas[i]) / 2);
    }
  }
  tangents.push(deltas[deltas.length - 1]);

  let linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const cp1x = p1.x + step / 3;
    const cp1y = Math.min(height - 2, Math.max(2, p1.y + (tangents[i] * step) / 3));
    const cp2x = p2.x - step / 3;
    const cp2y = Math.min(height - 2, Math.max(2, p2.y - (tangents[i + 1] * step) / 3));
    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height} L ${pts[0].x.toFixed(1)} ${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden='true'
      className='dash-sparkline shrink-0'
    >
      <defs>
        <linearGradient id={gradId} x1='0' y1='0' x2='0' y2='1'>
          <stop offset='0%' stopColor={color} stopOpacity='0.22' />
          <stop offset='100%' stopColor={color} stopOpacity='0.0' />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill='none'
        stroke={color}
        strokeWidth='1.9'
        strokeLinejoin='round'
        strokeLinecap='round'
      />
      <circle
        cx={last.x}
        cy={last.y}
        r='3'
        fill={color}
        stroke='var(--dash-surface)'
        strokeWidth='1.5'
      />
    </svg>
  );
}

// 迷你环形进度指示器（用于缓存命中率等百分比指标）
export function MiniRingGauge({ ratio, color = '#10b981', size = 44 }) {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const r = (size - 6) / 2;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - clamped);
  return (
    <div
      className='dash-ring-wrap'
      style={{ width: size, height: size }}
      aria-hidden='true'
    >
      <svg className='dash-ring-svg' width={size} height={size}>
        <circle
          className='dash-ring-track'
          cx={size / 2}
          cy={size / 2}
          r={r}
        />
        <circle
          className='dash-ring-fill'
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className='dash-ring-text'>
        {Number.isFinite(ratio) ? `${Math.round(clamped * 100)}%` : '—'}
      </span>
    </div>
  );
}

export function StatTile({
  title,
  value,
  sub,
  help,
  loading,
  sparkline,
  sparkColor,
  visual,
  action,
  accent,
  icon,
  iconTone = 'blue',
  tone = 'default',
}) {
  const toneClass =
    tone === 'subtle'
      ? 'is-subtle'
      : tone === 'warning'
        ? 'is-warning'
        : tone === 'danger'
          ? 'is-danger'
          : '';
  const subToneClass =
    tone === 'danger' ? 'is-danger' : tone === 'warning' ? 'is-warning' : '';

  return (
    <div className={`dash-stat-tile ${toneClass}`}>
      <div className='dash-stat-head'>
        <div className='dash-stat-title-wrap'>
          {icon ? (
            <span className={`dash-icon-badge is-sm is-${iconTone}`}>
              {icon}
            </span>
          ) : accent ? (
            <span
              className='dash-stat-dot'
              style={{ background: accent }}
              aria-hidden='true'
            />
          ) : null}
          <span className='dash-stat-label'>{title}</span>
          {help ? (
            <Tooltip content={help}>
              <IconHelpCircle
                size='small'
                className='cursor-help text-semi-color-text-3 shrink-0'
              />
            </Tooltip>
          ) : null}
        </div>
      </div>

      <div className='dash-stat-body'>
        <div className='dash-stat-val-col'>
          {loading ? (
            <Skeleton.Paragraph
              rows={1}
              style={{ width: 96, height: 28, marginTop: 2 }}
              active
            />
          ) : (
            <div
              className='dash-stat-val'
              title={typeof value === 'string' ? value : undefined}
            >
              {value}
            </div>
          )}
          {sub ? (
            <div className={`dash-stat-sub ${subToneClass}`} title={sub}>
              {sub}
            </div>
          ) : null}
        </div>
        {action ||
          visual ||
          (sparkline ? (
            <Sparkline values={sparkline} color={sparkColor} />
          ) : null)}
      </div>
    </div>
  );
}

// 统一四列次级指标横条（单容器细分割线，避免 8 块大卡片堆叠压低图表）
export function SubMetricStrip({ items, loading }) {
  return (
    <div className='dash-submetrics-strip'>
      {items.map((item) => (
        <div key={item.key} className='dash-submetric-item'>
          <div className='dash-submetric-head'>
            {item.dot ? (
              <span
                className='dash-stat-dot'
                style={{ background: item.dot }}
                aria-hidden='true'
              />
            ) : null}
            <span className='truncate'>{item.title}</span>
            {item.help ? (
              <Tooltip content={item.help}>
                <IconHelpCircle
                  size='small'
                  className='cursor-help text-semi-color-text-3 shrink-0'
                />
              </Tooltip>
            ) : null}
          </div>
          {loading ? (
            <Skeleton.Paragraph
              rows={1}
              style={{ width: 82, height: 22, marginTop: 2 }}
              active
            />
          ) : (
            <div className='dash-submetric-val-row'>
              <span className='dash-submetric-val'>{item.value}</span>
              {item.sub ? (
                <span className='dash-submetric-sub' title={item.sub}>
                  {item.sub}
                </span>
              ) : null}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// 分析页顶部紧凑四卡汇总条
export function AnalysisSummaryStrip({ items }) {
  return (
    <div className='dash-analysis-summary'>
      {items.map((item) => (
        <div key={item.key} className='dash-mini-card'>
          {item.icon ? (
            <span className={`dash-icon-badge is-${item.tone || 'blue'}`}>
              {item.icon}
            </span>
          ) : null}
          <div className='dash-mini-info'>
            <span className='dash-mini-label'>{item.label}</span>
            <span className='dash-mini-val' title={item.title || String(item.value)}>
              {item.value}
              {item.sub ? (
                <span className='dash-mini-sub'>{item.sub}</span>
              ) : null}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

// 比例条：圆润分段进度条 + 嵌入式图例卡片
export function CompositionBar({ parts, total, format, formatShare }) {
  const visible = parts.filter((p) => p.value > 0);
  return (
    <div className='dash-comp-wrap'>
      <div className='dash-comp-track'>
        {visible.map((p) => (
          <Tooltip
            key={p.key}
            content={`${p.label}：${format(p.value)}（${formatShare(p.value, total)}）`}
          >
            <div
              style={{
                width: `${(p.value / total) * 100}%`,
                background: p.color,
              }}
              className='dash-comp-seg'
            />
          </Tooltip>
        ))}
      </div>
      <div
        className={`dash-comp-legend ${parts.length >= 5 ? 'is-five' : ''}`}
      >
        {parts.map((p) => (
          <div key={p.key} className='dash-comp-item'>
            <span
              className='dash-comp-swatch'
              style={{ background: p.color }}
              aria-hidden='true'
            />
            <div className='dash-comp-info'>
              <span className='dash-comp-name'>{p.label}</span>
              <span className='dash-comp-num-row'>
                <span className='dash-comp-num'>{format(p.value)}</span>
                <span className='dash-comp-share'>
                  {formatShare(p.value, total)}
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartEmpty({ text, action }) {
  return (
    <div className='dash-empty'>
      <span className='dash-empty-icon' aria-hidden='true'>
        <BarChart2 size={18} />
      </span>
      <span>{text}</span>
      {action ? (
        <div className='flex items-center gap-2 flex-wrap justify-center'>
          {action}
        </div>
      ) : null}
    </div>
  );
}

// 缓存命中率语义胶囊
export function HitRatePill({ value }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className='text-semi-color-text-3'>—</span>;
  }
  const pct = value * 100;
  const tone = pct >= 50 ? 'is-high' : pct >= 20 ? 'is-mid' : 'is-low';
  return <span className={`dash-hit-pill ${tone}`}>{pct.toFixed(1)}%</span>;
}

// 带内联占比进度条的数值单元格（用于表格里的消耗额度列）
export function ShareValueCell({ formatted, shareText, ratio, color }) {
  const pct = Number.isFinite(ratio)
    ? Math.max(0, Math.min(100, ratio * 100))
    : 0;
  return (
    <div className='dash-share-cell'>
      <span className='dash-share-top'>
        <strong className='font-semibold text-semi-color-text-0'>
          {formatted}
        </strong>
        {shareText ? <span className='dash-share-pct'>{shareText}</span> : null}
      </span>
      {pct > 0 ? (
        <span className='dash-share-track' aria-hidden='true'>
          <span
            className='dash-share-fill'
            style={{
              width: `${Math.max(3, pct)}%`,
              background: color || 'var(--dash-accent-blue)',
            }}
          />
        </span>
      ) : null}
    </div>
  );
}

// 明细表数值列：右对齐、不换行、可排序；share 给出时在数值后面跟占比
export function numberColumn({
  title,
  dataIndex,
  format,
  width = 112,
  share,
  defaultSortOrder,
}) {
  return {
    title: <span className='whitespace-nowrap'>{title}</span>,
    dataIndex,
    width,
    align: 'right',
    defaultSortOrder,
    sorter: (a, b) => (a[dataIndex] ?? -1) - (b[dataIndex] ?? -1),
    render: (v) => (
      <span className='whitespace-nowrap tabular-nums'>
        {format(v)}
        {share ? (
          <span className='ml-1 text-xs text-semi-color-text-2'>
            {share(v)}
          </span>
        ) : null}
      </span>
    ),
  };
}

// ==================== 参考风格：顶部四列一体化核心指标条 ====================
export function HeroKpiStrip({ items, loading }) {
  return (
    <section className='dash-hero-strip'>
      {items.map((item) => (
        <div key={item.key} className='dash-hero-cell'>
          <span className='dash-hero-circle-icon' aria-hidden='true'>
            {item.icon}
          </span>
          <div className='dash-hero-content'>
            <span className='dash-hero-label'>{item.label}</span>
            {loading ? (
              <Skeleton.Paragraph
                rows={1}
                style={{ width: 96, height: 26, marginTop: 3 }}
                active
              />
            ) : (
              <div
                className={`dash-hero-val ${item.isSpend ? 'is-spend' : ''}`}
                title={typeof item.value === 'string' ? item.value : undefined}
              >
                {item.value}
              </div>
            )}
            {item.sub ? (
              <div className='dash-hero-sub'>
                <span className='truncate'>{item.sub}</span>
                {item.help ? (
                  <Tooltip content={item.help}>
                    <IconHelpCircle
                      size='small'
                      className='cursor-help text-semi-color-text-3 shrink-0'
                    />
                  </Tooltip>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ))}
    </section>
  );
}

// ==================== 交互式环形分布图（与右侧表格双向悬停联动） ====================
export function DonutRing({
  slices,
  total,
  activeKey,
  onHover,
  size = 132,
  thickness = 22,
}) {
  const cx = size / 2;
  const cy = size / 2;
  const r = (size - thickness) / 2 - 2;
  const circ = 2 * Math.PI * r;
  const positive = (slices || []).filter((s) => s.value > 0);
  const sum = total > 0 ? total : positive.reduce((a, b) => a + b.value, 0);

  let offset = 0;
  const segments =
    sum > 0
      ? positive.map((s) => {
          const share = s.value / sum;
          const rawLen = share * circ;
          const gap = positive.length > 1 ? Math.min(2.4, rawLen * 0.35) : 0;
          const dashLen = Math.max(1.5, rawLen - gap);
          const seg = {
            ...s,
            share,
            dashArray: `${dashLen.toFixed(2)} ${(circ - dashLen).toFixed(2)}`,
            dashOffset: (-offset).toFixed(2),
          };
          offset += rawLen;
          return seg;
        })
      : [];

  const activeSeg = activeKey
    ? segments.find((s) => s.key === activeKey)
    : null;

  return (
    <div className='dash-donut-box' style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill='none'
          stroke='var(--dash-bar-track)'
          strokeWidth={thickness}
        />
        <g transform={`rotate(-90 ${cx} ${cy})`}>
          {segments.map((seg) => {
            const isActive = activeKey === seg.key;
            const isDimmed = Boolean(activeKey) && !isActive;
            return (
              <circle
                key={seg.key}
                cx={cx}
                cy={cy}
                r={r}
                fill='none'
                stroke={seg.color}
                strokeWidth={isActive ? thickness + 3 : thickness}
                strokeDasharray={seg.dashArray}
                strokeDashoffset={seg.dashOffset}
                className={`dash-donut-slice ${isDimmed ? 'is-dimmed' : ''}`}
                onMouseEnter={() => onHover?.(seg.key)}
                onMouseLeave={() => onHover?.(null)}
              />
            );
          })}
        </g>
      </svg>
      {activeSeg ? (
        <div className='dash-donut-center'>
          <span className='dash-donut-pct'>
            {(activeSeg.share * 100).toFixed(1)}%
          </span>
          <span className='dash-donut-name' title={activeSeg.label}>
            {activeSeg.label}
          </span>
        </div>
      ) : null}
    </div>
  );
}

// ==================== 参考风格：环形图 + 紧凑明细表分布卡片 ====================
export function DistributionCard({
  title,
  hint,
  headerAction,
  nameColTitle,
  rows,
  mode,
  onModeChange,
  showStandard,
  emptyText,
  loading,
  dimmed,
  onRowClick,
  formatCount,
  formatToken,
  formatQuota,
  formatShare,
  t,
}) {
  const [hoveredKey, setHoveredKey] = useState(null);
  const byToken = mode === 'token';
  const sorted = [...(rows || [])].sort((a, b) =>
    byToken
      ? b.total - a.total || b.quota - a.quota
      : b.quota - a.quota || b.total - a.total,
  );
  const totalVal = sorted.reduce(
    (sum, r) => sum + (byToken ? r.total : r.quota),
    0,
  );
  const slices = sorted.map((r) => ({
    key: r.key,
    label: r.label,
    value: byToken ? r.total : r.quota,
    color: r.color,
  }));

  return (
    <section className='dash-bento-card'>
      <div className='dash-bento-head'>
        <div className='dash-bento-title-wrap'>
          <h3 className='dash-bento-title'>{title}</h3>
          {hint ? <span className='dash-bento-hint'>{hint}</span> : null}
          {headerAction || null}
        </div>
        <SegmentedTabs
          variant='xs'
          value={mode}
          onChange={onModeChange}
          options={[
            { value: 'token', label: t('按 Token') },
            { value: 'quota', label: t('按实际消费') },
          ]}
        />
      </div>

      <div className={`dash-bento-body ${dimmed ? 'is-dimmed' : ''}`}>
        {loading && sorted.length === 0 ? (
          <div className='dash-dist-split'>
            <Skeleton.Avatar
              size='extra-large'
              style={{ width: 126, height: 126, flexShrink: 0 }}
              active
            />
            <div className='flex-1'>
              <Skeleton.Paragraph rows={5} active />
            </div>
          </div>
        ) : sorted.length === 0 ? (
          <div style={{ height: 204 }}>
            <ChartEmpty text={emptyText} />
          </div>
        ) : (
          <div className='dash-dist-split'>
            <DonutRing
              slices={slices}
              total={totalVal}
              activeKey={hoveredKey}
              onHover={setHoveredKey}
            />
            <div className='dash-dist-table-wrap'>
              <table className='dash-dist-table'>
                <thead>
                  <tr>
                    <th>{nameColTitle}</th>
                    <th>{t('请求')}</th>
                    <th>Token</th>
                    <th>{t('实际')}</th>
                    <th>{showStandard ? t('标准') : t('占比')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r) => {
                    const isActive = hoveredKey === r.key;
                    const clickable = Boolean(onRowClick);
                    return (
                      <tr
                        key={r.key}
                        className={`${isActive ? 'is-active' : ''} ${clickable ? 'is-clickable' : ''}`}
                        onMouseEnter={() => setHoveredKey(r.key)}
                        onMouseLeave={() => setHoveredKey(null)}
                        onClick={clickable ? () => onRowClick(r) : undefined}
                      >
                        <td>
                          <Tooltip
                            content={r.tooltip || r.label}
                            position='topLeft'
                          >
                            <span className='dash-dist-name'>
                              <span
                                className='dash-dist-dot'
                                style={{ background: r.color }}
                              />
                              <span className='truncate'>{r.label}</span>
                              {r.badge ? r.badge : null}
                            </span>
                          </Tooltip>
                        </td>
                        <td>{formatCount(r.count)}</td>
                        <td>{formatToken(r.total)}</td>
                        <td className='dash-dist-actual'>
                          {formatQuota(r.quota)}
                        </td>
                        <td className='dash-dist-std'>
                          {showStandard
                            ? formatQuota(r.stdQuota)
                            : formatShare(
                                byToken ? r.total : r.quota,
                                totalVal,
                              )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
