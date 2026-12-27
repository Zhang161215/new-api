import {
  ANNOUNCEMENT_MENUS,
  CONSOLE_ROUTER_MAP,
} from '../constants/consoleMenus';

// 已读记录都存在浏览器里：公告已读（铃铛数字、弹窗共用）和菜单红点已看
const READ_KEY = 'notice_read_keys';
const MENU_SEEN_KEY = 'notice_menu_seen_keys';
export const ANNOUNCEMENT_CHANGE_EVENT = 'announcement-state-change';

// 弹窗和红点只对最近 14 天的公告生效，新注册的用户不会被一堆旧公告打扰
export const ANNOUNCEMENT_FRESH_DAYS = 14;
const FRESH_MS = ANNOUNCEMENT_FRESH_DAYS * 86400 * 1000;

export const getAnnouncementKey = (a) =>
  `${a?.publishDate || ''}-${(a?.content || '').slice(0, 30)}`;

const readKeys = (storageKey) => {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey));
    return new Set(Array.isArray(list) ? list : []);
  } catch (_) {
    return new Set();
  }
};

const addKeys = (storageKey, items) => {
  if (!items.length) return;
  const merged = readKeys(storageKey);
  const before = merged.size;
  items.forEach((item) => merged.add(getAnnouncementKey(item)));
  if (merged.size === before) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify([...merged]));
  } catch (_) {
    // 存不下就算了，下次再提醒一遍
  }
  window.dispatchEvent(new Event(ANNOUNCEMENT_CHANGE_EVENT));
};

export const readAnnouncementKeys = () => readKeys(READ_KEY);
export const markAnnouncementsRead = (items) => addKeys(READ_KEY, items);
export const readMenuSeenKeys = () => readKeys(MENU_SEEN_KEY);
export const markMenuAnnouncementsSeen = (items) =>
  addKeys(MENU_SEEN_KEY, items);

export const isAnnouncementFresh = (item, now = Date.now()) => {
  const at = new Date(item?.publishDate || '').getTime();
  return Number.isFinite(at) && at <= now && now - at < FRESH_MS;
};

export const getAnnouncementMenu = (key) =>
  ANNOUNCEMENT_MENUS.find((menu) => menu.key === key);

export const getMenuPath = (key) => CONSOLE_ROUTER_MAP[key];
