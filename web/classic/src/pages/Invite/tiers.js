// 奖励阶梯的前端计算，规则和后端 model/aff_tier.go 的 PercentFor 一致
export const TIER_BASIS = {
  invitees: '好友累计充值',
  self: '我的累计充值',
};

export const formatPercent = (p) => {
  const n = Number(p || 0);
  return `${Number(n.toFixed(2))}%`;
};

export const formatMoney = (v) =>
  `$${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

// 基础比例当第 0 档；比例不高于基础比例的档位不会生效，不展示
export const buildSteps = (basePercent, tiers) => [
  { min_topup: 0, percent: Number(basePercent || 0) },
  ...(tiers || []).filter((tier) => tier.percent > Number(basePercent || 0)),
];

export const stepIndexFor = (steps, total) => {
  let index = 0;
  steps.forEach((step, i) => {
    if (Number(total || 0) + 0.005 >= step.min_topup) index = i;
  });
  return index;
};
