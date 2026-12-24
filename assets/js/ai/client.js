// OpenAI-compatible API client, shared by the translator and the settings panel
'use strict';

/** Chuẩn hóa Base URL: xóa / dư thừa ở cuối, đảm bảo không có // khi nối endpoint */
function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

/** Nối endpoint an toàn: luôn đúng một dấu / */
function joinEndpoint(baseUrl, path) {
  return normalizeBaseUrl(baseUrl) + '/' + path.replace(/^\/+/, '');
}

function truncate(str, len) {
  return str.length > len ? str.slice(0, len) + '…' : str;
}

/* ================= 9. Error Handler ================= */
class AppError extends Error {
  constructor(message, type, status) {
    super(message);
    this.name = 'AppError';
    this.type = type;       // 'http' | 'network' | 'timeout' | 'invalid-response' | 'config'
    this.status = status;   // HTTP status nếu có
  }
}

/** Tạo thông báo hiển thị thân thiện từ bất kỳ lỗi nào */
function friendlyError(err) {
  if (err instanceof AppError) return err.message;
  if (err && err.name === 'AbortError') return 'Đã hủy yêu cầu.';
  return 'Lỗi không xác định: ' + (err && err.message ? err.message : String(err));
}

/* ================= HTTP helper (timeout + hủy) ================= */
/**
 * fetch + đọc body, có timeout và hỗ trợ hủy. Timeout bao gồm cả thời gian đọc body.
 * - Người dùng hủy → ném AbortError
 * - Hết giờ → AppError 'timeout'
 * - Lỗi mạng / CORS → AppError 'network'
 */
async function httpRequest(url, options, timeoutSec, signal, networkHint) {
  const ctrl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort);
  }
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutSec * 1000);
  try {
    const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (_) { /* non-JSON */ }
    return { res, raw, data };
  } catch (err) {
    if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (timedOut) throw new AppError(`Hết thời gian chờ (${timeoutSec}s). Máy chủ không phản hồi kịp.`, 'timeout');
    throw new AppError(networkHint + ' Chi tiết: ' + (err.message || err), 'network');
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** Mô tả lỗi HTTP kèm gợi ý nguyên nhân */
function httpError(prefix, res, data, raw) {
  const hints = {
    400: 'Request không hợp lệ — kiểm tra Model, Temperature, Max Tokens.',
    401: 'API Key sai hoặc đã hết hạn.',
    403: 'API Key không có quyền dùng model/endpoint này.',
    404: 'Không tìm thấy endpoint hoặc model — kiểm tra API Base URL và Model.',
    429: 'Vượt giới hạn request hoặc hết quota — thử lại sau.',
  };
  const hint = hints[res.status] || (res.status >= 500 ? 'Lỗi phía máy chủ của nhà cung cấp — thử lại sau.' : '');
  const detail = (data && data.error && (data.error.message || (typeof data.error === 'string' && data.error)))
    || (data && data.message) || truncate(raw || '', 300);
  return new AppError(
    [`${prefix} HTTP ${res.status} ${res.statusText || ''}`.trim(), hint, detail].filter(Boolean).join('\n'),
    'http', res.status
  );
}

/* ================= Chat Completions ================= */
const AiApi = {
  /** Gọi POST {baseUrl}/chat/completions với cấu hình truyền vào */
  async request(cfg, payload, signal) {
    const { res, raw, data } = await httpRequest(
      joinEndpoint(cfg.baseUrl, 'chat/completions'),
      {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + (cfg.apiKey || '').trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(Object.assign({ model: cfg.model.trim() }, payload)),
      },
      Math.max(5, Number(cfg.timeout) || 120),
      signal,
      'Không kết nối được tới API (lỗi mạng hoặc CORS). Kiểm tra API Base URL, kết nối mạng, ' +
      'và xác nhận máy chủ cho phép request từ trình duyệt (CORS).'
    );
    if (!res.ok) throw httpError('API trả về lỗi', res, data, raw);
    if (!data || !Array.isArray(data.choices) || !data.choices[0]) {
      throw new AppError(
        'API trả về phản hồi không hợp lệ (không có choices[0]). Kiểm tra API Base URL và định dạng API của nhà cung cấp.' +
        (raw ? '\n' + truncate(raw, 200) : ''),
        'invalid-response'
      );
    }
    return data.choices[0];
  },

  /** Test connection: request nhẹ, không thay đổi cấu hình đang lưu */
  async test(cfg) {
    await this.request(cfg, { messages: [{ role: 'user', content: 'ping' }], max_tokens: 16 });
  },
};
