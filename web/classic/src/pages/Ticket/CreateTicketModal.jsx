/*
提交工单弹窗（1:1 参考设计图 + 完整截图粘贴/拖入校验与 API Key 自动打码提示）
*/

import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import { AlertTriangle, ImagePlus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showInfo, showSuccess } from '../../helpers';
import {
  buildTicketPayload,
  extractClipboardImages,
  notifyTicketBadgeRefresh,
  validateTicketImage,
} from './ticketUtils';

const CreateTicketModal = ({ visible, config, onClose, onCreated }) => {
  const { t } = useTranslation();
  const categories = config?.categories || [];
  const maxImages = Number(config?.max_images || 3);
  const maxImageMb = Number(config?.max_image_mb || 3);
  const maxContent = Number(config?.max_content || 2000);

  const [category, setCategory] = useState('');
  const [content, setContent] = useState('');
  const [images, setImages] = useState([]); // { id, file, previewUrl }
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (visible) {
      setCategory((prev) =>
        categories.some((c) => c.key === prev)
          ? prev
          : categories[0]?.key || '',
      );
    } else {
      images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
      setImages([]);
      setContent('');
      setDragging(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, categories.length]);

  const appendFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    setImages((prev) => {
      const next = [...prev];
      for (const file of incoming) {
        if (next.length >= maxImages) {
          showError(t('最多只能上传 {{n}} 张截图', { n: maxImages }));
          break;
        }
        const err = validateTicketImage(file, maxImageMb);
        if (err) {
          showError(err);
          continue;
        }
        next.push({
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          file,
          previewUrl: URL.createObjectURL(file),
        });
      }
      return next;
    });
  };

  const removeImage = (id) => {
    setImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handlePaste = (e) => {
    const pasted = extractClipboardImages(e.clipboardData);
    if (pasted.length > 0) {
      e.preventDefault();
      appendFiles(pasted);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files?.length) {
      appendFiles(e.dataTransfer.files);
    }
  };

  const handleSubmit = async () => {
    if (!category) {
      showError(t('请选择问题类型'));
      return;
    }
    if (!content.trim()) {
      showError(t('请填写问题描述'));
      return;
    }
    if (content.length > maxContent) {
      showError(t('问题描述不能超过 {{n}} 字', { n: maxContent }));
      return;
    }

    setSubmitting(true);
    try {
      const { body, isFormData } = buildTicketPayload({
        category,
        content,
        images,
      });
      const res = await API.post(
        '/api/ticket',
        body,
        isFormData
          ? { headers: { 'Content-Type': 'multipart/form-data' } }
          : undefined,
      );
      const { success, message, data } = res.data || {};
      if (!success) {
        showError(message || t('提交失败'));
        return;
      }
      showSuccess(t('工单已提交'));
      if (data?.masked) {
        showInfo(t('已自动隐藏 API Key'));
      }
      notifyTicketBadgeRefresh();
      onCreated?.(data?.ticket);
      onClose?.();
    } catch (err) {
      showError(err?.response?.data?.message || t('提交失败'));
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = !!category && content.trim().length > 0 && !submitting;

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      footer={null}
      centered
      width={560}
      className='tk-create-modal'
      title={
        <div className='tk-create-head'>
          <h3>{t('提交工单')}</h3>
          <p>{t('请选择问题类型并描述情况，可直接粘贴或拖入截图。')}</p>
        </div>
      }
    >
      <div className='tk-create-form'>
        <div>
          <div className='tk-field-head'>
            <span className='tk-field-label'>{t('问题类型')}</span>
          </div>
          <div className='tk-cat-grid'>
            {categories.map((item) => {
              const active = category === item.key;
              return (
                <button
                  key={item.key}
                  type='button'
                  className={`tk-cat-pill${active ? ' is-active' : ''}`}
                  onClick={() => setCategory(item.key)}
                >
                  <span>{item.label}</span>
                  {active ? <span className='tk-cat-dot' /> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className='tk-field-head'>
            <span className='tk-field-label'>{t('问题描述')}</span>
            <span className='tk-muted tk-mono'>
              {content.length.toLocaleString()} / {maxContent.toLocaleString()}
            </span>
          </div>

          <div
            className={`tk-editor-box${dragging ? ' is-dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <textarea
              className='tk-editor-textarea'
              maxLength={maxContent}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onPaste={handlePaste}
              placeholder={t(
                '请描述您遇到的问题或建议（可 Ctrl+V 粘贴或拖入截图，最多 {{n}} 张，每张 ≤{{mb}}MB）...',
                { n: maxImages, mb: maxImageMb },
              )}
            />

            {images.length > 0 && (
              <div className='tk-thumb-strip'>
                {images.map((img) => (
                  <div className='tk-thumb-item' key={img.id}>
                    <img src={img.previewUrl} alt='' />
                    <button
                      type='button'
                      className='tk-thumb-remove'
                      onClick={() => removeImage(img.id)}
                      aria-label={t('移除图片')}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className='tk-editor-bar'>
              <div className='tk-editor-bar-left'>
                <input
                  ref={fileInputRef}
                  type='file'
                  accept='image/png,image/jpeg,image/webp'
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    appendFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type='button'
                  className='tk-upload-btn'
                  disabled={images.length >= maxImages}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus size={13} />
                  <span>
                    {t('添加截图')}
                    {images.length > 0 ? ` (${images.length}/${maxImages})` : ''}
                  </span>
                </button>
                <span className='tk-muted'>
                  PNG / JPG / 静态 WebP（最多 {maxImages} 张，每张 ≤{maxImageMb}
                  MB）
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className='tk-security-tip'>
          <AlertTriangle size={15} />
          <span>{t('请勿在工单中填写完整 API Key 或密码。')}</span>
        </div>

        <div className='tk-create-foot'>
          <button
            type='button'
            className='tk-pill-btn'
            onClick={onClose}
            disabled={submitting}
          >
            {t('取消')}
          </button>
          <button
            type='button'
            className='tk-pill-btn primary'
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            {submitting ? t('提交中...') : t('提交')}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default CreateTicketModal;
