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

import React, { useId } from 'react';

const BRAND_NAME = 'Synai996 AI';

// 字标是按 S 标丝带的斜度手画的，不依赖字体。每项为 [x 偏移, 笔画中线]。
const SYNAI = [
  [
    1.65,
    'M10.9 4.6C9.9 2.6 8.1 1.6 5.9 1.6H5.5a4.1 4.1 0 0 0 0 8.2H6.9a4.3 4.3 0 0 1 0 8.6H6.1C3.6 18.4 1.6 17.3 .5 15.2',
  ],
  [18.25, 'M0 5V13.7a4.7 4.7 0 0 0 9.4 0M9.4 5V19a4.6 4.6 0 0 1-4.6 4.6H1.2'],
  [33.05, 'M0 20V5M0 11.3a4.7 4.7 0 0 1 9.4 0V20'],
  [47.85, 'M9.8 5V20M9.8 12.5a4.9 5.9 0 1 1-9.8 0a4.9 5.9 0 1 1 9.8 0'],
  [63.05, 'M0 5V20'],
];
const DIGITS = [
  [
    1.65,
    'M10.2 6.7a5.1 5.1 0 1 1-10.2 0a5.1 5.1 0 1 1 10.2 0C10.2 11.6 7.6 16 3.4 20',
  ],
  [
    16.83,
    'M10.2 6.7a5.1 5.1 0 1 1-10.2 0a5.1 5.1 0 1 1 10.2 0C10.2 11.6 7.6 16 3.4 20',
  ],
  [
    32.01,
    'M0 13.3a5.1 5.1 0 1 1 10.2 0a5.1 5.1 0 1 1-10.2 0C0 8.4 2.6 4 6.8 0',
  ],
];

// 站点名称：名称是 Synai996 AI 时显示专属字标，后台改成别的名字就退回普通文字。
export default function BrandWordmark({ name, height = 24, fallback }) {
  const id = `brand-${useId().replace(/[^\w-]/g, '')}`;
  if (name !== BRAND_NAME) return fallback;

  return (
    <svg
      className='brand-wordmark'
      viewBox='0 -2 132 28'
      height={height}
      width={(height * 132) / 28}
      fill='none'
      strokeWidth='3.3'
      strokeLinejoin='round'
      role='img'
      aria-label={name}
    >
      <defs>
        <linearGradient
          id={id}
          gradientUnits='userSpaceOnUse'
          x1='0'
          y1='0'
          x2='43.9'
          y2='20'
        >
          <stop className='brand-wordmark-from' />
          <stop className='brand-wordmark-to' offset='1' />
        </linearGradient>
      </defs>
      <g transform='skewX(-9) translate(3.4 0)'>
        <g stroke='currentColor'>
          {SYNAI.map(([x, d]) => (
            <path key={x} transform={`translate(${x} 0)`} d={d} />
          ))}
        </g>
        <path
          className='brand-wordmark-accent'
          d='M61.40 2.2L64.70 1.5V-1.6L61.40 -.9Z'
        />
        <g stroke={`url(#${id})`} transform='translate(68.27 0)'>
          {DIGITS.map(([x, d]) => (
            <path key={x} transform={`translate(${x} 0)`} d={d} />
          ))}
        </g>
        <g
          className='brand-wordmark-ai'
          transform='translate(118.17 0) scale(.56)'
          strokeWidth='4.2'
        >
          <path d='M0 20L6 0.6L12 20M2.6 13.6H9.4' />
          <path transform='translate(17.6 0)' d='M0 0V20' />
        </g>
      </g>
    </svg>
  );
}
