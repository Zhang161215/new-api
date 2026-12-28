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

import { useState, useEffect, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@douyinfe/semi-ui';
import { StatusContext } from '../../context/Status';
import {
  API,
  getTodayStartTimestamp,
  isAdmin,
  showError,
  showSuccess,
  showWarning,
  timestamp2string,
  renderQuota,
  renderNumber,
  getLogOther,
  copy,
  renderClaudeLogContent,
  renderLogContent,
  renderAudioModelPrice,
  renderClaudeModelPrice,
  renderModelPrice,
  renderTieredModelPrice,
  renderTaskBillingProcess,
} from '../../helpers';
import { ITEMS_PER_PAGE } from '../../constants';
import { useTableCompactMode } from '../common/useTableCompactMode';
import ParamOverrideEntry from '../../components/table/usage-logs/components/ParamOverrideEntry';
import { renderReasoningEffortTag } from '../../components/table/usage-logs/ReasoningEffortTag';
import {
  calcTokensPerSecond,
  formatUseTime,
} from '../../components/table/usage-logs/components/TimingMetricsCells';

// 查询参数逐个编码：整串 encodeURI 不转义 & # +，用户名、令牌名、模型名里带这些字符时查询会被截断或变样
const withQuery = (path, params) =>
  `${path}?${new URLSearchParams(params).toString()}`;

// 本站：导出 CSV 用。令牌名、用户名、详情是用户自己填的，Excel / WPS 打开时会把
// = + - @ 开头的文字当公式执行（CSV 注入），文字单元格遇到这些开头先加 ' 再转义
const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;
const csvCell = (value) => {
  let s = value === undefined || value === null ? '' : String(value);
  if (typeof value === 'string' && CSV_FORMULA_PREFIX.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const LOG_TYPE_LABELS = {
  0: '未知',
  1: '充值',
  2: '消耗',
  3: '管理',
  4: '系统',
  5: '错误',
  6: '退款',
  7: '邀请返利',
  9: '登录',
};

export const useLogsData = () => {
  const { t } = useTranslation();

  // Define column keys for selection (aligned with new-api merged columns)
  const COLUMN_KEYS = {
    TIME: 'time',
    CHANNEL: 'channel',
    USERNAME: 'username',
    TOKEN: 'token',
    MODEL: 'model',
    STREAM: 'stream',
    TOKENS: 'tokens',
    COST: 'cost',
    USE_TIME: 'use_time',
    IP: 'ip',
    DETAILS: 'details',
  };

  // Basic state
  const [logs, setLogs] = useState([]);
  const [expandData, setExpandData] = useState({});
  const [showStat, setShowStat] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStat, setLoadingStat] = useState(false);
  const [activePage, setActivePage] = useState(1);
  const [logCount, setLogCount] = useState(0);
  const [pageSize, setPageSize] = useState(ITEMS_PER_PAGE);
  const [logType, setLogType] = useState(0);

  // User and admin
  const isAdminUser = isAdmin();
  // 本站：缓存命中率管理员始终可见；普通用户看后台「日志设置」开关，默认不显示
  const [statusState] = useContext(StatusContext);
  const showCacheHitRate =
    isAdminUser || statusState?.status?.log_show_cache_hit_rate === true;
  // 本站：普通用户能否导出，跟后台「用户导出」开关走（后端同样会拦）
  const logExportAllowed =
    isAdminUser || statusState?.status?.log_export_enabled !== false;
  // Role-specific storage key (v2 for new-api merged column defaults)
  const STORAGE_KEY = isAdminUser
    ? 'logs-table-columns-admin-v2'
    : 'logs-table-columns-user-v2';
  const BILLING_DISPLAY_MODE_STORAGE_KEY = isAdminUser
    ? 'logs-billing-display-mode-admin'
    : 'logs-billing-display-mode-user';

  // Statistics state
  const [stat, setStat] = useState({
    quota: 0,
    // 按计费来源拆分的消耗，由 /api/log/stat 与 /api/log/self/stat 下发
    subscription_quota: 0,
    wallet_quota: 0,
    token: 0,
  });

  // Form state (support ?username= deep link from TicketUserContextPanel)
  const [formApi, setFormApi] = useState(null);
  const initialUsername =
    typeof window !== 'undefined' && isAdminUser
      ? new URLSearchParams(window.location.search).get('username') || ''
      : '';
  // 令牌页「查看调用记录」带过来的 ?token_name=：按这个令牌筛，时间放宽到近 7 天
  const initialTokenName =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token_name') || ''
      : '';
  let now = new Date();
  const defaultStartTimestamp = initialTokenName
    ? getTodayStartTimestamp() - 6 * 86400
    : getTodayStartTimestamp();
  const formInitValues = {
    username: initialUsername,
    token_name: initialTokenName,
    model_name: '',
    channel: '',
    group: undefined,
    request_id: '',
    dateRange: [
      timestamp2string(defaultStartTimestamp),
      timestamp2string(now.getTime() / 1000 + 3600),
    ],
    logType: '0',
  };

  // Get default column visibility based on user role
  const getDefaultColumnVisibility = () => {
    return {
      [COLUMN_KEYS.TIME]: true,
      [COLUMN_KEYS.CHANNEL]: isAdminUser,
      [COLUMN_KEYS.USERNAME]: isAdminUser,
      [COLUMN_KEYS.TOKEN]: true,
      [COLUMN_KEYS.MODEL]: true,
      [COLUMN_KEYS.STREAM]: true,
      [COLUMN_KEYS.TOKENS]: true,
      [COLUMN_KEYS.COST]: true,
      [COLUMN_KEYS.USE_TIME]: true,
      [COLUMN_KEYS.IP]: false,
      [COLUMN_KEYS.DETAILS]: true,
    };
  };

  const getInitialVisibleColumns = () => {
    const defaults = getDefaultColumnVisibility();
    const savedColumns = localStorage.getItem(STORAGE_KEY);

    if (!savedColumns) {
      return defaults;
    }

    try {
      const parsed = JSON.parse(savedColumns);
      const merged = { ...defaults };
      Object.keys(defaults).forEach((key) => {
        if (typeof parsed[key] === 'boolean') {
          merged[key] = parsed[key];
        }
      });

      if (!isAdminUser) {
        merged[COLUMN_KEYS.CHANNEL] = false;
        merged[COLUMN_KEYS.USERNAME] = false;
        // 本站：用户侧不显示 IP
        merged[COLUMN_KEYS.IP] = false;
      }

      return merged;
    } catch (e) {
      console.error('Failed to parse saved column preferences', e);
      return defaults;
    }
  };

  const getInitialBillingDisplayMode = () => {
    const savedMode = localStorage.getItem(BILLING_DISPLAY_MODE_STORAGE_KEY);
    if (savedMode === 'price' || savedMode === 'ratio') {
      return savedMode;
    }
    return localStorage.getItem('quota_display_type') === 'TOKENS'
      ? 'ratio'
      : 'price';
  };

  // Column visibility state
  const [visibleColumns, setVisibleColumns] = useState(getInitialVisibleColumns);
  const [showColumnSelector, setShowColumnSelector] = useState(false);
  const [billingDisplayMode, setBillingDisplayMode] = useState(
    getInitialBillingDisplayMode,
  );

  // Compact mode
  const [compactMode, setCompactMode] = useTableCompactMode('logs');

  // User info modal state
  const [showUserInfo, setShowUserInfoModal] = useState(false);
  const [userInfoData, setUserInfoData] = useState(null);

  // Channel affinity usage cache stats modal state (admin only)
  const [
    showChannelAffinityUsageCacheModal,
    setShowChannelAffinityUsageCacheModal,
  ] = useState(false);
  const [channelAffinityUsageCacheTarget, setChannelAffinityUsageCacheTarget] =
    useState(null);
  const [showParamOverrideModal, setShowParamOverrideModal] = useState(false);
  const [paramOverrideTarget, setParamOverrideTarget] = useState(null);

  // Initialize default column visibility
  const initDefaultColumns = () => {
    const defaults = getDefaultColumnVisibility();
    setVisibleColumns(defaults);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
  };

  // Handle column visibility change
  const handleColumnVisibilityChange = (columnKey, checked) => {
    const updatedColumns = { ...visibleColumns, [columnKey]: checked };
    setVisibleColumns(updatedColumns);
  };

  // Handle "Select All" checkbox
  const handleSelectAll = (checked) => {
    const allKeys = Object.keys(COLUMN_KEYS).map((key) => COLUMN_KEYS[key]);
    const updatedColumns = {};

    allKeys.forEach((key) => {
      if (
        (key === COLUMN_KEYS.CHANNEL ||
          key === COLUMN_KEYS.USERNAME ||
          key === COLUMN_KEYS.IP) &&
        !isAdminUser
      ) {
        updatedColumns[key] = false;
      } else {
        updatedColumns[key] = checked;
      }
    });

    setVisibleColumns(updatedColumns);
  };

  // Persist column settings to the role-specific STORAGE_KEY
  useEffect(() => {
    if (Object.keys(visibleColumns).length > 0) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(visibleColumns));
    }
  }, [visibleColumns]);

  useEffect(() => {
    localStorage.setItem(BILLING_DISPLAY_MODE_STORAGE_KEY, billingDisplayMode);
  }, [BILLING_DISPLAY_MODE_STORAGE_KEY, billingDisplayMode]);

  // 表单还没挂载时用链接里带过来的 ?username=（工单面板跳转），挂载后以表单为准
  const resolveFormUsername = (formValues) => {
    if (formValues.username !== undefined) return formValues.username;
    if (formApi) return '';
    return initialUsername;
  };

  // 获取表单值的辅助函数，确保所有值都是字符串
  const getFormValues = () => {
    const formValues = formApi ? formApi.getValues() : {};

    let start_timestamp = timestamp2string(
      formApi ? getTodayStartTimestamp() : defaultStartTimestamp,
    );
    let end_timestamp = timestamp2string(now.getTime() / 1000 + 3600);

    if (
      formValues.dateRange &&
      Array.isArray(formValues.dateRange) &&
      formValues.dateRange.length === 2
    ) {
      start_timestamp = formValues.dateRange[0];
      end_timestamp = formValues.dateRange[1];
    }

    return {
      username: resolveFormUsername(formValues),
      token_name:
        formValues.token_name !== undefined
          ? formValues.token_name || ''
          : formApi
            ? ''
            : initialTokenName,
      model_name: formValues.model_name || '',
      start_timestamp,
      end_timestamp,
      channel: formValues.channel || '',
      group: formValues.group || '',
      request_id: formValues.request_id || '',
      logType: formValues.logType ? parseInt(formValues.logType) : 0,
    };
  };

  // Statistics functions
  const getLogSelfStat = async () => {
    const {
      token_name,
      model_name,
      start_timestamp,
      end_timestamp,
      group,
      logType: formLogType,
    } = getFormValues();
    const currentLogType = formLogType !== undefined ? formLogType : logType;
    let localStartTimestamp = Date.parse(start_timestamp) / 1000;
    let localEndTimestamp = Date.parse(end_timestamp) / 1000;
    const url = withQuery('/api/log/self/stat', {
      type: currentLogType,
      token_name,
      model_name,
      start_timestamp: localStartTimestamp,
      end_timestamp: localEndTimestamp,
      group,
    });
    let res = await API.get(url);
    const { success, message, data } = res.data;
    if (success) {
      setStat(data);
    } else {
      showError(message);
    }
  };

  const getLogStat = async () => {
    const {
      username,
      token_name,
      model_name,
      start_timestamp,
      end_timestamp,
      channel,
      group,
      logType: formLogType,
    } = getFormValues();
    const currentLogType = formLogType !== undefined ? formLogType : logType;
    let localStartTimestamp = Date.parse(start_timestamp) / 1000;
    let localEndTimestamp = Date.parse(end_timestamp) / 1000;
    const url = withQuery('/api/log/stat', {
      type: currentLogType,
      username,
      token_name,
      model_name,
      start_timestamp: localStartTimestamp,
      end_timestamp: localEndTimestamp,
      channel,
      group,
    });
    let res = await API.get(url);
    const { success, message, data } = res.data;
    if (success) {
      setStat(data);
    } else {
      showError(message);
    }
  };

  const handleEyeClick = async () => {
    if (loadingStat) {
      return;
    }
    setLoadingStat(true);
    if (isAdminUser) {
      await getLogStat();
    } else {
      await getLogSelfStat();
    }
    setShowStat(true);
    setLoadingStat(false);
  };

  // User info function
  const showUserInfoFunc = async (userId) => {
    if (!isAdminUser) {
      return;
    }
    const res = await API.get(`/api/user/${userId}`);
    const { success, message, data } = res.data;
    if (success) {
      setUserInfoData(data);
      setShowUserInfoModal(true);
    } else {
      showError(message);
    }
  };

  const openChannelAffinityUsageCacheModal = (affinity) => {
    const a = affinity || {};
    setChannelAffinityUsageCacheTarget({
      rule_name: a.rule_name || a.reason || '',
      using_group: a.using_group || '',
      key_hint: a.key_hint || '',
      key_fp: a.key_fp || '',
    });
    setShowChannelAffinityUsageCacheModal(true);
  };

  const openParamOverrideModal = (log, other) => {
    const lines = Array.isArray(other?.po) ? other.po.filter(Boolean) : [];
    if (lines.length === 0) {
      return;
    }
    setParamOverrideTarget({
      lines,
      modelName: log?.model_name || '',
      requestId: log?.request_id || '',
      requestPath: other?.request_path || '',
    });
    setShowParamOverrideModal(true);
  };

  // Format logs data
  const setLogsFormat = (logs) => {
    const requestConversionDisplayValue = (conversionChain) => {
      const chain = Array.isArray(conversionChain)
        ? conversionChain.filter(Boolean)
        : [];
      if (chain.length <= 1) {
        return t('原生格式');
      }
      return `${chain.join(' -> ')}`;
    };

    let expandDatesLocal = {};
    for (let i = 0; i < logs.length; i++) {
      logs[i].timestamp2string = timestamp2string(logs[i].created_at);
      logs[i].key = logs[i].id;
      let other = getLogOther(logs[i].other);
      let expandDataLocal = [];

      if (isAdminUser && (logs[i].type === 0 || logs[i].type === 2 || logs[i].type === 6)) {
        expandDataLocal.push({
          key: t('渠道信息'),
          value: `${logs[i].channel} - ${logs[i].channel_name || '[未知]'}`,
        });
        const useChannel = other?.admin_info?.use_channel;
        if (Array.isArray(useChannel) && useChannel.length > 1) {
          expandDataLocal.push({
            key: t('重试渠道链'),
            value: useChannel.join(' → '),
          });
        }
      }
      if (
        logs[i].ip &&
        (logs[i].type === 2 ||
          logs[i].type === 5 ||
          (isAdminUser && logs[i].type === 1))
      ) {
        expandDataLocal.push({
          key: t('客户端 IP'),
          value: logs[i].ip,
        });
      }
      if (logs[i].request_id) {
        expandDataLocal.push({
          key: t('Request ID'),
          value: logs[i].request_id,
        });
      }
      if (other?.ws || other?.audio) {
        expandDataLocal.push({
          key: t('语音输入'),
          value: other.audio_input,
        });
        expandDataLocal.push({
          key: t('语音输出'),
          value: other.audio_output,
        });
        expandDataLocal.push({
          key: t('文字输入'),
          value: other.text_input,
        });
        expandDataLocal.push({
          key: t('文字输出'),
          value: other.text_output,
        });
      }
      if (other?.cache_tokens > 0) {
        expandDataLocal.push({
          key: t('缓存 Tokens'),
          value: other.cache_tokens,
        });
      }
      if (other?.cache_creation_tokens > 0) {
        expandDataLocal.push({
          key: t('缓存创建 Tokens'),
          value: other.cache_creation_tokens,
        });
      }
      if (logs[i].type === 2) {
        if (other?.billing_mode !== 'tiered_expr') {
          expandDataLocal.push({
            key: t('日志详情'),
            value: other?.claude
              ? renderClaudeLogContent({ ...other, displayMode: billingDisplayMode })
              : renderLogContent({ ...other, displayMode: billingDisplayMode }),
          });
        }
        if (logs[i]?.content) {
          expandDataLocal.push({
            key: t('其他详情'),
            value: logs[i].content,
          });
        }
        // 上游 rc.31 起拦截原因写在 admin_info 里（旧日志的顶层字段也会被后端挪进去），顶层只做兜底
        const rejectReason =
          other?.admin_info?.reject_reason || other?.reject_reason;
        if (isAdminUser && rejectReason) {
          expandDataLocal.push({
            key: t('拦截原因'),
            value: rejectReason,
          });
        }
      }
      if (logs[i].type === 2) {
        let modelMapped =
          other?.is_model_mapped &&
          other?.upstream_model_name &&
          other?.upstream_model_name !== '';
        if (modelMapped) {
          expandDataLocal.push({
            key: t('请求并计费模型'),
            value: logs[i].model_name,
          });
          expandDataLocal.push({
            key: t('实际模型'),
            value: other.upstream_model_name,
          });
        }

        const isViolationFeeLog =
          other?.violation_fee === true ||
          Boolean(other?.violation_fee_code) ||
          Boolean(other?.violation_fee_marker);

        let content = '';
        if (!isViolationFeeLog && other?.billing_mode !== 'tiered_expr') {
          const logOpts = {
            ...other,
            prompt_tokens: logs[i].prompt_tokens,
            completion_tokens: logs[i].completion_tokens,
            displayMode: billingDisplayMode,
          };
          const isTaskLog = other?.is_task === true || other?.task_id != null;
          if (isTaskLog && other?.model_price === -1) {
            content = renderTaskBillingProcess(other, logs[i].content);
          } else if (other?.ws || other?.audio) {
            content = renderAudioModelPrice(logOpts);
          } else if (other?.claude) {
            content = renderClaudeModelPrice(logOpts);
          } else {
            content = renderModelPrice(logOpts);
          }
          expandDataLocal.push({
            key: t('计费过程'),
            value: content,
          });
        }
        if (other?.reasoning_effort) {
          expandDataLocal.push({
            key: t('推理级别'),
            value: renderReasoningEffortTag(other) || other.reasoning_effort,
          });
        }
        if (other?.billing_mode === 'tiered_expr' && other?.expr_b64) {
          expandDataLocal.push({
            key: t('计费过程'),
            value: renderTieredModelPrice({
              ...other,
              prompt_tokens: logs[i].prompt_tokens,
              completion_tokens: logs[i].completion_tokens,
              displayMode: billingDisplayMode,
            }),
          });
        }
      }
      if (logs[i].type === 6) {
        if (other?.task_id) {
          expandDataLocal.push({
            key: t('任务ID'),
            value: other.task_id,
          });
        }
        if (other?.reason) {
          expandDataLocal.push({
            key: t('失败原因'),
            value: (
              <div style={{ maxWidth: 600, whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.6 }}>
                {other.reason}
              </div>
            ),
          });
        }
      }
      if (logs[i].type === 2 || logs[i].type === 5) {
        const tps = calcTokensPerSecond(
          logs[i].use_time,
          logs[i].completion_tokens,
        );
        if (tps != null) {
          const frtPart =
            logs[i].is_stream && other?.frt != null && Number(other.frt) > 0
              ? ` · ${t('首字')} ${formatUseTime(Number(other.frt) / 1000)}`
              : '';
          expandDataLocal.push({
            key: t('生成速度'),
            value: `${tps.toFixed(1)} tokens/s（${t('输出')} ${Number(logs[i].completion_tokens).toLocaleString()} tokens / ${t('耗时')} ${formatUseTime(logs[i].use_time)}${frtPart}）`,
          });
        }
      }
      if (other?.request_path) {
        expandDataLocal.push({
          key: t('请求路径'),
          value: other.request_path,
        });
      }
      if (isAdminUser && other?.stream_status) {
        const ss = other.stream_status;
        const isOk = ss.status === 'ok';
        const statusLabel = isOk ? '✓ ' + t('正常') : '✗ ' + t('异常');
        let streamValue = statusLabel + ' (' + (ss.end_reason || 'unknown') + ')';
        if (ss.error_count > 0) {
          streamValue += ` [${t('软错误')}: ${ss.error_count}]`;
        }
        if (ss.end_error) {
          streamValue += ` - ${ss.end_error}`;
        }
        expandDataLocal.push({
          key: t('流状态'),
          value: streamValue,
        });
        if (Array.isArray(ss.errors) && ss.errors.length > 0) {
          expandDataLocal.push({
            key: t('流错误详情'),
            value: (
              <div style={{ maxWidth: 600, whiteSpace: 'pre-line', wordBreak: 'break-word', lineHeight: 1.6 }}>
                {ss.errors.join('\n')}
              </div>
            ),
          });
        }
      }
      if (Array.isArray(other?.po) && other.po.length > 0) {
        expandDataLocal.push({
          key: t('参数覆盖'),
          value: (
            <ParamOverrideEntry
              count={other.po.length}
              t={t}
              onOpen={(event) => {
                event.stopPropagation();
                openParamOverrideModal(logs[i], other);
              }}
            />
          ),
        });
      }
      if (other?.billing_source === 'subscription') {
        const planId = other?.subscription_plan_id;
        const planTitle = other?.subscription_plan_title || '';
        const subscriptionId = other?.subscription_id;
        const unit = t('额度');
        const pre = other?.subscription_pre_consumed ?? 0;
        const postDelta = other?.subscription_post_delta ?? 0;
        const finalConsumed = other?.subscription_consumed ?? pre + postDelta;
        const remain = other?.subscription_remain;
        const total = other?.subscription_total;
        // Use multiple Description items to avoid an overlong single line.
        if (planId) {
          expandDataLocal.push({
            key: t('订阅套餐'),
            value: `#${planId} ${planTitle}`.trim(),
          });
        }
        if (subscriptionId) {
          expandDataLocal.push({
            key: t('订阅实例'),
            value: `#${subscriptionId}`,
          });
        }
        const settlementLines = [
          `${t('预扣')}：${pre} ${unit}`,
          `${t('结算差额')}：${postDelta > 0 ? '+' : ''}${postDelta} ${unit}`,
          `${t('最终抵扣')}：${finalConsumed} ${unit}`,
        ]
          .filter(Boolean)
          .join('\n');
        expandDataLocal.push({
          key: t('订阅结算'),
          value: (
            <div style={{ whiteSpace: 'pre-line' }}>{settlementLines}</div>
          ),
        });
        if (remain !== undefined && total !== undefined) {
          expandDataLocal.push({
            key: t('订阅剩余'),
            value: `${remain}/${total} ${unit}`,
          });
        }
        expandDataLocal.push({
          key: t('订阅说明'),
          value: t(
            'token 会按倍率换算成“额度/次数”，请求结束后再做差额结算（补扣/返还）。',
          ),
        });
      }
      if (isAdminUser && logs[i].type !== 6 && logs[i].type !== 1) {
        expandDataLocal.push({
          key: t('请求转换'),
          value: requestConversionDisplayValue(other?.request_conversion),
        });
      }
      if (isAdminUser && logs[i].type !== 6 && logs[i].type !== 1) {
        let localCountMode = '';
        if (other?.admin_info?.local_count_tokens) {
          localCountMode = t('本地计费');
        } else {
          localCountMode = t('上游返回');
        }
        expandDataLocal.push({
          key: t('计费模式'),
          value: localCountMode,
        });
      }
      if (isAdminUser && logs[i].type === 1) {
        const adminInfo = other?.admin_info;
        if (adminInfo) {
          if (adminInfo.payment_method) {
            expandDataLocal.push({
              key: t('订单支付方式'),
              value: adminInfo.payment_method,
            });
          }
          if (adminInfo.callback_payment_method) {
            expandDataLocal.push({
              key: t('回调支付方式'),
              value: adminInfo.callback_payment_method,
            });
          }
          if (adminInfo.caller_ip) {
            expandDataLocal.push({
              key: t('回调调用者IP'),
              value: adminInfo.caller_ip,
            });
          }
          if (adminInfo.server_ip) {
            expandDataLocal.push({
              key: t('服务器IP'),
              value: adminInfo.server_ip,
            });
          }
          if (adminInfo.node_name) {
            expandDataLocal.push({
              key: t('节点名称'),
              value: adminInfo.node_name,
            });
          }
          if (adminInfo.version) {
            expandDataLocal.push({
              key: t('系统版本'),
              value: adminInfo.version,
            });
          }
        } else {
          expandDataLocal.push({
            key: t('审计信息'),
            value: (
              <span style={{ color: 'var(--semi-color-warning)' }}>
                {t(
                  '该条历史记录缺少审计字段。当前版本已支持记录服务器 IP、回调 IP、支付方式与系统版本等审计信息；这些字段仅会写入后续新产生的记录，历史记录无法自动补齐。',
                )}
              </span>
            ),
          });
        }
      }
      if (isAdminUser && logs[i].type === 3 && other?.admin_info) {
        const adminInfo = other.admin_info;
        const hasUsername =
          adminInfo.admin_username !== undefined &&
          adminInfo.admin_username !== null &&
          adminInfo.admin_username !== '';
        const hasId =
          adminInfo.admin_id !== undefined &&
          adminInfo.admin_id !== null &&
          adminInfo.admin_id !== '';
        if (hasUsername || hasId) {
          let operatorValue = '';
          if (hasUsername && hasId) {
            operatorValue = `${adminInfo.admin_username} (ID: ${adminInfo.admin_id})`;
          } else if (hasUsername) {
            operatorValue = String(adminInfo.admin_username);
          } else {
            operatorValue = `ID: ${adminInfo.admin_id}`;
          }
          expandDataLocal.push({
            key: t('操作管理员'),
            value: operatorValue,
          });
        }
      }
      expandDatesLocal[logs[i].key] = expandDataLocal;
    }

    setExpandData(expandDatesLocal);
    setLogs(logs);
  };

  // Load logs function
  const loadLogs = async (startIdx, pageSize, customLogType = null) => {
    setLoading(true);

    let url = '';
    const {
      username,
      token_name,
      model_name,
      start_timestamp,
      end_timestamp,
      channel,
      group,
      request_id,
      logType: formLogType,
    } = getFormValues();

    const currentLogType =
      customLogType !== null
        ? customLogType
        : formLogType !== undefined
          ? formLogType
          : logType;

    let localStartTimestamp = Date.parse(start_timestamp) / 1000;
    let localEndTimestamp = Date.parse(end_timestamp) / 1000;
    if (isAdminUser) {
      url = withQuery('/api/log/', {
        p: startIdx,
        page_size: pageSize,
        type: currentLogType,
        username,
        token_name,
        model_name,
        start_timestamp: localStartTimestamp,
        end_timestamp: localEndTimestamp,
        channel,
        group,
        request_id,
      });
    } else {
      url = withQuery('/api/log/self/', {
        p: startIdx,
        page_size: pageSize,
        type: currentLogType,
        token_name,
        model_name,
        start_timestamp: localStartTimestamp,
        end_timestamp: localEndTimestamp,
        group,
        request_id,
      });
    }
    const res = await API.get(url);
    const { success, message, data } = res.data;
    if (success) {
      const newPageData = data.items;
      setActivePage(data.page);
      setPageSize(data.page_size);
      setLogCount(data.total);

      setLogsFormat(newPageData);
    } else {
      showError(message);
    }
    setLoading(false);
  };

  // 本站：按当前筛选条件导出全部日志（不只当前页）。走后端 /api/log(/self)/export：
  // 后端检查「用户导出」开关、最长时间范围，同一用户同时只能导出一份；返回一行一条 JSON，最后一行是结果
  const [exporting, setExporting] = useState(false);
  const exportLogs = async () => {
    if (exporting) return;
    const {
      username,
      token_name,
      model_name,
      start_timestamp,
      end_timestamp,
      channel,
      group,
      request_id,
      logType: formLogType,
    } = getFormValues();
    const toSeconds = (value) => {
      const ms = Date.parse(value);
      return Number.isFinite(ms) ? Math.floor(ms / 1000) : '';
    };
    const params = {
      type: formLogType !== undefined ? formLogType : logType,
      token_name,
      model_name,
      start_timestamp: toSeconds(start_timestamp),
      end_timestamp: toSeconds(end_timestamp),
      group,
      request_id,
      ...(isAdminUser ? { username, channel } : {}),
    };
    const url = withQuery(
      isAdminUser ? '/api/log/export' : '/api/log/self/export',
      params,
    );

    setExporting(true);
    try {
      const res = await API.get(url, {
        responseType: 'text',
        transformResponse: [(data) => data],
      });
      const rows = [];
      let result = null;
      String(res.data || '')
        .split('\n')
        .forEach((line) => {
          if (!line.trim()) return;
          let parsed;
          try {
            parsed = JSON.parse(line);
          } catch (e) {
            return;
          }
          // 日志对象没有 success 字段，带 success 的是最后一行结果
          if (parsed && typeof parsed.success === 'boolean') {
            result = parsed;
          } else if (parsed) {
            rows.push(parsed);
          }
        });
      if (!result || !result.success) {
        showError(result?.message || t('导出失败'));
        return;
      }
      if (rows.length === 0) {
        showWarning(t('没有可导出的日志'));
        return;
      }

      const headers = [
        t('时间'),
        t('类型'),
        ...(isAdminUser ? [t('用户')] : []),
        t('令牌'),
        t('分组'),
        t('特价'),
        t('模型'),
        t('流式'),
        t('输入'),
        t('输出'),
        t('缓存读取'),
        t('缓存创建'),
        t('费用'),
        t('耗时(秒)'),
        t('首字(秒)'),
        t('速度(t/s)'),
        ...(isAdminUser ? [t('渠道'), t('IP')] : []),
        'Request ID',
        t('详情'),
      ];
      const lines = [headers.map(csvCell).join(',')];
      rows.forEach((log) => {
        const other = getLogOther(log.other) || {};
        const cache5m = Number(other.cache_creation_tokens_5m || 0);
        const cache1h = Number(other.cache_creation_tokens_1h || 0);
        const cacheWrite =
          cache5m > 0 || cache1h > 0
            ? cache5m + cache1h
            : Number(other.cache_creation_tokens || 0);
        const tps = calcTokensPerSecond(log.use_time, log.completion_tokens);
        const frt =
          log.is_stream && Number(other.frt) > 0
            ? (Number(other.frt) / 1000).toFixed(2)
            : '';
        const row = [
          timestamp2string(log.created_at),
          t(LOG_TYPE_LABELS[log.type] || '未知'),
          ...(isAdminUser ? [log.username || ''] : []),
          log.token_name || '',
          log.group || '',
          Number(other.promo_base_ratio) > 0
            ? t('特价 {{ratio}}x，原价 {{base}}x', {
                ratio: other.group_ratio,
                base: other.promo_base_ratio,
              })
            : '',
          log.model_name || '',
          log.type === 2 || log.type === 5
            ? log.is_stream
              ? t('流')
              : t('非流')
            : '',
          Number(log.prompt_tokens || 0),
          Number(log.completion_tokens || 0),
          Number(other.cache_tokens || 0),
          cacheWrite,
          renderQuota(log.quota || 0, 6),
          Number(log.use_time || 0),
          frt,
          tps != null ? tps.toFixed(1) : '',
          ...(isAdminUser
            ? [
                log.channel
                  ? `${log.channel}${log.channel_name ? ` - ${log.channel_name}` : ''}`
                  : '',
                log.ip || '',
              ]
            : []),
          log.request_id || '',
          log.content || '',
        ];
        lines.push(row.map(csvCell).join(','));
      });

      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = timestamp2string(Date.now() / 1000)
        .replace(/[-: ]/g, '')
        .slice(0, 12);
      a.href = href;
      a.download = `usage-logs-${stamp}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      showSuccess(t('已导出 {{count}} 条日志', { count: rows.length }));
    } catch (e) {
      // 请求失败的提示已由 API 拦截器弹出
    } finally {
      setExporting(false);
    }
  };

  // Page handlers
  const handlePageChange = (page) => {
    setActivePage(page);
    loadLogs(page, pageSize).then((r) => {});
  };

  const handlePageSizeChange = async (size) => {
    localStorage.setItem('page-size', size + '');
    setPageSize(size);
    setActivePage(1);
    loadLogs(activePage, size)
      .then()
      .catch((reason) => {
        showError(reason);
      });
  };

  // Refresh function
  const refresh = async () => {
    setActivePage(1);
    handleEyeClick();
    await loadLogs(1, pageSize);
  };

  // Copy text function
  const copyText = async (e, text) => {
    e.stopPropagation();
    if (await copy(text)) {
      showSuccess('已复制：' + text);
    } else {
      Modal.error({ title: t('无法复制到剪贴板，请手动复制'), content: text });
    }
  };

  // Initialize data
  useEffect(() => {
    const localPageSize =
      parseInt(localStorage.getItem('page-size')) || ITEMS_PER_PAGE;
    setPageSize(localPageSize);
    loadLogs(activePage, localPageSize)
      .then()
      .catch((reason) => {
        showError(reason);
      });
  }, []);

  // Initialize statistics when formApi is available
  useEffect(() => {
    if (formApi) {
      handleEyeClick();
    }
  }, [formApi]);

  // Check if any record has expandable content
  const hasExpandableRows = () => {
    return logs.some(
      (log) => expandData[log.key] && expandData[log.key].length > 0,
    );
  };

  return {
    // Basic state
    logs,
    expandData,
    showStat,
    loading,
    loadingStat,
    activePage,
    logCount,
    pageSize,
    logType,
    stat,
    isAdminUser,

    // Form state
    formApi,
    setFormApi,
    formInitValues,
    getFormValues,

    // Column visibility
    visibleColumns,
    showColumnSelector,
    setShowColumnSelector,
    billingDisplayMode,
    setBillingDisplayMode,
    showCacheHitRate,
    logExportAllowed,
    exporting,
    exportLogs,
    handleColumnVisibilityChange,
    handleSelectAll,
    initDefaultColumns,
    COLUMN_KEYS,

    // Compact mode
    compactMode,
    setCompactMode,

    // User info modal
    showUserInfo,
    setShowUserInfoModal,
    userInfoData,
    showUserInfoFunc,

    // Channel affinity usage cache stats modal
    showChannelAffinityUsageCacheModal,
    setShowChannelAffinityUsageCacheModal,
    channelAffinityUsageCacheTarget,
    openChannelAffinityUsageCacheModal,
    showParamOverrideModal,
    setShowParamOverrideModal,
    paramOverrideTarget,

    // Functions
    loadLogs,
    handlePageChange,
    handlePageSizeChange,
    refresh,
    copyText,
    handleEyeClick,
    setLogsFormat,
    hasExpandableRows,
    setLogType,
    openParamOverrideModal,

    // Translation
    t,
  };
};
