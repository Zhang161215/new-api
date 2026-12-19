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

import React, { useContext, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Tabs, TabPane } from '@douyinfe/semi-ui';
import { isAdmin } from '../../helpers';
import { StatusContext } from '../../context/Status';
import { useActualTheme } from '../../context/Theme';
import { useIsMobile } from '../../hooks/common/useIsMobile';

import RangeBar from './RangeBar';
import UsageTab from './UsageTab';
import ModelTab from './ModelTab';
import GroupTab from './GroupTab';
import UserTab from './UserTab';
import { SegmentedTabs } from './parts';
import { ensureVChartTheme } from './vizTheme';

import { useDashboardQuery } from '../../hooks/dashboard/useDashboardQuery';

// 数据看板：用量 + 调用分析（按模型 / 分组 / 用户）。
// 权限：普通用户只看自己的数据（/api/data/self），没有「按用户」维度、不能按用户名筛选；
// 管理员看全站（/api/data/），可以按用户名筛选、按用户分析（/api/data/users）。
const TAB_KEY = 'dashboard_tab';
const DIM_KEY = 'dashboard_dim';
const TABS = ['usage', 'analysis'];
const DIMS = ['models', 'groups', 'users'];

// 旧版的标签记录：总览挪到了概览页，模型 / 分组 / 用户合并成「调用分析」的维度
const LEGACY_TAB = {
  overview: ['usage'],
  models: ['analysis', 'models'],
  groups: ['analysis', 'groups'],
  users: ['analysis', 'users'],
};

function readSaved() {
  const savedTab = localStorage.getItem(TAB_KEY);
  const savedDim = localStorage.getItem(DIM_KEY);
  const legacy = LEGACY_TAB[savedTab];
  return {
    tab: legacy ? legacy[0] : TABS.includes(savedTab) ? savedTab : 'usage',
    dim: legacy?.[1] || (DIMS.includes(savedDim) ? savedDim : 'models'),
  };
}

const Dashboard = () => {
  const { t } = useTranslation();
  const [statusState] = useContext(StatusContext);
  const theme = useActualTheme();
  const isMobile = useIsMobile();
  const isAdminUser = isAdmin();
  const [searchParams, setSearchParams] = useSearchParams();

  const [state, setState] = useState(() => {
    const saved = readSaved();
    const qTab = searchParams.get('tab');
    const qDim = searchParams.get('dim');
    return {
      tab: TABS.includes(qTab) ? qTab : saved.tab,
      dim: DIMS.includes(qDim) ? qDim : saved.dim,
    };
  });
  const activeTab = state.tab;
  const activeDim = state.dim === 'users' && !isAdminUser ? 'models' : state.dim;

  const dash = useDashboardQuery({ isAdminUser, enabled: true });

  const update = (patch) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(TAB_KEY, next.tab);
      localStorage.setItem(DIM_KEY, next.dim);
      return next;
    });
    // 地址栏里的 ?tab= 只用于从概览页跳进来，切换后清掉，刷新时按本地记录恢复
    if (searchParams.has('tab') || searchParams.has('dim')) {
      setSearchParams({}, { replace: true });
    }
  };

  useEffect(() => {
    ensureVChartTheme();
  }, []);

  // 本站：缓存命中率管理员始终可见，普通用户看后台「日志设置」开关（默认不显示）
  const showCacheHitRate =
    isAdminUser || statusState?.status?.log_show_cache_hit_rate === true;
  const viewProps = {
    showCacheHitRate,
    data: dash.quotaData,
    buckets: dash.buckets,
    granularity: dash.query.granularity,
    rangeMinutes: dash.rangeMinutes,
    loading: dash.loading,
    loaded: dash.loaded,
    theme,
    t,
  };

  const dimOptions = [
    { value: 'models', label: t('按模型') },
    { value: 'groups', label: t('按分组') },
    ...(isAdminUser ? [{ value: 'users', label: t('按用户') }] : []),
  ];
  const dimSwitch =
    activeTab === 'analysis' ? (
      <SegmentedTabs
        value={activeDim}
        onChange={(v) => update({ dim: v })}
        options={dimOptions}
      />
    ) : null;

  return (
    <div className='h-full'>
      <Tabs
        type='line'
        activeKey={activeTab}
        onChange={(key) => update({ tab: key })}
        className='mb-3'
        // 手机上放不下一行（管理员有三个维度），单独占一行
        tabBarExtraContent={isMobile ? null : dimSwitch}
        lazyRender
      >
        <TabPane tab={t('用量')} itemKey='usage' />
        <TabPane tab={t('调用分析')} itemKey='analysis' />
      </Tabs>
      {isMobile && dimSwitch ? <div className='mb-3'>{dimSwitch}</div> : null}

      <RangeBar
        query={dash.query}
        isAdminUser={isAdminUser}
        loading={dash.loading || dash.userLoading}
        onPreset={dash.applyPreset}
        onCustom={dash.applyCustom}
        onRefresh={dash.refresh}
        isMobile={isMobile}
        t={t}
      />

      <div className='mb-4'>
        {activeTab === 'usage' && <UsageTab {...viewProps} />}
        {activeTab === 'analysis' && activeDim === 'models' && (
          <ModelTab {...viewProps} />
        )}
        {activeTab === 'analysis' && activeDim === 'groups' && (
          <GroupTab {...viewProps} isAdminUser={isAdminUser} />
        )}
        {activeTab === 'analysis' && activeDim === 'users' && isAdminUser && (
          <UserTab
            {...viewProps}
            data={dash.userData}
            loading={dash.userLoading}
            ensureUsers={dash.ensureUsers}
            onSelectUser={(username) => {
              dash.applyCustom({ username, preset: dash.query.preset });
              update({ tab: 'usage' });
            }}
          />
        )}
      </div>
    </div>
  );
};

export default Dashboard;
