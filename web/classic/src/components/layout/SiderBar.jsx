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

import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getLucideIcon } from '../../helpers/render';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useIsMobile } from '../../hooks/common/useIsMobile';
import { useSidebarCollapsed } from '../../hooks/common/useSidebarCollapsed';
import { readCachedStatus, useSidebar } from '../../hooks/common/useSidebar';
import { useMinimumLoadingTime } from '../../hooks/common/useMinimumLoadingTime';
import { API, isAdmin, isRoot, showError } from '../../helpers';
import { StatusContext } from '../../context/Status';
import { TICKET_BADGE_EVENT } from '../../pages/Ticket/ticketUtils';
import { INVOICE_BADGE_EVENT } from '../../pages/Invoice/invoiceUtils';
import { prefetchLotteryWheel } from '../../constants/lottery.constants';
import SkeletonWrapper from './components/SkeletonWrapper';

import { Nav, Divider, Tooltip } from '@douyinfe/semi-ui';

const routerMap = {
  home: '/',
  channel: '/console/channel',
  token: '/console/token',
  redemption: '/console/redemption',
  lottery: '/console/lottery-admin',
  luckyDraw: '/console/lottery',
  topup: '/console/topup',
  invite: '/console/invite',
  invoice: '/console/invoice',
  invoiceAdmin: '/console/invoice-admin',
  ticket: '/console/ticket',
  ticketAdmin: '/console/ticket-admin',
  user: '/console/user',
  dailyRanking: '/console/daily-ranking',
  subscription: '/console/subscription',
  log: '/console/log',
  health: '/console/health',
  midjourney: '/console/midjourney',
  promptAudit: '/console/prompt-audit',
  setting: '/console/setting',
  about: '/about',
  overview: '/console',
  detail: '/console/dashboard',
  pricing: '/pricing',
  task: '/console/task',
  models: '/console/models',
  deployment: '/console/deployment',
  playground: '/console/playground',
  personal: '/console/personal',
};

const SiderBar = ({ onNavigate = () => {} }) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [userCollapsed, toggleCollapsed] = useSidebarCollapsed();
  // 手机上是抽屉，始终展开
  const collapsed = userCollapsed && !isMobile;
  const {
    isModuleVisible,
    hasSectionVisibleModules,
    loading: sidebarLoading,
  } = useSidebar();

  const showSkeleton = useMinimumLoadingTime(sidebarLoading, 200);

  const [selectedKeys, setSelectedKeys] = useState(['home']);
  const [chatItems, setChatItems] = useState([]);
  const [openedKeys, setOpenedKeys] = useState([]);
  const location = useLocation();
  const [routerMapState, setRouterMapState] = useState(routerMap);
  const [statusState] = useContext(StatusContext);
  // 接口返回前用上次的站点配置，避免工单、开票入口刷新时闪一下
  const [cachedStatus] = useState(readCachedStatus);
  const siteStatus = statusState?.status || cachedStatus;
  const ticketEnabled = Boolean(siteStatus?.ticket_enabled);
  const invoiceEnabled = siteStatus?.invoice_enabled !== false;
  const [ticketUnread, setTicketUnread] = useState(0);
  const [adminTicketPending, setAdminTicketPending] = useState(0);
  const [adminInvoicePending, setAdminInvoicePending] = useState(0);

  const fetchTicketBadges = useCallback(async () => {
    const loggedIn = Boolean(localStorage.getItem('user'));
    if (!loggedIn) {
      setTicketUnread(0);
      setAdminTicketPending(0);
      setAdminInvoicePending(0);
      return;
    }

    // 管理员是处理工单的一方，侧边栏不显示「我的工单」，也就不用拉用户侧未读数
    if (ticketEnabled && !isAdmin()) {
      try {
        const res = await API.get('/api/ticket/self/unread', {
          skipErrorHandler: true,
        });
        if (res?.data?.success) {
          setTicketUnread(Number(res.data.data?.count || 0));
        }
      } catch (_) {
        // Ignore silent polling errors
      }
    } else {
      setTicketUnread(0);
    }

    if (isAdmin()) {
      try {
        const res = await API.get('/api/ticket/admin/stats', {
          skipErrorHandler: true,
        });
        if (res?.data?.success) {
          setAdminTicketPending(Number(res.data.data?.pending || 0));
        }
      } catch (_) {
        // Ignore silent polling errors
      }
      try {
        const invRes = await API.get('/api/invoice/admin/stats', {
          skipErrorHandler: true,
        });
        if (invRes?.data?.success) {
          setAdminInvoicePending(
            Number(invRes.data.data?.pending_review_count || 0),
          );
        }
      } catch (_) {
        // Ignore silent polling errors
      }
    } else {
      setAdminTicketPending(0);
      setAdminInvoicePending(0);
    }
  }, [ticketEnabled]);

  useEffect(() => {
    fetchTicketBadges();
  }, [fetchTicketBadges, location.pathname]);

  useEffect(() => {
    // 标签页在后台时不轮询角标，切回来后路由或下一次轮询会补上
    const timer = setInterval(() => {
      if (!document.hidden) fetchTicketBadges();
    }, 60000);
    const handleRefresh = () => fetchTicketBadges();
    window.addEventListener(TICKET_BADGE_EVENT, handleRefresh);
    window.addEventListener(INVOICE_BADGE_EVENT, handleRefresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(TICKET_BADGE_EVENT, handleRefresh);
      window.removeEventListener(INVOICE_BADGE_EVENT, handleRefresh);
    };
  }, [fetchTicketBadges]);

  const workspaceItems = useMemo(() => {
    const items = [
      {
        text: t('概览'),
        itemKey: 'overview',
        to: '/console',
      },
      {
        text: t('数据看板'),
        itemKey: 'detail',
        to: '/console/dashboard',
        className:
          localStorage.getItem('enable_data_export') === 'true'
            ? ''
            : 'tableHiddle',
      },
      {
        text: t('令牌管理'),
        itemKey: 'token',
        to: '/token',
      },
      {
        text: t('使用日志'),
        itemKey: 'log',
        to: '/log',
      },
      {
        text: t('渠道状态'),
        itemKey: 'health',
        to: '/console/health',
      },
      {
        text: t('运营总览'),
        itemKey: 'dailyRanking',
        to: '/daily-ranking',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('绘图日志'),
        itemKey: 'midjourney',
        to: '/midjourney',
        className:
          localStorage.getItem('enable_drawing') === 'true'
            ? ''
            : 'tableHiddle',
      },
      {
        text: t('任务日志'),
        itemKey: 'task',
        to: '/task',
        className:
          localStorage.getItem('enable_task') === 'true' ? '' : 'tableHiddle',
      },
    ];

    // 根据配置过滤项目
    const filteredItems = items.filter((item) => {
      const configVisible = isModuleVisible('console', item.itemKey);
      return configVisible;
    });

    return filteredItems;
  }, [
    localStorage.getItem('enable_data_export'),
    localStorage.getItem('enable_drawing'),
    localStorage.getItem('enable_task'),
    t,
    isModuleVisible,
  ]);

  const financeItems = useMemo(() => {
    const items = [
      {
        text: t('钱包管理'),
        itemKey: 'topup',
        to: '/topup',
      },
      {
        text: t('邀请返利'),
        itemKey: 'invite',
        to: '/invite',
      },
      {
        text: t('幸运抽奖'),
        itemKey: 'luckyDraw',
        to: '/console/lottery',
      },
      {
        text: t('开票中心'),
        itemKey: 'invoice',
        to: '/console/invoice',
        className: invoiceEnabled || isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('我的工单'),
        itemKey: 'ticket',
        to: '/ticket',
        badge: ticketUnread,
        className: ticketEnabled && !isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('个人设置'),
        itemKey: 'personal',
        to: '/personal',
      },
    ];

    // 根据配置过滤项目
    const filteredItems = items.filter((item) => {
      const configVisible = isModuleVisible('personal', item.itemKey);
      return configVisible;
    });

    return filteredItems;
  }, [t, isModuleVisible, invoiceEnabled, ticketEnabled, ticketUnread]);

  const adminItems = useMemo(() => {
    const items = [
      {
        text: t('渠道管理'),
        itemKey: 'channel',
        to: '/channel',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('订阅管理'),
        itemKey: 'subscription',
        to: '/subscription',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('模型管理'),
        itemKey: 'models',
        to: '/console/models',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('模型部署'),
        itemKey: 'deployment',
        to: '/deployment',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('兑换码管理'),
        itemKey: 'redemption',
        to: '/redemption',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('用户管理'),
        itemKey: 'user',
        to: '/user',
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('工单管理'),
        itemKey: 'ticketAdmin',
        to: '/ticket-admin',
        badge: adminTicketPending,
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('开票管理'),
        itemKey: 'invoiceAdmin',
        to: '/console/invoice-admin',
        badge: adminInvoicePending,
        className: isAdmin() ? '' : 'tableHiddle',
      },
      {
        text: t('安全审核'),
        itemKey: 'promptAudit',
        to: '/prompt-audit',
        className: isRoot() ? '' : 'tableHiddle',
      },
      {
        text: t('系统设置'),
        itemKey: 'setting',
        to: '/setting',
        className: isRoot() ? '' : 'tableHiddle',
      },
    ];

    // 根据配置过滤项目
    const filteredItems = items.filter((item) => {
      const configVisible = isModuleVisible('admin', item.itemKey);
      return configVisible;
    });

    return filteredItems;
  }, [isAdmin(), isRoot(), t, isModuleVisible, adminTicketPending, adminInvoicePending]);

  const chatMenuItems = useMemo(() => {
    const items = [
      {
        text: t('操练场'),
        itemKey: 'playground',
        to: '/playground',
      },
      {
        text: t('聊天'),
        itemKey: 'chat',
        items: chatItems,
      },
    ];

    // 根据配置过滤项目
    const filteredItems = items.filter((item) => {
      const configVisible = isModuleVisible('chat', item.itemKey);
      return configVisible;
    });

    return filteredItems;
  }, [chatItems, t, isModuleVisible]);

  // 更新路由映射，添加聊天路由
  const updateRouterMapWithChats = (chats) => {
    const newRouterMap = { ...routerMap };

    if (Array.isArray(chats) && chats.length > 0) {
      for (let i = 0; i < chats.length; i++) {
        newRouterMap['chat' + i] = '/console/chat/' + i;
      }
    }

    setRouterMapState(newRouterMap);
    return newRouterMap;
  };

  // 加载聊天项
  useEffect(() => {
    let chats = localStorage.getItem('chats');
    if (chats) {
      try {
        chats = JSON.parse(chats);
        if (Array.isArray(chats)) {
          let chatItems = [];
          for (let i = 0; i < chats.length; i++) {
            let shouldSkip = false;
            let chat = {};
            for (let key in chats[i]) {
              let link = chats[i][key];
              if (typeof link !== 'string') continue; // 确保链接是字符串
              if (
                link.startsWith('fluent') ||
                link.startsWith('ccswitch') ||
                link.startsWith('deepchat')
              ) {
                shouldSkip = true;
                break;
              }
              chat.text = key;
              chat.itemKey = 'chat' + i;
              chat.to = '/console/chat/' + i;
            }
            if (shouldSkip || !chat.text) continue; // 避免推入空项
            chatItems.push(chat);
          }
          setChatItems(chatItems);
          updateRouterMapWithChats(chats);
        }
      } catch (e) {
        showError('聊天数据解析失败');
      }
    }
  }, []);

  // 根据当前路径设置选中的菜单项
  useEffect(() => {
    const currentPath = location.pathname;
    let matchingKey = Object.keys(routerMapState).find(
      (key) => routerMapState[key] === currentPath,
    );

    // 处理聊天路由
    if (!matchingKey && currentPath.startsWith('/console/chat/')) {
      const chatIndex = currentPath.split('/').pop();
      if (!isNaN(chatIndex)) {
        matchingKey = 'chat' + chatIndex;
      } else {
        matchingKey = 'chat';
      }
    }

    // 处理工单详情路由
    if (!matchingKey && currentPath.startsWith('/console/ticket-admin')) {
      matchingKey = 'ticketAdmin';
    } else if (!matchingKey && currentPath.startsWith('/console/ticket')) {
      matchingKey = 'ticket';
    }

    // 如果找到匹配的键，更新选中的键
    if (matchingKey) {
      setSelectedKeys([matchingKey]);
    }
  }, [location.pathname, routerMapState]);

  // 监控折叠状态变化以更新 body class
  useEffect(() => {
    if (collapsed) {
      document.body.classList.add('sidebar-collapsed');
    } else {
      document.body.classList.remove('sidebar-collapsed');
    }
  }, [collapsed]);

  // 选中高亮颜色（统一）
  const SELECTED_COLOR = 'var(--semi-color-primary)';

  // 渲染自定义菜单项
  const renderNavItem = (item) => {
    // 跳过隐藏的项目
    if (item.className === 'tableHiddle') return null;

    const isSelected = selectedKeys.includes(item.itemKey);
    const textColor = isSelected ? SELECTED_COLOR : 'inherit';

    return (
      <Nav.Item
        key={item.itemKey}
        itemKey={item.itemKey}
        text={
          <span
            className='tk-sidebar-row'
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              width: '100%',
              // 外层文字框被图标撑到 22px，文字只有 20px 高且贴着顶部，
              // 看起来比图标高 1px；撑满外层后文字在框里居中，和图标对齐
              height: '100%',
              minWidth: 0,
            }}
          >
            <span
              className='truncate font-medium text-sm'
              style={{ color: textColor }}
            >
              {item.text}
            </span>
            {!collapsed && item.badge > 0 && (
              <span
                className='tk-sidebar-badge'
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: 18,
                  height: 18,
                  padding: '0 6px',
                  borderRadius: 999,
                  background: '#ef4444',
                  color: '#ffffff',
                  fontSize: 11,
                  fontWeight: 600,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            )}
          </span>
        }
        icon={
          <div className='sidebar-icon-container flex-shrink-0'>
            {getLucideIcon(item.itemKey, isSelected)}
          </div>
        }
        className={item.className}
        onMouseEnter={
          item.itemKey === 'luckyDraw' ? prefetchLotteryWheel : undefined
        }
      />
    );
  };

  // 渲染子菜单项
  const renderSubItem = (item) => {
    if (item.items && item.items.length > 0) {
      const isSelected = selectedKeys.includes(item.itemKey);
      const textColor = isSelected ? SELECTED_COLOR : 'inherit';

      return (
        <Nav.Sub
          key={item.itemKey}
          itemKey={item.itemKey}
          text={
            <span
              className='truncate font-medium text-sm'
              style={{ color: textColor }}
            >
              {item.text}
            </span>
          }
          icon={
            <div className='sidebar-icon-container flex-shrink-0'>
              {getLucideIcon(item.itemKey, isSelected)}
            </div>
          }
        >
          {item.items.map((subItem) => {
            const isSubSelected = selectedKeys.includes(subItem.itemKey);
            const subTextColor = isSubSelected ? SELECTED_COLOR : 'inherit';

            return (
              <Nav.Item
                key={subItem.itemKey}
                itemKey={subItem.itemKey}
                text={
                  <span
                    className='truncate font-medium text-sm'
                    style={{ color: subTextColor }}
                  >
                    {subItem.text}
                  </span>
                }
              />
            );
          })}
        </Nav.Sub>
      );
    } else {
      return renderNavItem(item);
    }
  };

  const toggleLabel = collapsed ? t('展开侧边栏') : t('收起侧边栏');
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleButton = (
    <button
      type='button'
      className='sidebar-toggle'
      aria-label={toggleLabel}
      onClick={toggleCollapsed}
    >
      <ToggleIcon size={16} />
      {!collapsed && <span className='truncate'>{toggleLabel}</span>}
    </button>
  );

  return (
    <div
      className='sidebar-container'
      style={{
        width: 'var(--sidebar-current-width)',
      }}
    >
      <SkeletonWrapper
        loading={showSkeleton}
        type='sidebar'
        className=''
        collapsed={collapsed}
        showAdmin={isAdmin()}
      >
        <Nav
          className='sidebar-nav'
          defaultIsCollapsed={collapsed}
          isCollapsed={collapsed}
          selectedKeys={selectedKeys}
          itemStyle='sidebar-nav-item'
          hoverStyle='sidebar-nav-item:hover'
          selectedStyle='sidebar-nav-item-selected'
          renderWrapper={({ itemElement, props }) => {
            const to =
              routerMapState[props.itemKey] || routerMap[props.itemKey];

            // 如果没有路由，直接返回元素
            if (!to) return itemElement;

            return (
              <Link
                style={{ textDecoration: 'none' }}
                to={to}
                onClick={onNavigate}
              >
                {itemElement}
              </Link>
            );
          }}
          onSelect={(key) => {
            // 如果点击的是已经展开的子菜单的父项，则收起子菜单
            if (openedKeys.includes(key.itemKey)) {
              setOpenedKeys(openedKeys.filter((k) => k !== key.itemKey));
            }

            setSelectedKeys([key.itemKey]);
          }}
          openKeys={openedKeys}
          onOpenChange={(data) => {
            setOpenedKeys(data.openKeys);
          }}
        >
          {/* 聊天区域 */}
          {hasSectionVisibleModules('chat') && (
            <div className='sidebar-section'>
              {!collapsed && (
                <div className='sidebar-group-label'>{t('聊天')}</div>
              )}
              {chatMenuItems.map((item) => renderSubItem(item))}
            </div>
          )}

          {/* 控制台区域 */}
          {hasSectionVisibleModules('console') && (
            <>
              <Divider className='sidebar-divider' />
              <div>
                {!collapsed && (
                  <div className='sidebar-group-label'>{t('控制台')}</div>
                )}
                {workspaceItems.map((item) => renderNavItem(item))}
              </div>
            </>
          )}

          {/* 个人中心区域 */}
          {hasSectionVisibleModules('personal') && (
            <>
              <Divider className='sidebar-divider' />
              <div>
                {!collapsed && (
                  <div className='sidebar-group-label'>{t('个人中心')}</div>
                )}
                {financeItems.map((item) => renderNavItem(item))}
              </div>
            </>
          )}

          {/* 管理员区域 - 只在管理员时显示且配置允许时显示 */}
          {isAdmin() && hasSectionVisibleModules('admin') && (
            <>
              <Divider className='sidebar-divider' />
              <div>
                {!collapsed && (
                  <div className='sidebar-group-label'>{t('管理员')}</div>
                )}
                {adminItems.map((item) => renderNavItem(item))}
              </div>
            </>
          )}
        </Nav>
      </SkeletonWrapper>

      {/* 底部折叠按钮 */}
      <div className='sidebar-collapse-button'>
        <SkeletonWrapper
          loading={showSkeleton}
          type='button'
          width={collapsed ? 36 : 164}
          height={32}
          className='w-full'
        >
          {collapsed ? (
            <Tooltip content={toggleLabel} position='right'>
              {toggleButton}
            </Tooltip>
          ) : (
            toggleButton
          )}
        </SkeletonWrapper>
      </div>
    </div>
  );
};

export default SiderBar;
