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

export const LOTTERY_USER_ROUTE = '/console/lottery';
export const LOTTERY_ADMIN_ROUTE = '/console/lottery-admin';
export const LOTTERY_WHEEL_SRC = '/lottery/wheel.html?play=1';
export const LOTTERY_HISTORY_SRC = '/lottery/history.html';
export const LOTTERY_ADMIN_SRC = '/lottery/admin.html';

// 抽奖入口：管理员进抽奖管理，其他人进抽奖页
export function lotteryEntryRoute() {
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    return Number(user?.role) >= 10 ? LOTTERY_ADMIN_ROUTE : LOTTERY_USER_ROUTE;
  } catch (e) {
    return LOTTERY_USER_ROUTE;
  }
}

// 顶栏图标每个控制台页面都要加载，用小尺寸 webp；带 ?v= 的才会被 nginx 长期缓存
export const LOTTERY_MACHINE_SRC = '/lottery/assets/hdr-machine.webp?v=1';
export const LOTTERY_REEL_SRC = '/lottery/assets/hdr-reel.webp?v=1';
// 次数到账弹窗
export const LOTTERY_GRANT_REEL_SRC = '/lottery/assets/grant-reel.webp?v=1';
export const LOTTERY_TICKET_SRC = '/lottery/assets/grant-ticket.webp?v=1';
export const LOTTERY_WHEEL_FRAME_SRC = '/lottery/assets/grant-frame.webp?v=1';

let wheelPrefetched = false;

// 鼠标移到抽奖入口、或弹出到账提醒时，提前下载抽奖页的脚本、样式和转盘图。
// 文件清单直接从 wheel.html 里读，版本号不用在这里再写一份。
export async function prefetchLotteryWheel() {
  if (wheelPrefetched) return;
  wheelPrefetched = true;
  try {
    const base = new URL(LOTTERY_WHEEL_SRC, window.location.origin);
    const html = await (await fetch(base)).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const urls = new Set();
    doc
      .querySelectorAll('link[rel="preload"][href], script[src]')
      .forEach((el) => {
        urls.add(
          new URL(el.getAttribute('href') || el.getAttribute('src'), base).href,
        );
      });
    urls.forEach((href) => {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = href;
      document.head.appendChild(link);
    });
  } catch (e) {
    wheelPrefetched = false;
  }
}

export const LOTTERY_GRANT_SEEN_PREFIX = 'synai996.lottery.grant.seen.';
export const LOTTERY_GRANT_MUTE_PREFIX = 'synai996.lottery.grant.mute.';
export const LOTTERY_GRANT_FRESH_MS = 20 * 60 * 1000;

export function lotteryGrantSeenKey(userId) {
  return `${LOTTERY_GRANT_SEEN_PREFIX}${userId}`;
}

export function lotteryGrantMuteKey(userId) {
  return `${LOTTERY_GRANT_MUTE_PREFIX}${userId}`;
}

export function isLotteryGrantMuted(userId) {
  try {
    return localStorage.getItem(lotteryGrantMuteKey(userId)) === '1';
  } catch (e) {
    return false;
  }
}

export function writeLotteryGrantMuted(userId) {
  try {
    localStorage.setItem(lotteryGrantMuteKey(userId), '1');
  } catch (e) {
    // ignore
  }
}

export function readLotteryGrantSeen(userId) {
  try {
    return Number(localStorage.getItem(lotteryGrantSeenKey(userId)) || 0);
  } catch (e) {
    return 0;
  }
}

export function writeLotteryGrantSeen(userId, logId) {
  try {
    localStorage.setItem(lotteryGrantSeenKey(userId), String(logId));
  } catch (e) {
    // ignore
  }
}

export const LOTTERY_GIFT_SEEN_PREFIX = 'synai996.lottery.gift.seen.v2.';
export const LOTTERY_GIFT_NOTICE_SEEN_PREFIX = 'synai996.lottery.gift.notice.seen.';

export function lotteryGiftNoticeSeenKey(userId) {
  return `${LOTTERY_GIFT_NOTICE_SEEN_PREFIX}${userId}`;
}

export function readLotteryGiftNoticeSeen(userId) {
  try {
    return Number(localStorage.getItem(lotteryGiftNoticeSeenKey(userId)) || 0);
  } catch (e) {
    return 0;
  }
}

export function writeLotteryGiftNoticeSeen(userId, logId) {
  if (!userId || !logId) {
    return;
  }
  try {
    const prev = readLotteryGiftNoticeSeen(userId);
    localStorage.setItem(
      lotteryGiftNoticeSeenKey(userId),
      String(Math.max(prev, Number(logId) || 0)),
    );
  } catch (e) {
    // ignore
  }
}

export function lotteryGiftPeriod(now = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date(now));
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  if (!year || !month) {
    return '';
  }
  return `${year}-${month}`;
}

export function lotteryGiftSeenKey(userId) {
  return `${LOTTERY_GIFT_SEEN_PREFIX}${userId}`;
}

export function isLotteryGiftSeen(userId, period = lotteryGiftPeriod()) {
  if (!userId || !period) {
    return false;
  }
  try {
    return localStorage.getItem(lotteryGiftSeenKey(userId)) === period;
  } catch (e) {
    return false;
  }
}

export function writeLotteryGiftSeen(userId, period = lotteryGiftPeriod()) {
  if (!userId || !period) {
    return;
  }
  try {
    localStorage.setItem(lotteryGiftSeenKey(userId), period);
  } catch (e) {
    // ignore
  }
}

export function isLotteryGiftPreview() {
  try {
    return new URLSearchParams(window.location.search).get('lottery_gift') === '1';
  } catch (e) {
    return false;
  }
}

export function shouldSkipLotteryGiftPath(pathname = '') {
  return (
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/reset') ||
    pathname.startsWith('/oauth')
  );
}
