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
import './checkin-pixel.css';

// 签到弹窗：顶栏按钮和个人设置页的签到卡片共用。标题、关闭按钮都画在像素场景里
const CheckinModal = ({ t, status, onStatusChange, onClose }) => (
  <Modal
    className='ckp-modal'
    header={null}
    footer={null}
    closable={false}
    visible
    centered
    onCancel={onClose}
    width='min(560px, calc(100vw - 16px))'
  >
    <CheckinCalendar
      t={t}
      status={status}
      turnstileEnabled={!!status?.turnstile_check}
      turnstileSiteKey={status?.turnstile_site_key || ''}
      onStatusChange={onStatusChange}
      onClose={onClose}
    />
  </Modal>
);

export default CheckinModal;
