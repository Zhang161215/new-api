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
本站 12-07：钱包页右侧的邀请奖励小卡片（参考新版前端 affiliate-rewards-card.tsx）。
完整功能（专属邀请码、已邀请用户、返利记录）在 /console/invite，这里只放概况、链接和划转。
*/

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input } from '@douyinfe/semi-ui';
import { ArrowRight, Copy, Gift } from 'lucide-react';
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
  const user = userState?.user;
  const affQuota = user?.aff_quota || 0;

  useEffect(() => {
    (async () => {
      try {
        const res = await API.get('/api/user/affiliate/config');
        if (res?.data?.success) setPercent(res.data.data?.percent ?? null);
      } catch (e) {
        // 拿不到比例就只显示通用文案
      }
    })();
  }, []);

  const stats = [
    [t('待使用收益'), renderQuota(affQuota)],
    [t('累计收益'), renderQuota(user?.aff_history_quota || 0)],
    [t('邀请人数'), String(user?.aff_count || 0)],
  ];

  return (
    <div className='wallet-card'>
      <div className='wallet-card-head'>
        <div className='wallet-card-title'>
          <span className='wallet-card-icon is-muted'>
            <Gift size={16} />
          </span>
          <div className='min-w-0'>
            <div className='wallet-card-name'>{t('邀请奖励')}</div>
            <div className='wallet-card-desc'>
              {percent
                ? t('好友每次充值，你可获得 {{p}}% 返利', { p: percent })
                : t('邀请好友充值获得返利')}
            </div>
          </div>
        </div>
        <Button
          theme='borderless'
          size='small'
          icon={<ArrowRight size={14} />}
          iconPosition='right'
          onClick={() => navigate('/console/invite')}
        >
          {t('管理')}
        </Button>
      </div>
      <div className='wallet-card-body wallet-card-body-tight'>
        <div className='wallet-invite-stats'>
          {stats.map(([label, value]) => (
            <div key={label} className='wallet-invite-stat'>
              <div className='wallet-invite-stat-label truncate'>{label}</div>
              <div className='wallet-invite-stat-value truncate'>{value}</div>
            </div>
          ))}
        </div>
        <div className='flex gap-2'>
          <Input value={affLink} readonly />
          <Button icon={<Copy size={14} />} onClick={handleAffLinkClick}>
            {t('复制')}
          </Button>
        </div>
        {affQuota > 0 && (
          <Button
            block
            theme='light'
            type='tertiary'
            disabled={!complianceConfirmed}
            onClick={() => setOpenTransfer(true)}
          >
            {t('把 {{amount}} 收益划转到余额', {
              amount: renderQuota(affQuota),
            })}
          </Button>
        )}
      </div>
    </div>
  );
};

export default InviteStrip;
