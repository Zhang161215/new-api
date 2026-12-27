import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Tag,
} from '@douyinfe/semi-ui';
import { Copy, Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { showError, showSuccess } from '../../helpers';
import {
  COST_CATEGORIES,
  costCategoryMeta,
  createOpsCost,
  deleteOpsCost,
  updateOpsCost,
} from './costApi';

const shanghaiYmd = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const pick = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: pick('year'), m: pick('month'), d: pick('day') };
};

const shanghaiDayStartTs = (value) => {
  const { y, m, d } = shanghaiYmd(new Date(value));
  return Math.floor(
    new Date(
      `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+08:00`,
    ).getTime() / 1000,
  );
};

const formatCostDate = (ts) => {
  const { y, m, d } = shanghaiYmd(new Date(Number(ts || 0) * 1000));
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
};

const percentText = (value, total) => {
  if (!total) return '—';
  const pct = (Number(value || 0) / total) * 100;
  if (pct > 0 && pct < 0.1) return `${pct.toFixed(2)}%`;
  return `${pct.toFixed(1)}%`;
};

// 成本按人民币记账（和到账口径一致）。填美元时按站点设置里的美元汇率（/api/status 的
// usd_exchange_rate）换成人民币；以前读的 localStorage 键从来没人写，一直落在写死的 7.2 上。
const getExchangeRate = () => {
  try {
    const status = JSON.parse(localStorage.getItem('status') || '{}');
    const rate = Number(status?.usd_exchange_rate);
    return Number.isFinite(rate) && rate > 0 ? rate : 7;
  } catch {
    return 7;
  }
};

const emptyForm = (start, end) => {
  const now = Date.now() / 1000;
  const date =
    now >= start && now <= end
      ? new Date()
      : new Date(Number(end || now) * 1000);
  return {
    id: 0,
    category: 'upstream',
    amount: undefined,
    currency: 'CNY',
    date,
    note: '',
  };
};

const toCnyAmount = (amount, currency, rate) => {
  const val = Number(amount || 0);
  if (!(val > 0)) return 0;
  if (currency === 'USD') {
    return Math.round(val * rate * 100) / 100;
  }
  return Math.round(val * 100) / 100;
};

// 美元录入时把原始美元金额记进备注，方便对账
const withUsdTag = (note, form) => {
  let text = String(note || '').trim();
  if (form.currency === 'USD' && !form.id) {
    const usdTag = '$' + Number(form.amount).toFixed(2);
    if (!text.includes(usdTag)) {
      text = text ? text + ' (' + usdTag + ')' : usdTag;
    }
  }
  return text.slice(0, 200);
};

// 校验并保存一笔成本，成功返回 true
const saveCost = async (form, t) => {
  const cny = toCnyAmount(form.amount, form.currency, getExchangeRate());
  if (!(cny > 0)) {
    showError(t('请填写大于 0 的金额'));
    return false;
  }
  if (!form.date) {
    showError(t('请选择发生日期'));
    return false;
  }
  const payload = {
    category: form.category,
    amount: cny,
    occurred_at: shanghaiDayStartTs(form.date),
    note: withUsdTag(form.note, form),
    title: costCategoryMeta(form.category).label,
  };
  try {
    if (form.id) {
      await updateOpsCost({ ...payload, id: form.id });
    } else {
      await createOpsCost(payload);
    }
    showSuccess(form.id ? t('成本记录已更新') : t('已记账'));
    return true;
  } catch (err) {
    showError(err.message || err);
    return false;
  }
};

// 同类别最近 60 笔里最常记的几个金额，点一下就能填
const frequentAmounts = (items, category) => {
  const count = new Map();
  [...items]
    .filter((item) => item.category === category && Number(item.amount) > 0)
    .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))
    .slice(0, 60)
    .forEach((item) => {
      const amount = Number(item.amount);
      count.set(amount, (count.get(amount) || 0) + 1);
    });
  return [...count.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([amount]) => amount);
};

const CostDonut = ({ items, total, center, sub }) => {
  const r = 61;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className='donut'>
      <svg viewBox='0 0 160 160' aria-hidden='true'>
        <circle
          cx='80'
          cy='80'
          r={r}
          fill='none'
          className='donut-track'
          strokeWidth='17'
        />
        {items.map((item) => {
          const length = total ? (item.value / total) * circ : 0;
          const gap = length > 2 ? 1.5 : 0;
          const dash = Math.max(0, length - gap);
          const node = (
            <circle
              key={item.name}
              cx='80'
              cy='80'
              r={r}
              fill='none'
              stroke={item.color}
              strokeWidth='17'
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
            />
          );
          offset += length;
          return node;
        })}
      </svg>
      <div className='donut-center'>
        <strong className='num'>{center}</strong>
        <span>{sub}</span>
      </div>
    </div>
  );
};

// 快捷录入表单，弹窗（inModal）与「成本账本」Tab 共用
const CostEntryForm = ({
  form,
  setForm,
  saving,
  onSubmit,
  onCancelEdit,
  items = [],
  inModal = false,
  t,
}) => {
  const rate = getExchangeRate();
  const cnyPreview =
    form.currency === 'USD' && Number(form.amount) > 0
      ? toCnyAmount(form.amount, 'USD', rate)
      : null;

  const formRef = useRef(null);
  const focusAmount = () =>
    formRef.current?.querySelector('.ops-cost-amount-wrap input')?.focus();
  // 弹窗打开就能直接打金额；晚一拍，避开 Semi 弹窗自己抢焦点
  useEffect(() => {
    if (!inModal) return undefined;
    const timer = setTimeout(focusAmount, 60);
    return () => clearTimeout(timer);
  }, [inModal]);

  const amounts = useMemo(
    () => (inModal ? frequentAmounts(items, form.category) : []),
    [inModal, items, form.category],
  );
  const dayActive = (offsetDays) =>
    form.date &&
    shanghaiDayStartTs(form.date) ===
      shanghaiDayStartTs(Date.now() + offsetDays * 86400 * 1000);

  const setQuickDay = (offsetDays) => {
    const d = new Date(Date.now() + offsetDays * 86400 * 1000);
    setForm((prev) => ({ ...prev, date: d }));
  };

  return (
    <form
      ref={formRef}
      className={`ops-cost-editor${form.id ? ' is-editing' : ''}${inModal ? ' in-modal' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(false);
      }}
    >
      <div className='ops-cost-cats'>
        {COST_CATEGORIES.map((cat) => {
          const active = form.category === cat.value;
          return (
            <button
              key={cat.value}
              type='button'
              className={`ops-cat-pill${active ? ' active' : ''}`}
              style={
                active
                  ? {
                      borderColor: cat.color,
                      color: cat.color,
                      background: `${cat.color}16`,
                    }
                  : undefined
              }
              onClick={() =>
                setForm((prev) => ({ ...prev, category: cat.value }))
              }
            >
              <i className='dot' style={{ background: cat.color }} />
              <span>{t(cat.label)}</span>
            </button>
          );
        })}
      </div>

      <div className='ops-cost-inputs'>
        <div className='ops-cost-amount-wrap'>
          <div
            className='ops-currency-toggle'
            role='group'
            aria-label={t('币种')}
          >
            {['CNY', 'USD'].map((cur) => (
              <button
                key={cur}
                type='button'
                className={form.currency === cur ? 'active' : ''}
                onClick={() => setForm((prev) => ({ ...prev, currency: cur }))}
              >
                {cur === 'USD' ? '$' : '¥'}
              </button>
            ))}
          </div>
          <InputNumber
            value={form.amount}
            min={0.01}
            max={10000000}
            step={1}
            hideButtons
            placeholder={
              form.currency === 'CNY' ? t('人民币金额') : t('美元金额')
            }
            onChange={(value) =>
              setForm((prev) => ({ ...prev, amount: value }))
            }
            size={inModal ? 'large' : 'default'}
            style={{ width: inModal ? '100%' : 132 }}
          />
          {cnyPreview != null ? (
            <span
              className='ops-fx-preview num'
              title={`按汇率 1 USD = ¥${rate} 换算`}
            >
              ≈ ¥{cnyPreview.toFixed(2)}
            </span>
          ) : null}
        </div>

        {amounts.length ? (
          <div className='ops-cost-amounts'>
            <span>{t('常用')}</span>
            {amounts.map((amount) => (
              <button
                key={amount}
                type='button'
                className={`ops-mini-chip num${form.currency === 'CNY' && Number(form.amount) === amount ? ' active' : ''}`}
                onClick={() => {
                  setForm((prev) => ({ ...prev, amount, currency: 'CNY' }));
                  focusAmount();
                }}
              >
                ¥{amount}
              </button>
            ))}
          </div>
        ) : null}

        <div className='ops-cost-date-wrap'>
          <DatePicker
            type='date'
            format='yyyy-MM-dd'
            value={form.date}
            onChange={(value) => setForm((prev) => ({ ...prev, date: value }))}
            style={{ width: 138 }}
          />
          <button
            type='button'
            className={`ops-mini-chip${dayActive(0) ? ' active' : ''}`}
            onClick={() => setQuickDay(0)}
          >
            {t('今天')}
          </button>
          <button
            type='button'
            className={`ops-mini-chip${dayActive(-1) ? ' active' : ''}`}
            onClick={() => setQuickDay(-1)}
          >
            {t('昨天')}
          </button>
        </div>

        <Input
          className='ops-cost-note-input'
          value={form.note}
          maxLength={200}
          placeholder={t('备注，如 OpenRouter / 东京机器（回车直接保存）')}
          onChange={(value) => setForm((prev) => ({ ...prev, note: value }))}
        />

        <div className='ops-cost-submit-group'>
          {form.id || inModal ? (
            <Button
              size={inModal ? 'default' : 'small'}
              type='tertiary'
              icon={inModal ? undefined : <X size={13} />}
              onClick={onCancelEdit}
            >
              {t('取消')}
            </Button>
          ) : null}
          {inModal && !form.id ? (
            <Button
              type='tertiary'
              disabled={saving}
              onClick={async () => {
                await onSubmit(true);
                focusAmount();
              }}
            >
              {t('保存并继续记')}
            </Button>
          ) : null}
          <Button
            htmlType='submit'
            type='primary'
            theme='solid'
            size={inModal ? 'default' : 'small'}
            icon={
              inModal ? undefined : form.id ? (
                <Pencil size={13} />
              ) : (
                <Plus size={13} />
              )
            }
            loading={saving}
          >
            {form.id ? t('保存修改') : inModal ? t('保存') : t('记一笔')}
          </Button>
        </div>
      </div>
    </form>
  );
};

// 独立全屏「成本账本」Tab 面板
export const CostLedgerPanel = ({
  items = [],
  start = 0,
  end = 0,
  income = 0,
  rangeLabel = '',
  formatMoney,
  onChanged,
}) => {
  const { t } = useTranslation();
  const [form, setForm] = useState(() => emptyForm(start, end));
  const [saving, setSaving] = useState(false);
  const [scope, setScope] = useState('period'); // 'period' | 'all'
  const [catFilter, setCatFilter] = useState('all');
  const [keyword, setKeyword] = useState('');

  const periodItems = useMemo(
    () =>
      items.filter((item) => {
        const ts = Number(item.occurred_at || 0);
        return ts >= start && ts <= end;
      }),
    [items, start, end],
  );

  const periodTotal = useMemo(
    () => periodItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [periodItems],
  );
  const allTotal = useMemo(
    () => items.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [items],
  );
  const netBalance = Number(income || 0) - periodTotal;

  const filteredItems = useMemo(() => {
    const base = scope === 'period' ? periodItems : items;
    const kw = keyword.trim().toLowerCase();
    return [...base]
      .filter((item) => {
        if (catFilter !== 'all' && item.category !== catFilter) return false;
        if (!kw) return true;
        const meta = costCategoryMeta(item.category);
        return (
          String(item.note || '')
            .toLowerCase()
            .includes(kw) ||
          String(meta.label || '')
            .toLowerCase()
            .includes(kw)
        );
      })
      .sort(
        (a, b) =>
          Number(b.occurred_at || 0) - Number(a.occurred_at || 0) ||
          Number(b.id || 0) - Number(a.id || 0),
      );
  }, [scope, periodItems, items, catFilter, keyword]);

  const filteredTotal = useMemo(
    () =>
      filteredItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [filteredItems],
  );

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    const ok = await saveCost(form, t);
    setSaving(false);
    if (!ok) return;
    setForm(emptyForm(start, end));
    onChanged?.();
  };

  const startEdit = (record) => {
    setForm({
      id: record.id,
      category: record.category || 'other',
      amount: Number(record.amount || 0),
      currency: 'CNY',
      date: new Date(Number(record.occurred_at || 0) * 1000),
      note: record.note || '',
    });
  };

  const reuseRecord = (record) => {
    setForm({
      id: 0,
      category: record.category || 'other',
      amount: Number(record.amount || 0),
      currency: 'CNY',
      date: new Date(),
      note: record.note || '',
    });
    showSuccess(t('已复用填充，确认日期后回车即可记账'));
  };

  const remove = (record) => {
    Modal.confirm({
      title: t('删除这条成本？'),
      content: `${costCategoryMeta(record.category).label} ${formatMoney(record.amount)}${record.note ? ` · ${record.note}` : ''}`,
      okText: t('删除'),
      cancelText: t('取消'),
      okButtonProps: { type: 'danger' },
      onOk: async () => {
        try {
          await deleteOpsCost(record.id);
          if (form.id === record.id) setForm(emptyForm(start, end));
          showSuccess(t('已删除'));
          await onChanged?.();
        } catch (err) {
          showError(err.message || err);
        }
      },
    });
  };

  const exportCsv = () => {
    if (!filteredItems.length) {
      showError(t('当前筛选无记录可导出'));
      return;
    }
    const header = ['日期', '类别', '金额(元)', '备注'];
    const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      header.join(','),
      ...filteredItems.map((row) =>
        [
          formatCostDate(row.occurred_at),
          costCategoryMeta(row.category).label,
          Number(row.amount || 0).toFixed(2),
          row.note || '',
        ]
          .map(escapeCsv)
          .join(','),
      ),
    ];
    const blob = new Blob([`\ufeff${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ops-costs-${scope === 'period' ? 'period' : 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className='ops-cost-ledger'>
      <div className='ops-ledger-summary'>
        <div className='card ops-ledger-kpi'>
          <span className='ops-lk-label'>
            {t('本期支出')} ({t(rangeLabel)})
          </span>
          <strong className='ops-lk-val num' style={{ color: '#e25c7a' }}>
            {formatMoney(periodTotal)}
          </strong>
          <span className='ops-lk-sub'>
            {periodItems.length} {t('笔支出')}
          </span>
        </div>
        <div className='card ops-ledger-kpi'>
          <span className='ops-lk-label'>{t('本期到账')}</span>
          <strong className='ops-lk-val num' style={{ color: '#0cb58a' }}>
            {formatMoney(income)}
          </strong>
          <span className='ops-lk-sub'>{t('含余额充值与订阅')}</span>
        </div>
        <div className='card ops-ledger-kpi'>
          <span className='ops-lk-label'>{t('本期结余（到账 − 支出）')}</span>
          <strong
            className='ops-lk-val num'
            style={{ color: netBalance >= 0 ? '#0cb58a' : '#e25c7a' }}
          >
            {netBalance >= 0 ? '+' : '−'}
            {formatMoney(Math.abs(netBalance))}
          </strong>
          <span className='ops-lk-sub'>{t('手工记账口径，供对账参考')}</span>
        </div>
        <div className='card ops-ledger-kpi'>
          <span className='ops-lk-label'>{t('历史累计成本')}</span>
          <strong className='ops-lk-val num'>{formatMoney(allTotal)}</strong>
          <span className='ops-lk-sub'>
            {t('共')} {items.length} {t('笔记录')}
          </span>
        </div>
      </div>

      <article className='card ops-ledger-editor-card'>
        <div className='panel-head' style={{ marginBottom: 10 }}>
          <div>
            <h2 className='panel-title'>
              {form.id ? t('编辑成本记录') : t('快速记一笔')}
            </h2>
            <p className='panel-sub'>
              {t(
                '按人民币记账，填美元会按站点汇率换成人民币；点击下方历史记录的「复用」可 2 秒续记月付成本',
              )}
            </p>
          </div>
          {form.id ? (
            <Tag color='orange' size='small'>
              {t('编辑模式')}
            </Tag>
          ) : null}
        </div>
        <CostEntryForm
          form={form}
          setForm={setForm}
          saving={saving}
          onSubmit={submit}
          onCancelEdit={() => setForm(emptyForm(start, end))}
          t={t}
        />
      </article>

      <article className='card ops-ledger-table-card'>
        <div className='ops-ledger-toolbar'>
          <div className='ops-ledger-filters'>
            <div className='range-tabs'>
              <button
                type='button'
                className={scope === 'period' ? 'active' : ''}
                onClick={() => setScope('period')}
              >
                {t('当前区间')} ({periodItems.length})
              </button>
              <button
                type='button'
                className={scope === 'all' ? 'active' : ''}
                onClick={() => setScope('all')}
              >
                {t('全部')} ({items.length})
              </button>
            </div>
            <div className='ops-cat-filter-row'>
              <button
                type='button'
                className={`ops-cat-chip${catFilter === 'all' ? ' active' : ''}`}
                onClick={() => setCatFilter('all')}
              >
                {t('全部类别')}
              </button>
              {COST_CATEGORIES.map((cat) => (
                <button
                  key={cat.value}
                  type='button'
                  className={`ops-cat-chip${catFilter === cat.value ? ' active' : ''}`}
                  onClick={() => setCatFilter(cat.value)}
                >
                  <i className='dot' style={{ background: cat.color }} />
                  {t(cat.label)}
                </button>
              ))}
            </div>
          </div>

          <div className='ops-ledger-tools-right'>
            <Input
              size='small'
              prefix={<Search size={13} />}
              placeholder={t('搜备注或类别')}
              value={keyword}
              onChange={setKeyword}
              showClear
              style={{ width: 180 }}
            />
            <Button
              size='small'
              icon={<Download size={13} />}
              onClick={exportCsv}
            >
              {t('导出 CSV')}
            </Button>
          </div>
        </div>

        {filteredItems.length ? (
          <div className='ops-cost-list is-full'>
            {filteredItems.map((item, index) => {
              const meta = costCategoryMeta(item.category);
              const inPeriod =
                Number(item.occurred_at || 0) >= start &&
                Number(item.occurred_at || 0) <= end;
              const isEditing = form.id === item.id;
              return (
                <div
                  className={`ops-cost-row${!inPeriod && scope === 'all' ? ' is-outside' : ''}${isEditing ? ' is-editing' : ''}`}
                  key={`${item.id}-${index}`}
                >
                  <i className='dot' style={{ background: meta.color }} />
                  <div className='ops-cost-main'>
                    <strong>{t(meta.label)}</strong>
                    {item.note ? <em>{item.note}</em> : <em>{t('无备注')}</em>}
                  </div>
                  <span className='num ops-cost-date'>
                    {formatCostDate(item.occurred_at)}
                  </span>
                  <strong className='num ops-cost-amount'>
                    {formatMoney(item.amount)}
                  </strong>
                  <div className='ops-cost-actions'>
                    <button
                      type='button'
                      title={t('复用此条快速再记一笔')}
                      onClick={() => reuseRecord(item)}
                    >
                      <Copy size={12} />
                      <span>{t('复用')}</span>
                    </button>
                    <button
                      type='button'
                      title={t('编辑')}
                      onClick={() => startEdit(item)}
                    >
                      <Pencil size={12} />
                      <span>{t('改')}</span>
                    </button>
                    <button
                      type='button'
                      className='danger'
                      title={t('删除')}
                      onClick={() => remove(item)}
                    >
                      <Trash2 size={12} />
                      <span>{t('删')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className='empty-state'>{t('当前筛选条件下暂无成本记录')}</div>
        )}

        <div className='table-foot'>
          <span>
            {t('当前列表')} {filteredItems.length} {t('笔')}
          </span>
          <strong className='num'>
            {t('合计')} {formatMoney(filteredTotal)}
          </strong>
        </div>
      </article>
    </div>
  );
};

// 概览页中的「成本记录」圆环卡片 + 快捷记一笔弹窗
const CostCard = ({
  items = [],
  start = 0,
  end = 0,
  formatMoney,
  onChanged,
  onOpenLedger,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(() => emptyForm(start, end));

  const periodItems = useMemo(
    () =>
      items.filter((item) => {
        const ts = Number(item.occurred_at || 0);
        return ts >= start && ts <= end;
      }),
    [items, start, end],
  );

  const recentItems = useMemo(
    () =>
      [...items]
        .sort(
          (a, b) =>
            Number(b.occurred_at || 0) - Number(a.occurred_at || 0) ||
            Number(b.id || 0) - Number(a.id || 0),
        )
        .slice(0, 4),
    [items],
  );

  const periodTotal = periodItems.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0,
  );
  const grouped = COST_CATEGORIES.map((meta) => ({
    name: meta.label,
    value: periodItems
      .filter((item) => item.category === meta.value)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0),
    color: meta.color,
  })).filter((item) => item.value > 0);

  const openModal = (record) => {
    if (record) {
      setForm({
        id: record.id,
        category: record.category || 'other',
        amount: Number(record.amount || 0),
        currency: 'CNY',
        date: new Date(Number(record.occurred_at || 0) * 1000),
        note: record.note || '',
      });
    } else {
      setForm(emptyForm(start, end));
    }
    setOpen(true);
  };

  // keepOpen：连续记账时保留类别和日期，只清空金额和备注
  const submit = async (keepOpen) => {
    if (saving) return;
    setSaving(true);
    const ok = await saveCost(form, t);
    setSaving(false);
    if (!ok) return;
    if (keepOpen) {
      setForm((prev) => ({ ...prev, amount: undefined, note: '' }));
    } else {
      setOpen(false);
    }
    onChanged?.();
  };

  return (
    <>
      <article className='card ratio-card cost-card'>
        <div className='panel-head'>
          <div>
            <h2 className='panel-title'>{t('成本记录')}</h2>
            <p className='panel-sub'>
              {t('上游、服务器等实际支出，按当前区间汇总')}
            </p>
          </div>
          <div className='ops-card-actions'>
            {onOpenLedger ? (
              <button
                className='ops-text-button ghost'
                type='button'
                onClick={onOpenLedger}
              >
                {t('账本')}
              </button>
            ) : null}
            <button
              className='ops-text-button'
              type='button'
              onClick={() => openModal()}
            >
              + {t('记一笔')}
            </button>
          </div>
        </div>
        <div className='ratio-content'>
          {grouped.length ? (
            <>
              <CostDonut
                items={grouped}
                total={periodTotal}
                center={formatMoney(periodTotal)}
                sub={t('本期支出')}
              />
              <div className='ratio-legend'>
                {grouped.map((item) => (
                  <div className='ratio-row' key={item.name}>
                    <i className='dot' style={{ background: item.color }} />
                    <span className='ratio-label'>{item.name}</span>
                    <span className='ratio-value num'>
                      {percentText(item.value, periodTotal)}
                    </span>
                    <span className='ratio-amount num'>
                      {formatMoney(item.value)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className='empty-state' style={{ gridColumn: '1 / -1' }}>
              <div>{t('该时段暂无成本记录')}</div>
              <button
                type='button'
                className='ops-text-button'
                style={{ marginTop: 10 }}
                onClick={() => openModal()}
              >
                + {t('记第一笔支出')}
              </button>
            </div>
          )}
        </div>
        <div className='ratio-footer'>
          <span>
            {items.length > periodItems.length
              ? `${t('全部')} ${items.length} ${t('笔')}，${t('当前区间')} ${periodItems.length} ${t('笔')}`
              : t('只统计当前所选区间')}
          </span>
          <strong>
            {periodItems.length} {t('笔')} · {formatMoney(periodTotal)}
          </strong>
        </div>
      </article>

      <Modal
        title={form.id ? t('编辑成本') : t('记一笔成本')}
        visible={open}
        onCancel={() => setOpen(false)}
        width={480}
        closeOnEsc
        centered
        footer={null}
      >
        <CostEntryForm
          form={form}
          setForm={setForm}
          saving={saving}
          onSubmit={submit}
          onCancelEdit={() => setOpen(false)}
          items={items}
          inModal
          t={t}
        />

        {recentItems.length ? (
          <div className='ops-quick-recent'>
            <div className='ops-cost-list-head'>
              <span>{t('最近记账')}</span>
              {onOpenLedger ? (
                <button
                  type='button'
                  className='ops-text-button ghost'
                  onClick={() => {
                    setOpen(false);
                    onOpenLedger();
                  }}
                >
                  {t('打开完整账本 →')}
                </button>
              ) : null}
            </div>
            <div className='ops-cost-list'>
              {recentItems.map((item, idx) => {
                const meta = costCategoryMeta(item.category);
                return (
                  <div className='ops-cost-row' key={`${item.id}-${idx}`}>
                    <i className='dot' style={{ background: meta.color }} />
                    <div className='ops-cost-main'>
                      <strong>{t(meta.label)}</strong>
                      {item.note ? <em>{item.note}</em> : null}
                    </div>
                    <span className='num ops-cost-date'>
                      {formatCostDate(item.occurred_at)}
                    </span>
                    <strong className='num ops-cost-amount'>
                      {formatMoney(item.amount)}
                    </strong>
                    <div className='ops-cost-actions'>
                      <button
                        type='button'
                        onClick={() =>
                          setForm({
                            id: 0,
                            category: item.category || 'other',
                            amount: Number(item.amount || 0),
                            currency: 'CNY',
                            date: new Date(),
                            note: item.note || '',
                          })
                        }
                      >
                        <Copy size={12} />
                        <span>{t('复用')}</span>
                      </button>
                      <button type='button' onClick={() => openModal(item)}>
                        <Pencil size={12} />
                        <span>{t('改')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
};

export default CostCard;
