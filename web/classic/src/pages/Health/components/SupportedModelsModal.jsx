import React, { useEffect, useMemo, useState } from 'react';
import { Input, Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Search } from 'lucide-react';
import { copy, showSuccess } from '../../../helpers';

const SupportedModelsModal = ({ visible, groupItem, onClose }) => {
  const { t } = useTranslation();
  const [keyword, setKeyword] = useState('');
  const [copiedModel, setCopiedModel] = useState('');

  useEffect(() => {
    if (!visible) {
      setKeyword('');
      setCopiedModel('');
    }
  }, [visible]);

  const models = groupItem?.models || [];
  const filteredModels = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return models;
    return models.filter((m) => m.toLowerCase().includes(kw));
  }, [models, keyword]);

  const handleCopy = async (modelName) => {
    const ok = await copy(modelName);
    if (ok) {
      setCopiedModel(modelName);
      showSuccess(t('已复制模型名称'));
      setTimeout(() => {
        setCopiedModel((prev) => (prev === modelName ? '' : prev));
      }, 1500);
    }
  };

  if (!groupItem) return null;

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      footer={null}
      width={480}
      centered
      className='ch-modal ch-models-modal'
      title={
        <div className='ch-models-header'>
          <div className='ch-models-title'>{t('支持的模型')}</div>
          <div className='ch-models-sub'>{groupItem.name}</div>
        </div>
      }
    >
      <div className='ch-models-body'>
        <div className='ch-models-count'>
          {t('{{count}} 个模型', { count: filteredModels.length })}
        </div>

        <Input
          value={keyword}
          onChange={setKeyword}
          placeholder={t('搜索模型')}
          prefix={<Search size={14} />}
          showClear
          className='ch-models-search'
        />

        <div className='ch-models-list'>
          {filteredModels.length > 0 ? (
            filteredModels.map((modelName) => {
              const isCopied = copiedModel === modelName;
              return (
                <div key={modelName} className='ch-models-row'>
                  <span className='ch-models-id' title={modelName}>
                    {modelName}
                  </span>
                  <button
                    type='button'
                    className={`ch-copy-btn ${isCopied ? 'is-copied' : ''}`}
                    title={t('复制到剪贴板')}
                    aria-label={t('复制 {{model}}', { model: modelName })}
                    onClick={() => handleCopy(modelName)}
                  >
                    {isCopied ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              );
            })
          ) : (
            <div className='ch-models-empty'>{t('暂无匹配的模型')}</div>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default SupportedModelsModal;
