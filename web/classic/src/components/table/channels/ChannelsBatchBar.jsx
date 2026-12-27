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
import { Button, Modal, Tooltip } from '@douyinfe/semi-ui';
import { Tag, Trash2, X } from 'lucide-react';

// 勾选渠道后，屏幕底部居中的批量操作条（和令牌页一致）
const ChannelsBatchBar = ({
  selectedChannels,
  setSelectedChannels,
  setShowBatchSetTag,
  batchDeleteChannels,
  t,
}) => {
  const count = selectedChannels.length;
  if (count === 0) return null;
  const divider = <span className='h-5 w-px bg-semi-color-border' />;
  return (
    <div
      role='toolbar'
      aria-label={t('批量操作')}
      className='fixed bottom-6 left-1/2 z-[90] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2'
    >
      <div
        className='flex flex-wrap items-center gap-2 rounded-xl border border-semi-color-border p-2 shadow-xl'
        style={{ background: 'var(--semi-color-bg-2)' }}
      >
        <Tooltip content={t('清除选择')}>
          <Button
            size='small'
            theme='outline'
            type='tertiary'
            icon={<X size={14} />}
            aria-label={t('清除选择')}
            onClick={() => setSelectedChannels([])}
          />
        </Tooltip>
        {divider}
        <span className='text-sm tabular-nums text-semi-color-text-0'>
          {t('已选择 ${count} 个渠道').replace('${count}', count)}
        </span>
        {divider}
        <Button
          size='small'
          theme='outline'
          type='tertiary'
          icon={<Tag size={14} />}
          onClick={() => setShowBatchSetTag(true)}
        >
          {t('批量设置标签')}
        </Button>
        <Button
          size='small'
          theme='solid'
          type='danger'
          icon={<Trash2 size={14} />}
          onClick={() =>
            Modal.confirm({
              title: t('确定是否要删除所选通道？'),
              content: t('此修改将不可逆'),
              okButtonProps: { type: 'danger' },
              onOk: () => batchDeleteChannels(),
            })
          }
        >
          {t('删除所选通道')}
        </Button>
      </div>
    </div>
  );
};

export default ChannelsBatchBar;
