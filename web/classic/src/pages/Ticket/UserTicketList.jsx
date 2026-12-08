/*
用户侧「我的工单」列表页（/console/ticket）
1:1 对齐参考截图：顶部服务时间提示条 + 胶囊筛选 + 列表（未读红点、高亮「待您回复」）+ 提交工单弹窗。
*/

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Input, Select, Table } from '@douyinfe/semi-ui';
import {
  Clock,
  Inbox,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError } from '../../helpers';
import CreateTicketModal from './CreateTicketModal';
import {
  formatRelativeUnix,
  getCategoryTone,
  getStatusMeta,
  notifyTicketBadgeRefresh,
} from './ticketUtils';
import './ticket.css';

const PAGE_SIZE = 20;

const UserTicketList = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [config, setConfig] = useState(null);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [createVisible, setCreateVisible] = useState(false);

  const loadConfig = useCallback(async () => {
    try {
      const res = await API.get('/api/ticket/config', { skipErrorHandler: true });
      if (res.data?.success) {
        setConfig(res.data.data || null);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadList = useCallback(
    async (p = page) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('p', String(p));
        params.set('page_size', String(PAGE_SIZE));
        if (keyword.trim()) params.set('keyword', keyword.trim());
        if (statusFilter) params.set('status', statusFilter);
        if (categoryFilter) params.set('category', categoryFilter);
        const res = await API.get(`/api/ticket/self?${params.toString()}`);
        const { success, message, data } = res.data || {};
        if (success && data) {
          setItems(data.items || []);
          setTotal(Number(data.total || 0));
          notifyTicketBadgeRefresh();
        } else {
          showError(message || t('加载工单列表失败'));
        }
      } catch (err) {
        showError(err?.response?.data?.message || t('加载工单列表失败'));
      } finally {
        setLoading(false);
      }
    },
    [page, keyword, statusFilter, categoryFilter, t],
  );

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    loadList(page);
  }, [loadList, page]);

  const statusOptions = useMemo(
    () => [
      { value: '', label: t('全部状态') },
      { value: '2', label: t('待您回复') },
      { value: '1', label: t('待客服回复') },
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
      width: 170,
      render: (no, record) => (
        <span className='tk-no-cell tk-mono'>
          {record.unread ? (
            <span className='tk-unread-dot' title={t('有新回复')} />
          ) : null}
          <span>{no}</span>
        </span>
      ),
    },
    {
      title: t('问题类型'),
      dataIndex: 'category_label',
      width: 108,
      render: (v, record) => (
        <span className={`tk-cat-badge cat-${getCategoryTone(record.category)}`}>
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
      width: 116,
      render: (status) => {
        const meta = getStatusMeta(status, false);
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
      width: 72,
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
      width: 92,
      render: (v, r) => (
        <span className='tk-muted'>{formatRelativeUnix(v || r.created_at)}</span>
      ),
    },
    {
      title: '',
      key: 'action',
      width: 74,
      align: 'right',
      render: (_, record) => (
        <button
          type='button'
          className='tk-pill-btn sm'
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/console/ticket/${record.id}`);
          }}
        >
          {t('查看')}
        </button>
      ),
    },
  ];

  return (
    <div className='tk-page w-full mt-[60px] px-2'>
      {config?.service_hours ? (
        <div className='tk-service-bar'>
          <span className='tk-service-icon' aria-hidden='true'>
            <Clock size={16} strokeWidth={2.2} />
          </span>
          <span className='tk-service-text'>{config.service_hours}</span>
        </div>
      ) : null}

      <div className='tk-list-shell'>
        <div className='tk-list-head'>
          <div className='tk-list-title-wrap'>
            <h2 className='tk-list-title'>{t('我的工单')}</h2>
          </div>
          <div className='tk-head-actions'>
            <button
              type='button'
              className='tk-pill-btn primary'
              onClick={() => setCreateVisible(true)}
            >
              <Plus size={14} />
              <span>{t('提交工单')}</span>
            </button>
            <button
              type='button'
              className='tk-pill-btn'
              disabled={loading}
              onClick={() => loadList(page)}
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
              placeholder={t('搜索工单编号或问题描述...')}
              value={keyword}
              showClear
              onChange={(v) => {
                setKeyword(v);
                setPage(1);
              }}
              onEnterPress={() => loadList(1)}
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
            onRow={(record) => ({
              onClick: () => navigate(`/console/ticket/${record.id}`),
            })}
            empty={
              <div className='tk-empty'>
                <Inbox size={26} />
                <span>{t('暂无工单，遇到问题可点击右上角「提交工单」')}</span>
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

      <CreateTicketModal
        visible={createVisible}
        config={config}
        onClose={() => setCreateVisible(false)}
        onCreated={(created) => {
          if (created?.id) {
            navigate(`/console/ticket/${created.id}`);
          } else {
            loadList(1);
          }
        }}
      />
    </div>
  );
};

export default UserTicketList;
