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

import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import { ITEMS_PER_PAGE } from '../../constants';
import { useTableCompactMode } from '../common/useTableCompactMode';
import { useSecureVerification } from '../common/useSecureVerification';
import { securityResult, withProof } from '../../services/secureVerification';

const EMPTY_FILTERS = {
  keyword: '',
  group: '',
  role: '',
  status: '',
  sort: 'id:desc',
};

export const useUsersData = () => {
  const { t } = useTranslation();
  const [compactMode, setCompactMode] = useTableCompactMode('users');

  // 上游 rc.43：管理员改用户状态/角色、注销、重置 Passkey/2FA 都要先做安全验证，
  // proof 绑定目标用户（和操作），一次一用。页面里渲染 SecureVerificationModal 用 security。
  const security = useSecureVerification();
  const startAdminVerification = (apiCall, scope, context, description) =>
    security.startVerification(apiCall, {
      title: t('安全验证'),
      scope,
      context,
      description,
    });

  // State management
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activePage, setActivePage] = useState(1);
  const [pageSize, setPageSize] = useState(
    parseInt(localStorage.getItem('page-size')) || ITEMS_PER_PAGE,
  );
  const [groupOptions, setGroupOptions] = useState([]);
  const [userCount, setUserCount] = useState(0);

  // Modal states
  const [showAddUser, setShowAddUser] = useState(false);
  const [showEditUser, setShowEditUser] = useState(false);
  const [editingUser, setEditingUser] = useState({
    id: undefined,
  });

  // 筛选条件；支持 ?keyword= 深链（工单的用户面板会带过来）
  const [filters, setFilters] = useState(() => ({
    ...EMPTY_FILTERS,
    keyword: new URLSearchParams(window.location.search).get('keyword') || '',
  }));
  // 定时器和弹窗回调触发时要用最新的条件
  const latest = useRef({ filters, pageSize });
  const requestId = useRef(0);
  const timer = useRef(null);

  // Set user format with key field
  const setUserFormat = (users) => {
    for (let i = 0; i < users.length; i++) {
      users[i].key = users[i].id;
    }
    setUsers(users);
  };

  const loadUsers = async (page) => {
    clearTimeout(timer.current);
    const id = ++requestId.current;
    const { filters: f, pageSize: size } = latest.current;
    const [sortBy, sortOrder] = f.sort.split(':');
    // 参数逐个编码：邮箱里的 +、关键词里的 & # 原样拼进 URL 会被后端读成空格或截断
    const query = new URLSearchParams({
      p: String(page),
      page_size: String(size),
      sort_by: sortBy,
      sort_order: sortOrder,
    });
    const keyword = f.keyword.trim();
    const filtered = keyword || f.group || f.role || f.status;
    if (filtered) {
      query.set('keyword', keyword);
      query.set('group', f.group);
      query.set('role', f.role);
      query.set('status', f.status);
    }
    setLoading(true);
    try {
      const res = await API.get(
        `/api/user/${filtered ? 'search' : ''}?${query.toString()}`,
      );
      // 已经发了更新的查询，这次的结果作废
      if (id !== requestId.current) return;
      const { success, message, data } = res.data;
      if (success) {
        setActivePage(data.page);
        setUserCount(data.total);
        setUserFormat(data.items);
      } else {
        showError(message);
      }
    } catch (error) {
      if (id === requestId.current) showError(error);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  const search = () => loadUsers(1);

  const updateFilters = (patch, delay = 0) => {
    const next = { ...latest.current.filters, ...patch };
    latest.current.filters = next;
    setFilters(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(search, delay);
  };

  const resetFilters = () => updateFilters(EMPTY_FILTERS);

  // Manage user operations (promote, demote, enable, disable, delete)
  const MANAGE_DESCRIPTIONS = {
    promote: '提升为管理员前，请先验证身份。',
    demote: '取消管理员身份前，请先验证身份。',
    enable: '启用用户前，请先验证身份。',
    disable: '禁用用户前，请先验证身份。',
    delete: '注销用户前，请先验证身份。注销不可恢复。',
  };

  const applyManageResult = (userId, action, user) => {
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id !== userId) return u;
        if (action === 'delete') {
          return { ...u, DeletedAt: new Date() };
        }
        return { ...u, status: user?.status, role: user?.role };
      }),
    );
  };

  const manageUser = async (userId, action, record) => {
    const isDelete = action === 'delete';
    return startAdminVerification(
      async (proof) => {
        setLoading(true);
        try {
          const user = await securityResult(
            API.post(
              '/api/user/manage',
              { id: userId, action },
              withProof(proof),
            ),
            t('操作失败，请重试'),
          );
          showSuccess(t('操作成功完成！'));
          applyManageResult(userId, action, user);
        } finally {
          setLoading(false);
        }
      },
      isDelete ? 'admin.user.delete' : 'admin.user.manage',
      isDelete ? { user_id: userId } : { user_id: userId, action },
      t(MANAGE_DESCRIPTIONS[action] || '请先验证身份。'),
    );
  };

  const resetUserPasskey = async (user) => {
    if (!user) {
      return;
    }
    return startAdminVerification(
      async (proof) => {
        await securityResult(
          API.delete(`/api/user/${user.id}/reset_passkey`, withProof(proof)),
          t('操作失败，请重试'),
        );
        showSuccess(t('Passkey 已重置'));
      },
      'admin.user.passkey.reset',
      { user_id: user.id },
      t('重置该用户的 Passkey 前，请先验证身份。'),
    );
  };

  const resetUserTwoFA = async (user) => {
    if (!user) {
      return;
    }
    return startAdminVerification(
      async (proof) => {
        await securityResult(
          API.delete(`/api/user/${user.id}/2fa`, withProof(proof)),
          t('操作失败，请重试'),
        );
        showSuccess(t('二步验证已重置'));
      },
      'admin.user.2fa.disable',
      { user_id: user.id },
      t('重置该用户的两步验证前，请先验证身份。'),
    );
  };

  const handlePageChange = (page) => {
    setActivePage(page);
    loadUsers(page);
  };

  const handlePageSizeChange = (size) => {
    localStorage.setItem('page-size', size + '');
    latest.current.pageSize = size;
    setPageSize(size);
    search();
  };

  // 禁用、注销的整行变灰；--row-tint 给固定的操作列叠同样的颜色
  const handleRow = (record) => {
    if (record.DeletedAt !== null || record.status !== 1) {
      return {
        style: {
          background:
            'linear-gradient(var(--semi-color-fill-0), var(--semi-color-fill-0)) var(--semi-color-bg-1)',
          '--row-tint': 'var(--semi-color-fill-0)',
        },
      };
    }
    return {};
  };

  const refresh = (page = activePage) => loadUsers(page);

  // Fetch groups data
  const fetchGroups = async () => {
    try {
      let res = await API.get(`/api/group/`);
      if (res === undefined) {
        return;
      }
      setGroupOptions(
        res.data.data.map((group) => ({
          label: group,
          value: group,
        })),
      );
    } catch (error) {
      showError(error.message);
    }
  };

  // Modal control functions
  const closeAddUser = () => {
    setShowAddUser(false);
  };

  const closeEditUser = () => {
    setShowEditUser(false);
    setEditingUser({
      id: undefined,
    });
  };

  useEffect(() => {
    search();
    fetchGroups();
    return () => clearTimeout(timer.current);
  }, []);

  return {
    security,
    // Data state
    users,
    loading,
    activePage,
    pageSize,
    userCount,
    groupOptions,

    // Modal state
    showAddUser,
    showEditUser,
    editingUser,
    setShowAddUser,
    setShowEditUser,
    setEditingUser,

    // Filter state
    filters,
    updateFilters,
    resetFilters,
    search,

    // UI state
    compactMode,
    setCompactMode,

    // Actions
    manageUser,
    resetUserPasskey,
    resetUserTwoFA,
    handlePageChange,
    handlePageSizeChange,
    handleRow,
    refresh,
    closeAddUser,
    closeEditUser,

    // Translation
    t,
  };
};
