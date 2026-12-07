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
本站：充值赠送（只用于展示，实际到账以后端下单时算好的 bonus_quota 为准）。
规则和后端 operation_setting.TopUpBonusPercent 一致：
配置 {"100": 2, "500": 5} 表示充 100～499 送 2%、充 500 及以上送 5%；
取不超过充值数量的最高一档，该档填 0 表示不送；比例上限 100。
*/

const MAX_PERCENT = 100;

function normalizeTiers(bonusConfig) {
  if (!bonusConfig || typeof bonusConfig !== 'object') return [];
  return Object.entries(bonusConfig)
    .map(([threshold, percent]) => ({
      threshold: Number(threshold),
      percent: Number(percent),
    }))
    .filter(
      (tier) =>
        Number.isFinite(tier.threshold) &&
        tier.threshold > 0 &&
        Number.isFinite(tier.percent),
    )
    .sort((a, b) => a.threshold - b.threshold);
}

export function getTopupBonusPercent(bonusConfig, amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 0;
  let percent = 0;
  for (const tier of normalizeTiers(bonusConfig)) {
    if (tier.threshold <= value) percent = tier.percent;
  }
  if (percent <= 0) return 0;
  return Math.min(percent, MAX_PERCENT);
}

// 赠送的数量（和充值数量同单位），按分向下取整，展示的不会比实际到账多
export function getTopupBonusAmount(bonusConfig, amount) {
  const percent = getTopupBonusPercent(bonusConfig, amount);
  if (percent <= 0) return 0;
  return Math.floor(Number(amount) * percent + 1e-9) / 100;
}

// 有赠送的档位（按门槛从低到高），用于充值页的说明文字
export function getTopupBonusTiers(bonusConfig) {
  return normalizeTiers(bonusConfig)
    .filter((tier) => tier.percent > 0)
    .map((tier) => ({
      ...tier,
      percent: Math.min(tier.percent, MAX_PERCENT),
    }));
}

// 只有易支付（支付宝/微信/自定义易支付通道）下单时后端才记赠送（controller.RequestEpay 写 bonus_quota）；
// Stripe、Waffo、Creem 都不送，前端不能给这些方式显示赠送
export function isBonusPayMethod(type) {
  if (!type) return false;
  const value = String(type);
  return (
    value !== 'stripe' &&
    value !== 'waffo_pancake' &&
    !value.startsWith('waffo:')
  );
}

export function formatBonusPercent(percent) {
  return `${Number(percent.toFixed(2))}%`;
}
