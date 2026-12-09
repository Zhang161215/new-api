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

  return (
    <div className='ul-page w-full mt-[60px] px-2'>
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
          <div className='ul-footer'>{paginationNode}</div>
        ) : null}
      </div>
    </div>
  );
};

export default LogsPage;
