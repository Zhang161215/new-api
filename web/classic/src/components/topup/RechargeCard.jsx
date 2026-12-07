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
本站 12-07：充值卡片改版（参考新版前端 features/wallet/components/recharge-form-card.tsx）。
- 1 选择金额（预设 + 其他金额在同一组里）→ 2 选择支付方式 → 底部结算条「立即充值」。
- 整页只有「立即充值」一个实心主按钮，作为操作重点；品牌色 #009767。
- 不再显示按汇率换算的「实付 $x / 节省 $x」；有充值赠送时显示赠送和到账。
- 兑换码挪到页面右侧单独的卡片（RedeemCard）。
*/

import React, { useState } from 'react';
import { Banner, Button, Card, InputNumber, Spin } from '@douyinfe/semi-ui';
import { SiAlipay, SiWechat, SiStripe } from 'react-icons/si';
import { Check, CreditCard, Wallet } from 'lucide-react';
import { useActualTheme } from '../../context/Theme';
import { getCurrencyConfig } from '../../helpers/render';
import {
  formatBonusPercent,
  getTopupBonusAmount,
  getTopupBonusPercent,
  getTopupBonusTiers,
} from './topupBonus';

const payMethodIcon = (payMethod, actualTheme) => {
  if (payMethod.type === 'alipay')
    return <SiAlipay size={20} color='#1677FF' />;
  if (payMethod.type === 'wxpay') return <SiWechat size={20} color='#07C160' />;
  if (payMethod.type === 'stripe')
    return <SiStripe size={20} color='#635BFF' />;
  if (payMethod.icon) {
    return (
      <img
        src={payMethod.icon}
        alt={payMethod.name}
        style={{ width: 20, height: 20, objectFit: 'contain' }}
      />
    );
  }
  if (payMethod.type === 'waffo_pancake') {
    return (
      <img
        src={
          actualTheme === 'dark'
            ? '/waffo-logo-dark.svg'
            : '/waffo-logo-light.svg'
        }
        alt='Waffo'
        style={{ width: 20, height: 20, objectFit: 'contain' }}
      />
    );
  }
  return (
    <CreditCard
      size={20}
      color={payMethod.color || 'var(--semi-color-text-2)'}
    />
  );
};

// 易支付（支付宝/微信/自定义）应付金额是人民币；Stripe、Waffo 的金额在各自支付页确认
const isEpayMethod = (type) =>
  !!type &&
  type !== 'stripe' &&
  type !== 'waffo_pancake' &&
  !String(type).startsWith('waffo:');

const RechargeCard = ({
  t,
  enableOnlineTopUp,
  enableStripeTopUp,
  enableCreemTopUp,
  creemProducts = [],
  creemPreTopUp,
  presetAmounts = [],
  selectedPreset,
  selectPresetAmount,
  topUpCount,
  minTopUp,
  renderQuotaWithAmount,
  getAmount,
  setTopUpCount,
  setSelectedPreset,
  payMethods,
  preTopUp,
  paymentLoading,
  payAmount,
  payAmountLoading,
  statusLoading,
  topupInfo,
  enableWaffoTopUp,
  enableWaffoPancakeTopUp,
}) => {
  const actualTheme = useActualTheme();
  const [selectedPay, setSelectedPay] = useState('');
  const regularPayMethods = payMethods || [];
  const hasOnlineTopUp =
    enableOnlineTopUp ||
    enableStripeTopUp ||
    enableWaffoTopUp ||
    enableWaffoPancakeTopUp;

  const { symbol, rate, type: currencyType } = getCurrencyConfig();
  // 金额用短格式（$100 而不是 $100.00）
  const shortMoney = (value) => {
    if (currencyType === 'TOKENS') return renderQuotaWithAmount(value);
    const n = Number(value) * rate;
    return symbol + (Number.isInteger(n) ? n : n.toFixed(2));
  };

  const bonusConfig = topupInfo?.bonus;
  const bonusTiers = getTopupBonusTiers(bonusConfig);
  const amountNumber = Number(topUpCount || 0);
  const inputBonusPercent = getTopupBonusPercent(bonusConfig, amountNumber);
  const inputBonusAmount = getTopupBonusAmount(bonusConfig, amountNumber);
  const isCustomActive = !presetAmounts.some(
    (preset) => preset.value === selectedPreset,
  );

  const onAmountChange = (value) => {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n) || n < 1) return;
    setTopUpCount(n);
    setSelectedPreset(null);
    getAmount(n);
  };

  const isPayMethodDisabled = (payMethod) => {
    const minTopupVal = Number(payMethod.min_topup) || 0;
    const isStripe = payMethod.type === 'stripe';
    const isWaffo =
      typeof payMethod.type === 'string' && payMethod.type.startsWith('waffo:');
    const isWaffoPancake = payMethod.type === 'waffo_pancake';
    return {
      belowMin: minTopupVal > amountNumber,
      minTopupVal,
      disabled:
        (!enableOnlineTopUp && !isStripe && !isWaffo && !isWaffoPancake) ||
        (!enableStripeTopUp && isStripe) ||
        (!enableWaffoTopUp && isWaffo) ||
        (!enableWaffoPancakeTopUp && isWaffoPancake) ||
        minTopupVal > amountNumber,
    };
  };

  // 选中的支付方式不可用（比如金额低于它的最低充值）时，自动落到第一个可用的
  const enabledPayMethods = regularPayMethods.filter(
    (payMethod) => !isPayMethodDisabled(payMethod).disabled,
  );
  const activePay =
    enabledPayMethods.find((payMethod) => payMethod.type === selectedPay) ||
    enabledPayMethods[0] ||
    null;
  const belowMinTopUp = amountNumber < (Number(minTopUp) || 0);
  const canPay = !!activePay && amountNumber > 0 && !belowMinTopUp;
  const showPayAmount =
    activePay && isEpayMethod(activePay.type) && !belowMinTopUp;

  return (
    <div className='wallet-card wallet-card-main'>
      <div className='wallet-card-head'>
        <div className='wallet-card-title'>
          <span className='wallet-card-icon'>
            <Wallet size={16} />
          </span>
          <div className='min-w-0'>
            <div className='wallet-card-name'>{t('账户充值')}</div>
            <div className='wallet-card-desc'>
              {t('选择金额和支付方式，支付完成后自动到账')}
            </div>
          </div>
        </div>
        {bonusTiers.length > 0 && (
          <span className='wallet-bonus-chip'>
            {t('充值赠送')}{' '}
            {bonusTiers
              .map(
                (tier) =>
                  `${t('满')} ${shortMoney(tier.threshold)} ${t('送')} ${formatBonusPercent(tier.percent)}`,
              )
              .join(' · ')}
          </span>
        )}
      </div>

      <div className='wallet-card-body'>
        {statusLoading ? (
          <div className='py-8 flex justify-center'>
            <Spin size='large' />
          </div>
        ) : hasOnlineTopUp || enableCreemTopUp ? (
          <>
            {hasOnlineTopUp && (
              <div>
                <div className='wallet-label'>
                  <span className='wallet-step'>1</span>
                  <span>{t('选择充值金额')}</span>
                  <span className='wallet-label-note'>
                    {t('最低充值 {{amount}}', {
                      amount: shortMoney(minTopUp),
                    })}
                    {currencyType !== 'USD' &&
                      currencyType !== 'TOKENS' &&
                      ` · 1 $ = ${rate.toFixed(2)} ${symbol}`}
                  </span>
                </div>
                <div className='wallet-presets'>
                  {presetAmounts.map((preset) => {
                    const discount =
                      preset.discount ||
                      topupInfo?.discount?.[preset.value] ||
                      1.0;
                    const hasDiscount = discount < 1.0;
                    const presetBonusPercent = getTopupBonusPercent(
                      bonusConfig,
                      preset.value,
                    );
                    const presetBonus = getTopupBonusAmount(
                      bonusConfig,
                      preset.value,
                    );
                    return (
                      <button
                        type='button'
                        key={preset.value}
                        className={`wallet-preset${selectedPreset === preset.value ? ' is-active' : ''}`}
                        onClick={() => selectPresetAmount(preset)}
                      >
                        <div className='wallet-preset-top'>
                          <span className='wallet-preset-value'>
                            {shortMoney(preset.value)}
                          </span>
                          {presetBonus > 0 ? (
                            <span className='wallet-preset-badge'>
                              {t('送')} {formatBonusPercent(presetBonusPercent)}
                            </span>
                          ) : hasDiscount ? (
                            <span className='wallet-preset-badge'>
                              {(discount * 10).toFixed(1)}
                              {t('折')}
                            </span>
                          ) : null}
                        </div>
                        {presetBonus > 0 && (
                          <span className='wallet-preset-sub'>
                            {t('赠送')} {renderQuotaWithAmount(presetBonus)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <div
                    className={`wallet-preset wallet-preset-custom${isCustomActive ? ' is-active' : ''}`}
                  >
                    <span className='wallet-preset-custom-label'>
                      {t('其他金额')}
                    </span>
                    <InputNumber
                      className='wallet-amount-input'
                      value={isCustomActive ? topUpCount : ''}
                      min={minTopUp}
                      max={999999999}
                      step={1}
                      precision={0}
                      hideButtons
                      borderless
                      prefix={currencyType === 'TOKENS' ? undefined : symbol}
                      placeholder={t('输入金额')}
                      onChange={onAmountChange}
                      onBlur={(e) => {
                        // 选着预设时没输入就离开，保持预设金额不动
                        if (!isCustomActive) return;
                        const value = Number.parseInt(e.target.value, 10);
                        if (!value || value < 1) {
                          setTopUpCount(minTopUp || 1);
                          getAmount(minTopUp || 1);
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {hasOnlineTopUp && regularPayMethods.length > 0 && (
              <div>
                <div className='wallet-label'>
                  <span className='wallet-step'>2</span>
                  <span>{t('选择支付方式')}</span>
                </div>
                <div className='wallet-pay-methods'>
                  {regularPayMethods.map((payMethod) => {
                    const { disabled, belowMin, minTopupVal } =
                      isPayMethodDisabled(payMethod);
                    const active = activePay?.type === payMethod.type;
                    return (
                      <button
                        type='button'
                        key={payMethod.type}
                        className={`wallet-pay${active ? ' is-active' : ''}`}
                        disabled={disabled}
                        onClick={() => setSelectedPay(payMethod.type)}
                      >
                        <span className='wallet-pay-icon'>
                          {payMethodIcon(payMethod, actualTheme)}
                        </span>
                        <span className='wallet-pay-text'>
                          <span className='wallet-pay-name'>
                            {payMethod.name}
                          </span>
                          {disabled && belowMin && (
                            <span className='wallet-pay-note'>
                              {t('最低充值')} {minTopupVal}
                            </span>
                          )}
                        </span>
                        {active && (
                          <span className='wallet-pay-check'>
                            <Check size={12} strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {enableCreemTopUp && creemProducts.length > 0 && (
              <div>
                <div className='wallet-label'>{t('Creem 充值')}</div>
                <div className='grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3'>
                  {creemProducts.map((product, index) => (
                    <Card
                      key={index}
                      onClick={() => creemPreTopUp(product)}
                      className='cursor-pointer !rounded-xl transition-all hover:shadow-md'
                      bodyStyle={{ textAlign: 'center', padding: '16px' }}
                    >
                      <div className='font-medium text-lg mb-2'>
                        {product.name}
                      </div>
                      <div className='text-sm mb-2'>
                        {t('充值额度')}: {product.quota}
                      </div>
                      <div className='text-lg font-semibold'>
                        {product.currency === 'EUR' ? '€' : '$'}
                        {product.price}
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <Banner
            type='info'
            description={t(
              '管理员未开启在线充值功能，请联系管理员开启或使用兑换码充值。',
            )}
            className='!rounded-xl'
            closeIcon={null}
          />
        )}
      </div>

      {!statusLoading && hasOnlineTopUp && regularPayMethods.length > 0 && (
        <div className='wallet-checkout'>
          <div className='wallet-checkout-info'>
            {showPayAmount && (
              <div className='wallet-checkout-pay'>
                <span className='wallet-checkout-label'>{t('应付')}</span>
                <span className='wallet-checkout-amount'>
                  {payAmountLoading
                    ? '…'
                    : `¥${Number(payAmount || 0).toFixed(2)}`}
                </span>
              </div>
            )}
            <div className='wallet-checkout-credit'>
              {t('到账')}{' '}
              <strong>
                {renderQuotaWithAmount(amountNumber + inputBonusAmount)}
              </strong>
              {inputBonusAmount > 0 && (
                <span className='wallet-checkout-bonus'>
                  {t('含赠送')} {renderQuotaWithAmount(inputBonusAmount)}（
                  {formatBonusPercent(inputBonusPercent)}）
                </span>
              )}
            </div>
          </div>
          <Button
            className='wallet-checkout-btn'
            theme='solid'
            size='large'
            disabled={!canPay}
            loading={paymentLoading}
            onClick={() => activePay && preTopUp(activePay.type)}
          >
            {belowMinTopUp
              ? t('最低充值 {{amount}}', { amount: shortMoney(minTopUp) })
              : t('立即充值')}
          </Button>
        </div>
      )}
    </div>
  );
};

export default RechargeCard;
