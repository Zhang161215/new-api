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
本站：备用人机验证（算力验证）的求解器，配合后端 middleware/pow-captcha.go

找一个 nonce，使 SHA256("<salt>:<nonce>") 的前 bits 位都是 0。
- 用纯 JS 的 SHA-256：http 页面没有 crypto.subtle，而且逐个 await 反而慢得多。
  输入最多 29 字节，只算一个分组；难度不超过 26 位，所以只需要第一个字 H0。
- 放在 Web Worker 里算，页面不卡；Worker 起不来（老的内置浏览器等）就在主线程分段算。
- Worker 源码写成字符串、用 ES5 语法：避免打包器改写，也照顾老内核。
*/

const SHA256_CORE = `
var K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];
for (var ki = 0; ki < 64; ki++) K[ki] = K[ki] | 0;
var W = new Array(64);

// 返回 SHA256(msg) 的第一个 32 位字（msg 为 ASCII，长度不超过 55）
function sha256H0(msg) {
  var len = msg.length, i;
  for (i = 0; i < 16; i++) W[i] = 0;
  for (i = 0; i < len; i++) W[i >> 2] |= msg.charCodeAt(i) << (24 - (i & 3) * 8);
  W[len >> 2] |= 0x80 << (24 - (len & 3) * 8);
  W[15] = len * 8;
  for (i = 16; i < 64; i++) {
    var w15 = W[i - 15], w2 = W[i - 2];
    var s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
    var s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  var a = 0x6a09e667 | 0, b = 0xbb67ae85 | 0, c = 0x3c6ef372 | 0, d = 0xa54ff53a | 0;
  var e = 0x510e527f | 0, f = 0x9b05688c | 0, g = 0x1f83d9ab | 0, h = 0x5be0cd19 | 0;
  for (i = 0; i < 64; i++) {
    var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    var ch = (e & f) ^ (~e & g);
    var t1 = (h + S1 + ch + K[i] + W[i]) | 0;
    var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    var maj = (a & b) ^ (a & c) ^ (b & c);
    var t2 = (S0 + maj) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  return (a + 0x6a09e667) | 0;
}

// 从 start 开始试 count 个 nonce，找到返回 nonce，否则返回 -1
function searchPow(prefix, bits, start, count) {
  var shift = 32 - bits;
  for (var n = start, end = start + count; n < end; n++) {
    if ((sha256H0(prefix + n) >>> shift) === 0) return n;
  }
  return -1;
}
`;

const WORKER_SRC = `${SHA256_CORE}
self.onmessage = function (ev) {
  var prefix = ev.data.salt + ':', bits = ev.data.bits, step = 20000, n = 0;
  while (n < 0x7fffffff) {
    var hit = searchPow(prefix, bits, n, step);
    if (hit >= 0) { self.postMessage({ nonce: hit, tried: hit + 1 }); return; }
    n += step;
    self.postMessage({ tried: n });
  }
  self.postMessage({ error: 'exhausted' });
};
`;

let coreFns = null;
function mainThreadCore() {
  if (!coreFns) {
    // eslint-disable-next-line no-new-func
    coreFns = new Function(
      `${SHA256_CORE}; return { sha256H0: sha256H0, searchPow: searchPow };`,
    )();
  }
  return coreFns;
}

function solveOnMainThread(salt, bits, onProgress, signal) {
  const { searchPow } = mainThreadCore();
  const prefix = `${salt}:`;
  const step = 5000;
  return new Promise((resolve, reject) => {
    let n = 0;
    const tick = () => {
      if (signal?.aborted) {
        reject(new Error('aborted'));
        return;
      }
      const hit = searchPow(prefix, bits, n, step);
      if (hit >= 0) {
        resolve(hit);
        return;
      }
      n += step;
      onProgress?.(n);
      setTimeout(tick, 0);
    };
    tick();
  });
}

/**
 * 求解备用验证题。
 * @param {string} salt
 * @param {number} bits
 * @param {{ onProgress?: (tried: number) => void, signal?: AbortSignal, timeoutMs?: number }} [opts]
 * @returns {Promise<number>} nonce
 */
export function solvePow(salt, bits, opts = {}) {
  const { onProgress, signal, timeoutMs = 90000 } = opts;
  return new Promise((resolve, reject) => {
    let worker = null;
    let url = null;
    let done = false;
    const cleanup = () => {
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      if (worker) worker.terminate();
      if (url) URL.revokeObjectURL(url);
    };
    const finish = (err, nonce) => {
      if (done) return;
      cleanup();
      if (err) reject(err);
      else resolve(nonce);
    };
    const onAbort = () => finish(new Error('aborted'));
    const timer = setTimeout(() => finish(new Error('timeout')), timeoutMs);
    signal?.addEventListener?.('abort', onAbort);

    const fallback = () => {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      solveOnMainThread(salt, bits, onProgress, signal).then(
        (n) => finish(null, n),
        (e) => finish(e),
      );
    };

    try {
      url = URL.createObjectURL(
        new Blob([WORKER_SRC], { type: 'application/javascript' }),
      );
      worker = new Worker(url);
    } catch {
      fallback();
      return;
    }
    worker.onmessage = (ev) => {
      const d = ev.data || {};
      if (typeof d.nonce === 'number') finish(null, d.nonce);
      else if (d.error) finish(new Error(d.error));
      else if (d.tried) onProgress?.(d.tried);
    };
    // Worker 被安全策略拦下或脚本出错：改在主线程算
    worker.onerror = (e) => {
      e?.preventDefault?.();
      if (!done) fallback();
    };
    worker.postMessage({ salt, bits });
  });
}

// 仅供测试：暴露核心哈希函数
export function __powCoreForTest() {
  return mainThreadCore();
}
