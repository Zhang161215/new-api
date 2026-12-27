/* 本站：用户端奖励等级条，只在开启阶梯比例后显示 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { buildSteps, formatMoney, formatPercent, stepIndexFor } from './tiers';

const TierLadder = ({ tier, basePercent }) => {
  const { t } = useTranslation();
  if (!tier?.enabled) return null;
  const steps = buildSteps(basePercent, tier.tiers);
  if (steps.length < 2) return null;

  const total = Number(tier.total || 0);
  const current = stepIndexFor(steps, total);
  const next = steps[current + 1];
  const from = steps[current].min_topup;
  const progress = next
    ? Math.min(100, Math.max(0, ((total - from) / (next.min_topup - from)) * 100))
    : 100;
  const basisText =
    tier.basis === 'self' ? t('我的累计充值') : t('好友累计充值');

  return (
    <div className='inv-tier'>
      <div className='inv-tier-head'>
        <span className='inv-tier-title'>{t('奖励等级')}</span>
        <span className='inv-muted-text inv-mono'>
          {basisText} {formatMoney(total)}
        </span>
      </div>
      <ol className='inv-tier-steps'>
        {steps.map((step, i) => (
          <li
            key={step.min_topup}
            className={`inv-tier-step${i === current ? ' is-current' : ''}${i < current ? ' is-done' : ''}`}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className='inv-tier-percent inv-mono'>
              {formatPercent(step.percent)}
            </span>
            <span className='inv-tier-min inv-mono'>
              {i === 0
                ? t('起始')
                : t('满 {{amount}}', { amount: formatMoney(step.min_topup) })}
            </span>
          </li>
        ))}
      </ol>
      <div className='inv-tier-bar' aria-hidden='true'>
        <span style={{ width: `${progress}%` }} />
      </div>
      <div className='inv-muted-text inv-mono'>
        {next
          ? t('再累计 {{amount}} 升到 {{p}}，达到后从下一笔充值起生效', {
              amount: formatMoney(next.min_topup - total),
              p: formatPercent(next.percent),
            })
          : t('已是最高等级')}
      </div>
    </div>
  );
};

export default TierLadder;
