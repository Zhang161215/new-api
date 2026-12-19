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

import React, { useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getRelativeTime } from '../../helpers';
import { UserContext } from '../../context/User';
import { StatusContext } from '../../context/Status';
import { useActualTheme } from '../../context/Theme';

import ApiInfoPanel from './ApiInfoPanel';
import AnnouncementsPanel from './AnnouncementsPanel';
import FaqPanel from './FaqPanel';
import UptimePanel from './UptimePanel';
import OverviewTab from './OverviewTab';
import { ensureVChartTheme } from './vizTheme';

import { useDashboardData } from '../../hooks/dashboard/useDashboardData';

import {
  CARD_PROPS,
  FLEX_CENTER_GAP2,
  ILLUSTRATION_SIZE,
  ANNOUNCEMENT_LEGEND_DATA,
  UPTIME_STATUS_MAP,
} from '../../constants/dashboard.constants';
import {
  handleCopyUrl,
  handleSpeedTest,
  getUptimeStatusColor,
  getUptimeStatusText,
  renderMonitorList,
} from '../../helpers/dashboard';

// 概览：问候语 + 自己账户的余额和近 24 小时用量 + 接口地址 / 公告 / FAQ / 可用性。
// 管理员和普通用户看到的都是自己的账户；全站数据在「数据看板」，只有管理员能看。
const Overview = () => {
  const [userState, userDispatch] = useContext(UserContext);
  const [statusState] = useContext(StatusContext);
  const theme = useActualTheme();
  const navigate = useNavigate();

  const shell = useDashboardData(userState, userDispatch, statusState);
  const { t } = shell;

  useEffect(() => {
    ensureVChartTheme();
  }, []);

  useEffect(() => {
    if (shell.uptimeEnabled) {
      shell.loadUptimeData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shell.uptimeEnabled]);

  const apiInfoData = statusState?.status?.api_info || [];
  const announcementData = (statusState?.status?.announcements || []).map(
    (item) => {
      const pubDate = item?.publishDate ? new Date(item.publishDate) : null;
      const absoluteTime =
        pubDate && !isNaN(pubDate.getTime())
          ? `${pubDate.getFullYear()}-${String(pubDate.getMonth() + 1).padStart(2, '0')}-${String(pubDate.getDate()).padStart(2, '0')} ${String(pubDate.getHours()).padStart(2, '0')}:${String(pubDate.getMinutes()).padStart(2, '0')}`
          : item?.publishDate || '';
      return {
        ...item,
        time: absoluteTime,
        relative: getRelativeTime(item.publishDate),
      };
    },
  );
  const faqData = statusState?.status?.faq || [];
  const uptimeLegendData = Object.entries(UPTIME_STATUS_MAP).map(
    ([status, info]) => ({
      status: Number(status),
      color: info.color,
      label: t(info.label),
    }),
  );

  const apiInfoPanel = shell.hasApiInfoPanel ? (
    <ApiInfoPanel
      apiInfoData={apiInfoData}
      handleCopyUrl={(url) => handleCopyUrl(url, t)}
      handleSpeedTest={handleSpeedTest}
      CARD_PROPS={CARD_PROPS}
      FLEX_CENTER_GAP2={FLEX_CENTER_GAP2}
      ILLUSTRATION_SIZE={ILLUSTRATION_SIZE}
      t={t}
    />
  ) : null;

  const enabledInfoCount =
    (shell.announcementsEnabled ? 1 : 0) +
    (shell.faqEnabled ? 1 : 0) +
    (shell.uptimeEnabled ? 1 : 0);
  const infoGridClass =
    enabledInfoCount <= 1
      ? 'grid grid-cols-1 gap-4'
      : enabledInfoCount === 2
        ? shell.announcementsEnabled
          ? 'grid grid-cols-1 lg:grid-cols-3 gap-4'
          : 'grid grid-cols-1 lg:grid-cols-2 gap-4'
        : 'grid grid-cols-1 lg:grid-cols-4 gap-4';
  const announcementsSpan =
    enabledInfoCount === 1 ? 'lg:col-span-1' : 'lg:col-span-2';
  const sidePanelSpan = 'lg:col-span-1';

  const infoPanels = shell.hasInfoPanels ? (
    <div className={infoGridClass}>
      {shell.announcementsEnabled && (
        <AnnouncementsPanel
          announcementData={announcementData}
          announcementLegendData={ANNOUNCEMENT_LEGEND_DATA.map((item) => ({
            ...item,
            label: t(item.label),
          }))}
          CARD_PROPS={CARD_PROPS}
          ILLUSTRATION_SIZE={ILLUSTRATION_SIZE}
          spanClassName={announcementsSpan}
          t={t}
        />
      )}
      {shell.faqEnabled && (
        <FaqPanel
          faqData={faqData}
          CARD_PROPS={CARD_PROPS}
          FLEX_CENTER_GAP2={FLEX_CENTER_GAP2}
          ILLUSTRATION_SIZE={ILLUSTRATION_SIZE}
          spanClassName={sidePanelSpan}
          t={t}
        />
      )}
      {shell.uptimeEnabled && (
        <UptimePanel
          uptimeData={shell.uptimeData}
          uptimeLoading={shell.uptimeLoading}
          activeUptimeTab={shell.activeUptimeTab}
          setActiveUptimeTab={shell.setActiveUptimeTab}
          loadUptimeData={shell.loadUptimeData}
          uptimeLegendData={uptimeLegendData}
          renderMonitorList={(monitors) =>
            renderMonitorList(
              monitors,
              (status) => getUptimeStatusColor(status, UPTIME_STATUS_MAP),
              (status) => getUptimeStatusText(status, UPTIME_STATUS_MAP, t),
              t,
            )
          }
          CARD_PROPS={CARD_PROPS}
          ILLUSTRATION_SIZE={ILLUSTRATION_SIZE}
          spanClassName={sidePanelSpan}
          t={t}
        />
      )}
    </div>
  ) : null;

  return (
    <div className='h-full'>
      <div className='mb-3 flex items-center justify-between'>
        <h2
          className='text-2xl font-semibold text-semi-color-text-0 transition-opacity duration-1000 ease-in-out'
          style={{ opacity: shell.greetingVisible ? 1 : 0 }}
        >
          {shell.getGreeting}
        </h2>
      </div>
      <div className='mb-4'>
        <OverviewTab
          user={userState?.user}
          theme={theme}
          onOpenUsage={() => navigate('/console/dashboard?tab=usage')}
          onRefreshUser={shell.getUserData}
          aside={apiInfoPanel}
          t={t}
        >
          {infoPanels}
        </OverviewTab>
      </div>
    </div>
  );
};

export default Overview;
