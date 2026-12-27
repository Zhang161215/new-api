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
import { Button } from '@douyinfe/semi-ui';
import { LayoutGrid, Table2 } from 'lucide-react';

const UsersActions = ({
  setShowAddUser,
  refresh,
  view,
  setView,
  isMobile,
  t,
}) => {
  const cardView = view === 'card';
  return (
    <div className='flex gap-2 w-full md:w-auto'>
      <Button
        size='small'
        theme='light'
        type='primary'
        className='w-full md:w-auto'
        onClick={() => setShowAddUser(true)}
      >
        {t('添加用户')}
      </Button>
      <Button
        size='small'
        type='tertiary'
        className='w-full md:w-auto'
        onClick={() => refresh()}
      >
        {t('刷新')}
      </Button>
      {/* 手机固定用卡片，不需要切换 */}
      {!isMobile ? (
        <Button
          size='small'
          type='tertiary'
          icon={cardView ? <Table2 size={14} /> : <LayoutGrid size={14} />}
          onClick={() => setView(cardView ? 'table' : 'card')}
        >
          {cardView ? t('表格视图') : t('卡片视图')}
        </Button>
      ) : null}
    </div>
  );
};

export default UsersActions;
