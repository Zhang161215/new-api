/*
Copyright (C) 2025 QuantumNous
开票申请详情弹窗（用户端与管理端共用；管理端展示用户信息、一键复制全部开票信息、内部备注）
*/

import React from 'react';
import { Modal, Spin } from '@douyinfe/semi-ui';
import { Copy, Download, ExternalLink } from 'lucide-react';
import {
  buildAllBillingCopyText,
  copyInvoiceText,
  formatCNY,
  formatInvoiceTime,
  formatInvoiceTypeLabel,
  formatTaxPayMethodLabel,
  formatTitleTypeLabel,
  formatUSD,
  getInvoiceStatusMeta,
  triggerInvoiceDownload,
} from './invoiceUtils';

const DetailRow = ({ label, value, mono = false, copyValue, copyLabel, t }) => (
  <div className='inv-detail-row'>
    <span className='inv-detail-label'>{label}</span>
    <span className={`inv-detail-val${mono ? ' is-mono' : ''}`}>
      <span>{value}</span>
      {copyValue ? (
        <button
          type='button'
          className='inv-copy-icon'
          title={t('复制')}
          onClick={() => copyInvoiceText(copyValue, copyLabel || label, t)}
        >
          <Copy size={12} />
        </button>
      ) : null}
    </span>
  </div>
);

const InvoiceDetailModal = ({
  visible,
  loading = false,
  application,
  orders = [],
  isAdmin = false,
  onClose,
  t,
}) => {
  const statusMeta = getInvoiceStatusMeta(application?.status);
  const canDownload =
    application?.status === 'issued' &&
    Boolean(application?.download_url || application?.invoice_download_url);

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      centered
      width='min(560px, calc(100vw - 24px))'
      className='inv-detail-modal'
      title={
        application ? (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span>
              {t('开票申请')} #{application.id}
            </span>
            <span
              className='inv-status-pill'
              style={{ color: statusMeta.color, background: statusMeta.bg }}
            >
              {t(statusMeta.label)}
            </span>
          </div>
        ) : (
          t('开票申请详情')
        )
      }
      footer={
        application ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <div>
              {isAdmin && (
                <button
                  type='button'
                  className='inv-pill-btn is-sm'
                  onClick={() =>
                    copyInvoiceText(
                      buildAllBillingCopyText(application, t),
                      t('全部开票信息'),
                      t,
                    )
                  }
                >
                  <Copy size={13} />
                  <span>{t('一键复制开票信息')}</span>
                </button>
              )}
            </div>
            <div style={{ display: 'inline-flex', gap: 8 }}>
              {canDownload && (
                <button
                  type='button'
                  className='inv-pill-btn is-sm is-primary'
                  onClick={() => triggerInvoiceDownload(application, t)}
                >
                  {application.has_file ? (
                    <Download size={13} />
                  ) : (
                    <ExternalLink size={13} />
                  )}
                  <span>{t('下载发票')}</span>
                </button>
              )}
              <button
                type='button'
                className='inv-pill-btn is-sm'
                onClick={onClose}
              >
                {t('关闭')}
              </button>
            </div>
          </div>
        ) : null
      }
    >
      <Spin spinning={loading}>
        {application ? (
          <div style={{ maxHeight: '68vh', overflowY: 'auto', paddingRight: 2 }}>
            <div className='inv-detail-rows'>
              <DetailRow
                label={t('申请单号')}
                value={application.application_no || `#${application.id}`}
                mono
                copyValue={application.application_no}
                t={t}
              />
              {isAdmin && (
                <DetailRow
                  label={t('申请用户')}
                  value={`${application.username || '-'} (ID: ${application.user_id})`}
                  t={t}
                />
              )}
              <DetailRow
                label={t('发票类型')}
                value={formatInvoiceTypeLabel(application.invoice_type, t)}
                t={t}
              />
              <DetailRow
                label={t('抬头类型')}
                value={formatTitleTypeLabel(application.title_type, t)}
                t={t}
              />
              <DetailRow
                label={t('发票抬头')}
                value={application.title}
                copyValue={application.title}
                t={t}
              />
              {application.tax_no ? (
                <DetailRow
                  label={t('纳税人识别号')}
                  value={application.tax_no}
                  mono
                  copyValue={application.tax_no}
                  t={t}
                />
              ) : null}
              {application.invoice_type === 'special' ? (
                <>
                  <DetailRow
                    label={t('注册地址')}
                    value={application.reg_address || '-'}
                    copyValue={application.reg_address}
                    t={t}
                  />
                  <DetailRow
                    label={t('注册电话')}
                    value={application.reg_phone || '-'}
                    mono
                    copyValue={application.reg_phone}
                    t={t}
                  />
                  <DetailRow
                    label={t('开户银行')}
                    value={application.bank_name || '-'}
                    copyValue={application.bank_name}
                    t={t}
                  />
                  <DetailRow
                    label={t('银行账号')}
                    value={application.bank_account || '-'}
                    mono
                    copyValue={application.bank_account}
                    t={t}
                  />
                </>
              ) : null}
              <DetailRow
                label={t('开票类目')}
                value={application.category}
                t={t}
              />
              <DetailRow
                label={t('接收邮箱')}
                value={application.email}
                mono
                copyValue={application.email}
                t={t}
              />
              <DetailRow
                label={t('订单金额')}
                value={formatCNY(application.order_amount)}
                mono
                t={t}
              />
              <DetailRow
                label={
                  application.tax_rate > 0
                    ? `${t('税费')}（${application.tax_rate}%）`
                    : t('税费')
                }
                value={
                  application.tax_fee > 0
                    ? `${formatCNY(application.tax_fee)}（${formatTaxPayMethodLabel(application.tax_pay_method, t)}${
                        application.tax_pay_method === 'balance' &&
                        application.tax_pay_usd > 0
                          ? ` ${formatUSD(application.tax_pay_usd)}`
                          : ''
                      }${
                        application.tax_refunded
                          ? ` · ${t('已退还')}`
                          : application.needs_manual_refund
                            ? ` · ${t('待人工退款')}`
                            : ''
                      }）`
                    : t('免税费')
                }
                mono
                t={t}
              />
              {application.tax_refunded && application.tax_refunded_at > 0 ? (
                <DetailRow
                  label={t('税费退还时间')}
                  value={`${formatInvoiceTime(application.tax_refunded_at)}${
                    application.tax_refund_note
                      ? `（${application.tax_refund_note}）`
                      : ''
                  }`}
                  mono
                  t={t}
                />
              ) : null}
              <DetailRow
                label={t('开票金额')}
                value={formatCNY(application.invoice_amount)}
                mono
                t={t}
              />
              <DetailRow
                label={t('申请时间')}
                value={formatInvoiceTime(application.created_at)}
                mono
                t={t}
              />
              {application.tax_paid_at > 0 ? (
                <DetailRow
                  label={t('税费支付时间')}
                  value={formatInvoiceTime(application.tax_paid_at)}
                  mono
                  t={t}
                />
              ) : null}
              {application.issued_at > 0 ? (
                <DetailRow
                  label={t('开票时间')}
                  value={formatInvoiceTime(application.issued_at)}
                  mono
                  t={t}
                />
              ) : null}
              {application.invoice_no ? (
                <DetailRow
                  label={t('发票号码')}
                  value={application.invoice_no}
                  mono
                  copyValue={application.invoice_no}
                  t={t}
                />
              ) : null}
              {application.invoice_file_name ? (
                <DetailRow
                  label={t('电子发票文件')}
                  value={application.invoice_file_name}
                  t={t}
                />
              ) : null}
              {application.reject_reason ? (
                <div className='inv-app-reject' style={{ marginTop: 4 }}>
                  <strong>{t('驳回原因')}：</strong>
                  {application.reject_reason}
                </div>
              ) : null}
              {isAdmin && application.admin_note ? (
                <DetailRow
                  label={t('内部备注')}
                  value={application.admin_note}
                  t={t}
                />
              ) : null}
            </div>

            {orders.length > 0 ? (
              <div className='inv-detail-orders'>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 650,
                    color: 'var(--semi-color-text-0)',
                  }}
                >
                  {t('申请包含的订单')}（{orders.length}）
                </div>
                {orders.map((item) => (
                  <div key={item.id || item.order_no} className='inv-detail-order-item'>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 550 }}>
                        {item.order_label}{' '}
                        <span
                          style={{
                            fontFamily: 'var(--inv-mono)',
                            fontWeight: 450,
                            color: 'var(--semi-color-text-2)',
                          }}
                        >
                          {item.order_no}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--semi-color-text-2)',
                          fontFamily: 'var(--inv-mono)',
                        }}
                      >
                        {formatInvoiceTime(item.order_paid_at)}
                      </div>
                    </div>
                    <strong
                      style={{
                        fontFamily: 'var(--inv-mono)',
                        flexShrink: 0,
                      }}
                    >
                      {formatCNY(item.order_amount)}
                    </strong>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Spin>
    </Modal>
  );
};

export default InvoiceDetailModal;
