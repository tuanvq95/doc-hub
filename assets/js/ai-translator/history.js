// ai-translator: translation history
'use strict';

/* ================= 8. Translation History Manager ================= */
const HistoryManager = {
  entries: [],

  load() {
    try {
      const raw = localStorage.getItem(LS_KEYS.history);
      this.entries = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(this.entries)) this.entries = [];
    } catch (e) {
      console.warn('Không đọc được lịch sử:', e);
      this.entries = [];
      UIController.toast('Không đọc được lịch sử dịch đã lưu (dữ liệu hỏng hoặc bị chặn).', 'err');
    }
  },

  add(record) {
    this.entries.unshift({
      id: Date.now() + '_' + Math.random().toString(36).slice(2, 8),
      time: Date.now(),
      source: truncate(record.source, HISTORY_TEXT_LIMIT),
      translated: truncate(record.translated, HISTORY_TEXT_LIMIT),
      from: record.from,
      to: record.to,
      method: record.method,
    });
    if (this.entries.length > MAX_HISTORY) this.entries.length = MAX_HISTORY;
    this.persist();
    UIController.renderHistory();
  },

  remove(id) {
    this.entries = this.entries.filter(e => e.id !== id);
    this.persist();
    UIController.renderHistory();
  },

  clearAll() {
    this.entries = [];
    this.persist();
    UIController.renderHistory();
  },

  persist() {
    try {
      localStorage.setItem(LS_KEYS.history, JSON.stringify(this.entries));
    } catch (e) {
      // LocalStorage đầy: giảm giới hạn xuống và thử lại một lần
      this.entries = this.entries.slice(0, 10);
      try {
        localStorage.setItem(LS_KEYS.history, JSON.stringify(this.entries));
        UIController.toast('LocalStorage đầy — lịch sử đã được rút gọn.', 'err');
      } catch (_) {
        UIController.toast('Không lưu được lịch sử (LocalStorage đầy hoặc bị chặn).', 'err');
      }
    }
  },
};
