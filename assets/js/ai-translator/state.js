// ai-translator: helpers, languages and page state
'use strict';

/* ================= Tiện ích ================= */
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDate(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ================= 2. Constants ================= */
const LANGUAGES = [
  { code: 'auto', label: 'Tự động nhận diện', name: 'Auto Detect', googleCode: 'auto' },
  { code: 'ja', label: 'Tiếng Nhật', name: 'Japanese (日本語)', googleCode: 'ja' },
  { code: 'vi', label: 'Tiếng Việt', name: 'Vietnamese (Tiếng Việt)', googleCode: 'vi' },
  { code: 'en', label: 'Tiếng Anh', name: 'English', googleCode: 'en' },
  { code: 'zh', label: 'Tiếng Trung (giản thể)', name: 'Chinese (中文)', googleCode: 'zh-CN' },
  { code: 'zh-TW', label: 'Tiếng Trung (phồn thể)', name: 'Chinese (繁體)', googleCode: 'zh-TW' },
  { code: 'ko', label: 'Tiếng Hàn', name: 'Korean (한국어)', googleCode: 'ko' },
  { code: 'fr', label: 'Tiếng Pháp', name: 'French (Français)', googleCode: 'fr' },
  { code: 'de', label: 'Tiếng Đức', name: 'German (Deutsch)', googleCode: 'de' },
  { code: 'es', label: 'Tiếng Tây Ban Nha', name: 'Spanish (Español)', googleCode: 'es' },
  { code: 'th', label: 'Tiếng Thái', name: 'Thai (ไทย)', googleCode: 'th' },
  { code: 'id', label: 'Tiếng Indonesia', name: 'Indonesian (Bahasa)', googleCode: 'id' },
  { code: 'ru', label: 'Tiếng Nga', name: 'Russian (Русский)', googleCode: 'ru' },
];

const langName = (code) => (LANGUAGES.find(l => l.code === code) || { name: code }).name;
/** Tên ngôn ngữ hiển thị trên giao diện (langName tiếng Anh chỉ dùng cho prompt) */
const uiLang = (code) => (LANGUAGES.find(l => l.code === code) || { label: code }).label;
const langGoogleCode = (code) => {
  const l = LANGUAGES.find(x => x.code === code);
  return l ? l.googleCode : code;
};

const LS_KEYS = { history: 'ait.history.v1' };
const MAX_HISTORY = 50;           // Giới hạn lịch sử để tránh đầy LocalStorage
const HISTORY_TEXT_LIMIT = 20000; // Giới hạn độ dài text mỗi bản ghi
const GOOGLE_CHUNK_SIZE = 600;    // Ký tự mỗi request Google (endpoint công khai từ chối request lớn)

/* ================= 3. State Management ================= */
const State = {
  method: 'ai',              // 'ai' | 'google'
  from: 'auto',
  to: 'vi',
  fallbackEnabled: false,
  mdSource: false,
  mdTarget: false,
  settings: AiStore.defaultSettings(),
  isTranslating: false,
  abortController: null,
  apiHealth: null,           // null = chưa kiểm tra | 'ok' | 'error' (chỉ trong phiên này)
};

/* ================= Tùy chọn của trang dịch ================= */
const SettingsManager = {
  load() {
    const { data, error } = AiStore.load();
    Object.assign(State, {
      method: data.method === 'google' ? 'google' : 'ai',
      from: data.from || 'auto',
      to: data.to || 'vi',
      fallbackEnabled: !!data.fallbackEnabled,
      mdTarget: !!data.mdTarget,
      settings: data.settings,
    });
    if (error) UIController.toast('Không đọc được cấu hình đã lưu — đang dùng mặc định. Kiểm tra lại Cài đặt.', 'err');
  },

  /** Chỉ lưu tùy chọn của trang; cấu hình AI do panel Cài đặt ghi */
  save() {
    const ok = AiStore.update({
      method: State.method,
      from: State.from,
      to: State.to,
      fallbackEnabled: State.fallbackEnabled,
      mdTarget: State.mdTarget,
    });
    if (!ok) UIController.toast('Không lưu được cài đặt (LocalStorage đầy hoặc bị chặn). Thay đổi sẽ mất khi đóng trang.', 'err');
    return ok;
  },

  /** Nạp lại cấu hình AI sau khi nó được sửa; kết nối đổi thì trạng thái API cũ không còn đúng */
  refresh() {
    const before = State.settings;
    State.settings = AiStore.settings();
    if (['baseUrl', 'apiKey', 'model'].some(k => before[k] !== State.settings[k])) State.apiHealth = null;
    UIController.updateMethodUi();
  },

  /** AI đã cấu hình đủ điều kiện để gọi API chưa? */
  isAiConfigured() {
    const s = State.settings;
    return !!(normalizeBaseUrl(s.baseUrl) && (s.apiKey || '').trim() && (s.model || '').trim());
  },
};
