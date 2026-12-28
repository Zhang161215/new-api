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

import React, { useState } from 'react';
import PromoTag, { PROMO_COLOR } from '../../common/PromoTag';
import {
  Button,
  Dropdown,
  Modal,
  Popover,
  Spin,
  Tooltip,
} from '@douyinfe/semi-ui';
import {
  ArrowRightLeft,
  ChevronRight,
  Copy,
  FlaskConical,
  Link2,
  List,
  MoreHorizontal,
  Pencil,
  Power,
  PowerOff,
  Trash2,
} from 'lucide-react';
import i18n from '../../../i18n/i18n';
import {
  getCurrencyConfig,
  renderQuota,
  timestamp2string,
} from '../../../helpers';

// 「查看」菜单里能隐藏的列（操作列始终显示）
export const TOKEN_COLUMN_OPTIONS = [
  { key: 'name', label: '名称' },
  { key: 'status', label: '状态' },
  { key: 'token_key', label: 'API 密钥' },
  { key: 'quota', label: '额度' },
  { key: 'group', label: '分组' },
  { key: 'model_limits', label: '模型' },
  { key: 'allow_ips', label: 'IP 限制' },
  { key: 'time', label: '时间' },
  { key: 'expired_time', label: '过期' },
];

// 状态文字颜色和 zzshu 一致，色值在 index.css 的 --token-status-*（深色模式另一套）
const STATUS_META = {
  1: { text: '已启用', color: 'var(--token-status-enabled)' },
  2: { text: '已禁用', color: 'var(--token-status-disabled)' },
  3: { text: '已过期', color: 'var(--token-status-expired)' },
  4: { text: '已耗尽', color: 'var(--token-status-exhausted)' },
};

const nowSec = () => Math.floor(Date.now() / 1000);

const RELATIVE_UNITS = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

// 「4 天前」「2 天后」「刚刚」，用当前界面语言
function relativeTime(ts, t) {
  const diff = ts - nowSec();
  const abs = Math.abs(diff);
  if (abs < 60) return diff <= 0 ? t('刚刚') : t('即将');
  const [unit, size] = RELATIVE_UNITS.find(([, s]) => abs >= s);
  const value = Math.trunc(diff / size);
  try {
    return new Intl.RelativeTimeFormat(i18n.language || 'zh-CN', {
      numeric: 'always',
    }).format(value, unit);
  } catch (_) {
    return new Intl.RelativeTimeFormat('zh-CN').format(value, unit);
  }
}

// 相对时间，悬停显示完整时间
export const TimeText = ({ ts, t, className = 'text-semi-color-text-2' }) => {
  if (!ts || ts === -1) {
    return <span className='text-semi-color-text-2'>-</span>;
  }
  return (
    <Tooltip content={timestamp2string(ts)}>
      <span className={`whitespace-nowrap tabular-nums ${className}`}>
        {relativeTime(ts, t)}
      </span>
    </Tooltip>
  );
};

// 不带货币符号的金额，符号放在表头「额度 ($)」里
function quotaUnit() {
  const { symbol, type } = getCurrencyConfig();
  return type === 'TOKENS' ? 'Tokens' : symbol;
}
function plainQuota(quota, digits = 2) {
  const { symbol, type } = getCurrencyConfig();
  const text = renderQuota(quota, digits);
  if (type === 'TOKENS') return text;
  return text.startsWith(symbol) ? text.slice(symbol.length) : text;
}

// 胶囊小标签：倍率、「自动」「继承」「不可用」
export const Pill = ({ tone = 'neutral', children }) => {
  const tones = {
    info: {
      color: 'var(--semi-color-info)',
      background: 'var(--semi-color-info-light-default)',
      borderColor: 'var(--semi-color-info-light-active)',
    },
    warning: {
      color: 'var(--semi-color-warning)',
      background: 'var(--semi-color-warning-light-default)',
      borderColor: 'var(--semi-color-warning-light-active)',
    },
    neutral: {
      color: 'var(--semi-color-text-2)',
      background: 'var(--semi-color-fill-0)',
      borderColor: 'var(--semi-color-border)',
    },
  };
  return (
    <span
      className='inline-flex h-5 min-w-[2.75rem] shrink-0 items-center justify-center rounded-full border px-1.5 text-xs font-medium leading-none tabular-nums'
      style={tones[tone] || tones.neutral}
    >
      {children}
    </span>
  );
};

// 特价倍率：红色现价 + 划掉的原价
export const PromoPrice = ({ ratio, promo }) => (
  <span className='inline-flex shrink-0 items-baseline gap-1.5 tabular-nums'>
    <span className='text-sm font-semibold' style={{ color: PROMO_COLOR }}>
      {ratio}x
    </span>
    <span className='text-xs text-semi-color-text-2 line-through'>
      {promo.baseRatio}x
    </span>
  </span>
);

export const promoEndText = (promo, t) =>
  t('{{time}} 结束', {
    time: timestamp2string(promo.endAt).slice(5, 16),
    interpolation: { escapeValue: false },
  });

const promoText = (promo, t) =>
  t('特价至 {{time}}，之后恢复 {{ratio}}x', {
    time: timestamp2string(promo.endAt).slice(5, 16),
    ratio: promo.baseRatio,
    interpolation: { escapeValue: false },
  });

// 分组倍率胶囊：>1 黄、<1 蓝、=1 灰
export const GroupRatioPill = ({ ratio }) => (
  <Pill tone={ratio > 1 ? 'warning' : ratio < 1 ? 'info' : 'neutral'}>
    {ratio}x
  </Pill>
);

// 分组名按名字固定一个颜色（同一个分组在哪儿都是同一个颜色）
// 不用红、粉、橙、黄，免得看着像报错或警告
const GROUP_TEXT_COLORS = [
  'blue',
  'cyan',
  'green',
  'indigo',
  'light-blue',
  'purple',
  'teal',
  'violet',
];
export function groupColor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return `rgba(var(--semi-${GROUP_TEXT_COLORS[h % GROUP_TEXT_COLORS.length]}-6), 1)`;
}

const renderStatus = (status, t) => {
  const meta = STATUS_META[status] || {
    text: '未知状态',
    color: 'var(--semi-color-text-2)',
  };
  return (
    <span
      className='whitespace-nowrap font-medium'
      style={{ color: meta.color }}
    >
      {t(meta.text)}
    </span>
  );
};

// API 密钥：脱敏文本，点一下弹出完整密钥；旁边的按钮直接复制
const KeyCell = ({ record, ctx }) => {
  const {
    t,
    resolvedTokenKeys,
    loadingTokenKeys,
    fetchTokenKey,
    copyTokenKey,
  } = ctx;
  const [open, setOpen] = useState(false);
  const fullKey = resolvedTokenKeys[record.id];
  const loading = !!loadingTokenKeys[record.id];
  const masked = `sk-${record.key || ''}`;
  const onVisibleChange = (visible) => {
    setOpen(visible);
    if (visible && !fullKey) fetchTokenKey(record).catch(() => {});
  };
  return (
    <div className='flex min-w-[210px] items-center gap-0.5'>
      <Popover
        trigger='click'
        position='bottomLeft'
        visible={open}
        onVisibleChange={onVisibleChange}
        onClickOutSide={() => setOpen(false)}
        showArrow
        content={
          <div className='p-3' onClick={(e) => e.stopPropagation()}>
            <div className='mb-2 text-xs text-semi-color-text-2'>
              {t('完整 API 密钥')}
            </div>
            {loading || !fullKey ? (
              <div className='flex items-center gap-2 py-2 text-xs text-semi-color-text-2'>
                <Spin size='small' />
                {t('加载中...')}
              </div>
            ) : (
              <input
                readOnly
                autoFocus
                value={`sk-${fullKey}`}
                onFocus={(e) => e.target.select()}
                aria-label={t('完整 API 密钥')}
                className='w-[min(86vw,420px)] rounded-md border border-semi-color-border bg-semi-color-fill-0 px-3 py-2 font-mono text-xs text-semi-color-text-0 outline-none'
              />
            )}
          </div>
        }
      >
        <button
          type='button'
          className='cursor-pointer truncate rounded border-0 bg-transparent p-0 text-left font-mono text-[13px] text-semi-color-text-0 hover:text-semi-color-primary'
          aria-label={t('查看完整密钥')}
          onClick={(e) => e.stopPropagation()}
        >
          {masked}
        </button>
      </Popover>
      <Tooltip content={t('复制密钥')}>
        <Button
          theme='borderless'
          size='small'
          type='tertiary'
          icon={<Copy size={14} />}
          loading={loading && !open}
          aria-label={t('复制密钥')}
          onClick={(e) => {
            e.stopPropagation();
            copyTokenKey(record);
          }}
        />
      </Tooltip>
    </div>
  );
};

// 额度：左边剩余（或「无限制」），右边已用；有上限的下面画剩余比例。悬停看明细
const renderQuota2 = (record, t) => {
  const used = Number(record.used_quota) || 0;
  const remain = Number(record.remain_quota) || 0;
  const unlimited = !!record.unlimited_quota;
  const total = used + remain;
  const hasProgress = !unlimited && total > 0;
  const pct = hasProgress
    ? Math.min(100, Math.max(0, (remain / total) * 100))
    : 0;
  const expired =
    record.expired_time !== -1 &&
    record.expired_time > 0 &&
    record.expired_time <= nowSec();
  const inactive = record.status !== 1 || remain <= 0 || expired;
  let barColor = 'var(--semi-color-success)';
  if (inactive) barColor = 'var(--semi-color-text-3)';
  else if (pct <= 10) barColor = 'var(--semi-color-danger)';
  else if (pct <= 30) barColor = 'var(--semi-color-warning)';

  const rows = [];
  if (!unlimited) rows.push([t('剩余'), plainQuota(remain, 4)]);
  rows.push([t('已用'), plainQuota(used, 4)]);
  if (!unlimited) rows.push([t('当前总额度'), plainQuota(total, 4)]);
  if (hasProgress) rows.push([t('剩余比例'), `${pct.toFixed(1)}%`]);

  const details = (
    <div className='w-60 p-3 text-xs'>
      <div className='mb-2 font-semibold text-semi-color-text-0'>
        {t('额度')} ({quotaUnit()})
      </div>
      <div className='space-y-1'>
        {rows.map(([label, value]) => (
          <div key={label} className='flex justify-between gap-4'>
            <span className='text-semi-color-text-2'>{label}</span>
            <span className='tabular-nums text-semi-color-text-0'>{value}</span>
          </div>
        ))}
      </div>
      <div className='mt-2 border-t border-semi-color-border pt-2 leading-5 text-semi-color-text-2'>
        {unlimited
          ? t('此令牌不限额，请求仍受钱包余额或订阅额度约束。')
          : t(
              '总额度 = 已用 + 剩余，并非初始额度或周期预算。修改剩余额度会改变总额度和剩余比例。',
            )}
      </div>
    </div>
  );

  return (
    <Popover content={details} trigger='hover' position='top' showArrow>
      <div className='w-[200px] cursor-default'>
        <div className='grid grid-cols-2 items-baseline gap-x-2 text-sm'>
          <span
            className={`truncate font-medium ${unlimited ? '' : 'tabular-nums'}`}
            style={{
              color:
                !unlimited && remain < 0
                  ? 'var(--semi-color-danger)'
                  : !unlimited && remain === 0
                    ? 'var(--semi-color-text-2)'
                    : 'var(--semi-color-text-0)',
            }}
          >
            {unlimited ? t('无限制') : plainQuota(remain)}
          </span>
          <span className='truncate text-right tabular-nums text-semi-color-text-2'>
            {plainQuota(used)}
          </span>
        </div>
        {!unlimited ? (
          <div className='mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-semi-color-fill-1'>
            <div
              className='h-full rounded-full'
              style={{
                width: `${Math.max(pct, remain > 0 ? 2 : 0)}%`,
                background: barColor,
              }}
            />
          </div>
        ) : null}
      </div>
    </Popover>
  );
};

const renderGroup = (group, record, t, groupRatios, groupPromos) => {
  const name = (group || '').trim();
  if (name === 'auto') {
    return (
      <Tooltip content={t('自动选择可用分组，失败时触发熔断切换')}>
        <span className='inline-flex items-center gap-3 whitespace-nowrap'>
          <span className='font-medium text-semi-color-info'>
            {t('跨分组')}
          </span>
          <Pill tone='info'>{t('自动')}</Pill>
        </span>
      </Tooltip>
    );
  }
  if (!name) {
    return (
      <Tooltip content={t('跟随用户分组')}>
        <span className='inline-flex items-center gap-3 whitespace-nowrap'>
          <span className='text-semi-color-text-1'>{t('用户分组')}</span>
          <Pill>{t('继承')}</Pill>
        </span>
      </Tooltip>
    );
  }
  const ratio = groupRatios[name];
  const loaded = Object.keys(groupRatios).length > 0;
  let pill = null;
  if (typeof ratio === 'number') {
    pill = <GroupRatioPill ratio={ratio} />;
  } else if (loaded) {
    // 可用分组已加载、里面没有这个分组：这个令牌现在调不通
    pill = (
      <Tooltip content={t('这个分组当前不可用，请改用其他分组')}>
        <span>
          <Pill>{t('不可用')}</Pill>
        </span>
      </Tooltip>
    );
  }
  const promo = groupPromos[name];
  if (promo && typeof ratio === 'number') {
    // 特价分两行：分组名 + 标签，下面是现价、原价和结束时间
    return (
      <Tooltip content={promoText(promo, t)}>
        <span className='inline-flex max-w-[240px] flex-col items-end gap-1 whitespace-nowrap md:items-start'>
          <span className='flex min-w-0 max-w-full items-center gap-1.5'>
            <span
              className='truncate font-medium'
              style={{ color: groupColor(name) }}
            >
              {name}
            </span>
            <PromoTag />
          </span>
          <span className='flex items-baseline gap-2.5'>
            <PromoPrice ratio={ratio} promo={promo} />
            <span className='text-xs tabular-nums text-semi-color-text-2'>
              {promoEndText(promo, t)}
            </span>
          </span>
        </span>
      </Tooltip>
    );
  }
  return (
    <span className='inline-flex max-w-[220px] items-center gap-3 whitespace-nowrap'>
      <span
        className='truncate font-medium'
        style={{ color: groupColor(name) }}
        title={name}
      >
        {name}
      </span>
      {pill}
    </span>
  );
};

// 模型 / IP 限制：没设置显示「无限制」，有就显示个数，悬停看明细
const renderRestriction = (items, label, t) => {
  if (items.length === 0) {
    return (
      <span className='whitespace-nowrap text-semi-color-text-1'>
        {t('无限制')}
      </span>
    );
  }
  return (
    <Tooltip
      position='top'
      content={
        <div className='max-h-[200px] max-w-xs space-y-1 overflow-y-auto text-xs'>
          {items.map((item) => (
            <div key={item} className='break-all font-mono'>
              {item}
            </div>
          ))}
        </div>
      }
    >
      <span className='inline-flex h-6 cursor-default items-center whitespace-nowrap rounded-md border border-semi-color-border bg-semi-color-fill-0 px-2 text-xs text-semi-color-text-0'>
        {label}
      </span>
    </Tooltip>
  );
};

const renderActivity = (record, t) => {
  const stale =
    record.accessed_time > 0 && record.accessed_time < nowSec() - 90 * 86400;
  return (
    <div className='grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-xs'>
      <span className='text-semi-color-text-2'>{t('创建时间')}</span>
      <TimeText ts={record.created_time} t={t} />
      <span className='text-semi-color-text-2'>{t('最后使用')}</span>
      <TimeText
        ts={record.accessed_time}
        t={t}
        className={stale ? 'text-semi-color-warning' : 'text-semi-color-text-2'}
      />
    </div>
  );
};

const renderExpires = (expiredTime, t) => {
  if (expiredTime === -1 || !expiredTime) {
    return (
      <span className='whitespace-nowrap text-semi-color-text-1'>
        {t('永不')}
      </span>
    );
  }
  const expired = expiredTime <= nowSec();
  return (
    <TimeText
      ts={expiredTime}
      t={t}
      className={expired ? 'text-semi-color-danger' : 'text-semi-color-text-2'}
    />
  );
};

const iconBtn = (label, icon, onClick, style) => (
  <Tooltip content={label}>
    <Button
      theme='borderless'
      size='small'
      type='tertiary'
      icon={icon}
      aria-label={label}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    />
  </Tooltip>
);

// 菜单项：文字在左，图标在右
const menuLabel = (text, Icon) => (
  <span className='flex w-full min-w-[168px] items-center justify-between gap-6'>
    <span>{text}</span>
    {Icon ? <Icon size={14} className='opacity-60' /> : null}
  </span>
);

const renderOperations = (record, ctx) => {
  const {
    t,
    setEditingToken,
    setShowEdit,
    manageToken,
    refresh,
    onImportCCSwitch,
    openTokenTest,
    copyTokenKey,
    copyTokenConnectionString,
    onOpenLink,
    chatPresets = [],
    openUsageLogs,
  } = ctx;
  const enabled = record.status === 1;
  const toggleLabel = enabled ? t('禁用') : t('启用');
  const confirmDelete = () =>
    Modal.confirm({
      title: t('确定是否要删除此令牌？'),
      content: t('此修改将不可逆'),
      okButtonProps: { type: 'danger' },
      onOk: async () => {
        await manageToken(record.id, 'delete', record);
        await refresh();
      },
    });

  return (
    <div className='flex items-center gap-0.5 whitespace-nowrap'>
      {iconBtn(
        toggleLabel,
        enabled ? <PowerOff size={15} /> : <Power size={15} />,
        async () => {
          await manageToken(record.id, enabled ? 'disable' : 'enable', record);
          await refresh();
        },
        {
          color: enabled
            ? 'var(--semi-color-danger)'
            : 'var(--semi-color-success)',
        },
      )}
      {iconBtn(t('编辑'), <Pencil size={15} />, () => {
        setEditingToken(record);
        setShowEdit(true);
      })}
      {iconBtn(
        t('导入 CC Switch'),
        <ArrowRightLeft size={15} />,
        () => onImportCCSwitch(record),
        { color: 'var(--semi-color-primary)' },
      )}
      <Dropdown
        trigger='click'
        position='bottomRight'
        clickToHide
        render={
          <Dropdown.Menu>
            <Dropdown.Item onClick={() => openUsageLogs(record)}>
              {menuLabel(t('查看调用记录'), List)}
            </Dropdown.Item>
            <Dropdown.Item onClick={() => openTokenTest(record)}>
              {menuLabel(t('测试模型'), FlaskConical)}
            </Dropdown.Item>
            <Dropdown.Item onClick={() => copyTokenKey(record)}>
              {menuLabel(t('复制密钥'), Copy)}
            </Dropdown.Item>
            <Dropdown.Item onClick={() => copyTokenConnectionString(record)}>
              {menuLabel(t('复制连接信息'), Link2)}
            </Dropdown.Item>
            <Dropdown.Divider />
            <Dropdown.Item onClick={() => onImportCCSwitch(record)}>
              {menuLabel('CC Switch', ArrowRightLeft)}
            </Dropdown.Item>
            {chatPresets.length > 0 ? (
              <Dropdown.Item>
                <Dropdown
                  trigger='hover'
                  position='leftTop'
                  clickToHide
                  render={
                    <Dropdown.Menu>
                      {chatPresets.map((p) => (
                        <Dropdown.Item
                          key={p.id}
                          onClick={() => onOpenLink(p.name, p.url, record)}
                        >
                          {p.name}
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  }
                >
                  {menuLabel(t('聊天'), ChevronRight)}
                </Dropdown>
              </Dropdown.Item>
            ) : null}
            <Dropdown.Divider />
            <Dropdown.Item type='danger' onClick={confirmDelete}>
              {menuLabel(t('删除'), Trash2)}
            </Dropdown.Item>
          </Dropdown.Menu>
        }
      >
        <Button
          theme='borderless'
          size='small'
          type='tertiary'
          icon={<MoreHorizontal size={15} />}
          aria-label={t('更多操作')}
          onClick={(e) => e.stopPropagation()}
        />
      </Dropdown>
    </div>
  );
};

export const getTokensColumns = (ctx) => {
  const { t, groupRatios = {}, groupPromos = {}, hiddenColumns = [] } = ctx;
  const columns = [
    {
      title: t('名称'),
      dataIndex: 'name',
      key: 'name',
      render: (text) => (
        <span
          className='block max-w-[180px] truncate whitespace-nowrap font-medium text-semi-color-text-0'
          title={text}
        >
          {text || '-'}
        </span>
      ),
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      key: 'status',
      render: (text) => renderStatus(text, t),
    },
    {
      title: t('API 密钥'),
      key: 'token_key',
      render: (text, record) => <KeyCell record={record} ctx={ctx} />,
    },
    {
      title: `${t('额度')} (${quotaUnit()})`,
      key: 'quota',
      render: (text, record) => renderQuota2(record, t),
    },
    {
      title: t('分组'),
      dataIndex: 'group',
      key: 'group',
      render: (text, record) =>
        renderGroup(text, record, t, groupRatios, groupPromos),
    },
    {
      title: t('模型'),
      dataIndex: 'model_limits',
      key: 'model_limits',
      render: (text, record) => {
        const models = record.model_limits_enabled
          ? (text || '').split(',').filter(Boolean)
          : [];
        return renderRestriction(
          models,
          t('{{count}} 个模型', { count: models.length }),
          t,
        );
      },
    },
    {
      title: t('IP 限制'),
      dataIndex: 'allow_ips',
      key: 'allow_ips',
      render: (text) => {
        const ips = (text || '')
          .split('\n')
          .map((ip) => ip.trim())
          .filter(Boolean);
        return renderRestriction(
          ips,
          t('{{count}} 个 IP', { count: ips.length }),
          t,
        );
      },
    },
    {
      title: t('时间'),
      key: 'time',
      render: (text, record) => renderActivity(record, t),
    },
    {
      title: t('过期'),
      dataIndex: 'expired_time',
      key: 'expired_time',
      render: (text) => renderExpires(text, t),
    },
    {
      title: t('操作'),
      dataIndex: 'operate',
      key: 'operate',
      fixed: 'right',
      render: (text, record) => renderOperations(record, ctx),
    },
  ];
  return columns.filter((c) => !hiddenColumns.includes(c.key));
};
