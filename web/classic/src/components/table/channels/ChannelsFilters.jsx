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

import React, { useEffect, useRef } from 'react';
import { Button, Form } from '@douyinfe/semi-ui';
import { IconSearch } from '@douyinfe/semi-icons';
import { LayoutGrid, Table2 } from 'lucide-react';

const DEBOUNCE_MS = 500;

const ChannelsFilters = (props) => {
  const {
    setEditingChannel,
    setShowEdit,
    refresh,
    setShowColumnSelector,
    formInitValues,
    setFormApi,
    enableTagMode,
    formApi,
    groupOptions,
    loading,
    searching,
    setActiveTypeKey,
    setStatusFilter,
    view,
    setView,
    isMobile,
    t,
  } = props;
  // 定时器触发时要用最新的条件
  const latest = useRef(props);
  latest.current = props;
  const timerRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const query = (delay = 0) => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const p = latest.current;
      p.setActivePage(1);
      p.searchChannels(
        p.enableTagMode,
        p.activeTypeKey,
        p.statusFilter,
        1,
        p.pageSize,
        p.sortMode,
      );
    }, delay);
  };
  const reset = () => {
    formApi?.reset();
    localStorage.setItem('channel-status-filter', 'all');
    setStatusFilter('all');
    setActiveTypeKey('all');
    // 等表单和筛选都更新完再查
    query(100);
  };
  const cardView = view === 'card' && !enableTagMode;

  return (
    <div className='flex flex-col md:flex-row justify-between items-center gap-2 w-full'>
      <div className='flex gap-2 w-full md:w-auto order-2 md:order-1'>
        <Button
          size='small'
          theme='light'
          type='primary'
          className='w-full md:w-auto'
          onClick={() => {
            setEditingChannel({
              id: undefined,
            });
            setShowEdit(true);
          }}
        >
          {t('添加渠道')}
        </Button>

        <Button
          size='small'
          type='tertiary'
          className='w-full md:w-auto'
          onClick={() => refresh()}
        >
          {t('刷新')}
        </Button>

        <Button
          size='small'
          type='tertiary'
          onClick={() => setShowColumnSelector(true)}
          className='w-full md:w-auto'
        >
          {t('列设置')}
        </Button>

        {/* 标签模式要展开子渠道，手机固定用卡片，都不需要切换 */}
        {!isMobile && !enableTagMode ? (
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

      <div className='flex flex-col md:flex-row items-center gap-2 w-full md:w-auto order-1 md:order-2'>
        <Form
          initValues={formInitValues}
          getFormApi={(api) => setFormApi(api)}
          onSubmit={() => query()}
          onValueChange={(_, changed) =>
            query('searchGroup' in changed ? 0 : DEBOUNCE_MS)
          }
          allowEmpty={true}
          autoComplete='off'
          layout='horizontal'
          trigger='change'
          stopValidateWithError={false}
          className='flex flex-col md:flex-row items-center gap-2 w-full'
        >
          <div className='relative w-full md:w-64'>
            <Form.Input
              size='small'
              field='searchKeyword'
              prefix={<IconSearch />}
              placeholder={t('渠道ID，名称，密钥，API地址')}
              showClear
              pure
            />
          </div>
          <div className='w-full md:w-48'>
            <Form.Input
              size='small'
              field='searchModel'
              prefix={<IconSearch />}
              placeholder={t('模型关键字')}
              showClear
              pure
            />
          </div>
          <div className='w-full md:w-32'>
            <Form.Select
              size='small'
              field='searchGroup'
              placeholder={t('选择分组')}
              optionList={[
                { label: t('选择分组'), value: null },
                ...groupOptions,
              ]}
              className='w-full'
              showClear
              pure
            />
          </div>
          <Button
            size='small'
            type='tertiary'
            htmlType='submit'
            loading={loading || searching}
            className='w-full md:w-auto'
          >
            {t('查询')}
          </Button>
          <Button
            size='small'
            type='tertiary'
            onClick={reset}
            className='w-full md:w-auto'
          >
            {t('重置')}
          </Button>
        </Form>
      </div>
    </div>
  );
};

export default ChannelsFilters;
