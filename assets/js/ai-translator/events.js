// ai-translator: event bindings
'use strict';

function bindEvents() {
  const els = UIController.els;

  // Method toggle
  els.methodAiBtn.addEventListener('click', () => {
    State.method = 'ai'; UIController.updateMethodUi(); SettingsManager.save();
  });
  els.methodGoogleBtn.addEventListener('click', () => {
    State.method = 'google'; UIController.updateMethodUi(); SettingsManager.save();
  });
  els.fallbackCheckbox.addEventListener('change', () => {
    State.fallbackEnabled = els.fallbackCheckbox.checked; SettingsManager.save();
  });
  els.setupWarningBtn.addEventListener('click', () => openSettings('api'));

  // Language controls
  els.sourceLang.addEventListener('change', () => {
    State.from = els.sourceLang.value; UIController.updateLangLabels(); SettingsManager.save();
  });
  els.targetLang.addEventListener('change', () => {
    State.to = els.targetLang.value; UIController.updateLangLabels(); SettingsManager.save();
  });
  els.swapBtn.addEventListener('click', () => Translator.swapLanguages());

  // Translate / cancel
  els.translateBtn.addEventListener('click', () => { Translator.current = Translator.run(); });
  els.cancelBtn.addEventListener('click', () => Translator.cancel());

  // Source panel
  els.sourceText.addEventListener('input', (e) => {
    UIController.updateCharCount();
    if (e.inputType === 'insertFromPaste') Translator.autoRun();
  });
  // Dán nội dung có định dạng (Word, Excel, web) → Markdown
  els.sourceText.addEventListener('paste', (e) => {
    const data = e.clipboardData;
    // Code copy từ VS Code: giữ nguyên plain text
    if (!data || data.types.includes('vscode-editor-data')) return;
    const html = data.getData('text/html');
    if (!window.TurndownService && /<(table|ul|ol|h[1-6]|blockquote)\b/i.test(html)) {
      UIController.toast('Chưa tải được thư viện giữ định dạng — nội dung được dán dạng văn bản thường.', 'err');
    }
    const md = Markdown.fromHtml(html);
    if (!md) return;
    e.preventDefault();
    // execCommand giữ được Ctrl+Z
    if (!document.execCommand('insertText', false, md)) {
      els.sourceText.setRangeText(md, els.sourceText.selectionStart, els.sourceText.selectionEnd, 'end');
    }
    UIController.updateCharCount();
    Translator.autoRun();
  });
  els.sourcePreview.addEventListener('click', (e) => {
    if (e.target.closest('a') || String(getSelection())) return; // vẫn cho mở link / bôi đen
    State.mdSource = false;
    UIController.updatePreviews();
    els.sourceText.focus();
  });
  els.sourceMdBtn.addEventListener('click', () => UIController.toggleMarkdown('mdSource'));
  els.targetMdBtn.addEventListener('click', () => UIController.toggleMarkdown('mdTarget'));
  els.clearSourceBtn.addEventListener('click', () => UIController.clearSource());

  // Target panel
  els.expandBtn.addEventListener('click', () => UIController.openViewer());
  els.viewerCloseBtn.addEventListener('click', () => UIController.closeViewer());
  els.viewerMdBtn.addEventListener('click', () => UIController.toggleMarkdown('mdTarget'));
  els.viewerOverlay.addEventListener('click', (e) => {
    if (e.target === els.viewerOverlay) UIController.closeViewer();
  });
  els.clearTargetBtn.addEventListener('click', () => UIController.clearTarget());

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Đang mở viewer: Esc để đóng, vẫn cho copy kết quả, không chạy phím tắt dịch
    if (els.viewerOverlay.classList.contains('show')) {
      if (e.key === 'Escape') UIController.closeViewer();
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        UIController.copyResult();
      }
      return;
    }
    if (isSettingsOpen()) {
      if (e.key === 'Escape') closeSettings();
      return; // không chạy phím tắt dịch phía sau modal
    }
    // Ctrl+Enter: dịch
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (State.isTranslating) Translator.run(); // chỉ hiện thông báo đang dịch
      else Translator.current = Translator.run();
    }
    // Ctrl+Shift+C: copy kết quả
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'C' || e.key === 'c')) {
      e.preventDefault();
      UIController.copyResult();
    }
  });

  // History
  els.historyHead.addEventListener('click', () => {
    const open = els.historyBody.classList.toggle('show');
    els.historyToggleIcon.textContent = open ? '▲' : '▼';
  });
  els.clearHistoryBtn.addEventListener('click', () => {
    if (HistoryManager.entries.length && confirm('Xóa toàn bộ lịch sử dịch?')) {
      HistoryManager.clearAll();
      UIController.toast('Đã xóa toàn bộ lịch sử.', 'ok');
    }
  });
  els.historyList.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const item = btn.closest('.history-item');
    const id = item && item.dataset.id;
    const entry = HistoryManager.entries.find(x => x.id === id);
    if (!entry) return;
    const act = btn.dataset.act;
    if (act === 'restore') {
      UIController.setSourceText(entry.source);
      UIController.setTargetText(entry.translated);
      UIController.els.sourceLang.value = entry.from;
      UIController.els.targetLang.value = entry.to;
      State.from = entry.from; State.to = entry.to;
      UIController.updateLangLabels();
      UIController.hideError();
      SettingsManager.save();
      const cut = [entry.source, entry.translated].some(t => t.length > HISTORY_TEXT_LIMIT);
      UIController.toast(cut ? 'Đã tải lại — lưu ý: nội dung quá dài nên lịch sử chỉ lưu một phần.' : 'Đã tải lại nội dung từ lịch sử.', cut ? 'info' : 'ok', cut ? 4500 : 2000);
    } else if (act === 'copy-src') {
      try { await navigator.clipboard.writeText(entry.source); UIController.toast('Đã sao chép bản gốc.', 'ok', 1800); }
      catch (_) { UIController.toast('Không sao chép được.', 'err'); }
    } else if (act === 'copy-trg') {
      try { await navigator.clipboard.writeText(entry.translated); UIController.toast('Đã sao chép bản dịch.', 'ok', 1800); }
      catch (_) { UIController.toast('Không sao chép được.', 'err'); }
    } else if (act === 'delete') {
      HistoryManager.remove(id);
    }
  });

  // Cấu hình AI sửa trong panel Cài đặt (trang này, tab khác, hoặc khi bấm Back)
  window.addEventListener('ai-settings-changed', () => SettingsManager.refresh());
  window.addEventListener('ai-connection-tested', (e) => {
    State.apiHealth = e.detail.ok ? 'ok' : 'error';
    UIController.updateMethodUi();
  });
  window.addEventListener('storage', (e) => { if (e.key === AI_SETTINGS_KEY) SettingsManager.refresh(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) SettingsManager.refresh(); });
}
