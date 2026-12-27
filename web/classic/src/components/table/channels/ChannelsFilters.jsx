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

import React, { useEffect, useRef, useState } from 'react';
import { Button, Dropdown, Input, Tooltip } from '@douyinfe/semi-ui';
import {
  CirclePlus,
  LayoutGrid,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import { CHANNEL_OPTIONS } from '../../../constants';
import { getChannelIcon } from '../../../helpers';
import { CheckMark } from '../tokens/TokensFilters';
import { CHANNEL_COLUMN_OPTIONS } from './ChannelsColumnDefs';

const DEBOUNCE_MS = 500;

// 单选筛选：按钮上显示当前选的，弹层里可搜索，再点一次取消
const FilterDropdown = ({ label, value, options, onChange, t }) => {
  const [query, setQuery] = useState('');
  const chosen = options.find((o) => o.value === value);
  const shown = options.filter((o) =>
    o.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Dropdown
      trigger='click'
      position='bottomLeft'
      clickToHide
      onVisibleChange={(v) => !v && setQuery('')}
      render={
        <div className='w-60'>
          {options.length > 6 ? (
            <div
              className='border-b border-semi-color-border p-1.5'
              onClick={(e) => e.stopPropagation()}
            >
              <Input
                size='small'
                borderless
                prefix={
                  <Search
                    size={14}
                    className='ml-1 mr-1.5 text-semi-color-text-2'
                  />
                }
                placeholder={label}
                value={query}
                onChange={setQuery}
              />
            </div>
          ) : null}
          <Dropdown.Menu style={{ maxHeight: 320, overflowY: 'auto' }}>
            {shown.length === 0 ? (
              <div className='px-3 py-4 text-center text-xs text-semi-color-text-2'>
                {t('未找到结果')}
              </div>
            ) : (
              shown.map((o) => (
                <Dropdown.Item
                  key={o.value}
                  onClick={() => onChange(o.value === value ? null : o.value)}
                >
                  <span className='flex w-full items-center gap-2'>
                    <CheckMark checked={o.value === value} />
                    {o.icon}
                    <span className='min-w-0 flex-1 truncate'>{o.label}</span>
                    {o.count !== undefined ? (
                      <span className='text-xs tabular-nums text-semi-color-text-2'>
                        {o.count}
                      </span>
                    ) : null}
                  </span>
                </Dropdown.Item>
              ))
            )}
          </Dropdown.Menu>
        </div>
      }
    >
      <Button
        type='tertiary'
        theme='outline'
        className='!border-dashed'
        icon={<CirclePlus size={14} />}
      >
        <span className='inline-flex items-center'>
          {label}
          {chosen ? (
            <>
              <span className='mx-2 h-4 w-px bg-semi-color-border' />
              <span className='max-w-[140px] truncate rounded bg-semi-color-fill-1 px-1 text-xs font-normal text-semi-color-text-0'>
                {chosen.label}
              </span>
            </>
          ) : null}
        </span>
      </Button>
    </Dropdown>
  );
};

// 筛选行：名称 / 模型 / 状态 / 类型 / 分组，右边刷新、卡片或表格、查看
const ChannelsFilters = (props) => {
  const {
    formInitValues,
    setFormApi,
    refresh,
    enableTagMode,
    groupOptions,
    statusFilter,
    setStatusFilter,
    activeTypeKey,
    setActiveTypeKey,
    availableTypeKeys,
    channelTypeCounts,
    visibleColumns,
    handleColumnVisibilityChange,
    compactMode,
    setCompactMode,
    loading,
    searching,
    view,
    setView,
    isMobile,
    t,
  } = props;
  const [values, setValues] = useState(formInitValues);
  const valuesRef = useRef(formInitValues);
  const timerRef = useRef(null);
  // 定时器触发时要用最新的查询函数和条件
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    setFormApi({ getValues: () => valuesRef.current });
    return () => clearTimeout(timerRef.current);
  }, []);

  const query = (override = {}) => {
    clearTimeout(timerRef.current);
    const p = latest.current;
    p.setActivePage(1);
    p.searchChannels(
      p.enableTagMode,
      override.type ?? p.activeTypeKey,
      override.status ?? p.statusFilter,
      1,
      p.pageSize,
      p.idSort,
    );
  };
  const change = (patch, immediate) => {
    valuesRef.current = { ...valuesRef.current, ...patch };
    setValues(valuesRef.current);
    clearTimeout(timerRef.current);
    if (immediate) query();
    else timerRef.current = setTimeout(() => query(), DEBOUNCE_MS);
  };
  const changeStatus = (v) => {
    const next = v || 'all';
    localStorage.setItem('channel-status-filter', next);
    setStatusFilter(next);
    query({ status: next });
  };
  const changeType = (v) => {
    const next = v || 'all';
    setActiveTypeKey(next);
    query({ type: next });
  };
  const hasFilter =
    !!(values.searchKeyword || values.searchModel || values.searchGroup) ||
    statusFilter !== 'all' ||
    activeTypeKey !== 'all';
  const clearAll = () => {
    valuesRef.current = { ...formInitValues };
    setValues(valuesRef.current);
    localStorage.setItem('channel-status-filter', 'all');
    setStatusFilter('all');
    setActiveTypeKey('all');
    query({ status: 'all', type: 'all' });
  };

  const typeOptions = CHANNEL_OPTIONS.filter(
    (o) =>
      availableTypeKeys.includes(String(o.value)) ||
      String(o.value) === activeTypeKey,
  ).map((o) => ({
    value: String(o.value),
    label: o.label,
    icon: <span className='inline-flex'>{getChannelIcon(o.value)}</span>,
    count: channelTypeCounts[o.value] || 0,
  }));

  const cardView = view === 'card' && !enableTagMode;
  const viewMenu = (
    <Dropdown.Menu>
      <Dropdown.Title>{t('切换列')}</Dropdown.Title>
      {CHANNEL_COLUMN_OPTIONS.map(({ key, label }) => (
        <Dropdown.Item
          key={key}
          onClick={() =>
            handleColumnVisibilityChange(key, !visibleColumns[key])
          }
        >
          <span className='flex items-center gap-2'>
            <CheckMark checked={!!visibleColumns[key]} />
            {t(label)}
          </span>
        </Dropdown.Item>
      ))}
      <Dropdown.Divider />
      <Dropdown.Item onClick={() => setCompactMode(!compactMode)}>
        <span className='flex items-center gap-2'>
          <CheckMark checked={!!compactMode} />
          {t('紧凑列表')}
        </span>
      </Dropdown.Item>
    </Dropdown.Menu>
  );

  return (
    <div className='flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between'>
      <div className='flex flex-wrap items-center gap-2'>
        <div className='w-full md:w-60'>
          <Input
            placeholder={t('渠道ID，名称，密钥，API地址')}
            value={values.searchKeyword}
            onChange={(v) => change({ searchKeyword: v })}
            onEnterPress={() => query()}
            showClear
          />
        </div>
        <div className='w-full md:w-44'>
          <Input
            placeholder={t('按模型筛选')}
            value={values.searchModel}
            onChange={(v) => change({ searchModel: v })}
            onEnterPress={() => query()}
            showClear
          />
        </div>
        <FilterDropdown
          label={t('状态')}
          value={statusFilter === 'all' ? null : statusFilter}
          options={[
            { value: 'enabled', label: t('已启用') },
            { value: 'disabled', label: t('已禁用') },
          ]}
          onChange={changeStatus}
          t={t}
        />
        <FilterDropdown
          label={t('类型')}
          value={activeTypeKey === 'all' ? null : activeTypeKey}
          options={typeOptions}
          onChange={changeType}
          t={t}
        />
        <FilterDropdown
          label={t('分组')}
          value={values.searchGroup || null}
          options={groupOptions}
          onChange={(v) => change({ searchGroup: v || '' }, true)}
          t={t}
        />
        {hasFilter ? (
          <Button
            type='tertiary'
            theme='borderless'
            icon={<X size={14} />}
            onClick={clearAll}
          >
            {t('重置')}
          </Button>
        ) : null}
      </div>
      <div className='flex shrink-0 items-center gap-2'>
        {!isMobile && !cardView ? (
          <Dropdown trigger='click' position='bottomRight' render={viewMenu}>
            <Button
              type='tertiary'
              theme='outline'
              icon={<SlidersHorizontal size={14} />}
            >
              {t('查看')}
            </Button>
          </Dropdown>
        ) : null}
        <Tooltip content={t('刷新')}>
          <Button
            type='tertiary'
            theme='borderless'
            icon={
              <RefreshCw
                size={15}
                className={loading || searching ? 'animate-spin' : ''}
              />
            }
            aria-label={t('刷新')}
            onClick={() => refresh()}
          />
        </Tooltip>
        {!isMobile && !enableTagMode ? (
          <div className='flex h-8 items-center gap-0.5 rounded-lg border border-semi-color-border px-0.5'>
            {[
              ['table', Table2, t('表格视图')],
              ['card', LayoutGrid, t('卡片视图')],
            ].map(([key, Icon, tip]) => (
              <Tooltip key={key} content={tip}>
                <Button
                  size='small'
                  theme={view === key ? 'light' : 'borderless'}
                  type={view === key ? 'primary' : 'tertiary'}
                  icon={<Icon size={14} />}
                  aria-label={tip}
                  aria-pressed={view === key}
                  onClick={() => setView(key)}
                />
              </Tooltip>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default ChannelsFilters;
