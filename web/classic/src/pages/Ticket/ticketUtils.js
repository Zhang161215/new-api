/*
工单系统公共工具：状态映射、相对时间、聊天时间分组、截图校验与角标刷新事件。
所有消息正文必须按纯文本渲染，禁止 dangerouslySetInnerHTML 或 Markdown。
*/

export const TICKET_BADGE_EVENT = 'synai:ticket-badge-refresh';

export const notifyTicketBadgeRefresh = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(TICKET_BADGE_EVENT));
  }
};

export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export const getStatusMeta = (status, isAdmin = false) => {
  const s = Number(status);
  if (s === 1) {
    return isAdmin
      ? { label: '待处理', tone: 'pending' }
      : { label: '待客服回复', tone: 'waiting' };
  }
  if (s === 2) {
    return isAdmin
      ? { label: '待用户回复', tone: 'waiting' }
      : { label: '待您回复', tone: 'action' };
  }
  return { label: '已关闭', tone: 'closed' };
};

const CATEGORY_TONE_MAP = {
  api_error: 'rose',
  topup: 'amber',
  account: 'violet',
  other: 'teal',
};

const FALLBACK_CATEGORY_TONES = ['blue', 'teal', 'violet', 'amber', 'rose'];

export const getCategoryTone = (category) => {
  const key = String(category || '').trim().toLowerCase();
  if (!key) return 'slate';
  if (CATEGORY_TONE_MAP[key]) return CATEGORY_TONE_MAP[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  return FALLBACK_CATEGORY_TONES[Math.abs(hash) % FALLBACK_CATEGORY_TONES.length];
};

export const formatRelativeUnix = (unixSec) => {
  const ts = Number(unixSec || 0);
  if (!ts) return '-';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}天前`;
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const formatChatDividerTime = (unixSec) => {
  const ts = Number(unixSec || 0);
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  if (d.getFullYear() !== now.getFullYear()) {
    return `${d.getFullYear()}年${md}`;
  }
  return md;
};

export const shouldShowTimeDivider = (prevMsg, curMsg) => {
  if (!curMsg?.created_at) return false;
  if (!prevMsg?.created_at) return true;
  return Number(curMsg.created_at) - Number(prevMsg.created_at) > 600;
};

export const validateTicketImage = (file, maxMb = 3) => {
  if (!file) return '无效的图片文件';
  const type = String(file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.includes(type)) {
    return '只支持 PNG、JPG 和静态 WebP 图片';
  }
  const limitBytes = Number(maxMb || 3) * 1024 * 1024;
  if (file.size > limitBytes) {
    return `每张图片不能超过 ${maxMb}MB`;
  }
  return '';
};

export const extractClipboardImages = (clipboardData) => {
  const files = [];
  if (!clipboardData) return files;
  const items = clipboardData.items || [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
};

export const buildTicketPayload = ({ category, content, images = [] }) => {
  const trimmed = String(content || '').trim();
  if (images.length > 0) {
    const fd = new FormData();
    if (category) fd.append('category', category);
    fd.append('content', trimmed);
    images.forEach((img) => {
      const file = img.file || img;
      const name = file.name || `screenshot-${Date.now()}.png`;
      fd.append('images', file, name);
    });
    return { body: fd, isFormData: true };
  }
  const json = { content: trimmed };
  if (category) json.category = category;
  return { body: json, isFormData: false };
};
