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
import { Button, Input, Select } from '@douyinfe/semi-ui';
import { IconSearch } from '@douyinfe/semi-icons';

const UsersFilters = ({
  filters,
  updateFilters,
  resetFilters,
  search,
  groupOptions,
  loading,
  t,
}) => {
  const select = (field, label, width, optionList, extra) => (
    <Select
      size='small'
      value={filters[field]}
      aria-label={label}
      optionList={optionList}
      onChange={(v) => updateFilters({ [field]: v ?? '' })}
      className={`w-full ${width}`}
      {...extra}
    />
  );

  return (
    <div className='flex flex-col md:flex-row md:flex-wrap md:justify-end items-center gap-2 w-full md:w-auto'>
      <div className='w-full md:w-56'>
        <Input
          size='small'
          value={filters.keyword}
          prefix={<IconSearch />}
          placeholder={t('支持搜索用户的 ID、用户名、显示名称和邮箱地址')}
          showClear
          onChange={(v) => updateFilters({ keyword: v }, 500)}
          onEnterPress={() => search()}
        />
      </div>
      <div className='grid grid-cols-2 gap-2 w-full md:flex md:w-auto'>
        {select(
          'group',
          t('选择分组'),
          'md:w-36',
          [{ label: t('全部分组'), value: '' }, ...groupOptions],
          { filter: true },
        )}
        {select('role', t('角色'), 'md:w-28', [
          { label: t('全部角色'), value: '' },
          { label: t('普通用户'), value: '1' },
          { label: t('管理员'), value: '10' },
          { label: t('超级管理员'), value: '100' },
        ])}
        {select('status', t('状态'), 'md:w-28', [
          { label: t('全部状态'), value: '' },
          { label: t('已启用'), value: '1' },
          { label: t('已禁用'), value: '2' },
          { label: t('已注销'), value: '-1' },
        ])}
        {select('sort', t('排序方式'), 'md:w-32', [
          { label: t('最新注册'), value: 'id:desc' },
          { label: t('最近登录'), value: 'last_login_at:desc' },
          { label: t('余额从高到低'), value: 'quota:desc' },
          { label: t('余额从低到高'), value: 'quota:asc' },
          { label: t('按分组排序'), value: 'group:asc' },
          { label: t('按用户名排序'), value: 'username:asc' },
        ])}
      </div>
      <div className='flex gap-2 w-full md:w-auto'>
        <Button
          size='small'
          type='tertiary'
          loading={loading}
          onClick={() => search()}
          className='flex-1 md:flex-initial'
        >
          {t('查询')}
        </Button>
        <Button
          size='small'
          type='tertiary'
          onClick={resetFilters}
          className='flex-1 md:flex-initial'
        >
          {t('重置')}
        </Button>
      </div>
    </div>
  );
};

export default UsersFilters;
