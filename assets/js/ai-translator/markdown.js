// ai-translator: Markdown preview and formatted paste
'use strict';

/* ================= Markdown: preview + paste giữ format ================= */
const Markdown = {
  /** Render Markdown thành HTML đã sanitize. Trả về false nếu thư viện CDN không tải được. */
  render(text, el) {
    if (!window.marked || !window.DOMPurify) return false;
    // Cấm ảnh và các thẻ tải tài nguyên ngoài: tránh rò rỉ nội dung qua URL
    el.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }), {
      FORBID_TAGS: ['img', 'picture', 'source', 'video', 'audio', 'style', 'form', 'svg', 'math'],
      FORBID_ATTR: ['style'],
    });
    el.querySelectorAll('a').forEach(a => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
    return true;
  },

  /**
   * Chuyển HTML trong clipboard (Word, Excel, web) sang Markdown.
   * Trả về '' nếu không có cấu trúc đáng giữ → dùng plain text như bình thường.
   */
  fromHtml(html) {
    if (!html || !window.TurndownService) return '';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.querySelector('table, ul, ol, h1, h2, h3, h4, h5, h6, blockquote')) return '';
    doc.querySelectorAll('style, script, meta, title, img').forEach(n => n.remove());
    doc.querySelectorAll('table').forEach(table => {
      // Ô nhiều dòng / chứa đoạn văn phải gộp thành một dòng, nếu không bảng Markdown bị vỡ
      table.querySelectorAll('td, th').forEach(c => {
        c.querySelectorAll('p, br, div, li').forEach(n => n.after(' ')); // tránh dính chữ
        c.textContent = c.textContent.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
      });
      // Bảng Excel không có <th>: dùng dòng đầu làm tiêu đề
      const first = table.rows[0];
      if (!first) return;
      [...first.cells].forEach(td => {
        if (td.tagName === 'TH') return;
        const th = doc.createElement('th');
        th.textContent = td.textContent;
        td.replaceWith(th);
      });
    });
    const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
    service.escape = (t) => t; // không thêm \ vào ID, snake_case, [..] của tài liệu
    if (window.turndownPluginGfm) service.use(turndownPluginGfm.gfm);
    return service.turndown(doc.body).replace(/^(\s*(?:-|\d+\.))[ \t]{2,}/gm, '$1 ').trim();
  },
};
