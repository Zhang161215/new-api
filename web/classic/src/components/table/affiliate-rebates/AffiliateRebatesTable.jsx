/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

For commercial licensing, please contact support@quantumnous.com
*/
import React, { useEffect, useState } from 'react';
import {
  Button,
  Tag,
  Toast,
  Modal,
  Input,
  Space,
  Typography,
  Select,
  Form,
  Empty,
  Tooltip,
} from '@douyinfe/semi-ui';
import {
  IllustrationNoResult,
  IllustrationNoResultDark,
} from '@douyinfe/semi-illustrations';
import { API, timestamp2string } from '../../../helpers';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../../hooks/common/useIsMobile';
import { createCardProPagination } from '../../../helpers/utils';
import CardPro from '../../common/ui/CardPro';
import CardTable from '../../common/ui/CardTable';

const { Text } = Typography;

const STATUS_MAP = {
  pending: { color: 'orange', key: '待到账' },
  released: { color: 'green', key: '已到账' },
  revoked: { color: 'grey', key: '已撤销' },
};

const AffiliateRebatesTable = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState('');
  const [inviterId, setInviterId] = useState('');
  const [inviteeId, setInviteeId] = useState('');

  const [revokeVisible, setRevokeVisible] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState('');

  const fetchList = async (
    p = page,
    ps = pageSize,
    s = statusFilter,
    iv = inviterId,
    ie = inviteeId,
  ) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: p,
        page_size: ps,
      });
      if (s === 'skipped') params.append('skip_reason', 'any');
      else if (s) params.append('status', s);
      if (iv) params.append('inviter_id', iv);
      if (ie) params.append('invitee_id', ie);
      const res = await API.get(`/api/affiliate-rebates?${params.toString()}`);
      const { success, message, data } = res.data;
      if (success) {
        setItems(data.items || []);
        setTotal(data.total || 0);
      } else {
        Toast.error({ content: message || t('加载失败') });
      }
    } catch (e) {
      Toast.error({ content: t('加载失败') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchList(page, pageSize, statusFilter, inviterId, inviteeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize]);

  const onSearch = () => {
    setPage(1);
    fetchList(1, pageSize, statusFilter, inviterId, inviteeId);
  };

  // 点邀请人名字：只看这个人的全部记录
  const filterByInviter = (id) => {
    const iv = String(id);
    setInviterId(iv);
    setPage(1);
    fetchList(1, pageSize, statusFilter, iv, inviteeId);
  };

  const onReset = () => {
    setStatusFilter('');
    setInviterId('');
    setInviteeId('');
    setPage(1);
    fetchList(1, pageSize, '', '', '');
  };

  const onRelease = (record) => {
    Modal.confirm({
      title: t('确认提前到账'),
      content: `#${record.id} → ${t('返利金额')} $${(record.rebate_money || 0).toFixed(2)}`,
      onOk: async () => {
        try {
          const res = await API.post(
            `/api/affiliate-rebates/${record.id}/release`,
          );
          if (res?.data?.success) {
            Toast.success({ content: t('已到账') });
            fetchList(page, pageSize, statusFilter, inviterId, inviteeId);
          } else {
            Toast.error({ content: res?.data?.message || t('操作失败') });
          }
        } catch (e) {
          Toast.error({ content: t('操作失败') });
        }
      },
    });
  };

  const onApprove = (record) => {
    Modal.confirm({
      title: t('确认补发这笔返利？'),
      content: t(
        '系统判定 #{{id}} 为同 IP 邀请。确认是真实邀请（比如共享出口误判）后，{{amount}} 会直接到账给邀请人。',
        { id: record.id, amount: `$${(record.rebate_money || 0).toFixed(2)}` },
      ),
      onOk: async () => {
        try {
          const res = await API.post(
            `/api/affiliate-rebates/${record.id}/approve`,
          );
          if (res?.data?.success) {
            Toast.success({ content: t('已补发') });
            fetchList(page, pageSize, statusFilter, inviterId, inviteeId);
          } else {
            Toast.error({ content: res?.data?.message || t('操作失败') });
          }
        } catch (e) {
          Toast.error({ content: t('操作失败') });
        }
      },
    });
  };

  const openRevoke = (record) => {
    setRevokeTarget(record);
    setRevokeReason('');
    setRevokeVisible(true);
  };

  const submitRevoke = async () => {
    if (!revokeTarget) return;
    try {
      const res = await API.post(
        `/api/affiliate-rebates/${revokeTarget.id}/revoke`,
        { reason: revokeReason },
      );
      if (res?.data?.success) {
        Toast.success({ content: t('已撤销') });
        setRevokeVisible(false);
        fetchList(page, pageSize, statusFilter, inviterId, inviteeId);
      } else {
        Toast.error({ content: res?.data?.message || t('操作失败') });
      }
    } catch (e) {
      Toast.error({ content: t('操作失败') });
    }
  };

  const columns = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    {
      title: t('邀请人'),
      dataIndex: 'inviter_username',
      render: (v, r) => (
        <Tooltip content={t('只看该邀请人的记录')}>
          <Text link onClick={() => filterByInviter(r.inviter_id)}>
            {v ? `${v} (#${r.inviter_id})` : `#${r.inviter_id}`}
          </Text>
        </Tooltip>
      ),
    },
    {
      title: t('被邀人'),
      dataIndex: 'invitee_username',
      render: (v, r) => (v ? `${v} (#${r.invitee_id})` : `#${r.invitee_id}`),
    },
    {
      title: t('充值金额'),
      dataIndex: 'topup_money',
      render: (v) => `$${(v || 0).toFixed(2)}`,
    },
    {
      title: t('返利金额'),
      dataIndex: 'rebate_money',
      render: (v, r) => (
        <Space spacing={6}>
          <Text strong>{`$${(v || 0).toFixed(2)}`}</Text>
          {r.rebate_percent > 0 && (
            <Text type='tertiary' size='small'>
              {`${Number(r.rebate_percent.toFixed(2))}%`}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      width: 170,
      render: (v, r) => {
        if (v === 'revoked' && r.skip_reason) {
          return (
            <Tooltip
              content={`${r.revoke_reason || ''}${r.skip_ip ? ` · 命中 IP ${r.skip_ip}` : ''}${r.register_ip ? ` · 被邀人注册 IP ${r.register_ip}` : ''}`}
            >
              <Tag color='orange'>{t('同 IP · 不计返利')}</Tag>
            </Tooltip>
          );
        }
        const conf = STATUS_MAP[v] || { color: 'grey', key: v };
        const tag = <Tag color={conf.color}>{t(conf.key)}</Tag>;
        if (v === 'released' && r.skip_reason) {
          return (
            <Space spacing={4}>
              {tag}
              <Tooltip content={r.skip_ip ? `命中 IP ${r.skip_ip}` : ''}>
                <Tag color='blue'>{t('人工补发')}</Tag>
              </Tooltip>
            </Space>
          );
        }
        return v === 'revoked' && r.revoke_reason ? (
          <Tooltip content={r.revoke_reason}>{tag}</Tooltip>
        ) : (
          tag
        );
      },
    },
    {
      title: t('创建时间'),
      dataIndex: 'created_at',
      render: (v) => (v ? timestamp2string(v) : '-'),
    },
    {
      title: t('预计到账'),
      dataIndex: 'release_at',
      render: (v) => (v ? timestamp2string(v) : '-'),
    },
    {
      title: t('实际到账'),
      dataIndex: 'released_at',
      render: (v) => (v ? timestamp2string(v) : '-'),
    },
    {
      title: t('操作'),
      dataIndex: 'op',
      width: 180,
      fixed: 'right',
      render: (_, r) => (
        <Space>
          {r.status === 'pending' && (
            <Button size='small' type='primary' onClick={() => onRelease(r)}>
              {t('提前到账')}
            </Button>
          )}
          {r.status === 'revoked' && r.skip_reason && !r.operator_id && (
            <Button size='small' type='primary' onClick={() => onApprove(r)}>
              {t('补发返利')}
            </Button>
          )}
          {(r.status === 'pending' || r.status === 'released') && (
            <Button
              size='small'
              type='danger'
              theme='light'
              onClick={() => openRevoke(r)}
            >
              {t('撤销返利')}
            </Button>
          )}
        </Space>
      ),
    },
  ];

  // 描述区域
  const descriptionArea = (
    <div className='flex items-center gap-2 mb-2'>
      <Text strong style={{ fontSize: 16 }}>
        {t('全部邀请记录')}
      </Text>
      <Text type='tertiary' className='text-sm'>
        {t('全站每一笔邀请奖励，可提前到账、撤销，或补发被同 IP 拦下的奖励')}
      </Text>
    </div>
  );

  // 搜索区域
  const searchArea = (
    <div className='flex flex-wrap items-center gap-2 w-full'>
      <Select
        placeholder={t('状态')}
        value={statusFilter || undefined}
        onChange={(v) => setStatusFilter(v || '')}
        style={{ width: 140 }}
        showClear
      >
        <Select.Option value='pending'>{t('待到账')}</Select.Option>
        <Select.Option value='released'>{t('已到账')}</Select.Option>
        <Select.Option value='revoked'>{t('已撤销')}</Select.Option>
        <Select.Option value='skipped'>{t('同 IP 不计返利')}</Select.Option>
      </Select>
      <Input
        placeholder={t('邀请人') + ' ID'}
        value={inviterId}
        onChange={(v) => setInviterId(v)}
        style={{ width: 140 }}
        showClear
      />
      <Input
        placeholder={t('被邀人') + ' ID'}
        value={inviteeId}
        onChange={(v) => setInviteeId(v)}
        style={{ width: 140 }}
        showClear
      />
      <Button type='primary' onClick={onSearch}>
        {t('搜索')}
      </Button>
      <Button type='tertiary' onClick={onReset}>
        {t('重置')}
      </Button>
    </div>
  );

  return (
    <>
      <CardPro
        type='type1'
        descriptionArea={descriptionArea}
        searchArea={searchArea}
        paginationArea={createCardProPagination({
          currentPage: page,
          pageSize,
          total,
          onPageChange: (p) => setPage(p),
          onPageSizeChange: (ps) => {
            setPageSize(ps);
            setPage(1);
          },
          isMobile,
          t,
        })}
        t={t}
      >
        <CardTable
          columns={columns}
          dataSource={items}
          loading={loading}
          rowKey='id'
          pagination={false}
          scroll={{ x: 1100 }}
          empty={
            <Empty
              image={
                <IllustrationNoResult style={{ width: 140, height: 140 }} />
              }
              darkModeImage={
                <IllustrationNoResultDark style={{ width: 140, height: 140 }} />
              }
              description={t('暂无数据')}
              style={{ padding: 30 }}
            />
          }
        />
      </CardPro>

      <Modal
        title={t('确认撤销该返利？')}
        visible={revokeVisible}
        onCancel={() => setRevokeVisible(false)}
        onOk={submitRevoke}
        okType='danger'
      >
        <div className='mb-3'>
          <Text type='warning'>
            {t(
              '撤销 pending 返利仅扣减待到账额度；撤销已到账返利将从 aff_quota 扣减，不足时继续扣 quota（可能变负）',
            )}
          </Text>
        </div>
        <Input
          placeholder={t('请输入撤销原因')}
          value={revokeReason}
          onChange={(v) => setRevokeReason(v)}
        />
      </Modal>
    </>
  );
};

export default AffiliateRebatesTable;
