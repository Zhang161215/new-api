import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, InputNumber, Modal, Select, Switch, Toast, Typography } from '@douyinfe/semi-ui';
import { API } from '../../helpers';

const { Text } = Typography;

const METHOD_OPTIONS = [
  { value: 'offline', label: '线下转账' },
  { value: 'usdt', label: 'USDT' },
];

// 和后端 TopUpBonusPercent 同一规则：取不超过实收金额（取整）的最高一档，比例 <= 0 表示不送，上限 100%
function bonusPercentFor(tiers, money) {
  const amount = Math.floor(Number(money) || 0);
  let best = 0;
  let pct = 0;
  Object.entries(tiers || {}).forEach(([threshold, p]) => {
    const th = Number(threshold);
    if (th > 0 && th <= amount && th > best) {
      best = th;
      pct = Number(p) || 0;
    }
  });
  if (pct <= 0) return 0;
  return Math.min(pct, 100);
}

export default function OfflineTopupModal({ visible, onCancel, onSuccess, t }) {
  const [userId, setUserId] = useState();
  const [userOptions, setUserOptions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [money, setMoney] = useState();
  const [method, setMethod] = useState('offline');
  const [creditQuota, setCreditQuota] = useState(true);
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [bonusTiers, setBonusTiers] = useState({});

  useEffect(() => {
    if (!visible) return;
    API.get('/api/user/topup/info', { skipErrorHandler: true })
      .then((res) => {
        if (res?.data?.success) setBonusTiers(res.data.data?.bonus || {});
      })
      .catch(() => {});
  }, [visible]);

  const bonusPreview = useMemo(() => {
    const pct = bonusPercentFor(bonusTiers, money);
    if (!creditQuota || pct <= 0 || !(Number(money) > 0)) return null;
    return { pct, usd: Math.floor(Number(money) * pct) / 100 };
  }, [bonusTiers, money, creditQuota]);

  useEffect(() => {
    if (!visible) return;
    setUserId(undefined);
    setUserOptions([]);
    setMoney(undefined);
    setMethod('offline');
    setCreditQuota(true);
    setRemark('');
  }, [visible]);

  const searchUsers = async (keyword) => {
    const q = String(keyword || '').trim();
    if (q.length < 1) {
      setUserOptions([]);
      return;
    }
    setSearching(true);
    try {
      const res = await API.get(
        `/api/user/search?keyword=${encodeURIComponent(q)}&p=1&page_size=20`,
      );
      const items = res?.data?.data?.items || res?.data?.data || [];
      setUserOptions(
        (Array.isArray(items) ? items : []).map((u) => ({
          value: u.id,
          label: `${u.username}  #${u.id}`,
        })),
      );
    } catch {
      setUserOptions([]);
    } finally {
      setSearching(false);
    }
  };

  const submit = async () => {
    if (!userId) {
      Toast.error(t('请选择用户'));
      return;
    }
    if (!(Number(money) >= 0.01)) {
      Toast.error(t('金额必须大于 0.01'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await API.post('/api/user/topup/offline', {
        user_id: userId,
        money: Number(money),
        payment_method: method,
        credit_quota: creditQuota,
        remark,
      });
      if (!res?.data?.success) {
        Toast.error(res?.data?.message || t('创建失败'));
        return;
      }
      const data = res.data.data || {};
      const quotaPerUnit = parseFloat(localStorage.getItem('quota_per_unit') || '500000') || 500000;
      const bonusUsd = Number(data.bonus_quota || 0) / quotaPerUnit;
      const bonusText = bonusUsd > 0 ? `，${t('含赠送')} $${bonusUsd.toFixed(2)}` : '';
      Toast.success(
        creditQuota
          ? t('已入账并记入签到累计') + bonusText + `  ${data.trade_no || ''}`
          : t('已记订单，未加额度') + `  ${data.trade_no || ''}`,
      );
      onSuccess?.();
    } catch (err) {
      Toast.error(err?.message || t('创建失败'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={t('记线下充值')}
      visible={visible}
      onCancel={onCancel}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onCancel}>{t('取消')}</Button>
          <Button theme='solid' type='primary' loading={submitting} onClick={submit}>
            {t('确认入账')}
          </Button>
        </div>
      }
      width={460}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <Text type='tertiary' size='small'>
            {t('用户')}
          </Text>
          <Select
            style={{ width: '100%', marginTop: 6 }}
            filter
            remote
            placeholder={t('搜用户名或 ID')}
            optionList={userOptions}
            value={userId}
            onChange={setUserId}
            onSearch={searchUsers}
            loading={searching}
            emptyContent={t('输入后搜索')}
          />
        </div>
        <div>
          <Text type='tertiary' size='small'>
            {t('实收金额（元，加余额时 1 元 = $1 额度）')}
          </Text>
          <InputNumber
            style={{ width: '100%', marginTop: 6 }}
            min={0.01}
            step={1}
            precision={2}
            hideButtons
            value={money}
            onChange={setMoney}
            placeholder='例如 50'
          />
          {bonusPreview && (
            <Text type='success' size='small' style={{ display: 'block', marginTop: 6 }}>
              {t('按充值赠送档位另送')} ${bonusPreview.usd.toFixed(2)}（{bonusPreview.pct}%）
              {t('，赠送部分不算真实充值、不开票')}
            </Text>
          )}
        </div>
        <div>
          <Text type='tertiary' size='small'>
            {t('收款方式')}
          </Text>
          <Select
            style={{ width: '100%', marginTop: 6 }}
            optionList={METHOD_OPTIONS}
            value={method}
            onChange={setMethod}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <Text>{t('同时加余额')}</Text>
            <div>
              <Text type='tertiary' size='small'>
                {t('已经后台加过额度的关掉，只补订单给签到用')}
              </Text>
            </div>
          </div>
          <Switch checked={creditQuota} onChange={setCreditQuota} />
        </div>
        <Input
          value={remark}
          onChange={setRemark}
          placeholder={t('备注，可选')}
          maxLength={80}
        />
      </div>
    </Modal>
  );
}
