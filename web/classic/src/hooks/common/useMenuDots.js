import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { StatusContext } from '../../context/Status';
import { UserContext } from '../../context/User';
import { isAdmin } from '../../helpers';
import {
  ANNOUNCEMENT_CHANGE_EVENT,
  getAnnouncementKey,
  getAnnouncementMenu,
  isAnnouncementFresh,
  markMenuAnnouncementsSeen,
  readMenuSeenKeys,
} from '../../helpers/announcements';
import { mergeAdminConfig } from './useSidebar';

// 当前用户在左侧能不能看到这个菜单（站点开关 + 角色）
export const canSeeMenu = (key, status) => {
  const menu = getAnnouncementMenu(key);
  if (!menu) return false;
  if (menu.role === 'admin' && !isAdmin()) return false;
  if (key === 'ticket' && (!status?.ticket_enabled || isAdmin())) return false;
  if (key === 'invoice' && status?.invoice_enabled === false && !isAdmin()) {
    return false;
  }
  let config = null;
  try {
    config = JSON.parse(status?.SidebarModulesAdmin || 'null');
  } catch (_) {
    config = null;
  }
  const section = mergeAdminConfig(config)[menu.section];
  return Boolean(section?.enabled && section[key]);
};

// 左侧菜单红点：公告关联了某个菜单，打开过这个菜单后红点消失
export const useMenuDots = () => {
  const [statusState] = useContext(StatusContext);
  const [userState] = useContext(UserContext);
  const status = statusState?.status;
  const userId = userState?.user?.id;
  const [seen, setSeen] = useState(readMenuSeenKeys);

  useEffect(() => {
    const sync = () => setSeen(readMenuSeenKeys());
    window.addEventListener(ANNOUNCEMENT_CHANGE_EVENT, sync);
    return () => window.removeEventListener(ANNOUNCEMENT_CHANGE_EVENT, sync);
  }, []);

  const items = useMemo(
    () =>
      (status?.announcements || []).filter(
        (item) =>
          item.menu &&
          isAnnouncementFresh(item) &&
          canSeeMenu(item.menu, status),
      ),
    [status, userId],
  );

  const dots = useMemo(
    () =>
      new Set(
        items
          .filter((item) => !seen.has(getAnnouncementKey(item)))
          .map((item) => item.menu),
      ),
    [items, seen],
  );

  const markMenuSeen = useCallback(
    (key) => markMenuAnnouncementsSeen(items.filter((i) => i.menu === key)),
    [items],
  );

  return { dots, markMenuSeen };
};
