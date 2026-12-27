/*
Copyright (C) 2025 QuantumNous
*/

import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Spin } from '@douyinfe/semi-ui';
import { API } from '../../helpers';
import {
  LOTTERY_ADMIN_ROUTE,
  LOTTERY_ADMIN_SRC,
  LOTTERY_HISTORY_SRC,
  LOTTERY_WHEEL_SRC,
} from '../../constants/lottery.constants';

// 抽奖各页是 public/lottery 下的静态页，用同源 iframe 放进控制台内容区。
// iframe 内的链接通过 window.__newapiLotteryNavigate 交给控制台路由。
const LotteryFrame = ({ src, title, immersive = false }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    window.__newapiLotteryNavigate = (to) => navigate(to);
    return () => {
      delete window.__newapiLotteryNavigate;
    };
  }, [navigate]);

  // 奖项和次数跟 iframe 同时开始请求，页面脚本就绪后直接取用（lottery.js 用一次就清掉）
  useEffect(() => {
    const request = API.get('/api/lottery', {
      skipErrorHandler: true,
      disableDuplicate: true,
    });
    request.catch(() => {});
    window.__newapiLotteryPrefetch = request;
    window.__newapiLotteryReady = () => setLoading(false);
    return () => {
      delete window.__newapiLotteryPrefetch;
      delete window.__newapiLotteryReady;
    };
  }, []);

  return (
    <div className={`lz-embed${immersive ? ' is-immersive' : ''}`}>
      {loading && (
        <div className='lz-embed-loading'>
          <Spin size='large' />
        </div>
      )}
      <iframe
        className='lz-embed-frame'
        src={src}
        title={title}
        allow='autoplay; clipboard-write'
        onLoad={() => setLoading(false)}
      />
    </div>
  );
};

export const LotteryPage = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const isHistory =
    new URLSearchParams(location.search).get('view') === 'history';

  // 画面铺满窗口，左侧菜单和顶栏变透明浮在上面（样式见 lottery-ui.css）
  useLayoutEffect(() => {
    document.body.classList.add('lottery-immersive');
    return () =>
      document.body.classList.remove('lottery-immersive', 'lottery-scrolled');
  }, []);

  // key 跟随每次跳转：再点一次入口会重新加载，次数保持最新
  return (
    <LotteryFrame
      key={location.key}
      src={isHistory ? LOTTERY_HISTORY_SRC : LOTTERY_WHEEL_SRC}
      title={t('幸运抽奖')}
      immersive
    />
  );
};

export const LotteryAdminPage = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  // 只在首次进入时读地址里的标签，之后切换标签只改地址、不重载 iframe
  const [src] = useState(() => `${LOTTERY_ADMIN_SRC}${location.search}`);

  useEffect(() => {
    window.__newapiLotteryView = (view) =>
      navigate(
        view === 'overview'
          ? LOTTERY_ADMIN_ROUTE
          : `${LOTTERY_ADMIN_ROUTE}?view=${encodeURIComponent(view)}`,
        { replace: true },
      );
    return () => {
      delete window.__newapiLotteryView;
    };
  }, [navigate]);

  return <LotteryFrame src={src} title={t('抽奖管理')} />;
};

export default LotteryPage;
