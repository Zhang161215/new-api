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

import React, { useEffect, useState } from 'react';
import { Avatar, Button, Card, Modal, Typography } from '@douyinfe/semi-ui';
import { CalendarCheck, Gift } from 'lucide-react';
import { API } from '../../../../helpers';
import CheckinCalendar from './CheckinCalendar';
import { getCheckinEligibility } from './checkinEligibility';
import { PixelSparkle, PixelTag } from './TreasureChest';

const formatMultiplier = (v) => String(Number(Number(v || 0).toFixed(2)));

const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const CheckinEntryCard = ({
  t,
  status,
  turnstileEnabled,
  turnstileSiteKey,
}) => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!status?.checkin_enabled) return;
    (async () => {
      try {
        const res = await API.get(`/api/user/checkin?month=${currentMonth()}`);
        if (res?.data?.success) setData(res.data.data);
      } catch (e) {
        // 状态拿不到也不影响打开弹窗，弹窗里会再取一次
      }
    })();
  }, [status?.checkin_enabled]);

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
      statusText = t('近 {{days}} 天再消耗 {{gap}} 就能签到', {
        days: rule.days,
        gap: rule.gapText,
      });
    } else {
      statusText = t('今天还没签到，签到可领随机额度');
    }
  }

  const canCheckin = loaded && eligible && !checkedIn;

  return (
    <Card className='!rounded-2xl'>
      <div className='flex items-center gap-3'>
        <Avatar size='small' color='green' className='shadow-md flex-shrink-0'>
          <CalendarCheck size={16} />
        </Avatar>
        <div className='flex-1 min-w-0'>
          <div className='flex items-center gap-2 flex-wrap'>
            <Typography.Text className='text-lg font-medium'>
              {t('每日签到')}
            </Typography.Text>
            {todayIsDouble && (
              <PixelTag size='sm'>
                <PixelSparkle size={9} color='#2A1A0D' />
                {t('今日')} {multiplier}
              </PixelTag>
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

      <Modal
        title={
          <span className='inline-flex items-center gap-2'>
            {t('每日签到')}
            {todayIsDouble && (
              <PixelTag size='sm'>
                <PixelSparkle size={9} color='#2A1A0D' />
                {t('今日额度')} {multiplier}
              </PixelTag>
            )}
          </span>
        }
        visible={open}
        onCancel={() => setOpen(false)}
        footer={null}
        centered
        width='min(540px, calc(100vw - 24px))'
        bodyStyle={{ paddingBottom: 20 }}
      >
        {open && (
          <CheckinCalendar
            t={t}
            status={status}
            turnstileEnabled={turnstileEnabled}
            turnstileSiteKey={turnstileSiteKey}
            embedded
            onStatusChange={setData}
          />
        )}
      </Modal>
    </Card>
  );
};

export default CheckinEntryCard;
