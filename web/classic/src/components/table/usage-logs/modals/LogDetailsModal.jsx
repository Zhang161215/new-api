/*
Copyright (C) 2025 QuantumNous

对齐新版 new-api 的 DetailsDialog 日志详情弹窗：
- 顶部标识区（Request ID / 上游 Request ID / 渠道 / 重试链 / 令牌 / 分组 / 客户端 IP / 响应耗时与生成速度）
- 分区卡片（请求转换、拦截原因、违规扣费、模型映射、Token 与缓存命中率、计费过程、订阅结算、流状态异常、参数覆盖、审计信息、日志正文）
*/

import React, { useState } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import {
  AlertTriangle,
  Check,
  Copy,
  Globe,
  Route,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import {
  copy,
  getLogOther,
  renderAudioModelPrice,
  renderClaudeLogContent,
  renderClaudeModelPrice,
  renderLogContent,
  renderModelPrice,
  renderQuota,
  renderTaskBillingProcess,
  renderTieredModelPrice,
  showSuccess,
} from '../../../../helpers';
import { renderReasoningEffortTag } from '../ReasoningEffortTag';
import PromoTag, { PROMO_COLOR } from '../../../common/PromoTag';
import {
  formatRatioCompact,
  getEffectiveGroupRatio,
  getPromoBaseRatio,
} from '../UsageLogsColumnDefs';
import ParamOverrideEntry from '../components/ParamOverrideEntry';
import {
  calcTokensPerSecond,
  formatUseTime,
  getFirstResponseTimeColor,
  getResponseTimeColor,
} from '../components/TimingMetricsCells';

const TYPE_STYLE = {
  1: { label: '充值', color: '#0891b2', bg: 'rgba(6, 182, 212, 0.12)' },
  2: { label: '消耗', color: '#059669', bg: 'rgba(16, 185, 129, 0.12)' },
  3: { label: '管理', color: '#d97706', bg: 'rgba(245, 158, 11, 0.12)' },
  4: { label: '系统', color: '#7c3aed', bg: 'rgba(139, 92, 246, 0.12)' },
  5: { label: '错误', color: '#dc2626', bg: 'rgba(239, 68, 68, 0.12)' },
  6: { label: '退款', color: '#0d9488', bg: 'rgba(20, 184, 166, 0.12)' },
  7: { label: '邀请返利', color: '#ca8a04', bg: 'rgba(234, 179, 8, 0.12)' },
  9: { label: '登录', color: '#2563eb', bg: 'rgba(59, 130, 246, 0.12)' },
};

const TIMING_TEXT_COLOR = {
  success: 'var(--semi-color-success)',
  warning: 'var(--semi-color-warning)',
  danger: 'var(--semi-color-danger)',
};

const DetailRow = ({ label, value, mono = false }) => (
  <div className='ul-dm-row'>
    <span className='ul-dm-label'>{label}</span>
    <span className={`ul-dm-val${mono ? ' is-mono' : ''}`}>{value}</span>
  </div>
);

const DetailSection = ({ icon, label, variant = 'default', action, children }) => (
  <div className='ul-dm-sec'>
    <div className={`ul-dm-sec-head${variant === 'danger' ? ' is-danger' : ''}`}>
      <span className='ul-dm-sec-title'>
        {icon}
        <span>{label}</span>
      </span>
      {action}
    </div>
    <div className={`ul-dm-sec-body${variant === 'danger' ? ' is-danger' : ''}`}>
      {children}
    </div>
  </div>
);

const LogDetailsModal = ({
  visible,
  log,
  onClose,
  isAdminUser,
  billingDisplayMode = 'price',
  openParamOverrideModal,
  // 本站：缓存命中率按后台开关（管理员始终可见）；「隐藏敏感信息」时弹窗也要打码
  showCacheHitRate = true,
  sensitiveVisible = true,
  t,
}) => {
  const [copiedKey, setCopiedKey] = useState('');
  const mask = (value) => (sensitiveVisible ? value : '••••');

  if (!log) return null;

  const other = getLogOther(log.other);
  const adminInfo = other?.admin_info || null;
  const typeMeta = TYPE_STYLE[log.type] || {
    label: '未知',
    color: 'var(--semi-color-text-2)',
    bg: 'var(--semi-color-fill-0)',
  };

  const handleCopy = async (key, text) => {
    if (!text) return;
    if (await copy(String(text))) {
      setCopiedKey(key);
      showSuccess(t('已复制'));
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 1500);
    }
  };

  const renderCopyBtn = (key, text) => (
    <button
      type='button'
      className='ul-dm-copy-btn'
      onClick={() => handleCopy(key, text)}
      title={t('复制')}
    >
      {copiedKey === key ? (
        <Check size={12} color='#10b981' />
      ) : (
        <Copy size={12} />
      )}
    </button>
  );

  // 基础数据计算
  const isConsume = log.type === 2;
  const isRefund = log.type === 6;
  const isTopup = log.type === 1;
  const isManage = log.type === 3;
  const isTimingType = log.type === 2 || log.type === 5;
  const isDisplayable =
    log.type === 0 || log.type === 2 || log.type === 5 || log.type === 6;

  const useChannel = Array.isArray(adminInfo?.use_channel)
    ? adminInfo.use_channel.map(String).filter(Boolean)
    : [];
  const channelChain = useChannel.length > 1 ? useChannel.join(' → ') : '';
  const group = log.group || other?.group || '';
  const promoBase = getPromoBaseRatio(other);

  const tps = calcTokensPerSecond(log.use_time, log.completion_tokens);
  const frtSec =
    log.is_stream && other?.frt != null && Number(other.frt) > 0
      ? Number(other.frt) / 1000
      : null;
  const timeColor =
    TIMING_TEXT_COLOR[
      getResponseTimeColor(Number(log.use_time || 0), Number(log.completion_tokens || 0))
    ];
  const frtColor =
    frtSec != null ? TIMING_TEXT_COLOR[getFirstResponseTimeColor(frtSec)] : null;

  // 缓存与命中率
  const promptTokens = Number(log.prompt_tokens || 0);
  const completionTokens = Number(log.completion_tokens || 0);
  const cacheRead = Number(other?.cache_tokens || 0);
  const cache5m = Number(other?.cache_creation_tokens_5m || 0);
  const cache1h = Number(other?.cache_creation_tokens_1h || 0);
  const cacheWrite =
    cache5m > 0 || cache1h > 0
      ? cache5m + cache1h
      : Number(other?.cache_creation_tokens || 0);
  const hitDenom =
    other?.claude || cacheRead > promptTokens
      ? promptTokens + cacheRead + cacheWrite
      : promptTokens;
  const hitRate =
    showCacheHitRate && cacheRead > 0 && hitDenom > 0
      ? Math.min(100, (cacheRead / hitDenom) * 100)
      : null;

  // 请求转换链
  const conversionChain = Array.isArray(other?.request_conversion)
    ? other.request_conversion.filter(Boolean)
    : [];
  const conversionLabel =
    conversionChain.length <= 1
      ? t('原生格式')
      : conversionChain.join(' -> ');
  const showConversion =
    isAdminUser &&
    !isRefund &&
    !isTopup &&
    (other?.request_path || conversionChain.length > 0);

  // 拦截与违规
  const rejectReason = adminInfo?.reject_reason || other?.reject_reason;
  const isViolation =
    other?.violation_fee === true ||
    Boolean(other?.violation_fee_code) ||
    Boolean(other?.violation_fee_marker);

  // 计费过程
  let billingFormula = '';
  let billingLogSummary = '';
  if (isConsume && !isViolation && other) {
    if (other.billing_mode === 'tiered_expr' && other.expr_b64) {
      billingFormula = renderTieredModelPrice({
        ...other,
        prompt_tokens: log.prompt_tokens,
        completion_tokens: log.completion_tokens,
        displayMode: billingDisplayMode,
      });
    } else {
      billingLogSummary = other.claude
        ? renderClaudeLogContent({ ...other, displayMode: billingDisplayMode })
        : renderLogContent({ ...other, displayMode: billingDisplayMode });
      const logOpts = {
        ...other,
        prompt_tokens: log.prompt_tokens,
        completion_tokens: log.completion_tokens,
        displayMode: billingDisplayMode,
      };
      const isTaskLog = other.is_task === true || other.task_id != null;
      if (isTaskLog && other.model_price === -1) {
        billingFormula = renderTaskBillingProcess(other, log.content);
      } else if (other.ws || other.audio) {
        billingFormula = renderAudioModelPrice(logOpts);
      } else if (other.claude) {
        billingFormula = renderClaudeModelPrice(logOpts);
      } else {
        billingFormula = renderModelPrice(logOpts);
      }
    }
  }

  const isSubscription = other?.billing_source === 'subscription';
  const hasSubscriptionDetails =
    isSubscription &&
    Boolean(
      other?.subscription_plan_id ||
        other?.subscription_id ||
        other?.subscription_pre_consumed != null ||
        other?.subscription_post_delta != null ||
        other?.subscription_consumed != null ||
        other?.subscription_remain != null,
    );
  const subscriptionPre = Number(other?.subscription_pre_consumed || 0);
  const subscriptionDelta = Number(other?.subscription_post_delta || 0);
  // 后端只在最终抵扣 > 0 时写 subscription_consumed，没有就按 预扣 + 差额 算
  const subscriptionFinal =
    other?.subscription_consumed != null
      ? Number(other.subscription_consumed)
      : Math.max(0, subscriptionPre + subscriptionDelta);
  const hasTopupAuditDetails =
    isAdminUser &&
    isTopup &&
    Boolean(
      adminInfo?.payment_method ||
        adminInfo?.callback_payment_method ||
        adminInfo?.caller_ip ||
        adminInfo?.server_ip ||
        adminInfo?.node_name ||
        adminInfo?.version,
    );
  const topupAuditMissing = isAdminUser && isTopup && !adminInfo;
  const hasOperator =
    (adminInfo?.admin_username !== undefined &&
      adminInfo?.admin_username !== null &&
      adminInfo?.admin_username !== '') ||
    (adminInfo?.admin_id !== undefined &&
      adminInfo?.admin_id !== null &&
      adminInfo?.admin_id !== '');
  const operatorText = adminInfo?.admin_username
    ? `${adminInfo.admin_username}${adminInfo.admin_id ? ` (ID: ${adminInfo.admin_id})` : ''}`
    : `ID: ${adminInfo?.admin_id ?? ''}`;
  // 本站：流状态异常、IP 只给管理员看
  const showStreamError =
    isAdminUser &&
    other?.stream_status &&
    other.stream_status.status !== 'ok';
  const showIp =
    isAdminUser &&
    Boolean(log.ip) &&
    (log.type === 2 || log.type === 5 || log.type === 1);

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      footer={null}
      width='min(560px, calc(100vw - 24px))'
      centered
      className='ul-detail-modal'
      title={
        <div className='ul-dm-title'>
          <span>{t('日志详情')}</span>
          <span
            className='ul-dm-type-pill'
            style={{ color: typeMeta.color, background: typeMeta.bg }}
          >
            {t(typeMeta.label)}
          </span>
          {log.timestamp2string ? (
            <span className='ul-dm-time'>{log.timestamp2string}</span>
          ) : null}
        </div>
      }
    >
      <div className='ul-dm-body'>
        {/* 1. 基础标识区 */}
        <div className='ul-dm-overview'>
          {log.request_id ? (
            <DetailRow
              label='Request ID'
              mono
              value={
                <span className='ul-dm-inline'>
                  <span>{log.request_id}</span>
                  {renderCopyBtn('req_id', log.request_id)}
                </span>
              }
            />
          ) : null}
          {log.upstream_request_id ? (
            <DetailRow
              label={t('上游 Request ID')}
              mono
              value={
                <span className='ul-dm-inline'>
                  <span>{log.upstream_request_id}</span>
                  {renderCopyBtn('up_req_id', log.upstream_request_id)}
                </span>
              }
            />
          ) : null}
          {isAdminUser && log.channel > 0 ? (
            <DetailRow
              label={t('渠道')}
              mono
              value={
                <span>
                  #{log.channel}
                  {log.channel_name ? (
                    <span className='ul-dm-muted'>
                      {' '}
                      ({mask(log.channel_name)})
                    </span>
                  ) : null}
                </span>
              }
            />
          ) : null}
          {isAdminUser && channelChain ? (
            <DetailRow label={t('重试渠道链')} mono value={channelChain} />
          ) : null}
          {isAdminUser && log.username ? (
            <DetailRow label={t('用户')} value={mask(log.username)} />
          ) : null}
          {log.token_name ? (
            <DetailRow
              label={t('令牌')}
              mono
              value={mask(t(log.token_name))}
            />
          ) : null}
          {group ? (
            <DetailRow label={t('分组')} mono value={mask(group)} />
          ) : null}
          {promoBase !== null ? (
            <DetailRow
              label={t('分组倍率')}
              mono
              value={
                <span className='ul-dm-inline'>
                  <span
                    style={{ color: PROMO_COLOR, fontWeight: 600 }}
                  >
                    {formatRatioCompact(getEffectiveGroupRatio(other))}x
                  </span>
                  <span
                    style={{
                      color: 'var(--semi-color-text-2)',
                      textDecoration: 'line-through',
                    }}
                  >
                    {formatRatioCompact(promoBase)}x
                  </span>
                  <PromoTag />
                </span>
              }
            />
          ) : null}
          {log.model_name ? (
            <DetailRow label={t('模型')} mono value={log.model_name} />
          ) : null}
          {showIp ? (
            <DetailRow
              label={t('客户端 IP')}
              mono
              value={
                <span className='ul-dm-inline'>
                  <Globe size={12} color='#f59e0b' />
                  <span>{mask(log.ip)}</span>
                  {sensitiveVisible ? renderCopyBtn('ip', log.ip) : null}
                </span>
              }
            />
          ) : null}
          {isTimingType && Number(log.use_time || 0) > 0 ? (
            <DetailRow
              label={t('响应耗时')}
              mono
              value={
                <span className='ul-dm-inline'>
                  <span style={{ color: timeColor, fontWeight: 600 }}>
                    {formatUseTime(log.use_time)}
                  </span>
                  {frtSec != null ? (
                    <span style={{ color: frtColor }}>
                      (FRT: {formatUseTime(frtSec)})
                    </span>
                  ) : null}
                </span>
              }
            />
          ) : null}
          {isTimingType && tps != null ? (
            <DetailRow
              label={t('生成速度')}
              mono
              value={`${tps.toFixed(1)} tokens/s (${completionTokens.toLocaleString()} / ${formatUseTime(log.use_time)})`}
            />
          ) : null}
          {other?.request_path && !showConversion ? (
            <DetailRow label={t('请求路径')} mono value={other.request_path} />
          ) : null}
          {other?.reasoning_effort ? (
            <DetailRow
              label={t('推理级别')}
              value={
                <span className='ul-dm-inline'>
                  {renderReasoningEffortTag(other)}
                  <span className='ul-dm-muted'>{other.reasoning_effort}</span>
                </span>
              }
            />
          ) : null}
        </div>

        {/* 2. 请求转换（管理员） */}
        {showConversion ? (
          <DetailSection
            icon={<Route size={13} />}
            label={t('请求转换')}
            action={renderCopyBtn('conv', conversionLabel)}
          >
            {other?.request_path ? (
              <DetailRow label={t('请求路径')} mono value={other.request_path} />
            ) : null}
            <DetailRow label={t('协议转换')} value={conversionLabel} />
          </DetailSection>
        ) : null}

        {/* 3. 模型映射 */}
        {other?.is_model_mapped && other?.upstream_model_name ? (
          <DetailSection label={t('模型映射')}>
            <DetailRow label={t('请求并计费模型')} mono value={log.model_name} />
            <DetailRow
              label={t('实际模型')}
              mono
              value={other.upstream_model_name}
            />
          </DetailSection>
        ) : null}

        {/* 4. 拦截原因 / 违规扣费（危险区） */}
        {isAdminUser && rejectReason ? (
          <DetailSection
            icon={<AlertTriangle size={13} />}
            label={t('拦截原因')}
            variant='danger'
          >
            <div className='ul-dm-pre'>{rejectReason}</div>
          </DetailSection>
        ) : null}

        {isViolation && other ? (
          <DetailSection
            icon={<AlertTriangle size={13} />}
            label={t('违规扣费')}
            variant='danger'
          >
            {other.violation_fee_code ? (
              <DetailRow
                label={t('违规代码')}
                mono
                value={other.violation_fee_code}
              />
            ) : null}
            <DetailRow
              label={t('扣费金额')}
              mono
              value={renderQuota(other.fee_quota ?? log.quota, 6)}
            />
          </DetailSection>
        ) : null}

        {/* 5. Token 与缓存明细 */}
        {isDisplayable && (promptTokens > 0 || completionTokens > 0) ? (
          <DetailSection label={t('Token 明细')}>
            <DetailRow
              label={t('输入 / 输出')}
              mono
              value={`${promptTokens.toLocaleString()} / ${completionTokens.toLocaleString()}`}
            />
            {cacheRead > 0 ? (
              <DetailRow
                label={t('缓存读取')}
                mono
                value={cacheRead.toLocaleString()}
              />
            ) : null}
            {cacheWrite > 0 ? (
              <DetailRow
                label={t('缓存创建')}
                mono
                value={cacheWrite.toLocaleString()}
              />
            ) : null}
            {hitRate != null ? (
              <DetailRow
                label={t('缓存命中率')}
                value={
                  <span className='ul-cache-hit-badge'>
                    {hitRate.toFixed(1)}%
                  </span>
                }
              />
            ) : null}
            {other?.ws || other?.audio ? (
              <>
                {other.audio_input > 0 ? (
                  <DetailRow
                    label={t('语音输入')}
                    mono
                    value={other.audio_input}
                  />
                ) : null}
                {other.audio_output > 0 ? (
                  <DetailRow
                    label={t('语音输出')}
                    mono
                    value={other.audio_output}
                  />
                ) : null}
                {other.text_input > 0 ? (
                  <DetailRow
                    label={t('文字输入')}
                    mono
                    value={other.text_input}
                  />
                ) : null}
                {other.text_output > 0 ? (
                  <DetailRow
                    label={t('文字输出')}
                    mono
                    value={other.text_output}
                  />
                ) : null}
              </>
            ) : null}
          </DetailSection>
        ) : null}

        {/* 6. 计费明细 */}
        {isConsume && !isViolation ? (
          <DetailSection label={t('计费明细')}>
            <DetailRow
              label={t('费用总额')}
              mono
              value={
                <span className='ul-dm-inline'>
                  <strong>{renderQuota(log.quota, 6)}</strong>
                  {isSubscription ? (
                    <span
                      className='ul-dm-type-pill'
                      style={{
                        color: '#059669',
                        background: 'rgba(16, 185, 129, 0.12)',
                      }}
                    >
                      {t('订阅抵扣')}
                    </span>
                  ) : null}
                </span>
              }
            />
            {isAdminUser ? (
              <DetailRow
                label={t('计费模式')}
                value={
                  adminInfo?.local_count_tokens ? t('本地计费') : t('上游返回')
                }
              />
            ) : null}
            {billingLogSummary ? (
              <DetailRow label={t('费率摘要')} value={billingLogSummary} />
            ) : null}
            {billingFormula ? (
              <div className='ul-dm-formula'>{billingFormula}</div>
            ) : null}
          </DetailSection>
        ) : null}

        {/* 7. 订阅结算（仅存在具体结算字段时显示） */}
        {hasSubscriptionDetails ? (
          <DetailSection label={t('订阅结算')}>
            {other.subscription_plan_id ? (
              <DetailRow
                label={t('订阅套餐')}
                value={`#${other.subscription_plan_id} ${other.subscription_plan_title || ''}`.trim()}
              />
            ) : null}
            {other.subscription_id ? (
              <DetailRow
                label={t('订阅实例')}
                mono
                value={`#${other.subscription_id}`}
              />
            ) : null}
            {other.subscription_pre_consumed != null ||
            other.subscription_post_delta != null ||
            other.subscription_consumed != null ? (
              <>
                <DetailRow
                  label={t('预扣')}
                  mono
                  value={`${subscriptionPre} ${t('额度')}`}
                />
                <DetailRow
                  label={t('结算差额')}
                  mono
                  value={`${subscriptionDelta > 0 ? '+' : ''}${subscriptionDelta} ${t('额度')}`}
                />
                <DetailRow
                  label={t('最终抵扣')}
                  mono
                  value={`${subscriptionFinal} ${t('额度')}`}
                />
              </>
            ) : null}
            {other.subscription_remain != null ? (
              <DetailRow
                label={t('订阅剩余')}
                mono
                value={`${other.subscription_remain}${other.subscription_total != null ? ` / ${other.subscription_total}` : ''}`}
              />
            ) : null}
          </DetailSection>
        ) : null}

        {/* 8. 退款详情 */}
        {isRefund && (other?.task_id || other?.reason) ? (
          <DetailSection label={t('退款详情')}>
            {other?.task_id ? (
              <DetailRow label={t('任务 ID')} mono value={other.task_id} />
            ) : null}
            {other?.reason ? (
              <DetailRow label={t('失败原因')} value={other.reason} />
            ) : null}
          </DetailSection>
        ) : null}

        {/* 9. 流状态异常 */}
        {showStreamError ? (
          <DetailSection
            icon={<AlertTriangle size={13} />}
            label={t('流状态异常')}
            variant='danger'
          >
            <DetailRow
              label={t('结束原因')}
              mono
              value={other.stream_status.end_reason || 'unknown'}
            />
            {(other.stream_status.error_count || 0) > 0 ? (
              <DetailRow
                label={t('软错误数')}
                mono
                value={String(other.stream_status.error_count)}
              />
            ) : null}
            {other.stream_status.end_error ? (
              <DetailRow
                label={t('结束错误')}
                value={other.stream_status.end_error}
              />
            ) : null}
            {Array.isArray(other.stream_status.errors) &&
            other.stream_status.errors.length > 0 ? (
              <pre className='ul-dm-pre'>
                {other.stream_status.errors.join('\n')}
              </pre>
            ) : null}
          </DetailSection>
        ) : null}

        {/* 10. 参数覆盖 */}
        {Array.isArray(other?.po) && other.po.length > 0 ? (
          <DetailSection
            icon={<Settings2 size={13} />}
            label={`${t('参数覆盖')} (${other.po.length})`}
          >
            <ParamOverrideEntry
              count={other.po.length}
              t={t}
              onOpen={(e) => {
                e.stopPropagation();
                openParamOverrideModal?.(log, other);
              }}
            />
          </DetailSection>
        ) : null}

        {/* 11. 充值 / 管理审计（管理员） */}
        {hasTopupAuditDetails ? (
          <DetailSection icon={<ShieldCheck size={13} />} label={t('充值审计')}>
            {adminInfo.payment_method ? (
              <DetailRow
                label={t('订单支付方式')}
                mono
                value={adminInfo.payment_method}
              />
            ) : null}
            {adminInfo.callback_payment_method ? (
              <DetailRow
                label={t('回调支付方式')}
                mono
                value={adminInfo.callback_payment_method}
              />
            ) : null}
            {adminInfo.caller_ip ? (
              <DetailRow
                label={t('回调调用者IP')}
                mono
                value={mask(adminInfo.caller_ip)}
              />
            ) : null}
            {adminInfo.server_ip ? (
              <DetailRow
                label={t('服务器 IP')}
                mono
                value={adminInfo.server_ip}
              />
            ) : null}
            {adminInfo.node_name ? (
              <DetailRow label={t('节点名称')} value={adminInfo.node_name} />
            ) : null}
            {adminInfo.version ? (
              <DetailRow label={t('系统版本')} mono value={adminInfo.version} />
            ) : null}
          </DetailSection>
        ) : null}
        {topupAuditMissing ? (
          <DetailSection icon={<ShieldCheck size={13} />} label={t('充值审计')}>
            <div
              className='ul-dm-pre'
              style={{ color: 'var(--semi-color-warning)' }}
            >
              {t(
                '该条历史记录缺少审计字段。当前版本已支持记录服务器 IP、回调 IP、支付方式与系统版本等审计信息；这些字段仅会写入后续新产生的记录，历史记录无法自动补齐。',
              )}
            </div>
          </DetailSection>
        ) : null}

        {isAdminUser && isManage && hasOperator ? (
          <DetailSection icon={<ShieldCheck size={13} />} label={t('操作审计')}>
            <DetailRow
              label={t('操作管理员')}
              mono
              value={operatorText}
            />
          </DetailSection>
        ) : null}

        {/* 12. 原始日志内容 */}
        {log.content ? (
          <DetailSection
            label={t('详情内容')}
            action={renderCopyBtn('content', log.content)}
          >
            <div className='ul-dm-pre'>{log.content}</div>
          </DetailSection>
        ) : null}
      </div>
    </Modal>
  );
};

export default LogDetailsModal;
