/*
工单对话详情页（用户侧 /console/ticket/:id 与管理侧 /console/ticket-admin/:id 共用）
严格遵守安全要求：
- 所有消息正文一律按纯文本渲染（white-space: pre-wrap），禁止 dangerouslySetInnerHTML / Markdown
- 不把签名截图地址写入 localStorage，每 15 秒轮询自动刷新详情与签名地址
*/

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ImagePreview, Modal, Spin } from '@douyinfe/semi-ui';
import {
  ArrowLeft,
  Headphones,
  ImageOff,
  ImagePlus,
  Inbox,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showInfo, showSuccess } from '../../helpers';
import TicketUserContextPanel from './TicketUserContextPanel';
import { useTicketImages } from './useTicketImages';
import {
  buildTicketPayload,
  extractClipboardImages,
  formatChatDividerTime,
  formatRelativeUnix,
  getCategoryTone,
  getStatusMeta,
  notifyTicketBadgeRefresh,
  resolveTicketAssetUrl,
  shouldShowTimeDivider,
} from './ticketUtils';
import './ticket.css';

const AVATAR_COLORS = [
  '#0ea5e9',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#3b82f6',
];
const avatarBg = (name) => {
  let hash = 0;
  const s = String(name || 'U');
  for (let i = 0; i < s.length; i++)
    hash = s.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

const TicketChatDetail = ({ mode = 'user' }) => {
  const isAdminMode = mode === 'admin';
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [config, setConfig] = useState({
    max_images: 3,
    max_image_mb: 3,
    max_content: 2000,
  });
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 管理侧右侧用户上下文
  const [context, setContext] = useState(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [showContext, setShowContext] = useState(true);

  // 回复输入
  const [replyText, setReplyText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // 图片放大预览
  const [previewSrc, setPreviewSrc] = useState('');
  const [previewVisible, setPreviewVisible] = useState(false);

  const fileInputRef = useRef(null);
  const streamRef = useRef(null);
  const prevMsgCountRef = useRef(0);
  // 是否停在对话底部附近：是的话新消息、截图加载完都跟到底部；往上翻历史时不打扰
  const stickToBottomRef = useRef(true);
  // 同步拦截重复发送：按钮靠 disabled，Ctrl/Cmd+Enter 不经过按钮，只能在这里挡
  const sendingRef = useRef(false);

  const maxImages = Number(config?.max_images || 3);
  const maxImageMb = Number(config?.max_image_mb || 3);
  const maxContent = Number(config?.max_content || 2000);

  const {
    images: replyImages,
    appendFiles,
    removeImage: removeReplyImage,
    clearImages: clearReplyImages,
  } = useTicketImages({
    maxImages,
    maxImageMb,
    limitMessage: t('单条消息最多上传 {{n}} 张截图', { n: maxImages }),
  });

  const loadConfig = useCallback(async () => {
    try {
      const res = await API.get('/api/ticket/config', {
        skipErrorHandler: true,
      });
      if (res.data?.success && res.data.data) {
        setConfig(res.data.data);
      }
    } catch {
      // 使用默认限制值
    }
  }, []);

  const loadDetail = useCallback(
    async ({ silent = false } = {}) => {
      if (!id) return;
      if (!silent) setRefreshing(true);
      try {
        const endpoint = isAdminMode
          ? `/api/ticket/admin/${id}`
          : `/api/ticket/self/${id}`;
        const res = await API.get(
          endpoint,
          silent ? { skipErrorHandler: true } : undefined,
        );
        const { success, message, data } = res.data || {};
        if (success && data) {
          setTicket(data.ticket || null);
          setMessages(data.messages || []);
          notifyTicketBadgeRefresh();
        } else if (!silent) {
          showError(message || t('加载工单详情失败'));
        }
      } catch (err) {
        if (!silent) {
          showError(err?.response?.data?.message || t('加载工单详情失败'));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id, isAdminMode, t],
  );

  const loadContext = useCallback(async () => {
    if (!isAdminMode || !id) return;
    setContextLoading(true);
    try {
      const res = await API.get(`/api/ticket/admin/${id}/context`, {
        skipErrorHandler: true,
      });
      if (res.data?.success) {
        setContext(res.data.data || null);
      }
    } catch {
      // ignore
    } finally {
      setContextLoading(false);
    }
  }, [id, isAdminMode]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    setLoading(true);
    prevMsgCountRef.current = 0;
    loadDetail({ silent: false });
    if (isAdminMode) loadContext();
  }, [id, isAdminMode, loadDetail, loadContext]);

  // 详情页打开期间每 15 秒自动刷新一次（同时自动续签图片临时地址）。
  // 标签页在后台时不刷：打开详情会标记已读，后台轮询会让人没看到的回复也变成已读；切回来时立即补刷一次。
  // 工单没加载出来（不存在、无权查看）就不轮询。
  const ticketLoaded = Boolean(ticket);
  useEffect(() => {
    if (!ticketLoaded) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) loadDetail({ silent: true });
    }, 15000);
    const handleVisible = () => {
      if (!document.hidden) loadDetail({ silent: true });
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [loadDetail, ticketLoaded]);

  // 只滚对话框自己：scrollIntoView 会连整页一起滚，窄屏下标题栏会被顶出屏幕
  const scrollToBottom = () => {
    const el = streamRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    if (
      messages.length > prevMsgCountRef.current &&
      (prevMsgCountRef.current === 0 || stickToBottomRef.current)
    ) {
      scrollToBottom();
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length]);

  const handleSend = async () => {
    if (sendingRef.current) return;
    if (!ticket || Number(ticket.status) === 3) return;
    if (!replyText.trim() && replyImages.length === 0) {
      showError(t('请输入回复内容或添加截图'));
      return;
    }
    if (replyText.length > maxContent) {
      showError(t('回复内容不能超过 {{n}} 字', { n: maxContent }));
      return;
    }

    sendingRef.current = true;
    setSending(true);
    try {
      const endpoint = isAdminMode
        ? `/api/ticket/admin/${id}/messages`
        : `/api/ticket/self/${id}/messages`;
      const { body, isFormData } = buildTicketPayload({
        content: replyText,
        images: replyImages,
      });
      const res = await API.post(
        endpoint,
        body,
        isFormData
          ? { headers: { 'Content-Type': 'multipart/form-data' } }
          : undefined,
      );
      const { success, message, data } = res.data || {};
      if (!success) {
        showError(message || t('发送失败'));
        return;
      }
      clearReplyImages();
      setReplyText('');
      stickToBottomRef.current = true;
      if (data?.masked) {
        showInfo(t('已自动隐藏 API Key'));
      }
      await loadDetail({ silent: false });
      if (isAdminMode) loadContext();
    } catch (err) {
      showError(err?.response?.data?.message || t('发送失败'));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleCloseTicket = () => {
    Modal.confirm({
      title: isAdminMode ? t('关闭工单？') : t('问题已解决，关闭工单？'),
      content: isAdminMode
        ? t('关闭后用户将无法继续回复，必要时可由管理员重新打开。')
        : t('关闭后将无法继续回复，如有需要可联系客服重新打开。'),
      onOk: async () => {
        setActionLoading(true);
        try {
          const endpoint = isAdminMode
            ? `/api/ticket/admin/${id}/close`
            : `/api/ticket/self/${id}/close`;
          const res = await API.post(endpoint);
          if (res.data?.success) {
            showSuccess(t('工单已关闭'));
            await loadDetail({ silent: false });
            if (isAdminMode) loadContext();
          } else {
            showError(res.data?.message || t('操作失败'));
          }
        } catch (err) {
          showError(err?.response?.data?.message || t('操作失败'));
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleReopenTicket = async () => {
    if (!isAdminMode) return;
    setActionLoading(true);
    try {
      const res = await API.post(`/api/ticket/admin/${id}/reopen`);
      if (res.data?.success) {
        showSuccess(t('工单已重新打开'));
        await loadDetail({ silent: false });
        loadContext();
      } else {
        showError(res.data?.message || t('操作失败'));
      }
    } catch (err) {
      showError(err?.response?.data?.message || t('操作失败'));
    } finally {
      setActionLoading(false);
    }
  };

  const backUrl = isAdminMode ? '/console/ticket-admin' : '/console/ticket';
  const statusMeta = getStatusMeta(ticket?.status, isAdminMode);
  const isClosed = Number(ticket?.status) === 3;

  return (
    <div
      className={`tk-page tk-detail-page w-full mt-[60px] px-2${isAdminMode && showContext ? ' with-context' : ''}`}
    >
      {/* 顶部标题栏 */}
      <div className='tk-detail-header'>
        <div className='tk-detail-head-left'>
          <button
            type='button'
            className='tk-back-btn'
            onClick={() => navigate(backUrl)}
            aria-label={t('返回列表')}
            title={t('返回列表')}
          >
            <ArrowLeft size={15} />
          </button>
          <div className='tk-detail-title-col'>
            <h2 className='tk-detail-title' title={ticket?.summary || ''}>
              {ticket?.summary || (loading ? t('加载中...') : t('工单详情'))}
            </h2>
            {ticket ? (
              <div className='tk-detail-meta'>
                <span className='tk-mono'>{ticket.ticket_no}</span>
                {ticket.category_label ? (
                  <span
                    className={`tk-cat-badge sm cat-${getCategoryTone(ticket.category)}`}
                  >
                    {ticket.category_label}
                  </span>
                ) : null}
                <span className={`tk-status-text sm tone-${statusMeta.tone}`}>
                  {t(statusMeta.label)}
                </span>
                <span>
                  {formatRelativeUnix(
                    ticket.last_message_at || ticket.created_at,
                    t,
                  )}{' '}
                  · {ticket.message_count || messages.length} {t('条消息')}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <div className='tk-head-actions'>
          {isAdminMode && (
            <button
              type='button'
              className='tk-pill-btn'
              onClick={() => setShowContext((v) => !v)}
              title={showContext ? t('收起右侧信息') : t('展开右侧信息')}
              aria-label={showContext ? t('收起右侧信息') : t('展开右侧信息')}
            >
              {showContext ? (
                <PanelRightClose size={14} />
              ) : (
                <PanelRightOpen size={14} />
              )}
            </button>
          )}
          {ticket && !isClosed && (
            <button
              type='button'
              className='tk-pill-btn'
              disabled={actionLoading}
              onClick={handleCloseTicket}
            >
              <XCircle size={14} />
              <span>{t('关闭工单')}</span>
            </button>
          )}
          {ticket && isClosed && isAdminMode && (
            <button
              type='button'
              className='tk-pill-btn primary'
              disabled={actionLoading}
              onClick={handleReopenTicket}
            >
              <RotateCcw size={13} />
              <span>{t('重新打开')}</span>
            </button>
          )}
          <button
            type='button'
            className='tk-pill-btn'
            disabled={refreshing}
            onClick={() => {
              loadDetail({ silent: false });
              if (isAdminMode) loadContext();
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>{t('刷新')}</span>
          </button>
        </div>
      </div>

      {/* 主体：左对话区 + 右用户上下文（仅管理侧） */}
      <div
        className={`tk-detail-grid${isAdminMode && showContext ? ' has-context' : ''}`}
      >
        <section className='tk-chat-card'>
          <div
            className='tk-chat-stream'
            ref={streamRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottomRef.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            {loading && messages.length === 0 ? (
              <div className='tk-empty'>
                <Spin />
              </div>
            ) : !ticket ? (
              <div className='tk-empty'>
                <Inbox size={26} />
                <span>{t('无法加载该工单')}</span>
                <button
                  type='button'
                  className='tk-pill-btn sm'
                  onClick={() => navigate(backUrl)}
                >
                  {t('返回列表')}
                </button>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const prev = idx > 0 ? messages[idx - 1] : null;
                const showDivider = shouldShowTimeDivider(prev, msg);
                const isSystem = msg.role === 'system';
                const isAdminMsg = msg.role === 'admin';
                const senderName =
                  msg.sender_name ||
                  (isAdminMsg
                    ? t('客服')
                    : ticket?.user?.username || t('用户'));
                const initial = String(senderName || 'U')
                  .slice(0, 1)
                  .toUpperCase();

                return (
                  <React.Fragment key={msg.id || idx}>
                    {showDivider ? (
                      <div className='tk-time-divider tk-mono'>
                        {formatChatDividerTime(msg.created_at, t)}
                      </div>
                    ) : null}

                    {isSystem ? (
                      <div className='tk-sys-msg'>
                        {msg.content}
                        {isAdminMode && msg.sender_name
                          ? `（${msg.sender_name}）`
                          : ''}
                      </div>
                    ) : (
                      <div
                        className={`tk-msg-row ${isAdminMsg ? 'is-admin' : 'is-user'}`}
                      >
                        <span
                          className={`tk-avatar${isAdminMsg ? ' is-admin' : ''}`}
                          style={
                            isAdminMsg
                              ? undefined
                              : { background: avatarBg(senderName) }
                          }
                          title={senderName}
                        >
                          {isAdminMsg ? <Headphones size={15} /> : initial}
                        </span>

                        <div className='tk-msg-col'>
                          {isAdminMode && isAdminMsg && msg.sender_name ? (
                            <span className='tk-msg-sender'>
                              {msg.sender_name}
                            </span>
                          ) : null}

                          {msg.content ? (
                            <div className='tk-bubble'>{msg.content}</div>
                          ) : null}

                          {(msg.images || []).length > 0 && (
                            <div className='tk-msg-images'>
                              {msg.images.map((img) =>
                                img.expired || !img.url ? (
                                  <div className='tk-img-expired' key={img.id}>
                                    <ImageOff size={14} />
                                    <span>{t('图片已过期')}</span>
                                  </div>
                                ) : (
                                  <button
                                    type='button'
                                    key={img.id}
                                    className='tk-msg-img-btn'
                                    onClick={() => {
                                      setPreviewSrc(
                                        resolveTicketAssetUrl(img.url),
                                      );
                                      setPreviewVisible(true);
                                    }}
                                  >
                                    <img
                                      src={resolveTicketAssetUrl(img.url)}
                                      alt=''
                                      loading='lazy'
                                      onLoad={() => {
                                        // 截图加载完会把对话撑高，停在底部时跟下去
                                        if (stickToBottomRef.current) {
                                          scrollToBottom();
                                        }
                                      }}
                                    />
                                  </button>
                                ),
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </div>

          {/* 底部回复输入区 / 已关闭栏：工单没加载出来时不显示，避免对不存在的工单发消息 */}
          {ticket ? (
            <div className='tk-chat-foot'>
              {isClosed ? (
                <div className='tk-closed-bar'>
                  <span>
                    {t('工单关闭后无法继续回复，如有需要可由客服重新打开。')}
                  </span>
                  {isAdminMode && (
                    <button
                      type='button'
                      className='tk-pill-btn primary sm'
                      disabled={actionLoading}
                      onClick={handleReopenTicket}
                    >
                      {t('重新打开')}
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className={`tk-editor-box${dragging ? ' is-dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    if (e.dataTransfer?.files?.length) {
                      appendFiles(e.dataTransfer.files);
                    }
                  }}
                >
                  <textarea
                    className='tk-reply-textarea'
                    maxLength={maxContent}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onPaste={(e) => {
                      const pasted = extractClipboardImages(e.clipboardData);
                      if (pasted.length > 0) {
                        e.preventDefault();
                        appendFiles(pasted);
                      }
                    }}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={t(
                      '输入回复内容，支持 Ctrl+V 粘贴或拖入截图（Ctrl/Cmd + Enter 发送）...',
                    )}
                  />

                  {replyImages.length > 0 && (
                    <div className='tk-thumb-strip'>
                      {replyImages.map((img) => (
                        <div className='tk-thumb-item' key={img.id}>
                          <img src={img.previewUrl} alt='' />
                          <button
                            type='button'
                            className='tk-thumb-remove'
                            onClick={() => removeReplyImage(img.id)}
                            aria-label={t('移除图片')}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className='tk-editor-bar'>
                    <div className='tk-editor-bar-left'>
                      <input
                        ref={fileInputRef}
                        type='file'
                        accept='image/png,image/jpeg,image/webp'
                        multiple
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          appendFiles(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type='button'
                        className='tk-upload-btn'
                        disabled={replyImages.length >= maxImages}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <ImagePlus size={13} />
                        <span>
                          {t('添加截图')}
                          {replyImages.length > 0
                            ? ` (${replyImages.length}/${maxImages})`
                            : ''}
                        </span>
                      </button>
                      <span className='tk-muted tk-mono'>
                        {replyText.length} / {maxContent}
                      </span>
                    </div>

                    <button
                      type='button'
                      className='tk-pill-btn primary sm'
                      disabled={
                        sending ||
                        (!replyText.trim() && replyImages.length === 0)
                      }
                      onClick={handleSend}
                    >
                      <Send size={12} />
                      <span>{sending ? t('发送中...') : t('发送')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>

        {isAdminMode && showContext && (
          <TicketUserContextPanel
            context={context}
            loading={contextLoading}
            currentTicketId={id}
            onReloadContext={loadContext}
          />
        )}
      </div>

      <ImagePreview
        src={previewSrc}
        visible={previewVisible}
        onVisibleChange={(v) => setPreviewVisible(v)}
      />
    </div>
  );
};

export default TicketChatDetail;
