/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/

import React, { useState } from 'react';
import { Form, Skeleton, Tooltip } from '@douyinfe/semi-ui';
import {
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Eye,
  EyeOff,
  RotateCcw,
} from 'lucide-react';
import { DATE_RANGE_PRESETS } from '../../../constants/console.constants';
import { renderQuota, showSuccess } from '../../../helpers';
import { useMinimumLoadingTime } from '../../../hooks/common/useMinimumLoadingTime';
import {
  calcTokensPerSecond,
  formatUseTime,
} from './components/TimingMetricsCells';

const escapeCsv = (val) => {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const LogsFilters = ({
  formInitValues,
  setFormApi,
  refresh,
  setShowColumnSelector,
  formApi,
  setLogType,
  loading,
  isAdminUser,
  stat,
  loadingStat,
  showStat,
  logs,
  sensitiveVisible = true,
  setSensitiveVisible,
  t,
}) => {
  // 如果通过 URL 预填了 username，默认展开高级筛选方便看到筛选条件
  const [expanded, setExpanded] = useState(Boolean(formInitValues?.username));
  const showSkeleton = useMinimumLoadingTime(loadingStat);
  const needSkeleton = !showStat || showSkeleton;

  const subQuota = Number(stat.subscription_quota || 0);
  const walletQuota = Number(stat.wallet_quota || 0);
  const untagged = Math.max(0, Number(stat.quota || 0) - subQuota - walletQuota);

  const handleExportCsv = () => {
    if (!Array.isArray(logs) || logs.length === 0) return;
    const headers = [
      t('时间'),
      ...(isAdminUser ? [t('渠道'), t('用户')] : []),
      t('令牌'),
      t('分组'),
      t('模型'),
      t('流'),
      t('速度(t/s)'),
      t('输入'),
      t('输出'),
      t('耗时'),
      t('IP'),
    ];
    const csvRows = [headers.map(escapeCsv).join(',')];
    logs.forEach((log) => {
      const tps = calcTokensPerSecond(log.use_time, log.completion_tokens);
      const row = [
        log.timestamp2string || '',
        ...(isAdminUser ? [log.channel || '', log.username || ''] : []),
        log.token_name || '',
        log.group || '',
        log.model_name || '',
        log.is_stream ? t('流') : t('非流'),
        tps != null ? tps.toFixed(1) : '',
        log.prompt_tokens || 0,
        log.completion_tokens || 0,
        log.use_time > 0 ? formatUseTime(log.use_time) : '',
        log.ip || '',
      ];
      csvRows.push(row.map(escapeCsv).join(','));
    });
    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `usage-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showSuccess(t('已导出当前页日志'));
  };

  return (
    <Form
      initValues={formInitValues}
      getFormApi={(api) => setFormApi(api)}
      onSubmit={refresh}
      allowEmpty={true}
      autoComplete='off'
      layout='vertical'
      trigger='change'
      stopValidateWithError={false}
    >
      {/* Row 1: 极简单行筛选栏 + 展开折叠 */}
      <div className='ul-filters-wrap'>
        <div className='ul-filter-row'>
          <Form.DatePicker
            field='dateRange'
            className='w-full'
            type='dateTimeRange'
            placeholder={[t('开始时间'), t('结束时间')]}
            showClear
            pure
            size='small'
            presets={DATE_RANGE_PRESETS.map((preset) => ({
              text: t(preset.text),
              start: preset.start(),
              end: preset.end(),
            }))}
          />

          <Form.Input
            field='model_name'
            placeholder={t('模型名称')}
            showClear
            pure
            size='small'
          />

          <Form.Input
            field='group'
            placeholder={t('分组')}
            showClear
            pure
            size='small'
          />

          <Form.Select
            field='logType'
            placeholder={t('所有类型')}
            className='w-full'
            showClear
            pure
            size='small'
            onChange={() => {
              setTimeout(() => {
                refresh();
              }, 0);
            }}
          >
            <Form.Select.Option value='0'>{t('所有类型')}</Form.Select.Option>
            <Form.Select.Option value='2'>{t('消耗')}</Form.Select.Option>
            <Form.Select.Option value='1'>{t('充值')}</Form.Select.Option>
            <Form.Select.Option value='5'>{t('错误')}</Form.Select.Option>
            <Form.Select.Option value='6'>{t('退款')}</Form.Select.Option>
            <Form.Select.Option value='3'>{t('管理')}</Form.Select.Option>
            <Form.Select.Option value='4'>{t('系统')}</Form.Select.Option>
            <Form.Select.Option value='7'>{t('邀请返利')}</Form.Select.Option>
            <Form.Select.Option value='9'>{t('登录')}</Form.Select.Option>
          </Form.Select>

          <button
            type='button'
            className='ul-expand-btn'
            onClick={() => setExpanded((v) => !v)}
          >
            <span>{expanded ? t('收起') : t('展开')}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {/* 展开后的次级筛选条件 */}
        {expanded && (
          <div className='ul-filter-extra'>
            <Form.Input
              field='token_name'
              placeholder={t('令牌名称')}
              showClear
              pure
              size='small'
            />
            <Form.Input
              field='request_id'
              placeholder={t('Request ID')}
              showClear
              pure
              size='small'
            />
            {isAdminUser && (
              <>
                <Form.Input
                  field='channel'
                  placeholder={t('渠道 ID')}
                  showClear
                  pure
                  size='small'
                />
                <Form.Input
                  field='username'
                  placeholder={t('用户名称')}
                  showClear
                  pure
                  size='small'
                />
              </>
            )}
          </div>
        )}
      </div>

      {/* Row 2: 左竖线轻量统计条 + 右侧动作栏（隐私眼睛 / 重置 / 天蓝搜索 / 导出 / 列设置） */}
      <div className='ul-bar'>
        <Skeleton
          loading={needSkeleton}
          active
          placeholder={
            <div className='ul-metrics'>
              <Skeleton.Title style={{ width: 96, height: 18, borderRadius: 4 }} />
              <Skeleton.Title style={{ width: 64, height: 18, borderRadius: 4 }} />
              <Skeleton.Title style={{ width: 88, height: 18, borderRadius: 4 }} />
            </div>
          }
        >
          <div className='ul-metrics'>
            <span className='ul-metric'>
              <span className='ul-metric-bar is-blue' />
              <span className='ul-metric-label'>{t('用量')}</span>
              <span className='ul-metric-val'>
                {sensitiveVisible ? renderQuota(stat.quota) : '••••'}
              </span>
            </span>
            {subQuota > 0 && (
              <span className='ul-metric'>
                <span className='ul-metric-bar is-violet' />
                <span className='ul-metric-label'>{t('订阅')}</span>
                <span className='ul-metric-val'>
                  {sensitiveVisible ? renderQuota(subQuota) : '••••'}
                </span>
              </span>
            )}
            {walletQuota > 0 && (
              <span className='ul-metric'>
                <span className='ul-metric-bar is-cyan' />
                <span className='ul-metric-label'>{t('钱包')}</span>
                <span className='ul-metric-val'>
                  {sensitiveVisible ? renderQuota(walletQuota) : '••••'}
                </span>
              </span>
            )}
            {untagged > 0 && (subQuota > 0 || walletQuota > 0) && (
              <Tooltip
                content={t('这部分日志产生于订阅计费上线前，未记录计费来源')}
              >
                <span className='ul-metric'>
                  <span className='ul-metric-bar is-slate' />
                  <span className='ul-metric-label'>{t('未标记')}</span>
                  <span className='ul-metric-val'>
                    {sensitiveVisible ? renderQuota(untagged) : '••••'}
                  </span>
                </span>
              </Tooltip>
            )}
            <span className='ul-metric'>
              <span className='ul-metric-bar is-rose' />
              <span className='ul-metric-label'>RPM</span>
              <span className='ul-metric-val'>{stat.rpm ?? 0}</span>
            </span>
            <span className='ul-metric'>
              <span className='ul-metric-bar is-sky' />
              <span className='ul-metric-label'>TPM</span>
              <span className='ul-metric-val'>
                {Number(stat.tpm || 0).toLocaleString()}
              </span>
            </span>
          </div>
        </Skeleton>

        <div className='ul-actions'>
          {setSensitiveVisible && (
            <Tooltip
              content={sensitiveVisible ? t('隐藏敏感信息') : t('显示敏感信息')}
            >
              <button
                type='button'
                className='ul-btn icon-only'
                onClick={() => setSensitiveVisible((v) => !v)}
                aria-label={t('切换隐私显示')}
              >
                {sensitiveVisible ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
            </Tooltip>
          )}
          <button
            type='button'
            className='ul-btn'
            onClick={() => {
              if (formApi) {
                formApi.reset();
                setLogType(0);
                setTimeout(() => {
                  refresh();
                }, 80);
              }
            }}
          >
            <RotateCcw size={13} />
            <span>{t('重置')}</span>
          </button>
          <button type='submit' className='ul-btn primary' disabled={loading}>
            <span>{loading ? t('搜索中...') : t('搜索')}</span>
          </button>
          <button
            type='button'
            className='ul-btn'
            disabled={!logs || logs.length === 0}
            onClick={handleExportCsv}
          >
            <Download size={13} />
            <span>{t('导出')}</span>
          </button>
          <button
            type='button'
            className='ul-btn'
            onClick={() => setShowColumnSelector(true)}
          >
            <Columns3 size={13} />
            <span>{t('列设置')}</span>
          </button>
        </div>
      </div>
    </Form>
  );
};

export default LogsFilters;
