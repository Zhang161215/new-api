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

import React, { useEffect, useState, useContext, useMemo } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import {
  API,
  showError,
  showSuccess,
  getRelativeTime,
  getSystemName,
} from '../../helpers';
import { marked } from 'marked';
import { StatusContext } from '../../context/Status';
import {
  Activity,
  ArrowUpRight,
  Bell,
  BookOpen,
  Check,
  Copy,
  Gift,
  Globe,
  Inbox,
  Megaphone,
  Server,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import './notice-modal.css';
import QQGroupJoinModal from './headerbar/QQGroupJoinModal';

const QQIcon = () => (
  <svg
    width='16'
    height='16'
    viewBox='0 0 448 512'
    fill='currentColor'
    aria-hidden='true'
  >
    <path d='M433.754 420.445c-11.526 1.393-44.86-52.741-44.86-52.741 0 31.345-16.136 72.247-51.051 101.786 16.842 5.192 54.843 19.167 45.803 34.421-7.316 12.343-125.51 7.881-159.632 4.037-34.122 3.844-152.316 8.306-159.632-4.037-9.045-15.25 28.918-29.214 45.783-34.415-34.92-29.539-51.059-70.445-51.059-101.792 0 0-33.334 54.134-44.859 52.741-5.37-.65-12.424-29.644 9.347-99.704 10.261-33.024 21.995-60.478 40.144-105.779C60.683 98.063 108.982.006 224 0c113.737.006 163.156 96.133 160.264 214.963 18.118 45.223 29.912 72.85 40.144 105.778 21.768 70.06 14.716 99.053 9.346 99.704z' />
  </svg>
);

// 从站点公告中识别标准 Synai996 欢迎/进群卡片结构，若后台改成其他自定义公告则回退原 Markdown/HTML 渲染
const parseSynaiWelcomeNotice = (html) => {
  if (!html || typeof html !== 'string') return null;
  const isSynaiWelcome =
    /Synai996\s*API/i.test(html) &&
    (/进群/.test(html) || /qm\.qq\.com/i.test(html));
  if (!isSynaiWelcome) return null;

  const codes = [...html.matchAll(/<code[^>]*>(.*?)<\/code>/gi)].map((m) =>
    m[1].replace(/<[^>]+>/g, '').trim(),
  );
  const primaryUrl =
    codes.find((u) => /^https?:\/\//i.test(u)) || 'https://synai996.space';
  const backupUrl =
    codes.find((u) => /^https?:\/\//i.test(u) && u !== primaryUrl) ||
    'https://api.synai996.space';

  const docMatch = html.match(/href="(https?:\/\/doc\.[^"]+)"/i);
  const docUrl = docMatch ? docMatch[1] : 'https://doc.synai996.space';
  const docLabel = docUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '');

  const qqHrefMatch = html.match(/href="(https?:\/\/qm\.qq\.com[^"]+)"/i);
  const qqUrl = qqHrefMatch
    ? qqHrefMatch[1].replace(/&amp;/g, '&')
    : 'https://qm.qq.com/cgi-bin/qm/qr?k=&group_code=1054145226';
  const groupCodeMatch = qqUrl.match(/group_code=(\d+)/i);
  const groupCode = groupCodeMatch ? groupCodeMatch[1] : '1054145226';

  const adminQQMatch = html.match(/站长\s*QQ\s*[:：]\s*(\d+)/i);
  const adminQQ = adminQQMatch ? adminQQMatch[1] : '1052607423';

  return {
    primaryUrl,
    backupUrl,
    docUrl,
    docLabel,
    qqUrl,
    groupCode,
    adminQQ,
  };
};

const NoticeModal = ({
  visible,
  onClose,
  isMobile,
  defaultTab = 'inApp',
  unreadKeys = [],
  initialContent = '',
}) => {
  const { t } = useTranslation();
  const [noticeContent, setNoticeContent] = useState(initialContent || '');
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [copiedKey, setCopiedKey] = useState('');
  const [qqJoinOpen, setQqJoinOpen] = useState(false);

  const [statusState] = useContext(StatusContext);
  const systemName = statusState?.status?.system_name || getSystemName() || 'Synai996';
  const announcements = statusState?.status?.announcements || [];

  const unreadSet = useMemo(() => new Set(unreadKeys), [unreadKeys]);

  const getKeyForItem = (item) =>
    `${item?.publishDate || ''}-${(item?.content || '').slice(0, 30)}`;

  const processedAnnouncements = useMemo(() => {
    return (announcements || []).slice(0, 20).map((item) => {
      const pubDate = item?.publishDate ? new Date(item.publishDate) : null;
      const absoluteTime =
        pubDate && !isNaN(pubDate.getTime())
          ? `${pubDate.getFullYear()}-${String(pubDate.getMonth() + 1).padStart(2, '0')}-${String(pubDate.getDate()).padStart(2, '0')} ${String(pubDate.getHours()).padStart(2, '0')}:${String(pubDate.getMinutes()).padStart(2, '0')}`
          : item?.publishDate || '';
      return {
        key: getKeyForItem(item),
        type: item.type || 'default',
        time: absoluteTime,
        title: item.title,
        content: item.content,
        extra: item.extra,
        relative: getRelativeTime(item.publishDate),
        isUnread: unreadSet.has(getKeyForItem(item)),
      };
    });
  }, [announcements, unreadSet]);

  const unreadAnnouncementCount = useMemo(
    () => processedAnnouncements.filter((item) => item.isUnread).length,
    [processedAnnouncements],
  );

  const welcomeCardData = useMemo(
    () => parseSynaiWelcomeNotice(noticeContent),
    [noticeContent],
  );

  const handleCopy = (key, value, label) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    showSuccess(`${t('已复制')} ${label}`);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? '' : prev));
    }, 1800);
  };

  const handleCloseTodayNotice = () => {
    const today = new Date().toDateString();
    localStorage.setItem('notice_close_date', today);
    onClose();
  };

  const displayNotice = async () => {
    if (initialContent) {
      setNoticeContent(initialContent);
      setLoading(false);
      return;
    }
    if (noticeContent) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await API.get('/api/notice');
      const { success, message, data } = res.data;
      if (success) {
        setNoticeContent(data ? marked.parse(data) : '');
      } else {
        showError(message);
      }
    } catch (error) {
      showError(error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialContent) {
      setNoticeContent(initialContent);
    }
  }, [initialContent]);

  useEffect(() => {
    if (visible) {
      displayNotice();
    }
  }, [visible]);

  useEffect(() => {
    if (visible) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab, visible]);

  const renderEmpty = (label) => (
    <div className='sx-notice-empty'>
      <span className='sx-notice-empty-icon' aria-hidden='true'>
        <Inbox size={22} />
      </span>
      <p>{label}</p>
    </div>
  );

  const renderWelcomeCard = (info) => (
    <div className='sx-welcome'>
      <div className='sx-welcome-hero'>
        <div className='sx-welcome-title-row'>
          <h2 className='sx-welcome-title'>Synai996 API</h2>
          <span className='sx-welcome-badge'>
            <i className='sx-welcome-dot' />
            OpenAI · Claude · Gemini
          </span>
        </div>
        <p className='sx-welcome-sub'>
          全系旗舰模型原生协议兼容，稳定低延迟直连
        </p>
      </div>

      <div className='sx-welcome-box'>
        <div className='sx-ep-row'>
          <span className='sx-ep-label'>
            <Globe size={13} />
            接入地址
          </span>
          <code className='sx-ep-code is-primary'>{info.primaryUrl}</code>
          <button
            type='button'
            className={`sx-ep-copy${copiedKey === 'primary' ? ' is-copied' : ''}`}
            onClick={() => handleCopy('primary', info.primaryUrl, '接入地址')}
          >
            {copiedKey === 'primary' ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedKey === 'primary' ? '已复制' : '复制'}</span>
          </button>
        </div>

        <div className='sx-ep-row'>
          <span className='sx-ep-label'>
            <Server size={13} />
            直连备用
          </span>
          <code className='sx-ep-code'>{info.backupUrl}</code>
          <button
            type='button'
            className={`sx-ep-copy${copiedKey === 'backup' ? ' is-copied' : ''}`}
            onClick={() => handleCopy('backup', info.backupUrl, '直连备用')}
          >
            {copiedKey === 'backup' ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedKey === 'backup' ? '已复制' : '复制'}</span>
          </button>
        </div>

        <div className='sx-ep-row'>
          <span className='sx-ep-label'>
            <BookOpen size={13} />
            使用教程
          </span>
          <a
            className='sx-ep-link'
            href={info.docUrl}
            target='_blank'
            rel='noopener noreferrer'
          >
            <span>{info.docLabel}</span>
            <ArrowUpRight size={13} />
          </a>
        </div>
      </div>

      <div className='sx-perks-box'>
        <div className='sx-perks-head'>
          <span className='sx-perks-title'>加入官方交流群</span>
          <span className='sx-perks-pill'>需有充值记录</span>
        </div>
        <div className='sx-perks-grid'>
          <div className='sx-perk-item'>
            <span className='sx-perk-ico tone-sky'>
              <Activity size={14} />
            </span>
            <div>
              <strong>服务状态同步</strong>
              <span>节点波动与扩容实时通知</span>
            </div>
          </div>
          <div className='sx-perk-item'>
            <span className='sx-perk-ico tone-amber'>
              <Gift size={14} />
            </span>
            <div>
              <strong>测试额度领取</strong>
              <span>请直接加群主 QQ 联系领取</span>
            </div>
          </div>
          <div className='sx-perk-item'>
            <span className='sx-perk-ico tone-emerald'>
              <Wrench size={14} />
            </span>
            <div>
              <strong>接入秒答疑</strong>
              <span>客户端配置与报错快速排查</span>
            </div>
          </div>
          <div className='sx-perk-item'>
            <span className='sx-perk-ico tone-violet'>
              <Sparkles size={14} />
            </span>
            <div>
              <strong>新模型推送</strong>
              <span>热门模型上新与实用教程</span>
            </div>
          </div>
        </div>
      </div>

      <div className='sx-qq-stack'>
        <button
          type='button'
          className='sx-qq-cta'
          style={{ border: 0, cursor: 'pointer' }}
          onClick={() => setQqJoinOpen(true)}
        >
          <QQIcon />
          <span>加入 QQ 交流群</span>
          <span className='sx-qq-code'>{info.groupCode}</span>
          <ArrowUpRight size={14} />
        </button>
        <div className='sx-support-line'>
          <span>须有充值记录且备注账号进群；需测试额度请直接加群主 QQ：</span>
          <button
            type='button'
            className={`sx-support-copy${copiedKey === 'adminqq' ? ' is-copied' : ''}`}
            onClick={() =>
              handleCopy('adminqq', info.adminQQ, `群主 QQ ${info.adminQQ}`)
            }
            title='点击复制群主 QQ'
          >
            <strong>{info.adminQQ}</strong>
            {copiedKey === 'adminqq' ? <Check size={11} /> : <Copy size={11} />}
            <span>{copiedKey === 'adminqq' ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>
      <QQGroupJoinModal
        visible={qqJoinOpen}
        onClose={() => setQqJoinOpen(false)}
        groupCode={info.groupCode}
        joinUrl={info.qqUrl}
        ownerQQ={info.adminQQ}
      />
    </div>
  );

  const renderMarkdownNotice = () => {
    if (loading) {
      return (
        <div className='sx-notice-loading'>
          <span className='sx-notice-spinner' aria-hidden='true' />
          <span>{t('正在加载公告...')}</span>
        </div>
      );
    }

    if (!noticeContent) {
      return renderEmpty(t('暂无公告'));
    }

    if (welcomeCardData) {
      return (
        <div className='notice-content-scroll'>
          {renderWelcomeCard(welcomeCardData)}
        </div>
      );
    }

    return (
      <div
        dangerouslySetInnerHTML={{ __html: noticeContent }}
        className='sx-notice-md notice-content-scroll'
      />
    );
  };

  const renderAnnouncementTimeline = () => {
    if (processedAnnouncements.length === 0) {
      return renderEmpty(t('暂无系统公告'));
    }

    return (
      <div className='sx-notice-timeline card-content-scroll'>
        {processedAnnouncements.map((item, idx) => {
          const htmlContent = marked.parse(item.content || '');
          const htmlExtra = item.extra ? marked.parse(item.extra) : '';
          const tone = ['success', 'warning', 'error', 'ongoing'].includes(item.type)
            ? item.type
            : 'default';
          return (
            <div
              className={`sx-notice-tl-item${item.isUnread ? ' is-unread' : ''}`}
              key={`${item.key}-${idx}`}
            >
              <span className={`sx-notice-tl-dot tone-${tone}`} aria-hidden='true' />
              <div className='sx-notice-tl-card'>
                <div className='sx-notice-tl-meta'>
                  <span className='sx-notice-tl-time'>
                    {item.relative ? `${item.relative} · ` : ''}
                    {item.time}
                  </span>
                  {item.isUnread ? (
                    <span className='sx-notice-unread-tag'>{t('未读')}</span>
                  ) : null}
                </div>
                {item.title ? (
                  <div className='sx-notice-tl-title'>{item.title}</div>
                ) : null}
                <div
                  className='sx-notice-md is-compact'
                  dangerouslySetInnerHTML={{ __html: htmlContent }}
                />
                {item.extra ? (
                  <div
                    className='sx-notice-tl-extra'
                    dangerouslySetInnerHTML={{ __html: htmlExtra }}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <Modal
      title={null}
      visible={visible}
      onCancel={onClose}
      footer={null}
      closable={false}
      maskClosable
      centered
      width={isMobile ? '93%' : 560}
      className='sx-notice-modal'
      maskClassName='sx-notice-mask'
      bodyStyle={{ padding: 0 }}
    >
      <div className='sx-notice'>
        <div className='sx-notice-head'>
          <div className='sx-notice-tabs' role='tablist'>
            <button
              type='button'
              role='tab'
              aria-selected={activeTab === 'inApp'}
              className={activeTab === 'inApp' ? 'is-active' : ''}
              onClick={() => setActiveTab('inApp')}
            >
              <Bell size={14} />
              <span>{t('站点通知')}</span>
            </button>
            <button
              type='button'
              role='tab'
              aria-selected={activeTab === 'system'}
              className={activeTab === 'system' ? 'is-active' : ''}
              onClick={() => setActiveTab('system')}
            >
              <Megaphone size={14} />
              <span>{t('系统公告')}</span>
              {unreadAnnouncementCount > 0 ? (
                <span className='sx-notice-tab-badge'>
                  {unreadAnnouncementCount}
                </span>
              ) : null}
            </button>
          </div>
          <button
            type='button'
            className='sx-notice-close'
            onClick={onClose}
            aria-label={t('关闭公告')}
          >
            <X size={16} />
          </button>
        </div>

        <div className='sx-notice-body'>
          {activeTab === 'inApp'
            ? renderMarkdownNotice()
            : renderAnnouncementTimeline()}
        </div>

        <div className='sx-notice-foot'>
          <div className='sx-notice-brand'>
            <Sparkles size={13} />
            <span>{systemName === 'New API' ? 'Synai996' : systemName}</span>
          </div>
          <div className='sx-notice-actions'>
            <button
              type='button'
              className='sx-notice-ghost'
              onClick={handleCloseTodayNotice}
            >
              {t('今日不再提示')}
            </button>
            <button
              type='button'
              className='sx-notice-solid'
              onClick={onClose}
            >
              {t('我知道了')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default NoticeModal;
