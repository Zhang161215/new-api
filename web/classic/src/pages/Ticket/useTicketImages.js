/*
工单待上传截图列表（提交工单弹窗、对话回复框共用）
- 预览用的 blob 地址在移除、清空、组件卸载时都会释放
- 校验提示和 createObjectURL 放在事件里做，不放进 setState 的 updater：
  updater 可能被 React 执行两次（StrictMode），会弹两次提示、多建一个释放不掉的 blob 地址
*/

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { showError } from '../../helpers';
import { validateTicketImage } from './ticketUtils';

const revokePreview = (img) => URL.revokeObjectURL(img.previewUrl);

export const useTicketImages = ({ maxImages, maxImageMb, limitMessage }) => {
  const { t } = useTranslation();
  const [images, setImages] = useState([]);
  // 始终是最新列表：连续两次拖入/粘贴发生在同一次渲染前也能正确计数，卸载时也能拿到最新的
  const imagesRef = useRef([]);

  const commit = (next) => {
    imagesRef.current = next;
    setImages(next);
  };

  const appendFiles = (fileList) => {
    const current = imagesRef.current;
    const added = [];
    for (const file of Array.from(fileList || [])) {
      if (current.length + added.length >= maxImages) {
        showError(limitMessage);
        break;
      }
      const err = validateTicketImage(file, maxImageMb, t);
      if (err) {
        showError(err);
        continue;
      }
      added.push({
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    if (added.length > 0) commit([...current, ...added]);
  };

  const removeImage = (id) => {
    const target = imagesRef.current.find((item) => item.id === id);
    if (!target) return;
    revokePreview(target);
    commit(imagesRef.current.filter((item) => item.id !== id));
  };

  const clearImages = () => {
    imagesRef.current.forEach(revokePreview);
    commit([]);
  };

  useEffect(
    () => () => {
      imagesRef.current.forEach(revokePreview);
    },
    [],
  );

  return { images, appendFiles, removeImage, clearImages };
};
