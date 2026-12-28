import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  Button,
  Tag,
  Input,
  InputNumber,
  Checkbox,
  Typography,
  Popconfirm,
} from '@douyinfe/semi-ui';
import { IconPlus, IconDelete } from '@douyinfe/semi-icons';
import { useTranslation } from 'react-i18next';
import { timestamp2string } from '../../../../helpers';
import GroupPromotionModal from './GroupPromotionModal';
import CardTable from '../../../../components/common/ui/CardTable';

const { Text } = Typography;

let _idCounter = 0;
const uid = () => `gr_${++_idCounter}`;

function parseJSON(str, fallback) {
  if (!str || !str.trim()) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function buildRows(groupRatioStr, userUsableGroupsStr) {
  const ratioMap = parseJSON(groupRatioStr, {});
  const usableMap = parseJSON(userUsableGroupsStr, {});

  const allNames = new Set([
    ...Object.keys(ratioMap),
    ...Object.keys(usableMap),
  ]);

  return Array.from(allNames).map((name) => ({
    _id: uid(),
    name,
    ratio: ratioMap[name] ?? 1,
    selectable: name in usableMap,
    description: usableMap[name] ?? '',
  }));
}

export function serializeGroupTable(rows) {
  const groupRatio = {};
  const userUsableGroups = {};

  rows.forEach((row) => {
    if (!row.name) return;
    groupRatio[row.name] = row.ratio;
    if (row.selectable) {
      userUsableGroups[row.name] = row.description;
    }
  });

  return {
    GroupRatio: JSON.stringify(groupRatio, null, 2),
    UserUsableGroups: JSON.stringify(userUsableGroups, null, 2),
  };
}

// 特价现在的状态：未开始 / 进行中 / 已结束
function promotionState(p) {
  const now = Date.now() / 1000;
  if (now < p.start_at) return { text: '未开始', color: 'blue' };
  if (now >= p.end_at) return { text: '已结束', color: 'grey' };
  return { text: '进行中', color: 'orange' };
}

// savedRatios / promotions 是已经保存到后台的值；特价单独保存，不跟着表格的保存按钮走
export default function GroupTable({
  groupRatio,
  userUsableGroups,
  onChange,
  savedRatios = {},
  promotions = {},
  onPromotionSave,
}) {
  const { t } = useTranslation();
  const [promoGroup, setPromoGroup] = useState(null);
  const [promoSaving, setPromoSaving] = useState(false);

  const savePromotion = async (promotion) => {
    setPromoSaving(true);
    const ok = await onPromotionSave(promoGroup.name, promotion);
    setPromoSaving(false);
    if (ok) setPromoGroup(null);
  };

  const [rows, setRows] = useState(() =>
    buildRows(groupRatio, userUsableGroups),
  );

  // Use functional setRows to keep updateRow/addRow/removeRow referentially
  // stable, preventing columns useMemo from rebuilding on every keystroke
  // which causes the Input cursor to jump to end (cursor reset bug).
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const emitAndSet = useCallback((updater) => {
    setRows((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      onChangeRef.current?.(serializeGroupTable(next));
      return next;
    });
  }, []);

  const updateRow = useCallback(
    (id, field, value) => {
      emitAndSet((prev) =>
        prev.map((r) => (r._id === id ? { ...r, [field]: value } : r)),
      );
    },
    [emitAndSet],
  );

  const addRow = useCallback(() => {
    emitAndSet((prev) => {
      const existingNames = new Set(prev.map((r) => r.name));
      let counter = 1;
      let newName = `group_${counter}`;
      while (existingNames.has(newName)) {
        counter++;
        newName = `group_${counter}`;
      }
      return [
        ...prev,
        {
          _id: uid(),
          name: newName,
          ratio: 1,
          selectable: true,
          description: '',
        },
      ];
    });
  }, [emitAndSet]);

  const removeRow = useCallback(
    (id) => {
      emitAndSet((prev) => prev.filter((r) => r._id !== id));
    },
    [emitAndSet],
  );

  const groupNames = useMemo(() => rows.map((r) => r.name), [rows]);

  const duplicateNames = useMemo(() => {
    const counts = {};
    groupNames.forEach((n) => {
      counts[n] = (counts[n] || 0) + 1;
    });
    return new Set(Object.keys(counts).filter((k) => counts[k] > 1));
  }, [groupNames]);

  // Use ref so column render functions always read the latest duplicate set
  // without adding duplicateNames to columns deps (which would break cursor).
  const duplicateNamesRef = useRef(duplicateNames);
  duplicateNamesRef.current = duplicateNames;

  const columns = useMemo(
    () => [
      {
        title: t('分组名称'),
        dataIndex: 'name',
        key: 'name',
        width: 180,
        render: (_, record) => (
          <Input
            size='small'
            value={record.name}
            status={
              duplicateNamesRef.current.has(record.name) ? 'warning' : undefined
            }
            onChange={(v) => updateRow(record._id, 'name', v)}
          />
        ),
      },
      {
        title: t('倍率'),
        dataIndex: 'ratio',
        key: 'ratio',
        width: 120,
        render: (_, record) => (
          <InputNumber
            size='small'
            min={0}
            step={0.1}
            value={record.ratio}
            style={{ width: '100%' }}
            onChange={(v) => updateRow(record._id, 'ratio', v ?? 0)}
          />
        ),
      },
      {
        title: t('临时特价'),
        key: 'promotion',
        width: 210,
        render: (_, record) => {
          // 新加或改了名、还没保存的分组，先保存才能设特价
          if (!(record.name in savedRatios)) {
            return (
              <Text type='tertiary' size='small'>
                {t('保存分组后可设置')}
              </Text>
            );
          }
          const open = () =>
            setPromoGroup({
              name: record.name,
              ratio: savedRatios[record.name],
            });
          const p = promotions[record.name];
          if (!p) {
            return (
              <Button
                size='small'
                theme='borderless'
                style={{ marginLeft: -12 }}
                onClick={open}
              >
                {t('设置特价')}
              </Button>
            );
          }
          const state = promotionState(p);
          return (
            <div
              role='button'
              tabIndex={0}
              className='cursor-pointer'
              title={`${timestamp2string(p.start_at)} ~ ${timestamp2string(p.end_at)}`}
              onClick={open}
              onKeyDown={(e) => e.key === 'Enter' && open()}
            >
              <div className='flex items-center gap-2'>
                <span className='font-medium tabular-nums'>{p.ratio}x</span>
                <Tag size='small' color={state.color}>
                  {t(state.text)}
                </Tag>
              </div>
              <Text type='tertiary' size='small'>
                {t('至 {{time}}', {
                  time: timestamp2string(p.end_at).slice(5, 16),
                })}
              </Text>
            </div>
          );
        },
      },
      {
        title: t('用户可选'),
        dataIndex: 'selectable',
        key: 'selectable',
        width: 90,
        align: 'center',
        render: (_, record) => (
          <Checkbox
            checked={record.selectable}
            onChange={(e) =>
              updateRow(record._id, 'selectable', e.target.checked)
            }
          />
        ),
      },
      {
        title: t('描述'),
        dataIndex: 'description',
        key: 'description',
        render: (_, record) =>
          record.selectable ? (
            <Input
              size='small'
              value={record.description}
              placeholder={t('分组描述')}
              onChange={(v) => updateRow(record._id, 'description', v)}
            />
          ) : (
            <Text type='tertiary' size='small'>
              -
            </Text>
          ),
      },
      {
        title: '',
        key: 'actions',
        width: 50,
        render: (_, record) => (
          <Popconfirm
            title={t('确认删除该分组？')}
            onConfirm={() => removeRow(record._id)}
            position='left'
          >
            <Button
              icon={<IconDelete />}
              type='danger'
              theme='borderless'
              size='small'
            />
          </Popconfirm>
        ),
      },
    ],
    [t, updateRow, removeRow, savedRatios, promotions],
  );

  return (
    <div>
      <CardTable
        columns={columns}
        dataSource={rows}
        rowKey='_id'
        hidePagination
        size='small'
        empty={<Text type='tertiary'>{t('暂无分组，点击下方按钮添加')}</Text>}
      />
      <div className='mt-3 flex justify-center'>
        <Button icon={<IconPlus />} theme='outline' onClick={addRow}>
          {t('添加分组')}
        </Button>
      </div>
      <GroupPromotionModal
        group={promoGroup}
        promotion={promoGroup ? promotions[promoGroup.name] : undefined}
        saving={promoSaving}
        onSave={savePromotion}
        onClose={() => setPromoGroup(null)}
      />
      {duplicateNames.size > 0 && (
        <Text type='warning' size='small' className='mt-2 block'>
          {t('存在重复的分组名称：')}
          {Array.from(duplicateNames).join(', ')}
        </Text>
      )}
    </div>
  );
}
