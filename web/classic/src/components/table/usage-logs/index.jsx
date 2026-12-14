/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/

import React, { useMemo, useState } from 'react';
import LogsTable from './UsageLogsTable';
import LogsFilters from './UsageLogsFilters';
import ColumnSelectorModal from './modals/ColumnSelectorModal';
import UserInfoModal from './modals/UserInfoModal';
import ChannelAffinityUsageCacheModal from './modals/ChannelAffinityUsageCacheModal';
import ParamOverrideModal from './modals/ParamOverrideModal';
import LogDetailsModal from './modals/LogDetailsModal';
import { useLogsData } from '../../../hooks/usage-logs/useUsageLogsData';
import { useIsMobile } from '../../../hooks/common/useIsMobile';
import { createCardProPagination } from '../../../helpers/utils';
import './usage-logs.css';

const LogsPage = () => {
  const logsData = useLogsData();
  const isMobile = useIsMobile();
  const [sensitiveVisible, setSensitiveVisible] = useState(true);
  const [detailLog, setDetailLog] = useState(null);

  const enhancedLogsData = useMemo(
    () => ({
      ...logsData,
      sensitiveVisible,
      setSensitiveVisible,
      openLogDetailsModal: (record) => setDetailLog(record),
    }),
    [logsData, sensitiveVisible],
  );

  const paginationNode = createCardProPagination({
    currentPage: logsData.activePage,
    pageSize: logsData.pageSize,
    total: logsData.logCount,
    onPageChange: logsData.handlePageChange,
    onPageSizeChange: logsData.handlePageSizeChange,
    isMobile: isMobile,
    t: logsData.t,
  });

  const rangeStart =
    logsData.logCount > 0
      ? (logsData.activePage - 1) * logsData.pageSize + 1
      : 0;
  const rangeEnd = Math.min(
    logsData.activePage * logsData.pageSize,
    logsData.logCount,
  );

  return (
    <div className='ul-page w-full'>
      {/* Modals */}
      <ColumnSelectorModal {...enhancedLogsData} />
      <UserInfoModal {...enhancedLogsData} />
      <ChannelAffinityUsageCacheModal {...enhancedLogsData} />
      <ParamOverrideModal {...enhancedLogsData} />
      <LogDetailsModal
        visible={Boolean(detailLog)}
        log={detailLog}
        onClose={() => setDetailLog(null)}
        isAdminUser={logsData.isAdminUser}
        billingDisplayMode={logsData.billingDisplayMode}
        openParamOverrideModal={logsData.openParamOverrideModal}
        showCacheHitRate={logsData.showCacheHitRate}
        sensitiveVisible={sensitiveVisible}
        t={logsData.t}
      />

      {/* Main Content Shell (aligned with new-api minimalist usage-logs layout) */}
      <div className='ul-shell'>
        <LogsFilters {...enhancedLogsData} />
        <LogsTable {...enhancedLogsData} />
        {logsData.logCount > 0 ? (
          <div className={`ul-footer${isMobile ? ' is-mobile' : ''}`}>
            {isMobile ? (
              <>
                <div className='ul-footer-summary'>
                  {logsData.t('共 {{total}} 条 · 第 {{start}}-{{end}} 条', {
                    total: logsData.logCount,
                    start: rangeStart,
                    end: rangeEnd,
                  })}
                </div>
                <div className='ul-footer-pager'>{paginationNode}</div>
              </>
            ) : (
              paginationNode
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default LogsPage;
