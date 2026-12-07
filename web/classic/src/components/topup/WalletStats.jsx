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
本站 12-07：钱包页顶部余额主卡片。
余额是这一页最重要的数字，单独做成整块品牌色卡片当视觉重点；
历史消耗、请求次数降为右侧的次要信息。
*/

import React from 'react';
import { Skeleton } from '@douyinfe/semi-ui';
import { Activity, BarChart3, Wallet } from 'lucide-react';

const WalletStats = ({ t, user, renderQuota, loading }) => {
  const side = [
    {
      key: 'used',
      icon: <BarChart3 size={14} />,
      label: t('历史消耗'),
      value: renderQuota(user?.used_quota || 0),
    },
    {
      key: 'requests',
      icon: <Activity size={14} />,
      label: t('请求次数'),
      value: (user?.request_count || 0).toLocaleString(),
    },
  ];
  return (
    <div className='wallet-hero'>
      <div className='wallet-hero-main'>
        <div className='wallet-hero-label'>
          <Wallet size={15} />
          <span>{t('当前余额')}</span>
        </div>
        {loading ? (
          <Skeleton.Title
            style={{ width: 180, height: 40, marginTop: 10, opacity: 0.4 }}
          />
        ) : (
          <div className='wallet-hero-value'>
            {renderQuota(user?.quota || 0)}
          </div>
        )}
        <div className='wallet-hero-hint'>{t('可用于调用的余额')}</div>
      </div>
      <div className='wallet-hero-side'>
        {side.map((item) => (
          <div className='wallet-hero-stat' key={item.key}>
            <div className='wallet-hero-stat-label'>
              {item.icon}
              <span className='truncate'>{item.label}</span>
            </div>
            <div className='wallet-hero-stat-value'>
              {loading ? '-' : item.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default WalletStats;
