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

import React, { useEffect, useState } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import coinSrc from '../../../../assets/checkin/coin.png';
import { Chest, PixelText } from './TreasureChest';
import './checkin-pixel.css';

/**
 * 签到成功后的像素开箱弹窗：
 * 抖三下 → 箱子弹开 → 像素金币/火花爆发 → 光束 → 金额跳出。
 *
 * 分两个阶段（shaking / opened）而不是一整条 CSS 动画，
 * 因为「箱子换成打开的那张图」必须发生在抖动结束的那一帧，
 * 用一条动画没法精确切图。
 *
 * 尊重 prefers-reduced-motion：该场景下直接跳到结果，不播抖动、粒子与光束。
 */
const SHAKE_MS = 700;

// 金币轨迹写死而非 Math.random()：每次开箱一致，re-render 不会换位置。只向上喷。
const COINS = [
  { dx: -84, dy: -78, s: 24, d: 0 },
  { dx: -52, dy: -108, s: 16, d: 25 },
  { dx: -20, dy: -92, s: 24, d: 45 },
  { dx: 14, dy: -114, s: 16, d: 10 },
  { dx: 42, dy: -96, s: 24, d: 55 },
  { dx: 78, dy: -84, s: 16, d: 35 },
  { dx: -100, dy: -40, s: 16, d: 65 },
  { dx: 98, dy: -44, s: 24, d: 75 },
];

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const CheckinRewardModal = ({
  t,
  visible,
  amountText,
  isDouble,
  openKind,
  multiplierLabel,
  onClose,
}) => {
  const [phase, setPhase] = useState('shaking');

  useEffect(() => {
    if (!visible) return;
    if (prefersReducedMotion()) {
      setPhase('opened');
      return;
    }
    setPhase('shaking');
    const timer = setTimeout(() => setPhase('opened'), SHAKE_MS);
    return () => clearTimeout(timer);
  }, [visible]);

  const opened = phase === 'opened';
  // 开箱前看不出材质，弹开时才按额度揭晓
  const closedKind = isDouble ? 'royal' : 'closed';
  const kind = opened ? openKind : closedKind;

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      footer={null}
      centered
      // Semi 关掉右上角叉要用 closable，closeIcon={null} 会退回默认图标（实测仍渲染）。
      // 这里靠点遮罩关闭，弹窗里也有「点击任意处关闭」的提示。
      closable={false}
      maskClosable
      width={320}
      bodyStyle={{ padding: 0 }}
      className='checkin-reward-modal'
    >
      <div
        className={`ckr-wrap${opened ? ' is-opened' : ''}`}
        onClick={opened ? onClose : undefined}
      >
        <div className='ckr-rays' />

        {opened &&
          COINS.map((p) => (
            <img
              key={`${p.dx},${p.dy}`}
              src={coinSrc}
              alt=''
              className='ckr-particle'
              style={{
                width: p.s,
                height: p.s,
                '--dx': `${p.dx}px`,
                '--dy': `${p.dy}px`,
                '--d': `${p.d}ms`,
              }}
            />
          ))}

        <div className='ckr-chest'>
          <Chest size={128} kind={kind} />
        </div>

        <div className='ckr-reveal' style={{ marginTop: 14 }}>
          <div className='ckr-title'>{t('签到成功，获得')}</div>
          <div className='ckr-amount'>
            <PixelText text={amountText} scale={4} />
          </div>
          {isDouble && (
            <div style={{ marginTop: 16 }}>
              <span className='ckr-double'>
                {t('双倍奖励')} {multiplierLabel}
              </span>
            </div>
          )}
          <div className='ckr-hint'>{t('点击任意处关闭')}</div>
        </div>
      </div>
    </Modal>
  );
};

export default CheckinRewardModal;
