/*
Copyright (C) 2025 QuantumNous
用户侧「开票中心」（参考 zzshu.cc/invoice：3张汇总KPI + 可开票订单勾选 + 我的申请 + 右侧发票信息与税费支付表单）
*/

import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Input,
  Modal,
  Pagination,
  Select,
  Spin,
} from '@douyinfe/semi-ui';
import {
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Hourglass,
  Receipt,
  RefreshCw,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { API, showError, showSuccess, showWarning } from '../../helpers';
import { UserContext } from '../../context/User';
import InvoiceRiskModal from './InvoiceRiskModal';
import InvoiceDetailModal from './InvoiceDetailModal';
import {
  calcClientTaxFee,
  calcClientTaxUSDFromFee,
  checkInvoiceSpecialFields,
  checkInvoiceTaxNo,
  checkInvoiceTitle,
  emitInvoiceBadgeRefresh,
  formatCNY,
  formatInvoiceTime,
  formatRemainingPayTime,
  formatUSD,
  getInvoiceStatusMeta,
  invoiceTitleLooksIncomplete,
  normalizeInvoiceBankAccount,
  normalizeInvoiceTaxNo,
  normalizeInvoiceTitle,
  submitEpayPostForm,
  triggerInvoiceDownload,
} from './invoiceUtils';
import './invoice.css';

const RISK_ACK_STORAGE_KEY = 'synai-invoice-risk-ack-v1';

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'pending_payment', label: '待支付税费' },
  { value: 'pending_review', label: '审核中' },
  { value: 'issued', label: '已开票' },
  { value: 'rejected', label: '已驳回' },
  { value: 'cancelled', label: '已取消' },
];

const InvoiceCenterPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [, userDispatch] = useContext(UserContext);

  const [riskAcked, setRiskAcked] = useState(() => {
    try {
      return sessionStorage.getItem(RISK_ACK_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [overviewLoaded, setOverviewLoaded] = useState(false);
  const [serviceDisabled, setServiceDisabled] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingApps, setLoadingApps] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [config, setConfig] = useState({
    enabled: true,
    normal_tax_rate: 4,
    special_tax_rate: 11,
    allow_special: true,
    allow_personal: true,
    min_amount: 0,
    min_tax_fee: 0,
    eligible_days: 30,
    max_orders_per_apply: 100,
    categories: ['技术服务费', '软件开发服务', '信息系统服务费'],
    pay_expire_minutes: 30,
    risk_notice_items: [],
    tax_quota_price: 1,
    tax_pay_methods: [{ key: 'balance', type: 'balance', name: '余额' }],
  });
  const [summary, setSummary] = useState({
    available_amount: 0,
    available_count: 0,
    pending_amount: 0,
    pending_count: 0,
    issued_amount: 0,
    issued_count: 0,
  });
  const [eligibleOrders, setEligibleOrders] = useState([]);
  const [userBalanceUSD, setUserBalanceUSD] = useState(0);
  const [userRechargedBalanceUSD, setUserRechargedBalanceUSD] = useState(0);
  const [lastHeader, setLastHeader] = useState(null);

  // 勾选的订单 key 集合
  const [selectedKeys, setSelectedKeys] = useState([]);

  // 我的申请列表
  const [apps, setApps] = useState([]);
  const [appsTotal, setAppsTotal] = useState(0);
  const [appsPage, setAppsPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');

  // 发票信息表单
  const [invoiceType, setInvoiceType] = useState('normal');
  const [titleType, setTitleType] = useState('enterprise');
  const [title, setTitle] = useState('');
  const [taxNo, setTaxNo] = useState('');
  // 抬头、税号离开输入框后才提示格式问题，避免边输边报错
  const [headerTouched, setHeaderTouched] = useState({ title: false, taxNo: false });
  const [regAddress, setRegAddress] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [category, setCategory] = useState('技术服务费');
  const [email, setEmail] = useState('');
  const [taxPayMethod, setTaxPayMethod] = useState('balance');

  // 详情弹窗
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailApp, setDetailApp] = useState(null);
  const [detailOrders, setDetailOrders] = useState([]);

  // 待支付继续支付弹窗
  const [repayTarget, setRepayTarget] = useState(null);
  const [repayMethod, setRepayMethod] = useState('balance');
  const [repaying, setRepaying] = useState(false);

  const syncGlobalUserBalance = useCallback(async () => {
    try {
      const res = await API.get('/api/user/self', { disableDuplicate: true });
      if (res.data?.success && res.data?.data) {
        userDispatch({ type: 'login', payload: res.data.data });
        localStorage.setItem('user', JSON.stringify(res.data.data));
      }
    } catch {
      // ignore
    }
  }, [userDispatch]);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await API.get('/api/invoice/overview', {
        disableDuplicate: true,
      });
      if (res.data?.success && res.data?.data) {
        setServiceDisabled(false);
        const d = res.data.data;
        const nextCfg = d.config || {};
        setConfig((prev) => ({ ...prev, ...nextCfg }));
        setSummary(
          d.summary || {
            available_amount: 0,
            available_count: 0,
            pending_amount: 0,
            pending_count: 0,
            issued_amount: 0,
            issued_count: 0,
          },
        );
        const list = Array.isArray(d.eligible_orders) ? d.eligible_orders : [];
        setEligibleOrders(list);
        const validSet = new Set(list.map((o) => o.order_key));
        setSelectedKeys((prev) => prev.filter((k) => validSet.has(k)));
        setUserBalanceUSD(Number(d.user_balance_usd || 0));
        setUserRechargedBalanceUSD(Number(d.user_recharged_balance_usd ?? 0));
        setLastHeader(d.last_header || null);

        if (Array.isArray(nextCfg.categories) && nextCfg.categories.length > 0) {
          setCategory((prev) =>
            nextCfg.categories.includes(prev) ? prev : nextCfg.categories[0],
          );
        }
        if (d.user_email) {
          setEmail((prev) => (prev ? prev : d.user_email));
        }
        if (
          Array.isArray(nextCfg.tax_pay_methods) &&
          nextCfg.tax_pay_methods.length > 0
        ) {
          setTaxPayMethod((prev) =>
            nextCfg.tax_pay_methods.some((m) => m.key === prev)
              ? prev
              : nextCfg.tax_pay_methods[0].key,
          );
        }
      } else if (res.data?.message) {
        if (String(res.data.message).includes('暂未开放')) {
          setServiceDisabled(true);
        } else {
          showError(res.data.message);
        }
      }
    } catch (err) {
      // handled by API interceptor
    } finally {
      setOverviewLoaded(true);
      setLoadingOverview(false);
    }
  }, []);

  const loadApps = useCallback(
    async (page = appsPage, status = statusFilter) => {
      setLoadingApps(true);
      try {
        const params = new URLSearchParams({
          p: String(page),
          page_size: '8',
        });
        if (status && status !== 'all') {
          params.set('status', status);
        }
        const res = await API.get(`/api/invoice/self?${params.toString()}`);
        if (res.data?.success && res.data?.data) {
          setApps(res.data.data.items || []);
          setAppsTotal(Number(res.data.data.total || 0));
        }
      } catch (err) {
        // handled
      } finally {
        setLoadingApps(false);
      }
    },
    [appsPage, statusFilter],
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([loadOverview(), loadApps(appsPage, statusFilter)]);
  }, [loadOverview, loadApps, appsPage, statusFilter]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const payState = params.get('pay');
    if (!payState) return;
    if (payState === 'success') {
      showSuccess(t('税费支付成功，开票申请已进入审核中'));
      emitInvoiceBadgeRefresh();
    } else if (payState === 'pending') {
      showWarning(t('税费支付处理中，请稍候点击刷新查看最新状态'));
    } else if (payState === 'fail') {
      showError(t('税费支付未完成或验签失败，您可在下方重新发起支付'));
    } else if (payState === 'abnormal') {
      showWarning(t('已收到付款，但需要人工核对（可能是重复支付、金额不符或申请已关闭），我们会尽快处理退款'));
      emitInvoiceBadgeRefresh();
    }
    params.delete('pay');
    const nextSearch = params.toString();
    const nextUrl = `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
    window.history.replaceState(null, '', nextUrl);
  }, [location.pathname, location.search, t]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!serviceDisabled) {
      loadApps(appsPage, statusFilter);
    }
  }, [loadApps, appsPage, statusFilter, serviceDisabled]);

  const handleInvoiceTypeChange = (nextType) => {
    setInvoiceType(nextType);
    if (nextType === 'special') {
      setTitleType('enterprise');
    }
  };

  const applyLastHeader = () => {
    if (!lastHeader) return;
    const nextType =
      lastHeader.invoice_type === 'special' && config.allow_special
        ? 'special'
        : 'normal';
    setInvoiceType(nextType);
    setTitleType(
      nextType === 'special'
        ? 'enterprise'
        : lastHeader.title_type === 'personal' && config.allow_personal
          ? 'personal'
          : 'enterprise',
    );
    setTitle(lastHeader.title || '');
    setTaxNo(lastHeader.tax_no || '');
    // 复用的旧抬头也按现行规则立即提示
    setHeaderTouched({ title: true, taxNo: true });
    setRegAddress(lastHeader.reg_address || '');
    setRegPhone(lastHeader.reg_phone || '');
    setBankName(lastHeader.bank_name || '');
    setBankAccount(lastHeader.bank_account || '');
    if (lastHeader.category && config.categories?.includes(lastHeader.category)) {
      setCategory(lastHeader.category);
    }
    if (lastHeader.email) {
      setEmail(lastHeader.email);
    }
    showSuccess(t('已填入上次使用的开票抬头'));
  };

  const maxSelectable = Number(config.max_orders_per_apply || 100);

  const toggleOrder = (orderKey) => {
    setSelectedKeys((prev) => {
      if (prev.includes(orderKey)) {
        return prev.filter((k) => k !== orderKey);
      }
      if (prev.length >= maxSelectable) {
        showWarning(t('每次申请最多选择 {{max}} 笔订单', { max: maxSelectable }));
        return prev;
      }
      return [...prev, orderKey];
    });
  };

  const allSelected =
    eligibleOrders.length > 0 &&
    selectedKeys.length === Math.min(eligibleOrders.length, maxSelectable);

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(
        eligibleOrders.slice(0, maxSelectable).map((o) => o.order_key),
      );
    }
  };

  const selectedAmount = useMemo(() => {
    if (selectedKeys.length === 0) return 0;
    const set = new Set(selectedKeys);
    let cents = 0;
    eligibleOrders.forEach((o) => {
      if (set.has(o.order_key)) {
        cents += Math.round(Number(o.amount || 0) * 100);
      }
    });
    return cents / 100;
  }, [eligibleOrders, selectedKeys]);

  const currentTaxRate =
    invoiceType === 'special'
      ? Number(config.special_tax_rate || 0)
      : Number(config.normal_tax_rate || 0);

  const minTaxFee = Number(config.min_tax_fee || 0);
  const { taxFee, taxUSD } = useMemo(
    () =>
      calcClientTaxFee(
        selectedAmount,
        currentTaxRate,
        Number(config.tax_quota_price || 1),
        minTaxFee,
      ),
    [selectedAmount, currentTaxRate, config.tax_quota_price, minTaxFee],
  );

  const payMethods = config.tax_pay_methods || [];
  const isBalancePay = taxPayMethod === 'balance';
  const hasGiftedBalance = userBalanceUSD - userRechargedBalanceUSD > 0.005;
  const balanceInsufficient =
    taxFee > 0 && isBalancePay && userRechargedBalanceUSD + 0.0001 < taxUSD;
  const balanceBlockedByGiftOnly =
    balanceInsufficient && userBalanceUSD + 0.0001 >= taxUSD;

  const repayTaxUSD = useMemo(() => {
    if (!repayTarget) return 0;
    return calcClientTaxUSDFromFee(
      repayTarget.tax_fee,
      Number(config.tax_quota_price || 1),
    );
  }, [repayTarget, config.tax_quota_price]);

  const repayExpired = Boolean(
    repayTarget?.tax_pay_expires_at > 0 &&
      Math.floor(Date.now() / 1000) >= repayTarget.tax_pay_expires_at,
  );
  const repayBalanceInsufficient =
    Boolean(repayTarget) &&
    repayMethod === 'balance' &&
    userRechargedBalanceUSD + 0.0001 < repayTaxUSD;
  const repayBlockedByGiftOnly =
    repayBalanceInsufficient && userBalanceUSD + 0.0001 >= repayTaxUSD;

  const openDetail = async (id) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailApp(null);
    setDetailOrders([]);
    try {
      const res = await API.get(`/api/invoice/self/${id}`);
      if (res.data?.success && res.data?.data) {
        setDetailApp(res.data.data.application);
        setDetailOrders(res.data.data.orders || []);
      } else if (res.data?.message) {
        showError(res.data.message);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const titleHint = useMemo(() => {
    if (!headerTouched.title || !title.trim()) return { error: '', warn: '' };
    const enterprise = titleType === 'enterprise';
    const v = normalizeInvoiceTitle(title, enterprise);
    const error = checkInvoiceTitle(v, enterprise);
    const warn =
      !error && enterprise && invoiceTitleLooksIncomplete(v)
        ? '看起来不像完整的单位名称，请核对是否与营业执照上的全称一致'
        : '';
    return { error, warn };
  }, [headerTouched.title, title, titleType]);

  const taxNoHint = useMemo(() => {
    if (!headerTouched.taxNo || !taxNo.trim() || titleType !== 'enterprise') return '';
    return checkInvoiceTaxNo(normalizeInvoiceTaxNo(taxNo));
  }, [headerTouched.taxNo, taxNo, titleType]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (selectedKeys.length === 0) {
      showWarning(t('请至少选择一笔可开票订单'));
      return;
    }
    if (config.min_amount > 0 && selectedAmount < config.min_amount) {
      showWarning(
        t('单次开票金额不能低于 {{min}}', {
          min: formatCNY(config.min_amount),
        }),
      );
      return;
    }
    const enterprise = titleType === 'enterprise';
    const header = {
      title: normalizeInvoiceTitle(title, enterprise),
      taxNo: enterprise ? normalizeInvoiceTaxNo(taxNo) : '',
      regAddress: regAddress.trim(),
      regPhone: regPhone.trim(),
      bankName: bankName.trim(),
      bankAccount: normalizeInvoiceBankAccount(bankAccount),
    };
    const headerError =
      checkInvoiceTitle(header.title, enterprise) ||
      (enterprise ? checkInvoiceTaxNo(header.taxNo) : '') ||
      (invoiceType === 'special' ? checkInvoiceSpecialFields(header) : '');
    if (headerError) {
      setHeaderTouched({ title: true, taxNo: true });
      showWarning(t(headerError));
      return;
    }
    if (!email.trim()) {
      showWarning(t('请填写接收邮箱'));
      return;
    }
    if (taxFee > 0 && !taxPayMethod) {
      showWarning(t('请选择税费支付方式'));
      return;
    }
    if (balanceInsufficient) {
      showError(
        balanceBlockedByGiftOnly
          ? t('可用充值余额不足（仅支持使用真实充值余额支付税费，赠送余额不可抵扣税费）')
          : t('可用充值余额不足以支付本次税费，请先充值或更换支付方式'),
      );
      return;
    }

    // 抬头结尾不像单位全称：不拦截，让用户确认和营业执照一致
    if (enterprise && invoiceTitleLooksIncomplete(header.title)) {
      Modal.confirm({
        title: t('请确认发票抬头是营业执照上的全称'),
        content: (
          <div style={{ lineHeight: 1.7 }}>
            <div>
              {t('当前抬头')}：<strong>{header.title}</strong>
            </div>
            <div style={{ color: 'var(--semi-color-text-2)' }}>
              {t('看起来不像完整的单位名称（例如缺少「有限公司」）。抬头与税号登记的名称不一致将无法开票，请核对后再提交。')}
            </div>
          </div>
        ),
        okText: t('确认无误，提交'),
        cancelText: t('返回修改'),
        onOk: () => submitApplication(header),
      });
      return;
    }
    await submitApplication(header);
  };

  const submitApplication = async (header) => {
    setTitle(header.title);
    if (header.taxNo) setTaxNo(header.taxNo);
    setSubmitting(true);
    try {
      const res = await API.post('/api/invoice', {
        order_keys: selectedKeys,
        invoice_type: invoiceType,
        title_type: titleType,
        title: header.title,
        tax_no: header.taxNo,
        reg_address: invoiceType === 'special' ? header.regAddress : '',
        reg_phone: invoiceType === 'special' ? header.regPhone : '',
        bank_name: invoiceType === 'special' ? header.bankName : '',
        bank_account: invoiceType === 'special' ? header.bankAccount : '',
        category,
        email: email.trim(),
        tax_pay_method: taxFee > 0 ? taxPayMethod : 'free',
      });
      if (!res.data?.success) {
        showError(res.data?.message || t('提交失败'));
        return;
      }
      const payment = res.data?.data?.payment;
      setSelectedKeys([]);
      emitInvoiceBadgeRefresh();
      if (payment?.url && payment?.params) {
        showSuccess(t('申请已创建，正在跳转支付税费...'));
        submitEpayPostForm(payment.url, payment.params);
        return;
      }
      showSuccess(t('开票申请已提交，进入审核中'));
      setAppsPage(1);
      await Promise.all([
        loadOverview(),
        loadApps(1, statusFilter),
        taxFee > 0 && isBalancePay ? syncGlobalUserBalance() : Promise.resolve(),
      ]);
    } catch (err) {
      // handled
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelApp = (app) => {
    Modal.confirm({
      title: t('取消开票申请'),
      content: t('取消后该申请关联的订单将立即释放，可重新勾选开票。确定取消吗？'),
      okText: t('确认取消'),
      cancelText: t('再想想'),
      onOk: async () => {
        const res = await API.post(`/api/invoice/self/${app.id}/cancel`);
        if (res.data?.success) {
          showSuccess(t('申请已取消，订单已释放'));
          emitInvoiceBadgeRefresh();
          await refreshAll();
        } else {
          showError(res.data?.message || t('取消失败'));
        }
      },
    });
  };

  const openRepayModal = (app) => {
    setRepayTarget(app);
    setRepayMethod(
      payMethods.length > 0 ? payMethods[0].key : 'balance',
    );
  };

  const handleConfirmRepay = async () => {
    if (!repayTarget) return;
    setRepaying(true);
    try {
      const res = await API.post(`/api/invoice/self/${repayTarget.id}/pay`, {
        tax_pay_method: repayMethod,
      });
      if (!res.data?.success) {
        showError(res.data?.message || t('支付发起失败'));
        return;
      }
      const payment = res.data?.data?.payment;
      setRepayTarget(null);
      emitInvoiceBadgeRefresh();
      if (payment?.url && payment?.params) {
        showSuccess(t('正在跳转支付税费...'));
        submitEpayPostForm(payment.url, payment.params);
        return;
      }
      showSuccess(t('税费已支付，申请已进入审核中'));
      await Promise.all([
        refreshAll(),
        repayMethod === 'balance' ? syncGlobalUserBalance() : Promise.resolve(),
      ]);
    } finally {
      setRepaying(false);
    }
  };

  if (serviceDisabled) {
    return (
      <div className='mt-[60px] px-2'>
        <div className='inv-page'>
          <div className='inv-card'>
            <div className='inv-empty-box' style={{ padding: '48px 16px' }}>
              <div className='inv-empty-title'>{t('开票功能暂未开放')}</div>
              <div className='inv-empty-sub'>
                {t('站点暂未开启在线申请开票功能，如有需要请联系管理员。')}
              </div>
              <button
                type='button'
                className='inv-pill-btn'
                style={{ marginTop: 10 }}
                onClick={() => navigate('/console')}
              >
                {t('返回控制台')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className='mt-[60px] px-2'>
      <div className='inv-page'>
        {/* 进入开票中心风险须知确认弹窗（仅在确认功能开放后展示） */}
        <InvoiceRiskModal
          visible={overviewLoaded && !serviceDisabled && !riskAcked}
          items={config.risk_notice_items}
          onCancel={() => navigate('/console')}
          onConfirm={() => {
            try {
              sessionStorage.setItem(RISK_ACK_STORAGE_KEY, '1');
            } catch {
              // ignore
            }
            setRiskAcked(true);
          }}
          t={t}
        />

        {/* 申请详情弹窗 */}
        <InvoiceDetailModal
          visible={detailOpen}
          loading={detailLoading}
          application={detailApp}
          orders={detailOrders}
          isAdmin={false}
          onClose={() => setDetailOpen(false)}
          t={t}
        />

        {/* 待支付申请继续支付弹窗 */}
        <Modal
          visible={Boolean(repayTarget)}
          onCancel={() => setRepayTarget(null)}
          centered
          width='min(420px, calc(100vw - 24px))'
          className='inv-detail-modal'
          title={
            repayTarget
              ? `${t('支付税费')} · #${repayTarget.id}`
              : t('支付税费')
          }
          okText={t('确认支付')}
          okButtonProps={{
            disabled:
              repayExpired ||
              repayBalanceInsufficient ||
              payMethods.length === 0,
          }}
          cancelText={t('取消')}
          confirmLoading={repaying}
          onOk={handleConfirmRepay}
        >
          {repayTarget && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className='inv-fee-row is-total'>
                <span>{t('需支付税费')}</span>
                <span className='inv-fee-num'>{formatCNY(repayTarget.tax_fee)}</span>
              </div>
              {repayTarget.tax_pay_expires_at > 0 && (
                <div
                  className={`inv-pay-hint${repayExpired ? ' is-danger' : ''}`}
                  style={{ marginTop: -4 }}
                >
                  {repayExpired
                    ? t('该笔申请支付已超时，请关闭后刷新页面重新提交。')
                    : `${t('支付截止')}：${formatInvoiceTime(repayTarget.tax_pay_expires_at)}（${formatRemainingPayTime(repayTarget.tax_pay_expires_at, t)}）`}
                </div>
              )}
              <div className='inv-seg-grid'>
                {payMethods.map((m) => (
                  <button
                    key={m.key}
                    type='button'
                    className={`inv-seg-btn${repayMethod === m.key ? ' is-pay-active' : ''}`}
                    onClick={() => setRepayMethod(m.key)}
                  >
                    {m.key === 'balance' ? (
                      <Wallet size={14} />
                    ) : (
                      <CreditCard size={14} />
                    )}
                    <span>{t(m.name)}</span>
                  </button>
                ))}
              </div>
              {repayMethod === 'balance' && (
                <div
                  className={`inv-pay-hint${repayBalanceInsufficient ? ' is-danger' : ''}`}
                >
                  {repayBlockedByGiftOnly
                    ? t(
                        '可用充值余额 {{recharged}} 不足（账户总余额 {{total}} 中含赠送/签到/抽奖/返利等余额，不可用于支付税费），本次需扣除 {{usd}}。',
                        {
                          recharged: formatUSD(userRechargedBalanceUSD),
                          total: formatUSD(userBalanceUSD),
                          usd: formatUSD(repayTaxUSD),
                        },
                      )
                    : repayBalanceInsufficient
                      ? t('可用充值余额 {{recharged}} 不足，本次需扣除 {{usd}}。', {
                          recharged: formatUSD(userRechargedBalanceUSD),
                          usd: formatUSD(repayTaxUSD),
                        })
                      : hasGiftedBalance
                        ? t(
                            '将从可用充值余额 {{recharged}} 中扣除 {{usd}}（总余额 {{total}}，仅充值余额可用于支付税费）。',
                            {
                              recharged: formatUSD(userRechargedBalanceUSD),
                              usd: formatUSD(repayTaxUSD),
                              total: formatUSD(userBalanceUSD),
                            },
                          )
                        : t('将从可用充值余额 {{recharged}} 中扣除 {{usd}}。', {
                            recharged: formatUSD(userRechargedBalanceUSD),
                            usd: formatUSD(repayTaxUSD),
                          })}
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* 顶部标题 + 刷新按钮 */}
        <div className='inv-header'>
          <div className='inv-header-left'>
            <h2 className='inv-title'>{t('开票中心')}</h2>
          </div>
          <div className='inv-header-actions'>
            <button
              type='button'
              className='inv-pill-btn'
              disabled={loadingOverview || loadingApps}
              onClick={refreshAll}
            >
              <RefreshCw
                size={14}
                className={loadingOverview || loadingApps ? 'animate-spin' : ''}
              />
              <span>{t('刷新')}</span>
            </button>
          </div>
        </div>

        {/* 3 张 KPI 汇总卡片 */}
        <div className='inv-kpi-grid'>
          <div className='inv-kpi-card'>
            <div className='inv-kpi-head'>
              <span className='inv-kpi-icon is-blue'>
                <Receipt size={15} />
              </span>
              <span>{t('可开票金额')}</span>
            </div>
            <div className='inv-kpi-val'>{formatCNY(summary.available_amount)}</div>
            <div className='inv-kpi-sub'>
              {t('共 {{count}} 条记录', { count: summary.available_count })}
            </div>
          </div>

          <div className='inv-kpi-card'>
            <div className='inv-kpi-head'>
              <span className='inv-kpi-icon is-teal'>
                <Hourglass size={15} />
              </span>
              <span>{t('开票中金额')}</span>
            </div>
            <div className='inv-kpi-val'>{formatCNY(summary.pending_amount)}</div>
            <div className='inv-kpi-sub'>
              {t('共 {{count}} 条记录', { count: summary.pending_count })}
            </div>
          </div>

          <div className='inv-kpi-card'>
            <div className='inv-kpi-head'>
              <span className='inv-kpi-icon is-purple'>
                <CheckCircle2 size={15} />
              </span>
              <span>{t('已开票金额')}</span>
            </div>
            <div className='inv-kpi-val'>{formatCNY(summary.issued_amount)}</div>
            <div className='inv-kpi-sub'>
              {t('共 {{count}} 条记录', { count: summary.issued_count })}
            </div>
          </div>
        </div>

        {/* 主体双栏布局 */}
        <div className='inv-main-grid'>
          {/* 左列：可开票订单 + 我的申请 */}
          <div className='inv-left-col'>
            {/* 可开票订单 */}
            <div className='inv-card'>
              <div className='inv-card-head'>
                <h3 className='inv-card-title'>{t('可开票订单')}</h3>
                {eligibleOrders.length > 0 && (
                  <button
                    type='button'
                    className='inv-select-all'
                    onClick={toggleSelectAll}
                  >
                    <span
                      className={`inv-radio-dot${allSelected ? ' is-checked' : ''}`}
                    />
                    <span>{t('全选')}</span>
                  </button>
                )}
              </div>
              <div className='inv-card-desc'>
                {config.eligible_days > 0
                  ? t('近 {{days}} 天内已支付的订单，每次申请最多 {{max}} 笔。', {
                      days: config.eligible_days,
                      max: maxSelectable,
                    })
                  : t('已支付成功的订单，每次申请最多 {{max}} 笔。', {
                      max: maxSelectable,
                    })}
                {config.min_amount > 0
                  ? ` ${t('单次最低开票金额 {{min}}。', {
                      min: formatCNY(config.min_amount),
                    })}`
                  : ''}
              </div>

              <Spin spinning={loadingOverview}>
                {eligibleOrders.length === 0 ? (
                  <div className='inv-empty-box'>
                    <div className='inv-empty-title'>{t('暂无可开票订单')}</div>
                    <div className='inv-empty-sub'>
                      {t('完成充值后，符合条件的已支付订单会出现在这里。')}
                    </div>
                  </div>
                ) : (
                  <div className='inv-order-list'>
                    {eligibleOrders.map((order) => {
                      const checked = selectedKeys.includes(order.order_key);
                      return (
                        <div
                          key={order.order_key}
                          className={`inv-order-row${checked ? ' is-selected' : ''}`}
                          role='checkbox'
                          aria-checked={checked}
                          tabIndex={0}
                          onClick={() => toggleOrder(order.order_key)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleOrder(order.order_key);
                            }
                          }}
                        >
                          <div className='inv-order-left'>
                            <span
                              className={`inv-radio-dot${checked ? ' is-checked' : ''}`}
                            />
                            <div className='inv-order-meta'>
                              <div className='inv-order-top'>
                                <span>{order.order_label}</span>
                                <span className='inv-order-no'>{order.order_no}</span>
                              </div>
                              <div className='inv-order-time'>
                                <span>{formatInvoiceTime(order.paid_at)}</span>
                                {order.original_currency &&
                                  order.original_currency !== 'CNY' && (
                                    <span className='inv-order-orig'>
                                      {t('原付')} {formatUSD(order.original_amount)}
                                    </span>
                                  )}
                              </div>
                            </div>
                          </div>
                          <span className='inv-order-amount'>
                            {formatCNY(order.amount)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Spin>
            </div>

            {/* 我的申请 */}
            <div className='inv-card'>
              <div className='inv-card-head'>
                <h3 className='inv-card-title'>{t('我的申请')}</h3>
                <Select
                  size='small'
                  value={statusFilter}
                  style={{ width: 132 }}
                  onChange={(val) => {
                    setStatusFilter(val);
                    setAppsPage(1);
                  }}
                >
                  {STATUS_FILTER_OPTIONS.map((opt) => (
                    <Select.Option key={opt.value} value={opt.value}>
                      {t(opt.label)}
                    </Select.Option>
                  ))}
                </Select>
              </div>

              <Spin spinning={loadingApps}>
                {apps.length === 0 ? (
                  <div className='inv-empty-box'>
                    <div className='inv-empty-title'>{t('暂无开票申请')}</div>
                    <div className='inv-empty-sub'>
                      {t('提交的开票申请会显示在这里。')}
                    </div>
                  </div>
                ) : (
                  <div className='inv-app-list'>
                    {apps.map((app) => {
                      const st = getInvoiceStatusMeta(app.status);
                      const canDownload =
                        app.status === 'issued' &&
                        Boolean(app.download_url || app.invoice_download_url);
                      return (
                        <div key={app.id} className='inv-app-row'>
                          <div className='inv-app-top'>
                            <div className='inv-app-title-wrap'>
                              <span className='inv-app-id'>#{app.id}</span>
                              <span
                                className='inv-status-pill'
                                style={{ color: st.color, background: st.bg }}
                              >
                                {t(st.label)}
                              </span>
                              <span className='inv-app-title' title={app.title}>
                                {app.title}
                              </span>
                            </div>
                            <span className='inv-order-amount'>
                              {formatCNY(app.invoice_amount)}
                            </span>
                          </div>

                          <div className='inv-app-sub'>
                            <span>{formatInvoiceTime(app.created_at)}</span>
                            <span>
                              {app.tax_fee > 0
                                ? `${t('税费')}：${formatCNY(app.tax_fee)}`
                                : t('免税费')}
                            </span>
                            {app.status === 'pending_payment' &&
                            app.tax_pay_expires_at > 0 ? (
                              <span style={{ color: '#d97706' }}>
                                {formatRemainingPayTime(app.tax_pay_expires_at, t)}
                              </span>
                            ) : null}
                            {app.invoice_no ? (
                              <span>
                                {t('发票号')}：{app.invoice_no}
                              </span>
                            ) : null}
                          </div>

                          {app.status === 'rejected' && app.reject_reason ? (
                            <div className='inv-app-reject'>
                              {t('驳回原因')}：{app.reject_reason}
                            </div>
                          ) : null}

                          <div className='inv-app-foot'>
                            {app.status === 'pending_payment' && (
                              <>
                                <button
                                  type='button'
                                  className='inv-pill-btn is-sm is-danger'
                                  onClick={() => handleCancelApp(app)}
                                >
                                  {t('取消')}
                                </button>
                                <button
                                  type='button'
                                  className='inv-pill-btn is-sm is-primary'
                                  onClick={() => openRepayModal(app)}
                                >
                                  {t('继续支付')}
                                </button>
                              </>
                            )}
                            <button
                              type='button'
                              className='inv-pill-btn is-sm is-ghost'
                              onClick={() => openDetail(app.id)}
                            >
                              {t('详情')}
                            </button>
                            {canDownload && (
                              <button
                                type='button'
                                className='inv-pill-btn is-sm is-primary'
                                onClick={() => triggerInvoiceDownload(app, t)}
                              >
                                {app.has_file ? (
                                  <Download size={12} />
                                ) : (
                                  <ExternalLink size={12} />
                                )}
                                <span>{t('下载发票')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Spin>

              {appsTotal > 8 && (
                <div className='inv-pager-row'>
                  <Pagination
                    size='small'
                    total={appsTotal}
                    pageSize={8}
                    currentPage={appsPage}
                    onPageChange={(p) => setAppsPage(p)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* 右列：发票信息与税费支付表单 */}
          <form className='inv-card inv-form-card' onSubmit={handleSubmit}>
            <div className='inv-card-head'>
              <h3 className='inv-card-title'>{t('发票信息')}</h3>
              {lastHeader && (
                <button
                  type='button'
                  className='inv-pill-btn is-sm is-ghost'
                  onClick={applyLastHeader}
                >
                  <RotateCcw size={12} />
                  <span>{t('复用上次抬头')}</span>
                </button>
              )}
            </div>
            <div className='inv-card-desc'>
              {t('已选择 {{count}} 笔订单', { count: selectedKeys.length })}
            </div>

            {/* 发票类型 */}
            <div className='inv-field-group'>
              <label className='inv-field-label'>{t('发票类型')}</label>
              <div className='inv-seg-grid'>
                <button
                  type='button'
                  className={`inv-seg-btn${invoiceType === 'normal' ? ' is-active' : ''}`}
                  onClick={() => handleInvoiceTypeChange('normal')}
                >
                  {t('增值税普通发票')}
                </button>
                <button
                  type='button'
                  disabled={!config.allow_special}
                  className={`inv-seg-btn${invoiceType === 'special' ? ' is-active' : ''}`}
                  onClick={() => handleInvoiceTypeChange('special')}
                >
                  {t('增值税专用发票')}
                </button>
              </div>
            </div>

            {/* 抬头类型 */}
            <div className='inv-field-group'>
              <label className='inv-field-label'>{t('抬头类型')}</label>
              <div className='inv-seg-grid'>
                <button
                  type='button'
                  className={`inv-seg-btn${titleType === 'enterprise' ? ' is-active' : ''}`}
                  onClick={() => setTitleType('enterprise')}
                >
                  {t('企业')}
                </button>
                <button
                  type='button'
                  disabled={invoiceType === 'special' || !config.allow_personal}
                  className={`inv-seg-btn${titleType === 'personal' ? ' is-active' : ''}`}
                  onClick={() => setTitleType('personal')}
                >
                  {t('个人')}
                </button>
              </div>
            </div>

            {/* 发票抬头 */}
            <div className='inv-field-group'>
              <label className='inv-field-label'>
                <span>{t('发票抬头')}</span>
                <span className='inv-req'>*</span>
              </label>
              <Input
                value={title}
                onChange={(v) => setTitle(v)}
                onBlur={() => setHeaderTouched((prev) => ({ ...prev, title: true }))}
                validateStatus={titleHint.error ? 'error' : titleHint.warn ? 'warning' : 'default'}
                placeholder={
                  titleType === 'personal'
                    ? t('请输入个人姓名')
                    : t('请输入企业全称')
                }
              />
              {(titleHint.error || titleHint.warn) && (
                <div className={titleHint.error ? 'inv-field-error' : 'inv-field-warn'}>
                  {t(titleHint.error || titleHint.warn)}
                </div>
              )}
            </div>

            {/* 纳税人识别号（企业必填） */}
            {titleType === 'enterprise' && (
              <div className='inv-field-group'>
                <label className='inv-field-label'>
                  <span>{t('纳税人识别号')}</span>
                  <span className='inv-req'>*</span>
                </label>
                <Input
                  value={taxNo}
                  onChange={(v) => setTaxNo(v)}
                  onBlur={() => setHeaderTouched((prev) => ({ ...prev, taxNo: true }))}
                  validateStatus={taxNoHint ? 'error' : 'default'}
                  placeholder={t('请输入 18 位统一社会信用代码')}
                />
                {taxNoHint && <div className='inv-field-error'>{t(taxNoHint)}</div>}
              </div>
            )}

            {/* 专票额外信息 */}
            {invoiceType === 'special' && (
              <>
                <div className='inv-field-group'>
                  <label className='inv-field-label'>
                    <span>{t('注册地址')}</span>
                    <span className='inv-req'>*</span>
                  </label>
                  <Input
                    value={regAddress}
                    onChange={(v) => setRegAddress(v)}
                    placeholder={t('请输入企业注册地址')}
                  />
                </div>
                <div className='inv-field-group'>
                  <label className='inv-field-label'>
                    <span>{t('注册电话')}</span>
                    <span className='inv-req'>*</span>
                  </label>
                  <Input
                    value={regPhone}
                    onChange={(v) => setRegPhone(v)}
                    placeholder={t('请输入企业注册电话')}
                  />
                </div>
                <div className='inv-field-group'>
                  <label className='inv-field-label'>
                    <span>{t('开户银行')}</span>
                    <span className='inv-req'>*</span>
                  </label>
                  <Input
                    value={bankName}
                    onChange={(v) => setBankName(v)}
                    placeholder={t('请输入开户行完整名称')}
                  />
                </div>
                <div className='inv-field-group'>
                  <label className='inv-field-label'>
                    <span>{t('银行账号')}</span>
                    <span className='inv-req'>*</span>
                  </label>
                  <Input
                    value={bankAccount}
                    onChange={(v) => setBankAccount(v)}
                    placeholder={t('请输入对公银行账号')}
                  />
                </div>
              </>
            )}

            {/* 开票类目 */}
            <div className='inv-field-group'>
              <label className='inv-field-label'>
                <span>{t('开票类目')}</span>
                <span className='inv-req'>*</span>
              </label>
              <Select
                className='w-full'
                value={category}
                onChange={(v) => setCategory(v)}
              >
                {(config.categories || []).map((cat) => (
                  <Select.Option key={cat} value={cat}>
                    {cat}
                  </Select.Option>
                ))}
              </Select>
            </div>

            {/* 接收邮箱 */}
            <div className='inv-field-group'>
              <label className='inv-field-label'>
                <span>{t('接收邮箱')}</span>
                <span className='inv-req'>*</span>
              </label>
              <Input
                value={email}
                onChange={(v) => setEmail(v)}
                placeholder={t('用于接收电子发票通知')}
              />
            </div>

            {/* 费用实时试算 */}
            <div className='inv-fee-box'>
              <div className='inv-fee-row'>
                <span>{t('开票金额')}</span>
                <span className='inv-fee-num'>{formatCNY(selectedAmount)}</span>
              </div>
              <div className='inv-fee-row'>
                <span>
                  {currentTaxRate > 0
                    ? minTaxFee > 0
                      ? `${t('税费')}（${currentTaxRate}%，${t('最低')} ${formatCNY(minTaxFee)}）`
                      : `${t('税费')}（${currentTaxRate}%）`
                    : t('税费')}
                </span>
                <span className='inv-fee-num'>{formatCNY(taxFee)}</span>
              </div>
              <div className='inv-fee-row is-total'>
                <span>{t('本次需支付')}</span>
                <span className='inv-fee-num'>{formatCNY(taxFee)}</span>
              </div>
            </div>

            {/* 税费支付方式（选中订单且存在税费时展示） */}
            {selectedKeys.length > 0 && taxFee > 0 && (
              <div className='inv-field-group'>
                <label className='inv-field-label'>{t('税费支付方式')}</label>
                {payMethods.length === 0 ? (
                  <div className='inv-pay-hint is-danger'>
                    {t('站点暂未启用可用的税费支付方式，请联系管理员')}
                  </div>
                ) : (
                  <>
                    <div className='inv-seg-grid'>
                      {payMethods.map((m) => (
                        <button
                          key={m.key}
                          type='button'
                          className={`inv-seg-btn${taxPayMethod === m.key ? ' is-pay-active' : ''}`}
                          onClick={() => setTaxPayMethod(m.key)}
                        >
                          {m.key === 'balance' ? (
                            <Wallet size={14} />
                          ) : (
                            <CreditCard size={14} />
                          )}
                          <span>{t(m.name)}</span>
                        </button>
                      ))}
                    </div>
                    {isBalancePay ? (
                      <div
                        className={`inv-pay-hint${balanceInsufficient ? ' is-danger' : ''}`}
                      >
                        {balanceBlockedByGiftOnly
                          ? t(
                              '可用充值余额 {{recharged}} 不足（账户总余额 {{total}} 中含赠送/签到/抽奖/返利等余额，不可用于支付税费），本次需扣除 {{usd}}。',
                              {
                                recharged: formatUSD(userRechargedBalanceUSD),
                                total: formatUSD(userBalanceUSD),
                                usd: formatUSD(taxUSD),
                              },
                            )
                          : balanceInsufficient
                            ? t(
                                '可用充值余额 {{recharged}} 不足，本次需扣除 {{usd}}（仅支持使用充值余额支付税费）。',
                                {
                                  recharged: formatUSD(userRechargedBalanceUSD),
                                  usd: formatUSD(taxUSD),
                                },
                              )
                            : hasGiftedBalance
                              ? t(
                                  '将从可用充值余额 {{recharged}} 中扣除 {{usd}}（账户总余额 {{total}}，不含赠送余额）。',
                                  {
                                    recharged: formatUSD(userRechargedBalanceUSD),
                                    usd: formatUSD(taxUSD),
                                    total: formatUSD(userBalanceUSD),
                                  },
                                )
                              : t(
                                  '将从可用充值余额 {{recharged}} 中扣除 {{usd}}（仅扣除充值余额，不含赠送）。',
                                  {
                                    recharged: formatUSD(userRechargedBalanceUSD),
                                    usd: formatUSD(taxUSD),
                                  },
                                )}
                      </div>
                    ) : (
                      <div className='inv-pay-hint'>
                        {t(
                          '支付税费后申请进入审核，{{minutes}} 分钟内未支付将自动取消。',
                          { minutes: config.pay_expire_minutes || 30 },
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <button
              type='submit'
              className='inv-submit-btn'
              disabled={
                submitting ||
                selectedKeys.length === 0 ||
                (taxFee > 0 && (payMethods.length === 0 || balanceInsufficient))
              }
            >
              {submitting
                ? t('提交中...')
                : selectedKeys.length > 0 && taxFee > 0
                  ? t('提交并支付税费')
                  : t('提交申请')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default InvoiceCenterPage;
