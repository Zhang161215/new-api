/*
Copyright (C) 2025 QuantumNous
管理员「开票管理」（审批开票队列、上传电子发票 PDF/OFD、驳回自动释放订单与退税费、导出 CSV、在线配置开票规则）
*/

import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Checkbox,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Select,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  TextArea,
  Tooltip,
} from '@douyinfe/semi-ui';
import {
  CheckCircle2,
  Coins,
  Copy,
  Download,
  FileUp,
  Hourglass,
  Receipt,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { API, showError, showSuccess, showWarning } from '../../helpers';
import { StatusContext } from '../../context/Status';
import { useIsMobile } from '../../hooks/common/useIsMobile';
import InvoiceDetailModal from './InvoiceDetailModal';
import {
  buildAllBillingCopyText,
  copyInvoiceText,
  downloadAuthorizedBlob,
  emitInvoiceBadgeRefresh,
  formatCNY,
  formatInvoiceTime,
  formatInvoiceTypeLabel,
  formatTaxPayMethodLabel,
  formatTitleTypeLabel,
  formatUSD,
  getInvoiceStatusMeta,
  triggerInvoiceDownload,
} from './invoiceUtils';
import './invoice.css';

const ADMIN_STATUS_TABS = [
  { key: 'all', label: '全部' },
  { key: 'pending_review', label: '审核中' },
  { key: 'pending_payment', label: '待支付税费' },
  { key: 'pending_refund', label: '待退税费' },
  { key: 'issued', label: '已开票' },
  { key: 'rejected', label: '已驳回' },
  { key: 'cancelled', label: '已取消' },
];

const REJECT_PRESETS = [
  '发票抬头或纳税人识别号信息有误',
  '专票注册地址、电话或开户行信息不完整',
  '订单金额或开票类目核对异常',
  '接收邮箱格式错误或无法送达',
  '发票开具失败，请核对开票信息后重新申请',
];

const AdminInvoicePage = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [statusState, statusDispatch] = useContext(StatusContext);

  const [activeTab, setActiveTab] = useState('queue');

  // 统计与列表状态
  const [loadingStats, setLoadingStats] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [stats, setStats] = useState({
    pending_review_count: 0,
    pending_review_amount: 0,
    pending_payment_count: 0,
    pending_refund_count: 0,
    pending_refund_amount: 0,
    month_issued_count: 0,
    month_issued_amount: 0,
    total_issued_count: 0,
    total_issued_amount: 0,
    total_tax_fee_collected: 0,
  });

  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [dateRange, setDateRange] = useState([]);
  const [keyword, setKeyword] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(15);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [exporting, setExporting] = useState(false);

  // 详情弹窗
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailApp, setDetailApp] = useState(null);
  const [detailOrders, setDetailOrders] = useState([]);

  // 开具发票弹窗
  const [issueTarget, setIssueTarget] = useState(null);
  const [issueFile, setIssueFile] = useState(null);
  const [issueRemoveFile, setIssueRemoveFile] = useState(false);
  const [issueInvoiceNo, setIssueInvoiceNo] = useState('');
  const [issueDownloadUrl, setIssueDownloadUrl] = useState('');
  const [issueAdminNote, setIssueAdminNote] = useState('');
  const [issueSendEmail, setIssueSendEmail] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const fileInputRef = useRef(null);

  // 驳回弹窗
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectAdminNote, setRejectAdminNote] = useState('');
  const [rejecting, setRejecting] = useState(false);

  // 标记人工退款弹窗
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundNote, setRefundNote] = useState('');
  const [markingRefund, setMarkingRefund] = useState(false);

  // 开票配置状态
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [cfgMeta, setCfgMeta] = useState({ tax_quota_price: 1, epay_available: false });
  const [cfgForm, setCfgForm] = useState({
    enabled: true,
    normal_tax_rate: 4,
    special_tax_rate: 11,
    allow_special: true,
    allow_personal: true,
    min_amount: 0,
    eligible_days: 30,
    max_orders_per_apply: 100,
    categories_text: '技术服务费\n软件开发服务\n信息系统服务费',
    allow_balance_tax_pay: true,
    allow_epay_tax_pay: true,
    pay_expire_minutes: 30,
    include_redemptions: false,
    include_usd_orders: true,
    risk_notice_text:
      '我知悉发票内容必须与实际交易一致。\n我知悉开票信息有误可能导致延迟或无法开票。',
    notify_admin: true,
    notify_user: true,
  });

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await API.get('/api/invoice/admin/stats');
      if (res.data?.success && res.data?.data) {
        setStats(res.data.data);
      }
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const buildFilterQueryParams = useCallback(() => {
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (typeFilter !== 'all') params.set('invoice_type', typeFilter);
    if (searchTerm.trim()) params.set('keyword', searchTerm.trim());
    if (Array.isArray(dateRange) && dateRange.length === 2 && dateRange[0] && dateRange[1]) {
      const start = new Date(dateRange[0]);
      start.setHours(0, 0, 0, 0);
      const end = new Date(dateRange[1]);
      end.setHours(23, 59, 59, 999);
      params.set('start_time', String(Math.floor(start.getTime() / 1000)));
      params.set('end_time', String(Math.floor(end.getTime() / 1000)));
    }
    return params;
  }, [statusFilter, typeFilter, searchTerm, dateRange]);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = buildFilterQueryParams();
      params.set('p', String(page));
      params.set('page_size', String(pageSize));

      const res = await API.get(`/api/invoice/admin?${params.toString()}`, {
        disableDuplicate: true,
      });
      if (res.data?.success && res.data?.data) {
        setItems(res.data.data.items || []);
        setTotal(Number(res.data.data.total || 0));
      }
    } finally {
      setLoadingList(false);
    }
  }, [page, pageSize, buildFilterQueryParams]);

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const res = await API.get('/api/invoice/admin/config');
      if (res.data?.success && res.data?.data) {
        const c = res.data.data.config || {};
        setCfgMeta({
          tax_quota_price: Number(res.data.data.tax_quota_price || 1),
          epay_available: Boolean(res.data.data.epay_available),
        });
        setCfgForm({
          enabled: Boolean(c.enabled),
          normal_tax_rate: Number(c.normal_tax_rate ?? 4),
          special_tax_rate: Number(c.special_tax_rate ?? 11),
          allow_special: Boolean(c.allow_special),
          allow_personal: Boolean(c.allow_personal),
          min_amount: Number(c.min_amount ?? 0),
          eligible_days: Number(c.eligible_days ?? 30),
          max_orders_per_apply: Number(c.max_orders_per_apply ?? 100),
          categories_text: (c.categories || []).join('\n'),
          allow_balance_tax_pay: Boolean(c.allow_balance_tax_pay),
          allow_epay_tax_pay: Boolean(c.allow_epay_tax_pay),
          pay_expire_minutes: Number(c.pay_expire_minutes ?? 30),
          include_redemptions: Boolean(c.include_redemptions),
          include_usd_orders: Boolean(c.include_usd_orders),
          risk_notice_text: (c.risk_notice_items || []).join('\n'),
          notify_admin: Boolean(c.notify_admin),
          notify_user: Boolean(c.notify_user),
        });
      }
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  const refreshQueue = useCallback(async () => {
    await Promise.all([loadStats(), loadList()]);
    emitInvoiceBadgeRefresh();
  }, [loadStats, loadList]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (activeTab === 'config') {
      loadConfig();
    }
  }, [activeTab, loadConfig]);

  const openDetail = async (id) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailApp(null);
    setDetailOrders([]);
    try {
      const res = await API.get(`/api/invoice/admin/${id}`);
      if (res.data?.success && res.data?.data) {
        setDetailApp(res.data.data.application);
        setDetailOrders(res.data.data.orders || []);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const openIssueModal = (record) => {
    setIssueTarget(record);
    setIssueFile(null);
    setIssueRemoveFile(false);
    setIssueInvoiceNo(record.invoice_no || '');
    setIssueDownloadUrl(record.invoice_download_url || '');
    setIssueAdminNote(record.admin_note || '');
    setIssueSendEmail(record.status !== 'issued');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleConfirmIssue = async () => {
    if (!issueTarget) return;
    const keepsExistingFile = Boolean(issueTarget.has_file && !issueRemoveFile);
    if (!issueFile && !issueDownloadUrl.trim() && !keepsExistingFile) {
      showWarning(t('请上传电子发票文件（PDF/OFD/图片）或填写外部下载链接'));
      return;
    }

    setIssuing(true);
    try {
      const formData = new FormData();
      if (issueFile) {
        formData.append('file', issueFile);
      } else if (issueRemoveFile) {
        formData.append('remove_file', 'true');
      }
      formData.append('invoice_no', issueInvoiceNo.trim());
      formData.append('invoice_download_url', issueDownloadUrl.trim());
      formData.append('admin_note', issueAdminNote.trim());
      formData.append('send_email', issueSendEmail ? 'true' : 'false');

      const res = await API.post(
        `/api/invoice/admin/${issueTarget.id}/issue`,
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } },
      );
      if (res.data?.success) {
        showSuccess(
          issueTarget.status === 'issued'
            ? t('发票信息已更新')
            : t('已开具发票并通知用户'),
        );
        setIssueTarget(null);
        await refreshQueue();
      } else {
        showError(res.data?.message || t('开具失败'));
      }
    } finally {
      setIssuing(false);
    }
  };

  const openRejectModal = (record) => {
    setRejectTarget(record);
    setRejectReason('');
    setRejectAdminNote(record.admin_note || '');
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      showWarning(t('请填写驳回原因'));
      return;
    }
    setRejecting(true);
    try {
      const res = await API.post(
        `/api/invoice/admin/${rejectTarget.id}/reject`,
        {
          reason: rejectReason.trim(),
          admin_note: rejectAdminNote.trim(),
        },
      );
      if (res.data?.success) {
        showSuccess(
          rejectTarget.tax_pay_method === 'balance' && rejectTarget.tax_pay_quota > 0
            ? t('申请已驳回，关联订单已释放且税费余额已原额退还')
            : t('申请已驳回，关联订单已释放'),
        );
        setRejectTarget(null);
        await refreshQueue();
      } else {
        showError(res.data?.message || t('驳回失败'));
      }
    } finally {
      setRejecting(false);
    }
  };

  const handleAdminCancel = (record) => {
    Modal.confirm({
      title: `${t('取消待支付申请')} #${record.id}`,
      content: t('取消后将立即释放该申请锁定的订单。确认取消吗？'),
      okText: t('确认取消'),
      cancelText: t('返回'),
      onOk: async () => {
        const res = await API.post(`/api/invoice/admin/${record.id}/cancel`);
        if (res.data?.success) {
          showSuccess(t('已取消该申请'));
          await refreshQueue();
        } else {
          showError(res.data?.message || t('取消失败'));
        }
      },
    });
  };

  const openRefundModal = (record) => {
    setRefundTarget(record);
    setRefundNote('');
  };

  const handleConfirmMarkRefund = async () => {
    if (!refundTarget) return;
    setMarkingRefund(true);
    try {
      const res = await API.post(
        `/api/invoice/admin/${refundTarget.id}/mark-refunded`,
        { note: refundNote.trim() },
      );
      if (res.data?.success) {
        showSuccess(t('已标记税费人工退款完成'));
        setRefundTarget(null);
        await refreshQueue();
      } else {
        showError(res.data?.message || t('操作失败'));
      }
    } finally {
      setMarkingRefund(false);
    }
  };

  const handleExportCSV = async () => {
    setExporting(true);
    try {
      const params = buildFilterQueryParams();
      const qs = params.toString();
      const url = `/api/invoice/admin/export${qs ? `?${qs}` : ''}`;
      await downloadAuthorizedBlob(url, 'invoices.csv', t);
    } finally {
      setExporting(false);
    }
  };

  const handleSaveConfig = async () => {
    const categories = cfgForm.categories_text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const riskItems = cfgForm.risk_notice_text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (categories.length === 0) {
      showWarning(t('请至少保留一个开票类目'));
      return;
    }
    const normalRate = Number(cfgForm.normal_tax_rate || 0);
    const specialRate = Number(cfgForm.special_tax_rate || 0);
    if (
      (normalRate > 0 || (cfgForm.allow_special && specialRate > 0)) &&
      !cfgForm.allow_balance_tax_pay &&
      !cfgForm.allow_epay_tax_pay
    ) {
      showWarning(t('税率大于 0 时，请至少开启一种税费支付方式（充值余额或易支付）'));
      return;
    }
    setSavingConfig(true);
    try {
      const res = await API.put('/api/invoice/admin/config', {
        enabled: cfgForm.enabled,
        normal_tax_rate: Number(cfgForm.normal_tax_rate || 0),
        special_tax_rate: Number(cfgForm.special_tax_rate || 0),
        allow_special: cfgForm.allow_special,
        allow_personal: cfgForm.allow_personal,
        min_amount: Number(cfgForm.min_amount || 0),
        eligible_days: Number(cfgForm.eligible_days || 0),
        max_orders_per_apply: Number(cfgForm.max_orders_per_apply || 100),
        categories,
        allow_balance_tax_pay: cfgForm.allow_balance_tax_pay,
        allow_epay_tax_pay: cfgForm.allow_epay_tax_pay,
        pay_expire_minutes: Number(cfgForm.pay_expire_minutes || 30),
        include_redemptions: cfgForm.include_redemptions,
        include_usd_orders: cfgForm.include_usd_orders,
        risk_notice_items: riskItems,
        notify_admin: cfgForm.notify_admin,
        notify_user: cfgForm.notify_user,
      });
      if (res.data?.success) {
        showSuccess(t('开票配置已保存'));
        if (statusState?.status) {
          const nextStatus = {
            ...statusState.status,
            invoice_enabled: Boolean(cfgForm.enabled),
          };
          statusDispatch({ type: 'set', payload: nextStatus });
          localStorage.setItem('status', JSON.stringify(nextStatus));
        }
      } else {
        showError(res.data?.message || t('保存失败'));
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const columns = [
    {
      title: t('申请单'),
      dataIndex: 'id',
      width: 138,
      render: (_, record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span className='inv-app-id'>#{record.id}</span>
            <span
              style={{
                fontSize: 11,
                color: 'var(--semi-color-text-2)',
                fontFamily: 'var(--inv-mono)',
                maxWidth: 88,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={record.application_no}
            >
              {record.application_no}
            </span>
          </div>
          <span
            style={{
              fontSize: 11,
              color: 'var(--semi-color-text-2)',
              fontFamily: 'var(--inv-mono)',
              whiteSpace: 'nowrap',
            }}
          >
            {formatInvoiceTime(record.created_at)}
          </span>
        </div>
      ),
    },
    {
      title: t('用户'),
      dataIndex: 'username',
      width: 82,
      render: (_, record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span
            style={{
              fontWeight: 550,
              fontSize: 12.5,
              maxWidth: 74,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={record.username}
          >
            {record.username || '-'}
          </span>
          <span style={{ fontSize: 11, color: 'var(--semi-color-text-2)' }}>
            ID: {record.user_id}
          </span>
        </div>
      ),
    },
    {
      title: t('发票抬头 / 税号'),
      dataIndex: 'title',
      render: (_, record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 168 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <Tag
              size='small'
              color={record.invoice_type === 'special' ? 'purple' : 'blue'}
              shape='circle'
            >
              {record.invoice_type === 'special' ? t('专票') : t('普票')}
            </Tag>
            <Tag size='small' color='grey' shape='circle'>
              {formatTitleTypeLabel(record.title_type, t)}
            </Tag>
            <span style={{ fontWeight: 600, fontSize: 12.5 }}>{record.title}</span>
            {record.title_needs_check && (
              <Tooltip content={t('抬头结尾不像单位全称（例如缺少「有限公司」），开票前请核对营业执照名称')}>
                <Tag size='small' color='orange' shape='circle'>
                  {t('抬头待核对')}
                </Tag>
              </Tooltip>
            )}
          </div>
          {record.tax_no ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <span
                style={{
                  fontSize: 11.5,
                  color: 'var(--semi-color-text-2)',
                  fontFamily: 'var(--inv-mono)',
                }}
              >
                {record.tax_no}
              </span>
              <button
                type='button'
                className='inv-copy-icon'
                title={t('复制税号')}
                onClick={() => copyInvoiceText(record.tax_no, t('税号'), t)}
              >
                <Copy size={11} />
              </button>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: t('开票金额 / 税费'),
      dataIndex: 'invoice_amount',
      width: 146,
      render: (_, record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, whiteSpace: 'nowrap' }}>
          <span className='inv-order-amount'>{formatCNY(record.invoice_amount)}</span>
          <span style={{ fontSize: 11.5, color: 'var(--semi-color-text-2)' }}>
            {record.tax_fee > 0
              ? `${t('税')} ${formatCNY(record.tax_fee)} (${record.tax_rate}%)`
              : t('免税费')}
          </span>
          <span style={{ fontSize: 11, color: 'var(--semi-color-text-3)' }}>
            {record.tax_fee > 0
              ? `${formatTaxPayMethodLabel(record.tax_pay_method, t)} · `
              : ''}
            {t('{{count}} 笔订单', { count: record.order_count })}
          </span>
        </div>
      ),
    },
    {
      title: t('类目 / 邮箱'),
      dataIndex: 'category',
      width: 170,
      render: (_, record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 12.5, fontWeight: 500 }}>{record.category}</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, maxWidth: 162 }}>
            <span
              style={{
                fontSize: 11.5,
                color: 'var(--semi-color-text-2)',
                fontFamily: 'var(--inv-mono)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={record.email}
            >
              {record.email}
            </span>
            <button
              type='button'
              className='inv-copy-icon'
              title={t('复制邮箱')}
              onClick={() => copyInvoiceText(record.email, t('邮箱'), t)}
            >
              <Copy size={11} />
            </button>
          </div>
        </div>
      ),
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      width: 114,
      render: (_, record) => {
        const st = getInvoiceStatusMeta(record.status);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span
              className='inv-status-pill'
              style={{
                color: st.color,
                background: st.bg,
                width: 'fit-content',
              }}
            >
              {t(st.label)}
            </span>
            {record.needs_manual_refund ? (
              <span
                className='inv-status-pill'
                style={{
                  color: '#dc2626',
                  background: 'rgba(239, 68, 68, 0.12)',
                  width: 'fit-content',
                  fontSize: 11,
                }}
              >
                {t('待人工退税费')}
              </span>
            ) : null}
            {record.invoice_no ? (
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--semi-color-text-2)',
                  fontFamily: 'var(--inv-mono)',
                  maxWidth: 102,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={record.invoice_no}
              >
                {record.invoice_no}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      title: t('操作'),
      key: 'actions',
      width: 184,
      render: (_, record) => {
        const canDownload =
          record.status === 'issued' &&
          Boolean(record.download_url || record.invoice_download_url);
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'nowrap' }}>
            {record.status === 'pending_review' && (
              <>
                <button
                  type='button'
                  className='inv-pill-btn is-sm is-primary'
                  onClick={() => openIssueModal(record)}
                >
                  {t('开具')}
                </button>
                <button
                  type='button'
                  className='inv-pill-btn is-sm is-danger'
                  onClick={() => openRejectModal(record)}
                >
                  {t('驳回')}
                </button>
              </>
            )}
            {record.status === 'issued' && (
              <>
                {canDownload && (
                  <button
                    type='button'
                    className='inv-pill-btn is-sm is-primary'
                    onClick={() => triggerInvoiceDownload(record, t)}
                  >
                    <Download size={12} />
                    <span>{t('下载')}</span>
                  </button>
                )}
                <button
                  type='button'
                  className='inv-pill-btn is-sm'
                  onClick={() => openIssueModal(record)}
                >
                  {t('更新')}
                </button>
              </>
            )}
            {record.status === 'pending_payment' && (
              <button
                type='button'
                className='inv-pill-btn is-sm is-danger'
                onClick={() => handleAdminCancel(record)}
              >
                {t('取消')}
              </button>
            )}
            {record.needs_manual_refund && (
              <button
                type='button'
                className='inv-pill-btn is-sm is-danger'
                onClick={() => openRefundModal(record)}
              >
                {t('已退款')}
              </button>
            )}
            <button
              type='button'
              className='inv-pill-btn is-sm is-ghost'
              onClick={() => openDetail(record.id)}
            >
              {t('详情')}
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div className='mt-[60px] px-2'>
      <div className='inv-page'>
        {/* 详情弹窗 */}
        <InvoiceDetailModal
          visible={detailOpen}
          loading={detailLoading}
          application={detailApp}
          orders={detailOrders}
          isAdmin={true}
          onClose={() => setDetailOpen(false)}
          t={t}
        />

        {/* 开具 / 更新电子发票弹窗 */}
        <Modal
          visible={Boolean(issueTarget)}
          onCancel={() => setIssueTarget(null)}
          centered
          width='min(540px, calc(100vw - 24px))'
          className='inv-detail-modal'
          title={
            issueTarget
              ? `${
                  issueTarget.status === 'issued'
                    ? t('更新电子发票')
                    : t('开具电子发票')
                } · #${issueTarget.id}`
              : t('开具电子发票')
          }
          okText={
            issueTarget?.status === 'issued' ? t('保存更新') : t('确认开具')
          }
          cancelText={t('取消')}
          confirmLoading={issuing}
          onOk={handleConfirmIssue}
        >
          {issueTarget && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* 抬头摘要 + 一键复制 */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: '1px solid var(--semi-color-border)',
                  background: 'var(--semi-color-fill-0)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  fontSize: 12.5,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <strong>
                    {formatInvoiceTypeLabel(issueTarget.invoice_type, t)} ·{' '}
                    {issueTarget.title}
                    {issueTarget.title_needs_check && (
                      <Tag size='small' color='orange' shape='circle' style={{ marginLeft: 6 }}>
                        {t('抬头待核对')}
                      </Tag>
                    )}
                  </strong>
                  <button
                    type='button'
                    className='inv-pill-btn is-sm'
                    onClick={() =>
                      copyInvoiceText(
                        buildAllBillingCopyText(issueTarget, t),
                        t('全部开票信息'),
                        t,
                      )
                    }
                  >
                    <Copy size={12} />
                    <span>{t('复制开票信息')}</span>
                  </button>
                </div>
                <div style={{ color: 'var(--semi-color-text-2)' }}>
                  {issueTarget.tax_no ? `${t('税号')}：${issueTarget.tax_no} · ` : ''}
                  {t('金额')}：<strong>{formatCNY(issueTarget.invoice_amount)}</strong> ·{' '}
                  {t('类目')}：{issueTarget.category} · {t('邮箱')}：{issueTarget.email}
                </div>
              </div>

              {/* 电子发票上传区 */}
              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  {t('上传电子发票文件（PDF / OFD / PNG / JPG，最大 10MB）')}
                </label>
                <input
                  ref={fileInputRef}
                  type='file'
                  accept='.pdf,.ofd,.png,.jpg,.jpeg,application/pdf'
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 10 * 1024 * 1024) {
                        showWarning(t('发票文件不能超过 10MB'));
                        return;
                      }
                      setIssueFile(f);
                      setIssueRemoveFile(false);
                    }
                  }}
                />
                <div
                  className={`inv-upload-dropzone${issueFile ? ' has-file' : ''}`}
                  onClick={() => fileInputRef.current?.click()}
                  role='button'
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <FileUp size={22} color='#3b82f6' />
                  {issueFile ? (
                    <>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        {issueFile.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--semi-color-text-2)' }}>
                        {(issueFile.size / 1024).toFixed(1)} KB · {t('点击可重新选择')}
                      </div>
                    </>
                  ) : issueTarget.invoice_file_name && !issueRemoveFile ? (
                    <>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        {t('当前文件')}：{issueTarget.invoice_file_name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--semi-color-text-2)' }}>
                        {t('点击上传新文件可替换')}
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={{ fontWeight: 550, fontSize: 13 }}>
                        {t('点击选择电子发票文件')}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--semi-color-text-2)' }}>
                        {t('支持税务局导出的数电票 PDF / OFD 或图片')}
                      </div>
                    </>
                  )}
                </div>
                {issueTarget.has_file && !issueFile && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type='button'
                      className='inv-pill-btn is-sm is-ghost'
                      onClick={() => setIssueRemoveFile((prev) => !prev)}
                    >
                      {issueRemoveFile
                        ? t('撤销移除（保留原文件）')
                        : t('移除已上传文件（改用外部链接）')}
                    </button>
                  </div>
                )}
              </div>

              <div className='inv-field-group'>
                <label className='inv-field-label'>{t('发票号码（选填）')}</label>
                <Input
                  value={issueInvoiceNo}
                  onChange={(v) => setIssueInvoiceNo(v)}
                  placeholder={t('例如：24442000000123456789')}
                />
              </div>

              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  {t('外部电子发票下载链接（选填，不上传文件时必填）')}
                </label>
                <Input
                  value={issueDownloadUrl}
                  onChange={(v) => setIssueDownloadUrl(v)}
                  placeholder='https://...'
                />
              </div>

              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  {t('管理员内部备注（仅管理端可见）')}
                </label>
                <TextArea
                  rows={2}
                  value={issueAdminNote}
                  onChange={(v) => setIssueAdminNote(v)}
                  placeholder={t('可记录开票日期、批次或税务局流水号')}
                />
              </div>

              <Checkbox
                checked={issueSendEmail}
                onChange={(e) => setIssueSendEmail(e.target.checked)}
              >
                {t('同时向接收邮箱（{{email}}）发送开票完成通知', {
                  email: issueTarget.email,
                })}
              </Checkbox>
            </div>
          )}
        </Modal>

        {/* 驳回申请弹窗 */}
        <Modal
          visible={Boolean(rejectTarget)}
          onCancel={() => setRejectTarget(null)}
          centered
          width='min(480px, calc(100vw - 24px))'
          className='inv-detail-modal'
          title={
            rejectTarget
              ? `${t('驳回开票申请')} · #${rejectTarget.id}`
              : t('驳回开票申请')
          }
          okText={t('确认驳回')}
          okButtonProps={{ type: 'danger' }}
          cancelText={t('取消')}
          confirmLoading={rejecting}
          onOk={handleConfirmReject}
        >
          {rejectTarget && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className='inv-warn-box'>
                <div>
                  •{' '}
                  {t('关联的 {{count}} 笔订单将自动释放，用户可修改后重新申请。', {
                    count: rejectTarget.order_count,
                  })}
                </div>
                {rejectTarget.tax_pay_method === 'balance' &&
                rejectTarget.tax_pay_quota > 0 ? (
                  <div>
                    •{' '}
                    {t(
                      '使用充值余额支付的税费 {{cny}}（{{usd}}）将自动全额退还至用户充值余额。',
                      {
                        cny: formatCNY(rejectTarget.tax_fee),
                        usd: formatUSD(rejectTarget.tax_pay_usd),
                      },
                    )}
                  </div>
                ) : rejectTarget.tax_fee > 0 ? (
                  <div>
                    •{' '}
                    {t(
                      '该笔税费（{{cny}}）为在线支付，驳回不会自动原路退款，请在原路退回后于列表中点击「已退款」完成对账。',
                      { cny: formatCNY(rejectTarget.tax_fee) },
                    )}
                  </div>
                ) : null}
              </div>

              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  <span>{t('常用驳回原因')}</span>
                </label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {REJECT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type='button'
                      className='inv-pill-btn is-sm'
                      onClick={() => setRejectReason(t(preset))}
                    >
                      {t(preset)}
                    </button>
                  ))}
                </div>
              </div>

              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  <span>{t('驳回原因（用户可见）')}</span>
                  <span className='inv-req'>*</span>
                </label>
                <TextArea
                  rows={3}
                  value={rejectReason}
                  onChange={(v) => setRejectReason(v)}
                  placeholder={t('请说明需要用户修正的具体原因')}
                />
              </div>

              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  {t('内部备注（仅管理端可见）')}
                </label>
                <Input
                  value={rejectAdminNote}
                  onChange={(v) => setRejectAdminNote(v)}
                  placeholder={t('选填')}
                />
              </div>
            </div>
          )}
        </Modal>

        {/* 标记人工退税费弹窗 */}
        <Modal
          visible={Boolean(refundTarget)}
          onCancel={() => setRefundTarget(null)}
          centered
          width='min(440px, calc(100vw - 24px))'
          className='inv-detail-modal'
          title={
            refundTarget
              ? `${t('标记税费已人工退款')} · #${refundTarget.id}`
              : t('标记税费已人工退款')
          }
          okText={t('确认已退款')}
          cancelText={t('取消')}
          confirmLoading={markingRefund}
          onOk={handleConfirmMarkRefund}
        >
          {refundTarget && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className='inv-warn-box'>
                {t('请确认已通过原支付渠道向用户退还税费 {{cny}}（交易流水：{{trade}}）。', {
                  cny: formatCNY(refundTarget.tax_fee),
                  trade: refundTarget.tax_trade_no || '-',
                })}
              </div>
              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  {t('退款备注 / 退款流水号（选填）')}
                </label>
                <Input
                  value={refundNote}
                  onChange={(v) => setRefundNote(v)}
                  placeholder={t('例如：支付宝已原路退回，流水号...')}
                />
              </div>
            </div>
          )}
        </Modal>

        {/* 顶部标题栏 */}
        <div className='inv-header'>
          <div className='inv-header-left'>
            <h2 className='inv-title'>{t('开票管理')}</h2>
            <div className='inv-subtitle'>
              {t('审核用户开票申请、上传电子发票文件、导出批量开票表格并配置开票规则')}
            </div>
          </div>
          <div className='inv-header-actions'>
            {activeTab === 'queue' && (
              <button
                type='button'
                className='inv-pill-btn'
                disabled={exporting}
                onClick={handleExportCSV}
              >
                <Download size={14} />
                <span>{exporting ? t('导出中...') : t('导出 CSV')}</span>
              </button>
            )}
            <button
              type='button'
              className='inv-pill-btn'
              disabled={loadingList || loadingStats || loadingConfig}
              onClick={() =>
                activeTab === 'queue' ? refreshQueue() : loadConfig()
              }
            >
              <RefreshCw
                size={14}
                className={
                  loadingList || loadingStats || loadingConfig ? 'animate-spin' : ''
                }
              />
              <span>{t('刷新')}</span>
            </button>
          </div>
        </div>

        <Tabs
          type='line'
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k)}
        >
          <Tabs.TabPane
            itemKey='queue'
            tab={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <SlidersHorizontal size={14} />
                <span>{t('开票审批')}</span>
                {stats.pending_review_count > 0 && (
                  <Tag size='small' color='red' shape='circle'>
                    {stats.pending_review_count}
                  </Tag>
                )}
              </span>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 12 }}>
              {/* 4 张 KPI 卡片 */}
              <div className='inv-kpi-grid is-4col'>
                <div
                  className='inv-kpi-card is-clickable'
                  onClick={() => {
                    setStatusFilter('pending_review');
                    setPage(1);
                  }}
                >
                  <div className='inv-kpi-head'>
                    <span className='inv-kpi-icon is-amber'>
                      <Hourglass size={15} />
                    </span>
                    <span>{t('待审核申请')}</span>
                  </div>
                  <div className='inv-kpi-val'>
                    {formatCNY(stats.pending_review_amount)}
                  </div>
                  <div className='inv-kpi-sub'>
                    {t('共 {{count}} 笔待开票', {
                      count: stats.pending_review_count,
                    })}
                  </div>
                </div>

                <div className='inv-kpi-card'>
                  <div className='inv-kpi-head'>
                    <span className='inv-kpi-icon is-green'>
                      <CheckCircle2 size={15} />
                    </span>
                    <span>{t('本月已开票')}</span>
                  </div>
                  <div className='inv-kpi-val'>
                    {formatCNY(stats.month_issued_amount)}
                  </div>
                  <div className='inv-kpi-sub'>
                    {t('共 {{count}} 笔记录', { count: stats.month_issued_count })}
                  </div>
                </div>

                <div className='inv-kpi-card'>
                  <div className='inv-kpi-head'>
                    <span className='inv-kpi-icon is-purple'>
                      <Receipt size={15} />
                    </span>
                    <span>{t('累计已开票')}</span>
                  </div>
                  <div className='inv-kpi-val'>
                    {formatCNY(stats.total_issued_amount)}
                  </div>
                  <div className='inv-kpi-sub'>
                    {t('共 {{count}} 笔记录', { count: stats.total_issued_count })}
                  </div>
                </div>

                <div className='inv-kpi-card'>
                  <div className='inv-kpi-head'>
                    <span className='inv-kpi-icon is-teal'>
                      <Coins size={15} />
                    </span>
                    <span>{t('累计实收税费')}</span>
                  </div>
                  <div className='inv-kpi-val'>
                    {formatCNY(stats.total_tax_fee_collected)}
                  </div>
                  <div className='inv-kpi-sub'>
                    {t('已排除驳回与退款')}
                  </div>
                </div>
              </div>

              {/* 筛选与列表卡片 */}
              <div className='inv-card'>
                <div className='inv-admin-bar'>
                  <div className='inv-status-tabs'>
                    {ADMIN_STATUS_TABS.map((tab) => (
                      <button
                        key={tab.key}
                        type='button'
                        className={`inv-tab-pill${statusFilter === tab.key ? ' is-active' : ''}`}
                        onClick={() => {
                          setStatusFilter(tab.key);
                          setPage(1);
                        }}
                      >
                        <span>{t(tab.label)}</span>
                        {tab.key === 'pending_review' &&
                          stats.pending_review_count > 0 && (
                            <span>({stats.pending_review_count})</span>
                          )}
                        {tab.key === 'pending_refund' &&
                          stats.pending_refund_count > 0 && (
                            <span style={{ color: statusFilter === tab.key ? '#fff' : '#dc2626', fontWeight: 700 }}>
                              ({stats.pending_refund_count})
                            </span>
                          )}
                      </button>
                    ))}
                  </div>

                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <DatePicker
                      type='dateRange'
                      size='small'
                      value={dateRange}
                      style={{ width: isMobile ? '100%' : 220 }}
                      placeholder={[t('开始日期'), t('结束日期')]}
                      onChange={(dates) => {
                        setDateRange(Array.isArray(dates) ? dates : []);
                        setPage(1);
                      }}
                    />

                    <Select
                      size='small'
                      value={typeFilter}
                      style={{ width: 138 }}
                      onChange={(v) => {
                        setTypeFilter(v);
                        setPage(1);
                      }}
                    >
                      <Select.Option value='all'>{t('全部发票类型')}</Select.Option>
                      <Select.Option value='normal'>{t('增值税普通发票')}</Select.Option>
                      <Select.Option value='special'>{t('增值税专用发票')}</Select.Option>
                    </Select>

                    <Input
                      size='small'
                      style={{ width: isMobile ? '100%' : 240 }}
                      prefix={<Search size={13} />}
                      value={keyword}
                      showClear
                      placeholder={t('搜单号 / 抬头 / 税号 / 邮箱 / 用户名')}
                      onChange={(v) => setKeyword(v)}
                      onEnterPress={() => {
                        setSearchTerm(keyword);
                        setPage(1);
                      }}
                      onClear={() => {
                        setKeyword('');
                        setSearchTerm('');
                        setPage(1);
                      }}
                    />

                    <button
                      type='button'
                      className='inv-pill-btn is-sm is-primary'
                      onClick={() => {
                        setSearchTerm(keyword);
                        setPage(1);
                      }}
                    >
                      {t('搜索')}
                    </button>
                  </div>
                </div>

                {isMobile ? (
                  <Spin spinning={loadingList}>
                    {items.length === 0 ? (
                      <div className='inv-empty-box'>
                        <div className='inv-empty-title'>{t('暂无匹配的开票申请')}</div>
                      </div>
                    ) : (
                      <div className='inv-app-list'>
                        {items.map((record) => {
                          const st = getInvoiceStatusMeta(record.status);
                          const canDownload =
                            record.status === 'issued' &&
                            Boolean(record.download_url || record.invoice_download_url);
                          return (
                            <div key={record.id} className='inv-app-row'>
                              <div className='inv-app-top'>
                                <div className='inv-app-title-wrap'>
                                  <span className='inv-app-id'>#{record.id}</span>
                                  <span
                                    className='inv-status-pill'
                                    style={{ color: st.color, background: st.bg }}
                                  >
                                    {t(st.label)}
                                  </span>
                                  <span className='inv-app-title'>{record.title}</span>
                                  {record.title_needs_check && (
                                    <Tag size='small' color='orange' shape='circle'>
                                      {t('抬头待核对')}
                                    </Tag>
                                  )}
                                </div>
                                <span className='inv-order-amount'>
                                  {formatCNY(record.invoice_amount)}
                                </span>
                              </div>
                              <div className='inv-app-sub'>
                                <span>{record.username || `UID:${record.user_id}`}</span>
                                <span>{formatInvoiceTypeLabel(record.invoice_type, t)}</span>
                                <span>{formatInvoiceTime(record.created_at)}</span>
                              </div>
                              <div className='inv-app-foot'>
                                {record.status === 'pending_review' && (
                                  <>
                                    <button
                                      type='button'
                                      className='inv-pill-btn is-sm is-primary'
                                      onClick={() => openIssueModal(record)}
                                    >
                                      {t('开具发票')}
                                    </button>
                                    <button
                                      type='button'
                                      className='inv-pill-btn is-sm is-danger'
                                      onClick={() => openRejectModal(record)}
                                    >
                                      {t('驳回')}
                                    </button>
                                  </>
                                )}
                                {canDownload && (
                                  <button
                                    type='button'
                                    className='inv-pill-btn is-sm is-primary'
                                    onClick={() => triggerInvoiceDownload(record, t)}
                                  >
                                    {t('下载')}
                                  </button>
                                )}
                                {record.needs_manual_refund && (
                                  <button
                                    type='button'
                                    className='inv-pill-btn is-sm is-danger'
                                    onClick={() => openRefundModal(record)}
                                  >
                                    {t('标记已退款')}
                                  </button>
                                )}
                                <button
                                  type='button'
                                  className='inv-pill-btn is-sm is-ghost'
                                  onClick={() => openDetail(record.id)}
                                >
                                  {t('详情')}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Spin>
                ) : (
                  <div className='inv-admin-table-wrap'>
                    <Table
                      size='small'
                      rowKey='id'
                      loading={loadingList}
                      columns={columns}
                      dataSource={items}
                      pagination={false}
                      empty={
                        <div className='inv-empty-box'>
                          <div className='inv-empty-title'>
                            {t('暂无匹配的开票申请')}
                          </div>
                        </div>
                      }
                    />
                  </div>
                )}

                {total > pageSize && (
                  <div className='inv-pager-row'>
                    <Pagination
                      size='small'
                      total={total}
                      pageSize={pageSize}
                      currentPage={page}
                      onPageChange={(p) => setPage(p)}
                    />
                  </div>
                )}
              </div>
            </div>
          </Tabs.TabPane>

          <Tabs.TabPane
            itemKey='config'
            tab={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Settings2 size={14} />
                <span>{t('开票配置')}</span>
              </span>
            }
          >
            <Spin spinning={loadingConfig}>
              <div className='inv-card' style={{ marginTop: 12, gap: 18 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile
                      ? 'minmax(0, 1fr)'
                      : 'repeat(3, minmax(0, 1fr))',
                    gap: 16,
                  }}
                >
                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('启用开票中心')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.enabled}
                        onChange={(v) => setCfgForm((p) => ({ ...p, enabled: v }))}
                      />
                      <span className='inv-pay-hint'>
                        {t('关闭后隐藏用户侧「开票中心」入口')}
                      </span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('支持增值税专用发票')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.allow_special}
                        onChange={(v) =>
                          setCfgForm((p) => ({ ...p, allow_special: v }))
                        }
                      />
                      <span className='inv-pay-hint'>{t('仅企业抬头可申请专票')}</span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('普票支持个人抬头')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.allow_personal}
                        onChange={(v) =>
                          setCfgForm((p) => ({ ...p, allow_personal: v }))
                        }
                      />
                      <span className='inv-pay-hint'>{t('个人抬头免填税号')}</span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('增值税普通发票税率（%）')}
                    </label>
                    <InputNumber
                      min={0}
                      max={50}
                      step={0.5}
                      value={cfgForm.normal_tax_rate}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, normal_tax_rate: v }))
                      }
                      style={{ width: '100%' }}
                    />
                    <span className='inv-pay-hint'>{t('填 0 表示免税费')}</span>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('增值税专用发票税率（%）')}
                    </label>
                    <InputNumber
                      min={0}
                      max={50}
                      step={0.5}
                      value={cfgForm.special_tax_rate}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, special_tax_rate: v }))
                      }
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('单次最低开票金额（元）')}
                    </label>
                    <InputNumber
                      min={0}
                      step={10}
                      value={cfgForm.min_amount}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, min_amount: v }))
                      }
                      style={{ width: '100%' }}
                    />
                    <span className='inv-pay-hint'>{t('填 0 不限最低金额')}</span>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('可开票订单天数（天）')}
                    </label>
                    <InputNumber
                      min={0}
                      max={3650}
                      value={cfgForm.eligible_days}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, eligible_days: v }))
                      }
                      style={{ width: '100%' }}
                    />
                    <span className='inv-pay-hint'>{t('0 表示历史订单不限天数')}</span>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('单次申请最多合并订单数')}
                    </label>
                    <InputNumber
                      min={1}
                      max={500}
                      value={cfgForm.max_orders_per_apply}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, max_orders_per_apply: v }))
                      }
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('待支付税费自动取消（分钟）')}
                    </label>
                    <InputNumber
                      min={5}
                      max={1440}
                      value={cfgForm.pay_expire_minutes}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, pay_expire_minutes: v }))
                      }
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('允许充值余额支付税费')}
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.allow_balance_tax_pay}
                        onChange={(v) =>
                          setCfgForm((p) => ({ ...p, allow_balance_tax_pay: v }))
                        }
                      />
                      <span className='inv-pay-hint'>
                        {t('仅允许真实充值余额（不含赠送），$1 = ¥{{price}}', {
                          price: cfgMeta.tax_quota_price,
                        })}
                      </span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('允许易支付渠道支付税费')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.allow_epay_tax_pay}
                        onChange={(v) =>
                          setCfgForm((p) => ({ ...p, allow_epay_tax_pay: v }))
                        }
                      />
                      <span className='inv-pay-hint'>
                        {cfgMeta.epay_available
                          ? t('站点已配置易支付')
                          : t('站点尚未配置易支付，开启后需先在支付设置配置')}
                      </span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('允许美元订单折算开票')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.include_usd_orders}
                        onChange={(v) =>
                          setCfgForm((p) => ({ ...p, include_usd_orders: v }))
                        }
                      />
                      <span className='inv-pay-hint'>
                        {t('Stripe / USDT / 线下美元入账按汇率折算人民币')}
                      </span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('允许非抽奖兑换码开票')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Switch
                        checked={cfgForm.include_redemptions}
                        onChange={(v) =>
                          setCfgForm((p) => ({ ...p, include_redemptions: v }))
                        }
                      />
                      <span className='inv-pay-hint'>
                        {t('默认关闭，避免免费赠送码被开票')}
                      </span>
                    </div>
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('新申请通知管理员')}</label>
                    <Switch
                      checked={cfgForm.notify_admin}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, notify_admin: v }))
                      }
                    />
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>{t('开票/驳回通知用户')}</label>
                    <Switch
                      checked={cfgForm.notify_user}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, notify_user: v }))
                      }
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile
                      ? 'minmax(0, 1fr)'
                      : 'repeat(2, minmax(0, 1fr))',
                    gap: 16,
                  }}
                >
                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('可选开票类目（每行一项）')}
                    </label>
                    <TextArea
                      rows={4}
                      value={cfgForm.categories_text}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, categories_text: v }))
                      }
                    />
                  </div>

                  <div className='inv-field-group'>
                    <label className='inv-field-label'>
                      {t('开票风险须知条款（每行一条勾选框）')}
                    </label>
                    <TextArea
                      rows={4}
                      value={cfgForm.risk_notice_text}
                      onChange={(v) =>
                        setCfgForm((p) => ({ ...p, risk_notice_text: v }))
                      }
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type='button'
                    className='inv-pill-btn is-primary'
                    disabled={savingConfig}
                    onClick={handleSaveConfig}
                  >
                    {savingConfig ? t('保存中...') : t('保存开票配置')}
                  </button>
                </div>
              </div>
            </Spin>
          </Tabs.TabPane>
        </Tabs>
      </div>
    </div>
  );
};

export default AdminInvoicePage;
