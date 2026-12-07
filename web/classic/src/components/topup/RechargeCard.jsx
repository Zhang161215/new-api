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
对齐新版钱包左侧「站内充值」卡片：
- 3 列预设金额网格（含充值赠送角标）
- 自定义金额胶囊输入框 + 待支付金额胶囊并排
- 付款方式卡片网格 + 通栏天蓝「立即充值」主按钮（与右侧「兑换额度」对称）
*/

import React, { useState } from 'react';
import { Banner, Card, InputNumber, Spin } from '@douyinfe/semi-ui';
import { SiAlipay, SiWechat, SiStripe } from 'react-icons/si';
import { Check, CreditCard, WalletCards } from 'lucide-react';
import { useActualTheme } from '../../context/Theme';
import { getCurrencyConfig } from '../../helpers/render';
import {
  formatBonusPercent,
  getTopupBonusAmount,
  getTopupBonusPercent,
  getTopupBonusTiers,
  isBonusPayMethod,
} from './topupBonus';

const payMethodIcon = (payMethod, actualTheme) => {
  if (payMethod.type === 'alipay')
    return <SiAlipay size={18} color='#1677FF' />;
  if (payMethod.type === 'wxpay') return <SiWechat size={18} color='#07C160' />;
  if (payMethod.type === 'stripe')
    return <SiStripe size={18} color='#635BFF' />;
  if (payMethod.icon) {
    return (
      <img
        src={payMethod.icon}
        alt={payMethod.name}
        style={{ width: 18, height: 18, objectFit: 'contain' }}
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
        style={{ width: 18, height: 18, objectFit: 'contain' }}
      />
    );
  }
  return (
    <CreditCard
      size={18}
      color={payMethod.color || 'var(--semi-color-text-2)'}
    />
  );
};

const isEpayMethod = isBonusPayMethod;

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
  const shortMoney = (value) => {
    if (currencyType === 'TOKENS') return renderQuotaWithAmount(value);
    const n = Number(value) * rate;
    return symbol + (Number.isInteger(n) ? n : n.toFixed(2));
  };

  const bonusConfig = topupInfo?.bonus;
  const bonusTiers = getTopupBonusTiers(bonusConfig);
  const amountNumber = Number(topUpCount || 0);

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
  // 赠送只对易支付生效；选了 Stripe/Waffo 时金额格子、到账预览、赠送提示都不显示赠送
  const bonusEligible = !activePay || isEpayMethod(activePay.type);
  const inputBonusPercent = bonusEligible
    ? getTopupBonusPercent(bonusConfig, amountNumber)
    : 0;
  const inputBonusAmount = bonusEligible
    ? getTopupBonusAmount(bonusConfig, amountNumber)
    : 0;

  return (
    <div className='wallet-card wallet-card-main'>
      <div className='wallet-card-head'>
        <div className='wallet-card-title'>
          <span className='wallet-icon-badge tone-success'>
            <WalletCards size={15} />
          </span>
          <div className='min-w-0'>
            <div className='wallet-card-name'>{t('站内充值')}</div>
            <div className='wallet-card-desc'>{t('选择金额和支付方式')}</div>
          </div>
        </div>
        {bonusTiers.length > 0 && (
          <span className='wallet-bonus-pill'>
            {t('满送')}{' '}
            {bonusTiers
              .map(
                (tier) =>
                  `${shortMoney(tier.threshold)}+${formatBonusPercent(tier.percent)}`,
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
              <>
                {presetAmounts.length > 0 && (
                  <div className='wallet-section'>
                    <div className='wallet-section-head'>
                      <span className='wallet-section-label-plain'>
                        {t('金额')}
                      </span>
                      <span className='wallet-section-note'>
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
                        const presetBonusPercent = bonusEligible
                          ? getTopupBonusPercent(bonusConfig, preset.value)
                          : 0;
                        const presetBonus = bonusEligible
                          ? getTopupBonusAmount(bonusConfig, preset.value)
                          : 0;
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
                                  +{formatBonusPercent(presetBonusPercent)}
                                </span>
                              ) : hasDiscount ? (
                                <span className='wallet-preset-badge'>
                                  {(discount * 10).toFixed(1)}
                                  {t('折')}
                                </span>
                              ) : null}
                            </div>
                            <span className='wallet-preset-sub'>
                              {presetBonus > 0
                                ? `${t('赠送')} ${renderQuotaWithAmount(presetBonus)}`
                                : `${t('到账')} ${renderQuotaWithAmount(preset.value)}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className='wallet-section'>
                  <div className='wallet-section-label-plain'>
                    {t('自定义金额')}
                  </div>
                  <div className='wallet-custom-row'>
                    <InputNumber
                      className='wallet-custom-input'
                      size='large'
                      value={topUpCount}
                      min={minTopUp}
                      max={999999999}
                      step={1}
                      precision={0}
                      hideButtons
                      prefix={currencyType === 'TOKENS' ? undefined : symbol}
                      placeholder={t('输入金额')}
                      onChange={onAmountChange}
                      onBlur={(e) => {
                        const value = Number.parseInt(e.target.value, 10);
                        if (!value || value < 1) {
                          setTopUpCount(minTopUp || 1);
                          getAmount(minTopUp || 1);
                        }
                      }}
                    />
                    <div className='wallet-pay-preview'>
                      <span className='wallet-pay-preview-label'>
                        {showPayAmount ? t('待支付金额：') : t('预计到账：')}
                      </span>
                      <span className='wallet-pay-preview-val'>
                        {showPayAmount
                          ? payAmountLoading
                            ? '…'
                            : `¥${Number(payAmount || 0).toFixed(2)}`
                          : renderQuotaWithAmount(
                              amountNumber + inputBonusAmount,
                            )}
                      </span>
                    </div>
                  </div>
                  {inputBonusAmount > 0 && (
                    <div className='wallet-bonus-note'>
                      {t('本笔赠送')}{' '}
                      <strong>
                        +{renderQuotaWithAmount(inputBonusAmount)}（
                        {formatBonusPercent(inputBonusPercent)}）
                      </strong>
                      ，{t('预计入账')}{' '}
                      <strong>
                        {renderQuotaWithAmount(amountNumber + inputBonusAmount)}
                      </strong>
                    </div>
                  )}
                </div>

                {regularPayMethods.length > 0 && (
                  <div className='wallet-section'>
                    <div className='wallet-section-label-plain'>
                      {t('付款方式')}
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
                              {disabled && belowMin ? (
                                <span className='wallet-pay-note'>
                                  {t('最低充值')} {minTopupVal}
                                </span>
                              ) : inputBonusAmount > 0 &&
                                isEpayMethod(payMethod.type) ? (
                                <span className='wallet-pay-bonus'>
                                  {t('赠送')}{' '}
                                  {formatBonusPercent(inputBonusPercent)}
                                </span>
                              ) : null}
                            </span>
                            {active && (
                              <span className='wallet-pay-check'>
                                <Check size={11} strokeWidth={3} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type='button'
                      className='wallet-primary-pill-btn'
                      disabled={!canPay || !!paymentLoading}
                      onClick={() => activePay && preTopUp(activePay.type)}
                    >
                      {paymentLoading
                        ? t('正在发起支付...')
                        : belowMinTopUp
                          ? t('最低充值 {{amount}}', {
                              amount: shortMoney(minTopUp),
                            })
                          : showPayAmount && !payAmountLoading
                            ? `${t('立即充值')} · ¥${Number(payAmount || 0).toFixed(2)}`
                            : t('立即充值')}
                    </button>
                  </div>
                )}
              </>
            )}

            {enableCreemTopUp && creemProducts.length > 0 && (
              <div className='wallet-section'>
                <div className='wallet-section-label-plain'>
                  {t('Creem 充值')}
                </div>
                <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                  {creemProducts.map((product, index) => (
                    <Card
                      key={index}
                      onClick={() => creemPreTopUp(product)}
                      className='cursor-pointer !rounded-xl transition-all hover:shadow-md'
                      bodyStyle={{ textAlign: 'center', padding: '14px' }}
                    >
                      <div className='font-medium text-base mb-1'>
                        {product.name}
                      </div>
                      <div className='text-xs mb-2 text-[var(--semi-color-text-2)]'>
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
    </div>
  );
};

export default RechargeCard;
