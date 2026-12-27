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

import React, { useEffect, useState } from 'react';
import {
  Button,
  Dropdown,
  InputNumber,
  Modal,
  Tooltip,
} from '@douyinfe/semi-ui';
import {
  AlertTriangle,
  FlaskConical,
  MoreHorizontal,
  Pencil,
  Power,
  PowerOff,
  Shuffle,
} from 'lucide-react';
import {
  copy,
  getChannelIcon,
  renderQuota,
  renderQuotaWithAmount,
  showError,
  showInfo,
  showSuccess,
  timestamp2string,
} from '../../../helpers';
import {
  CHANNEL_OPTIONS,
  MODEL_FETCHABLE_CHANNEL_TYPES,
} from '../../../constants';
import { parseUpstreamUpdateMeta } from '../../../hooks/channels/upstreamUpdateUtils';
import { groupColor, Pill, TimeText } from '../tokens/TokensColumnDefs';

// 「查看」菜单里能隐藏的列（操作列始终显示）
export const CHANNEL_COLUMN_OPTIONS = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: '名称' },
  { key: 'type', label: '类型' },
  { key: 'status', label: '状态' },
  { key: 'group', label: '分组' },
  { key: 'tag', label: '标签' },
  { key: 'priority', label: '优先级' },
  { key: 'weight', label: '权重' },
  { key: 'balance', label: '已用/剩余' },
  { key: 'response_time', label: '响应时间' },
];

const CODEX_TYPE = 57;
const isTagRow = (record) => record.children !== undefined;
const stop = (e) => e?.stopPropagation?.();

const parseInfo = (raw) => {
  try {
    return JSON.parse(raw || '{}') || {};
  } catch (_) {
    return {};
  }
};

const isRequestPassThroughEnabled = (record) => {
  if (!record || record.children !== undefined) {
    return false;
  }
  const settingValue = record.setting;
  if (!settingValue) {
    return false;
  }
  if (typeof settingValue === 'object') {
    return settingValue.pass_through_body_enabled === true;
  }
  if (typeof settingValue !== 'string') {
    return false;
  }
  try {
    const parsed = JSON.parse(settingValue);
    return parsed?.pass_through_body_enabled === true;
  } catch (error) {
    return false;
  }
};

const getUpstreamUpdateMeta = (record) => {
  const supported =
    !!record &&
    record.children === undefined &&
    MODEL_FETCHABLE_CHANNEL_TYPES.has(record.type);
  if (!record || record.children !== undefined) {
    return {
      supported: false,
      enabled: false,
      pendingAddModels: [],
      pendingRemoveModels: [],
    };
  }
  const parsed =
    record?.upstreamUpdateMeta && typeof record.upstreamUpdateMeta === 'object'
      ? record.upstreamUpdateMeta
      : parseUpstreamUpdateMeta(record?.settings);
  return {
    supported,
    enabled: parsed?.enabled === true,
    pendingAddModels: Array.isArray(parsed?.pendingAddModels)
      ? parsed.pendingAddModels
      : [],
    pendingRemoveModels: Array.isArray(parsed?.pendingRemoveModels)
      ? parsed.pendingRemoveModels
      : [],
  };
};

// 类型：图标 + 名称；多密钥、IO.NET 部署用小标记
export const TypeCell = ({ record, t }) => {
  if (isTagRow(record)) {
    return <Pill tone='info'>{t('标签聚合')}</Pill>;
  }
  const label =
    CHANNEL_OPTIONS.find((o) => o.value === record.type)?.label ||
    t('未知类型');
  const info = record.channel_info;
  const ionet = parseInfo(record.other_info);
  return (
    <span className='inline-flex items-center gap-2 whitespace-nowrap text-semi-color-text-1'>
      <span className='inline-flex shrink-0'>
        {getChannelIcon(record.type)}
      </span>
      {label}
      {info?.is_multi_key ? (
        <Tooltip
          content={
            info.multi_key_mode === 'random'
              ? t('多密钥：随机')
              : t('多密钥：轮询')
          }
        >
          <Shuffle size={13} className='text-semi-color-primary' />
        </Tooltip>
      ) : null}
      {ionet.source === 'ionet' ? (
        <Tooltip
          content={`${t('来源于 IO.NET 部署')} ${ionet.deployment_id || ''}`}
        >
          <button
            type='button'
            className='cursor-pointer border-0 bg-transparent p-0'
            onClick={(e) => {
              stop(e);
              if (!ionet.deployment_id) return;
              window.open(
                `/console/deployment?deployment_id=${ionet.deployment_id}`,
                '_blank',
                'noopener',
              );
            }}
          >
            <Pill>IO.NET</Pill>
          </button>
        </Tooltip>
      ) : null}
    </span>
  );
};

const STATUS_META = {
  1: { text: '已启用', color: 'var(--token-status-enabled)' },
  2: { text: '已禁用', color: 'var(--token-status-disabled)' },
  3: { text: '自动禁用', color: 'var(--token-status-expired)' },
};

export const StatusCell = ({ record, t }) => {
  let status = record.status;
  let suffix = '';
  if (isTagRow(record)) {
    const on = record.children.filter((c) => c.status === 1).length;
    status = on > 0 ? 1 : 2;
    suffix = ` ${on}/${record.children.length}`;
  } else if (record.channel_info?.is_multi_key) {
    const size = record.channel_info.multi_key_size;
    const off = Object.keys(
      record.channel_info.multi_key_status_list || {},
    ).length;
    suffix = ` ${size - off}/${size}`;
  }
  const meta = STATUS_META[status] || {
    text: '未知状态',
    color: 'var(--semi-color-text-2)',
  };
  const node = (
    <span
      className='whitespace-nowrap font-medium tabular-nums'
      style={{ color: meta.color }}
    >
      {t(meta.text)}
      {suffix}
    </span>
  );
  if (status !== 3) return node;
  const info = parseInfo(record.other_info);
  if (!info.status_reason) return node;
  return (
    <Tooltip
      content={
        <div className='max-w-xs break-words'>
          {t('原因：')}
          {info.status_reason}
          {info.status_time ? (
            <div>{timestamp2string(info.status_time)}</div>
          ) : null}
        </div>
      }
    >
      {node}
    </Tooltip>
  );
};

export const GroupsCell = ({ record, t }) => {
  const groups = (record.group || '')
    .split(',')
    .filter(Boolean)
    .sort((a, b) =>
      a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b),
    );
  return (
    <span className='flex max-w-[260px] flex-wrap gap-x-3 gap-y-0.5'>
      {groups.map((g) => (
        <Tooltip key={g} content={t('点击复制')}>
          <button
            type='button'
            className='cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 text-sm font-medium'
            style={{ color: groupColor(g) }}
            onClick={async (e) => {
              stop(e);
              if (await copy(g)) showSuccess(t('已复制：') + g);
            }}
          >
            {g}
          </button>
        </Tooltip>
      ))}
    </span>
  );
};

// 名称：下面一行小字是备注；右边是透传警告和待处理的上游模型数
export const NameCell = ({ record, ctx }) => {
  const { t, openUpstreamUpdateModal } = ctx;
  const meta = getUpstreamUpdateMeta(record);
  const add = meta.pendingAddModels;
  const remove = meta.pendingRemoveModels;
  const pending = meta.supported && meta.enabled;
  const remark = (record.remark || '').trim();
  const countButton = (count, sign, tab, tip) =>
    pending && count > 0 ? (
      <Tooltip content={tip}>
        <button
          type='button'
          className='cursor-pointer border-0 bg-transparent p-0'
          onClick={(e) => {
            stop(e);
            openUpstreamUpdateModal(record, add, remove, tab);
          }}
        >
          <Pill tone={tab === 'add' ? 'info' : 'warning'}>
            {sign}
            {count}
          </Pill>
        </button>
      </Tooltip>
    ) : null;
  return (
    <div className='min-w-0 max-w-[240px]'>
      <div className='flex items-center gap-1.5'>
        <span
          className='truncate font-medium text-semi-color-text-0'
          title={record.name}
        >
          {record.name}
        </span>
        {isRequestPassThroughEnabled(record) ? (
          <Tooltip
            content={t(
              '该渠道已开启请求透传：参数覆写、模型重定向、渠道适配等 NewAPI 内置功能将失效，非最佳实践；如因此产生问题，请勿提交 issue 反馈。',
            )}
          >
            <AlertTriangle
              size={14}
              className='shrink-0 text-semi-color-warning'
            />
          </Tooltip>
        ) : null}
        {countButton(add.length, '+', 'add', t('点击处理新增模型'))}
        {countButton(remove.length, '-', 'remove', t('点击处理删除模型'))}
      </div>
      {remark ? (
        <Tooltip content={<div className='max-w-xs break-words'>{remark}</div>}>
          <div
            className='cursor-pointer truncate text-xs text-semi-color-text-2'
            onClick={async (e) => {
              stop(e);
              if (await copy(remark)) showSuccess(t('复制成功'));
              else showError(t('复制失败'));
            }}
          >
            {remark}
          </div>
        </Tooltip>
      ) : null}
    </div>
  );
};

// 优先级 / 权重：失去焦点或回车时保存，没改就不发请求
export const NumberCell = ({ record, field, ctx }) => {
  const { t, manageChannel, submitTagEdit } = ctx;
  const saved = record[field] ?? '';
  const [value, setValue] = useState(saved);
  useEffect(() => setValue(saved), [saved]);
  const isPriority = field === 'priority';

  const save = async () => {
    if (value === '' || value === undefined || Number(value) === saved) {
      setValue(saved);
      return;
    }
    if (isTagRow(record)) {
      Modal.warning({
        title: isPriority ? t('修改子渠道优先级') : t('修改子渠道权重'),
        content:
          (isPriority
            ? t('确定要修改所有子渠道优先级为 ')
            : t('确定要修改所有子渠道权重为 ')) +
          value +
          t(' 吗？'),
        onOk: () => submitTagEdit(field, { tag: record.key, [field]: value }),
        onCancel: () => setValue(saved),
      });
      return;
    }
    const ok = await manageChannel(record.id, field, record, String(value));
    if (!ok) setValue(saved);
  };

  return (
    <InputNumber
      size='small'
      hideButtons
      precision={0}
      placeholder='—'
      min={isPriority ? undefined : 0}
      value={value}
      onChange={setValue}
      onBlur={save}
      onEnterPress={(e) => e.target.blur()}
      aria-label={`${isPriority ? t('优先级') : t('权重')} ${record.name}`}
      className='channel-number-input'
      style={{ width: 68 }}
    />
  );
};

export const BalanceCell = ({ record, ctx }) => {
  const { t, updateChannelBalance } = ctx;
  const used = (
    <Tooltip content={t('已用额度')}>
      <span className='text-semi-color-text-1'>
        {renderQuota(record.used_quota)}
      </span>
    </Tooltip>
  );
  if (isTagRow(record)) return <span className='tabular-nums'>{used}</span>;
  const codex = record.type === CODEX_TYPE;
  return (
    <span className='inline-flex items-center gap-2 whitespace-nowrap tabular-nums'>
      {used}
      <span className='text-semi-color-text-3'>/</span>
      <Tooltip
        content={
          codex
            ? t('查看 Codex 帐号信息与用量')
            : t('剩余额度') + t('，点击更新')
        }
      >
        <button
          type='button'
          className='cursor-pointer border-0 bg-transparent p-0 text-sm font-medium tabular-nums hover:underline'
          style={{
            color: codex
              ? 'var(--semi-color-primary)'
              : record.balance > 0
                ? 'var(--token-status-enabled)'
                : 'var(--semi-color-text-2)',
          }}
          onClick={(e) => {
            stop(e);
            updateChannelBalance(record);
          }}
        >
          {codex ? t('帐号信息') : renderQuotaWithAmount(record.balance)}
        </button>
      </Tooltip>
    </span>
  );
};

const responseColor = (ms) => {
  if (ms <= 3000) return 'var(--token-status-enabled)';
  if (ms <= 5000) return 'var(--token-status-expired)';
  return 'var(--token-status-exhausted)';
};

export const ResponseCell = ({ record, t }) => {
  if (!record.response_time) {
    return (
      <span className='whitespace-nowrap text-semi-color-text-2'>
        {t('未测试')}
      </span>
    );
  }
  return (
    <div className='whitespace-nowrap'>
      <div
        className='font-medium tabular-nums'
        style={{ color: responseColor(record.response_time) }}
      >
        {(record.response_time / 1000).toFixed(2)}
        {t(' 秒')}
      </div>
      {!isTagRow(record) && record.test_time ? (
        <div className='text-xs'>
          <TimeText ts={Math.floor(record.test_time)} t={t} />
        </div>
      ) : null}
    </div>
  );
};

const IconButton = ({ tip, icon, onClick, ...rest }) => (
  <Tooltip content={tip}>
    <Button
      theme='borderless'
      type='tertiary'
      size='small'
      icon={icon}
      aria-label={tip}
      onClick={(e) => {
        stop(e);
        onClick?.(e);
      }}
      {...rest}
    />
  </Tooltip>
);

export const RowActions = ({ record, ctx }) => {
  const {
    t,
    manageChannel,
    manageTag,
    testChannel,
    setCurrentTestChannel,
    setShowModelTestModal,
    setEditingChannel,
    setShowEdit,
    setShowEditTag,
    setEditingTag,
    copySelectedChannel,
    refresh,
    activePage,
    channels,
    checkOllamaVersion,
    setShowMultiKeyManageModal,
    setCurrentMultiKeyChannel,
    openUpstreamUpdateModal,
    detectChannelUpstreamUpdates,
  } = ctx;
  const [testing, setTesting] = useState(false);

  if (isTagRow(record)) {
    return (
      <span className='inline-flex items-center gap-0.5'>
        <IconButton
          tip={t('编辑')}
          icon={<Pencil size={15} />}
          onClick={() => {
            setShowEditTag(true);
            setEditingTag(record.key);
          }}
        />
        <IconButton
          tip={t('启用全部')}
          icon={<Power size={15} color='var(--token-status-enabled)' />}
          onClick={() => manageTag(record.key, 'enable')}
        />
        <IconButton
          tip={t('禁用全部')}
          icon={<PowerOff size={15} color='var(--token-status-exhausted)' />}
          onClick={() => manageTag(record.key, 'disable')}
        />
      </span>
    );
  }

  const enabled = record.status === 1;
  const meta = getUpstreamUpdateMeta(record);
  const applyUpstream = () => {
    if (!meta.enabled) {
      showInfo(t('该渠道未开启上游模型更新检测'));
      return;
    }
    const add = meta.pendingAddModels;
    const remove = meta.pendingRemoveModels;
    if (add.length === 0 && remove.length === 0) {
      showInfo(t('该渠道暂无可处理的上游模型更新'));
      return;
    }
    openUpstreamUpdateModal(
      record,
      add,
      remove,
      add.length > 0 ? 'add' : 'remove',
    );
  };
  const confirmDelete = () =>
    Modal.confirm({
      title: t('确定是否要删除此渠道？'),
      content: `#${record.id} ${record.name} · ${t('此修改将不可逆')}`,
      okButtonProps: { type: 'danger' },
      onOk: async () => {
        await manageChannel(record.id, 'delete', record);
        // 删的是这一页最后一个，就回到上一页
        await refresh(
          channels.length === 1 && activePage > 1 ? activePage - 1 : activePage,
        );
      },
    });

  const menu = (
    <Dropdown.Menu>
      <Dropdown.Item
        onClick={() => {
          setCurrentTestChannel(record);
          setShowModelTestModal(true);
        }}
      >
        {t('选择模型测试')}
      </Dropdown.Item>
      {record.type === 4 ? (
        <Dropdown.Item onClick={() => checkOllamaVersion(record)}>
          {t('测活')}
        </Dropdown.Item>
      ) : null}
      {record.channel_info?.is_multi_key ? (
        <Dropdown.Item
          onClick={() => {
            setCurrentMultiKeyChannel(record);
            setShowMultiKeyManageModal(true);
          }}
        >
          {t('多密钥管理')}
        </Dropdown.Item>
      ) : null}
      <Dropdown.Item
        onClick={() =>
          Modal.confirm({
            title: t('确定是否要复制此渠道？'),
            content: t('复制渠道的所有信息'),
            onOk: () => copySelectedChannel(record),
          })
        }
      >
        {t('复制渠道')}
      </Dropdown.Item>
      {meta.supported ? (
        <>
          <Dropdown.Divider />
          <Dropdown.Item onClick={() => detectChannelUpstreamUpdates(record)}>
            {t('仅检测上游模型更新')}
          </Dropdown.Item>
          <Dropdown.Item onClick={applyUpstream}>
            {t('处理上游模型更新')}
          </Dropdown.Item>
        </>
      ) : null}
      <Dropdown.Divider />
      <Dropdown.Item type='danger' onClick={confirmDelete}>
        {t('删除')}
      </Dropdown.Item>
    </Dropdown.Menu>
  );

  return (
    <span className='inline-flex items-center gap-0.5'>
      <IconButton
        tip={t('编辑')}
        icon={<Pencil size={15} />}
        onClick={() => {
          setEditingChannel(record);
          setShowEdit(true);
        }}
      />
      <IconButton
        tip={t('测试')}
        icon={<FlaskConical size={15} />}
        loading={testing}
        onClick={async () => {
          setTesting(true);
          try {
            await testChannel(record, '');
          } finally {
            setTesting(false);
          }
        }}
      />
      <IconButton
        tip={enabled ? t('禁用') : t('启用')}
        icon={
          enabled ? (
            <PowerOff size={15} color='var(--token-status-exhausted)' />
          ) : (
            <Power size={15} color='var(--token-status-enabled)' />
          )
        }
        onClick={() =>
          manageChannel(record.id, enabled ? 'disable' : 'enable', record)
        }
      />
      <Dropdown
        trigger='click'
        position='bottomRight'
        clickToHide
        render={menu}
      >
        <Button
          theme='borderless'
          type='tertiary'
          size='small'
          icon={<MoreHorizontal size={15} />}
          aria-label={t('更多操作')}
          onClick={stop}
        />
      </Dropdown>
    </span>
  );
};

export const getChannelsColumns = (ctx) => {
  const { t } = ctx;
  return [
    {
      key: 'id',
      title: 'ID',
      dataIndex: 'id',
      render: (v, record) => (
        <span className='tabular-nums text-semi-color-text-2'>
          {isTagRow(record) ? '' : v}
        </span>
      ),
    },
    {
      key: 'name',
      title: t('名称'),
      dataIndex: 'name',
      render: (_, record) => <NameCell record={record} ctx={ctx} />,
    },
    {
      key: 'type',
      title: t('类型'),
      dataIndex: 'type',
      render: (_, record) => <TypeCell record={record} t={t} />,
    },
    {
      key: 'status',
      title: t('状态'),
      dataIndex: 'status',
      render: (_, record) => <StatusCell record={record} t={t} />,
    },
    {
      key: 'group',
      title: t('分组'),
      dataIndex: 'group',
      render: (_, record) => <GroupsCell record={record} t={t} />,
    },
    {
      key: 'tag',
      title: t('标签'),
      dataIndex: 'tag',
      render: (v) =>
        v ? (
          <Pill>{v}</Pill>
        ) : (
          <span className='text-semi-color-text-2'>-</span>
        ),
    },
    {
      key: 'priority',
      title: t('优先级'),
      dataIndex: 'priority',
      render: (_, record) => (
        <NumberCell record={record} field='priority' ctx={ctx} />
      ),
    },
    {
      key: 'weight',
      title: t('权重'),
      dataIndex: 'weight',
      render: (_, record) => (
        <NumberCell record={record} field='weight' ctx={ctx} />
      ),
    },
    {
      key: 'balance',
      title: t('已用/剩余'),
      dataIndex: 'used_quota',
      render: (_, record) => <BalanceCell record={record} ctx={ctx} />,
    },
    {
      key: 'response_time',
      title: t('响应时间'),
      dataIndex: 'response_time',
      render: (_, record) => <ResponseCell record={record} t={t} />,
    },
    {
      key: 'operate',
      title: t('操作'),
      dataIndex: 'operate',
      fixed: 'right',
      width: 150,
      render: (_, record) => <RowActions record={record} ctx={ctx} />,
    },
  ];
};
