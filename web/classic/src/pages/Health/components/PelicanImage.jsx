import React from 'react';
import { Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { formatFullDateTime } from '../utils';

// 模型返回的 SVG 只通过 img 显示，其中的脚本和外部资源不会执行或加载
const svgToSrc = (svg) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export const PelicanPreview = ({ drawing, onClose }) => {
  const { t } = useTranslation();
  return (
    <Modal
      visible={Boolean(drawing)}
      onCancel={onClose}
      footer={null}
      centered
      width={Math.min(640, window.innerWidth - 24)}
      title={t('鹈鹕测试')}
    >
      {drawing && (
        <div className='ch-pelican-preview'>
          <img src={svgToSrc(drawing.svg)} alt={t('骑自行车的鹈鹕')} />
          <p>
            {drawing.model} · {formatFullDateTime(drawing.created_at)}
          </p>
        </div>
      )}
    </Modal>
  );
};

export const PelicanThumb = ({ drawing, onOpen }) => {
  const { t } = useTranslation();
  return (
    <button type='button' className='ch-pelican-thumb' onClick={onOpen}>
      <img src={svgToSrc(drawing.svg)} alt={t('骑自行车的鹈鹕')} />
      <span>{formatFullDateTime(drawing.created_at).slice(5, 16)}</span>
    </button>
  );
};
