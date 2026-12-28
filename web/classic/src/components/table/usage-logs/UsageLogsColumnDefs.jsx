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
import PromoTag, { PROMO_COLOR } from '../../common/PromoTag';
import {
  Avatar,
  Space,
  Tag,
  Tooltip,
  Popover,
  Typography,
} from '@douyinfe/semi-ui';
import {
  renderQuota,
  stringToColor,
  getLogOther,
  getModelCategories,
  renderModelTag,
  renderModelPriceSimple,
  renderTieredModelPriceSimple,
} from '../../../helpers';
import { IconHelpCircle } from '@douyinfe/semi-icons';
import { GitBranch, KeyRound, Route, Sparkles } from 'lucide-react';
import {
  StreamSpeedCell,
  TimingMetricsCell,
} from './components/TimingMetricsCells';

const colors = [
  'amber',
  'blue',
  'cyan',
  'green',
  'grey',
  'indigo',
  'light-blue',
  'lime',
  'orange',
  'pink',
  'purple',
  'red',
  'teal',
  'violet',
  'yellow',
];

function formatRatio(ratio) {
  if (ratio === undefined || ratio === null) {
    return '-';
  }
  if (typeof ratio === 'number') {
    return ratio.toFixed(4);
  }
  return String(ratio);
}

function buildChannelAffinityTooltip(affinity, t) {
  if (!affinity) {
    return null;
  }

  const keySource = affinity.key_source || '-';
  const keyPath = affinity.key_path || affinity.key_key || '-';
  const keyHint = affinity.key_hint || '';
  const keyFp = affinity.key_fp ? `#${affinity.key_fp}` : '';
  const keyText = `${keySource}:${keyPath}${keyFp}`;

  const lines = [
    t('渠道亲和性'),
    `${t('规则')}：${affinity.rule_name || '-'}`,
    `${t('分组')}：${affinity.selected_group || '-'}`,
    `${t('Key')}：${keyText}`,
    ...(keyHint ? [`${t('Key 摘要')}：${keyHint}`] : []),
  ];

  return (
    <div style={{ lineHeight: 1.6, display: 'flex', flexDirection: 'column' }}>
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}

export function formatRatioCompact(ratio) {
  if (ratio === undefined || ratio === null || !Number.isFinite(Number(ratio))) {
    return '-';
  }
  const num = Number(ratio);
  return num % 1 === 0 ? String(num) : num.toFixed(4).replace(/\.?0+$/, '');
}

export function getEffectiveGroupRatio(other) {
  const userGroupRatio = other?.user_group_ratio;
  if (
    userGroupRatio !== undefined &&
    userGroupRatio !== null &&
    Number(userGroupRatio) !== -1 &&
    Number.isFinite(Number(userGroupRatio))
  ) {
    return Number(userGroupRatio);
  }
  const groupRatio = other?.group_ratio;
  if (
    groupRatio !== undefined &&
    groupRatio !== null &&
    Number(groupRatio) !== 1 &&
    Number.isFinite(Number(groupRatio))
  ) {
    return Number(groupRatio);
  }
  return null;
}

// 按临时特价计费的记录，返回当时的原倍率；没用特价返回 null
export function getPromoBaseRatio(other) {
  const base = Number(other?.promo_base_ratio);
  return Number.isFinite(base) && base > 0 ? base : null;
}

export const LOG_TYPE_META = {
  1: { label: '充值', text: '#0891b2', bg: 'rgba(6, 182, 212, 0.12)' },
  2: { label: '消耗', text: '#059669', bg: 'rgba(16, 185, 129, 0.12)' },
  3: { label: '管理', text: '#d97706', bg: 'rgba(245, 158, 11, 0.12)' },
  4: { label: '系统', text: '#7c3aed', bg: 'rgba(139, 92, 246, 0.12)' },
  5: { label: '错误', text: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)' },
  6: { label: '退款', text: '#0d9488', bg: 'rgba(20, 184, 166, 0.12)' },
  7: { label: '邀请返利', text: '#ca8a04', bg: 'rgba(234, 179, 8, 0.12)' },
  9: { label: '登录', text: '#2563eb', bg: 'rgba(59, 130, 246, 0.12)' },
};

// 极简纯文字类型标识（对齐新版 new-api 时间列下方样式，去多余圆点与花哨胶囊）
function renderTypeBadge(type, t) {
  const meta = LOG_TYPE_META[type] || {
    label: '未知',
    text: 'var(--semi-color-text-2)',
  };
  return (
    <span
      style={{
        fontSize: 11.5,
        fontWeight: 500,
        lineHeight: 1.2,
        color: meta.text,
      }}
    >
      {t(meta.label)}
    </span>
  );
}

export function getModelProviderIcon(modelName, t) {
  if (!modelName) return null;
  try {
    const categories = getModelCategories(t);
    for (const [key, category] of Object.entries(categories)) {
      if (key !== 'all' && category.filter({ model_name: modelName })) {
        return category.icon || null;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

// 与上游 web/src/lib/colors.ts 完全一致的字符串稳定哈希着色（同分组/同模型始终映射到同一语义色）
const UPSTREAM_TAG_COLORS = [
  'amber',
  'blue',
  'cyan',
  'green',
  'grey',
  'indigo',
  'light-blue',
  'lime',
  'orange',
  'pink',
  'purple',
  'red',
  'teal',
  'violet',
  'yellow',
];

export function getUpstreamSemanticColor(str) {
  const s = String(str || '').trim();
  if (!s || s === 'auto') return 'grey';
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    sum += s.charCodeAt(i);
  }
  return UPSTREAM_TAG_COLORS[sum % UPSTREAM_TAG_COLORS.length];
}

function renderMinimalModelChip(modelName, copyText, t, suffixIcon = null) {
  const icon = getModelProviderIcon(modelName, t);
  const autoColorClass = !icon
    ? ` ul-color-${getUpstreamSemanticColor(modelName)}`
    : '';
  return (
    <span
      className={`ul-model-chip${autoColorClass}`}
      role='button'
      tabIndex={0}
      title={modelName}
      onClick={(event) => {
        copyText(event, modelName).then(() => {});
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          copyText(event, modelName).then(() => {});
        }
      }}
    >
      {icon ? (
        <span className='ul-model-icon'>{icon}</span>
      ) : (
        <span className='ul-model-dot' aria-hidden='true' />
      )}
      <span className='ul-model-name'>{modelName}</span>
      {suffixIcon}
    </span>
  );
}

function renderModelName(record, copyText, t) {
  let other = getLogOther(record.other);
  let modelMapped =
    other?.is_model_mapped &&
    other?.upstream_model_name &&
    other?.upstream_model_name !== '';
  // 本站 12-09：表格里不再显示推理级别标签（老板说不需要），详情弹窗里仍有「推理级别」一行
  const modelNode = !modelMapped ? (
    renderMinimalModelChip(record.model_name, copyText, t)
  ) : (
    <Popover
      content={
        <div style={{ padding: 10 }}>
          <Space vertical align={'start'}>
            <div className='flex items-center'>
              <Typography.Text strong style={{ marginRight: 8 }}>
                {t('请求并计费模型')}:
              </Typography.Text>
              {renderModelTag(record.model_name, {
                onClick: (event) => {
                  copyText(event, record.model_name).then(() => {});
                },
              })}
            </div>
            <div className='flex items-center'>
              <Typography.Text strong style={{ marginRight: 8 }}>
                {t('实际模型')}:
              </Typography.Text>
              {renderModelTag(other.upstream_model_name, {
                onClick: (event) => {
                  copyText(event, other.upstream_model_name).then(() => {});
                },
              })}
            </div>
          </Space>
        </div>
      }
    >
      {renderMinimalModelChip(
        record.model_name,
        copyText,
        t,
        <Route style={{ width: '0.9em', height: '0.9em', opacity: 0.65 }} />,
      )}
    </Popover>
  );

  return modelNode;
}

export function calcCacheHitRate(promptTokens, cacheRead, cacheWrite, isClaude) {
  if (cacheRead <= 0) return null;
  // Anthropic 协定下 prompt_tokens 不含缓存读写；OpenAI 等协议下 prompt_tokens 包含缓存读
  const denominator =
    isClaude || cacheRead > promptTokens
      ? promptTokens + cacheRead + cacheWrite
      : promptTokens;
  if (denominator <= 0) return null;
  const pct = Math.min(100, (cacheRead / denominator) * 100);
  return pct;
}

export function buildSingleLineDetail(record, text, billingDisplayMode, t) {
  const other = getLogOther(record.other);
  if (record.type === 1 || record.type === 3 || record.type === 7 || record.type === 9) {
    return text ? { primary: text, extraCount: 0 } : null;
  }
  if (record.type === 6) {
    return { primary: text || t('异步任务退款'), extraCount: 0 };
  }
  if (record.type === 5) {
    return text ? { primary: text, extraCount: 0, danger: true } : null;
  }
  if (record.type !== 2) {
    return text ? { primary: text, extraCount: 0 } : null;
  }

  const detailSummary = getUsageLogDetailSummary(
    record,
    text,
    billingDisplayMode,
    t,
  );
  if (!detailSummary || !Array.isArray(detailSummary.segments)) {
    return text ? { primary: text, extraCount: 0 } : null;
  }

  // 本站：按次计费（model_price 不是 -1）时日志里的 model_ratio 是 0，按 token 单价会显示成 $0 / $0/M
  const fixedPrice = Number(other?.model_price);
  if (
    other?.billing_mode !== 'tiered_expr' &&
    billingDisplayMode === 'price' &&
    other?.model_price !== undefined &&
    other?.model_price !== null &&
    Number.isFinite(fixedPrice) &&
    fixedPrice >= 0
  ) {
    const priceText = Number(fixedPrice.toFixed(6)).toString();
    let extra = 0;
    if (getEffectiveGroupRatio(other) !== null) extra += 1;
    return {
      primary: `${t('按次')} · $${priceText} / ${t('次')}`,
      extraCount: extra,
    };
  }

  // 优先拼出新版风格主行：例如「标准 · $3 / $15/M」或「272k_plus · $4 / $15/M」
  if (
    other?.model_ratio !== undefined &&
    other?.model_ratio !== null &&
    other?.billing_mode !== 'tiered_expr' &&
    billingDisplayMode === 'price'
  ) {
    const inputUsd = Number(other.model_ratio) * 2.0;
    const compRatio =
      other.completion_ratio !== undefined && other.completion_ratio !== null
        ? Number(other.completion_ratio)
        : null;
    const fmt = (n) => {
      if (!Number.isFinite(n)) return '0';
      return n % 1 === 0 ? String(n) : Number(n.toFixed(4)).toString();
    };
    const priceStr =
      compRatio !== null
        ? `$${fmt(inputUsd)} / $${fmt(inputUsd * compRatio)}/M`
        : `$${fmt(inputUsd)}/M`;
    const primary = `${t('标准')} · ${priceStr}`;
    let extra = 0;
    if (getPromptCacheSummary(other)) extra += 1;
    if (getEffectiveGroupRatio(other) !== null) extra += 1;
    return { primary, extraCount: extra };
  }

  const flat = detailSummary.segments.map((s) => s.text).filter(Boolean);
  if (flat.length === 0) {
    return text ? { primary: text, extraCount: 0 } : null;
  }
  // 跳过开头的「分组倍率 1x」让主行直接展示模型定价/分层
  const nonDefaultGroup = flat.filter((s) => !/^分组倍率\s*1(\.0+)?x?$/i.test(s.trim()));
  const list = nonDefaultGroup.length > 0 ? nonDefaultGroup : flat;
  return {
    primary: list[0],
    extraCount: Math.max(0, list.length - 1),
  };
}

function toTokenNumber(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return parsed;
}

export function formatTokenCount(value) {
  return toTokenNumber(value).toLocaleString();
}

export function getPromptCacheSummary(other) {
  if (!other || typeof other !== 'object') {
    return null;
  }

  const cacheReadTokens = toTokenNumber(other.cache_tokens);
  const cacheCreationTokens = toTokenNumber(other.cache_creation_tokens);
  const cacheCreationTokens5m = toTokenNumber(other.cache_creation_tokens_5m);
  const cacheCreationTokens1h = toTokenNumber(other.cache_creation_tokens_1h);

  const hasSplitCacheCreation =
    cacheCreationTokens5m > 0 || cacheCreationTokens1h > 0;
  const cacheWriteTokens = hasSplitCacheCreation
    ? cacheCreationTokens5m + cacheCreationTokens1h
    : cacheCreationTokens;

  if (cacheReadTokens <= 0 && cacheWriteTokens <= 0) {
    return null;
  }

  return {
    cacheReadTokens,
    cacheWriteTokens,
  };
}

function normalizeDetailText(detail) {
  return String(detail || '')
    .replace(/\n\r/g, '\n')
    .replace(/\r\n/g, '\n');
}

function getUsageLogGroupSummary(groupRatio, userGroupRatio, t) {
  const parsedUserGroupRatio = Number(userGroupRatio);
  const useUserGroupRatio =
    Number.isFinite(parsedUserGroupRatio) && parsedUserGroupRatio !== -1;
  const ratio = useUserGroupRatio ? userGroupRatio : groupRatio;
  if (ratio === undefined || ratio === null || ratio === '') {
    return '';
  }
  return `${useUserGroupRatio ? t('专属倍率') : t('分组')} ${formatRatio(ratio)}x`;
}

function renderCompactDetailSummary(summarySegments) {
  const segments = Array.isArray(summarySegments)
    ? summarySegments.filter((segment) => segment?.text)
    : [];
  if (!segments.length) {
    return null;
  }

  return (
    <div
      style={{
        maxWidth: 180,
        lineHeight: 1.35,
      }}
    >
      {segments.map((segment, index) => (
        <Typography.Text
          key={`${segment.text}-${index}`}
          type={segment.tone === 'secondary' ? 'tertiary' : undefined}
          size={segment.tone === 'secondary' ? 'small' : undefined}
          style={{
            display: 'block',
            maxWidth: '100%',
            fontSize: 12,
            marginTop: index === 0 ? 0 : 2,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {segment.text}
        </Typography.Text>
      ))}
    </div>
  );
}

function getUsageLogDetailSummary(record, text, billingDisplayMode, t) {
  const other = getLogOther(record.other);

  if (record.type === 6) {
    return {
      segments: [{ text: t('异步任务退款'), tone: 'primary' }],
    };
  }

  if (other == null || record.type !== 2) {
    return null;
  }

  if (
    other?.violation_fee === true ||
    Boolean(other?.violation_fee_code) ||
    Boolean(other?.violation_fee_marker)
  ) {
    const feeQuota = other?.fee_quota ?? record?.quota;
    const groupText = getUsageLogGroupSummary(
      other?.group_ratio,
      other?.user_group_ratio,
      t,
    );
    return {
      segments: [
        groupText ? { text: groupText, tone: 'primary' } : null,
        { text: t('违规扣费'), tone: 'primary' },
        {
          text: `${t('扣费')}：${renderQuota(feeQuota, 6)}`,
          tone: 'secondary',
        },
        text ? { text: `${t('详情')}：${text}`, tone: 'secondary' } : null,
      ].filter(Boolean),
    };
  }

  const summaryOpts = { ...other, displayMode: billingDisplayMode, outputMode: 'segments' };

  if (other?.billing_mode === 'tiered_expr') {
    return { segments: renderTieredModelPriceSimple(summaryOpts) };
  }

  return {
    segments: other?.claude
      ? renderModelPriceSimple({ ...summaryOpts, provider: 'claude' })
      : renderModelPriceSimple({ ...summaryOpts, provider: 'openai' }),
  };
}

export const getLogsColumns = ({
  t,
  COLUMN_KEYS,
  copyText,
  showUserInfoFunc,
  openChannelAffinityUsageCacheModal,
  openLogDetailsModal,
  isAdminUser,
  billingDisplayMode = 'price',
  showCacheHitRate = true,
  sensitiveVisible = true,
}) => {
  return [
    {
      key: COLUMN_KEYS.TIME,
      title: t('时间'),
      dataIndex: 'timestamp2string',
      render: (text, record) => (
        <div
          style={{
            display: 'inline-flex',
            flexDirection: 'column',
            gap: 3,
            minHeight: 32,
            justifyContent: 'center',
            verticalAlign: 'middle',
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 12,
              fontVariantNumeric: 'tabular-nums',
              color: 'var(--semi-color-text-0)',
              lineHeight: 1.25,
            }}
          >
            {text}
          </span>
          {renderTypeBadge(record.type, t)}
        </div>
      ),
    },
    {
      key: COLUMN_KEYS.CHANNEL,
      title: t('渠道'),
      dataIndex: 'channel',
      render: (text, record) => {
        if (
          !(
            isAdminUser &&
            (record.type === 0 ||
              record.type === 2 ||
              record.type === 5 ||
              record.type === 6)
          )
        ) {
          return null;
        }
        const other = getLogOther(record.other);
        const adminInfo = other?.admin_info;
        const isMultiKey = Boolean(adminInfo?.is_multi_key);
        const multiKeyIndex = adminInfo?.multi_key_index;
        const rawUseChannel = Array.isArray(adminInfo?.use_channel)
          ? adminInfo.use_channel.map(String).filter(Boolean)
          : [];
        const hasRetryChain = rawUseChannel.length > 1;
        const channelChain = hasRetryChain ? rawUseChannel.join(' → ') : '';
        const affinity = adminInfo?.channel_affinity || null;
        const channelIdLabel = `#${text}`;
        const channelDisplay = record.channel_name
          ? `${record.channel_name} (#${text})`
          : `#${text}`;

        return (
          <Tooltip
            content={
              <div style={{ lineHeight: 1.55, fontSize: 12 }}>
                <div>{channelDisplay}</div>
                {channelChain ? (
                  <div>
                    {t('重试链')}：{channelChain}
                  </div>
                ) : null}
                {isMultiKey ? (
                  <div>
                    {t('Key')}：{multiKeyIndex}
                  </div>
                ) : null}
                {affinity ? (
                  <div style={{ marginTop: 4 }}>
                    {buildChannelAffinityTooltip(affinity, t)}
                  </div>
                ) : null}
              </div>
            }
          >
            <div
              style={{
                display: 'inline-flex',
                flexDirection: 'column',
                gap: 2,
                maxWidth: 112,
                minHeight: 32,
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  width: 'fit-content',
                }}
              >
                <Tag
                  color={colors[parseInt(text, 10) % colors.length] || 'blue'}
                  shape='circle'
                  size='small'
                  style={{
                    fontFamily:
                      'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                    cursor: 'pointer',
                  }}
                  onClick={(event) => {
                    copyText(event, String(text));
                  }}
                >
                  {channelIdLabel}
                </Tag>
                {isMultiKey && (
                  <Tag color='white' shape='circle' size='small'>
                    {multiKeyIndex}
                  </Tag>
                )}
                {hasRetryChain && (
                  <Popover
                    trigger='click'
                    position='topLeft'
                    content={
                      <div style={{ padding: 10, maxWidth: 260, fontSize: 12 }}>
                        <div style={{ fontWeight: 600, marginBottom: 4 }}>
                          {t('重试渠道链')}
                        </div>
                        <div
                          style={{
                            fontFamily:
                              'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                            color: 'var(--semi-color-text-2)',
                            wordBreak: 'break-all',
                          }}
                        >
                          {channelChain}
                        </div>
                      </div>
                    }
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        color: '#f59e0b',
                        cursor: 'pointer',
                      }}
                      title={t('查看重试渠道链')}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <GitBranch size={13} strokeWidth={2.2} />
                    </span>
                  </Popover>
                )}
                {affinity && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      color: '#f59e0b',
                      cursor: 'pointer',
                    }}
                    title={t('查看渠道亲和性缓存')}
                    onClick={(e) => {
                      e.stopPropagation();
                      openChannelAffinityUsageCacheModal?.(affinity);
                    }}
                  >
                    <Sparkles
                      size={13}
                      strokeWidth={2}
                      color='currentColor'
                      fill='currentColor'
                    />
                  </span>
                )}
              </div>
              {record.channel_name ? (
                <span
                  style={{
                    fontSize: 11.5,
                    color: 'var(--semi-color-text-2)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.25,
                  }}
                >
                  {sensitiveVisible ? record.channel_name : '••••'}
                </span>
              ) : null}
            </div>
          </Tooltip>
        );
      },
    },
    {
      key: COLUMN_KEYS.USERNAME,
      title: t('用户'),
      dataIndex: 'username',
      render: (text, record) => {
        if (!isAdminUser || !text) return <></>;
        return (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              maxWidth: 92,
              cursor: 'pointer',
            }}
            onClick={(event) => {
              event.stopPropagation();
              showUserInfoFunc(record.user_id);
            }}
          >
            <Avatar
              size='extra-small'
              color={stringToColor(text)}
              style={{ flexShrink: 0 }}
            >
              {sensitiveVisible
                ? typeof text === 'string' && text.slice(0, 1).toUpperCase()
                : '•'}
            </Avatar>
            <Tooltip content={sensitiveVisible ? text : '••••'}>
              <span
                style={{
                  fontSize: 12.5,
                  color: 'var(--semi-color-text-1)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {sensitiveVisible ? text : '••••'}
              </span>
            </Tooltip>
          </div>
        );
      },
    },
    {
      key: COLUMN_KEYS.TOKEN,
      title: t('令牌'),
      dataIndex: 'token_name',
      render: (text, record) => {
        if (
          !(
            record.type === 0 ||
            record.type === 2 ||
            record.type === 5 ||
            record.type === 6
          )
        ) {
          return <></>;
        }
        const other = getLogOther(record.other);
        const group = record.group || other?.group || '';
        const groupRatio = getEffectiveGroupRatio(other);
        const promoBase = getPromoBaseRatio(other);
        const tokenLabel = text ? t(text) : '';
        const shownToken = sensitiveVisible ? tokenLabel : '••••';
        const shownGroup = sensitiveVisible ? group : '••••';

        return (
          <div
            style={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              justifyContent: 'center',
              gap: 3,
              maxWidth: promoBase !== null ? 200 : 132,
              minHeight: 32,
            }}
          >
            {tokenLabel ? (
              <Tooltip content={shownToken}>
                <span
                  className='ul-token-pill'
                  role='button'
                  tabIndex={0}
                  onClick={(event) => {
                    if (sensitiveVisible) copyText(event, text);
                  }}
                  onKeyDown={(event) => {
                    if (
                      sensitiveVisible &&
                      (event.key === 'Enter' || event.key === ' ')
                    ) {
                      copyText(event, text);
                    }
                  }}
                >
                  <KeyRound
                    size={11}
                    strokeWidth={2}
                    style={{
                      flexShrink: 0,
                      color: 'var(--semi-color-text-2)',
                    }}
                  />
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {shownToken}
                  </span>
                </span>
              </Tooltip>
            ) : null}
            {(group || groupRatio !== null) && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  maxWidth: '100%',
                  fontSize: 11.5,
                  lineHeight: 1.2,
                  paddingLeft: 2,
                }}
              >
                {group ? (
                  <span
                    className={`ul-group-name ul-color-${
                      sensitiveVisible
                        ? getUpstreamSemanticColor(group)
                        : 'grey'
                    }`}
                    title={shownGroup}
                  >
                    {shownGroup}
                  </span>
                ) : null}
                {groupRatio !== null ? (
                  <span
                    style={{
                      color:
                        promoBase !== null
                          ? PROMO_COLOR
                          : 'var(--semi-color-text-3)',
                      fontWeight: promoBase !== null ? 600 : undefined,
                      fontVariantNumeric: 'tabular-nums',
                      flexShrink: 0,
                    }}
                  >
                    {formatRatioCompact(groupRatio)}x
                  </span>
                ) : null}
                {promoBase !== null ? (
                  <Tooltip
                    content={t('特价 {{ratio}}x，原价 {{base}}x', {
                      ratio: formatRatioCompact(groupRatio),
                      base: formatRatioCompact(promoBase),
                    })}
                  >
                    <span className='inline-flex shrink-0'>
                      <PromoTag />
                    </span>
                  </Tooltip>
                ) : null}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: COLUMN_KEYS.MODEL,
      title: t('模型'),
      dataIndex: 'model_name',
      render: (text, record) => {
        return record.type === 0 ||
          record.type === 2 ||
          record.type === 5 ||
          record.type === 6 ? (
          <>{renderModelName(record, copyText, t)}</>
        ) : (
          <></>
        );
      },
    },
    {
      key: COLUMN_KEYS.STREAM,
      title: t('流'),
      dataIndex: 'is_stream',
      render: (_, record) => {
        if (!(record.type === 2 || record.type === 5)) {
          return <></>;
        }
        const other = getLogOther(record.other);
        return (
          <StreamSpeedCell
            isStream={Boolean(record.is_stream)}
            isTask={other?.is_task === true}
            isSyncTask={other?.task_sync === true}
            useTimeSec={record.use_time}
            completionTokens={record.completion_tokens}
            streamStatus={other?.stream_status}
            showStreamStatus={isAdminUser}
            t={t}
          />
        );
      },
    },
    {
      key: COLUMN_KEYS.TOKENS,
      title: (
        <div className='flex items-center gap-1'>
          {t('Token')}
          <Tooltip
            content={t(
              '格式：输入 / 输出。根据 Anthropic 协定，/v1/messages 的输入 tokens 仅统计非缓存输入，不包含缓存读取与缓存写入 tokens。',
            )}
          >
            <IconHelpCircle className='text-gray-400 cursor-help' />
          </Tooltip>
        </div>
      ),
      dataIndex: 'prompt_tokens',
      render: (_, record) => {
        if (
          !(
            record.type === 0 ||
            record.type === 2 ||
            record.type === 5 ||
            record.type === 6
          )
        ) {
          return <></>;
        }
        const promptTokens = Number(record.prompt_tokens || 0);
        const completionTokens = Number(record.completion_tokens || 0);
        if (promptTokens === 0 && completionTokens === 0) {
          return (
            <span style={{ fontSize: 12, color: 'var(--semi-color-text-3)' }}>
              -
            </span>
          );
        }
        const other = getLogOther(record.other);
        const cacheSummary = getPromptCacheSummary(other);
        const cacheRead = cacheSummary?.cacheReadTokens || 0;
        const cacheWrite = cacheSummary?.cacheWriteTokens || 0;
        const hitRate = showCacheHitRate
          ? calcCacheHitRate(
              promptTokens,
              cacheRead,
              cacheWrite,
              Boolean(other?.claude),
            )
          : null;

        return (
          <div
            style={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              justifyContent: 'center',
              gap: 2,
              minHeight: 32,
              lineHeight: 1.3,
              whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                fontFamily:
                  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                fontSize: 12.5,
                fontWeight: 550,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--semi-color-text-0)',
              }}
            >
              {promptTokens.toLocaleString()} /{' '}
              {completionTokens.toLocaleString()}
            </span>
            {(cacheRead > 0 || cacheWrite > 0) && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11.5,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--semi-color-text-2)',
                }}
              >
                {cacheRead > 0 ? (
                  <span>
                    {t('缓存')} ↓ {formatTokenCount(cacheRead)}
                  </span>
                ) : null}
                {cacheWrite > 0 ? (
                  <span>↑ {formatTokenCount(cacheWrite)}</span>
                ) : null}
              </div>
            )}
            {hitRate !== null && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 11,
                  color: 'var(--semi-color-text-2)',
                }}
              >
                <span>{t('缓存命中率')}</span>
                <span className='ul-cache-hit-badge'>{hitRate.toFixed(1)}%</span>
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: COLUMN_KEYS.COST,
      title: t('费用'),
      dataIndex: 'quota',
      render: (text, record) => {
        if (
          !(
            record.type === 0 ||
            record.type === 2 ||
            record.type === 5 ||
            record.type === 6
          )
        ) {
          return <></>;
        }
        const other = getLogOther(record.other);
        const isSubscription = other?.billing_source === 'subscription';
        return (
          <span className='ul-cost-chip'>
            {isSubscription && (
              <Tooltip content={t('由订阅抵扣')}>
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: '#10b981',
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                />
              </Tooltip>
            )}
            <span>{renderQuota(text, 6)}</span>
          </span>
        );
      },
    },
    {
      key: COLUMN_KEYS.USE_TIME,
      title: t('耗时'),
      dataIndex: 'use_time',
      render: (text, record) => {
        if (!(record.type === 2 || record.type === 5)) {
          return <></>;
        }
        const other = getLogOther(record.other);
        return (
          <TimingMetricsCell
            useTimeSec={text}
            completionTokens={record.completion_tokens}
            frtMs={other?.frt}
            isStream={Boolean(record.is_stream)}
            t={t}
          />
        );
      },
    },
    {
      key: COLUMN_KEYS.IP,
      title: (
        <div className='flex items-center gap-1'>
          {t('IP')}
          <Tooltip
            content={t(
              '只有当用户设置开启IP记录时，才会进行请求和错误类型日志的IP记录',
            )}
          >
            <IconHelpCircle className='text-gray-400 cursor-help' />
          </Tooltip>
        </div>
      ),
      dataIndex: 'ip',
      render: (text, record) => {
        // 本站：用户侧不显示 IP
        const showIp =
          isAdminUser &&
          (record.type === 2 || record.type === 5 || record.type === 1) &&
          text;
        if (showIp && !sensitiveVisible) {
          return (
            <span style={{ fontSize: 12, color: 'var(--semi-color-text-2)' }}>
              ••••
            </span>
          );
        }
        return showIp ? (
          <Tooltip content={text}>
            <span
              style={{
                fontFamily:
                  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                fontSize: 12,
                color: 'var(--semi-color-text-1)',
                cursor: 'pointer',
              }}
              onClick={(event) => {
                copyText(event, text);
              }}
            >
              {text}
            </span>
          </Tooltip>
        ) : (
          <></>
        );
      },
    },
    {
      key: COLUMN_KEYS.DETAILS,
      title: t('详情'),
      dataIndex: 'content',
      render: (text, record) => {
        const line = buildSingleLineDetail(record, text, billingDisplayMode, t);
        if (!line) {
          return (
            <span style={{ color: 'var(--semi-color-text-3)', fontSize: 12 }}>
              —
            </span>
          );
        }
        return (
          <button
            type='button'
            className='ul-detail-line'
            title={t('点击查看完整日志详情')}
            style={line.danger ? { color: 'var(--semi-color-danger)' } : undefined}
            onClick={(e) => {
              e.stopPropagation();
              openLogDetailsModal?.(record);
            }}
          >
            <span className='ul-detail-primary'>{line.primary}</span>
            {line.extraCount > 0 ? (
              <span className='ul-detail-more'>+{line.extraCount}</span>
            ) : null}
          </button>
        );
      },
    },
  ];
};
