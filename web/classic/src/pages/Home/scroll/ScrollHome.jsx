import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { useNavigate } from 'react-router-dom';
import BrandWordmark from '../../../components/layout/BrandWordmark';
import { getSystemName } from '../../../helpers';
import { SCROLL_HOME_MARKUP } from './markup';
import { mountScrollHome } from './engine';
import './home-scroll.css';

// React 19 只要 dangerouslySetInnerHTML 换了新对象就会重写 innerHTML。
// 父组件一重渲染，engine 挂好的翻牌、事件监听就全被冲掉，所以这个对象必须固定。
const SCROLL_HOME_HTML = { __html: SCROLL_HOME_MARKUP };

// 首页导航是静态 HTML，站名字标单独挂一个小 root；每次用新节点，重复挂载互不影响。
function mountBrandName(host, name) {
  const target = host?.querySelector('#sx-brand-name');
  if (!target) return () => {};
  const node = document.createElement('span');
  target.replaceChildren(node);
  const root = createRoot(node);
  root.render(<BrandWordmark name={name} fallback={name} />);
  return () => setTimeout(() => root.unmount());
}

const ScrollHome = ({ docsUrl, siteUrl, systemName }) => {
  const hostRef = useRef(null);
  const navigate = useNavigate();
  const rawName = systemName || getSystemName() || 'Synai996';
  const displayName = rawName === 'New API' ? 'Synai996' : rawName;

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.classList.add('sx-home-page');
    body.classList.add('sx-home-active', 'nx-home-active');
    let stop = () => {};
    const unmountBrand = mountBrandName(hostRef.current, displayName);
    try {
      stop =
        mountScrollHome(hostRef.current, {
          launchedAt: '2025-12-03T00:00:00+08:00',
          siteUrl: 'https://synai996.space/',
          apiBaseUrl: siteUrl || `${window.location.origin}/`,
          startUrl: '/console',
          rechargeUrl: '/console/topup',
          subscriptionUrl: '/console/topup',
          pricingUrl: '/pricing',
          tutorialUrl: docsUrl || 'https://doc.synai996.space/',
          logo: '/synai-logo.png?v=20261227',
          systemName: displayName,
          showDemoSettings: false,
          navigate: (url) => navigate(url),
        }) || (() => {});
    } catch (error) {
      console.error('scroll home init failed', error);
    }
    return () => {
      stop?.();
      unmountBrand();
      html.classList.remove('sx-home-page');
      body.classList.remove('sx-home-active', 'nx-home-active');
      delete body.dataset.homeTheme;
    };
  }, [displayName, docsUrl, navigate, siteUrl]);

  return (
    <div
      className='sx-home'
      ref={hostRef}
      dangerouslySetInnerHTML={SCROLL_HOME_HTML}
    />
  );
};

export default ScrollHome;
