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

import React, { useMemo, useState } from 'react';
import { Empty, Spin } from '@douyinfe/semi-ui';
import CardTable from '../../common/ui/CardTable';
import CardField from '../../common/ui/CardField';
import {
  IllustrationNoResult,
  IllustrationNoResultDark,
} from '@douyinfe/semi-illustrations';
import { getUsersColumns } from './UsersColumnDefs';
import PromoteUserModal from './modals/PromoteUserModal';
import DemoteUserModal from './modals/DemoteUserModal';
import EnableDisableUserModal from './modals/EnableDisableUserModal';
import DeleteUserModal from './modals/DeleteUserModal';
import ResetPasskeyModal from './modals/ResetPasskeyModal';
import ResetTwoFAModal from './modals/ResetTwoFAModal';
import UserSubscriptionsModal from './modals/UserSubscriptionsModal';
import UserInvitesModal from './modals/UserInvitesModal';
import UserReceiptsModal from './modals/UserReceiptsModal';

// 卡片视图里的一张用户卡，各字段直接复用表格列的渲染
const UserCard = ({ record, columns, t }) => {
  const cell = (key) => {
    const col = columns.find((c) => (c.key || c.dataIndex) === key);
    const value = record[col.dataIndex];
    return col.render ? col.render(value, record) : value;
  };
  const active = record.status === 1 && record.DeletedAt === null;
  return (
    <div
      className='flex flex-col gap-3 rounded-xl border border-semi-color-border p-4'
      style={{
        background: active
          ? 'var(--semi-color-bg-0)'
          : 'var(--semi-color-fill-0)',
      }}
    >
      <div className='flex items-start justify-between gap-2'>
        <div className='flex min-w-0 items-start gap-2'>
          <span className='text-semi-color-text-2'>#{record.id}</span>
          {cell('username')}
        </div>
        {cell('info')}
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        {cell('group')}
        {cell('role')}
      </div>
      <div className='grid grid-cols-2 gap-3'>
        <CardField label={t('剩余额度/总额度')}>
          {cell('quota_usage')}
        </CardField>
        <CardField label={t('时间')}>{cell('created_at')}</CardField>
      </div>
      <CardField label={t('邀请信息')}>{cell('invite')}</CardField>
      {record.DeletedAt === null ? (
        <div className='mt-auto border-t border-semi-color-border pt-3'>
          {cell('operate')}
        </div>
      ) : null}
    </div>
  );
};

const UsersTable = (usersData) => {
  const {
    users,
    loading,
    activePage,
    compactMode,
    view,
    isMobile,
    handleRow,
    setEditingUser,
    setShowEditUser,
    manageUser,
    refresh,
    resetUserPasskey,
    resetUserTwoFA,
    t,
  } = usersData;

  // Modal states
  const [showPromoteModal, setShowPromoteModal] = useState(false);
  const [showDemoteModal, setShowDemoteModal] = useState(false);
  const [showEnableDisableModal, setShowEnableDisableModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [modalUser, setModalUser] = useState(null);
  const [enableDisableAction, setEnableDisableAction] = useState('');
  const [showResetPasskeyModal, setShowResetPasskeyModal] = useState(false);
  const [showResetTwoFAModal, setShowResetTwoFAModal] = useState(false);
  const [showUserSubscriptionsModal, setShowUserSubscriptionsModal] =
    useState(false);
  const [showUserInvitesModal, setShowUserInvitesModal] = useState(false);
  const [showUserReceiptsModal, setShowUserReceiptsModal] = useState(false);

  // Modal handlers
  const showPromoteUserModal = (user) => {
    setModalUser(user);
    setShowPromoteModal(true);
  };

  const showDemoteUserModal = (user) => {
    setModalUser(user);
    setShowDemoteModal(true);
  };

  const showEnableDisableUserModal = (user, action) => {
    setModalUser(user);
    setEnableDisableAction(action);
    setShowEnableDisableModal(true);
  };

  const showDeleteUserModal = (user) => {
    setModalUser(user);
    setShowDeleteModal(true);
  };

  const showResetPasskeyUserModal = (user) => {
    setModalUser(user);
    setShowResetPasskeyModal(true);
  };

  const showResetTwoFAUserModal = (user) => {
    setModalUser(user);
    setShowResetTwoFAModal(true);
  };

  const showUserSubscriptionsUserModal = (user) => {
    setModalUser(user);
    setShowUserSubscriptionsModal(true);
  };

  const showUserInvitesUserModal = (user) => {
    setModalUser(user);
    setShowUserInvitesModal(true);
  };

  const showUserReceiptsUserModal = (user) => {
    setModalUser(user);
    setShowUserReceiptsModal(true);
  };

  // Modal confirm handlers
  const handlePromoteConfirm = () => {
    manageUser(modalUser.id, 'promote', modalUser);
    setShowPromoteModal(false);
  };

  const handleDemoteConfirm = () => {
    manageUser(modalUser.id, 'demote', modalUser);
    setShowDemoteModal(false);
  };

  const handleEnableDisableConfirm = () => {
    manageUser(modalUser.id, enableDisableAction, modalUser);
    setShowEnableDisableModal(false);
  };

  const handleResetPasskeyConfirm = async () => {
    await resetUserPasskey(modalUser);
    setShowResetPasskeyModal(false);
  };

  const handleResetTwoFAConfirm = async () => {
    await resetUserTwoFA(modalUser);
    setShowResetTwoFAModal(false);
  };

  // Get all columns
  const columns = useMemo(() => {
    return getUsersColumns({
      t,
      setEditingUser,
      setShowEditUser,
      showPromoteModal: showPromoteUserModal,
      showDemoteModal: showDemoteUserModal,
      showEnableDisableModal: showEnableDisableUserModal,
      showDeleteModal: showDeleteUserModal,
      showResetPasskeyModal: showResetPasskeyUserModal,
      showResetTwoFAModal: showResetTwoFAUserModal,
      showUserSubscriptionsModal: showUserSubscriptionsUserModal,
      showUserInvitesModal: showUserInvitesUserModal,
      showUserReceiptsModal: showUserReceiptsUserModal,
    });
  }, [
    t,
    setEditingUser,
    setShowEditUser,
    showPromoteUserModal,
    showDemoteUserModal,
    showEnableDisableUserModal,
    showDeleteUserModal,
    showResetPasskeyUserModal,
    showResetTwoFAUserModal,
    showUserSubscriptionsUserModal,
    showUserInvitesUserModal,
    showUserReceiptsUserModal,
  ]);

  // Handle compact mode by removing fixed positioning
  const tableColumns = useMemo(() => {
    return compactMode
      ? columns.map((col) => {
          if (col.dataIndex === 'operate') {
            const { fixed, ...rest } = col;
            return rest;
          }
          return col;
        })
      : columns;
  }, [compactMode, columns]);

  const empty = (
    <Empty
      image={<IllustrationNoResult style={{ width: 150, height: 150 }} />}
      darkModeImage={
        <IllustrationNoResultDark style={{ width: 150, height: 150 }} />
      }
      description={t('搜索无结果')}
      style={{ padding: 30 }}
    />
  );

  return (
    <>
      {isMobile || view === 'card' ? (
        <Spin spinning={loading}>
          {users.length === 0 ? (
            <div className='min-h-[200px]'>{loading ? null : empty}</div>
          ) : (
            <div className='grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3'>
              {users.map((record) => (
                <UserCard
                  key={record.id}
                  record={record}
                  columns={columns}
                  t={t}
                />
              ))}
            </div>
          )}
        </Spin>
      ) : (
        <CardTable
          columns={tableColumns}
          dataSource={users}
          scroll={compactMode ? undefined : { x: 'max-content' }}
          pagination={false}
          hidePagination={true}
          loading={loading}
          onRow={handleRow}
          empty={empty}
          className='users-table rounded-xl overflow-hidden'
          size='middle'
        />
      )}

      {/* Modal components */}
      <PromoteUserModal
        visible={showPromoteModal}
        onCancel={() => setShowPromoteModal(false)}
        onConfirm={handlePromoteConfirm}
        user={modalUser}
        t={t}
      />

      <DemoteUserModal
        visible={showDemoteModal}
        onCancel={() => setShowDemoteModal(false)}
        onConfirm={handleDemoteConfirm}
        user={modalUser}
        t={t}
      />

      <EnableDisableUserModal
        visible={showEnableDisableModal}
        onCancel={() => setShowEnableDisableModal(false)}
        onConfirm={handleEnableDisableConfirm}
        user={modalUser}
        action={enableDisableAction}
        t={t}
      />

      <DeleteUserModal
        visible={showDeleteModal}
        onCancel={() => setShowDeleteModal(false)}
        user={modalUser}
        users={users}
        activePage={activePage}
        refresh={refresh}
        manageUser={manageUser}
        t={t}
      />

      <ResetPasskeyModal
        visible={showResetPasskeyModal}
        onCancel={() => setShowResetPasskeyModal(false)}
        onConfirm={handleResetPasskeyConfirm}
        user={modalUser}
        t={t}
      />

      <ResetTwoFAModal
        visible={showResetTwoFAModal}
        onCancel={() => setShowResetTwoFAModal(false)}
        onConfirm={handleResetTwoFAConfirm}
        user={modalUser}
        t={t}
      />

      <UserSubscriptionsModal
        visible={showUserSubscriptionsModal}
        onCancel={() => setShowUserSubscriptionsModal(false)}
        user={modalUser}
        t={t}
        onSuccess={() => refresh?.()}
      />

      <UserInvitesModal
        visible={showUserInvitesModal}
        onCancel={() => setShowUserInvitesModal(false)}
        user={modalUser}
        t={t}
      />

      <UserReceiptsModal
        visible={showUserReceiptsModal}
        onCancel={() => setShowUserReceiptsModal(false)}
        user={modalUser}
        t={t}
      />
    </>
  );
};

export default UsersTable;
