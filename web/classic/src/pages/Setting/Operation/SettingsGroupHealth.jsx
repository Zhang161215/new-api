import React, { useEffect, useState } from 'react';
import {
  Button,
  Col,
  InputNumber,
  Row,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { API, showError, showSuccess, toBoolean } from '../../../helpers';

const { Text } = Typography;

function parseProbeModels(raw) {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function SettingsGroupHealth({ options, refresh }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeEnabled, setProbeEnabled] = useState(true);
  const [intervalMinutes, setIntervalMinutes] = useState(30);
  const [probeModels, setProbeModels] = useState({});
  const [groupList, setGroupList] = useState([]);
  const [lastProbeSummary, setLastProbeSummary] = useState(null);

  useEffect(() => {
    if (!options) return;
    if (options['group_health_setting.probe_enabled'] !== undefined) {
      setProbeEnabled(toBoolean(options['group_health_setting.probe_enabled']));
    }
    if (options['group_health_setting.probe_interval_minutes'] !== undefined) {
      const n = Number(options['group_health_setting.probe_interval_minutes']);
      if (Number.isFinite(n) && n >= 5) {
        setIntervalMinutes(n);
      }
    }
    if (options['group_health_setting.probe_models'] !== undefined) {
      setProbeModels(
        parseProbeModels(options['group_health_setting.probe_models']),
      );
    }
  }, [options]);

  useEffect(() => {
    let cancelled = false;
    API.get('/api/group-health', {
      params: { range: 'hour' },
      skipErrorHandler: true,
    })
      .then((res) => {
        if (!cancelled && res?.data?.success) {
          setGroupList(res.data.data?.groups || []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleModelChange = (groupName, modelName) => {
    setProbeModels((prev) => {
      const next = { ...prev };
      if (!modelName) {
        delete next[groupName];
      } else {
        next[groupName] = modelName;
      }
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanModels = {};
      for (const [k, v] of Object.entries(probeModels)) {
        if (k && v && String(v).trim()) {
          cleanModels[k] = String(v).trim();
        }
      }
      const minutes = Math.max(5, Math.min(1440, Number(intervalMinutes) || 30));
      const updates = [
        {
          key: 'group_health_setting.probe_enabled',
          value: String(Boolean(probeEnabled)),
        },
        {
          key: 'group_health_setting.probe_interval_minutes',
          value: String(minutes),
        },
        {
          key: 'group_health_setting.probe_models',
          value: JSON.stringify(cleanModels),
        },
      ];
      const results = await Promise.all(
        updates.map((u) => API.put('/api/option/', u)),
      );
      const failed = results.find((r) => !r?.data?.success);
      if (failed) {
        showError(failed?.data?.message || t('保存失败，请重试'));
      } else {
        showSuccess(t('渠道监测设置已保存'));
        if (refresh) await refresh();
      }
    } catch {
      showError(t('保存失败，请重试'));
    } finally {
      setSaving(false);
    }
  };

  const handleProbeNow = async () => {
    setProbing(true);
    try {
      const res = await API.post('/api/group-health/probe');
      if (res?.data?.success) {
        const data = res.data.data || {};
        setLastProbeSummary(data);
        showSuccess(
          t('检测完成：{{ok}}/{{total}} 个分组通过', {
            ok: data.success ?? 0,
            total: data.total ?? 0,
          }),
        );
      } else {
        showError(res?.data?.message || t('触发渠道检测失败'));
      }
    } catch (e) {
      showError(e?.response?.data?.message || t('触发渠道检测失败'));
    } finally {
      setProbing(false);
    }
  };

  return (
    <Spin spinning={saving}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>
            {t('渠道状态定时监测')}
          </div>
          <Text type='tertiary' size='small'>
            {t(
              '定时按各分组指定模型发起轻量流式测试（生图分组走免费上游连通性检查，不消耗生图额度），测试结果不写入使用日志；缓存命中率仍取真实用户流量。',
            )}
          </Text>
        </div>

        <Row gutter={[16, 12]} align='middle'>
          <Col xs={24} sm={12} md={8}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Switch checked={probeEnabled} onChange={setProbeEnabled} />
              <Text strong>{t('启用定时主动监测')}</Text>
            </div>
          </Col>
          <Col xs={24} sm={12} md={8}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text>{t('检测间隔（分钟）')}</Text>
              <InputNumber
                min={5}
                max={1440}
                step={5}
                value={intervalMinutes}
                onChange={(v) => setIntervalMinutes(Number(v) || 30)}
                style={{ width: 110 }}
              />
            </div>
          </Col>
        </Row>

        {groupList.length > 0 && (
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>
              {t('各分组监控模型（留空自动挑选）')}
            </div>
            <Row gutter={[12, 10]}>
              {groupList.map((g) => {
                const selectedModel = probeModels[g.group] || undefined;
                const modelOptions = (g.models || []).map((m) => ({
                  label: m,
                  value: m,
                }));
                if (
                  selectedModel &&
                  !modelOptions.some((o) => o.value === selectedModel)
                ) {
                  modelOptions.unshift({
                    label: selectedModel,
                    value: selectedModel,
                  });
                }
                return (
                  <Col key={g.group} xs={24} sm={12} lg={8}>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 8,
                        border: '1px solid var(--semi-color-border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Text strong ellipsis={{ showTooltip: true }}>
                          {g.group}
                        </Text>
                        <Text type='tertiary' size='small'>
                          {g.platform}
                        </Text>
                      </div>
                      <Select
                        filter
                        showClear
                        allowCreate
                        value={selectedModel}
                        placeholder={
                          g.probe_model
                            ? `${t('自动')}：${g.probe_model}`
                            : t('自动选择模型')
                        }
                        optionList={modelOptions}
                        onChange={(val) => handleModelChange(g.group, val || '')}
                        style={{ width: '100%' }}
                      />
                    </div>
                  </Col>
                );
              })}
            </Row>
          </div>
        )}

        <Space wrap>
          <Button theme='solid' type='primary' onClick={handleSave} loading={saving}>
            {t('保存监测设置')}
          </Button>
          <Button
            theme='light'
            type='secondary'
            onClick={handleProbeNow}
            loading={probing}
          >
            {t('立即检测全部渠道')}
          </Button>
          <Button
            theme='light'
            type='tertiary'
            onClick={() => navigate('/console/health?tab=manage')}
          >
            {t('打开完整监测管理')}
          </Button>
        </Space>

        {lastProbeSummary?.items?.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              paddingTop: 4,
            }}
          >
            {lastProbeSummary.items.map((it) => (
              <Tag
                key={it.group}
                color={it.success ? 'green' : 'red'}
                type='light'
              >
                {it.group} ({it.model || '-'}):{' '}
                {it.success
                  ? `${((it.ttft_ms || it.latency_ms || 0) / 1000).toFixed(2)}s`
                  : it.error || t('失败')}
              </Tag>
            ))}
          </div>
        )}
      </div>
    </Spin>
  );
}
