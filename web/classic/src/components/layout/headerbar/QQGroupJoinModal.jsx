import React, { useContext, useState } from 'react';
import { Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Copy,
  Tag,
  UserCheck,
  Users,
} from 'lucide-react';
import { showSuccess } from '../../../helpers';
import { UserContext } from '../../../context/User';
import {
  QQ_GROUP_CODE,
  QQ_GROUP_JOIN_URL,
  QQ_OWNER_ACCOUNT,
} from '../../../constants/community.constants';
import './qq-group-modal.css';

const QQGroupJoinModal = ({
  visible,
  onClose,
  groupCode = QQ_GROUP_CODE,
  joinUrl = QQ_GROUP_JOIN_URL,
  ownerQQ = QQ_OWNER_ACCOUNT,
}) => {
  const { t } = useTranslation();
  const [userState] = useContext(UserContext);
  const currentUsername = userState?.user?.username || '';
  const [copiedKey, setCopiedKey] = useState('');

  const handleCopy = (key, value, label) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    showSuccess(`${t('已复制')} ${label}`);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? '' : prev));
    }, 1800);
  };

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      footer={null}
      width={460}
      centered
      className='qq-join-modal'
      title={
        <div className='qq-join-header'>
          <span className='qq-join-badge-ico' aria-hidden='true'>
            <Users size={16} />
          </span>
          <span>{t('加入官方 QQ 交流群')}</span>
        </div>
      }
    >
      <div className='qq-join-body'>
        <div className='qq-join-alert' role='note'>
          <span className='qq-join-alert-ico' aria-hidden='true'>
            <AlertCircle size={17} />
          </span>
          <div className='qq-join-alert-content'>
            <div className='qq-join-alert-title'>{t('入群前请先阅读提醒')}</div>
            <ul className='qq-join-alert-list'>
              <li>
                <strong>{t('必须有充值记录之后才能进群')}</strong>
                {t('，无充值记录的加群申请将无法通过审核。')}
              </li>
              <li>
                <strong>{t('申请加群时请务必备注本站账号')}</strong>
                {t('（用户名或邮箱），以便管理员核对充值记录快速通过。')}
              </li>
              <li>
                {t('如果需要测试额度，')}
                <strong>{t('请直接添加群主账号联系领取')}</strong>
                {t('，无需先申请加群。')}
              </li>
            </ul>
          </div>
        </div>

        <div className='qq-join-info-box'>
          {currentUsername && (
            <div className='qq-join-info-row'>
              <span className='qq-join-info-label'>
                <Tag size={14} />
                <span>{t('加群备注（当前账号）')}</span>
              </span>
              <div className='qq-join-info-right'>
                <code className='qq-join-code'>{currentUsername}</code>
                <button
                  type='button'
                  className={`qq-join-copy${copiedKey === 'account' ? ' is-copied' : ''}`}
                  onClick={() =>
                    handleCopy(
                      'account',
                      currentUsername,
                      `${t('账号备注')} ${currentUsername}`,
                    )
                  }
                >
                  {copiedKey === 'account' ? (
                    <Check size={12} />
                  ) : (
                    <Copy size={12} />
                  )}
                  <span>
                    {copiedKey === 'account' ? t('已复制') : t('复制备注')}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className='qq-join-info-row'>
            <span className='qq-join-info-label'>
              <UserCheck size={14} />
              <span>{t('群主 QQ（测试额度）')}</span>
            </span>
            <div className='qq-join-info-right'>
              <code className='qq-join-code is-owner'>{ownerQQ}</code>
              <button
                type='button'
                className={`qq-join-copy${copiedKey === 'owner' ? ' is-copied' : ''}`}
                onClick={() =>
                  handleCopy('owner', ownerQQ, `${t('群主 QQ')} ${ownerQQ}`)
                }
              >
                {copiedKey === 'owner' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === 'owner' ? t('已复制') : t('复制')}</span>
              </button>
            </div>
          </div>

          <div className='qq-join-info-row'>
            <span className='qq-join-info-label'>
              <Users size={14} />
              <span>{t('官方 QQ 群号')}</span>
            </span>
            <div className='qq-join-info-right'>
              <code className='qq-join-code'>{groupCode}</code>
              <button
                type='button'
                className={`qq-join-copy${copiedKey === 'group' ? ' is-copied' : ''}`}
                onClick={() =>
                  handleCopy('group', groupCode, `${t('QQ 群号')} ${groupCode}`)
                }
              >
                {copiedKey === 'group' ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === 'group' ? t('已复制') : t('复制')}</span>
              </button>
            </div>
          </div>
        </div>

        <div className='qq-join-actions'>
          <button
            type='button'
            className='qq-join-cancel-btn'
            onClick={onClose}
          >
            {t('暂不加群')}
          </button>
          <a
            className='qq-join-confirm-btn'
            href={joinUrl}
            target='_blank'
            rel='noopener noreferrer'
            onClick={onClose}
          >
            <span>{t('已有充值记录，前往加群')}</span>
            <ArrowUpRight size={14} />
          </a>
        </div>
      </div>
    </Modal>
  );
};

export default QQGroupJoinModal;
