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
对齐新版 new-api features/profile/components/profile-header.tsx：
去掉旧版深青色封面图和红色余额角标，改为极简圆角边框资料卡 + 底部三列分隔数据条（与钱包页统一）。
*/

import React, { useState } from 'react';
import { Avatar, Tag } from '@douyinfe/semi-ui';
import {
  copy,
  isRoot,
  isAdmin,
  renderQuota,
  showSuccess,
  stringToColor,
} from '../../../../helpers';
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  WalletCards,
} from 'lucide-react';

const UserInfoHeader = ({ t, userState }) => {
  const [copiedId, setCopiedId] = useState(false);
  const user = userState?.user;
  const username = user?.username || '';
  const displayName = user?.display_name || username || '-';

  const avatarText = (username || displayName || 'NA').slice(0, 2).toUpperCase();

  const roleLabel = isRoot()
    ? t('超级管理员')
    : isAdmin()
      ? t('管理员')
      : t('普通用户');

  const handleCopyId = async () => {
    if (!user?.id) return;
    if (await copy(String(user.id))) {
      setCopiedId(true);
      showSuccess(t('已复制用户 ID'));
      window.setTimeout(() => setCopiedId(false), 1500);
    }
  };

  const stats = [
    {
      key: 'balance',
      label: t('当前余额'),
      value: renderQuota(user?.quota || 0),
      desc: t('可用于调用的剩余额度'),
      icon: <WalletCards size={15} />,
      iconBg: 'rgba(16, 185, 129, 0.12)',
      iconColor: '#10b981',
    },
    {
      key: 'used',
      label: t('历史消耗'),
      value: renderQuota(user?.used_quota || 0),
      desc: t('累计已消耗额度'),
      icon: <BarChart3 size={15} />,
      iconBg: 'rgba(14, 165, 233, 0.12)',
      iconColor: '#0ea5e9',
    },
    {
      key: 'requests',
      label: t('API 请求'),
      value: (user?.request_count || 0).toLocaleString(),
      desc: t('累计调用请求次数'),
      icon: <Activity size={15} />,
      iconBg: 'rgba(139, 92, 246, 0.12)',
      iconColor: '#8b5cf6',
    },
  ];

  return (
    <div
      className='rounded-2xl overflow-hidden border'
      style={{
        background: 'var(--semi-color-bg-2)',
        borderColor: 'var(--semi-color-border)',
      }}
    >
      {/* 上半部：用户基础资料 */}
      <div className='p-4 sm:p-5 flex items-center gap-3.5 sm:gap-4'>
        <Avatar
          size='large'
          shape='square'
          color={stringToColor(username || 'user')}
          style={{
            width: 56,
            height: 56,
            borderRadius: 14,
            fontSize: 18,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {avatarText}
        </Avatar>

        <div className='min-w-0 flex-1'>
          <div className='flex flex-wrap items-center gap-2'>
            <h1
              className='m-0 text-xl sm:text-2xl font-semibold tracking-tight truncate'
              style={{ color: 'var(--semi-color-text-0)' }}
            >
              {displayName}
            </h1>
            <Tag size='small' color='grey' shape='circle'>
              {roleLabel}
            </Tag>
            {user?.id ? (
              <button
                type='button'
                onClick={handleCopyId}
                className='inline-flex items-center gap-1 h-5 px-2 rounded-full text-xs font-mono border cursor-pointer transition-opacity hover:opacity-80'
                style={{
                  background: 'rgba(14, 165, 233, 0.1)',
                  borderColor: 'rgba(14, 165, 233, 0.25)',
                  color: '#0284c7',
                }}
                title={t('点击复制用户 ID')}
              >
                <span>ID {user.id}</span>
                {copiedId ? <Check size={11} /> : <Copy size={11} />}
              </button>
            ) : null}
          </div>

          <div
            className='mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs sm:text-sm'
            style={{ color: 'var(--semi-color-text-2)' }}
          >
            {username && <span className='truncate'>@{username}</span>}
            {user?.email && (
              <>
                <span style={{ opacity: 0.4 }}>•</span>
                <span className='truncate'>{user.email}</span>
              </>
            )}
            <span style={{ opacity: 0.4 }}>•</span>
            <span className='truncate'>
              {t('分组')}: {user?.group || t('default')}
            </span>
          </div>
        </div>
      </div>

      {/* 下半部：三列分隔数据条（对齐新版 ProfileHeader / WalletStatsCard） */}
      <div
        className='grid grid-cols-3 border-t'
        style={{ borderColor: 'var(--semi-color-border)' }}
      >
        {stats.map((item, idx) => (
          <div
            key={item.key}
            className='min-w-0 px-3 py-3 sm:px-5 sm:py-4'
            style={
              idx > 0
                ? { borderLeft: '1px solid var(--semi-color-border)' }
                : undefined
            }
          >
            <div className='flex items-center gap-2'>
              <span
                className='inline-flex items-center justify-center rounded-lg flex-shrink-0'
                style={{
                  width: 28,
                  height: 28,
                  background: item.iconBg,
                  color: item.iconColor,
                }}
              >
                {item.icon}
              </span>
              <span
                className='text-xs font-medium truncate'
                style={{ color: 'var(--semi-color-text-2)' }}
              >
                {item.label}
              </span>
            </div>
            <div
              className='mt-2 font-mono text-base sm:text-2xl font-bold tracking-tight truncate'
              style={{
                color: 'var(--semi-color-text-0)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {item.value}
            </div>
            <div
              className='mt-0.5 text-xs hidden sm:block truncate'
              style={{ color: 'var(--semi-color-text-2)', opacity: 0.8 }}
            >
              {item.desc}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default UserInfoHeader;
