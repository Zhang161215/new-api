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
import { Button, Tooltip } from '@douyinfe/semi-ui';
import { Copy, Trash2, X } from 'lucide-react';
import CopyTokensModal from './modals/CopyTokensModal';
import DeleteTokensModal from './modals/DeleteTokensModal';

// 勾选令牌后，在屏幕底部居中浮出的批量操作条：清除选择 | 已选 N 个 | 复制 / 删除
const TokensActions = ({
  selectedKeys,
  setSelectedKeys,
  batchCopyTokens,
  batchDeleteTokens,
  t,
}) => {
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const count = selectedKeys.length;

  // Esc 清除选择（弹窗开着时交给弹窗自己处理）
  useEffect(() => {
    if (count === 0) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || showCopyModal || showDeleteModal) return;
      const overlayOpen = [
        ...document.querySelectorAll('.semi-modal-mask, .semi-sidesheet-mask'),
      ].some((el) => el.getClientRects().length > 0);
      if (overlayOpen) return;
      setSelectedKeys([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, showCopyModal, showDeleteModal, setSelectedKeys]);

  return (
    <>
      {count > 0 ? (
        <div
          role='toolbar'
          aria-label={t('已选 {{n}} 个令牌', { n: count })}
          className='fixed bottom-6 left-1/2 z-[90] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2'
        >
          <div
            className='flex flex-wrap items-center gap-2 rounded-xl border border-semi-color-border p-2 shadow-xl'
            style={{
              background: 'var(--semi-color-bg-2)',
              backdropFilter: 'blur(12px)',
            }}
          >
            <Tooltip content={t('清除选择 (Esc)')}>
              <Button
                size='small'
                theme='outline'
                type='tertiary'
                icon={<X size={14} />}
                aria-label={t('清除选择')}
                onClick={() => setSelectedKeys([])}
              />
            </Tooltip>
            <span
              className='h-5 w-px bg-semi-color-border'
              aria-hidden='true'
            />
            <span className='flex items-center gap-1.5 text-sm text-semi-color-text-0'>
              <span className='inline-flex h-6 min-w-[2rem] items-center justify-center rounded-lg bg-semi-color-primary px-2 text-xs font-semibold text-white tabular-nums'>
                {count}
              </span>
              {t('个令牌已选择')}
            </span>
            <span
              className='h-5 w-px bg-semi-color-border'
              aria-hidden='true'
            />
            <Tooltip content={t('复制选中的密钥')}>
              <Button
                size='small'
                theme='outline'
                type='tertiary'
                icon={<Copy size={14} />}
                aria-label={t('复制选中的密钥')}
                onClick={() => setShowCopyModal(true)}
              />
            </Tooltip>
            <Tooltip content={t('删除选中的令牌')}>
              <Button
                size='small'
                theme='solid'
                type='danger'
                icon={<Trash2 size={14} />}
                aria-label={t('删除选中的令牌')}
                onClick={() => setShowDeleteModal(true)}
              />
            </Tooltip>
          </div>
        </div>
      ) : null}

      <CopyTokensModal
        visible={showCopyModal}
        onCancel={() => setShowCopyModal(false)}
        batchCopyTokens={batchCopyTokens}
        t={t}
      />

      <DeleteTokensModal
        visible={showDeleteModal}
        onCancel={() => setShowDeleteModal(false)}
        onConfirm={() => {
          batchDeleteTokens();
          setShowDeleteModal(false);
        }}
        selectedKeys={selectedKeys}
        t={t}
      />
    </>
  );
};

export default TokensActions;
