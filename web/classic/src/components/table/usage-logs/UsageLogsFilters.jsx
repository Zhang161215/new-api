/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/

import React, { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Form, Skeleton, Tooltip } from '@douyinfe/semi-ui';
import {
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Eye,
  EyeOff,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { DATE_RANGE_PRESETS } from '../../../constants/console.constants';
import { API, renderQuota, timestamp2string } from '../../../helpers';
import { useMinimumLoadingTime } from '../../../hooks/common/useMinimumLoadingTime';
import { useIsMobile } from '../../../hooks/common/useIsMobile';
import { getUpstreamSemanticColor } from './UsageLogsColumnDefs';

const MOBILE_TIME_PRESETS = [
  {
    key: 'today',
    label: '今天',
    getRange: () => [dayjs().startOf('day'), dayjs().add(1, 'hour')],
  },
  {
    key: '24h',
    label: '近 24h',
    getRange: () => [dayjs().subtract(24, 'hour'), dayjs().add(1, 'hour')],
  },
  {
    key: '3d',
    label: '近 3 天',
    getRange: () => [dayjs().subtract(2, 'day').startOf('day'), dayjs().endOf('day')],
  },
  {
    key: '7d',
    label: '近 7 天',
    getRange: () => [dayjs().subtract(6, 'day').startOf('day'), dayjs().endOf('day')],
  },
];

function toDatetimeLocalValue(val) {
  if (!val) return '';
  const d = dayjs(val);
  return d.isValid() ? d.format('YYYY-MM-DDTHH:mm') : '';
}

function fromDatetimeLocalToTimestampString(val) {
  if (!val) return '';
  const d = dayjs(val);
  return d.isValid() ? timestamp2string(d.valueOf() / 1000) : '';
}

function countActiveFilters(values, isAdminUser) {
  if (!values) return 0;
  let count = 0;
  if (String(values.model_name || '').trim()) count += 1;
  if (String(values.group || '').trim()) count += 1;
  if (String(values.token_name || '').trim()) count += 1;
  if (String(values.request_id || '').trim()) count += 1;
  if (values.logType && String(values.logType) !== '0') count += 1;
  if (isAdminUser) {
    if (String(values.channel || '').trim()) count += 1;
    if (String(values.username || '').trim()) count += 1;
  }
  return count;
}

// 只列渠道里有的分组；普通用户再限于自己可用的分组
async function fetchGroupNames(isAdminUser) {
  const res = await API.get(
    isAdminUser ? '/api/group/' : '/api/user/self/groups',
    { params: { in_channel: true } },
  );
  if (!res?.data?.success || !res.data.data) return [];
  const names = Array.isArray(res.data.data)
    ? res.data.data
    : Object.keys(res.data.data);
  // auto 只是令牌上的选项，日志里记的是实际用到的分组
  return names
    .filter((name) => name && name !== 'auto')
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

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
  sensitiveVisible = true,
  setSensitiveVisible,
  compactMode,
  setCompactMode,
  logExportAllowed = true,
  exporting = false,
  exportLogs,
  t,
}) => {
  const isMobile = useIsMobile();
  // 如果通过 URL 预填了 username / token_name，默认展开高级筛选方便看到筛选条件
  const [expanded, setExpanded] = useState(
    Boolean(formInitValues?.username || formInitValues?.token_name),
  );
  // 从令牌页「查看调用记录」进来的默认看近 7 天
  const [activeTimePreset, setActiveTimePreset] = useState(
    formInitValues?.token_name ? '7d' : 'today',
  );
  const [customStart, setCustomStart] = useState(() =>
    toDatetimeLocalValue(formInitValues?.dateRange?.[0]),
  );
  const [customEnd, setCustomEnd] = useState(() =>
    toDatetimeLocalValue(formInitValues?.dateRange?.[1]),
  );
  const [activeFilterCount, setActiveFilterCount] = useState(() =>
    countActiveFilters(formInitValues, isAdminUser),
  );

  const [groupNames, setGroupNames] = useState([]);
  const [groupSearch, setGroupSearch] = useState('');
  useEffect(() => {
    let alive = true;
    fetchGroupNames(isAdminUser)
      .then((names) => alive && setGroupNames(names))
      .catch(() => {}); // 拿不到列表时仍可手动输入分组名
    return () => {
      alive = false;
    };
  }, [isAdminUser]);

  const showSkeleton = useMinimumLoadingTime(loadingStat);
  const needSkeleton = !showStat || showSkeleton;

  const subQuota = Number(stat.subscription_quota || 0);
  const walletQuota = Number(stat.wallet_quota || 0);
  const untagged = Math.max(0, Number(stat.quota || 0) - subQuota - walletQuota);

  const applyMobilePreset = (preset) => {
    const [startDay, endDay] = preset.getRange();
    const startStr = timestamp2string(startDay.valueOf() / 1000);
    const endStr = timestamp2string(endDay.valueOf() / 1000);
    setActiveTimePreset(preset.key);
    setCustomStart(startDay.format('YYYY-MM-DDTHH:mm'));
    setCustomEnd(endDay.format('YYYY-MM-DDTHH:mm'));
    if (formApi) {
      formApi.setValue('dateRange', [startStr, endStr]);
      setTimeout(() => {
        refresh();
      }, 0);
    }
  };

  const handleCustomTimeChange = (nextStart, nextEnd) => {
    setCustomStart(nextStart);
    setCustomEnd(nextEnd);
    const startStr = fromDatetimeLocalToTimestampString(nextStart);
    const endStr = fromDatetimeLocalToTimestampString(nextEnd);
    if (formApi && startStr && endStr) {
      formApi.setValue('dateRange', [startStr, endStr]);
    }
  };

  const handleReset = () => {
    if (!formApi) return;
    formApi.reset();
    [
      'username',
      'token_name',
      'model_name',
      'channel',
      'request_id',
    ].forEach((field) => {
      formApi.setValue(field, '');
    });
    // 下拉框要清成 undefined，空字符串会被当成选中了一项，占位文字不显示
    formApi.setValue('group', undefined);
    formApi.setValue('logType', '0');
    setLogType(0);
    setActiveFilterCount(0);
    if (isMobile) {
      const todayPreset = MOBILE_TIME_PRESETS[0];
      const [startDay, endDay] = todayPreset.getRange();
      const startStr = timestamp2string(startDay.valueOf() / 1000);
      const endStr = timestamp2string(endDay.valueOf() / 1000);
      setActiveTimePreset('today');
      setCustomStart(startDay.format('YYYY-MM-DDTHH:mm'));
      setCustomEnd(endDay.format('YYYY-MM-DDTHH:mm'));
      formApi.setValue('dateRange', [startStr, endStr]);
    }
    setTimeout(() => {
      refresh();
    }, 80);
  };

  const logTypeOptions = useMemo(
    () => [
      { value: '0', label: t('所有类型') },
      { value: '2', label: t('消耗') },
      { value: '1', label: t('充值') },
      ...(isAdminUser ? [{ value: '5', label: t('错误') }] : []),
      { value: '6', label: t('退款') },
      { value: '3', label: t('管理') },
      { value: '4', label: t('系统') },
      { value: '7', label: t('邀请返利') },
      { value: '9', label: t('登录') },
    ],
    [t, isAdminUser],
  );

  const groupOptions = useMemo(() => {
    const keyword = groupSearch.trim();
    const names = groupNames.filter((name) =>
      name.toLowerCase().includes(keyword.toLowerCase()),
    );
    if (keyword && !names.includes(keyword)) names.push(keyword);
    // 颜色和日志列表、渠道管理里的分组一致
    return names.map((name) => ({
      value: name,
      label: (
        <span
          className={`ul-group-name ul-color-${getUpstreamSemanticColor(name)}`}
          title={name}
        >
          {name}
        </span>
      ),
    }));
  }, [groupNames, groupSearch]);

  const groupSelect = (
    <Form.Select
      field='group'
      placeholder={t('分组')}
      className='w-full'
      showClear
      pure
      size='small'
      // 改名或删除过的分组不在列表里，输入旧名字也能查以前的日志
      // （Semi 的 allowCreate 不认异步加载的选项，这里自己过滤）
      filter
      remote
      onSearch={setGroupSearch}
      onDropdownVisibleChange={(visible) => !visible && setGroupSearch('')}
      dropdownClassName='ul-select-dropdown'
      maxHeight={460}
      optionList={groupOptions}
      onChange={() => {
        setTimeout(() => {
          refresh();
        }, 0);
      }}
    />
  );

  const metricsBlock = (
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
  );

  return (
    <Form
      initValues={formInitValues}
      getFormApi={(api) => setFormApi(api)}
      onSubmit={refresh}
      onValueChange={(values) => {
        setActiveFilterCount(countActiveFilters(values, isAdminUser));
      }}
      allowEmpty={true}
      autoComplete='off'
      layout='vertical'
      trigger='change'
      stopValidateWithError={false}
    >
      {isMobile ? (
        <div className='ul-m-head'>
          {/* Row 1: 快捷时间范围胶囊（规避 Semi 568px 双月弹窗在手机端溢出） */}
          <div className='ul-m-time-row'>
            {MOBILE_TIME_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type='button'
                className={`ul-m-pill${activeTimePreset === preset.key ? ' is-active' : ''}`}
                onClick={() => applyMobilePreset(preset)}
              >
                {t(preset.label)}
              </button>
            ))}
            <button
              type='button'
              className={`ul-m-pill${activeTimePreset === 'custom' ? ' is-active' : ''}`}
              onClick={() => setActiveTimePreset('custom')}
            >
              {t('自定义')}
            </button>
          </div>

          {activeTimePreset === 'custom' && (
            <div className='ul-m-custom-time'>
              <label className='ul-m-dt-field'>
                <span>{t('开始时间')}</span>
                <input
                  type='datetime-local'
                  value={customStart}
                  onChange={(e) =>
                    handleCustomTimeChange(e.target.value, customEnd)
                  }
                />
              </label>
              <label className='ul-m-dt-field'>
                <span>{t('结束时间')}</span>
                <input
                  type='datetime-local'
                  value={customEnd}
                  onChange={(e) =>
                    handleCustomTimeChange(customStart, e.target.value)
                  }
                />
              </label>
            </div>
          )}

          {/* Row 2: 单行操作栏（筛选抽屉开关 + 隐私 / 重置 / 导出 / 搜索） */}
          <div className='ul-m-toolbar'>
            <button
              type='button'
              className={`ul-m-filter-toggle${expanded || activeFilterCount > 0 ? ' is-active' : ''}`}
              onClick={() => setExpanded((v) => !v)}
            >
              <SlidersHorizontal size={13} />
              <span>{t('筛选')}</span>
              {activeFilterCount > 0 && (
                <span className='ul-m-filter-badge'>{activeFilterCount}</span>
              )}
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <div className='ul-m-toolbar-actions'>
              {setSensitiveVisible && (
                <button
                  type='button'
                  className='ul-btn icon-only'
                  onClick={() => setSensitiveVisible((v) => !v)}
                  aria-label={t('切换隐私显示')}
                >
                  {sensitiveVisible ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              )}
              <button
                type='button'
                className='ul-btn icon-only'
                onClick={handleReset}
                aria-label={t('重置')}
                title={t('重置')}
              >
                <RotateCcw size={14} />
              </button>
              {logExportAllowed && exportLogs ? (
                <button
                  type='button'
                  className='ul-btn icon-only'
                  disabled={exporting}
                  onClick={exportLogs}
                  aria-label={t('导出')}
                  title={t('按当前筛选条件导出全部日志')}
                >
                  <Download size={14} />
                </button>
              ) : null}
              <button
                type='submit'
                className='ul-btn primary'
                disabled={loading}
              >
                <span>{loading ? t('搜索中...') : t('搜索')}</span>
              </button>
            </div>
          </div>

          {/* 折叠式多条件筛选面板（始终挂载于 Form 中，收起不丢条件） */}
          <div
            className={`ul-m-filter-panel${expanded ? ' is-open' : ''}`}
            aria-hidden={!expanded}
          >
            <div className='ul-m-filter-grid'>
              <Form.Input
                field='model_name'
                placeholder={t('模型名称')}
                showClear
                pure
                size='small'
              />
              {groupSelect}
              <Form.Select
                field='logType'
                placeholder={t('所有类型')}
                dropdownClassName='ul-select-dropdown'
                maxHeight={460}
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
                {logTypeOptions.map((opt) => (
                  <Form.Select.Option key={opt.value} value={opt.value}>
                    {opt.label}
                  </Form.Select.Option>
                ))}
              </Form.Select>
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
                className={!isAdminUser ? 'ul-m-span-2' : undefined}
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
                    className='ul-m-span-2'
                  />
                </>
              )}
            </div>
          </div>

          {/* Row 3: 紧凑统计条 */}
          <div className='ul-m-metrics-bar'>{metricsBlock}</div>
        </div>
      ) : (
        <>
          {/* Row 1: 极简单行筛选栏 + 展开折叠 */}
          <div className='ul-filters-wrap'>
            <div className={`ul-filter-row${isAdminUser ? ' is-admin' : ''}`}>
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

              {groupSelect}

              {isAdminUser && (
                <Form.Input
                  field='channel'
                  placeholder={t('渠道 ID')}
                  showClear
                  pure
                  size='small'
                />
              )}

              <Form.Select
                field='logType'
                placeholder={t('所有类型')}
                dropdownClassName='ul-select-dropdown'
                maxHeight={460}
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
                {logTypeOptions.map((opt) => (
                  <Form.Select.Option key={opt.value} value={opt.value}>
                    {opt.label}
                  </Form.Select.Option>
                ))}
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
              <div className={`ul-filter-extra${isAdminUser ? ' is-admin' : ''}`}>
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
                  <Form.Input
                    field='username'
                    placeholder={t('用户名称')}
                    showClear
                    pure
                    size='small'
                  />
                )}
              </div>
            )}
          </div>

          {/* Row 2: 左竖线轻量统计条 + 右侧动作栏（隐私眼睛 / 重置 / 天蓝搜索 / 导出 / 列设置） */}
          <div className='ul-bar'>
            {metricsBlock}

            <div className='ul-actions'>
              {setSensitiveVisible && (
                <Tooltip
                  content={
                    sensitiveVisible ? t('隐藏敏感信息') : t('显示敏感信息')
                  }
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
              <button type='button' className='ul-btn' onClick={handleReset}>
                <RotateCcw size={13} />
                <span>{t('重置')}</span>
              </button>
              <button
                type='submit'
                className='ul-btn primary'
                disabled={loading}
              >
                <span>{loading ? t('搜索中...') : t('搜索')}</span>
              </button>
              {logExportAllowed && exportLogs ? (
                <Tooltip content={t('按当前筛选条件导出全部日志')}>
                  <button
                    type='button'
                    className='ul-btn'
                    disabled={exporting}
                    onClick={exportLogs}
                  >
                    <Download size={13} />
                    <span>{exporting ? t('导出中...') : t('导出')}</span>
                  </button>
                </Tooltip>
              ) : null}
              <button
                type='button'
                className='ul-btn'
                onClick={() => setShowColumnSelector(true)}
              >
                <Columns3 size={13} />
                <span>{t('列设置')}</span>
              </button>
              {/* 本站：改版时丢了紧凑模式开关，开过的人关不掉；手机端本来就不显示 */}
              {setCompactMode ? (
                <button
                  type='button'
                  className='ul-btn'
                  onClick={() => setCompactMode(!compactMode)}
                >
                  <span>{compactMode ? t('自适应列表') : t('紧凑列表')}</span>
                </button>
              ) : null}
            </div>
          </div>
        </>
      )}
    </Form>
  );
};

export default LogsFilters;
