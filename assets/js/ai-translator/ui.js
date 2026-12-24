// ai-translator: UI controller
'use strict';

/* ================= 10. UI Controller ================= */
const UIController = {
  els: {},

  cacheElements() {
    const ids = [
      'methodBadge', 'methodBadgeText', 'apiStatusBadge', 'apiStatusText',
      'methodAiBtn', 'methodGoogleBtn', 'fallbackWrap', 'fallbackCheckbox',
      'setupWarning', 'setupWarningBtn',
      'sourceLang', 'targetLang', 'swapBtn', 'translateBtn', 'cancelBtn',
      'sourceText', 'clearSourceBtn', 'charCount', 'sourceLangLabel',
      'targetText', 'expandBtn', 'viewerOverlay', 'viewerCloseBtn', 'viewerMdBtn', 'viewerText', 'viewerPreview', 'clearTargetBtn', 'outputLoading', 'outputError',
      'targetInfo', 'targetLangLabel', 'promptHint',
      'sourceMdBtn', 'targetMdBtn', 'sourcePreview', 'targetPreview',
      'historyHead', 'historyBody', 'historyList', 'historyCount', 'historyEmpty',
      'clearHistoryBtn', 'historyToggleIcon',
      'toastWrap',
    ];
    ids.forEach(id => { this.els[id] = $(id); });
  },

  toast(message, type = 'info', duration = type === 'err' ? 7000 : 3500) {
    const t = document.createElement('div');
    t.className = 'toast ' + (type === 'ok' ? 'ok' : type === 'err' ? 'err' : '');
    t.textContent = message;
    this.els.toastWrap.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; }, duration - 300);
    setTimeout(() => t.remove(), duration);
  },

  /* ---------- Language selects ---------- */
  populateLangSelects() {
    const opts = LANGUAGES.map(l => `<option value="${l.code}">${escapeHtml(l.label)}</option>`).join('');
    this.els.sourceLang.innerHTML = opts;
    // Target không có "Auto Detect"
    this.els.targetLang.innerHTML = LANGUAGES.filter(l => l.code !== 'auto')
      .map(l => `<option value="${l.code}">${escapeHtml(l.label)}</option>`).join('');
    this.els.sourceLang.value = State.from;
    this.els.targetLang.value = State.to;
    this.updateLangLabels();
  },
  updateLangLabels() {
    this.els.sourceLangLabel.textContent = uiLang(State.from);
    this.els.targetLangLabel.textContent = uiLang(State.to);
    this.updatePromptHint();
  },
  updatePromptHint() {
    const mismatch = State.method === 'ai' && State.to !== 'vi'
      && State.settings.systemPrompt === DEFAULT_SYSTEM_PROMPT;
    this.els.promptHint.classList.toggle('show', mismatch);
  },

  /* ---------- Method ---------- */
  updateMethodUi() {
    const isAi = State.method === 'ai';
    this.els.methodAiBtn.classList.toggle('active', isAi);
    this.els.methodGoogleBtn.classList.toggle('active', !isAi);
    this.els.methodBadgeText.textContent = isAi ? 'Dịch bằng AI' : 'Google Dịch';
    this.els.fallbackWrap.style.display = isAi ? '' : 'none';
    this.els.fallbackCheckbox.checked = State.fallbackEnabled;
    // Cảnh báo khi chọn AI nhưng chưa cấu hình
    const needConfig = isAi && !SettingsManager.isAiConfigured();
    this.els.setupWarning.classList.toggle('show', needConfig);
    // Badge trạng thái API
    this.els.apiStatusBadge.style.display = isAi ? '' : 'none';
    const s = State.settings;
    const name = s.providerName || s.model;
    let cls = 'badge badge-warning';
    let label = 'API chưa cấu hình';
    if (SettingsManager.isAiConfigured()) {
      if (State.apiHealth === 'ok') { cls = 'badge badge-success'; label = 'API đã kết nối: ' + name; }
      else if (State.apiHealth === 'error') { label = 'API lỗi: ' + name; }
      else { cls = 'badge'; label = 'API đã cấu hình: ' + name; }
    }
    this.els.apiStatusBadge.className = cls;
    this.els.apiStatusText.textContent = label;
    this.updatePromptHint();
  },

  /* ---------- Source panel ---------- */
  updateCharCount() {
    const n = this.els.sourceText.value.length;
    this.els.charCount.textContent = n.toLocaleString('vi-VN') + ' ký tự';
  },
  setSourceText(text) {
    this.els.sourceText.value = text;
    this.updateCharCount();
    this.updatePreviews();
  },

  /* ---------- Viewer ---------- */
  openViewer() {
    if (this.els.targetText.classList.contains('placeholder')) {
      this.toast('Chưa có bản dịch để xem.', 'info');
      return;
    }
    this.els.viewerOverlay.classList.add('show');
    this.updatePreviews();
    this.els.viewerCloseBtn.focus();
  },
  closeViewer() {
    this.els.viewerOverlay.classList.remove('show');
    this.els.expandBtn.focus();
  },

  /* ---------- Markdown view ---------- */
  updatePreviews() {
    const target = this.els.targetText.classList.contains('placeholder') ? '' : this.els.targetText.textContent;
    [
      ['mdSource', 'sourceMdBtn', 'sourcePreview', this.els.sourceText.value],
      ['mdTarget', 'targetMdBtn', 'targetPreview', target],
      ['mdTarget', 'viewerMdBtn', 'viewerPreview', target],
    ].forEach(([key, btn, view, text]) => {
      if (view === 'viewerPreview') this.els.viewerText.textContent = text;
      if (key === 'mdSource' && !text) State.mdSource = false;
      const on = State[key] && Markdown.render(text, this.els[view]);
      this.els[view].parentElement.classList.toggle('md-on', !!on);
      this.els[btn].classList.toggle('active', !!on);
      this.els[btn].setAttribute('aria-pressed', String(!!on));
    });
  },
  toggleMarkdown(key) {
    if (!window.marked || !window.DOMPurify) {
      this.toast('Không tải được thư viện Markdown (cần truy cập cdnjs.cloudflare.com).', 'err');
      return;
    }
    if (key === 'mdSource' && !this.els.sourceText.value) {
      this.toast('Chưa có nội dung để xem Markdown.', 'info');
      this.els.sourceText.focus();
      return;
    }
    State[key] = !State[key];
    this.updatePreviews();
    SettingsManager.save();
  },
  clearSource() {
    this.setSourceText('');
    this.els.sourceText.focus();
  },
  /* ---------- Target panel ---------- */
  setTargetText(text) {
    this.els.targetText.textContent = text;
    this.els.targetText.classList.toggle('placeholder', !text);
    this.els.targetInfo.textContent = text ? text.length.toLocaleString('vi-VN') + ' ký tự' : '';
    this.updatePreviews();
  },
  clearTarget() {
    this.setTargetText('');
    this.els.targetText.textContent = 'Bản dịch sẽ hiển thị tại đây…';
    this.els.targetText.classList.add('placeholder');
    this.hideError();
  },
  showLoading(show) {
    this.els.outputLoading.classList.toggle('show', show);
    this.els.translateBtn.disabled = show;
    this.els.cancelBtn.style.display = show ? '' : 'none';
    State.isTranslating = show;
  },
  showError(message, title) {
    this.els.outputError.textContent = '';
    this.els.outputError.classList.toggle('notice', !!title);
    const strong = document.createElement('strong');
    strong.textContent = title || '❌ Dịch thất bại';
    this.els.outputError.appendChild(strong);
    this.els.outputError.appendChild(document.createTextNode(message));
    this.els.outputError.classList.add('show');
    this.els.outputError.scrollIntoView({ block: 'nearest' });
  },
  hideError() {
    this.els.outputError.classList.remove('show');
  },
  async copyResult() {
    const text = this.els.targetText.textContent;
    if (!text || this.els.targetText.classList.contains('placeholder')) {
      this.toast('Chưa có bản dịch để sao chép.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      this.toast('Đã sao chép bản dịch.', 'ok', 2000);
    } catch (_) {
      // Fallback cho trình duyệt cũ / context không an toàn
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (e2) { console.warn(e2); }
      if (copied) this.toast('Đã sao chép bản dịch.', 'ok', 2000);
      else this.toast('Không sao chép được. Hãy bôi đen bản dịch rồi nhấn Ctrl+C.', 'err');
      ta.remove();
    }
  },

  /* ---------- History ---------- */
  renderHistory() {
    const list = this.els.historyList;
    this.els.historyCount.textContent = HistoryManager.entries.length;
    this.els.historyEmpty.style.display = HistoryManager.entries.length ? 'none' : '';
    list.innerHTML = HistoryManager.entries.map(e => `
      <div class="history-item" data-id="${e.id}">
        <div class="history-meta">
          <span>${formatDate(e.time)}</span>
          <span class="tag">${escapeHtml(uiLang(e.from))} → ${escapeHtml(uiLang(e.to))}</span>
          <span class="tag">${e.method === 'ai' ? '🤖 AI' : '🌐 Google'}</span>
        </div>
        <div class="history-texts">
          <div><div class="lbl">Nguồn</div><p>${escapeHtml(truncate(e.source, 300))}</p></div>
          <div><div class="lbl">Bản dịch</div><p>${escapeHtml(truncate(e.translated, 300))}</p></div>
        </div>
        <div class="history-actions">
          <button class="btn btn-sm" data-act="restore">↺ Tải lại nội dung</button>
          <button class="btn btn-sm" data-act="copy-src">Sao chép bản gốc</button>
          <button class="btn btn-sm" data-act="copy-trg">Sao chép bản dịch</button>
          <button class="btn btn-sm btn-danger-ghost" data-act="delete">🗑 Xóa</button>
        </div>
      </div>`).join('');
  },
};
