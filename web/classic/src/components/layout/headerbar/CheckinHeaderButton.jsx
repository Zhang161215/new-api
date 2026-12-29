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
import { getCheckinEligibility } from '../../settings/personal/cards/checkinEligibility';
import {
  ChestClosed,
  ChestOpen,
} from '../../settings/personal/cards/TreasureChest';

// 日历较大，点开时才加载，不拖慢首屏
const loadModal = () => import('../../settings/personal/cards/CheckinModal');
const CheckinModal = lazy(loadModal);

// 宝箱是 16×16 点阵，尺寸取 32 才不糊，四周留白用负边距收掉
// 顶栏签到：没签是关着的宝箱加红点，签过是打开的宝箱，没达标不亮红点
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
    tip = t('近 {{days}} 天再消耗 {{gap}} 就能签到', {
      days: rule.days,
      gap: rule.gapText,
    });
  } else if (ready) {
    tip = t('今天还没签到，签到可领随机额度');
  }

  return (
    <>
      <Tooltip content={tip} position='bottom'>
        <button
          type='button'
          aria-label={tip}
          className={`lz-hdr-checkin${checkedIn ? ' is-done' : ''}`}
          onPointerEnter={loadModal}
          onClick={() => setOpen(true)}
        >
          <span className='lz-hdr-chest'>
            {checkedIn ? <ChestOpen size={32} /> : <ChestClosed size={32} />}
            {ready && <i className='lz-hdr-dot' aria-hidden='true' />}
          </span>
          <span className='lz-hdr-checkin-text'>
            {checkedIn ? t('已签到') : t('签到')}
          </span>
        </button>
      </Tooltip>
      {open && (
        <Suspense fallback={null}>
          <CheckinModal
            t={t}
            status={status}
            data={data}
            onStatusChange={(next) => setCheckinStatus(userId, next)}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
};

export default CheckinHeaderButton;
