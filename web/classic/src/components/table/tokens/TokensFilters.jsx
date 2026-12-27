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

import React, { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Dropdown, Input } from '@douyinfe/semi-ui';
import { Check, CirclePlus, Search, SlidersHorizontal, X } from 'lucide-react';
import { TOKEN_COLUMN_OPTIONS } from './TokensColumnDefs';

export const TOKEN_STATUS_OPTIONS = [
  { value: 1, label: '已启用' },
  { value: 2, label: '已禁用' },
  { value: 3, label: '已过期' },
  { value: 4, label: '已耗尽' },
];

// 输入停顿一会儿再查。查询接口每人每分钟限 10 次，所以不按键就查
const DEBOUNCE_MS = 600;

// 和 Checkbox 长得一样的小方块，放在菜单项里只做显示，点击由菜单项处理
export const CheckMark = ({ checked }) => (
  <span
    className='flex h-4 w-4 shrink-0 items-center justify-center rounded border'
    style={{
      borderColor: checked
        ? 'var(--semi-color-primary)'
        : 'var(--semi-color-border)',
      background: checked ? 'var(--semi-color-primary)' : 'transparent',
    }}
    aria-hidden='true'
  >
    {checked ? <Check size={12} color='#fff' strokeWidth={3} /> : null}
  </span>
);

// 状态多选：按钮上显示已选的状态，弹层里能搜索
const StatusFilter = ({ statuses, onChange, t }) => {
  const [query, setQuery] = useState('');
  const selected = new Set(statuses);
  const options = TOKEN_STATUS_OPTIONS.filter((o) =>
    t(o.label).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const toggle = (value) => {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(
      TOKEN_STATUS_OPTIONS.map((o) => o.value).filter((v) => next.has(v)),
    );
  };
  const chosen = TOKEN_STATUS_OPTIONS.filter((o) => selected.has(o.value));

  return (
    <Dropdown
      trigger='click'
      position='bottomLeft'
      onVisibleChange={(v) => !v && setQuery('')}
      render={
        <div className='w-56'>
          <div className='border-b border-semi-color-border p-1.5'>
            <Input
              size='small'
              borderless
              prefix={
                <Search
                  size={14}
                  className='ml-1 mr-1.5 text-semi-color-text-2'
                />
              }
              placeholder={t('状态')}
              value={query}
              onChange={setQuery}
            />
          </div>
          <Dropdown.Menu>
            {options.length === 0 ? (
              <div className='px-3 py-4 text-center text-xs text-semi-color-text-2'>
                {t('未找到结果')}
              </div>
            ) : (
              options.map((o) => (
                <Dropdown.Item key={o.value} onClick={() => toggle(o.value)}>
                  <span className='flex items-center gap-2'>
                    <CheckMark checked={selected.has(o.value)} />
                    {t(o.label)}
                  </span>
                </Dropdown.Item>
              ))
            )}
            {selected.size > 0 ? (
              <>
                <Dropdown.Divider />
                <Dropdown.Item onClick={() => onChange([])}>
                  <span className='w-full text-center'>{t('清除筛选')}</span>
                </Dropdown.Item>
              </>
            ) : null}
          </Dropdown.Menu>
        </div>
      }
    >
      <Button
        type='tertiary'
        theme='outline'
        className='!border-dashed'
        icon={<CirclePlus size={14} />}
      >
        <span className='inline-flex items-center'>
          {t('状态')}
          {chosen.length > 0 ? (
            <>
              <span className='mx-2 h-4 w-px bg-semi-color-border' />
              {chosen.length > 2 ? (
                <span className='rounded bg-semi-color-fill-1 px-1 text-xs font-normal text-semi-color-text-0'>
                  {t('已选 {{n}} 项', { n: chosen.length })}
                </span>
              ) : (
                <span className='flex gap-1'>
                  {chosen.map((o) => (
                    <span
                      key={o.value}
                      className='rounded bg-semi-color-fill-1 px-1 text-xs font-normal text-semi-color-text-0'
                    >
                      {t(o.label)}
                    </span>
                  ))}
                </span>
              )}
            </>
          ) : null}
        </span>
      </Button>
    </Dropdown>
  );
};

// 令牌页工具栏：名称 / 密钥 / 状态筛选 + 「查看」（切换列、紧凑列表）
const TokensFilters = ({
  filters,
  updateFilters,
  searchTokens,
  searching,
  hiddenColumns,
  setHiddenColumns,
  compactMode,
  setCompactMode,
  isMobile,
  t,
}) => {
  const [keyword, setKeyword] = useState(filters.keyword);
  const [token, setToken] = useState(filters.token);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const schedule = (patch, immediate = false) => {
    updateFilters(patch);
    clearTimeout(timerRef.current);
    if (immediate) {
      searchTokens(1);
      return;
    }
    timerRef.current = setTimeout(() => searchTokens(1), DEBOUNCE_MS);
  };

  const statuses = filters.statuses || [];
  const hasFilter = !!(keyword || token || statuses.length);

  const clearAll = () => {
    setKeyword('');
    setToken('');
    schedule({ keyword: '', token: '', statuses: [] }, true);
  };

  const viewMenu = (
    <Dropdown.Menu>
      <Dropdown.Title>{t('切换列')}</Dropdown.Title>
      {TOKEN_COLUMN_OPTIONS.map(({ key, label }) => {
        const shown = !hiddenColumns.includes(key);
        return (
          <Dropdown.Item
            key={key}
            onClick={() =>
              setHiddenColumns(
                shown
                  ? [...hiddenColumns, key]
                  : hiddenColumns.filter((k) => k !== key),
              )
            }
          >
            <span className='flex items-center gap-2'>
              <CheckMark checked={shown} />
              {t(label)}
            </span>
          </Dropdown.Item>
        );
      })}
      {!isMobile ? (
        <>
          <Dropdown.Divider />
          <Dropdown.Item>
            <Checkbox
              checked={compactMode}
              onChange={(e) => setCompactMode(e.target.checked)}
            >
              {t('紧凑列表')}
            </Checkbox>
          </Dropdown.Item>
        </>
      ) : null}
    </Dropdown.Menu>
  );

  const viewButton = (
    <Dropdown trigger='click' position='bottomRight' render={viewMenu}>
      <Button
        type='tertiary'
        theme='outline'
        icon={<SlidersHorizontal size={14} />}
      >
        {t('查看')}
      </Button>
    </Dropdown>
  );

  return (
    <div className='flex flex-col gap-2 md:flex-row md:items-center md:justify-between'>
      <div className='flex flex-wrap items-center gap-2'>
        <div className='w-full md:w-56'>
          <Input
            placeholder={t('按名称筛选')}
            value={keyword}
            onChange={(v) => {
              setKeyword(v);
              schedule({ keyword: v });
            }}
            onEnterPress={() => schedule({ keyword }, true)}
            showClear
          />
        </div>
        <div className='w-full md:w-56'>
          <Input
            placeholder={t('按 API 密钥筛选')}
            value={token}
            onChange={(v) => {
              setToken(v);
              schedule({ token: v });
            }}
            onEnterPress={() => schedule({ token }, true)}
            showClear
          />
        </div>
        <StatusFilter
          statuses={statuses}
          // 连着勾几个状态只查一次
          onChange={(next) => schedule({ statuses: next })}
          t={t}
        />
        {hasFilter ? (
          <Button
            type='tertiary'
            theme='borderless'
            icon={<X size={14} />}
            loading={searching}
            onClick={clearAll}
          >
            {t('重置')}
          </Button>
        ) : null}
        {/* 手机上「查看」放在状态按钮同一行的最右边 */}
        {isMobile ? <div className='ml-auto'>{viewButton}</div> : null}
      </div>
      {!isMobile ? viewButton : null}
    </div>
  );
};

export default TokensFilters;
