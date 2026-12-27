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

import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button, Dropdown } from '@douyinfe/semi-ui';
import { Menu } from 'lucide-react';
import SkeletonWrapper from '../components/SkeletonWrapper';

const Navigation = ({
  mainNavLinks,
  isMobile,
  isConsoleRoute = false,
  isLoading,
  userState,
  pricingRequireAuth,
  healthRequireAuth,
  t,
}) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const visibleNavLinks =
    isMobile && isConsoleRoute
      ? mainNavLinks.filter((link) => link.itemKey === 'home')
      : mainNavLinks;

  const resolvePath = (link) => {
    const needLogin =
      link.itemKey === 'console' ||
      (link.itemKey === 'pricing' && pricingRequireAuth) ||
      (link.itemKey === 'health' && healthRequireAuth);
    return needLogin && !userState.user ? '/login' : link.to;
  };

  const renderNavLinks = () => {
    const baseClasses =
      'flex-shrink-0 flex items-center gap-1 font-semibold rounded-md transition-all duration-200 ease-in-out';
    const hoverClasses = 'hover:text-semi-color-primary';
    const spacingClasses = isMobile ? 'p-1' : 'p-2';

    const commonLinkClasses = isConsoleRoute
      ? `${baseClasses} ${spacingClasses} ${hoverClasses}`
      : 'pub-hdr-link';

    return visibleNavLinks.map((link) => {
      const linkContent = <span>{link.text}</span>;

      if (link.isExternal) {
        return (
          <a
            key={link.itemKey}
            href={link.externalLink}
            target='_blank'
            rel='noopener noreferrer'
            className={commonLinkClasses}
          >
            {linkContent}
          </a>
        );
      }

      return (
        <Link
          key={link.itemKey}
          to={resolvePath(link)}
          className={commonLinkClasses}
          aria-current={link.to === pathname ? 'page' : undefined}
        >
          {linkContent}
        </Link>
      );
    });
  };

  // 屏幕窄时公共页顶栏放不下整排导航，由样式切换成这个菜单按钮
  const renderMenu = () => (
    <nav className='pub-hdr-menu'>
      <Dropdown
        trigger='click'
        position='bottomRight'
        clickToHide
        render={
          <Dropdown.Menu className='pub-hdr-menu-list'>
            {visibleNavLinks.map((link) => (
              <Dropdown.Item
                key={link.itemKey}
                active={link.to === pathname}
                onClick={() =>
                  link.isExternal
                    ? window.open(
                        link.externalLink,
                        '_blank',
                        'noopener,noreferrer',
                      )
                    : navigate(resolvePath(link))
                }
              >
                {link.text}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        }
      >
        <Button
          icon={<Menu size={18} />}
          aria-label={t('导航菜单')}
          theme='borderless'
          type='tertiary'
          className='!p-1.5 !text-current !rounded-full !bg-semi-color-fill-0'
        />
      </Dropdown>
    </nav>
  );

  return (
    <>
      <nav
        className={
          isConsoleRoute
            ? 'flex flex-1 min-w-0 items-center gap-1 lg:gap-2 mx-1 md:mx-4 overflow-x-auto whitespace-nowrap scrollbar-hide'
            : 'pub-hdr-nav scrollbar-hide'
        }
      >
        <SkeletonWrapper
          loading={isLoading}
          type='navigation'
          count={4}
          width={60}
          height={16}
          isMobile={isMobile}
        >
          {renderNavLinks()}
        </SkeletonWrapper>
      </nav>
      {!isConsoleRoute && renderMenu()}
    </>
  );
};

export default Navigation;
