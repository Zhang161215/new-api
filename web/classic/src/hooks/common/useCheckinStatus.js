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

/*
签到状态：顶栏按钮和个人设置页的签到卡片共用一份，只请求一次，在一处签到后另一处立即更新。
页面开着过了零点，回到页面时重新取。
*/

import { useEffect, useSyncExternalStore } from 'react';
import { API } from '../../helpers';

let state = { userId: null, day: '', data: null };
let pending = null;
const listeners = new Set();

const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const commit = (next) => {
  state = next;
  listeners.forEach((fn) => fn());
};

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const load = (userId) => {
  const day = today();
  if (state.userId === userId && state.day === day && state.data) return;
  const key = `${userId}|${day}`;
  if (pending === key) return;
  pending = key;
  API.get(`/api/user/checkin?month=${day.slice(0, 7)}`, {
    skipErrorHandler: true,
  })
    .then((res) => {
      if (pending === key && res?.data?.success) {
        commit({ userId, day, data: res.data.data });
      }
    })
    .catch(() => {
      // 状态拿不到不影响打开弹窗，弹窗里会再取一次
    })
    .finally(() => {
      if (pending === key) pending = null;
    });
};

export const setCheckinStatus = (userId, data) =>
  commit({ userId, day: today(), data });

export const useCheckinStatus = (userId, enabled) => {
  const snap = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (!enabled || !userId) return undefined;
    load(userId);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load(userId);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [userId, enabled]);
  return enabled && snap.userId === userId ? snap.data : null;
};
