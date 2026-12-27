/*
本站：邀请管理页（/console/invite）
参考新版控制台与极简卡片视觉：
- 顶部：简介 + 4 张淡彩统计卡（返利比例 / 已邀请用户 / 可领取返利 / 累计返利）
- 中间非对称双栏：
  - 左栏：专属邀请（默认码/链接一键复制 + 自定义邀请码管理）、返利规则胶囊、受邀用户列表
  - 右栏：领取邀请返利（支持输入金额或点「全部」一键转入平台余额）
- 底部通栏：邀请返利账单（内嵌历史表 + 状态筛选，不再藏在弹窗里）
*/

import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Input,
  Modal,
  Pagination,
  Table,
  Tag,
  Tooltip,
  Typography,
} from '@douyinfe/semi-ui';
import {
  Check,
  Clock,
  Coins,
  Copy,
  Database,
  Gift,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  API,
  copy,
  getQuotaPerUnit,
  isAdmin,
  isRoot,
  renderQuota,
  showError,
  showSuccess,
  timestamp2string,
} from '../../helpers';
import { UserContext } from '../../context/User';
import AffiliateRebatesTable from '../../components/table/affiliate-rebates/AffiliateRebatesTable';
import TierLadder from './TierLadder';
import TierSettings from './TierSettings';
import { buildSteps, formatPercent } from './tiers';
import './invite.css';

const { Text } = Typography;

const CODE_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;
const INVITEE_PAGE_SIZE = 8;
const HISTORY_PAGE_SIZE = 10;

const inviteLink = (code) =>
  `${window.location.origin}/register?aff=${encodeURIComponent(code)}`;

const HISTORY_STATUS_MAP = {
  pending: { color: 'orange', label: '待到账' },
  released: { color: 'green', label: '已到账' },
  revoked: { color: 'red', label: '已撤销' },
};

const Invite = () => {
  const { t } = useTranslation();
  const [userState, userDispatch] = useContext(UserContext);

  // 管理员多一个「全部邀请记录」标签（原侧边栏「邀请奖励管理」页面并到这里）；?tab=records 直达
  const adminView = isAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  // 「奖励规则」改的是全站设置，和系统设置一样只给超级管理员
  const rootView = isRoot();
  const tab = searchParams.get('tab');
  const view =
    (adminView && tab === 'records') || (rootView && tab === 'rules')
      ? tab
      : 'mine';
  // 切走后保留表格（筛选条件和页码不丢），第一次打开时才加载
  const [recordsMounted, setRecordsMounted] = useState(view === 'records');
  useEffect(() => {
    if (view === 'records') setRecordsMounted(true);
  }, [view]);
  const switchView = (key) => {
    if (key === view) return;
    setSearchParams(key === 'mine' ? {} : { tab: key }, {
      replace: true,
    });
  };

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState('');

  // 自定义邀请码
  const [showCustomCodes, setShowCustomCodes] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [creating, setCreating] = useState(false);

  // 右侧「领取邀请返利」
  const [claimInput, setClaimInput] = useState('');
  const [transferring, setTransferring] = useState(false);

  // 受邀用户
  const [invitees, setInvitees] = useState([]);
  const [inviteeTotal, setInviteeTotal] = useState(0);
  const [inviteePage, setInviteePage] = useState(1);
  const [inviteeLoading, setInviteeLoading] = useState(false);

  // 底部「邀请返利账单」
  const [historyItems, setHistoryItems] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilter, setHistoryFilter] = useState('all'); // 'all' | 'released' | 'pending' | 'revoked'

  const quotaPerUnit = getQuotaPerUnit() || 500000;

  const loadOverview = useCallback(async () => {
    try {
      const res = await API.get('/api/user/affiliate/overview');
      const { success, message, data } = res.data;
      if (success) setOverview(data);
      else showError(message);
    } catch {
      showError(t('加载失败'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadInvitees = useCallback(
    async (page) => {
      setInviteeLoading(true);
      try {
        const res = await API.get(
          `/api/user/affiliate/invitees?page=${page}&page_size=${INVITEE_PAGE_SIZE}`,
        );
        const { success, message, data } = res.data;
        if (success) {
          setInvitees(data.items || []);
          setInviteeTotal(data.total || 0);
        } else {
          showError(message);
        }
      } catch {
        showError(t('加载失败'));
      } finally {
        setInviteeLoading(false);
      }
    },
    [t],
  );

  const loadHistory = useCallback(
    async (page) => {
      setHistoryLoading(true);
      try {
        const res = await API.get(
          `/api/user/affiliate/history?page=${page}&page_size=${HISTORY_PAGE_SIZE}`,
        );
        const { success, message, data } = res.data;
        if (success) {
          setHistoryItems(data.items || []);
          setHistoryTotal(data.total || 0);
        } else {
          showError(message);
        }
      } catch {
        showError(t('加载失败'));
      } finally {
        setHistoryLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadInvitees(inviteePage);
  }, [loadInvitees, inviteePage]);

  useEffect(() => {
    loadHistory(historyPage);
  }, [loadHistory, historyPage]);

  const handleCopy = async (key, text) => {
    if (!text) return;
    if (await copy(text)) {
      setCopiedKey(key);
      showSuccess(t('已复制到剪贴板'));
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 1600);
    } else {
      showError(t('复制失败，请手动复制'));
    }
  };

  const codes = overview?.codes || [];
  const maxCodes = overview?.max_codes || 9;
  const defaultCode = overview?.default_code || {};
  const defaultLink = defaultCode.code ? inviteLink(defaultCode.code) : '';
  const percentText = formatPercent(overview?.percent);
  const affQuota = Number(overview?.aff_quota || 0);
  const pendingQuota = Number(overview?.aff_pending_quota || 0);
  const historyQuota = Number(overview?.aff_history_quota || 0);
  const transferEnabled = overview?.transfer_enabled !== false;
  // 领取门槛：邀请人累计消费满 claimMinUsed 才能领上线后新产生的奖励；旧版后端没有这些字段时按全部可领
  const claimMinUsed = Number(overview?.claim_min_used_quota || 0);
  const usedQuota = Number(overview?.used_quota || 0);
  const claimableQuota = Math.min(
    affQuota,
    Number(overview?.claimable_quota ?? affQuota),
  );
  const lockedQuota = Math.max(0, affQuota - claimableQuota);
  const claimThresholdMet = claimMinUsed <= 0 || usedQuota >= claimMinUsed;
  const affUsd = claimableQuota / quotaPerUnit;

  const createCode = async () => {
    const code = newCode.trim();
    if (!CODE_PATTERN.test(code)) {
      showError(t('邀请码需为 4~32 位字母、数字、下划线或连字符'));
      return;
    }
    setCreating(true);
    try {
      const res = await API.post('/api/user/affiliate/codes', { code });
      const { success, message } = res.data;
      if (success) {
        showSuccess(t('邀请码已创建'));
        setNewCode('');
        loadOverview();
      } else {
        showError(message);
      }
    } catch {
      showError(t('创建失败'));
    } finally {
      setCreating(false);
    }
  };

  const deleteCode = (item) => {
    Modal.confirm({
      title: t('删除邀请码「{{code}}」？', { code: item.code }),
      content: t(
        '删除后这个邀请码的链接立即失效，新用户无法再通过它注册；已邀请的用户和返利不受影响。',
      ),
      okButtonProps: { type: 'danger' },
      onOk: async () => {
        try {
          const res = await API.delete(`/api/user/affiliate/codes/${item.id}`);
          const { success, message } = res.data;
          if (success) {
            showSuccess(t('已删除'));
            loadOverview();
          } else {
            showError(message);
          }
        } catch {
          showError(t('删除失败'));
        }
      },
    });
  };

  const fillAllClaim = () => {
    if (claimableQuota <= 0) return;
    setClaimInput(affUsd.toFixed(4).replace(/\.?0+$/, ''));
  };

  const handleClaim = async () => {
    if (!transferEnabled || claimableQuota <= 0) return;
    const raw = claimInput.trim();
    const parsedUsd = raw ? Number.parseFloat(raw) : affUsd;
    if (!Number.isFinite(parsedUsd) || parsedUsd <= 0) {
      showError(t('请输入有效的领取金额'));
      return;
    }

    const wantQuota = Math.round(parsedUsd * quotaPerUnit);
    // 未填金额，或者接近全部金额时直接走一键全部转入，避免浮点误差与 1 美元门槛限制
    const isFullTransfer = !raw || wantQuota >= claimableQuota - 500;

    if (!isFullTransfer && wantQuota < quotaPerUnit) {
      showError(
        t('单次部分转入最低为 {{amount}}，或点「全部」一次性转入', {
          amount: renderQuota(quotaPerUnit),
        }),
      );
      return;
    }
    if (!isFullTransfer && wantQuota > claimableQuota) {
      showError(t('领取金额不能超过当前可领取返利'));
      return;
    }

    setTransferring(true);
    try {
      if (isFullTransfer) {
        const res = await API.post('/api/user/affiliate/transfer_all');
        const { success, message, data } = res.data;
        if (success) {
          const moved = Number(data?.quota || claimableQuota);
          showSuccess(
            t('已转入平台余额 {{amount}}', { amount: renderQuota(moved) }),
          );
          setClaimInput('');
          if (userState?.user) {
            userDispatch({
              type: 'login',
              payload: {
                ...userState.user,
                quota: (userState.user.quota || 0) + moved,
                aff_quota: Math.max(0, affQuota - moved),
              },
            });
          }
          loadOverview();
        } else {
          showError(message || t('转入失败'));
        }
      } else {
        const res = await API.post('/api/user/aff_transfer', {
          quota: wantQuota,
        });
        const { success, message } = res.data;
        if (success) {
          showSuccess(
            t('已转入平台余额 {{amount}}', { amount: renderQuota(wantQuota) }),
          );
          setClaimInput('');
          if (userState?.user) {
            userDispatch({
              type: 'login',
              payload: {
                ...userState.user,
                quota: (userState.user.quota || 0) + wantQuota,
                aff_quota: Math.max(0, affQuota - wantQuota),
              },
            });
          }
          loadOverview();
        } else {
          showError(message || t('转入失败'));
        }
      }
    } catch {
      showError(t('转入失败'));
    } finally {
      setTransferring(false);
    }
  };

  const tierSteps = useMemo(
    () =>
      overview?.tier?.enabled && !overview.percent_custom
        ? buildSteps(overview.base_percent, overview.tier.tiers)
        : [],
    [overview],
  );

  const rulePills = useMemo(() => {
    const list = [
      overview?.every_top_up
        ? t('每次充值返 {{p}}', { p: percentText })
        : t('首次充值返 {{p}}', { p: percentText }),
      overview?.delay_days > 0
        ? t('{{d}} 天后自动到账', { d: overview.delay_days })
        : t('充值即时到账'),
      t('仅钱包充值计返利'),
      t('订阅套餐不计返利'),
      claimMinUsed > 0
        ? t('累计消费满 {{min}} 后可转入余额', { min: renderQuota(claimMinUsed) })
        : t('可随时转入平台余额'),
    ];
    if (tierSteps.length > 1) {
      list.push(
        t('自己充值越多比例越高，最高 {{p}}', {
          p: formatPercent(tierSteps[tierSteps.length - 1].percent),
        }),
      );
    }
    if (overview?.min_threshold_usd > 0) {
      list.push(
        t('单笔满 ${{n}} 起返', { n: overview.min_threshold_usd }),
      );
    }
    if (overview?.same_ip_check) {
      list.push(t('同网络注册不计返利'));
    }
    return list;
  }, [overview, percentText, claimMinUsed, tierSteps, t]);

  const extraRuleLines = useMemo(
    () =>
      (overview?.extra_rules || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    [overview?.extra_rules],
  );

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'all') return historyItems;
    return historyItems.filter((item) => item.status === historyFilter);
  }, [historyItems, historyFilter]);

  const historyColumns = [
    {
      title: t('时间'),
      dataIndex: 'created_at',
      width: 165,
      render: (v) => (
        <span className='inv-mono inv-muted-text'>
          {v ? timestamp2string(v) : '-'}
        </span>
      ),
    },
    {
      title: t('受邀用户'),
      dataIndex: 'invitee_username',
      render: (v, r) => (
        <span className='inv-cell-strong'>{v || `#${r.invitee_id}`}</span>
      ),
    },
    {
      title: t('充值金额'),
      dataIndex: 'topup_money',
      render: (v) => <span className='inv-mono'>${Number(v || 0).toFixed(2)}</span>,
    },
    {
      title: t('返利金额'),
      dataIndex: 'rebate_money',
      render: (v, r) => (
        <span className='inv-mono inv-cell-strong'>
          +${Number(v || 0).toFixed(4).replace(/\.?0+$/, (m) => (m === '.' ? '' : m))}
          {r.rebate_percent > 0 && (
            <span className='inv-rate-tag'>{formatPercent(r.rebate_percent)}</span>
          )}
        </span>
      ),
    },
    {
      title: t('预计到账'),
      dataIndex: 'release_at',
      width: 165,
      render: (v) => (
        <span className='inv-mono inv-muted-text'>
          {v ? timestamp2string(v) : '-'}
        </span>
      ),
    },
    {
      title: t('实际到账'),
      dataIndex: 'released_at',
      width: 165,
      render: (v) => (
        <span className='inv-mono inv-muted-text'>
          {v ? timestamp2string(v) : '-'}
        </span>
      ),
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      width: 100,
      render: (v, r) => {
        if (v === 'revoked' && r.skip_reason) {
          return (
            <Tooltip content={r.revoke_reason || t('不符合返利条件')}>
              <Tag color='grey' size='small'>
                {t('不计返利')}
              </Tag>
            </Tooltip>
          );
        }
        const conf = HISTORY_STATUS_MAP[v] || { color: 'grey', label: v };
        const tag = (
          <Tag color={conf.color} size='small'>
            {t(conf.label)}
          </Tag>
        );
        return v === 'revoked' && r.revoke_reason ? (
          <Tooltip content={r.revoke_reason}>{tag}</Tooltip>
        ) : (
          tag
        );
      },
    },
  ];

  const statCards = [
    {
      key: 'percent',
      tone: 'warm',
      icon: <Gift size={14} />,
      label: t('返利比例'),
      value: percentText,
      sub: overview?.percent_custom
        ? t('你的专属比例')
        : t('当前账号生效比例'),
    },
    {
      key: 'invitees',
      tone: 'neutral',
      icon: <UserPlus size={14} />,
      label: t('已邀请用户'),
      value: String(overview?.invite_count || 0),
      sub: t('完成绑定的用户'),
    },
    {
      key: 'claimable',
      tone: 'sky',
      icon: <Clock size={14} />,
      label: t('可领取返利'),
      value: renderQuota(affQuota),
      sub:
        lockedQuota > 0
          ? t('{{amount}} 需累计消费满 {{min}} 后领取', {
              amount: renderQuota(lockedQuota),
              min: renderQuota(claimMinUsed),
            })
          : pendingQuota > 0
            ? t('另有 {{amount}} 待到账', { amount: renderQuota(pendingQuota) })
            : claimMinUsed > 0 && !claimThresholdMet
              ? t('累计消费满 {{min}} 后可转入余额', { min: renderQuota(claimMinUsed) })
              : t('可随时转入平台余额'),
    },
    {
      key: 'history',
      tone: 'amber',
      icon: <Coins size={14} />,
      label: t('累计返利'),
      value: renderQuota(historyQuota),
      sub: t('历史返利总额'),
    },
  ];

  const canClaim = transferEnabled && claimableQuota > 0;

  const mineView = (
    <>
      {/* 顶部简介栏 */}
      <div className='inv-topbar'>
        <p className='inv-intro'>
          {t('分享邀请链接给好友，好友充值后自动获得返利并可转入平台余额。')}
        </p>
        <Tooltip content={t('刷新数据')}>
          <Button
            size='small'
            theme='borderless'
            icon={<RefreshCw size={14} />}
            aria-label={t('刷新')}
            onClick={() => {
              loadOverview();
              loadInvitees(inviteePage);
              loadHistory(historyPage);
            }}
          >
            {t('刷新')}
          </Button>
        </Tooltip>
      </div>

      {overview && !overview.enabled && (
        <div className='inv-banner'>{t('邀请返利活动暂未开启')}</div>
      )}

      {/* 顶部 4 张淡彩 KPI 卡片 */}
      <section className='inv-kpi-grid'>
        {statCards.map((card) => (
          <div className={`inv-kpi-card tone-${card.tone}`} key={card.key}>
            <div className='inv-kpi-label'>
              {card.icon}
              <span>{card.label}</span>
            </div>
            <div className='inv-kpi-value inv-mono'>{card.value}</div>
            <div className='inv-kpi-sub'>{card.sub}</div>
          </div>
        ))}
      </section>

      {/* 主体非对称双栏：左（专属邀请 + 规则胶囊 + 受邀用户） / 右（领取邀请返利） */}
      <section className='inv-workspace'>
        <div className='inv-left-col'>
          {/* 卡片 1：专属邀请 */}
          <div className='inv-card'>
            <div className='inv-invite-head'>
              <div className='inv-invite-title-wrap'>
                <span className='inv-gift-badge' aria-hidden='true'>
                  <Gift size={16} />
                </span>
                <div>
                  <div className='inv-card-title'>{t('专属邀请')}</div>
                  <div className='inv-card-desc'>
                    {t('复制邀请码或注册链接给新用户。')}
                  </div>
                </div>
              </div>
              <button
                type='button'
                className='inv-link-toggle'
                onClick={() => setShowCustomCodes((v) => !v)}
              >
                {t('专属码管理')} ({codes.length}/{maxCodes})
              </button>
            </div>

            <div className='inv-field-group'>
              <label className='inv-field-label'>{t('邀请码')}</label>
              <div className='inv-copy-row'>
                <div className='inv-readonly-box inv-mono'>
                  {defaultCode.code || '-'}
                </div>
                <button
                  type='button'
                  className={`inv-icon-copy${copiedKey === 'code' ? ' is-copied' : ''}`}
                  onClick={() => handleCopy('code', defaultCode.code || '')}
                  title={t('复制邀请码')}
                  aria-label={t('复制邀请码')}
                >
                  {copiedKey === 'code' ? (
                    <Check size={15} />
                  ) : (
                    <Copy size={15} />
                  )}
                </button>
              </div>
            </div>

            <div className='inv-field-group'>
              <label className='inv-field-label'>{t('邀请链接')}</label>
              <div className='inv-copy-row'>
                <div className='inv-readonly-box inv-mono'>{defaultLink || '-'}</div>
                <button
                  type='button'
                  className={`inv-icon-copy${copiedKey === 'link' ? ' is-copied' : ''}`}
                  onClick={() => handleCopy('link', defaultLink)}
                  title={t('复制邀请链接')}
                  aria-label={t('复制邀请链接')}
                >
                  {copiedKey === 'link' ? (
                    <Check size={15} />
                  ) : (
                    <Copy size={15} />
                  )}
                </button>
              </div>
            </div>

            {/* 额外自定义邀请码区（有已创建码或点开管理时显示） */}
            {(showCustomCodes || codes.length > 0) && (
              <div className='inv-custom-codes'>
                <div className='inv-custom-head'>
                  <span>
                    {t('自定义专属邀请码')} · {codes.length} / {maxCodes}
                  </span>
                  <span className='inv-muted-text'>
                    {t('支持多渠道独立统计邀请人数与返利')}
                  </span>
                </div>
                {codes.length > 0 && (
                  <div className='inv-code-list'>
                    {codes.map((item) => (
                      <div className='inv-code-item' key={item.id}>
                        <span className='inv-code-tag inv-mono'>{item.code}</span>
                        <span className='inv-muted-text inv-mono'>
                          {t('邀请 {{n}} 人 · 返利 {{amount}}', {
                            n: item.invite_count || 0,
                            amount: renderQuota(item.rebate_quota || 0),
                          })}
                        </span>
                        <div className='inv-code-ops'>
                          <button
                            type='button'
                            className='inv-mini-btn'
                            onClick={() =>
                              handleCopy(`c-${item.id}`, inviteLink(item.code))
                            }
                          >
                            {copiedKey === `c-${item.id}` ? (
                              <Check size={12} />
                            ) : (
                              <Copy size={12} />
                            )}
                            <span>{t('复制链接')}</span>
                          </button>
                          <button
                            type='button'
                            className='inv-mini-btn danger'
                            onClick={() => deleteCode(item)}
                            title={t('删除')}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className='inv-create-row'>
                  <Input
                    value={newCode}
                    onChange={setNewCode}
                    maxLength={32}
                    placeholder={
                      codes.length >= maxCodes
                        ? t('已达上限，删除一个后才能继续创建')
                        : t('输入新邀请码（4~32 位字母/数字/_/-）')
                    }
                    disabled={codes.length >= maxCodes}
                    onEnterPress={createCode}
                  />
                  <Button
                    theme='light'
                    icon={<Plus size={14} />}
                    loading={creating}
                    disabled={codes.length >= maxCodes || !newCode.trim()}
                    onClick={createCode}
                  >
                    {t('创建')}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* 卡片 2：返利规则（清爽浅蓝胶囊） */}
          <div className='inv-card'>
            <div className='inv-card-title'>{t('返利规则说明')}</div>
            <div className='inv-rule-pills'>
              {rulePills.map((text) => (
                <span className='inv-rule-pill' key={text}>
                  {text}
                </span>
              ))}
            </div>
            <TierLadder
              tier={overview?.percent_custom ? null : overview?.tier}
              basePercent={overview?.base_percent}
            />
            {extraRuleLines.length > 0 && (
              <ul className='inv-extra-rules'>
                {extraRuleLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </div>

          {/* 卡片 3：受邀用户列表 */}
          <div className='inv-card'>
            <div className='inv-section-head'>
              <div className='inv-section-title-row'>
                <span className='inv-card-title'>{t('受邀用户')}</span>
                <span className='inv-muted-text'>
                  {t('共 {{n}} 条记录', { n: inviteeTotal })}
                </span>
              </div>
            </div>

            {inviteeLoading && invitees.length === 0 ? (
              <div className='inv-empty-box'>{t('加载中...')}</div>
            ) : invitees.length === 0 ? (
              <div className='inv-empty-box'>
                <Users size={20} className='inv-empty-icon' />
                <span>{t('暂无受邀用户，分享上方邀请链接即可开始获得返利')}</span>
              </div>
            ) : (
              <div className='inv-invitee-list'>
                {invitees.map((row, idx) => (
                  <div
                    className='inv-invitee-row'
                    key={`${row.username}-${row.register_time}-${idx}`}
                  >
                    <div className='inv-invitee-who'>
                      <span className='inv-invitee-name'>
                        {row.email || row.username || '-'}
                      </span>
                      {row.username && row.email ? (
                        <span className='inv-muted-text'>@{row.username}</span>
                      ) : null}
                      {row.invite_code ? (
                        <span className='inv-invitee-code inv-mono'>
                          {row.invite_code}
                        </span>
                      ) : null}
                    </div>
                    <span className='inv-invitee-time inv-mono'>
                      {row.register_time
                        ? `${t('注册')} ${timestamp2string(row.register_time)}`
                        : '-'}
                    </span>
                    <span className='inv-invitee-rebate inv-mono'>
                      {renderQuota(row.rebate_quota || 0)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {inviteeTotal > INVITEE_PAGE_SIZE && (
              <div className='inv-pager'>
                <Pagination
                  total={inviteeTotal}
                  pageSize={INVITEE_PAGE_SIZE}
                  currentPage={inviteePage}
                  onPageChange={setInviteePage}
                  size='small'
                />
              </div>
            )}
          </div>
        </div>

        {/* 右侧操作栏：领取邀请返利 */}
        <aside className='inv-right-col'>
          <div className='inv-card inv-claim-card'>
            <div className='inv-card-title'>{t('领取邀请返利')}</div>

            <div className='inv-claim-balance'>
              <div className='inv-muted-text'>{t('可领取返利')}</div>
              <div className='inv-claim-amount inv-mono'>
                {renderQuota(affQuota)}
              </div>
              {pendingQuota > 0 && (
                <div className='inv-pending-tip inv-mono'>
                  {t('待到账 {{amount}}', {
                    amount: renderQuota(pendingQuota),
                  })}
                  {overview?.delay_days > 0
                    ? ` · ${t('{{d}} 天后释放', { d: overview.delay_days })}`
                    : ''}
                </div>
              )}
            </div>

            <div className='inv-radio-option is-selected'>
              <span className='inv-radio-dot' aria-hidden='true' />
              <span>{t('转入平台余额')}</span>
            </div>

            <div className='inv-claim-field'>
              <label className='inv-field-label'>{t('领取金额 ($)')}</label>
              <div className='inv-claim-input-row'>
                <Input
                  value={claimInput}
                  onChange={setClaimInput}
                  placeholder={claimableQuota > 0 ? affUsd.toFixed(2) : '0.00'}
                  disabled={!canClaim}
                  onEnterPress={handleClaim}
                />
                <button
                  type='button'
                  className='inv-all-btn'
                  disabled={!canClaim}
                  onClick={fillAllClaim}
                >
                  {t('全部')}
                </button>
              </div>
            </div>

            <div className='inv-claim-hints'>
              <div>
                {t('本次最多可领取：')}{' '}
                <strong className='inv-mono'>{renderQuota(claimableQuota)}</strong>
              </div>
              {!transferEnabled ? (
                <div className='inv-warn-text'>
                  {t('邀请奖励划转暂未开放，需管理员确认合规声明。')}
                </div>
              ) : claimableQuota <= 0 ? (
                <div>{t('当前暂无可领取的已到账返利')}</div>
              ) : (
                <div>{t('转入后即时计入账户余额，可直接用于模型调用')}</div>
              )}
            </div>

            <button
              type='button'
              className='inv-claim-submit'
              disabled={!canClaim || transferring}
              onClick={handleClaim}
            >
              {transferring ? t('处理中...') : t('核对领取')}
            </button>
          </div>
        </aside>
      </section>

      {/* 底部通栏：邀请返利账单 */}
      <section className='inv-card inv-bill-card'>
        <div className='inv-bill-head'>
          <div className='inv-card-title'>{t('邀请返利账单')}</div>
          <div className='inv-bill-tabs' role='tablist'>
            {[
              { key: 'all', label: t('返利账本') },
              { key: 'released', label: t('已到账') },
              { key: 'pending', label: t('待到账') },
              { key: 'revoked', label: t('已撤销') },
            ].map((tab) => (
              <button
                key={tab.key}
                type='button'
                role='tab'
                aria-selected={historyFilter === tab.key}
                className={historyFilter === tab.key ? 'is-active' : ''}
                onClick={() => setHistoryFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <Table
          className='inv-bill-table'
          size='small'
          rowKey='id'
          columns={historyColumns}
          dataSource={filteredHistory}
          loading={historyLoading}
          empty={
            <div className='inv-empty-box is-tall'>
              <Database size={24} className='inv-empty-icon' />
              <span>{t('暂无返利记录')}</span>
            </div>
          }
          pagination={
            historyTotal > HISTORY_PAGE_SIZE
              ? {
                  currentPage: historyPage,
                  pageSize: HISTORY_PAGE_SIZE,
                  total: historyTotal,
                  onPageChange: setHistoryPage,
                }
              : false
          }
        />
      </section>
    </>
  );

  return (
    <div className='inv-page w-full mt-[60px] px-2'>
      {adminView && (
        <div className='inv-bill-tabs inv-view-tabs' role='tablist'>
          {[
            { key: 'mine', label: t('我的邀请') },
            { key: 'records', label: t('全部邀请记录') },
            ...(rootView ? [{ key: 'rules', label: t('奖励规则') }] : []),
          ].map((tab) => (
            <button
              key={tab.key}
              type='button'
              role='tab'
              aria-selected={view === tab.key}
              className={view === tab.key ? 'is-active' : ''}
              onClick={() => switchView(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {view === 'mine' &&
        (loading && !overview ? (
          <div className='inv-loading'>{t('加载中...')}</div>
        ) : (
          mineView
        ))}

      {view === 'rules' && <TierSettings onSaved={loadOverview} />}

      {recordsMounted && (
        <div className='inv-records-view' hidden={view !== 'records'}>
          <AffiliateRebatesTable />
        </div>
      )}
    </div>
  );
};

export default Invite;
