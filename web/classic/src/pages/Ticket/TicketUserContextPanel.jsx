/*
管理侧工单详情右侧「用户上下文面板」：
- 用户基础信息（当前余额 / 累计充值 / 累计赠送 / 历史已用 / 累计请求 / 注册时间 + 跳转用户管理/使用日志）
- 历史工单（最近 10 张，标注当前，点击切换）
- 最近充值（最近 5 笔，pending 醒目高亮 + 一键补单）
*/

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal, Spin } from '@douyinfe/semi-ui';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  API,
  copy,
  renderQuota,
  showError,
  showSuccess,
  timestamp2string,
} from '../../helpers';
import { PAYMENT_METHOD_MAP } from '../../constants';
import { formatRelativeUnix, getStatusMeta } from './ticketUtils';

const TOPUP_STATUS = {
  success: { label: '已支付', tone: 'ok' },
  pending: { label: '待支付', tone: 'warn' },
  failed: { label: '失败', tone: 'danger' },
  expired: { label: '已过期', tone: 'muted' },
};

// 标签只有 ok / warn / danger / info 四种样式，其余状态按 info 显示
const TAG_TONES = new Set(['ok', 'warn', 'danger']);
const topupTagTone = (tone) => (TAG_TONES.has(tone) ? tone : 'info');

// 金额币种由后端按支付渠道给出（Stripe 是美元）；冷门币种没有符号时显示币种代码
const formatTopupMoney = (order) => {
  const amount = Number(order?.money || 0).toFixed(2);
  if (order?.currency_symbol) return `${order.currency_symbol}${amount}`;
  if (order?.currency_code) return `${order.currency_code} ${amount}`;
  return amount;
};

const AVATAR_COLORS = [
  '#0ea5e9',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#3b82f6',
];
const avatarBg = (name) => {
  let hash = 0;
  const s = String(name || 'U');
  for (let i = 0; i < s.length; i++)
    hash = s.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

const TicketUserContextPanel = ({
  context,
  loading,
  currentTicketId,
  onReloadContext,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [copiedField, setCopiedField] = useState('');
  const [completingTrade, setCompletingTrade] = useState('');

  const handleCopy = async (key, value) => {
    if (!value) return;
    if (await copy(String(value))) {
      setCopiedField(key);
      showSuccess(t('已复制到剪贴板'));
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === key ? '' : prev));
      }, 1500);
    }
  };

  const handleCompleteTopup = (tradeNo) => {
    Modal.confirm({
      title: t('确认补单'),
      content: t('确认将订单 {{no}} 标记为支付成功并为用户入账？', {
        no: tradeNo,
      }),
      onOk: async () => {
        setCompletingTrade(tradeNo);
        try {
          const res = await API.post('/api/user/topup/complete', {
            trade_no: tradeNo,
          });
          if (res.data?.success) {
            showSuccess(t('补单成功'));
            onReloadContext?.();
          } else {
            showError(res.data?.message || t('补单失败'));
          }
        } catch (err) {
          showError(err?.response?.data?.message || t('补单失败'));
        } finally {
          setCompletingTrade('');
        }
      },
    });
  };

  if (loading && !context) {
    return (
      <aside className='tk-ctx-col'>
        <div
          className='tk-ctx-card'
          style={{ alignItems: 'center', padding: 40 }}
        >
          <Spin />
        </div>
      </aside>
    );
  }

  const user = context?.user || {};
  const stats = context?.stats || {};
  const tickets = context?.tickets || { total: 0, open: 0, recent: [] };
  const recentTopups = context?.recent_topups || [];
  // 后端按币种分开给（易支付是人民币，Stripe / 线下是美元），不同币种不能直接相加
  const topupTotals = context?.topup_totals || [];
  const topupTotalText =
    topupTotals.length > 0
      ? topupTotals
          .map((item) =>
            formatTopupMoney({
              money: item.amount,
              currency_code: item.currency_code,
              currency_symbol: item.currency_symbol,
            }),
          )
          .join(' + ')
      : formatTopupMoney({ money: 0, currency_symbol: '¥' });
  const displayName = user.display_name || user.username || '-';
  const initial = (user.username || displayName || 'U')
    .slice(0, 1)
    .toUpperCase();

  return (
    <aside className='tk-ctx-col'>
      {/* 1. 用户基础信息 */}
      <div className='tk-ctx-card'>
        <div className='tk-ctx-head'>
          <span className='tk-ctx-title'>{t('用户基础信息')}</span>
        </div>

        <div className='tk-ctx-user'>
          <span
            className='tk-avatar'
            style={{ background: avatarBg(user.username) }}
          >
            {initial}
          </span>
          <div className='tk-ctx-user-info'>
            <div className='tk-ctx-user-name' title={displayName}>
              {displayName}
            </div>
            <div className='tk-ctx-user-sub tk-mono'>
              @{user.username || '-'} · #{user.id || '-'}
            </div>
          </div>
        </div>

        <div className='tk-ctx-tags'>
          <span
            className={`tk-ctx-tag ${Number(user.status) === 2 ? 'danger' : 'ok'}`}
          >
            {Number(user.status) === 2 ? t('已禁用') : t('已启用')}
          </span>
          {user.group ? (
            <span className='tk-ctx-tag info'>{user.group}</span>
          ) : null}
        </div>

        <div className='tk-ctx-kv-list'>
          {user.email ? (
            <div className='tk-ctx-kv'>
              <span>{t('邮箱')}</span>
              <button
                type='button'
                className='tk-ctx-copy tk-mono'
                onClick={() => handleCopy('email', user.email)}
                title={user.email}
              >
                <span>{user.email}</span>
                {copiedField === 'email' ? (
                  <Check size={12} color='#10b981' />
                ) : (
                  <Copy size={12} />
                )}
              </button>
            </div>
          ) : null}

          <div className='tk-ctx-kv'>
            <span>{t('当前余额')}</span>
            <strong className='tk-mono'>{renderQuota(user.quota || 0)}</strong>
          </div>
          <div className='tk-ctx-kv'>
            <span>{t('累计充值')}</span>
            <strong className='tk-mono'>{topupTotalText}</strong>
          </div>
          <div className='tk-ctx-kv'>
            <span>{t('累计赠送')}</span>
            <strong className='tk-mono'>
              {renderQuota(stats.bonus_total || 0)}
            </strong>
          </div>
          <div className='tk-ctx-kv'>
            <span>{t('历史已用')}</span>
            <strong className='tk-mono'>
              {renderQuota(user.used_quota || 0)}
            </strong>
          </div>
          <div className='tk-ctx-kv'>
            <span>{t('累计请求')}</span>
            <strong className='tk-mono'>
              {Number(user.request_count || 0).toLocaleString()}
            </strong>
          </div>
          <div className='tk-ctx-kv'>
            <span>{t('注册时间')}</span>
            <strong className='tk-mono'>
              {user.created_at ? timestamp2string(user.created_at) : '-'}
            </strong>
          </div>
        </div>

        {user.username ? (
          <div className='tk-ctx-links'>
            <button
              type='button'
              className='tk-ctx-link-btn'
              onClick={() =>
                navigate(
                  `/console/user?keyword=${encodeURIComponent(user.username)}`,
                )
              }
            >
              <ExternalLink size={12} />
              <span>{t('查看用户')}</span>
            </button>
            <button
              type='button'
              className='tk-ctx-link-btn'
              onClick={() =>
                navigate(
                  `/console/log?username=${encodeURIComponent(user.username)}`,
                )
              }
            >
              <ExternalLink size={12} />
              <span>{t('使用日志')}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* 2. 历史工单 */}
      <div className='tk-ctx-card'>
        <div className='tk-ctx-head'>
          <span className='tk-ctx-title'>{t('历史工单')}</span>
          <span className='tk-muted tk-mono'>
            {t('共 {{total}} 单 · {{open}} 单处理中', {
              total: tickets.total || 0,
              open: tickets.open || 0,
            })}
          </span>
        </div>

        {(tickets.recent || []).length === 0 ? (
          <div className='tk-muted'>{t('暂无历史工单')}</div>
        ) : (
          <div className='tk-ctx-history-list'>
            {(tickets.recent || []).map((item) => {
              const isCurrent = Number(item.id) === Number(currentTicketId);
              const meta = getStatusMeta(item.status, true);
              return (
                <button
                  type='button'
                  key={item.id}
                  className={`tk-ctx-history-item${isCurrent ? ' is-current' : ''}`}
                  onClick={() => {
                    if (!isCurrent)
                      navigate(`/console/ticket-admin/${item.id}`);
                  }}
                >
                  <div className='tk-ctx-history-top'>
                    <span className='tk-ctx-history-no tk-mono'>
                      {item.ticket_no}
                      {isCurrent ? (
                        <span className='tk-ctx-current-pill'>{t('当前')}</span>
                      ) : null}
                    </span>
                    <span className={`tk-status-text sm tone-${meta.tone}`}>
                      {t(meta.label)}
                    </span>
                  </div>
                  <div className='tk-ctx-history-sum'>
                    {item.summary || '-'}
                  </div>
                  <div className='tk-muted'>
                    {formatRelativeUnix(
                      item.last_message_at || item.created_at,
                      t,
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. 最近充值 */}
      <div className='tk-ctx-card'>
        <div className='tk-ctx-head'>
          <span className='tk-ctx-title'>{t('最近充值')}</span>
          {recentTopups.length > 0 ? (
            <span className='tk-muted tk-mono'>
              {t('最近 {{n}} 笔', { n: recentTopups.length })}
            </span>
          ) : null}
        </div>

        {recentTopups.length === 0 ? (
          <div className='tk-muted'>{t('暂无充值记录')}</div>
        ) : (
          <div className='tk-ctx-history-list'>
            {recentTopups.map((order) => {
              const isPending = order.status === 'pending';
              const st = TOPUP_STATUS[order.status] || {
                label: order.status,
                tone: 'muted',
              };
              const methodName =
                PAYMENT_METHOD_MAP?.[order.payment_method] ||
                order.payment_method ||
                '-';
              return (
                <div
                  key={order.trade_no}
                  className={`tk-ctx-topup-item${isPending ? ' is-pending' : ''}`}
                >
                  <div className='tk-ctx-topup-row'>
                    <strong className='tk-mono'>
                      {formatTopupMoney(order)}
                      {Number(order.bonus_quota || 0) > 0
                        ? ` (+${renderQuota(order.bonus_quota)})`
                        : ''}
                    </strong>
                    <span className={`tk-ctx-tag ${topupTagTone(st.tone)}`}>
                      {t(st.label)}
                    </span>
                  </div>
                  <div className='tk-ctx-topup-row'>
                    <button
                      type='button'
                      className='tk-ctx-copy tk-ctx-topup-trade tk-mono'
                      onClick={() => handleCopy(order.trade_no, order.trade_no)}
                      title={order.trade_no}
                    >
                      <span>{order.trade_no}</span>
                      {copiedField === order.trade_no ? (
                        <Check size={11} color='#10b981' />
                      ) : (
                        <Copy size={11} />
                      )}
                    </button>
                    <span className='tk-muted'>{t(methodName)}</span>
                  </div>
                  <div className='tk-ctx-topup-row'>
                    <span className='tk-muted tk-mono'>
                      {order.create_time
                        ? timestamp2string(order.create_time)
                        : '-'}
                    </span>
                    {isPending ? (
                      <button
                        type='button'
                        className='tk-pill-btn primary sm'
                        disabled={completingTrade === order.trade_no}
                        onClick={() => handleCompleteTopup(order.trade_no)}
                      >
                        {completingTrade === order.trade_no
                          ? t('处理中...')
                          : t('补单')}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};

export default TicketUserContextPanel;
