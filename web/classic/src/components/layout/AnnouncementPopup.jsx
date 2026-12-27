/*
本站：新功能 / 重要公告弹窗。公告勾了「登录后弹窗提醒」才会弹，一次一条，
点「我已阅读」后不再弹；直接关掉则本次访问不再弹，下次打开网站再提醒。
*/

import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import { X } from 'lucide-react';
import { marked } from 'marked';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { UserContext } from '../../context/User';
import { formatDateTimeString } from '../../helpers';
import {
  getAnnouncementKey,
  getAnnouncementMenu,
  getMenuPath,
  isAnnouncementFresh,
  markAnnouncementsRead,
  readAnnouncementKeys,
} from '../../helpers/announcements';
import { canSeeMenu } from '../../hooks/common/useMenuDots';
import { useIsMobile } from '../../hooks/common/useIsMobile';
import './notice-modal.css';
import './announcement-popup.css';

// 标题区和重点文字的颜色跟着公告类型走，其余类型用默认蓝色
const TONES = ['success', 'warning', 'error'];
const DISMISSED_KEY = 'announcement_popup_dismissed';

export const AnnouncementDialog = ({
  items,
  index = 0,
  visible,
  onRead,
  onReadAll,
  onGo,
  onClose,
}) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const item = items[index];
  const html = useMemo(() => marked.parse(item?.content || ''), [item]);
  // 弹窗打开时默认会聚焦到关闭按钮（带一圈描边），改为聚焦到弹窗本身
  const rootRef = useRef(null);
  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(
      () => rootRef.current?.focus({ preventScroll: true }),
      60,
    );
    return () => clearTimeout(timer);
  }, [visible]);
  if (!item) return null;
  const menu = getAnnouncementMenu(item.menu);
  const publishedAt = new Date(item.publishDate || '');

  return (
    <Modal
      title={null}
      visible={visible}
      onCancel={onClose}
      footer={null}
      closable={false}
      maskClosable={false}
      centered
      width={isMobile ? '92%' : 480}
      className='sx-notice-modal ann-popup'
      maskClassName='sx-notice-mask'
      bodyStyle={{ padding: 0 }}
    >
      <div
        className={`ann-popup-root tone-${TONES.includes(item.type) ? item.type : 'default'}`}
        ref={rootRef}
        tabIndex={-1}
      >
        <div className='ann-popup-head'>
          <div className='ann-popup-heading'>
            <div className='ann-popup-title'>
              {item.title || t('系统公告')}
            </div>
            <div className='ann-popup-meta'>
              {Number.isNaN(publishedAt.getTime())
                ? null
                : formatDateTimeString(publishedAt)}
            </div>
          </div>
          <button
            type='button'
            className='ann-popup-close'
            onClick={onClose}
            aria-label={t('关闭公告')}
          >
            <X size={18} />
          </button>
        </div>

        <div className='ann-popup-body'>
          <div
            className='sx-notice-md'
            dangerouslySetInnerHTML={{ __html: html }}
          />
          {item.extra ? (
            <div className='ann-popup-extra'>{item.extra}</div>
          ) : null}
        </div>

        <div className='ann-popup-foot'>
          {items.length > 1 ? (
            <div className='ann-popup-progress'>
              <span>
                {index + 1} / {items.length}
              </span>
              <button
                type='button'
                className='ann-popup-link'
                onClick={onReadAll}
              >
                {t('全部标为已读')}
              </button>
            </div>
          ) : (
            <span />
          )}
          <div className='ann-popup-actions'>
            {menu && (
              <button
                type='button'
                className='ann-popup-btn'
                onClick={() => onGo(item)}
              >
                {t('去看看')}
              </button>
            )}
            <button
              type='button'
              className='ann-popup-btn is-primary'
              onClick={() => onRead(item)}
            >
              {t('我已阅读')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

const AnnouncementPopup = ({ status }) => {
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id;
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [index, setIndex] = useState(0);

  // 抽奖页不打断，换到别的页面再弹
  const blocked = pathname.startsWith('/console/lottery');

  useEffect(() => {
    if (!userId || blocked || queue.length > 0) return;
    if (sessionStorage.getItem(DISMISSED_KEY) === '1') return;
    const read = readAnnouncementKeys();
    const pending = (status?.announcements || []).filter(
      (item) =>
        item.popup === true &&
        isAnnouncementFresh(item) &&
        !read.has(getAnnouncementKey(item)) &&
        (!item.menu || canSeeMenu(item.menu, status)),
    );
    if (pending.length > 0) {
      setIndex(0);
      setQueue(pending);
    }
  }, [userId, blocked, status, queue.length]);

  // 剩下没读的这次访问不再弹
  const dismiss = () => {
    sessionStorage.setItem(DISMISSED_KEY, '1');
    setQueue([]);
  };

  return (
    <AnnouncementDialog
      items={queue}
      index={index}
      visible={queue.length > 0}
      onRead={(item) => {
        markAnnouncementsRead([item]);
        if (index + 1 < queue.length) setIndex(index + 1);
        else setQueue([]);
      }}
      onReadAll={() => {
        markAnnouncementsRead(queue);
        setQueue([]);
      }}
      onGo={(item) => {
        markAnnouncementsRead([item]);
        dismiss();
        navigate(getMenuPath(item.menu));
      }}
      onClose={dismiss}
    />
  );
};

export default AnnouncementPopup;
