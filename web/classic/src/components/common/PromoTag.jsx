import React from 'react';
import { useTranslation } from 'react-i18next';

// 特价统一用深橙色，深浅主题自动切换
export const PROMO_COLOR = 'rgba(var(--semi-orange-7), 1)';

// 「特价」小标签：令牌页、使用日志共用，样子保持一致
const PromoTag = () => {
  const { t } = useTranslation();
  return (
    <span
      className='inline-flex h-4 shrink-0 items-center rounded px-1 text-[11px] font-medium leading-none'
      style={{
        color: PROMO_COLOR,
        background: 'rgba(var(--semi-orange-5), 0.16)',
      }}
    >
      {t('特价')}
    </span>
  );
};

export default PromoTag;
