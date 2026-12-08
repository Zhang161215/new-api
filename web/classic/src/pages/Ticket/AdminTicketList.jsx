/*
管理侧「工单管理」列表页（/console/ticket-admin）
1:1 对齐参考截图：搜索工单编号/用户名/邮箱/描述 + 状态/类型筛选 + 多选批量关闭 + 未读红点。
*/

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { Input, Modal, Select, Table } from '@douyinfe/semi-ui';
import { Inbox, MessageSquare, RefreshCw, Search, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import {
  formatRelativeUnix,
  getCategoryTone,
  getStatusMeta,
  notifyTicketBadgeRefresh,
  SEARCH_DEBOUNCE_MS,
} from './ticketUtils';
import './ticket.css';

const PAGE_SIZE = 20;

const AdminTicketList = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [config, setConfig] = useState(null);
  const [stats, setStats] = useState({ pending: 0, unread: 0 });
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // keywordInput 是输入框里的字；keyword 是真正拿去查询的（停止输入一会儿或回车后才更新）
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [batchClosing, setBatchClosing] = useState(false);

  const loadConfigAndStats = useCallback(async () => {
    try {
      const [cfgRes, statRes] = await Promise.all([
        API.get('/api/ticket/config', { skipErrorHandler: true }),
        API.get('/api/ticket/admin/stats', { skipErrorHandler: true }),
      ]);
      if (cfgRes.data?.success) setConfig(cfgRes.data.data || null);
      if (statRes.data?.success && statRes.data.data) {
        setStats(statRes.data.data);
      }
    } catch {
      // ignore
    }
  }, []);

  // 每次请求编号递增，只认最新一次的返回，避免慢的旧请求把新结果盖掉
  const listRequestRef = useRef(0);

  const loadList = useCallback(
    async (p) => {
      const requestId = ++listRequestRef.current;
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('p', String(p));
        params.set('page_size', String(PAGE_SIZE));
        if (keyword) params.set('keyword', keyword);
        if (statusFilter) params.set('status', statusFilter);
        if (categoryFilter) params.set('category', categoryFilter);
        const res = await API.get(`/api/ticket/admin?${params.toString()}`);
        if (requestId !== listRequestRef.current) return;
        const { success, message, data } = res.data || {};
        if (success && data) {
          const nextItems = data.items || [];
          const nextTotal = Number(data.total || 0);
          const lastPage = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
          // 当前页已经没有数据（例如最后一页的工单被批量关闭）：退到最后一页，
          // 否则会停在空页上，而总数不足一页时分页器又是隐藏的
          if (nextItems.length === 0 && p > lastPage) {
            setPage(lastPage);
            return;
          }
          setItems(nextItems);
          setTotal(nextTotal);
          setSelectedIds([]);
          notifyTicketBadgeRefresh();
        } else {
          showError(message || t('加载工单列表失败'));
        }
      } catch (err) {
        if (requestId !== listRequestRef.current) return;
        showError(err?.response?.data?.message || t('加载工单列表失败'));
      } finally {
        if (requestId === listRequestRef.current) setLoading(false);
      }
    },
    [keyword, statusFilter, categoryFilter, t],
  );

  useEffect(() => {
    loadConfigAndStats();
  }, [loadConfigAndStats]);

  useEffect(() => {
    loadList(page);
  }, [loadList, page]);

  const applyKeyword = () => {
    const next = keywordInput.trim();
    if (next === keyword) return;
    setKeyword(next);
    setPage(1);
  };

  // 停止输入一会儿后再查询，不再每敲一个字发一次请求
  useEffect(() => {
    const next = keywordInput.trim();
    if (next === keyword) return undefined;
    const timer = window.setTimeout(() => {
      setKeyword(next);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [keywordInput, keyword]);

  const handleBatchClose = () => {
    if (selectedIds.length === 0) return;
    Modal.confirm({
      title: t('批量关闭 {{n}} 张工单？', { n: selectedIds.length }),
      content: t('关闭后用户将无法继续回复，必要时可由管理员重新打开。'),
      onOk: async () => {
        setBatchClosing(true);
        try {
          const res = await API.post('/api/ticket/admin/batch-close', {
            ids: selectedIds,
          });
          if (res.data?.success) {
            const closedCount = res.data?.data?.closed ?? selectedIds.length;
            showSuccess(t('已关闭 {{n}} 张工单', { n: closedCount }));
            setSelectedIds([]);
            await Promise.all([loadList(page), loadConfigAndStats()]);
          } else {
            showError(res.data?.message || t('批量关闭失败'));
          }
        } catch (err) {
          showError(err?.response?.data?.message || t('批量关闭失败'));
        } finally {
          setBatchClosing(false);
        }
      },
    });
  };

  const statusOptions = useMemo(
    () => [
      { value: '', label: t('全部状态') },
      { value: '1', label: t('待处理') },
      { value: '2', label: t('待用户回复') },
      { value: '3', label: t('已关闭') },
    ],
    [t],
  );

  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('全部问题类型') },
      ...(config?.categories || []).map((c) => ({
        value: c.key,
        label: c.label,
      })),
    ],
    [config?.categories, t],
  );

  const columns = [
    {
      title: t('工单编号'),
      dataIndex: 'ticket_no',
      width: 168,
      render: (no, record) => (
        <span className='tk-no-cell tk-mono'>
          {record.unread ? (
            <span className='tk-unread-dot' title={t('用户有新消息')} />
          ) : null}
          <span>{no}</span>
        </span>
      ),
    },
    {
      title: t('用户'),
      dataIndex: 'user',
      width: 146,
      render: (u) => (
        <div className='tk-user-cell'>
          <strong>{u?.username || (u?.id ? `#${u.id}` : '-')}</strong>
          {u?.email ? <span title={u.email}>{u.email}</span> : null}
        </div>
      ),
    },
    {
      title: t('问题类型'),
      dataIndex: 'category_label',
      width: 106,
      render: (v, record) => (
        <span
          className={`tk-cat-badge cat-${getCategoryTone(record.category)}`}
        >
          {v || '-'}
        </span>
      ),
    },
    {
      title: t('问题描述'),
      dataIndex: 'summary',
      render: (v) => (
        <div className='tk-summary-cell' title={v || ''}>
          {v || '-'}
        </div>
      ),
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      width: 114,
      render: (status) => {
        const meta = getStatusMeta(status, true);
        return (
          <span className={`tk-status-text tone-${meta.tone}`}>
            {t(meta.label)}
          </span>
        );
      },
    },
    {
      title: t('消息数'),
      dataIndex: 'message_count',
      width: 70,
      render: (v) => (
        <span className='tk-msg-count tk-mono'>
          <MessageSquare size={13} />
          <span>{Number(v || 0)}</span>
        </span>
      ),
    },
    {
      title: t('最近活跃'),
      dataIndex: 'last_message_at',
      width: 90,
      render: (v, r) => (
        <span className='tk-muted'>
          {formatRelativeUnix(v || r.created_at, t)}
        </span>
      ),
    },
    {
      title: '',
      key: 'action',
      width: 72,
      align: 'right',
      render: (_, record) => (
        <button
          type='button'
          className='tk-pill-btn sm'
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/console/ticket-admin/${record.id}`);
          }}
        >
          {t('查看')}
        </button>
      ),
    },
  ];

  return (
    <div className='tk-page w-full mt-[60px] px-2'>
      <div className='tk-list-shell'>
        <div className='tk-list-head'>
          <div className='tk-list-title-wrap'>
            <h2 className='tk-list-title'>{t('工单管理')}</h2>
            <button
              type='button'
              className={`tk-stat-pill${stats.pending > 0 ? ' is-warn' : ''}`}
              title={t('点击快速筛选待处理工单')}
              onClick={() => {
                setStatusFilter((prev) => (prev === '1' ? '' : '1'));
                setPage(1);
              }}
            >
              <span className='tk-stat-dot' />
              <span>{t('待处理')}</span>
              <strong className='tk-stat-num tk-mono'>
                {stats.pending || 0}
              </strong>
            </button>
            {stats.unread > 0 ? (
              <span className='tk-stat-pill is-danger'>
                <span className='tk-stat-dot' />
                <span>{t('未读')}</span>
                <strong className='tk-stat-num tk-mono'>{stats.unread}</strong>
              </span>
            ) : null}
          </div>

          <div className='tk-head-actions'>
            {selectedIds.length > 0 && (
              <button
                type='button'
                className='tk-pill-btn danger'
                disabled={batchClosing}
                onClick={handleBatchClose}
              >
                <XCircle size={14} />
                <span>
                  {t('批量关闭')} ({selectedIds.length})
                </span>
              </button>
            )}
            <button
              type='button'
              className='tk-pill-btn'
              disabled={loading}
              onClick={() => {
                loadList(page);
                loadConfigAndStats();
              }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>{t('刷新')}</span>
            </button>
          </div>
        </div>

        <div className='tk-toolbar'>
          <div className='tk-toolbar-left'>
            <Input
              className='tk-search-input'
              prefix={<Search size={14} />}
              placeholder={t('搜索编号、用户名、邮箱或描述...')}
              value={keywordInput}
              showClear
              onChange={(v) => setKeywordInput(v || '')}
              onEnterPress={applyKeyword}
            />
            <Select
              className='tk-filter-select'
              size='default'
              value={statusFilter}
              optionList={statusOptions}
              onChange={(v) => {
                setStatusFilter(v || '');
                setPage(1);
              }}
            />
            <Select
              className='tk-filter-select'
              size='default'
              value={categoryFilter}
              optionList={categoryOptions}
              onChange={(v) => {
                setCategoryFilter(v || '');
                setPage(1);
              }}
            />
          </div>
        </div>

        <div className='tk-table-wrap'>
          <Table
            className='tk-table'
            rowKey='id'
            columns={columns}
            dataSource={items}
            loading={loading}
            rowSelection={{
              selectedRowKeys: selectedIds,
              getCheckboxProps: (record) => ({
                disabled: Number(record.status) === 3,
              }),
              onChange: (keys) => setSelectedIds(keys || []),
            }}
            onRow={(record) => ({
              onClick: (e) => {
                // 勾选列只管勾选：已关闭工单的勾选框是禁用的，点它或单元格空白处都会冒泡到整行，误进详情
                if (e.target.closest?.('.semi-table-column-selection')) return;
                navigate(`/console/ticket-admin/${record.id}`);
              },
            })}
            empty={
              <div className='tk-empty'>
                <Inbox size={26} />
                <span>{t('暂无符合条件的工单')}</span>
              </div>
            }
            pagination={
              total > PAGE_SIZE
                ? {
                    currentPage: page,
                    pageSize: PAGE_SIZE,
                    total,
                    onPageChange: setPage,
                  }
                : false
            }
          />
        </div>
      </div>
    </div>
  );
};

export default AdminTicketList;
