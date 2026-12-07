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

/*
对齐新版钱包底部「历史账单」通栏卡片：
按订单号搜索 + 支付方式筛选 + 刷新 + 交易明细表（含收据开具与管理员补单）。
*/

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  Modal,
  Select,
  Table,
  Tag,
  Toast,
  Tooltip,
  Typography,
} from '@douyinfe/semi-ui';
import { Coins, Receipt, RefreshCw, Search } from 'lucide-react';
import { API, renderQuota, timestamp2string } from '../../helpers';
import { isAdmin } from '../../helpers/utils';
import { PAYMENT_METHOD_MAP } from '../../constants';
import ReceiptModal from './modals/ReceiptModal';

const { Text } = Typography;

const STATUS_CONFIG = {
  success: { type: 'success', key: '成功' },
  pending: { type: 'warning', key: '待支付' },
  failed: { type: 'danger', key: '失败' },
  expired: { type: 'danger', key: '已过期' },
};

const TopupHistoryCard = ({ t, refreshTick = 0 }) => {
  const [loading, setLoading] = useState(false);
  const [topups, setTopups] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const [methodFilter, setMethodFilter] = useState('all');
  const [selected, setSelected] = useState([]);
  const [receipt, setReceipt] = useState({
    visible: false,
    tradeNo: '',
    tradeNos: null,
  });

  const userIsAdmin = useMemo(() => isAdmin(), []);

  const loadTopups = useCallback(
    async (currentPage, currentPageSize, kw) => {
      setLoading(true);
      try {
        const base = userIsAdmin ? '/api/user/topup' : '/api/user/topup/self';
        const qs =
          `p=${currentPage}&page_size=${currentPageSize}` +
          (kw ? `&keyword=${encodeURIComponent(kw)}` : '');
        const res = await API.get(`${base}?${qs}`);
        const { success, message, data } = res.data;
        if (success) {
          setTopups(data.items || []);
          setTotal(data.total || 0);
        } else {
          Toast.error({ content: message || t('加载失败') });
        }
      } catch {
        Toast.error({ content: t('加载账单失败') });
      } finally {
        setLoading(false);
      }
    },
    [t, userIsAdmin],
  );

  useEffect(() => {
    loadTopups(page, pageSize, keyword);
  }, [loadTopups, page, pageSize, keyword, refreshTick]);

  useEffect(() => {
    setSelected([]);
  }, [page, pageSize, keyword, methodFilter]);

  const methodOptions = useMemo(() => {
    const map = new Map([['all', t('全部支付方式')]]);
    Object.entries(PAYMENT_METHOD_MAP || {}).forEach(([k, label]) => {
      map.set(k, t(label));
    });
    topups.forEach((item) => {
      const m = item.payment_method;
      if (m && !map.has(m)) map.set(m, m);
    });
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [t, topups]);

  const filteredTopups = useMemo(() => {
    if (methodFilter === 'all') return topups;
    return topups.filter((item) => item.payment_method === methodFilter);
  }, [topups, methodFilter]);

  const mergeBlockReason = useMemo(() => {
    if (selected.length < 2) return null;
    const currencies = new Set(
      selected.map((r) => r.currency_code || '').filter(Boolean),
    );
    if (currencies.size > 1) {
      return t('所选订单币种不一致，无法合并开具');
    }
    const owners = new Set(selected.map((r) => r.user_id));
    if (owners.size > 1) {
      return t('所选订单不属于同一用户，无法合并开具');
    }
    return null;
  }, [selected, t]);

  const handleAdminComplete = async (tradeNo) => {
    try {
      const res = await API.post('/api/user/topup/complete', {
        trade_no: tradeNo,
      });
      const { success, message } = res.data;
      if (success) {
        Toast.success({ content: t('补单成功') });
        await loadTopups(page, pageSize, keyword);
      } else {
        Toast.error({ content: message || t('补单失败') });
      }
    } catch {
      Toast.error({ content: t('补单失败') });
    }
  };

  const confirmAdminComplete = (tradeNo) => {
    Modal.confirm({
      title: t('确认补单'),
      content: t('是否将该订单标记为成功并为用户入账？'),
      onOk: () => handleAdminComplete(tradeNo),
    });
  };

  const isSubscriptionTopup = (record) => {
    const tradeNo = (record?.trade_no || '').toLowerCase();
    return Number(record?.amount || 0) === 0 && tradeNo.startsWith('sub');
  };

  const columns = useMemo(() => {
    const base = [
      ...(userIsAdmin
        ? [
            {
              title: t('用户ID'),
              dataIndex: 'user_id',
              width: 80,
              render: (v) => <span className='font-mono'>{v ?? '-'}</span>,
            },
          ]
        : []),
      {
        title: t('订单号'),
        dataIndex: 'trade_no',
        render: (text) => (
          <Text copyable className='font-mono text-xs'>
            {text}
          </Text>
        ),
      },
      {
        title: t('支付方式'),
        dataIndex: 'payment_method',
        render: (pm) => {
          const displayName = PAYMENT_METHOD_MAP[pm];
          return <Text>{displayName ? t(displayName) : pm || '-'}</Text>;
        },
      },
      {
        title: t('充值额度'),
        dataIndex: 'amount',
        render: (amount, record) => {
          if (isSubscriptionTopup(record)) {
            return (
              <Tag color='purple' shape='circle' size='small'>
                {t('订阅套餐')}
              </Tag>
            );
          }
          return (
            <span className='inline-flex items-center gap-1 font-mono'>
              <Coins size={14} />
              <span>{amount}</span>
              {Number(record?.bonus_quota) > 0 && (
                <span
                  className='text-xs'
                  style={{ color: 'var(--semi-color-success)' }}
                >
                  +{renderQuota(record.bonus_quota)} {t('赠送')}
                </span>
              )}
            </span>
          );
        },
      },
      {
        title: t('支付金额'),
        dataIndex: 'money',
        render: (money, record) => (
          <span className='font-mono font-semibold'>
            {record.currency_symbol ||
              (record.currency_code ? `${record.currency_code} ` : '¥')}
            {Number(money || 0).toFixed(2)}
          </span>
        ),
      },
      {
        title: t('状态'),
        dataIndex: 'status',
        render: (status) => {
          const config = STATUS_CONFIG[status] || {
            type: 'primary',
            key: status,
          };
          return (
            <span className='inline-flex items-center gap-1.5'>
              <Badge dot type={config.type} />
              <span>{t(config.key)}</span>
            </span>
          );
        },
      },
      {
        title: t('创建时间'),
        dataIndex: 'create_time',
        width: 165,
        render: (v) => (
          <span className='font-mono text-xs text-[var(--semi-color-text-2)]'>
            {v ? timestamp2string(v) : '-'}
          </span>
        ),
      },
      {
        title: t('操作'),
        key: 'action',
        width: 110,
        render: (_, record) => (
          <div className='inline-flex items-center gap-1'>
            {record.status === 'success' && (
              <Button
                size='small'
                theme='borderless'
                icon={<Receipt size={13} />}
                onClick={() =>
                  setReceipt({
                    visible: true,
                    tradeNo: record.trade_no,
                    tradeNos: null,
                  })
                }
              >
                {t('收据')}
              </Button>
            )}
            {userIsAdmin && record.status === 'pending' && (
              <Button
                size='small'
                type='primary'
                theme='outline'
                onClick={() => confirmAdminComplete(record.trade_no)}
              >
                {t('补单')}
              </Button>
            )}
          </div>
        ),
      },
    ];
    return base;
  }, [t, userIsAdmin]);

  return (
    <div className='wallet-card' id='wallet-billing-history'>
      <div className='wallet-card-head'>
        <div className='wallet-card-title'>
          <span className='wallet-icon-badge tone-info'>
            <Receipt size={15} />
          </span>
          <div className='min-w-0'>
            <div className='wallet-card-name'>{t('历史账单')}</div>
            <div className='wallet-card-desc'>
              {t('查看您的充值交易记录和付款历史')}
            </div>
          </div>
        </div>
        {selected.length >= 2 && (
          <Tooltip content={mergeBlockReason || ''}>
            <span>
              <Button
                size='small'
                theme='solid'
                disabled={!!mergeBlockReason}
                onClick={() =>
                  setReceipt({
                    visible: true,
                    tradeNo: '',
                    tradeNos: selected.map((r) => r.trade_no),
                  })
                }
              >
                {t('合并开具收据')} ({selected.length})
              </Button>
            </span>
          </Tooltip>
        )}
      </div>

      <div className='wallet-card-body wallet-history-body'>
        <div className='wallet-history-toolbar'>
          <Input
            className='wallet-history-search'
            prefix={<Search size={14} />}
            placeholder={t('按订单号搜索...')}
            value={keyword}
            showClear
            onChange={(v) => {
              setKeyword(v);
              setPage(1);
            }}
          />
          <Select
            className='wallet-history-select'
            value={methodFilter}
            optionList={methodOptions}
            onChange={setMethodFilter}
          />
          <button
            type='button'
            className='wallet-history-refresh'
            onClick={() => loadTopups(page, pageSize, keyword)}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>{t('刷新')}</span>
          </button>
        </div>

        <Table
          className='wallet-history-table'
          size='small'
          rowKey='trade_no'
          columns={columns}
          dataSource={filteredTopups}
          loading={loading}
          rowSelection={{
            selectedRowKeys: selected.map((r) => r.trade_no),
            getCheckboxProps: (record) => ({
              disabled: record.status !== 'success',
            }),
            onChange: (_, rows) => setSelected(rows || []),
          }}
          empty={
            <div className='wallet-history-empty'>
              <Receipt size={26} />
              <span>{t('未找到账单记录')}</span>
            </div>
          }
          pagination={
            total > pageSize
              ? {
                  currentPage: page,
                  pageSize,
                  total,
                  onPageChange: setPage,
                  onPageSizeChange: (ps) => {
                    setPageSize(ps);
                    setPage(1);
                  },
                }
              : false
          }
        />
      </div>

      <ReceiptModal
        visible={receipt.visible}
        tradeNo={receipt.tradeNo}
        tradeNos={receipt.tradeNos}
        onCancel={() =>
          setReceipt({ visible: false, tradeNo: '', tradeNos: null })
        }
        t={t}
      />
    </div>
  );
};

export default TopupHistoryCard;
