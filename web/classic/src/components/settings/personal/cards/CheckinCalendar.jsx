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

import React, { useState, useEffect, useMemo } from 'react';
import { Modal, Tooltip } from '@douyinfe/semi-ui';
import TurnstileWidget from '../../../common/TurnstileWidget';
import { API, showError, renderQuota } from '../../../../helpers';
import { Chest, PixelText } from './TreasureChest';
import CheckinRewardModal from './CheckinRewardModal';
import {
  formatMultiplier,
  getCheckinEligibility,
  openChestKind,
} from './checkinEligibility';

// renderQuota 会把小数补齐到指定位数，$0.000000 这种既占地方又难读。
// 这里去掉无意义的尾随零、但至少保留 2 位小数：
//   0 → $0.00      0.5 → $0.50      0.002 → $0.002     1.2345 → $1.2345
// 之所以不直接用 renderQuota(v, 2)：默认签到额度是 $0.002~$0.02 这个量级，
// 砍成两位会全部显示成 $0.00。
// 注意 quota_display_type=TOKENS 时 renderQuota 返回的是不带小数点的整数，
// 正则匹配不上会原样返回，正是想要的行为。
const formatAward = (quota) => {
  // 先用高精度探一次量级。只看数值大小，不直接拿去显示。
  const probe = String(renderQuota(quota, 6));
  const m = probe.match(/^(\D*)([\d,]+)\.(\d+)$/);
  // quota_display_type=TOKENS 时 renderQuota 返回不带小数点的整数，原样返回
  if (!m) return probe;
  const num = Number(`${m[2].replace(/,/g, '')}.${m[3]}`);
  // >= 0.01 两位就够（$1.741536 这种六位小数读起来很蠢）；
  // 更小的额度留 4 位 —— 默认配置是 $0.002 量级，砍成两位会全变 $0.00。
  // 位数交给 renderQuota 处理，它自带「四舍五入后为 0 则显示最小可见值」的兜底。
  return renderQuota(quota, num >= 0.01 ? 2 : 4);
};

const pad = (n) => String(n).padStart(2, '0');
const monthOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dayOf = (d) => `${monthOf(d)}-${pad(d.getDate())}`;
const shiftMonth = (month, delta) => {
  const [y, m] = month.split('-').map(Number);
  return monthOf(new Date(y, m - 1 + delta, 1));
};

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const PROGRESS_CELLS = 20;

// 签到面板：像素宝库场景 + 状态与按钮 + 统计 + 宝箱日历
const CheckinCalendar = ({
  t,
  status,
  turnstileEnabled,
  turnstileSiteKey,
  onStatusChange,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [checkinLoading, setCheckinLoading] = useState(false);
  const [turnstileModalVisible, setTurnstileModalVisible] = useState(false);
  const [turnstileWidgetKey, setTurnstileWidgetKey] = useState(0);
  // 开箱弹窗。amountText 在签到成功那一刻定格，不跟随后续状态刷新变化。
  const [reward, setReward] = useState({
    visible: false,
    amountText: '',
    isDouble: false,
    openKind: 'bronze-open',
  });
  const [checkinData, setCheckinData] = useState(null);
  const [currentMonth, setCurrentMonth] = useState(() => monthOf(new Date()));

  const loaded = !!checkinData;
  const stats = checkinData?.stats;
  const rule = getCheckinEligibility(checkinData);
  const checkedInToday = !!stats?.checked_in_today;
  const ready = loaded && !checkedInToday && rule.ok;

  // 翻倍日配置由后端下发（controller/checkin.go），倍数无效时后端已置空
  const doubleWeekdays = Array.isArray(checkinData?.double_weekdays)
    ? checkinData.double_weekdays
    : [];
  const multiplierText = `×${formatMultiplier(checkinData?.double_multiplier || 2)}`;
  const todayIsDouble = !!checkinData?.today_is_double;

  const records = useMemo(() => {
    const map = {};
    (stats?.records || []).forEach((r) => {
      map[r.checkin_date] = r.quota_awarded;
    });
    return map;
  }, [stats?.records]);
  const monthlyQuota = Object.values(records).reduce((a, b) => a + (b || 0), 0);

  const fetchCheckinStatus = async (month) => {
    setLoading(true);
    try {
      const res = await API.get(`/api/user/checkin?month=${month}`);
      const { success, data, message } = res.data;
      if (success) {
        setCheckinData(data);
        onStatusChange?.(data);
      } else {
        showError(message || t('获取签到状态失败'));
      }
    } catch (error) {
      showError(t('获取签到状态失败'));
    } finally {
      setLoading(false);
    }
  };

  const postCheckin = async (token) => {
    const url = token
      ? `/api/user/checkin?turnstile=${encodeURIComponent(token)}`
      : '/api/user/checkin';
    return API.post(url);
  };

  const shouldTriggerTurnstile = (message) => {
    if (!turnstileEnabled) return false;
    if (typeof message !== 'string') return true;
    return message.includes('Turnstile');
  };

  const doCheckin = async (token) => {
    setCheckinLoading(true);
    try {
      const res = await postCheckin(token);
      const { success, data, message } = res.data;
      if (success) {
        // 开箱弹窗替代原来的 toast —— 签到是有仪式感的动作，
        // 一闪而过的提示条承载不了「今天领了双倍」这件事。
        setReward({
          visible: true,
          amountText: formatAward(data.quota_awarded),
          isDouble: !!checkinData?.today_is_double,
          openKind: openChestKind(data.quota_awarded, checkinData),
        });
        // 刷新签到状态
        fetchCheckinStatus(currentMonth);
        setTurnstileModalVisible(false);
      } else {
        if (!token && shouldTriggerTurnstile(message)) {
          if (!turnstileSiteKey) {
            showError('Turnstile is enabled but site key is empty.');
            return;
          }
          setTurnstileModalVisible(true);
          return;
        }
        if (token && shouldTriggerTurnstile(message)) {
          setTurnstileWidgetKey((v) => v + 1);
        }
        showError(message || t('签到失败'));
      }
    } catch (error) {
      showError(t('签到失败'));
    } finally {
      setCheckinLoading(false);
    }
  };

  useEffect(() => {
    if (status?.checkin_enabled) {
      fetchCheckinStatus(currentMonth);
    }
  }, [status?.checkin_enabled, currentMonth]);

  if (!status?.checkin_enabled) return null;

  const now = new Date();
  const todayStr = dayOf(now);
  const [year, monthNum] = currentMonth.split('-').map(Number);
  const leading = new Date(year, monthNum - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNum, 0).getDate();
  const isThisMonth = currentMonth >= monthOf(now);

  // 翻倍提示一直显示：本月剩下的日子可能已经没有翻倍日，只标日历会看不到
  let doubleHint = '';
  if (todayIsDouble) {
    doubleHint = t('今日奖励 {{x}}', { x: multiplierText });
  } else if (doubleWeekdays.length > 0) {
    const next = Array.from(
      { length: 7 },
      (_, i) =>
        new Date(now.getFullYear(), now.getMonth(), now.getDate() + i + 1),
    ).find((d) => doubleWeekdays.includes(d.getDay()));
    doubleHint = t('{{weekday}}奖励 {{x}}，下次 {{month}} 月 {{day}} 日', {
      weekday: [...doubleWeekdays]
        .sort((a, b) => a - b)
        .map((d) => t(`周${WEEKDAYS[d]}`))
        .join('、'),
      x: multiplierText,
      month: next.getMonth() + 1,
      day: next.getDate(),
    });
  }

  const onCheckin = () => {
    if (ready && !checkinLoading) doCheckin();
  };

  let chestKind = 'closed';
  if (checkedInToday) chestKind = openChestKind(stats.today_quota, checkinData);
  else if (loaded && !rule.ok) chestKind = 'locked';
  else if (todayIsDouble) chestKind = 'royal';

  let headline = t('正在加载签到状态...');
  let actionText = t('加载中...');
  if (checkedInToday) {
    headline = t('今日宝箱已开启');
    actionText = t('已签到');
  } else if (loaded && !rule.topupOk) {
    headline = t('尚未达到签到条件');
    actionText = t('充值未达标');
  } else if (loaded && !rule.usageOk) {
    headline = t('尚未达到签到条件');
    actionText = t('消耗未达标');
  } else if (loaded) {
    headline = t('今日宝箱待开启');
    actionText = t('立即签到');
  }

  let detail = '';
  if (checkedInToday) {
    detail =
      stats.today_quota > 0
        ? t('今日获得 {{amount}}，明日可继续签到', {
            amount: formatAward(stats.today_quota),
          })
        : t('明日可继续签到');
  } else if (loaded && !rule.topupOk) {
    detail = `${t('累计充值满')} ${checkinData.min_topup_amount} ${t('元后可使用签到功能')}`;
  } else if (loaded && !rule.usageOk) {
    detail = t('近 {{days}} 天有效消耗还差 {{gap}}', {
      days: rule.days,
      gap: rule.gapText,
    });
  } else if (loaded) {
    detail = t('可获得 {{min}} 至 {{max}} 的随机额度', {
      min: formatAward(
        checkinData.min_quota *
          (todayIsDouble ? checkinData.double_multiplier : 1),
      ),
      max: formatAward(
        checkinData.max_quota *
          (todayIsDouble ? checkinData.double_multiplier : 1),
      ),
    });
  }

  const renderDay = (day) => {
    const date = new Date(year, monthNum - 1, day);
    const key = dayOf(date);
    const awarded = records[key];
    const signed = awarded !== undefined;
    const isToday = key === todayStr;
    const past = key < todayStr;
    const isDouble = doubleWeekdays.includes(date.getDay());

    let kind = null;
    if (signed) kind = openChestKind(awarded, checkinData);
    else if (isToday) kind = chestKind;
    else if (!past && isDouble) kind = 'royal';

    const cls = [
      'ckp-day',
      signed && 'is-signed',
      isToday && 'is-today',
      isToday && ready && 'is-ready',
      past && !signed && 'is-missed',
    ]
      .filter(Boolean)
      .join(' ');
    const inner = (
      <>
        <span className='ckp-day-num'>{day}</span>
        {kind && <Chest kind={kind} size={24} className='ckp-day-chest' />}
        {signed && (
          <span className='ckp-day-award'>{formatAward(awarded)}</span>
        )}
        {!signed && isDouble && (
          <span className='ckp-day-x2'>{multiplierText}</span>
        )}
      </>
    );
    if (isToday && ready) {
      return (
        <button
          key={key}
          type='button'
          className={cls}
          aria-label={t('立即签到')}
          onClick={onCheckin}
        >
          {inner}
        </button>
      );
    }
    const cell = (
      <div key={key} className={cls}>
        {inner}
      </div>
    );
    if (!signed && !past && isDouble) {
      return (
        <Tooltip key={key} content={`${t('该日签到额度')} ${multiplierText}`}>
          {cell}
        </Tooltip>
      );
    }
    return cell;
  };

  const filled = Math.floor((rule.percent / 100) * PROGRESS_CELLS);

  return (
    <div className='ckp'>
      <Modal
        title={t('安全验证')}
        visible={turnstileModalVisible}
        footer={null}
        centered
        onCancel={() => {
          setTurnstileModalVisible(false);
          setTurnstileWidgetKey((v) => v + 1);
        }}
      >
        <div className='flex justify-center py-2'>
          <TurnstileWidget
            key={turnstileWidgetKey}
            sitekey={turnstileSiteKey}
            onVerify={(token) => {
              doCheckin(token);
            }}
          />
        </div>
      </Modal>

      <div className='ckp-scene'>
        <h2 className='ckp-title'>{t('每日签到')}</h2>
        <button
          type='button'
          className='ckp-close'
          aria-label={t('关闭')}
          onClick={onClose}
        >
          <PixelText text='×' scale={2} />
        </button>
        <button
          type='button'
          className={`ckp-hero${ready ? ' is-ready' : ''}`}
          disabled={!ready}
          aria-label={actionText}
          onClick={onCheckin}
        >
          <Chest kind={chestKind} size={96} />
          {todayIsDouble && (
            <span className='ckp-hero-x2'>
              <PixelText text={multiplierText} scale={2} />
            </span>
          )}
        </button>
      </div>

      <div className='ckp-body'>
        {doubleHint && <div className='ckp-double'>{doubleHint}</div>}
        <div className='ckp-action'>
          <div className='ckp-action-text'>
            <strong>{headline}</strong>
            <span>{detail}</span>
          </div>
          <button
            type='button'
            className='ckp-btn'
            disabled={!ready || checkinLoading}
            onClick={onCheckin}
          >
            {checkinLoading ? t('签到中...') : actionText}
          </button>
        </div>

        {loaded && rule.hasUsageRule && (
          <div className='ckp-progress'>
            <div
              className='ckp-bar'
              role='progressbar'
              aria-label={t('签到消耗进度')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(rule.percent)}
            >
              {Array.from({ length: PROGRESS_CELLS }, (_, i) => (
                <i key={i} className={i < filled ? 'is-on' : ''} />
              ))}
            </div>
            <div className='ckp-progress-text'>
              <span>
                {t('近 {{days}} 天有效消耗 {{used}} / {{need}}', {
                  days: rule.days,
                  used: rule.usedText,
                  need: rule.needText,
                })}
                {rule.usageOk && <b>{t('已达标')}</b>}
              </span>
              {!rule.usageOk && rule.rewardText && (
                <span>
                  {t('签到奖励 {{reward}} 不计入有效消耗', {
                    reward: rule.rewardText,
                  })}
                </span>
              )}
            </div>
          </div>
        )}

        <div className='ckp-stats'>
          {[
            [String(stats?.total_checkins || 0), t('累计签到（天）')],
            [renderQuota(monthlyQuota, 2), t('本月获得')],
            [renderQuota(stats?.total_quota || 0, 2), t('累计获得')],
          ].map(([value, label]) => (
            <div key={label}>
              <PixelText text={value} scale={2} />
              <span>{label}</span>
            </div>
          ))}
        </div>

        <div className='ckp-month'>
          <button
            type='button'
            aria-label={t('上个月')}
            onClick={() => setCurrentMonth(shiftMonth(currentMonth, -1))}
          >
            <i className='ckp-arrow is-prev' />
          </button>
          <span>
            {t('{{year}} 年 {{month}} 月', { year, month: monthNum })}
          </span>
          <button
            type='button'
            aria-label={t('下个月')}
            disabled={isThisMonth}
            onClick={() => setCurrentMonth(shiftMonth(currentMonth, 1))}
          >
            <i className='ckp-arrow' />
          </button>
        </div>

        <div className={`ckp-grid${loading ? ' is-loading' : ''}`}>
          {WEEKDAYS.map((w, i) => (
            <span
              key={w}
              className={`ckp-week${doubleWeekdays.includes(i) ? ' is-double' : ''}`}
            >
              {t(`周${w}`)}
              {doubleWeekdays.includes(i) && <em> {multiplierText}</em>}
            </span>
          ))}
          {Array.from({ length: leading }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => renderDay(i + 1))}
        </div>

        <ul className='ckp-rules'>
          {rule.hasUsageRule && (
            <li>
              {t(
                '签到条件：近 {{days}} 天有效消耗满 {{need}}。有效消耗包含钱包与套餐扣费，不含签到奖励，数据约有数分钟延迟',
                { days: rule.days, need: rule.needText },
              )}
            </li>
          )}
          <li>
            {t('签到奖励直接计入账户余额')}
            {doubleWeekdays.length > 0 &&
              t('，标有 {{x}} 的日期奖励翻倍', { x: multiplierText })}
          </li>
          <li>
            {t('宝箱材质对应签到额度，由低到高依次为铜箱、银箱、金箱、红宝箱')}
          </li>
        </ul>
      </div>

      <CheckinRewardModal
        t={t}
        visible={reward.visible}
        amountText={reward.amountText}
        isDouble={reward.isDouble}
        openKind={reward.openKind}
        multiplierLabel={multiplierText}
        onClose={() => setReward((r) => ({ ...r, visible: false }))}
      />
    </div>
  );
};

export default CheckinCalendar;
