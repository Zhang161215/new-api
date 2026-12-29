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

import React from 'react';
import { Modal } from '@douyinfe/semi-ui';
import CheckinCalendar from './CheckinCalendar';
import { formatMultiplier } from './checkinEligibility';
import { PixelSparkle, PixelTag } from './TreasureChest';

// 签到弹窗：顶栏按钮和个人设置页的签到卡片共用
const CheckinModal = ({ t, status, data, onStatusChange, onClose }) => (
  <Modal
    title={
      <span className='inline-flex items-center gap-2'>
        {t('每日签到')}
        {!!data?.today_is_double && (
          <PixelTag size='sm'>
            <PixelSparkle size={9} color='#2A1A0D' />
            {t('今日额度')} ×{formatMultiplier(data?.double_multiplier || 2)}
          </PixelTag>
        )}
      </span>
    }
    visible
    onCancel={onClose}
    footer={null}
    centered
    width='min(540px, calc(100vw - 24px))'
    bodyStyle={{ paddingBottom: 20 }}
  >
    <CheckinCalendar
      t={t}
      status={status}
      turnstileEnabled={!!status?.turnstile_check}
      turnstileSiteKey={status?.turnstile_site_key || ''}
      embedded
      onStatusChange={onStatusChange}
    />
  </Modal>
);

export default CheckinModal;
