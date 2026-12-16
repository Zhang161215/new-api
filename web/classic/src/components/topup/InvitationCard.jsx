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

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Avatar,
  Typography,
  Card,
  Button,
  Input,
  Badge,
  Space,
} from '@douyinfe/semi-ui';
import {
  Copy,
  Users,
  BarChart2,
  TrendingUp,
  Gift,
  Zap,
  Clock,
  History,
  ArrowRight,
} from 'lucide-react';
import { API, renderQuota } from '../../helpers';
import AffiliateHistoryModal from './modals/AffiliateHistoryModal';

const { Text } = Typography;

const InvitationCard = ({
  t,
  userState,
  renderQuota,
  setOpenTransfer,
  affLink,
  handleAffLinkClick,
  complianceConfirmed = true,
}) => {
  const [config, setConfig] = useState(null);
  const [historyVisible, setHistoryVisible] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const res = await API.get('/api/user/affiliate/config');
        if (res?.data?.success) {
          setConfig(res.data.data);
        }
      } catch (e) {
        // ignore
      }
    })();
  }, []);

  return (
    <Card className='!rounded-2xl shadow-sm border-0'>
      {/* 卡片头部 */}
      <div className='flex items-center mb-4'>
        <Avatar size='small' color='green' className='mr-3 shadow-md'>
          <Gift size={16} />
        </Avatar>
        <div className='flex-1'>
          <Typography.Text className='text-lg font-medium'>
            {t('邀请奖励')}
          </Typography.Text>
          <div className='text-xs'>{t('邀请好友获得额外奖励')}</div>
        </div>
        <Button
          size='small'
          theme='borderless'
          icon={<History size={14} />}
          onClick={() => setHistoryVisible(true)}
        >
          {t('返利记录')}
        </Button>
        <Button
          size='small'
          theme='light'
          icon={<ArrowRight size={14} />}
          iconPosition='right'
          onClick={() => navigate('/console/invite')}
        >
          {t('邀请返利')}
        </Button>
      </div>

      {/* 收益展示区域 */}
      <Space vertical style={{ width: '100%' }}>
        {/* 统计数据统一卡片 */}
        <Card
          className='!rounded-xl w-full'
          cover={
            <div
              className='relative'
              style={{
                '--palette-primary-darkerChannel': '0 75 80',
                backgroundImage: `linear-gradient(0deg, rgba(var(--palette-primary-darkerChannel) / 80%), rgba(var(--palette-primary-darkerChannel) / 80%)), url('/cover-4.webp')`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
                minHeight: '140px',
              }}
            >
              {/* 标题和按钮 */}
              <div className='relative z-10 h-full flex flex-col justify-between p-4'>
                <div className='flex justify-between items-center'>
                  <Text strong style={{ color: 'white', fontSize: '16px' }}>
                    {t('收益统计')}
                  </Text>
                  <Button
                    type='primary'
                    theme='solid'
                    size='small'
                    disabled={
                      !complianceConfirmed ||
                      !userState?.user?.aff_quota ||
                      userState?.user?.aff_quota <= 0
                    }
                    onClick={() => setOpenTransfer(true)}
                    className='!rounded-lg'
                  >
                    <Zap size={12} className='mr-1' />
                    {t('划转到余额')}
                  </Button>
                </div>
                {!complianceConfirmed && (
                  <Text
                    style={{
                      color: 'rgba(255,255,255,0.8)',
                      fontSize: 12,
                    }}
                  >
                    {t('邀请奖励划转已禁用，管理员需先确认合规声明。')}
                  </Text>
                )}

                {/* 统计数据：4 列 */}
                <div className='grid grid-cols-2 md:grid-cols-4 gap-4 mt-4'>
                  {/* 待使用收益 */}
                  <div className='text-center'>
                    <div
                      className='text-base sm:text-xl font-bold mb-2'
                      style={{ color: 'white' }}
                    >
                      {renderQuota(userState?.user?.aff_quota || 0)}
                    </div>
                    <div className='flex items-center justify-center text-sm'>
                      <TrendingUp
                        size={14}
                        className='mr-1'
                        style={{ color: 'rgba(255,255,255,0.8)' }}
                      />
                      <Text
                        style={{
                          color: 'rgba(255,255,255,0.8)',
                          fontSize: '12px',
                        }}
                      >
                        {t('待使用收益')}
                      </Text>
                    </div>
                  </div>

                  {/* 待到账 */}
                  <div className='text-center'>
                    <div
                      className='text-base sm:text-xl font-bold mb-2'
                      style={{ color: 'rgb(250, 173, 20)' }}
                    >
                      {renderQuota(userState?.user?.aff_pending_quota || 0)}
                    </div>
                    <div className='flex items-center justify-center text-sm'>
                      <Clock
                        size={14}
                        className='mr-1'
                        style={{ color: 'rgba(255,255,255,0.8)' }}
                      />
                      <Text
                        style={{
                          color: 'rgba(255,255,255,0.8)',
                          fontSize: '12px',
                        }}
                      >
                        {t('待到账')}
                      </Text>
                    </div>
                  </div>

                  {/* 总收益 */}
                  <div className='text-center'>
                    <div
                      className='text-base sm:text-xl font-bold mb-2'
                      style={{ color: 'white' }}
                    >
                      {renderQuota(userState?.user?.aff_history_quota || 0)}
                    </div>
                    <div className='flex items-center justify-center text-sm'>
                      <BarChart2
                        size={14}
                        className='mr-1'
                        style={{ color: 'rgba(255,255,255,0.8)' }}
                      />
                      <Text
                        style={{
                          color: 'rgba(255,255,255,0.8)',
                          fontSize: '12px',
                        }}
                      >
                        {t('总收益')}
                      </Text>
                    </div>
                  </div>

                  {/* 邀请人数 */}
                  <div className='text-center'>
                    <div
                      className='text-base sm:text-xl font-bold mb-2'
                      style={{ color: 'white' }}
                    >
                      {userState?.user?.aff_count || 0}
                    </div>
                    <div className='flex items-center justify-center text-sm'>
                      <Users
                        size={14}
                        className='mr-1'
                        style={{ color: 'rgba(255,255,255,0.8)' }}
                      />
                      <Text
                        style={{
                          color: 'rgba(255,255,255,0.8)',
                          fontSize: '12px',
                        }}
                      >
                        {t('邀请人数')}
                      </Text>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          }
        >
          {/* 邀请链接部分 */}
          <Input
            value={affLink}
            readonly
            className='!rounded-lg'
            prefix={t('邀请链接')}
            suffix={
              <Button
                type='primary'
                theme='solid'
                onClick={handleAffLinkClick}
                icon={<Copy size={14} />}
                className='!rounded-lg'
              >
                {t('复制')}
              </Button>
            }
          />
        </Card>

        {/* 活动规则卡片 */}
        {config && config.enabled && (
          <Card
            className='!rounded-xl w-full'
            title={<Text type='tertiary'>{t('活动规则')}</Text>}
          >
            <div className='space-y-3'>
              <div className='flex items-start gap-2'>
                <Badge dot type='success' />
                <Text type='tertiary' className='text-sm'>
                  {config.every_top_up
                    ? t('邀请的好友每次充值，您都能获得返利奖励')
                    : t('邀请好友首次充值，您将获得返利奖励')}
                </Text>
              </div>
              <div className='flex items-start gap-2'>
                <Badge dot type='success' />
                <Text type='tertiary' className='text-sm'>
                  {t('返利金额 = 充值额 × {{p}}%', { p: config.percent })}
                </Text>
              </div>
              {!config.every_top_up &&
                config.min_threshold_usd > 0 &&
                config.bonus_usd > 0 && (
                  <div className='flex items-start gap-2'>
                    <Badge dot type='success' />
                    <Text type='tertiary' className='text-sm'>
                      {t('若 {{p}}% 返利不足 ${{m}}，额外赠送 ${{b}}', {
                        p: config.percent,
                        m: config.min_threshold_usd,
                        b: config.bonus_usd,
                      })}
                    </Text>
                  </div>
                )}
              {config.same_ip_check && (
                <div className='flex items-start gap-2'>
                  <Badge dot type='success' />
                  <Text type='tertiary' className='text-sm'>
                    {t(
                      '与邀请人在同一网络注册或登录过的账号视为非真实邀请，不计返利。',
                    )}
                  </Text>
                </div>
              )}
              <div className='flex items-start gap-2'>
                <Badge dot type='success' />
                <Text type='tertiary' className='text-sm'>
                  {t('返利将在 {{d}} 天后自动到账到「待使用收益」', {
                    d: config.delay_days,
                  })}
                </Text>
              </div>
              <div className='flex items-start gap-2'>
                <Badge dot type='success' />
                <Text type='tertiary' className='text-sm'>
                  {config.claim_min_used_quota > 0
                    ? t('到账后，累计消费满 {{min}} 即可划转到余额使用', {
                        min: renderQuota(config.claim_min_used_quota),
                      })
                    : t('到账后可随时划转到余额使用')}
                </Text>
              </div>
              {/* 自定义补充说明（管理员后台填写，按 \n 拆分多行） */}
              {config.extra_rules &&
                config.extra_rules
                  .split('\n')
                  .map((line) => line.trim())
                  .filter((line) => line.length > 0)
                  .map((line, idx) => (
                    <div
                      key={`extra-${idx}`}
                      className='flex items-start gap-2'
                    >
                      <Badge dot type='warning' />
                      <Text
                        type='tertiary'
                        className='text-sm whitespace-pre-wrap'
                      >
                        {line}
                      </Text>
                    </div>
                  ))}
            </div>
          </Card>
        )}

        {/* 奖励说明 */}
        <Card
          className='!rounded-xl w-full'
          title={<Text type='tertiary'>{t('奖励说明')}</Text>}
        >
          <div className='space-y-3'>
            <div className='flex items-start gap-2'>
              <Badge dot type='success' />
              <Text type='tertiary' className='text-sm'>
                {t('邀请好友注册，好友充值后您可获得相应奖励')}
              </Text>
            </div>

            <div className='flex items-start gap-2'>
              <Badge dot type='success' />
              <Text type='tertiary' className='text-sm'>
                {t('通过划转功能将奖励额度转入到您的账户余额中')}
              </Text>
            </div>

            <div className='flex items-start gap-2'>
              <Badge dot type='success' />
              <Text type='tertiary' className='text-sm'>
                {t('邀请的好友越多，获得的奖励越多')}
              </Text>
            </div>
          </div>
        </Card>
      </Space>

      <AffiliateHistoryModal
        visible={historyVisible}
        onClose={() => setHistoryVisible(false)}
        t={t}
        renderQuota={renderQuota}
      />
    </Card>
  );
};

export default InvitationCard;
