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
对齐新版钱包右侧「兑换码充值」卡片：
柔和琥珀图标徽章 + 可选购卡引导卡 + 胶囊输入框 + 通栏天蓝「兑换额度」主按钮。
*/

import React from 'react';
import { Banner, Input } from '@douyinfe/semi-ui';
import { ExternalLink, Gift, Ticket } from 'lucide-react';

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
        <span className='wallet-icon-badge tone-amber'>
          <Gift size={15} />
        </span>
        <div className='min-w-0'>
          <div className='wallet-card-name'>{t('兑换码充值')}</div>
          <div className='wallet-card-desc'>{t('输入您的兑换码')}</div>
        </div>
      </div>
    </div>

    <div className='wallet-card-body'>
      {enableRedemption ? (
        <>
          {topUpLink && (
            <div className='wallet-buy-card'>
              <div className='wallet-buy-card-top'>
                <span className='wallet-buy-card-ico'>
                  <Ticket size={15} />
                </span>
                <div>
                  <div className='wallet-buy-card-title'>{t('购买兑换码')}</div>
                  <div className='wallet-buy-card-desc'>
                    {t('先去购卡站购买充值卡，再把兑换码粘贴到下方完成充值。')}
                  </div>
                </div>
              </div>
              <button
                type='button'
                className='wallet-buy-card-btn'
                onClick={openTopUpLink}
              >
                <span>{t('前往购卡站')}</span>
                <ExternalLink size={13} />
              </button>
            </div>
          )}

          <div className='wallet-section'>
            <div className='wallet-section-label-plain'>
              {t('有兑换码吗？')}
            </div>
            <Input
              className='wallet-pill-input'
              size='large'
              value={redemptionCode}
              onChange={(value) => setRedemptionCode(value)}
              placeholder={t('输入您的兑换码')}
              showClear
              onEnterPress={topUp}
            />
            <button
              type='button'
              className='wallet-primary-pill-btn'
              disabled={isSubmitting || !String(redemptionCode || '').trim()}
              onClick={topUp}
            >
              {isSubmitting ? t('兑换中...') : t('兑换额度')}
            </button>
          </div>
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
