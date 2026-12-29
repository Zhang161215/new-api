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

import React, { Suspense, lazy, useContext, useState } from 'react';
import { Tooltip } from '@douyinfe/semi-ui';
import { StatusContext } from '../../../context/Status';
import {
  setCheckinStatus,
  useCheckinStatus,
} from '../../../hooks/common/useCheckinStatus';
import {
  formatMultiplier,
  getCheckinEligibility,
  openChestKind,
} from '../../settings/personal/cards/checkinEligibility';
import { Chest } from '../../settings/personal/cards/TreasureChest';

// 日历较大，点开时才加载，不拖慢首屏
const loadModal = () => import('../../settings/personal/cards/CheckinModal');
const CheckinModal = lazy(loadModal);

// 顶栏签到：可签到是金色按钮，已签到只留打开的宝箱和绿勾，未达标是上锁的宝箱加进度条
const CheckinHeaderButton = ({ t, userState }) => {
  const [statusState] = useContext(StatusContext);
  const status = statusState?.status;
  const userId = userState?.user?.id;
  const enabled = !!status?.checkin_enabled && !!userId;
  const data = useCheckinStatus(userId, enabled);
  const [open, setOpen] = useState(false);

  if (!enabled) return null;

  const rule = getCheckinEligibility(data);
  const checkedIn = !!data?.stats?.checked_in_today;
  const ready = !!data && !checkedIn && rule.ok;

  let tip = t('每日签到');
  if (checkedIn) {
    tip = `${t('今日已签到，累计签到')} ${data.stats?.total_checkins || 0} ${t('天')}`;
  } else if (data && !rule.topupOk) {
    tip = `${t('累计充值满')} ${data.min_topup_amount} ${t('元后可使用签到功能')}`;
  } else if (data && !rule.usageOk) {
    tip = t('近 {{days}} 天有效消耗还差 {{gap}}', {
      days: rule.days,
      gap: rule.gapText,
    });
  } else if (ready) {
    tip = t('今日宝箱待开启');
  }

  const isDouble = !!data?.today_is_double;
  let kind = isDouble ? 'royal' : 'closed';
  if (checkedIn) kind = openChestKind(data.stats.today_quota, data);
  else if (data && !rule.ok) kind = 'locked';
  let mode = '';
  if (checkedIn) mode = ' is-done';
  else if (ready) mode = ' is-ready';

  return (
    <>
      <Tooltip content={tip} position='bottom'>
        <button
          type='button'
          aria-label={tip}
          className={`lz-hdr-checkin${mode}`}
          onPointerEnter={loadModal}
          onClick={() => setOpen(true)}
        >
          <Chest kind={kind} size={24} className='lz-hdr-chest' />
          <span className='lz-hdr-checkin-text'>
            {!checkedIn && t('签到')}
            {!checkedIn && isDouble && (
              <em>×{formatMultiplier(data.double_multiplier)}</em>
            )}
            {checkedIn && <i className='lz-hdr-check' aria-hidden='true' />}
            {!!data && !checkedIn && !rule.usageOk && (
              <i className='lz-hdr-bar' aria-hidden='true'>
                <b style={{ width: `${rule.percent}%` }} />
              </i>
            )}
          </span>
        </button>
      </Tooltip>
      {open && (
        <Suspense fallback={null}>
          <CheckinModal
            t={t}
            status={status}
            onStatusChange={(next) => setCheckinStatus(userId, next)}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
};

export default CheckinHeaderButton;
