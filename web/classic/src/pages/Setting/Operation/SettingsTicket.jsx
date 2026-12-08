/*
后台「运营设置」→「工单设置」分区（对接 ticket_setting.* 全部 8 个配置项）
*/

import React, { useContext, useEffect, useRef, useState } from 'react';
import { Button, Col, Form, Row, Spin } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import {
  API,
  compareObjects,
  reportRejectedSaves,
  showError,
  showSuccess,
  showWarning,
  toBoolean,
} from '../../../helpers';
import { StatusContext } from '../../../context/Status';

const DEFAULT_TICKET_INPUTS = {
  'ticket_setting.enabled': false,
  'ticket_setting.service_hours':
    '客服服务时间：每日 09:00—22:00，非工作时间可正常提交，我们将在服务时间内尽快为您回复。',
  'ticket_setting.auto_close_days': 3,
  'ticket_setting.daily_create_limit': 5,
  'ticket_setting.max_open_per_user': 3,
  'ticket_setting.attachment_retention_days': 30,
  'ticket_setting.notify_admin': true,
  'ticket_setting.notify_user': true,
};

export default function SettingsTicket(props) {
  const { t } = useTranslation();
  const [statusState, statusDispatch] = useContext(StatusContext);
  const [loading, setLoading] = useState(false);
  const [inputs, setInputs] = useState(DEFAULT_TICKET_INPUTS);
  const [inputsRow, setInputsRow] = useState(DEFAULT_TICKET_INPUTS);
  const refForm = useRef();

  function onSubmit() {
    const updateArray = compareObjects(inputs, inputsRow);
    if (!updateArray.length) return showWarning(t('你似乎并没有修改什么'));
    const requestQueue = updateArray.map((item) =>
      API.put('/api/option/', {
        key: item.key,
        value: String(inputs[item.key]),
      }),
    );
    setLoading(true);
    Promise.all(requestQueue)
      .then((res) => {
        if (reportRejectedSaves(res)) return;
        if (requestQueue.length === 1) {
          if (res.includes(undefined)) return;
        } else if (requestQueue.length > 1) {
          if (res.includes(undefined))
            return showError(t('部分保存失败，请重试'));
        }
        showSuccess(t('保存成功'));
        if (statusState?.status) {
          const nextStatus = {
            ...statusState.status,
            ticket_enabled: Boolean(inputs['ticket_setting.enabled']),
          };
          statusDispatch({ type: 'set', payload: nextStatus });
          localStorage.setItem('status', JSON.stringify(nextStatus));
        }
        props.refresh();
      })
      .catch(() => {
        showError(t('保存失败，请重试'));
      })
      .finally(() => {
        setLoading(false);
      });
  }

  useEffect(() => {
    const currentInputs = { ...DEFAULT_TICKET_INPUTS };
    for (const key of Object.keys(DEFAULT_TICKET_INPUTS)) {
      if (props.options && props.options[key] !== undefined) {
        let v = props.options[key];
        if (typeof DEFAULT_TICKET_INPUTS[key] === 'boolean') v = toBoolean(v);
        else if (typeof DEFAULT_TICKET_INPUTS[key] === 'number') v = Number(v);
        currentInputs[key] = v;
      }
    }
    setInputs(currentInputs);
    setInputsRow(structuredClone(currentInputs));
    refForm.current?.setValues(currentInputs);
  }, [props.options]);

  return (
    <Spin spinning={loading}>
      <Form
        values={inputs}
        getFormApi={(formAPI) => (refForm.current = formAPI)}
        style={{ marginBottom: 15 }}
      >
        <Form.Section text={t('工单设置')}>
          <Row gutter={16}>
            <Col xs={24} sm={12} md={8}>
              <Form.Switch
                label={t('启用工单系统')}
                field='ticket_setting.enabled'
                extraText={t(
                  '关闭时隐藏用户侧「我的工单」入口，管理侧始终可见',
                )}
                onChange={(value) =>
                  setInputs({ ...inputs, 'ticket_setting.enabled': value })
                }
              />
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Form.Switch
                label={t('新工单 / 用户回复通知管理员')}
                field='ticket_setting.notify_admin'
                onChange={(value) =>
                  setInputs({ ...inputs, 'ticket_setting.notify_admin': value })
                }
              />
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Form.Switch
                label={t('客服回复通知用户')}
                field='ticket_setting.notify_user'
                onChange={(value) =>
                  setInputs({ ...inputs, 'ticket_setting.notify_user': value })
                }
              />
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={12} md={6}>
              <Form.InputNumber
                label={t('自动关闭天数')}
                field='ticket_setting.auto_close_days'
                extraText={t('客服回复后用户超时未回自动关闭，0 为不关闭')}
                min={0}
                step={1}
                onChange={(value) =>
                  setInputs({
                    ...inputs,
                    'ticket_setting.auto_close_days': value,
                  })
                }
              />
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.InputNumber
                label={t('每日新建上限')}
                field='ticket_setting.daily_create_limit'
                extraText={t('单个用户每天最多新建工单数，0 为不限制')}
                min={0}
                step={1}
                onChange={(value) =>
                  setInputs({
                    ...inputs,
                    'ticket_setting.daily_create_limit': value,
                  })
                }
              />
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.InputNumber
                label={t('同时未关闭上限')}
                field='ticket_setting.max_open_per_user'
                extraText={t('单个用户同时未关闭的最多工单数，0 为不限制')}
                min={0}
                step={1}
                onChange={(value) =>
                  setInputs({
                    ...inputs,
                    'ticket_setting.max_open_per_user': value,
                  })
                }
              />
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.InputNumber
                label={t('截图保留天数')}
                field='ticket_setting.attachment_retention_days'
                extraText={t('到期后自动清理图片文件，0 为不清理')}
                min={0}
                step={1}
                onChange={(value) =>
                  setInputs({
                    ...inputs,
                    'ticket_setting.attachment_retention_days': value,
                  })
                }
              />
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={24} md={18}>
              <Form.TextArea
                label={t('客服服务时间提示')}
                field='ticket_setting.service_hours'
                extraText={t('展示在用户侧「我的工单」列表页顶部')}
                autosize={{ minRows: 2, maxRows: 4 }}
                onChange={(value) =>
                  setInputs({
                    ...inputs,
                    'ticket_setting.service_hours': value,
                  })
                }
              />
            </Col>
          </Row>

          <Row>
            <Button size='default' onClick={onSubmit}>
              {t('保存工单设置')}
            </Button>
          </Row>
        </Form.Section>
      </Form>
    </Spin>
  );
}
