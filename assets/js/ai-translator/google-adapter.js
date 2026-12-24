// ai-translator: Google Translate adapter
'use strict';

/* ================= 7. Google Translation Adapter ================= */
/**
 * Dùng endpoint KHÔNG chính thức của Google (có thể bị chặn/thay đổi bất cứ lúc nào).
 * Muốn chuyển sang backend/proxy: chỉ cần thay implementation, giữ nguyên giao thức
 *   translate(text, fromCode, toCode, signal) => Promise<{ text, truncated }>
 */
const GoogleAdapter = {
  /** Chia văn bản dài, ưu tiên cắt ở xuống dòng rồi tới dấu câu */
  split(text, max = GOOGLE_CHUNK_SIZE) {
    const chunks = [];
    let rest = text;
    while (rest.length > max) {
      const head = rest.slice(0, max);
      let cut = head.lastIndexOf('\n') + 1;
      if (!cut) cut = Math.max(...['。', '！', '？', '. ', ' '].map(p => {
        const i = head.lastIndexOf(p);
        return i < 0 ? 0 : i + p.length;
      }));
      if (!cut) cut = max;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    chunks.push(rest);
    return chunks;
  },

  /** Các endpoint công khai, thử lần lượt. parse() trả về chuỗi dịch hoặc ''. */
  endpoints: [
    {
      url: 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex',
      // ["bản dịch"] hoặc [["bản dịch","ja"]] khi sl=auto
      parse: (d) => {
        const first = Array.isArray(d) ? d[0] : null;
        const v = Array.isArray(first) ? first[0] : first;
        return typeof v === 'string' ? v : '';
      },
    },
    {
      url: 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t',
      // [[[transPart, origPart, ...], ...], ...]
      parse: (d) => Array.isArray(d) && Array.isArray(d[0])
        ? d[0].map(seg => (Array.isArray(seg) && typeof seg[0] === 'string') ? seg[0] : '').join('')
        : '',
    },
  ],

  async translateChunk(q, from, to, signal) {
    const params = '&sl=' + encodeURIComponent(langGoogleCode(from))
      + '&tl=' + encodeURIComponent(langGoogleCode(to))
      + '&q=' + encodeURIComponent(q);
    let lastError;
    for (const ep of this.endpoints) {
      try {
        const { res, data } = await httpRequest(
          ep.url + params, {}, 30, signal,
          'Không gọi được Google Dịch trực tiếp từ trình duyệt (CORS, lỗi mạng hoặc Google đang giới hạn truy cập). ' +
          'Hãy thử lại sau, dùng dịch bằng AI, hoặc trỏ adapter này tới backend/proxy của bạn.'
        );
        if (!res.ok) throw httpError('Google Dịch trả về lỗi', res, null, '');
        const translated = ep.parse(data);
        if (!translated.trim()) {
          throw new AppError('Google Dịch không trả về nội dung dịch hợp lệ.', 'invalid-response');
        }
        return translated;
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        lastError = err;
      }
    }
    throw lastError;
  },

  /**
   * Tách văn bản thành "khung" (giữ nguyên) và các đoạn chữ cần dịch.
   * Giữ nguyên: thụt lề, ký hiệu heading/list/quote, ô bảng, code block, inline code, URL.
   */
  parseLayout(text) {
    const parts = [];
    const keep = (v) => { if (v) parts.push({ keep: v }); };
    const add = (v) => {
      const [, lead, core, trail] = v.match(/^(\s*)([\s\S]*?)(\s*)$/);
      keep(lead);
      if (/\p{L}/u.test(core)) parts.push({ src: core });
      else keep(core);
      keep(trail);
    };
    const inline = (v) => v.split(/(`[^`]*`|\]\([^)\s]*\)|https?:\/\/[\w\-.~:/?#@!$&'*+,;=%]+)/)
      .forEach((p, i) => (i % 2 ? keep(p) : p && add(p)));
    let fence = '';
    text.split('\n').forEach((line, i) => {
      if (i) keep('\n');
      const mark = line.match(/^\s*(`{3,}|~{3,})/);
      if (fence) {
        if (mark && mark[1].startsWith(fence)) fence = '';
        return keep(line);
      }
      if (mark) { fence = mark[1]; return keep(line); }
      if (/^\s*\|.*\|\s*$/.test(line)) return line.split(/((?<!\\)\|)/).forEach((c, j) => (j % 2 ? keep(c) : inline(c)));
      const prefix = line.match(/^\s*(?:(?:>\s*)+)?(?:(?:#{1,6}|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/)[0];
      keep(prefix);
      inline(line.slice(prefix.length));
    });
    return parts;
  },

  async translate(text, from, to, signal) {
    const parts = this.parseLayout(text);
    // Đoạn quá dài được chia nhỏ
    const items = [];
    parts.filter(p => p.src).forEach(p => {
      p.items = this.split(p.src).map(src => ({ src }));
      items.push(...p.items);
    });
    // Gộp nhiều dòng vào một request để giảm số lần gọi (tránh bị Google giới hạn)
    const batches = [];
    let size = Infinity;
    items.forEach(it => {
      if (size + it.src.length + 1 > GOOGLE_CHUNK_SIZE) { batches.push([]); size = 0; }
      batches[batches.length - 1].push(it);
      size += it.src.length + 1;
    });
    for (const batch of batches) {
      const out = (await this.translateChunk(batch.map(it => it.src).join('\n'), from, to, signal)).trim().split('\n');
      if (out.length === batch.length) {
        batch.forEach((it, i) => { it.out = out[i].trim(); });
      } else {
        // Google làm lệch số dòng → dịch riêng từng đoạn để không vỡ layout
        for (const it of batch) {
          it.out = (await this.translateChunk(it.src, from, to, signal)).trim().replace(/\n+/g, ' ');
        }
      }
    }
    const result = parts.map(p => p.keep !== undefined ? p.keep
      : p.items.map(it => it.out).join(' ').replace(/\*\* *([^*\n]+?) *\*\*/g, '**$1**')).join('');
    return { text: result, truncated: false };
  },
};
