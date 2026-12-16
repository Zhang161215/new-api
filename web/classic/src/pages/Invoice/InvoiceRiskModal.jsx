/*
Copyright (C) 2025 QuantumNous
进入开票中心前的「开票风险须知」确认弹窗
*/

import React, { useEffect, useState } from 'react';
import { Checkbox, Modal } from '@douyinfe/semi-ui';
import { ShieldAlert } from 'lucide-react';

const InvoiceRiskModal = ({ visible, items = [], onCancel, onConfirm, t }) => {
  const [checkedMap, setCheckedMap] = useState({});

  useEffect(() => {
    if (visible) {
      setCheckedMap({});
    }
  }, [visible]);

  const list = items.length
    ? items
    : [
        '我知悉发票内容必须与实际交易一致。',
        '我知悉开票信息有误可能导致延迟或无法开票。',
      ];

  const allChecked = list.every((_, idx) => Boolean(checkedMap[idx]));

  const toggle = (idx) => {
    setCheckedMap((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <Modal
      visible={visible}
      closable={false}
      maskClosable={false}
      centered
      width='min(460px, calc(100vw - 24px))'
      className='inv-detail-modal'
      title={
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={18} color='#2563eb' />
          <span>{t('开票风险须知')}</span>
        </div>
      }
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type='button' className='inv-pill-btn' onClick={onCancel}>
            {t('取消')}
          </button>
          <button
            type='button'
            className='inv-pill-btn is-primary'
            disabled={!allChecked}
            onClick={onConfirm}
          >
            {t('继续')}
          </button>
        </div>
      }
    >
      <div style={{ fontSize: 13, color: 'var(--semi-color-text-2)' }}>
        {t('申请开票前，请阅读并确认以下事项。')}
      </div>
      <div className='inv-risk-list'>
        {list.map((text, idx) => (
          <div
            key={idx}
            className='inv-risk-item'
            onClick={() => toggle(idx)}
            role='checkbox'
            aria-checked={Boolean(checkedMap[idx])}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggle(idx);
              }
            }}
          >
            <Checkbox
              checked={Boolean(checkedMap[idx])}
              onChange={() => {}}
              style={{ marginTop: 2, pointerEvents: 'none' }}
            />
            <span>{text}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
};

export default InvoiceRiskModal;
