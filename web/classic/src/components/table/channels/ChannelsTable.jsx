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
import { Checkbox, Empty, Spin } from '@douyinfe/semi-ui';
import {
  IllustrationNoResult,
  IllustrationNoResultDark,
} from '@douyinfe/semi-illustrations';
import CardTable from '../../common/ui/CardTable';
import {
  BalanceCell,
  getChannelsColumns,
  GroupsCell,
  NameCell,
  NumberCell,
  ResponseCell,
  RowActions,
  StatusCell,
  TypeCell,
} from './ChannelsColumnDefs';

const Field = ({ label, children }) => (
  <div className='min-w-0'>
    <div className='mb-1 text-xs text-semi-color-text-2'>{label}</div>
    {children}
  </div>
);

// 卡片视图里的一张渠道卡
const ChannelCard = ({ record, ctx, selected, onSelect }) => {
  const { t } = ctx;
  return (
    <div
      className='flex flex-col gap-3 rounded-xl border border-semi-color-border p-4'
      style={{
        background:
          record.status === 1
            ? 'var(--semi-color-bg-0)'
            : 'var(--semi-color-fill-0)',
      }}
    >
      <div className='flex items-center justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-2'>
          {onSelect ? (
            <Checkbox
              checked={selected}
              onChange={(e) => onSelect(e.target.checked)}
              aria-label={record.name}
            />
          ) : null}
          <TypeCell record={record} t={t} />
        </div>
        <RowActions record={record} ctx={ctx} />
      </div>
      <div className='flex items-start justify-between gap-3'>
        <div className='min-w-0'>
          <div className='text-xs tabular-nums text-semi-color-text-2'>
            #{record.id}
          </div>
          <NameCell record={record} ctx={ctx} />
        </div>
        <StatusCell record={record} t={t} />
      </div>
      <div className='grid grid-cols-2 gap-3'>
        <Field label={t('优先级')}>
          <NumberCell record={record} field='priority' ctx={ctx} />
        </Field>
        <Field label={t('权重')}>
          <NumberCell record={record} field='weight' ctx={ctx} />
        </Field>
        <Field label={t('已用/剩余')}>
          <BalanceCell record={record} ctx={ctx} />
        </Field>
        <Field label={t('响应时间')}>
          <ResponseCell record={record} t={t} />
        </Field>
      </div>
      <GroupsCell record={record} t={t} />
    </div>
  );
};

const ChannelsTable = (channelsData) => {
  const {
    channels,
    loading,
    searching,
    enableBatchDelete,
    enableTagMode,
    compactMode,
    visibleColumns,
    selectedChannels,
    setSelectedChannels,
    handleRow,
    view,
    isMobile,
    t,
  } = channelsData;
  const busy = loading || searching;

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

  // 手机上固定用卡片；标签模式要展开子渠道，只能用表格
  if (!enableTagMode && (isMobile || view === 'card')) {
    return (
      <Spin spinning={busy}>
        {channels.length === 0 ? (
          <div className='min-h-[200px]'>{busy ? null : empty}</div>
        ) : (
          <div className='grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3'>
            {channels.map((record) => (
              <ChannelCard
                key={record.key}
                record={record}
                ctx={channelsData}
                selected={selectedChannels.some((c) => c.id === record.id)}
                onSelect={
                  enableBatchDelete
                    ? (on) =>
                        setSelectedChannels(
                          on
                            ? [...selectedChannels, record]
                            : selectedChannels.filter(
                                (c) => c.id !== record.id,
                              ),
                        )
                    : undefined
                }
              />
            ))}
          </div>
        )}
      </Spin>
    );
  }

  const columns = getChannelsColumns(channelsData)
    .filter((c) => c.key === 'operate' || visibleColumns[c.key])
    .map((c) => {
      if (!compactMode) return c;
      const { fixed, ...rest } = c;
      return rest;
    });

  return (
    <CardTable
      columns={columns}
      dataSource={channels}
      rowKey='key'
      scroll={compactMode ? undefined : { x: 'max-content' }}
      pagination={false}
      hidePagination={true}
      expandAllRows={false}
      onRow={handleRow}
      rowSelection={
        enableBatchDelete
          ? {
              selectedRowKeys: selectedChannels.map((c) => c.key),
              // 标签行只是聚合，不是真渠道，批量接口只收子渠道
              onChange: (_, rows) =>
                setSelectedChannels(rows.filter((r) => r && !r.children)),
              getCheckboxProps: (record) => ({
                disabled: record.children !== undefined,
              }),
            }
          : null
      }
      empty={empty}
      className='token-table rounded-xl overflow-hidden'
      size='middle'
      loading={busy}
    />
  );
};

export default ChannelsTable;
