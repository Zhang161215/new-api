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

import { lazy } from 'react';

const RELOAD_KEY = 'chunk-reload-at';
const RELOAD_GAP = 60 * 1000;

// 发版后旧页面引用的分包可能已不存在：自动刷新一次拿新版本。
// 一分钟内只刷一次，仍失败就抛给 ErrorBoundary，避免无限刷新。
function reloadOnce() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < RELOAD_GAP) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export function lazyPage(load) {
  const Page = lazy(() =>
    load().catch((error) => {
      if (navigator.onLine !== false && reloadOnce()) {
        return new Promise(() => {});
      }
      throw error;
    }),
  );
  Page.preload = load;
  return Page;
}

// 首屏空闲后逐个预取常用页面，点菜单时不用再等下载。
export function preloadPages(pages) {
  const connection = navigator.connection;
  if (connection?.saveData || /2g/.test(connection?.effectiveType || '')) {
    return () => {};
  }
  let cancelled = false;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  const next = (index) => {
    if (cancelled || index >= pages.length) return;
    idle(() => {
      if (cancelled) return;
      pages[index]
        .preload()
        .catch(() => {})
        .then(() => next(index + 1));
    });
  };
  const timer = setTimeout(() => next(0), 2000);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
