/* 本站：奖励规则（仅超级管理员）。编辑阶梯比例、试算，并预览保存后各邀请人的比例变化 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  Tooltip,
} from '@douyinfe/semi-ui';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API, showError, showSuccess } from '../../helpers';
import { buildSteps, formatMoney, formatPercent, stepIndexFor } from './tiers';

const MAX_TIERS = 10;

const serialize = (draft) =>
  JSON.stringify({
    enabled: draft.enabled,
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
  const [rateForm, setRateForm] = useState(null);
  const [rateSaving, setRateSaving] = useState(false);
  const [userOptions, setUserOptions] = useState([]);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);
  const [trialTotal, setTrialTotal] = useState(1000);
  const [trialMoney, setTrialMoney] = useState(100);

  // 手动比例改完只刷新列表，不丢正在编辑的档位
  const load = useCallback(async (keepDraft = false) => {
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
        tiers: data.config?.tiers || [],
      };
      setSaved(loaded);
      if (!keepDraft) setDraft(loaded);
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

  const openRate = (form) => {
    setUserOptions([]);
    setRateForm(form);
  };

  const searchUsers = async (keyword) => {
    const seq = ++searchSeq.current;
    // 选中后搜索框会清空，这时保留选项，否则只能显示用户编号
    if (!keyword.trim()) {
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      const res = await API.get('/api/user/search', {
        params: { keyword: keyword.trim(), p: 1, page_size: 20 },
      });
      if (seq !== searchSeq.current) return;
      if (res.data.success) {
        setUserOptions(
          (res.data.data?.items || []).map((user) => ({
            value: user.id,
            label: `${user.username} #${user.id}`,
          })),
        );
      }
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  };

  const saveRate = async () => {
    setRateSaving(true);
    try {
      const res = await API.put(
        `/api/affiliate-rebates/rates/${rateForm.user_id}`,
        { percent: Number(rateForm.percent), remark: rateForm.remark },
      );
      if (!res.data.success) {
        showError(res.data.message);
        return;
      }
      showSuccess(t('保存成功'));
      setRateForm(null);
      onSaved?.();
      await load(true);
    } catch {
      showError(t('保存失败，请重试'));
    } finally {
      setRateSaving(false);
    }
  };

  const clearRate = (row) => {
    Modal.confirm({
      title: t('{{name}} 恢复按规则算？', {
        name: row.username || `#${row.inviter_id}`,
      }),
      content: t('手动设置的比例会取消，之后的充值按基础比例和阶梯算。'),
      onOk: async () => {
        try {
          const res = await API.delete(
            `/api/affiliate-rebates/rates/${row.inviter_id}`,
          );
          if (!res.data.success) {
            showError(res.data.message);
            return;
          }
          showSuccess(t('已恢复按规则算'));
          onSaved?.();
          await load(true);
        } catch {
          showError(t('操作失败'));
        }
      },
    });
  };

  const rateFormValid =
    rateForm?.user_id > 0 &&
    rateForm.percent !== '' &&
    Number(rateForm.percent) >= 0 &&
    Number(rateForm.percent) <= 100;

  const stepsOf = (config) =>
    buildSteps(config.basePercent, config.enabled ? config.tiers : []);
  const draftSteps = stepsOf(draft);
  const savedSteps = stepsOf(saved);
  const isCustom = (row) => row.custom_percent != null;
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
    if (isCustom(row)) return;
    counts[stepIndexFor(allSteps, row.self_topup)] += 1;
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
        if (isCustom(row)) {
          const tag = (
            <Tag color='violet'>
              {formatPercent(row.custom_percent)} · {t('手动')}
            </Tag>
          );
          return row.custom_remark ? (
            <Tooltip content={row.custom_remark}>{tag}</Tooltip>
          ) : (
            tag
          );
        }
        const now = percentOf(savedSteps, row.self_topup);
        const after = percentOf(draftSteps, row.self_topup);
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
    {
      title: t('操作'),
      dataIndex: 'op',
      render: (_, row) => (
        <span className='inv-rate-ops'>
          <Button
            size='small'
            theme='light'
            icon={<Pencil size={12} />}
            onClick={() =>
              openRate({
                user_id: row.inviter_id,
                username: row.username,
                percent: isCustom(row)
                  ? row.custom_percent
                  : percentOf(savedSteps, row.self_topup),
                remark: row.custom_remark || '',
              })
            }
          >
            {isCustom(row) ? t('修改') : t('手动设置')}
          </Button>
          {isCustom(row) && (
            <Button
              size='small'
              theme='light'
              type='tertiary'
              onClick={() => clearRate(row)}
            >
              {t('恢复按规则')}
            </Button>
          )}
        </span>
      ),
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
                {t('邀请人自己的钱包充值越多，奖励比例越高（不含买订阅）。关闭时按基础比例。')}
              </div>
            </div>
            <Switch
              checked={draft.enabled}
              onChange={(enabled) => update({ enabled })}
              aria-label={t('启用累计充值阶梯')}
            />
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
              {problem || t('达到新一档后，好友之后的充值按新比例奖励；以前的奖励不变')}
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
              <label className='inv-field-label'>{t('邀请人已充值')}</label>
              <InputNumber
                value={trialTotal}
                min={0}
                step={100}
                prefix='$'
                aria-label={t('邀请人已充值')}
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
        <div className='inv-rules-switch'>
          <div>
            <div className='inv-card-title'>{t('各邀请人现在的比例')}</div>
            <div className='inv-card-desc'>
              {dirty
                ? t('箭头后面是保存后的比例')
                : t('手动设置的比例优先，不受上面的档位影响')}
            </div>
          </div>
          <Button
            theme='light'
            icon={<Plus size={14} />}
            onClick={() =>
              openRate({ user_id: undefined, percent: '', remark: '' })
            }
          >
            {t('手动设置比例')}
          </Button>
        </div>
        <Table
          className='inv-bill-table inv-rate-table'
          size='small'
          rowKey='inviter_id'
          columns={columns}
          dataSource={inviters}
          pagination={inviters.length > 10 ? { pageSize: 10 } : false}
          empty={<div className='inv-empty-box'>{t('还没有邀请奖励记录')}</div>}
        />
      </section>

      <Modal
        title={
          rateForm?.username
            ? t('设置 {{name}} 的奖励比例', { name: rateForm.username })
            : t('手动设置比例')
        }
        visible={Boolean(rateForm)}
        onCancel={() => setRateForm(null)}
        onOk={saveRate}
        okText={t('保存')}
        cancelText={t('取消')}
        confirmLoading={rateSaving}
        okButtonProps={{ disabled: !rateFormValid }}
        width={440}
        style={{ maxWidth: '92vw' }}
      >
        {rateForm && (
          <div className='inv-rate-form'>
            {!rateForm.username && (
              <div className='inv-field-group'>
                <span className='inv-field-label'>{t('邀请人')}</span>
                <Select
                  filter
                  remote
                  loading={searching}
                  value={rateForm.user_id}
                  optionList={userOptions}
                  onSearch={searchUsers}
                  onChange={(v) => setRateForm((f) => ({ ...f, user_id: v }))}
                  placeholder={t('输入用户名或 ID 搜索')}
                  emptyContent={t('输入用户名或 ID 搜索')}
                  aria-label={t('邀请人')}
                  style={{ width: '100%' }}
                />
              </div>
            )}
            <div className='inv-field-group'>
              <span className='inv-field-label'>{t('奖励比例')}</span>
              <InputNumber
                value={rateForm.percent}
                min={0}
                max={100}
                step={0.5}
                suffix='%'
                aria-label={t('手动奖励比例')}
                style={{ width: '100%' }}
                onChange={(v) => setRateForm((f) => ({ ...f, percent: v }))}
              />
            </div>
            <div className='inv-field-group'>
              <span className='inv-field-label'>{t('备注（用户看不到）')}</span>
              <Input
                value={rateForm.remark}
                maxLength={100}
                onChange={(v) => setRateForm((f) => ({ ...f, remark: v }))}
              />
            </div>
            <div className='inv-muted-text'>
              {t('只影响之后的充值。填 0 表示不给奖励。')}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default TierSettings;
