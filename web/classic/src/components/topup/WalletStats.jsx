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
对齐新版 new-api features/wallet/components/wallet-stats-card.tsx：
极简三列分隔卡片（当前余额 / 历史消耗 / API 请求），柔和彩色图标徽章 + 等宽大数字。
*/

import React from 'react';
import { Skeleton } from '@douyinfe/semi-ui';
import { Activity, BarChart3, WalletCards } from 'lucide-react';

const WalletStats = ({ t, user, renderQuota, loading }) => {
  const stats = [
    {
      key: 'balance',
      tone: 'success',
      icon: <WalletCards size={15} />,
      label: t('当前余额'),
      value: renderQuota(user?.quota || 0),
      desc: t('可用于调用的剩余额度'),
    },
    {
      key: 'used',
      tone: 'info',
      icon: <BarChart3 size={15} />,
      label: t('历史消耗'),
      value: renderQuota(user?.used_quota || 0),
      desc: t('累计已消耗额度'),
    },
    {
      key: 'requests',
      tone: 'violet',
      icon: <Activity size={15} />,
      label: t('API 请求'),
      value: (user?.request_count || 0).toLocaleString(),
      desc: t('累计调用请求次数'),
    },
  ];

  return (
    <div className='wallet-stats-bar'>
      {stats.map((item) => (
        <div className='wallet-stat-cell' key={item.key}>
          <div className='wallet-stat-head'>
            <span className={`wallet-icon-badge tone-${item.tone}`}>
              {item.icon}
            </span>
            <span className='wallet-stat-label truncate'>{item.label}</span>
          </div>
          {loading ? (
            <Skeleton.Title style={{ width: 110, height: 26, marginTop: 10 }} />
          ) : (
            <div className='wallet-stat-value'>{item.value}</div>
          )}
          <div className='wallet-stat-desc'>{item.desc}</div>
        </div>
      ))}
    </div>
  );
};

export default WalletStats;
