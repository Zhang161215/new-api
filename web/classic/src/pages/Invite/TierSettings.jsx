/* 本站：奖励规则（仅超级管理员）。编辑阶梯比例、试算，并预览保存后各邀请人的比例变化 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  InputNumber,
  Radio,
  RadioGroup,
  Switch,
  Table,
  Tag,
} from '@douyinfe/semi-ui';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import { buildSteps, formatMoney, formatPercent, stepIndexFor } from './tiers';

const MAX_TIERS = 10;

const serialize = (draft) =>
  JSON.stringify({
    enabled: draft.enabled,
    basis: draft.basis,
    tiers: draft.tiers.map((tier) => ({
      min_topup: Number(tier.min_topup),
      percent: Number(tier.percent),
    })),
  });

const TierSettings = ({ onSaved }) => {
  const { t } = useTranslation();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [inviters, setInviters] = useState([]);
  const [saving, setSaving] = useState(false);
  const [trialTotal, setTrialTotal] = useState(1000);
  const [trialMoney, setTrialMoney] = useState(100);

  const load = useCallback(async () => {
    try {
      const res = await API.get('/api/affiliate-rebates/tiers');
      const { success, message, data } = res.data;
      if (!success) {
        showError(message);
        return;
      }
      const loaded = {
        basePercent: Number(data.base_percent || 0),
        enabled: Boolean(data.config?.enabled),
        basis: data.config?.basis || 'invitees',
        tiers: data.config?.tiers || [],
      };
      setSaved(loaded);
      setDraft(loaded);
      setInviters(data.inviters || []);
    } catch {
      showError(t('加载失败'));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const problem = useMemo(() => {
    if (!draft) return '';
    if (!(draft.basePercent >= 0 && draft.basePercent <= 100)) {
      return t('基础比例必须在 0 到 100 之间');
    }
    if (draft.enabled && draft.tiers.length === 0) {
      return t('启用阶梯比例前，至少要添加一档');
    }
    for (let i = 0; i < draft.tiers.length; i++) {
      const min = Number(draft.tiers[i].min_topup);
      const percent = Number(draft.tiers[i].percent);
      const prevMin = i > 0 ? Number(draft.tiers[i - 1].min_topup) : 0;
      const prevPercent =
        i > 0 ? Number(draft.tiers[i - 1].percent) : draft.basePercent;
      if (!(min > prevMin)) {
        return t('第 {{n}} 档的累计充值要大于 {{amount}}', {
          n: i + 1,
          amount: formatMoney(prevMin),
        });
      }
      if (!(percent > prevPercent && percent <= 100)) {
        return t('第 {{n}} 档的比例要大于 {{p}}，且不超过 100%', {
          n: i + 1,
          p: formatPercent(prevPercent),
        });
      }
    }
    return '';
  }, [draft, t]);

  if (!draft) return <div className='inv-loading'>{t('加载中...')}</div>;

  const dirty =
    serialize(draft) !== serialize(saved) ||
    draft.basePercent !== saved.basePercent;
  const update = (patch) => setDraft({ ...draft, ...patch });
  const updateTier = (index, patch) =>
    update({
      tiers: draft.tiers.map((tier, i) =>
        i === index ? { ...tier, ...patch } : tier,
      ),
    });

  const addTier = () => {
    const last = draft.tiers[draft.tiers.length - 1];
    update({
      tiers: [
        ...draft.tiers,
        last
          ? {
              min_topup: Number(last.min_topup || 0) * 2,
              percent: Number(last.percent || 0) + 1,
            }
          : { min_topup: 1000, percent: draft.basePercent + 1 },
      ],
    });
  };

  const save = async () => {
    if (problem) {
      showError(problem);
      return;
    }
    setSaving(true);
    try {
      const changes = [];
      if (draft.basePercent !== saved.basePercent) {
        changes.push({
          key: 'AffiliateRebatePercent',
          value: String(draft.basePercent),
        });
      }
      if (serialize(draft) !== serialize(saved)) {
        changes.push({ key: 'AffiliateRebateTiers', value: serialize(draft) });
      }
      for (const change of changes) {
        const res = await API.put('/api/option/', change);
        if (!res.data.success) {
          showError(res.data.message);
          return;
        }
      }
      showSuccess(t('保存成功'));
      onSaved?.();
      await load();
    } catch {
      showError(t('保存失败，请重试'));
    } finally {
      setSaving(false);
    }
  };

  const stepsOf = (config) =>
    buildSteps(config.basePercent, config.enabled ? config.tiers : []);
  const draftSteps = stepsOf(draft);
  const savedSteps = stepsOf(saved);
  const totalOf = (row, basis) =>
    basis === 'self' ? row.self_topup : row.invitee_topup;
  const percentOf = (steps, total) => steps[stepIndexFor(steps, total)].percent;

  // 每档现在有多少邀请人（没启用时也按草稿的档位数，方便定门槛）
  const allSteps = [
    { min_topup: 0, percent: draft.basePercent },
    ...draft.tiers.map((tier) => ({
      min_topup: Number(tier.min_topup || 0),
      percent: Number(tier.percent || 0),
    })),
  ];
  const counts = allSteps.map(() => 0);
  inviters.forEach((row) => {
    counts[stepIndexFor(allSteps, totalOf(row, draft.basis))] += 1;
  });

  const trialPercent = percentOf(draftSteps, trialTotal);

  const columns = [
    {
      title: t('邀请人'),
      dataIndex: 'username',
      render: (v, row) => (
        <span className='inv-cell-strong'>
          {v || '-'} <span className='inv-muted-text'>#{row.inviter_id}</span>
        </span>
      ),
    },
    {
      title: t('充值过的好友'),
      dataIndex: 'invitee_count',
      render: (v) => <span className='inv-mono'>{v}</span>,
    },
    {
      title: t('好友累计充值'),
      dataIndex: 'invitee_topup',
      render: (v) => <span className='inv-mono'>{formatMoney(v)}</span>,
    },
    {
      title: t('自己累计充值'),
      dataIndex: 'self_topup',
      render: (v) => <span className='inv-mono'>{formatMoney(v)}</span>,
    },
    {
      title: t('累计奖励'),
      dataIndex: 'rebate_money',
      render: (v) => <span className='inv-mono'>{formatMoney(v)}</span>,
    },
    {
      title: t('奖励比例'),
      dataIndex: 'percent',
      render: (_, row) => {
        const now = percentOf(savedSteps, totalOf(row, saved.basis));
        const after = percentOf(draftSteps, totalOf(row, draft.basis));
        return (
          <span className='inv-mono'>
            <Tag color={now > saved.basePercent ? 'blue' : 'grey'}>
              {formatPercent(now)}
            </Tag>
            {after !== now && (
              <>
                {' → '}
                <Tag color={after > now ? 'green' : 'orange'}>
                  {formatPercent(after)}
                </Tag>
              </>
            )}
          </span>
        );
      },
    },
  ];

  return (
    <div className='inv-rules'>
      <section className='inv-workspace'>
        <div className='inv-card inv-rules-editor'>
          <div className='inv-rules-switch'>
            <div>
              <div className='inv-card-title'>{t('累计充值阶梯')}</div>
              <div className='inv-card-desc'>
                {t('累计充值越多，奖励比例越高。关闭时所有人都按基础比例。')}
              </div>
            </div>
            <Switch
              checked={draft.enabled}
              onChange={(enabled) => update({ enabled })}
              aria-label={t('启用累计充值阶梯')}
            />
          </div>

          <div className='inv-field-group'>
            <span className='inv-field-label'>{t('累计充值怎么算')}</span>
            <RadioGroup
              value={draft.basis}
              onChange={(e) => update({ basis: e.target.value })}
              direction='vertical'
            >
              <Radio
                value='invitees'
                extra={t('同 IP 不计奖励的和已撤销的不算')}
              >
                {t('邀请来的好友一共充了多少')}
              </Radio>
              <Radio value='self' extra={t('只算钱包充值，不含买订阅')}>
                {t('邀请人自己一共充了多少')}
              </Radio>
            </RadioGroup>
          </div>

          <div className='inv-tier-rows'>
            <div className='inv-tier-row is-head'>
              <span>{t('累计充值满')}</span>
              <span>{t('奖励比例')}</span>
              <span>{t('现在的人数')}</span>
              <span />
            </div>
            <div className='inv-tier-row'>
              <span className='inv-tier-base'>{t('基础比例')}</span>
              <InputNumber
                value={draft.basePercent}
                min={0}
                max={100}
                step={0.5}
                suffix='%'
                aria-label={t('基础比例')}
                onChange={(v) => update({ basePercent: Number(v || 0) })}
              />
              <span className='inv-mono inv-muted-text'>{counts[0]}</span>
              <span />
            </div>
            {draft.tiers.map((tier, i) => (
              <div className='inv-tier-row' key={i}>
                <InputNumber
                  value={tier.min_topup}
                  min={0}
                  step={100}
                  prefix='$'
                  aria-label={t('第 {{n}} 档累计充值', { n: i + 1 })}
                  onChange={(v) => updateTier(i, { min_topup: v })}
                />
                <InputNumber
                  value={tier.percent}
                  min={0}
                  max={100}
                  step={0.5}
                  suffix='%'
                  aria-label={t('第 {{n}} 档比例', { n: i + 1 })}
                  onChange={(v) => updateTier(i, { percent: v })}
                />
                <span className='inv-mono inv-muted-text'>{counts[i + 1]}</span>
                <Button
                  theme='borderless'
                  type='danger'
                  icon={<Trash2 size={14} />}
                  aria-label={t('删除第 {{n}} 档', { n: i + 1 })}
                  onClick={() =>
                    update({ tiers: draft.tiers.filter((_, j) => j !== i) })
                  }
                />
              </div>
            ))}
          </div>

          <Button
            theme='light'
            icon={<Plus size={14} />}
            disabled={draft.tiers.length >= MAX_TIERS}
            onClick={addTier}
          >
            {t('添加一档')}
          </Button>

          <div className='inv-rules-foot'>
            <span className={problem ? 'inv-rules-problem' : 'inv-muted-text'}>
              {problem || t('达到新一档后，从下一笔充值起按新比例；以前的奖励不变')}
            </span>
            <div className='inv-rules-actions'>
              <Button disabled={!dirty || saving} onClick={() => setDraft(saved)}>
                {t('放弃修改')}
              </Button>
              <Button
                theme='solid'
                loading={saving}
                disabled={!dirty || Boolean(problem)}
                onClick={save}
              >
                {t('保存')}
              </Button>
            </div>
          </div>
        </div>

        <aside className='inv-right-col'>
          <div className='inv-card inv-trial'>
            <div className='inv-card-title'>{t('试算')}</div>
            <div className='inv-field-group'>
              <label className='inv-field-label'>{t('已经累计充值')}</label>
              <InputNumber
                value={trialTotal}
                min={0}
                step={100}
                prefix='$'
                aria-label={t('已经累计充值')}
                onChange={(v) => setTrialTotal(Number(v || 0))}
              />
            </div>
            <div className='inv-field-group'>
              <label className='inv-field-label'>{t('好友这次充值')}</label>
              <InputNumber
                value={trialMoney}
                min={0}
                step={10}
                prefix='$'
                aria-label={t('好友这次充值')}
                onChange={(v) => setTrialMoney(Number(v || 0))}
              />
            </div>
            <div className='inv-trial-result'>
              <span className='inv-muted-text'>
                {t('按 {{p}} 奖励', { p: formatPercent(trialPercent) })}
              </span>
              <span className='inv-claim-amount inv-mono'>
                {formatMoney((trialMoney * trialPercent) / 100)}
              </span>
            </div>
          </div>
        </aside>
      </section>

      <section className='inv-card inv-bill-card'>
        <div>
          <div className='inv-card-title'>{t('各邀请人现在的比例')}</div>
          <div className='inv-card-desc'>
            {dirty
              ? t('箭头后面是保存后的比例')
              : t('改上面的档位，这里会先显示保存后的变化')}
          </div>
        </div>
        <Table
          className='inv-bill-table'
          size='small'
          rowKey='inviter_id'
          columns={columns}
          dataSource={inviters}
          pagination={inviters.length > 10 ? { pageSize: 10 } : false}
          empty={<div className='inv-empty-box'>{t('还没有邀请奖励记录')}</div>}
        />
      </section>
    </div>
  );
};

export default TierSettings;
