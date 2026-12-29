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
本站 12-07：个人设置页右侧的「每日签到」入口卡片。
日历放在窄栏里太挤，这里只显示今天的签到状态和一个按钮，点按钮弹窗打开完整签到日历（CheckinCalendar embedded）。
*/

import React, { useContext, useState } from 'react';
import { Button, Card, Tag, Typography } from '@douyinfe/semi-ui';
import { CalendarCheck, Gift } from 'lucide-react';
import { UserContext } from '../../../../context/User';
import {
  setCheckinStatus,
  useCheckinStatus,
} from '../../../../hooks/common/useCheckinStatus';
import CheckinModal from './CheckinModal';
import {
  formatMultiplier,
  getCheckinEligibility,
  openChestKind,
} from './checkinEligibility';
import { Chest } from './TreasureChest';

const CheckinEntryCard = ({ t, status }) => {
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id;
  const [open, setOpen] = useState(false);
  const data = useCheckinStatus(userId, !!status?.checkin_enabled);

  if (!status?.checkin_enabled) return null;

  const loaded = !!data;
  const checkedIn = !!data?.stats?.checked_in_today;
  const rule = getCheckinEligibility(data);
  const eligible = rule.ok;
  const todayIsDouble = !!data?.today_is_double;
  const multiplier = `×${formatMultiplier(data?.double_multiplier || 2)}`;
  const totalDays = data?.stats?.total_checkins || 0;

  let statusText = t('正在加载签到状态...');
  if (loaded) {
    if (checkedIn) {
      statusText = `${t('今日已签到，累计签到')} ${totalDays} ${t('天')}`;
    } else if (!rule.topupOk) {
      statusText = `${t('累计充值满')} ${data.min_topup_amount} ${t('元后可使用签到功能')}`;
    } else if (!rule.usageOk) {
      statusText = t('近 {{days}} 天有效消耗还差 {{gap}}', {
        days: rule.days,
        gap: rule.gapText,
      });
    } else {
      statusText = t('今日宝箱待开启');
    }
  }

  const canCheckin = loaded && eligible && !checkedIn;
  let chestKind = todayIsDouble ? 'royal' : 'closed';
  if (checkedIn) chestKind = openChestKind(data.stats.today_quota, data);
  else if (loaded && !eligible) chestKind = 'locked';

  return (
    <Card className='!rounded-2xl'>
      <div className='flex items-center gap-3'>
        <Chest kind={chestKind} size={32} className='flex-shrink-0' />
        <div className='flex-1 min-w-0'>
          <div className='flex items-center gap-2 flex-wrap'>
            <Typography.Text className='text-lg font-medium'>
              {t('每日签到')}
            </Typography.Text>
            {todayIsDouble && (
              <Tag color='red' size='small'>
                {t('今日奖励')} {multiplier}
              </Tag>
            )}
          </div>
          <div className='text-xs text-gray-500 dark:text-gray-400 truncate'>
            {statusText}
          </div>
        </div>
        <Button
          type={canCheckin ? 'primary' : 'tertiary'}
          theme={canCheckin ? 'solid' : 'light'}
          icon={canCheckin ? <Gift size={15} /> : <CalendarCheck size={15} />}
          onClick={() => setOpen(true)}
        >
          {canCheckin ? t('去签到') : t('签到日历')}
        </Button>
      </div>

      {open && (
        <CheckinModal
          t={t}
          status={status}
          onStatusChange={(next) => setCheckinStatus(userId, next)}
          onClose={() => setOpen(false)}
        />
      )}
    </Card>
  );
};

export default CheckinEntryCard;
