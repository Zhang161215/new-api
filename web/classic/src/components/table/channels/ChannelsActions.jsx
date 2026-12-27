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
import { Button, Dropdown, Modal, Select, Switch } from '@douyinfe/semi-ui';
import { ListChecks, MoreHorizontal, Plus, Tag } from 'lucide-react';

const ToggleItem = ({ icon, label, checked, onChange }) => (
  <label className='flex cursor-pointer items-center gap-1.5 text-xs text-semi-color-text-1'>
    {icon}
    {label}
    <Switch
      size='small'
      checked={checked}
      onChange={onChange}
      aria-label={label}
    />
  </label>
);

// 标题行：批量操作 / 标签模式开关、排序、添加渠道、⋯ 全局操作
const ChannelsActions = ({
  testAllChannels,
  fixChannelsAbilities,
  updateAllChannelsBalance,
  deleteAllDisabledChannels,
  applyAllUpstreamUpdates,
  detectAllUpstreamUpdates,
  detectAllUpstreamUpdatesLoading,
  applyAllUpstreamUpdatesLoading,
  idSort,
  setIdSort,
  enableBatchDelete,
  setEnableBatchDelete,
  setSelectedChannels,
  enableTagMode,
  setEnableTagMode,
  loadChannels,
  pageSize,
  setActivePage,
  setEditingChannel,
  setShowEdit,
  t,
}) => {
  const ask = (title, content, onOk, danger) => () =>
    Modal.confirm({
      title,
      content,
      onOk: () => onOk(),
      centered: true,
      okButtonProps: danger ? { type: 'danger' } : undefined,
    });

  const menu = (
    <Dropdown.Menu>
      <Dropdown.Item
        onClick={ask(
          t('测试所有未手动禁用渠道'),
          t('确定要测试所有未手动禁用渠道吗？'),
          testAllChannels,
        )}
      >
        {t('测试所有未手动禁用渠道')}
      </Dropdown.Item>
      <Dropdown.Item
        onClick={ask(
          t('更新所有已启用通道余额'),
          t('确定要更新所有已启用通道余额吗？'),
          updateAllChannelsBalance,
        )}
      >
        {t('更新所有已启用通道余额')}
      </Dropdown.Item>
      <Dropdown.Divider />
      <Dropdown.Item
        disabled={detectAllUpstreamUpdatesLoading}
        onClick={ask(
          t('检测全部渠道上游更新'),
          t('确定要仅检测全部渠道上游模型更新吗？（不执行新增/删除）'),
          detectAllUpstreamUpdates,
        )}
      >
        {t('检测全部渠道上游更新')}
      </Dropdown.Item>
      <Dropdown.Item
        disabled={applyAllUpstreamUpdatesLoading}
        onClick={ask(
          t('处理全部渠道上游更新'),
          t('确定要对全部渠道执行上游模型更新吗？'),
          applyAllUpstreamUpdates,
        )}
      >
        {t('处理全部渠道上游更新')}
      </Dropdown.Item>
      <Dropdown.Divider />
      <Dropdown.Item
        onClick={ask(
          t('确定是否要修复数据库一致性？'),
          t('进行该操作时，可能导致渠道访问错误，请仅在数据库出现问题时使用'),
          fixChannelsAbilities,
        )}
      >
        {t('修复数据库一致性')}
      </Dropdown.Item>
      <Dropdown.Item
        type='danger'
        onClick={ask(
          t('确定是否要删除禁用通道？'),
          t('此修改将不可逆'),
          deleteAllDisabledChannels,
          true,
        )}
      >
        {t('删除禁用通道')}
      </Dropdown.Item>
    </Dropdown.Menu>
  );

  return (
    <div className='flex flex-wrap items-center justify-between gap-2'>
      <h1 className='m-0 text-lg font-semibold leading-8 text-semi-color-text-0'>
        {t('渠道管理')}
      </h1>
      <div className='flex flex-wrap items-center gap-2'>
        <div className='flex h-8 items-center gap-3 rounded-lg border border-semi-color-border px-3'>
          <ToggleItem
            icon={<ListChecks size={14} />}
            label={t('批量操作')}
            checked={enableBatchDelete}
            onChange={(v) => {
              localStorage.setItem('enable-batch-delete', String(v));
              setEnableBatchDelete(v);
              if (!v) setSelectedChannels([]);
            }}
          />
          <span className='h-4 w-px bg-semi-color-border' />
          <ToggleItem
            icon={<Tag size={14} />}
            label={t('标签模式')}
            checked={enableTagMode}
            onChange={(v) => {
              localStorage.setItem('enable-tag-mode', String(v));
              setEnableTagMode(v);
              setActivePage(1);
              loadChannels(1, pageSize, idSort, v);
            }}
          />
        </div>
        <Select
          value={idSort ? 'id' : 'priority'}
          aria-label={t('排序')}
          style={{ width: 144 }}
          onChange={(v) => {
            const next = v === 'id';
            localStorage.setItem('id-sort', String(next));
            setIdSort(next);
            setActivePage(1);
            loadChannels(1, pageSize, next, enableTagMode);
          }}
        >
          <Select.Option value='priority'>{t('按优先级排序')}</Select.Option>
          <Select.Option value='id'>{t('按 ID 排序')}</Select.Option>
        </Select>
        <Button
          theme='solid'
          type='primary'
          icon={<Plus size={15} />}
          onClick={() => {
            setEditingChannel({ id: undefined });
            setShowEdit(true);
          }}
        >
          {t('添加渠道')}
        </Button>
        <Dropdown
          trigger='click'
          position='bottomRight'
          clickToHide
          render={menu}
        >
          <Button
            type='tertiary'
            theme='outline'
            icon={<MoreHorizontal size={16} />}
            loading={
              detectAllUpstreamUpdatesLoading || applyAllUpstreamUpdatesLoading
            }
            aria-label={t('更多操作')}
          />
        </Dropdown>
      </div>
    </div>
  );
};

export default ChannelsActions;
