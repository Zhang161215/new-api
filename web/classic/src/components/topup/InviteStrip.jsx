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
对齐新版 new-api features/wallet/components/affiliate-rewards-card.tsx：
底部单行三段通栏邀请奖励卡片（标题说明 | 三项统计 | 邀请链接 + 复制 + 划转 + 进入邀请管理）。
*/

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input } from '@douyinfe/semi-ui';
import { ArrowRight, Copy, Share2 } from 'lucide-react';
import { API } from '../../helpers';

const InviteStrip = ({
  t,
  userState,
  renderQuota,
  setOpenTransfer,
  affLink,
  handleAffLinkClick,
  complianceConfirmed = true,
}) => {
  const navigate = useNavigate();
  const [percent, setPercent] = useState(null);
  const [claimMinUsed, setClaimMinUsed] = useState(0);
  const user = userState?.user;
  const affQuota = user?.aff_quota || 0;

  useEffect(() => {
    (async () => {
      try {
        const res = await API.get('/api/user/affiliate/config');
        if (res?.data?.success) {
          setPercent(res.data.data?.percent ?? null);
          setClaimMinUsed(Number(res.data.data?.claim_min_used_quota || 0));
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  const stats = [
    [t('待使用收益'), renderQuota(affQuota)],
    [t('累计收益'), renderQuota(user?.aff_history_quota || 0)],
    [t('邀请人数'), String(user?.aff_count || 0)],
  ];

  return (
    <div className='wallet-card wallet-affiliate-bar'>
      <div className='wallet-aff-left'>
        <span className='wallet-icon-badge tone-violet'>
          <Share2 size={15} />
        </span>
        <div className='min-w-0'>
          <div className='wallet-card-name truncate'>{t('邀请奖励')}</div>
          <div className='wallet-card-desc truncate'>
            {percent
              ? claimMinUsed > 0
                ? t('好友充值即返 {{p}}%，累计消费满 {{min}} 后可转入余额', {
                    p: percent,
                    min: renderQuota(claimMinUsed),
                  })
                : t('好友充值即返 {{p}}%，可随时转入账户余额', { p: percent })
              : t('邀请好友注册充值获得返利，可随时转入余额')}
          </div>
        </div>
      </div>

      <div className='wallet-aff-stats'>
        {stats.map(([label, value]) => (
          <div key={label} className='wallet-aff-stat'>
            <div className='wallet-aff-stat-label truncate'>{label}</div>
            <div className='wallet-aff-stat-val truncate'>{value}</div>
          </div>
        ))}
      </div>

      <div className='wallet-aff-actions'>
        <Input
          value={affLink}
          readonly
          className='wallet-aff-input'
        />
        <Button
          theme='outline'
          type='tertiary'
          icon={<Copy size={14} />}
          onClick={handleAffLinkClick}
          aria-label={t('复制邀请链接')}
        />
        {affQuota > 0 && (
          <Button
            theme='solid'
            disabled={!complianceConfirmed}
            onClick={() => setOpenTransfer(true)}
          >
            {t('划转')}
          </Button>
        )}
        <Button
          theme='borderless'
          type='tertiary'
          icon={<ArrowRight size={14} />}
          iconPosition='right'
          onClick={() => navigate('/console/invite')}
        >
          {t('管理')}
        </Button>
      </div>
    </div>
  );
};

export default InviteStrip;
