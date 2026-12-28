/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import React, { useEffect, useMemo, useRef, useState, useContext } from 'react';
import {
  API,
  showError,
  showSuccess,
  timestamp2string,
  getCurrencyConfig,
  getModelCategories,
  selectFilter,
} from '../../../../helpers';
import {
  quotaToDisplayAmount,
  displayAmountToQuota,
} from '../../../../helpers/quota';
import { useIsMobile } from '../../../../hooks/common/useIsMobile';
import {
  Button,
  Form,
  Input,
  Popover,
  SideSheet,
  Spin,
  withField,
} from '@douyinfe/semi-ui';
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  KeyRound,
  Search,
  Settings2,
  WalletCards,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StatusContext } from '../../../../context/Status';
import {
  GroupRatioPill,
  Pill,
  promoEndText,
  PromoPrice,
} from '../TokensColumnDefs';
import PromoTag from '../../../common/PromoTag';

// auto 显示「自动」，跟随用户分组显示「继承」
const RatioPill = ({ option, t }) => {
  if (!option) return null;
  if (option.unavailable) return <Pill>{t('不可用')}</Pill>;
  if (option.value === 'auto') return <Pill tone='info'>{t('自动')}</Pill>;
  if (option.value === '') return <Pill>{t('继承')}</Pill>;
  const ratio = Number(option.ratio);
  if (!Number.isFinite(ratio)) return null;
  if (option.promo) {
    return (
      <span className='flex shrink-0 flex-col items-end gap-0.5'>
        <PromoPrice ratio={ratio} promo={option.promo} />
        <span className='text-xs tabular-nums text-semi-color-text-2'>
          {promoEndText(option.promo, t)}
        </span>
      </span>
    );
  }
  return <GroupRatioPill ratio={ratio} />;
};

// 分组选择：大号触发框显示分组名、说明和倍率；弹层里能搜索
const GroupPicker = ({ value, onChange, options, disabled, t }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [width, setWidth] = useState(0);
  const triggerRef = useRef(null);
  // 令牌原来的分组已经不在可选列表里（被停用或没权限）：照样显示名字，标「不可用」
  const selected =
    options.find((o) => o.value === (value ?? '')) ||
    (value
      ? {
          value,
          label: value,
          desc: t('这个分组当前不可用，请改用其他分组'),
          unavailable: true,
        }
      : undefined);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) =>
        [o.label, o.value, o.desc, String(o.ratio ?? '')]
          .filter(Boolean)
          .some((s) => s.toLowerCase().includes(q)),
      )
    : options;

  const pick = (v) => {
    onChange(v);
    setOpen(false);
    setQuery('');
  };

  const content = (
    <div style={{ width: width || 360 }} className='overflow-hidden'>
      <div className='border-b border-semi-color-border p-2'>
        <Input
          borderless
          autoFocus
          prefix={
            <Search size={14} className='ml-1 mr-1.5 text-semi-color-text-2' />
          }
          placeholder={t('搜索分组名称、说明或倍率')}
          value={query}
          onChange={setQuery}
        />
      </div>
      <div className='max-h-[360px] overflow-y-auto p-1' role='listbox'>
        {filtered.length === 0 ? (
          <div className='px-3 py-6 text-center text-xs text-semi-color-text-2'>
            {t('没有找到分组')}
          </div>
        ) : (
          filtered.map((o) => {
            const active = o.value === (value ?? '');
            return (
              <div
                key={o.value || '__user__'}
                role='option'
                aria-selected={active}
                tabIndex={0}
                onClick={() => pick(o.value)}
                onKeyDown={(e) => e.key === 'Enter' && pick(o.value)}
                className='flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-semi-color-fill-0'
                style={
                  active
                    ? { background: 'var(--semi-color-primary-light-default)' }
                    : undefined
                }
              >
                <Check
                  size={16}
                  className='mt-0.5 shrink-0 text-semi-color-primary'
                  style={{ opacity: active ? 1 : 0 }}
                />
                <span className='min-w-0 flex-1'>
                  <span className='flex min-w-0 items-center gap-1.5 text-sm font-medium text-semi-color-text-0'>
                    <span className='truncate'>
                      {o.label}
                    </span>
                    {o.promo ? <PromoTag /> : null}
                  </span>
                  {o.desc ? (
                    <span className='block truncate text-xs text-semi-color-text-2'>
                      {o.desc}
                    </span>
                  ) : null}
                </span>
                <RatioPill option={o} t={t} />
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <Popover
      trigger='custom'
      visible={open}
      position='bottomLeft'
      spacing={4}
      onClickOutSide={() => setOpen(false)}
      onEscKeyDown={() => setOpen(false)}
      content={content}
    >
      <button
        ref={triggerRef}
        type='button'
        disabled={disabled}
        aria-haspopup='listbox'
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setWidth(triggerRef.current?.getBoundingClientRect().width || 0);
          setOpen((v) => !v);
        }}
        className='flex min-h-[64px] w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-solid border-semi-color-border bg-semi-color-fill-0 px-4 py-3 text-left transition-colors hover:bg-semi-color-fill-1 disabled:cursor-not-allowed disabled:opacity-60'
        style={open ? { borderColor: 'var(--semi-color-primary)' } : undefined}
      >
        <span className='min-w-0 flex-1'>
          <span className='flex min-w-0 items-center gap-1.5 text-sm font-medium text-semi-color-text-0'>
            <span className='truncate'>
              {selected ? selected.label : t('选择一个分组')}
            </span>
            {selected?.promo ? <PromoTag /> : null}
          </span>
          {selected?.desc ? (
            <span className='block truncate text-xs text-semi-color-text-2'>
              {selected.desc}
            </span>
          ) : null}
        </span>
        <span className={selected?.promo ? 'shrink-0' : 'hidden sm:block'}>
          <RatioPill option={selected} t={t} />
        </span>
        <ChevronsUpDown size={16} className='shrink-0 opacity-50' />
      </button>
    </Popover>
  );
};
const GroupField = withField(GroupPicker);

// 分段标题：圆形图标 + 标题 + 说明
const SectionHeader = ({ icon, tone, title, desc }) => (
  <div className='flex items-center gap-3'>
    <span
      className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full'
      style={
        tone
          ? {
              background: `var(--semi-color-${tone}-light-default)`,
              color: `var(--semi-color-${tone})`,
            }
          : {
              background: 'var(--semi-color-fill-0)',
              color: 'var(--semi-color-text-1)',
            }
      }
    >
      {icon}
    </span>
    <span className='min-w-0 text-left'>
      <span className='block text-sm font-semibold text-semi-color-text-0'>
        {title}
      </span>
      <span className='block text-xs text-semi-color-text-2'>{desc}</span>
    </span>
  </div>
);

// 开关行：左边标题和说明，右边开关
const SwitchRow = ({ field, label, desc }) => (
  <div className='flex items-center justify-between gap-4 border-0 border-y border-solid border-semi-color-border py-3'>
    <div className='min-w-0'>
      <div className='text-sm font-medium text-semi-color-text-0'>{label}</div>
      <div className='text-xs leading-5 text-semi-color-text-2'>{desc}</div>
    </div>
    <Form.Switch field={field} noLabel pure />
  </div>
);

const EditTokenModal = (props) => {
  const { t } = useTranslation();
  const [statusState] = useContext(StatusContext);
  const [loading, setLoading] = useState(false);
  const isMobile = useIsMobile();
  const formApiRef = useRef(null);
  const [models, setModels] = useState([]);
  const [groups, setGroups] = useState([]);
  const [showQuotaInput, setShowQuotaInput] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const isEdit = props.editingToken.id !== undefined;

  // expired_time：null 表示永不过期，其余是「YYYY-MM-DD HH:mm:ss」，提交时再换成时间戳
  const getInitValues = () => ({
    name: '',
    remain_quota: 0,
    remain_amount: 0,
    expired_time: null,
    unlimited_quota: true,
    model_limits_enabled: false,
    model_limits: [],
    allow_ips: '',
    allow_user_quota_query: true,
    group: props.editingToken?.group || '',
    cross_group_retry: false,
    tokenCount: 1,
  });

  const handleCancel = () => {
    props.handleClose();
  };

  const setExpiredTime = (month, day, hour) => {
    if (!formApiRef.current) return;
    if (month === 0 && day === 0 && hour === 0) {
      formApiRef.current.setValue('expired_time', null);
      return;
    }
    const d = new Date();
    d.setMonth(d.getMonth() + month);
    d.setDate(d.getDate() + day);
    d.setHours(d.getHours() + hour);
    formApiRef.current.setValue(
      'expired_time',
      timestamp2string(Math.floor(d.getTime() / 1000)),
    );
  };

  const loadModels = async () => {
    let res = await API.get(`/api/user/models`);
    const { success, message, data } = res.data;
    if (success) {
      const categories = getModelCategories(t);
      let localModelOptions = data.map((model) => {
        let icon = null;
        for (const [key, category] of Object.entries(categories)) {
          if (key !== 'all' && category.filter({ model_name: model })) {
            icon = category.icon;
            break;
          }
        }
        return {
          label: (
            <span className='flex items-center gap-1'>
              {icon}
              {model}
            </span>
          ),
          value: model,
        };
      });
      setModels(localModelOptions);
    } else {
      showError(t(message));
    }
  };

  const loadGroups = async () => {
    let res = await API.get(`/api/user/self/groups`);
    const { success, message, data } = res.data;
    if (success) {
      let localGroupOptions = Object.entries(data).map(([group, info]) => ({
        label: group,
        value: group,
        desc: info.desc && info.desc !== group ? info.desc : '',
        ratio: info.ratio,
        promo: info.promo_end_at
          ? { baseRatio: info.base_ratio, endAt: info.promo_end_at }
          : undefined,
      }));
      // 正在特价的分组排在前面
      localGroupOptions.sort((a, b) => !!b.promo - !!a.promo);
      if (statusState?.status?.default_use_auto_group) {
        if (localGroupOptions.some((group) => group.value === 'auto')) {
          localGroupOptions.sort((a, b) => (a.value === 'auto' ? -1 : 1));
        }
      }
      setGroups(localGroupOptions);
    } else {
      showError(t(message));
    }
  };

  // 分组下拉的第一项：不指定分组，跟随用户自己的分组
  const groupOptions = useMemo(
    () => [
      {
        value: '',
        label: t('用户分组'),
        desc: t('不指定分组，跟随账户当前所在的分组'),
      },
      ...groups,
    ],
    [groups, t],
  );

  const loadToken = async () => {
    setLoading(true);
    let res = await API.get(`/api/token/${props.editingToken.id}`);
    const { success, message, data } = res.data;
    if (success) {
      data.expired_time =
        data.expired_time === -1 || !data.expired_time
          ? null
          : timestamp2string(data.expired_time);
      if (data.model_limits !== '') {
        data.model_limits = data.model_limits.split(',');
      } else {
        data.model_limits = [];
      }
      data.remain_amount = Number(
        quotaToDisplayAmount(data.remain_quota || 0).toFixed(6),
      );
      data.allow_user_quota_query = !!data.allow_user_quota_query;
      if (formApiRef.current) {
        formApiRef.current.setValues({ ...getInitValues(), ...data });
      }
      // 有模型 / IP 限制的令牌，打开时直接展开高级设置
      setAdvancedOpen(
        data.model_limits.length > 0 || !!(data.allow_ips || '').trim(),
      );
    } else {
      showError(message);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (formApiRef.current) {
      if (!isEdit) {
        formApiRef.current.setValues(getInitValues());
      }
    }
    loadModels();
    loadGroups();
  }, [props.editingToken.id]);

  useEffect(() => {
    if (props.visiable) {
      if (isEdit) {
        loadToken();
      } else {
        formApiRef.current?.setValues(getInitValues());
        setAdvancedOpen(false);
      }
    } else {
      formApiRef.current?.reset();
      setShowQuotaInput(false);
    }
  }, [props.visiable, props.editingToken.id, props.editingToken.group]);

  useEffect(() => {
    if (
      props.visiable &&
      !isEdit &&
      props.editingToken?.group &&
      groups.length > 0 &&
      formApiRef.current
    ) {
      formApiRef.current.setValue('group', props.editingToken.group);
    }
  }, [props.visiable, isEdit, props.editingToken?.group, groups]);

  const generateRandomSuffix = () => {
    const characters =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
      result += characters.charAt(
        Math.floor(Math.random() * characters.length),
      );
    }
    return result;
  };

  // 表单值 → 接口参数；返回 null 表示校验没过（已提示）
  const toPayload = (values) => {
    let { tokenCount: _tc, ...localInputs } = values;
    localInputs.remain_quota = localInputs.unlimited_quota
      ? 0
      : displayAmountToQuota(localInputs.remain_amount);
    if (!localInputs.unlimited_quota && localInputs.remain_quota <= 0) {
      showError(t('请输入金额'));
      return null;
    }
    if (!localInputs.expired_time) {
      localInputs.expired_time = -1;
    } else {
      const time = Date.parse(localInputs.expired_time);
      if (isNaN(time)) {
        showError(t('过期时间格式错误！'));
        return null;
      }
      localInputs.expired_time = Math.ceil(time / 1000);
    }
    localInputs.model_limits = (localInputs.model_limits || []).join(',');
    localInputs.model_limits_enabled = localInputs.model_limits.length > 0;
    localInputs.group = localInputs.group || '';
    if (localInputs.group !== 'auto') localInputs.cross_group_retry = false;
    return localInputs;
  };

  const submit = async (values) => {
    setLoading(true);
    if (isEdit) {
      const localInputs = toPayload(values);
      if (!localInputs) {
        setLoading(false);
        return;
      }
      let res = await API.put(`/api/token/`, {
        ...localInputs,
        id: parseInt(props.editingToken.id),
      });
      const { success, message } = res.data;
      if (success) {
        showSuccess(t('令牌更新成功！'));
        props.refresh();
        props.handleClose();
      } else {
        showError(t(message));
      }
    } else {
      const count = parseInt(values.tokenCount, 10) || 1;
      let successCount = 0;
      for (let i = 0; i < count; i++) {
        const localInputs = toPayload(values);
        if (!localInputs) break;
        const baseName =
          values.name.trim() === '' ? 'default' : values.name.trim();
        if (i !== 0 || values.name.trim() === '') {
          localInputs.name = `${baseName}-${generateRandomSuffix()}`;
        } else {
          localInputs.name = baseName;
        }
        let res = await API.post(`/api/token/`, localInputs);
        const { success, message } = res.data;
        if (success) {
          successCount++;
        } else {
          showError(t(message));
          break;
        }
      }
      if (successCount > 0) {
        showSuccess(t('令牌创建成功，请在列表页面点击复制获取令牌！'));
        props.refresh();
        props.handleClose();
      }
    }
    setLoading(false);
  };

  const presetBtn = (label, args) => (
    <Button
      size='small'
      theme='outline'
      type='tertiary'
      onClick={() => setExpiredTime(...args)}
    >
      {label}
    </Button>
  );

  return (
    <SideSheet
      placement='right'
      title={
        <div>
          <div className='text-lg font-semibold leading-7 text-semi-color-text-0'>
            {isEdit ? t('编辑令牌') : t('创建令牌')}
          </div>
          <div className='text-xs font-normal text-semi-color-text-2'>
            {isEdit
              ? t('修改令牌信息后保存。')
              : t('填写必要信息，创建新的令牌。')}
          </div>
        </div>
      }
      headerStyle={{
        borderBottom: '1px solid var(--semi-color-border)',
        padding: '16px 24px',
      }}
      bodyStyle={{ padding: 0 }}
      visible={props.visiable}
      width={isMobile ? '100%' : 620}
      footer={
        <div className='flex justify-end gap-2'>
          <Button theme='outline' type='tertiary' onClick={handleCancel}>
            {t('关闭')}
          </Button>
          <Button
            theme='solid'
            type='primary'
            loading={loading}
            onClick={() => formApiRef.current?.submitForm()}
          >
            {isEdit ? t('保存更改') : t('创建')}
          </Button>
        </div>
      }
      footerStyle={{
        borderTop: '1px solid var(--semi-color-border)',
        padding: '12px 24px',
      }}
      onCancel={handleCancel}
    >
      <Spin spinning={loading}>
        <Form
          key={isEdit ? 'edit' : `new-${props.editingToken?.group || ''}`}
          initValues={getInitValues()}
          getFormApi={(api) => {
            formApiRef.current = api;
            if (!isEdit && props.editingToken?.group) {
              api.setValue('group', props.editingToken.group);
            }
          }}
          onSubmit={submit}
        >
          {({ values }) => (
            <div className='flex flex-col px-6'>
              {/* 基本信息 */}
              <section className='py-5'>
                <SectionHeader
                  icon={<KeyRound size={16} />}
                  tone='info'
                  title={t('基本信息')}
                  desc={t('设置令牌的基本信息')}
                />
                <Form.Input
                  field='name'
                  label={t('名称')}
                  placeholder={t('请输入名称')}
                  rules={[{ required: true, message: t('请输入名称') }]}
                  showClear
                />
                <GroupField
                  field='group'
                  label={t('分组')}
                  options={groupOptions}
                  disabled={groups.length === 0}
                  t={t}
                  extraText={
                    groups.length === 0 ? t('管理员未设置用户可选分组') : ''
                  }
                  onChange={(v) => {
                    // 选 auto 默认打开跨分组重试，换成别的分组就关掉
                    formApiRef.current?.setValue(
                      'cross_group_retry',
                      v === 'auto',
                    );
                  }}
                />
                <div
                  className='mt-3'
                  style={{
                    display: values.group === 'auto' ? 'block' : 'none',
                  }}
                >
                  <SwitchRow
                    field='cross_group_retry'
                    label={t('跨分组重试')}
                    desc={t(
                      '开启后，当前分组渠道失败时会按顺序尝试下一个分组的渠道',
                    )}
                  />
                </div>
                <Form.Slot label={t('过期时间')}>
                  <div className='flex flex-col gap-2 sm:flex-row sm:items-center'>
                    <div className='min-w-0 flex-1'>
                      <Form.DatePicker
                        field='expired_time'
                        noLabel
                        pure
                        type='dateTime'
                        placeholder={t('永不过期')}
                        rules={[
                          {
                            validator: (rule, value) => {
                              if (!value) return Promise.resolve();
                              const time = Date.parse(value);
                              if (isNaN(time)) {
                                return Promise.reject(t('过期时间格式错误！'));
                              }
                              if (time <= Date.now()) {
                                return Promise.reject(
                                  t('过期时间不能早于当前时间！'),
                                );
                              }
                              return Promise.resolve();
                            },
                          },
                        ]}
                        showClear
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div className='grid grid-cols-4 gap-2 sm:flex'>
                      {presetBtn(t('永不'), [0, 0, 0])}
                      {presetBtn(t('1 个月'), [1, 0, 0])}
                      {presetBtn(t('1 天'), [0, 1, 0])}
                      {presetBtn(t('1 小时'), [0, 0, 1])}
                    </div>
                  </div>
                </Form.Slot>
                {!isEdit && (
                  <Form.InputNumber
                    field='tokenCount'
                    label={t('数量')}
                    min={1}
                    extraText={t('一次创建多个令牌，名称后会自动加随机后缀')}
                    rules={[{ required: true, message: t('请输入新建数量') }]}
                    style={{ width: '100%' }}
                  />
                )}
              </section>

              {/* 额度设置 */}
              <section className='border-0 border-t border-solid border-semi-color-border py-5'>
                <SectionHeader
                  icon={<WalletCards size={16} />}
                  tone='success'
                  title={t('额度设置')}
                  desc={t('设置令牌可用额度和数量')}
                />
                <div
                  style={{ display: values.unlimited_quota ? 'none' : 'block' }}
                >
                  <Form.InputNumber
                    field='remain_amount'
                    label={`${t('额度')} (${getCurrencyConfig().symbol})`}
                    prefix={getCurrencyConfig().symbol}
                    placeholder={t('输入金额')}
                    precision={6}
                    min={0}
                    step={0.000001}
                    onChange={(val) => {
                      const amount = val === '' || val == null ? 0 : val;
                      formApiRef.current?.setValue('remain_amount', amount);
                      formApiRef.current?.setValue(
                        'remain_quota',
                        displayAmountToQuota(amount),
                      );
                    }}
                    style={{ width: '100%' }}
                    showClear
                  />
                  <div
                    className='mt-1 cursor-pointer text-xs text-semi-color-text-2'
                    onClick={() => setShowQuotaInput((v) => !v)}
                  >
                    {showQuotaInput
                      ? `▾ ${t('收起原生额度输入')}`
                      : `▸ ${t('使用原生额度输入')}`}
                  </div>
                  <div style={{ display: showQuotaInput ? 'block' : 'none' }}>
                    <Form.InputNumber
                      field='remain_quota'
                      label={t('额度')}
                      placeholder={t('输入额度')}
                      min={0}
                      step={500000}
                      onChange={(val) => {
                        const quota = val === '' || val == null ? 0 : val;
                        formApiRef.current?.setValue('remain_quota', quota);
                        formApiRef.current?.setValue(
                          'remain_amount',
                          Number(quotaToDisplayAmount(quota).toFixed(6)),
                        );
                      }}
                      style={{ width: '100%' }}
                      showClear
                    />
                  </div>
                </div>
                <div className='mt-3'>
                  <SwitchRow
                    field='unlimited_quota'
                    label={t('无限额度')}
                    desc={t(
                      '令牌本身不限额，实际使用仍受账户余额或订阅额度限制',
                    )}
                  />
                </div>
              </section>

              {/* 高级设置（默认收起） */}
              <section className='border-0 border-t border-solid border-semi-color-border py-5'>
                <button
                  type='button'
                  className='flex w-full cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent p-0 py-1 hover:bg-semi-color-fill-0'
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((v) => !v)}
                >
                  <span className='flex-1'>
                    <SectionHeader
                      icon={<Settings2 size={16} />}
                      title={t('高级设置')}
                      desc={t('设置令牌的访问限制')}
                    />
                  </span>
                  <ChevronDown
                    size={16}
                    className='shrink-0 text-semi-color-text-2 transition-transform'
                    style={{
                      transform: advancedOpen ? 'rotate(180deg)' : 'none',
                    }}
                  />
                </button>
                <div style={{ display: advancedOpen ? 'block' : 'none' }}>
                  <Form.Select
                    field='model_limits'
                    label={t('模型限制')}
                    placeholder={t('请选择该令牌支持的模型，留空支持所有模型')}
                    multiple
                    optionList={models}
                    extraText={t('限制这个令牌能用哪些模型，非必要不建议开启')}
                    filter={selectFilter}
                    autoClearSearchValue={false}
                    searchPosition='dropdown'
                    showClear
                    style={{ width: '100%' }}
                  />
                  <Form.TextArea
                    field='allow_ips'
                    label={t('IP 白名单（支持 CIDR 表达式）')}
                    placeholder={t('允许的IP，一行一个，不填写则不限制')}
                    autosize={{ minRows: 3, maxRows: 8 }}
                    extraText={t(
                      '请勿过度信任此功能，IP可能被伪造，请配合nginx和cdn等网关使用',
                    )}
                    showClear
                    style={{ width: '100%' }}
                  />
                  <div className='mt-3'>
                    <SwitchRow
                      field='allow_user_quota_query'
                      label={t('允许查询用户额度')}
                      desc={t(
                        '开启后，可用这个令牌查询账户的剩余额度和已用额度。',
                      )}
                    />
                  </div>
                </div>
              </section>
            </div>
          )}
        </Form>
      </Spin>
    </SideSheet>
  );
};

export default EditTokenModal;
