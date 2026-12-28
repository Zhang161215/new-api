import React, { useEffect, useState } from 'react';
import {
  Button,
  DatePicker,
  InputNumber,
  Modal,
  Typography,
} from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../../../hooks/common/useIsMobile';

const { Text } = Typography;

const QUICK_DAYS = [1, 3, 7];
const DAY = 86400 * 1000;

const Field = ({ label, children }) => (
  <div style={{ marginBottom: 16 }}>
    <div style={{ marginBottom: 6, fontWeight: 600 }}>{label}</div>
    {children}
  </div>
);

// 给一个分组设置临时特价：倍率 + 起止时间，保存后立即生效，到点自动恢复
export default function GroupPromotionModal({
  group,
  promotion,
  saving,
  onSave,
  onClose,
}) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [ratio, setRatio] = useState();
  const [start, setStart] = useState(null);
  const [end, setEnd] = useState(null);

  useEffect(() => {
    if (!group) return;
    // 已结束的特价重新设置时，时间从现在算起
    const live = promotion && promotion.end_at * 1000 > Date.now();
    setRatio(promotion?.ratio);
    setStart(live ? new Date(promotion.start_at * 1000) : new Date());
    setEnd(live ? new Date(promotion.end_at * 1000) : null);
  }, [group, promotion]);

  const base = Number(group?.ratio);
  let error = '';
  if (!(ratio > 0)) error = t('请填写特价倍率');
  else if (ratio >= base) error = t('特价倍率要低于原倍率 {{ratio}}x', { ratio: base });
  else if (!start || !end) error = t('请选择特价的开始和结束时间');
  else if (end <= start) error = t('结束时间要晚于开始时间');
  else if (end.getTime() <= Date.now()) error = t('结束时间已经过去了');

  return (
    <Modal
      title={t('{{group}} 的临时特价', {
        group: group?.name || '',
        interpolation: { escapeValue: false },
      })}
      visible={!!group}
      onCancel={onClose}
      width={isMobile ? '94%' : 460}
      centered
      footer={
        <div className='flex items-center justify-between'>
          {promotion ? (
            <Button type='danger' loading={saving} onClick={() => onSave(null)}>
              {t('取消特价')}
            </Button>
          ) : (
            <span />
          )}
          <Button
            theme='solid'
            loading={saving}
            disabled={!!error}
            onClick={() =>
              onSave({
                ratio,
                start_at: Math.floor(start.getTime() / 1000),
                end_at: Math.floor(end.getTime() / 1000),
              })
            }
          >
            {t('保存')}
          </Button>
        </div>
      }
    >
      <Field label={t('特价倍率')}>
        <InputNumber
          value={ratio}
          min={0}
          step={0.01}
          style={{ width: '100%' }}
          placeholder={t('原倍率 {{ratio}}x', { ratio: base })}
          onChange={(v) => setRatio(v === '' ? undefined : Number(v))}
        />
      </Field>
      <Field label={t('开始时间')}>
        <DatePicker
          type='dateTime'
          value={start}
          style={{ width: '100%' }}
          onChange={(v) => setStart(v || null)}
        />
      </Field>
      <Field label={t('结束时间')}>
        <DatePicker
          type='dateTime'
          value={end}
          style={{ width: '100%' }}
          onChange={(v) => setEnd(v || null)}
        />
        <div className='flex gap-2 mt-2'>
          {QUICK_DAYS.map((n) => (
            <Button
              key={n}
              size='small'
              onClick={() =>
                setEnd(new Date((start || new Date()).getTime() + n * DAY))
              }
            >
              {t('{{n}} 天', { n })}
            </Button>
          ))}
        </div>
      </Field>
      <Text type={error ? 'warning' : 'tertiary'} size='small'>
        {error || t('到结束时间自动恢复原倍率。套餐价不受影响。')}
      </Text>
    </Modal>
  );
}
