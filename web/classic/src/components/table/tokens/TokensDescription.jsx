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

import React, { useContext } from 'react';
import { Button, Popover, Tooltip } from '@douyinfe/semi-ui';
import { ChevronDown, Copy, Globe, Plus } from 'lucide-react';
import { StatusContext } from '../../../context/Status';
import { copy, showError, showSuccess } from '../../../helpers';
import { getServerAddress } from '../../../helpers/token';

// 接口地址：优先用后台「API 信息」里配的线路，没配就显示本站地址
function useApiAddresses(t) {
  const [statusState] = useContext(StatusContext);
  const status = statusState?.status || {};
  const list =
    status.api_info_enabled !== false && Array.isArray(status.api_info)
      ? status.api_info.filter((x) => x?.url)
      : [];
  if (list.length > 0) {
    return list.map((x) => ({
      label: x.route || t('接口地址'),
      url: x.url,
      description: x.description || '',
    }));
  }
  return [{ label: t('本站地址'), url: getServerAddress(), description: '' }];
}

const copyAddress = async (url, t) => {
  if (await copy(url)) showSuccess(t('已复制：') + url);
  else showError(t('无法复制到剪贴板，请手动复制'));
};

// 地址条里的一格：线路名 | 地址 [复制]
function AddressChip({ label, url, description, t }) {
  const chip = (
    <div className='inline-flex h-8 max-w-full items-center rounded-lg border border-semi-color-border bg-semi-color-bg-0 pl-3 pr-1 text-xs'>
      <span className='shrink-0 text-semi-color-text-2'>{label}</span>
      <span className='mx-2 h-3 w-px shrink-0 bg-semi-color-border' />
      <span className='truncate font-mono text-semi-color-text-0'>{url}</span>
      <Button
        theme='borderless'
        type='tertiary'
        size='small'
        className='shrink-0'
        icon={<Copy size={13} />}
        aria-label={`${t('复制地址')}: ${url}`}
        onClick={() => copyAddress(url, t)}
      />
    </div>
  );
  return description ? (
    <Tooltip content={description} position='bottom'>
      {chip}
    </Tooltip>
  ) : (
    chip
  );
}

// 右上角「API 地址」弹层：每条线路一张卡片，带说明和复制按钮
function AddressPopover({ addresses, t }) {
  const content = (
    <div className='w-96 max-w-[calc(100vw-2rem)] p-3'>
      <div className='mb-2 text-sm font-semibold text-semi-color-text-0'>
        {t('API 地址')}
      </div>
      <div
        className='flex max-h-[26rem] flex-col gap-2 overflow-y-auto'
        role='list'
      >
        {addresses.map((a) => (
          <div
            key={a.url}
            role='listitem'
            className='flex items-start gap-2 rounded-lg bg-semi-color-fill-0 px-3 py-2'
          >
            <div className='flex min-w-0 flex-1 flex-col gap-1'>
              <span className='break-all text-sm font-medium text-semi-color-text-0'>
                {a.label}
              </span>
              <code className='select-text break-all text-xs text-semi-color-text-1'>
                {a.url}
              </code>
              {a.description ? (
                <span className='break-words text-xs text-semi-color-text-2'>
                  {a.description}
                </span>
              ) : null}
            </div>
            <Tooltip content={t('复制 API 地址')}>
              <Button
                theme='borderless'
                type='tertiary'
                size='small'
                icon={<Copy size={14} />}
                aria-label={`${t('复制 API 地址')}: ${a.url}`}
                onClick={() => copyAddress(a.url, t)}
              />
            </Tooltip>
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <Popover content={content} trigger='click' position='bottomRight'>
      <Button type='tertiary' theme='outline' icon={<Globe size={14} />}>
        <span className='inline-flex items-center gap-1'>
          {t('API 地址')}
          <ChevronDown size={14} />
        </span>
      </Button>
    </Popover>
  );
}

// 令牌页顶部：标题 + 「API 地址」+ 创建按钮，下面一条接口地址
const TokensDescription = ({ onCreate, isMobile, t }) => {
  const addresses = useApiAddresses(t);
  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h1 className='m-0 text-lg font-semibold leading-8 text-semi-color-text-0'>
          {t('令牌管理')}
        </h1>
        <div className='flex flex-wrap items-center gap-2'>
          {!isMobile ? <AddressPopover addresses={addresses} t={t} /> : null}
          <Button
            theme='solid'
            type='primary'
            icon={<Plus size={15} />}
            onClick={onCreate}
          >
            {t('创建令牌')}
          </Button>
        </div>
      </div>
      <div className='flex flex-wrap items-center gap-2 rounded-xl border border-semi-color-border bg-semi-color-fill-0 p-2'>
        {addresses.map((a) => (
          <AddressChip key={a.url} {...a} t={t} />
        ))}
      </div>
    </div>
  );
};

export default TokensDescription;
