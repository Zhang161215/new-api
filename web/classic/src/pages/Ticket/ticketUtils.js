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

// 列表搜索框停止输入多久后再发请求
export const SEARCH_DEBOUNCE_MS = 400;

const API_BASE_URL = String(
  import.meta.env.VITE_REACT_APP_SERVER_URL || '',
).replace(/\/+$/, '');

// 后端返回的截图地址是 /api/ticket/attachment/... 这样的相对路径，
// API 请求走 VITE_REACT_APP_SERVER_URL，<img> 却不会；前端和 API 分开部署时要补上 API 域名。
export const resolveTicketAssetUrl = (url) => {
  const s = String(url || '');
  if (!API_BASE_URL || !s.startsWith('/') || s.startsWith('//')) return s;
  return `${API_BASE_URL}${s}`;
};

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
  const key = String(category || '')
    .trim()
    .toLowerCase();
  if (!key) return 'slate';
  if (CATEGORY_TONE_MAP[key]) return CATEGORY_TONE_MAP[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  return FALLBACK_CATEGORY_TONES[
    Math.abs(hash) % FALLBACK_CATEGORY_TONES.length
  ];
};

// 以下格式化函数都由组件传入 useTranslation() 的 t，语言切换时跟着组件重新渲染
export const formatRelativeUnix = (unixSec, t) => {
  const ts = Number(unixSec || 0);
  if (!ts) return '-';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (diff < 60) return t('刚刚');
  if (diff < 3600) return t('{{n}}分钟前', { n: Math.floor(diff / 60) });
  if (diff < 86400) return t('{{n}}小时前', { n: Math.floor(diff / 3600) });
  if (diff < 86400 * 30) {
    return t('{{n}}天前', { n: Math.floor(diff / 86400) });
  }
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const formatChatDividerTime = (unixSec, t) => {
  const ts = Number(unixSec || 0);
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const parts = {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
  if (d.getFullYear() !== now.getFullYear()) {
    return t('{{year}}年{{month}}月{{day}}日 {{time}}', parts);
  }
  return t('{{month}}月{{day}}日 {{time}}', parts);
};

export const shouldShowTimeDivider = (prevMsg, curMsg) => {
  if (!curMsg?.created_at) return false;
  if (!prevMsg?.created_at) return true;
  return Number(curMsg.created_at) - Number(prevMsg.created_at) > 600;
};

export const validateTicketImage = (file, maxMb, t) => {
  if (!file) return t('无效的图片文件');
  const type = String(file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.includes(type)) {
    return t('只支持 PNG、JPG 和静态 WebP 图片');
  }
  const limitMb = Number(maxMb || 3);
  if (file.size > limitMb * 1024 * 1024) {
    return t('每张图片不能超过 {{mb}}MB', { mb: limitMb });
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
