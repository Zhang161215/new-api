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

/*
签到的像素素材。宝箱、金币、场景、木框都由脚本逐像素画出（~/newapi-local-review/checkin-pixel），
大图 32×32，显示尺寸取 32 的整数倍才不糊（设置卡片 32、场景 96、开箱 128）；
顶栏和日历用另外画的 24×24 小图，别拿大图缩。
*/

import React from 'react';
import closedSrc from '../../../../assets/checkin/closed.png';
import bronzeOpenSrc from '../../../../assets/checkin/bronze-open.png';
import silverOpenSrc from '../../../../assets/checkin/silver-open.png';
import goldOpenSrc from '../../../../assets/checkin/gold-open.png';
import lockedSrc from '../../../../assets/checkin/locked.png';
import royalSrc from '../../../../assets/checkin/royal.png';
import royalOpenSrc from '../../../../assets/checkin/royal-open.png';
import closedSmall from '../../../../assets/checkin/closed-s.png';
import bronzeOpenSmall from '../../../../assets/checkin/bronze-open-s.png';
import silverOpenSmall from '../../../../assets/checkin/silver-open-s.png';
import goldOpenSmall from '../../../../assets/checkin/gold-open-s.png';
import lockedSmall from '../../../../assets/checkin/locked-s.png';
import royalSmall from '../../../../assets/checkin/royal-s.png';
import royalOpenSmall from '../../../../assets/checkin/royal-open-s.png';

const CHESTS = {
  closed: closedSrc, // 可签到
  locked: lockedSrc, // 未达标
  royal: royalSrc, // 翻倍日
  // 已签到：按额度从低到高分四种材质，见 openChestKind
  'bronze-open': bronzeOpenSrc,
  'silver-open': silverOpenSrc,
  'gold-open': goldOpenSrc,
  'royal-open': royalOpenSrc,
};

const SMALL_CHESTS = {
  closed: closedSmall,
  locked: lockedSmall,
  royal: royalSmall,
  'bronze-open': bronzeOpenSmall,
  'silver-open': silverOpenSmall,
  'gold-open': goldOpenSmall,
  'royal-open': royalOpenSmall,
};

export const Chest = ({ kind = 'closed', size = 32, className = '' }) => (
  <img
    src={size <= 24 ? SMALL_CHESTS[kind] : CHESTS[kind]}
    width={size}
    height={size}
    alt=''
    draggable={false}
    className={className}
    style={{ imageRendering: 'pixelated', width: size, height: size }}
  />
);

// 5×7 点阵数字：金额、天数用，和宝箱同一种颗粒感
const GLYPHS = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  $: ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '¥': ['10001', '01010', '11111', '00100', '11111', '00100', '00100'],
  '×': ['00000', '10001', '01010', '00100', '01010', '10001', '00000'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  ',': ['00', '00', '00', '00', '00', '01', '10'],
};

export const PixelText = ({ text, scale = 2, className = '' }) => {
  const chars = [...String(text)];
  // 自定义货币符号等画不出来的字符，退回普通文字
  if (!chars.every((ch) => GLYPHS[ch])) {
    return (
      <span className={className} style={{ fontSize: 8 * scale }}>
        {text}
      </span>
    );
  }
  let x = 0;
  let path = '';
  chars.forEach((ch) => {
    const rows = GLYPHS[ch];
    rows.forEach((row, y) => {
      [...row].forEach((bit, i) => {
        if (bit === '1') path += `M${x + i} ${y}h1v1h-1z`;
      });
    });
    x += rows[0].length + 1;
  });
  const width = x - 1;
  return (
    <svg
      role='img'
      aria-label={String(text)}
      className={className}
      width={width * scale}
      height={7 * scale}
      viewBox={`0 0 ${width} 7`}
      shapeRendering='crispEdges'
    >
      <path d={path} fill='currentColor' />
    </svg>
  );
};
