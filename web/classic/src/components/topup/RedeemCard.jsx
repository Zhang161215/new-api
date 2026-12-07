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
本站 12-07：钱包页右侧的兑换码卡片（原来在充值卡片底部）。按钮用浅色，不和「立即充值」抢视线。
*/

import React from 'react';
import { Banner, Button, Input } from '@douyinfe/semi-ui';
import { IconGift } from '@douyinfe/semi-icons';
import { Ticket } from 'lucide-react';

const RedeemCard = ({
  t,
  enableRedemption = true,
  redemptionCode,
  setRedemptionCode,
  topUp,
  isSubmitting,
  topUpLink,
  openTopUpLink,
}) => (
  <div className='wallet-card'>
    <div className='wallet-card-head'>
      <div className='wallet-card-title'>
        <span className='wallet-card-icon is-muted'>
          <Ticket size={16} />
        </span>
        <div className='min-w-0'>
          <div className='wallet-card-name'>{t('兑换码充值')}</div>
          <div className='wallet-card-desc'>
            {t('输入兑换码，额度立即到账')}
          </div>
        </div>
      </div>
    </div>
    <div className='wallet-card-body wallet-card-body-tight'>
      {enableRedemption ? (
        <>
          <div className='flex gap-2'>
            <Input
              value={redemptionCode}
              onChange={(value) => setRedemptionCode(value)}
              placeholder={t('请输入兑换码')}
              prefix={<IconGift />}
              showClear
              onEnterPress={topUp}
            />
            <Button
              theme='light'
              type='tertiary'
              onClick={topUp}
              loading={isSubmitting}
            >
              {t('兑换')}
            </Button>
          </div>
          {topUpLink && (
            <div className='wallet-hint'>
              {t('在找兑换码？')}
              <span
                className='cursor-pointer underline'
                onClick={openTopUpLink}
              >
                {t('购买兑换码')}
              </span>
            </div>
          )}
        </>
      ) : (
        <Banner
          type='warning'
          description={t('兑换码功能已禁用，管理员需先确认合规声明。')}
          closeIcon={null}
          className='!rounded-xl'
        />
      )}
    </div>
  </div>
);

export default RedeemCard;
