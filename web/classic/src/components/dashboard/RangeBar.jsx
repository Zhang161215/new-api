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

import React, { useEffect, useState } from 'react';
import { DatePicker, Input, Modal, Select } from '@douyinfe/semi-ui';
import {
  Calendar,
  CalendarRange,
  ChevronDown,
  Clock,
  RefreshCw,
  User,
  X,
} from 'lucide-react';
import { RANGE_PRESETS } from '../../hooks/dashboard/useDashboardQuery';
import { SearchInput } from './parts';

const pad2 = (n) => String(n).padStart(2, '0');
const fmt = (ts, showYear = false) => {
  const d = new Date(ts * 1000);
  const md = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return showYear ? `${d.getFullYear()}-${md}` : md;
};

// 极简参考风筛选工具条：左侧「时间范围」下拉 + 管理员用户名筛选；右侧「粒度」下拉 + 刷新按钮
export default function RangeBar({
  query,
  isAdminUser,
  loading,
  onPreset,
  onCustom,
  onRefresh,
  isMobile,
  t,
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [userInput, setUserInput] = useState(query.username || '');

  useEffect(() => {
    setUserInput(query.username || '');
  }, [query.username]);

  const granularityOptions = [
    { label: t('按小时'), value: 'hour' },
    { label: t('按天'), value: 'day' },
    { label: t('按周'), value: 'week' },
  ];

  const rangeOptions = [
    ...RANGE_PRESETS.map((p) => ({
      value: p.key,
      label: t(p.label),
    })),
    { value: 'custom', label: t('自定义时间范围') },
  ];

  const openCustom = () => {
    setDraft({
      range: [new Date(query.start * 1000), new Date(query.end * 1000)],
      granularity: query.granularity,
      username: query.username || '',
    });
    setOpen(true);
  };

  const handleRangeChange = (val) => {
    if (val === 'custom') {
      openCustom();
      return;
    }
    onPreset(val);
  };

  const confirmCustom = () => {
    const [s, e] = draft?.range || [];
    if (!s || !e) {
      setOpen(false);
      return;
    }
    onCustom({
      start: Math.floor(new Date(s).getTime() / 1000),
      end: Math.floor(new Date(e).getTime() / 1000),
      granularity: draft.granularity,
      username: isAdminUser ? draft.username.trim() : '',
      preset: 'custom',
    });
    setOpen(false);
  };

  const applyUserSearch = () => {
    const next = userInput.trim();
    if (next !== (query.username || '')) {
      onCustom({ username: next, preset: query.preset });
    }
  };

  const thisYear = new Date().getFullYear();
  const showYear =
    new Date(query.start * 1000).getFullYear() !== thisYear ||
    (query.preset === 'custom' &&
      new Date(query.end * 1000).getFullYear() !== thisYear);

  return (
    <div className='dash-toolbar'>
      <div className='dash-toolbar-left'>
        <span className='dash-toolbar-label'>{t('时间范围')}</span>
        <Select
          className='dash-select'
          value={query.preset}
          optionList={rangeOptions}
          prefix={
            <span className='dash-select-prefix'>
              <Calendar size={13.5} />
            </span>
          }
          arrowIcon={<ChevronDown size={13} />}
          onChange={handleRangeChange}
          style={{ width: 138 }}
        />

        {query.preset === 'custom' ? (
          <button
            type='button'
            className='dash-custom-btn is-active'
            onClick={openCustom}
          >
            <CalendarRange size={13} />
            <span>
              {fmt(query.start, showYear)} ~ {fmt(query.end, showYear)}
            </span>
          </button>
        ) : null}

        {isAdminUser ? (
          <>
            <span className='dash-toolbar-divider' aria-hidden='true' />
            <SearchInput
              className='dash-user-search'
              value={userInput}
              onChange={(v) => {
                setUserInput(v);
                if (v === '' && query.username) {
                  onCustom({ username: '', preset: query.preset });
                }
              }}
              onClear={() => {
                if (query.username) {
                  onCustom({ username: '', preset: query.preset });
                }
              }}
              onEnterPress={applyUserSearch}
              onBlur={applyUserSearch}
              placeholder={t('按用户名筛选')}
            />
            {query.username ? (
              <span className='dash-scope-chip is-user'>
                <User size={12} />
                <span>{query.username}</span>
                <button
                  type='button'
                  className='dash-scope-clear'
                  aria-label={t('清除用户筛选')}
                  onClick={() =>
                    onCustom({ username: '', preset: query.preset })
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ) : null}
          </>
        ) : null}
      </div>

      <div className='dash-toolbar-right'>
        <span className='dash-toolbar-label'>{t('粒度')}</span>
        <Select
          className='dash-select'
          value={query.granularity}
          optionList={granularityOptions}
          prefix={
            <span className='dash-select-prefix'>
              <Clock size={13.5} />
            </span>
          }
          arrowIcon={<ChevronDown size={13} />}
          onChange={(v) => onCustom({ granularity: v, preset: query.preset })}
          style={{ width: 112 }}
        />

        <button
          type='button'
          className={`dash-refresh-btn ${loading ? 'is-spinning' : ''}`}
          onClick={onRefresh}
          disabled={loading}
          title={t('刷新')}
          aria-label={t('刷新')}
        >
          <RefreshCw size={13.5} />
        </button>
      </div>

      <Modal
        title={t('自定义时间范围')}
        visible={open}
        onOk={confirmCustom}
        onCancel={() => setOpen(false)}
        size={isMobile ? 'full-width' : 'small'}
        centered
      >
        {draft ? (
          <div className='dash-modal-form'>
            <div className='dash-modal-field'>
              <label className='dash-modal-label'>{t('时间范围')}</label>
              <DatePicker
                type='dateTimeRange'
                value={draft.range}
                onChange={(v) => setDraft((d) => ({ ...d, range: v }))}
                style={{ width: '100%' }}
              />
            </div>
            <div className='dash-modal-field'>
              <label className='dash-modal-label'>{t('时间粒度')}</label>
              <Select
                className='dash-select'
                value={draft.granularity}
                optionList={granularityOptions}
                arrowIcon={<ChevronDown size={13} />}
                onChange={(v) => setDraft((d) => ({ ...d, granularity: v }))}
                style={{ width: '100%' }}
              />
            </div>
            {isAdminUser ? (
              <div className='dash-modal-field'>
                <label className='dash-modal-label'>{t('用户名称')}</label>
                <Input
                  value={draft.username}
                  placeholder={t('留空为全站数据')}
                  showClear
                  onChange={(v) => setDraft((d) => ({ ...d, username: v }))}
                />
                <span className='dash-modal-hint'>
                  {t('输入精确用户名可仅查看该用户的调用明细')}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
