/*
本站：Cloudflare Turnstile 人机验证框（替代 react-turnstile）
- react-turnstile 的脚本加载失败一次就永久停在「加载中」、不再重试，只能整页刷新；也没有超时，页面一片空白。
  国内到 challenges.cloudflare.com 丢包时，用户看到的就是「人机验证不显示、无法登录」。
- 这里全站共用一个加载器：10 秒超时、失败自动重试 1 次、之后给「重新加载」按钮；脚本晚到也会自动恢复。
- 验证出错显示错误码；token 过期 / 交互超时由 Turnstile 自动刷新，同时通知外层清掉旧 token。
- 外层仍用 key 重新挂载来换新 token（每个 token 只能用一次）。
- 12-06：Cloudflare 加载失败、一直转圈（15 秒没结果）或连续报错 2 次时，自动切到本站的备用算力验证
  （浏览器后台算 1~3 秒，用户不用操作，后端见 middleware/pow-captcha.go）。token 以 pow1. 开头，
  外层照常放进 turnstile 参数提交，7 处调用都不用改。本页切过一次之后，之后再挂载直接走备用验证。
- 12-09：Cloudflare 脚本加载成功、但验证框（iframe）一直空白时，用户什么也看不到，等不到 15 秒就关掉重开，
  每次重开又从头空等（工单 TK-20261209-0001，签到一直签不上）。改为：3 秒还没通过就在下面给「改用本站验证」按钮，
  自动切换缩短到 8 秒。
*/

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import '../auth/auth-polish.css';
import { solvePow } from './powSolver';

const { Text } = Typography;

const ONLOAD_CALLBACK = '__synaiTurnstileOnLoad';
const SCRIPT_BASE =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=';
const SCRIPT_ATTR = 'data-synai-turnstile';
const LOAD_TIMEOUT_MS = 10000;
const AUTO_RETRIES = 1;
const STALL_HINT_MS = 8000;
const MANUAL_SWITCH_MS = 3000;
const POW_SWITCH_AFTER_ERRORS = 2;
const POW_API =
  (import.meta.env.VITE_REACT_APP_SERVER_URL || '') + '/api/captcha/pow';

// 本页 Cloudflare 失败过一次，就不再每次等 20 秒超时，直接走备用验证
let preferPow = false;

let loadPromise = null;
let loadAttempt = 0;
let finishPending = null;
const readyListeners = new Set();

function turnstileReady() {
  return typeof window !== 'undefined' && !!window.turnstile?.render;
}

// 每次加载的 onload 回调都指向这里：无论哪一次的脚本先到，都结束当前等待，
// 并通知还停在「重试中 / 加载失败」的验证框（超时后脚本才到也能自动恢复）。
function handleScriptLoaded() {
  finishPending?.();
  readyListeners.forEach((fn) => fn());
}

// 加载 api.js；失败或超时会 reject，并清空缓存的 promise，下次调用会重新插入脚本。
export function loadTurnstile() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('no window'));
  }
  if (turnstileReady()) return Promise.resolve(window.turnstile);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishPending = null;
      if (err) {
        loadPromise = null;
        reject(err);
      } else {
        resolve(window.turnstile);
      }
    };
    finishPending = () => finish();
    // 上一次失败的脚本标签先移除。重试要换一个网址：同一网址的请求还卡着时，
    // 浏览器会把新脚本并到那个请求上，等于没重试（实测）。所以每次用不同的 onload 回调名。
    document
      .querySelectorAll(`script[${SCRIPT_ATTR}]`)
      .forEach((el) => el.remove());
    loadAttempt += 1;
    const callbackName =
      loadAttempt === 1 ? ONLOAD_CALLBACK : `${ONLOAD_CALLBACK}${loadAttempt}`;
    window[callbackName] = handleScriptLoaded;
    const script = document.createElement('script');
    script.src = SCRIPT_BASE + callbackName;
    script.async = true;
    script.defer = true;
    script.setAttribute(SCRIPT_ATTR, '1');
    script.addEventListener('error', () => finish(new Error('load error')));
    const timer = setTimeout(
      () => finish(new Error('load timeout')),
      LOAD_TIMEOUT_MS,
    );
    document.head.appendChild(script);
  });
  return loadPromise;
}

const CloudflareBrandMark = () => (
  <div className='synai-cf-badge'>
    <span className='synai-cf-logo-row'>
      <svg width='22' height='12' viewBox='0 0 48 24' aria-hidden='true'>
        <path
          d='M35.8 18.8H11.4c-3.8 0-6.9-3-6.9-6.7 0-3.3 2.5-6.1 5.8-6.6C11.6 2.3 15 0 19.1 0c4.8 0 8.8 3.4 9.6 7.9.9-.4 1.9-.6 2.9-.6 3.7 0 6.8 2.8 7.1 6.4 2.7.4 4.8 2.6 4.8 5.1 0 0-.2 0-7.7 0z'
          fill='#F38020'
        />
        <path
          d='M39.5 18.8H26.4c.7-2.6 3.1-4.5 6-4.5 1 0 2 .2 2.8.7.6-1.9 2.4-3.3 4.5-3.3 2.6 0 4.8 2.1 4.8 4.7 0 .9-.3 1.8-.8 2.4h-4.2z'
          fill='#FAAE40'
        />
      </svg>
      <span className='synai-cf-wordmark'>CLOUDFLARE</span>
    </span>
    <span className='synai-cf-legal'>Turnstile · Privacy</span>
  </div>
);

/**
 * @param {string} sitekey
 * @param {(token: string) => void} onVerify 拿到 token
 * @param {() => void} [onExpire] token 失效（过期 / 交互超时 / 出错），外层应清空旧 token
 */
const TurnstileWidget = ({ sitekey, onVerify, onExpire, className = '' }) => {
  const { t } = useTranslation();
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const callbacksRef = useRef({ onVerify, onExpire });
  callbacksRef.current = { onVerify, onExpire };

  // loading | retrying | ready | pow（备用算力验证）
  const [phase, setPhase] = useState(
    preferPow ? 'pow' : turnstileReady() ? 'ready' : 'loading',
  );
  // solving | done | error
  const [powState, setPowState] = useState('solving');
  const [powSeq, setPowSeq] = useState(0);
  const errorCountRef = useRef(0);

  const switchToPow = useCallback(() => {
    preferPow = true;
    callbacksRef.current.onExpire?.();
    setPhase('pow');
    setPowSeq((v) => v + 1);
  }, []);
  const [errorCode, setErrorCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [showManualSwitch, setShowManualSwitch] = useState(false);
  const [renderSeq, setRenderSeq] = useState(0);

  const load = useCallback(async (retriesLeft) => {
    try {
      await loadTurnstile();
      setPhase('ready');
    } catch {
      // 重试期间上一次的脚本晚到了：已经能用，不算失败。
      if (turnstileReady()) {
        setPhase('ready');
        return;
      }
      if (retriesLeft > 0) {
        setPhase('retrying');
        return load(retriesLeft - 1);
      }
      // Cloudflare 脚本重试后还是加载不了：改走备用验证
      switchToPow();
    }
  }, [switchToPow]);

  useEffect(() => {
    if (phase === 'loading') load(AUTO_RETRIES);
    // 只在挂载时自动加载；之后由「重新加载」按钮触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 重试中脚本晚到了，直接恢复（已经切到备用验证的不再切回去）。
  useEffect(() => {
    if (phase !== 'retrying') return undefined;
    const onReady = () => setPhase('ready');
    readyListeners.add(onReady);
    if (turnstileReady()) onReady();
    return () => readyListeners.delete(onReady);
  }, [phase]);

  // 脚本就绪后渲染验证框；renderSeq 变化（重新加载）时重新渲染。
  useEffect(() => {
    if (phase !== 'ready' || !sitekey || !containerRef.current) {
      return undefined;
    }
    const ts = window.turnstile;
    setErrorCode('');
    setVerified(false);
    setInteractive(false);
    setStalled(false);
    setShowManualSwitch(false);
    let id = null;
    try {
      id = ts.render(containerRef.current, {
        sitekey,
        retry: 'auto',
        'retry-interval': 3000,
        'refresh-expired': 'auto',
        'refresh-timeout': 'auto',
        callback: (token) => {
          setErrorCode('');
          setVerified(true);
          setStalled(false);
          callbacksRef.current.onVerify?.(token);
        },
        'expired-callback': () => {
          setVerified(false);
          callbacksRef.current.onExpire?.();
        },
        'timeout-callback': () => {
          setVerified(false);
          callbacksRef.current.onExpire?.();
        },
        'error-callback': (code) => {
          setVerified(false);
          setErrorCode(String(code || 'unknown'));
          callbacksRef.current.onExpire?.();
          // Turnstile 自己会每 3 秒重试；连续出错说明这个环境过不了，改走备用验证
          errorCountRef.current += 1;
          if (errorCountRef.current >= POW_SWITCH_AFTER_ERRORS) {
            setTimeout(switchToPow, 0);
          }
          return true;
        },
        'before-interactive-callback': () => setInteractive(true),
      });
      widgetIdRef.current = id;
    } catch {
      setErrorCode('render');
    }
    const stallTimer = setTimeout(() => setStalled(true), STALL_HINT_MS);
    const manualTimer = setTimeout(
      () => setShowManualSwitch(true),
      MANUAL_SWITCH_MS,
    );
    return () => {
      clearTimeout(stallTimer);
      clearTimeout(manualTimer);
      if (id != null) {
        try {
          ts.remove(id);
        } catch {
          // 已被移除
        }
      }
      widgetIdRef.current = null;
    };
  }, [phase, sitekey, renderSeq, switchToPow]);

  // 备用算力验证：领题 → 后台求解 → 交给外层；题目 5 分钟过期，提前 30 秒自动换一道。
  useEffect(() => {
    if (phase !== 'pow') return undefined;
    const ctrl = new AbortController();
    let refreshTimer = null;
    setPowState('solving');
    setVerified(false);
    (async () => {
      try {
        const res = await fetch(POW_API, {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: ctrl.signal,
        });
        const body = await res.json();
        const data = body?.data;
        if (!body?.success || !data?.salt || !data?.challenge) {
          throw new Error(body?.message || 'no challenge');
        }
        const nonce = await solvePow(data.salt, data.bits, {
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        setPowState('done');
        setVerified(true);
        callbacksRef.current.onVerify?.(`${data.challenge}.${nonce}`);
        const ttl = Number(data.ttl) || 300;
        refreshTimer = setTimeout(
          () => {
            callbacksRef.current.onExpire?.();
            setPowSeq((v) => v + 1);
          },
          Math.max(30, ttl - 30) * 1000,
        );
      } catch {
        if (!ctrl.signal.aborted) setPowState('error');
      }
    })();
    return () => {
      ctrl.abort();
      clearTimeout(refreshTimer);
    };
  }, [phase, powSeq]);

  const reload = () => {
    callbacksRef.current.onExpire?.();
    if (turnstileReady()) {
      setPhase('ready');
      setRenderSeq((v) => v + 1);
      return;
    }
    setPhase('loading');
    load(0);
  };

  const showStallHint =
    phase === 'ready' && stalled && !verified && !interactive && !errorCode;

  // 验证框渲染了但 8 秒没出结果（多半是 Cloudflare 的验证页加载不出来）：改走备用验证
  useEffect(() => {
    if (showStallHint) switchToPow();
  }, [showStallHint, switchToPow]);

  return (
    <div className={`synai-ts-wrap ${className}`}>
      {phase === 'ready' && (
        <div className='synai-ts-ready-wrap'>
          <div ref={containerRef} />
        </div>
      )}

      {(phase === 'loading' || phase === 'retrying') && (
        <div className='synai-ts-shell is-loading' role='status' aria-live='polite'>
          <div className='synai-ts-left'>
            <span className='synai-ts-orb-spin' aria-hidden='true' />
            <div className='synai-ts-copy'>
              <span className='synai-ts-title'>
                {phase === 'loading'
                  ? t('正在加载人机验证…')
                  : t('人机验证加载较慢，正在重试…')}
              </span>
              <span className='synai-ts-sub'>
                {t('自动校验环境，通常仅需 1–2 秒')}
              </span>
            </div>
          </div>
          <div className='synai-ts-right'>
            <CloudflareBrandMark />
          </div>
        </div>
      )}

      {phase === 'pow' && powState === 'solving' && (
        <div className='synai-ts-shell is-loading' role='status' aria-live='polite'>
          <div className='synai-ts-left'>
            <span className='synai-ts-orb-spin' aria-hidden='true' />
            <div className='synai-ts-copy'>
              <span className='synai-ts-title'>{t('正在进行备用验证…')}</span>
              <span className='synai-ts-sub'>
                {t('Cloudflare 验证加载不了，已自动切换为本站验证，几秒内完成')}
              </span>
            </div>
          </div>
          <div className='synai-ts-right'>
            <span className='synai-ts-site-badge'>{t('本站验证')}</span>
          </div>
        </div>
      )}

      {phase === 'pow' && powState === 'done' && (
        <div className='synai-ts-shell is-done' role='status' aria-live='polite'>
          <div className='synai-ts-left'>
            <span className='synai-ts-ok-icon' aria-hidden='true'>
              <svg
                width='14'
                height='14'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='3'
                strokeLinecap='round'
                strokeLinejoin='round'
              >
                <path d='M5 12.5l4.5 4.5L19 7.5' />
              </svg>
            </span>
            <div className='synai-ts-copy'>
              <span className='synai-ts-title'>{t('验证通过')}</span>
              <span className='synai-ts-sub'>{t('已通过本站备用验证')}</span>
            </div>
          </div>
          <div className='synai-ts-right'>
            <span className='synai-ts-site-badge'>{t('本站验证')}</span>
          </div>
        </div>
      )}

      {phase === 'pow' && powState === 'error' && (
        <div className='synai-ts-shell is-failed' role='alert'>
          <div className='synai-ts-left'>
            <span className='synai-ts-warn-icon' aria-hidden='true'>
              <svg
                width='14'
                height='14'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='2.5'
                strokeLinecap='round'
              >
                <path d='M12 8v5m0 4h.01' />
              </svg>
            </span>
            <div className='synai-ts-copy'>
              <span className='synai-ts-title'>{t('人机验证加载失败')}</span>
              <span className='synai-ts-sub'>
                {t('备用验证也没有完成，请点击重试；仍然不行请刷新页面或更换网络。')}
              </span>
            </div>
          </div>
          <div className='synai-ts-failed-actions'>
            <span className='synai-ts-site-badge'>{t('本站验证')}</span>
            <button
              type='button'
              className='synai-ts-retry-btn'
              onClick={() => setPowSeq((v) => v + 1)}
            >
              {t('重试')}
            </button>
          </div>
        </div>
      )}

      {/* 3 秒还没通过（验证框空白、一直转圈、出错或勾选框过不去）：给用户一个手动切换的出口 */}
      {phase === 'ready' && !verified && (errorCode || showManualSwitch) && (
        <div className='synai-ts-stall-bar'>
          <Text type={errorCode ? 'warning' : 'tertiary'} size='small'>
            {errorCode
              ? t('人机验证出错（错误码 {{code}}）', { code: errorCode })
              : t('验证框没出来或过不去？')}
          </Text>
          <Button size='small' theme='borderless' onClick={switchToPow}>
            {t('改用本站验证')}
          </Button>
          {errorCode && (
            <Button size='small' theme='borderless' onClick={reload}>
              {t('重新加载')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

export default TurnstileWidget;
