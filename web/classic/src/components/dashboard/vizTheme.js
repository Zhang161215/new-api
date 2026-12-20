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

import { initVChartSemiTheme } from '@visactor/vchart-semi-theme';

// 看板图表配色：分类色按固定顺序取（已用色盲校验脚本验证相邻对），深色模式用同色相的深色档，不是自动反转。
const CATEGORICAL = {
  light: [
    '#2563eb',
    '#ea580c',
    '#10b981',
    '#f59e0b',
    '#ec4899',
    '#0d9488',
    '#7c3aed',
  ],
  dark: [
    '#3b82f6',
    '#f97316',
    '#10b981',
    '#eab308',
    '#f472b6',
    '#14b8a6',
    '#8b5cf6',
  ],
};
// 「其他」/「未拆分」用中性灰，不占分类色
const NEUTRAL = { light: '#cbd5e1', dark: '#525866' };

// Token 构成：非缓存输入 / 缓存读取 / 缓存创建 / 输出（这个顺序两种模式都通过校验）
const TOKEN_PARTS = {
  light: {
    uncached: '#2563eb',
    readIn: '#10b981',
    writeIn: '#f59e0b',
    output: '#7c3aed',
  },
  dark: {
    uncached: '#3b82f6',
    readIn: '#10b981',
    writeIn: '#eab308',
    output: '#8b5cf6',
  },
};

export const MAX_MODEL_SERIES = CATEGORICAL.light.length;

const modeOf = (theme) => (theme === 'dark' ? 'dark' : 'light');

export function seriesColors(theme) {
  return CATEGORICAL[modeOf(theme)];
}

export function neutralColor(theme) {
  return NEUTRAL[modeOf(theme)];
}

export function tokenPartColors(theme) {
  return { ...TOKEN_PARTS[modeOf(theme)], legacy: NEUTRAL[modeOf(theme)] };
}

// 根据时间桶数量自适应柱宽，避免 7 天视图出现过细的牙签柱
export function adaptiveBarMaxWidth(bucketCount) {
  if (bucketCount <= 7) return 44;
  if (bucketCount <= 12) return 34;
  if (bucketCount <= 25) return 24;
  return 18;
}

export function hexToRgba(hex, alpha) {
  if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return hex;
  const raw = hex.slice(1);
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return hex;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function verticalBarGradient(hex, bottomAlpha = 0.72) {
  return {
    gradient: 'linear',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 1,
    stops: [
      { offset: 0, color: hex },
      { offset: 1, color: hexToRgba(hex, bottomAlpha) },
    ],
  };
}

export function areaGradient(hex, topAlpha = 0.22) {
  return {
    gradient: 'linear',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 1,
    stops: [
      { offset: 0, color: hexToRgba(hex, topAlpha) },
      { offset: 1, color: hexToRgba(hex, 0.01) },
    ],
  };
}

// 名称 -> 颜色（按传入顺序固定分配；otherLabel 用中性灰）
export function colorMapFor(names, theme, otherLabel) {
  const palette = seriesColors(theme);
  const map = {};
  let slot = 0;
  names.forEach((name) => {
    if (name === otherLabel) {
      map[name] = neutralColor(theme);
    } else {
      map[name] = palette[slot % palette.length];
      slot += 1;
    }
  });
  return map;
}

// 图表画在卡片底色上，柱子之间的 2px 缝用卡片底色
export function surfaceColor(theme) {
  if (typeof window !== 'undefined') {
    const v = getComputedStyle(document.body)
      .getPropertyValue(
        modeOf(theme) === 'dark' ? '--semi-color-bg-1' : '--semi-color-bg-0',
      )
      .trim();
    if (v) return v.startsWith('rgb') || v.startsWith('#') ? v : `rgb(${v})`;
  }
  return modeOf(theme) === 'dark' ? '#1e2025' : '#ffffff';
}

export const CHART_OPTION = { mode: 'desktop-browser' };

// 坐标轴 / 网格：细虚线弱化，数字字体清晰
export function quietAxes(valueFormat) {
  return [
    {
      orient: 'left',
      label: {
        style: { fontSize: 11.5 },
        ...(valueFormat ? { formatMethod: (v) => valueFormat(v) } : {}),
      },
      grid: {
        style: {
          lineDash: [3, 3],
          lineWidth: 1,
          strokeOpacity: 0.65,
        },
      },
      domainLine: { visible: false },
      tick: { visible: false },
    },
    {
      orient: 'bottom',
      label: {
        autoHide: true,
        autoRotate: false,
        style: { fontSize: 11.5 },
      },
      domainLine: { visible: false },
      tick: { visible: false },
    },
  ];
}

// 标签文字用正文色，不用系列色（优先跟随显式 theme 参数，避免深色模式切换时读到旧样式）
export function textColor(level = 1, theme) {
  const isDark =
    theme !== undefined
      ? modeOf(theme) === 'dark'
      : typeof document !== 'undefined' &&
        document.body.getAttribute('theme-mode') === 'dark';
  if (isDark) {
    return level === 2 ? '#94a3b8' : '#f1f5f9';
  }
  return level === 2 ? '#64748b' : '#0f172a';
}

// VChart 的 Semi 主题只需注册一次（每次调用都会多挂一个主题切换监听），概览页和数据看板共用
let vchartThemeReady = false;
export function ensureVChartTheme() {
  if (vchartThemeReady) return;
  vchartThemeReady = true;
  initVChartSemiTheme({ isWatchingThemeSwitch: true });
}
