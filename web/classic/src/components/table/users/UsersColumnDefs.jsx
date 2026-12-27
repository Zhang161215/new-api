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

import React from 'react';
import {
  Button,
  Space,
  Tag,
  Tooltip,
  Progress,
  Popover,
  Typography,
  Dropdown,
} from '@douyinfe/semi-ui';
import { IconMore } from '@douyinfe/semi-icons';
import {
  isRoot,
  renderGroup,
  renderNumber,
  renderQuota,
} from '../../../helpers';
import { TimeText } from '../tokens/TokensColumnDefs';

/**
 * Render user role
 */
const renderRole = (role, t) => {
  switch (role) {
    case 1:
      return (
        <Tag color='blue' shape='circle'>
          {t('普通用户')}
        </Tag>
      );
    case 10:
      return (
        <Tag color='yellow' shape='circle'>
          {t('管理员')}
        </Tag>
      );
    case 100:
      return (
        <Tag color='orange' shape='circle'>
          {t('超级管理员')}
        </Tag>
      );
    default:
      return (
        <Tag color='red' shape='circle'>
          {t('未知身份')}
        </Tag>
      );
  }
};

/**
 * 用户名，下面小字放显示名称、邮箱和备注
 */
const renderUsername = (text, record) => {
  const { remark, email } = record;
  const displayName =
    record.display_name && record.display_name !== text
      ? record.display_name
      : '';
  return (
    <div className='flex flex-col' style={{ maxWidth: 220 }}>
      <Typography.Text
        strong
        ellipsis={{ showTooltip: true }}
        style={{ maxWidth: 220 }}
      >
        {text}
      </Typography.Text>
      {displayName || email ? (
        <Typography.Text
          type='tertiary'
          size='small'
          ellipsis={{ showTooltip: true }}
          style={{ maxWidth: 220 }}
        >
          {[displayName, email].filter(Boolean).join(' · ')}
        </Typography.Text>
      ) : null}
      {remark ? (
        <div className='flex items-center gap-1'>
          <span
            className='h-2 w-2 flex-shrink-0 rounded-full'
            style={{ backgroundColor: '#10b981' }}
          />
          <Typography.Text
            type='secondary'
            size='small'
            ellipsis={{ showTooltip: true }}
            style={{ maxWidth: 206 }}
          >
            {remark}
          </Typography.Text>
        </div>
      ) : null}
    </div>
  );
};

/**
 * Render user statistics
 */
const renderStatistics = (record, t) => {
  const isDeleted = record.DeletedAt !== null;

  // Determine tag text & color like original status column
  let tagColor = 'grey';
  let tagText = t('未知状态');
  if (isDeleted) {
    tagColor = 'red';
    tagText = t('已注销');
  } else if (record.status === 1) {
    tagColor = 'green';
    tagText = t('已启用');
  } else if (record.status === 2) {
    tagColor = 'red';
    tagText = t('已禁用');
  }

  const content = (
    <Tag color={tagColor} shape='circle' size='small'>
      {tagText}
    </Tag>
  );

  const tooltipContent = (
    <div className='text-xs'>
      <div>
        {t('调用次数')}: {renderNumber(record.request_count)}
      </div>
    </div>
  );

  return (
    <Tooltip content={tooltipContent} position='top'>
      {content}
    </Tooltip>
  );
};

// Render separate quota usage column
const renderQuotaUsage = (text, record, t) => {
  const { Paragraph } = Typography;
  const used = parseInt(record.used_quota) || 0;
  const remain = parseInt(record.quota) || 0;
  const total = used + remain;
  const percent =
    total > 0 ? Math.min(100, Math.max(0, (remain / total) * 100)) : 0;
  const popoverContent = (
    <div className='text-xs p-2'>
      <Paragraph copyable={{ content: renderQuota(used) }}>
        {t('已用额度')}: {renderQuota(used)}
      </Paragraph>
      <Paragraph copyable={{ content: renderQuota(remain) }}>
        {t('剩余额度')}: {renderQuota(remain)} ({percent.toFixed(0)}%)
      </Paragraph>
      <Paragraph copyable={{ content: renderQuota(total) }}>
        {t('总额度')}: {renderQuota(total)}
      </Paragraph>
    </div>
  );
  return (
    <Popover content={popoverContent} position='top'>
      <div className='tabular-nums' style={{ width: 120 }}>
        <div className='flex items-baseline justify-between gap-2 whitespace-nowrap'>
          <span
            className={
              remain > 0 ? 'text-semi-color-text-0' : 'text-semi-color-danger'
            }
          >
            {renderQuota(remain)}
          </span>
          <span className='text-xs text-semi-color-text-2'>
            {renderQuota(total)}
          </span>
        </div>
        <Progress
          percent={percent}
          showInfo={false}
          aria-label='quota usage'
          style={{ width: '100%', marginTop: 4, marginBottom: 0 }}
        />
      </div>
    </Popover>
  );
};

/**
 * Render invite information
 */
const renderInviteInfo = (text, record, t) => {
  // 优先使用 invited_total（含软删，实时统计，与详情页同口径），
  // 缺失则回退到 aff_count。
  const invitedCount =
    record.invited_total !== undefined && record.invited_total !== null
      ? record.invited_total
      : record.aff_count;
  return (
    <div className='flex flex-col items-start gap-1'>
      <Space spacing={2}>
        <Tooltip content={t('邀请总数（实时统计，含已注销/删除用户）')}>
          <Tag color='white' shape='circle' className='!text-xs'>
            {t('邀请')}: {renderNumber(invitedCount)}
          </Tag>
        </Tooltip>
        <Tag color='white' shape='circle' className='!text-xs'>
          {t('收益')}: {renderQuota(record.aff_history_quota)}
        </Tag>
      </Space>
      {record.inviter_id ? (
        <Tag color='white' shape='circle' className='!text-xs'>
          {t('邀请人')}: {record.inviter_id}
        </Tag>
      ) : null}
    </div>
  );
};

// 注册和最后登录合成一列，悬停看完整时间
const renderTimes = (record, t) => (
  <div className='grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-xs'>
    <span className='text-semi-color-text-2'>{t('注册')}</span>
    <TimeText ts={record.created_at} t={t} />
    <span className='text-semi-color-text-2'>{t('登录')}</span>
    <TimeText ts={record.last_login_at} t={t} />
  </div>
);

/**
 * Render operations column
 */
const renderOperations = (
  text,
  record,
  {
    setEditingUser,
    setShowEditUser,
    showPromoteModal,
    showDemoteModal,
    showEnableDisableModal,
    showDeleteModal,
    showUserInvitesModal,
    showResetPasskeyModal,
    showResetTwoFAModal,
    showUserSubscriptionsModal,
    showUserReceiptsModal,
    t,
  },
) => {
  if (record.DeletedAt !== null) {
    return <></>;
  }

  // 后端规则：超级管理员不能被禁用、注销；提升降级只有超级管理员能做
  const root = isRoot();
  const manageable = record.role < 100 && (root || record.role < 10);

  const moreMenu = [
    {
      node: 'item',
      name: t('邀请明细'),
      onClick: () => showUserInvitesModal(record),
    },
    {
      node: 'divider',
    },
    {
      node: 'item',
      name: t('订阅管理'),
      onClick: () => showUserSubscriptionsModal(record),
    },
    {
      node: 'item',
      name: t('开具收据'),
      onClick: () => showUserReceiptsModal(record),
    },
    {
      node: 'divider',
    },
    {
      node: 'item',
      name: t('重置 Passkey'),
      onClick: () => showResetPasskeyModal(record),
    },
    {
      node: 'item',
      name: t('重置 2FA'),
      onClick: () => showResetTwoFAModal(record),
    },
    ...(manageable
      ? [
          { node: 'divider' },
          {
            node: 'item',
            name: t('注销'),
            type: 'danger',
            onClick: () => showDeleteModal(record),
          },
        ]
      : []),
  ];

  return (
    <Space>
      {!manageable ? null : record.status === 1 ? (
        <Button
          type='danger'
          size='small'
          onClick={() => showEnableDisableModal(record, 'disable')}
        >
          {t('禁用')}
        </Button>
      ) : (
        <Button
          size='small'
          onClick={() => showEnableDisableModal(record, 'enable')}
        >
          {t('启用')}
        </Button>
      )}
      <Button
        type='tertiary'
        size='small'
        onClick={() => {
          setEditingUser(record);
          setShowEditUser(true);
        }}
      >
        {t('编辑')}
      </Button>
      {root && record.role < 10 ? (
        <Button
          type='warning'
          size='small'
          onClick={() => showPromoteModal(record)}
        >
          {t('提升')}
        </Button>
      ) : null}
      {root && record.role === 10 ? (
        <Button
          type='secondary'
          size='small'
          onClick={() => showDemoteModal(record)}
        >
          {t('降级')}
        </Button>
      ) : null}
      <Dropdown menu={moreMenu} trigger='click' position='bottomRight'>
        <Button
          type='tertiary'
          size='small'
          icon={<IconMore />}
          aria-label={t('更多')}
        />
      </Dropdown>
    </Space>
  );
};

/**
 * Get users table column definitions
 */
export const getUsersColumns = ({
  t,
  setEditingUser,
  setShowEditUser,
  showPromoteModal,
  showDemoteModal,
  showEnableDisableModal,
  showDeleteModal,
  showUserInvitesModal,
  showResetPasskeyModal,
  showResetTwoFAModal,
  showUserSubscriptionsModal,
  showUserReceiptsModal,
}) => {
  return [
    {
      title: 'ID',
      dataIndex: 'id',
    },
    {
      title: t('用户名'),
      dataIndex: 'username',
      render: (text, record) => renderUsername(text, record),
    },
    {
      title: t('状态'),
      dataIndex: 'info',
      render: (_, record) => renderStatistics(record, t),
    },
    {
      title: t('剩余额度/总额度'),
      key: 'quota_usage',
      render: (text, record) => renderQuotaUsage(text, record, t),
    },
    {
      title: t('分组'),
      dataIndex: 'group',
      render: (text, record, index) => {
        return <div>{renderGroup(text)}</div>;
      },
    },
    {
      title: t('角色'),
      dataIndex: 'role',
      render: (text, record, index) => {
        return <div>{renderRole(text, t)}</div>;
      },
    },
    {
      title: t('时间'),
      dataIndex: 'created_at',
      render: (_, record) => renderTimes(record, t),
    },
    {
      title: t('邀请信息'),
      dataIndex: 'invite',
      render: (text, record, index) => renderInviteInfo(text, record, t),
    },
    {
      title: t('操作'),
      dataIndex: 'operate',
      fixed: 'right',
      render: (text, record, index) =>
        renderOperations(text, record, {
          setEditingUser,
          setShowEditUser,
          showPromoteModal,
          showDemoteModal,
          showEnableDisableModal,
          showDeleteModal,
          showUserInvitesModal,
          showResetPasskeyModal,
          showResetTwoFAModal,
          showUserSubscriptionsModal,
          showUserReceiptsModal,
          t,
        }),
    },
  ];
};
