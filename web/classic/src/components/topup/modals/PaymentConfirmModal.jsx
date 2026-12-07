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
  isBonusPayMethod,
} from '../topupBonus';

const { Text } = Typography;

// 对齐新版 new-api PaymentConfirmDialog，完整保留充值赠送与人民币实付明细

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

  // 后端只给易支付订单记赠送，Stripe/Waffo 不显示
  const bonusEligible = isBonusPayMethod(payWay);
  const bonusPercent = bonusEligible
    ? getTopupBonusPercent(bonusConfig, topUpCount)
    : 0;
  const bonusAmount = bonusEligible
    ? getTopupBonusAmount(bonusConfig, topUpCount)
    : 0;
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
          <div className='text-lg font-semibold leading-tight'>
            {t('确认付款')}
          </div>
          <div className='text-xs font-normal mt-1 text-[var(--semi-color-text-2)]'>
            {t('请核对本次充值金额与付款方式')}
          </div>
        </div>
      }
      visible={open}
      onOk={onlineTopUp}
      onCancel={handleCancel}
      okText={t('确认付款')}
      cancelText={t('取消')}
      maskClosable={false}
      width={420}
      centered
      confirmLoading={confirmLoading}
      okButtonProps={{ disabled: amountLoading }}
    >
      <div className='space-y-3.5 py-1'>
        <div className='flex justify-between items-center'>
          <Text type='secondary' size='small'>
            {t('充值金额')}
          </Text>
          <span
            className='font-mono font-semibold text-base'
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {renderQuotaWithAmount(topUpCount)}
          </span>
        </div>

        {hasBonus && (
          <div className='rounded-xl px-3.5 py-2.5 space-y-1.5 bg-[var(--semi-color-fill-0)] border border-[var(--semi-color-border)]'>
            <div className='flex justify-between items-center text-sm'>
              <Text type='secondary' size='small'>
                {t('充值赠送')}（{formatBonusPercent(bonusPercent)}）
              </Text>
              <span
                className='font-mono font-semibold text-sm'
                style={{
                  color: 'var(--semi-color-success)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                +{renderQuotaWithAmount(bonusAmount)}
              </span>
            </div>
            <div className='flex justify-between items-center text-sm'>
              <Text type='secondary' size='small'>
                {t('预计入账（含赠送）')}
              </Text>
              <span
                className='font-mono font-semibold text-sm'
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {renderQuotaWithAmount(creditedAmount)}
              </span>
            </div>
          </div>
        )}

        <div className='flex justify-between items-center'>
          <Text type='secondary' size='small'>
            {t('您支付')}
          </Text>
          {amountLoading ? (
            <Skeleton.Title style={{ width: 88, height: 24 }} />
          ) : (
            <div className='flex items-baseline gap-2'>
              {hasDiscount && (
                <Text delete type='tertiary' size='small'>
                  {paySymbol}
                  {originalAmount.toFixed(2)}
                </Text>
              )}
              <span
                className='font-mono font-bold text-2xl tracking-tight'
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {paySymbol}
                {payValue}
              </span>
            </div>
          )}
        </div>

        <div className='border-t border-[var(--semi-color-border)]' />

        <div className='flex justify-between items-center'>
          <Text type='secondary' size='small'>
            {t('付款方式')}
          </Text>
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
