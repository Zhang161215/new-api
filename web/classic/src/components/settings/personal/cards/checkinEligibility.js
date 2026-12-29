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

import { getQuotaPerUnit, renderQuota } from '../../../../helpers';

// 倍数去掉无意义的尾随零：2 → "2"、1.5 → "1.5"
export const formatMultiplier = (v) =>
  String(Number(Number(v || 0).toFixed(2)));

// 开箱后的宝箱材质：把单日额度区间三等分为铜、银、金，超过单日上限（只有翻倍日能拿到）是红宝箱
export const openChestKind = (quota, data) => {
  const min = data?.min_quota || 0;
  const max = data?.max_quota || 0;
  if (!quota || max <= 0) return 'bronze-open';
  if (quota > max) return 'royal-open';
  const step = (max - min) / 3;
  if (quota >= max - step) return 'gold-open';
  return quota >= min + step ? 'silver-open' : 'bronze-open';
};

// 签到资格：入口卡片和签到日历共用，避免两边各判一次后走偏。
// 已消耗按「分」向下取整再算差额，免得显示「已消耗 $20.00」却还不能签到。
export const getCheckinEligibility = (data) => {
  const need = data?.min_usage_quota || 0;
  const used = data?.user_usage_quota || 0;
  const perUnit = getQuotaPerUnit();
  const cent = Number.isFinite(perUnit) && perUnit > 0 ? perUnit / 100 : 5000;
  const usedShown = Math.floor(used / cent) * cent;
  return {
    topupOk: data?.topup_eligible !== false,
    usageOk: data?.usage_eligible !== false,
    ok: data?.topup_eligible !== false && data?.usage_eligible !== false,
    hasUsageRule: need > 0,
    days: data?.usage_days || 30,
    needText: renderQuota(need, 2),
    usedText: usedShown > 0 ? renderQuota(usedShown, 2) : renderQuota(0, 2),
    gapText: renderQuota(Math.max(need - usedShown, 0), 2),
    rewardText:
      (data?.usage_reward || 0) >= cent
        ? renderQuota(data.usage_reward, 2)
        : '',
    percent: need > 0 ? Math.min((used / need) * 100, 100) : 100,
  };
};
