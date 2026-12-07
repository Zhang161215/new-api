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
import { Modal, Typography, Skeleton } from '@douyinfe/semi-ui';
import { SiAlipay, SiWechat, SiStripe } from 'react-icons/si';
import { CreditCard } from 'lucide-react';
import {
  formatBonusPercent,
  getTopupBonusAmount,
  getTopupBonusPercent,
} from '../topupBonus';

const { Text } = Typography;

// 本站 12-07：改成「确认付款」样式——充值金额、赠送明细、实际支付（人民币）、付款方式。
// 不再显示美元换算的「实付」，避免用户误以为要付美元。

const renderPayIcon = (payWay, payMethod) => {
  const type = payMethod?.type || payWay;
  if (type === 'alipay') return <SiAlipay size={16} color='#1677FF' />;
  if (type === 'wxpay') return <SiWechat size={16} color='#07C160' />;
  if (type === 'stripe') return <SiStripe size={16} color='#635BFF' />;
  if (payMethod?.icon) {
    return (
      <img
        src={payMethod.icon}
        alt={payMethod.name}
        style={{ width: 16, height: 16, objectFit: 'contain' }}
      />
    );
  }
  return (
    <CreditCard
      size={16}
      color={payMethod?.color || 'var(--semi-color-text-2)'}
    />
  );
};

const PaymentConfirmModal = ({
  t,
  open,
  onlineTopUp,
  handleCancel,
  confirmLoading,
  topUpCount,
  renderQuotaWithAmount,
  amountLoading,
  payWay,
  payMethods,
  amountNumber,
  discountRate,
  bonusConfig,
}) => {
  const hasDiscount =
    discountRate && discountRate > 0 && discountRate < 1 && amountNumber > 0;
  const originalAmount = hasDiscount ? amountNumber / discountRate : 0;

  const bonusPercent = getTopupBonusPercent(bonusConfig, topUpCount);
  const bonusAmount = getTopupBonusAmount(bonusConfig, topUpCount);
  const hasBonus = bonusAmount > 0;
  const creditedAmount = Number(topUpCount || 0) + bonusAmount;

  const payMethod = (payMethods || []).find((m) => m.type === payWay);
  const payName =
    payMethod?.name ||
    (payWay === 'alipay'
      ? t('支付宝')
      : payWay === 'stripe'
        ? 'Stripe'
        : payWay === 'wxpay'
          ? t('微信')
          : payWay);
  const paySymbol = payWay === 'stripe' ? '$' : '¥';
  const payValue = Number(amountNumber || 0).toFixed(2);

  return (
    <Modal
      title={
        <div>
          <div className='text-lg font-semibold'>{t('确认付款')}</div>
          <div className='text-xs font-normal mt-1 text-[var(--semi-color-text-2)]'>
            {t('查看您的付款详情')}
          </div>
        </div>
      }
      visible={open}
      onOk={onlineTopUp}
      onCancel={handleCancel}
      okText={t('确认付款')}
      cancelText={t('取消')}
      maskClosable={false}
      size='small'
      centered
      confirmLoading={confirmLoading}
      okButtonProps={{ disabled: amountLoading }}
    >
      <div className='space-y-4 py-1'>
        <div className='flex justify-between items-center'>
          <Text type='secondary'>{t('充值金额')}</Text>
          <Text strong style={{ fontSize: 18 }}>
            {renderQuotaWithAmount(topUpCount)}
          </Text>
        </div>

        {hasBonus && (
          <div className='rounded-xl px-4 py-3 space-y-2 bg-[var(--semi-color-fill-0)]'>
            <div className='flex justify-between items-center'>
              <Text type='secondary'>
                {t('赠送')} {formatBonusPercent(bonusPercent)}
              </Text>
              <Text strong style={{ color: 'var(--semi-color-success)' }}>
                +{renderQuotaWithAmount(bonusAmount)}
              </Text>
            </div>
            <div className='flex justify-between items-center'>
              <Text type='secondary'>{t('预计入账（含赠送）')}</Text>
              <Text strong>{renderQuotaWithAmount(creditedAmount)}</Text>
            </div>
          </div>
        )}

        <div className='flex justify-between items-center'>
          <Text type='secondary'>{t('您支付')}</Text>
          {amountLoading ? (
            <Skeleton.Title style={{ width: 80, height: 22 }} />
          ) : (
            <div className='flex items-baseline gap-2'>
              {hasDiscount && (
                <Text delete type='tertiary' size='small'>
                  {paySymbol}
                  {originalAmount.toFixed(2)}
                </Text>
              )}
              <Text strong style={{ fontSize: 22 }}>
                {paySymbol}
                {payValue}
              </Text>
            </div>
          )}
        </div>

        <div className='border-t border-[var(--semi-color-border)]' />

        <div className='flex justify-between items-center'>
          <Text type='secondary'>{t('付款方式')}</Text>
          <div className='flex items-center gap-2'>
            {renderPayIcon(payWay, payMethod)}
            <Text strong>{payName}</Text>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default PaymentConfirmModal;
