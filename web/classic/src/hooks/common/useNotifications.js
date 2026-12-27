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

import { useCallback, useEffect, useState } from 'react';
import {
  ANNOUNCEMENT_CHANGE_EVENT,
  getAnnouncementKey,
  markAnnouncementsRead,
  readAnnouncementKeys,
} from '../../helpers/announcements';

const NO_ANNOUNCEMENTS = [];

export const useNotifications = (statusState) => {
  const [noticeVisible, setNoticeVisible] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const announcements = statusState?.status?.announcements || NO_ANNOUNCEMENTS;

  const getUnreadKeys = useCallback(() => {
    const read = readAnnouncementKeys();
    return announcements.map(getAnnouncementKey).filter((key) => !read.has(key));
  }, [announcements]);

  // 弹窗里点「我已阅读」也会改已读记录，铃铛数字跟着变
  useEffect(() => {
    const sync = () => setUnreadCount(getUnreadKeys().length);
    sync();
    window.addEventListener(ANNOUNCEMENT_CHANGE_EVENT, sync);
    return () => window.removeEventListener(ANNOUNCEMENT_CHANGE_EVENT, sync);
  }, [getUnreadKeys]);

  const handleNoticeOpen = () => {
    setNoticeVisible(true);
  };

  const handleNoticeClose = () => {
    setNoticeVisible(false);
    markAnnouncementsRead(announcements);
  };

  return {
    noticeVisible,
    unreadCount,
    announcements,
    handleNoticeOpen,
    handleNoticeClose,
    getUnreadKeys,
  };
};
