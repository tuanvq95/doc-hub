// ai-translator: startup (load last)
'use strict';

function init() {
  UIController.cacheElements();
  SettingsManager.load();
  HistoryManager.load();
  UIController.populateLangSelects();
  UIController.updateMethodUi();
  UIController.updateCharCount();
  UIController.renderHistory();
  UIController.updatePreviews();
  bindEvents();
  // Tự động focus vùng nhập văn bản
  UIController.els.sourceText.focus();
}

// Lỗi ngoài dự kiến cũng phải báo cho người dùng, không chỉ nằm trong Console
function reportUnexpected(err) {
  if (err && err.name === 'AbortError') return;
  if (UIController.els.toastWrap) UIController.toast('Đã xảy ra lỗi ngoài dự kiến: ' + ((err && err.message) || err), 'err');
}
window.addEventListener('error', (e) => reportUnexpected(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportUnexpected(e.reason));

document.addEventListener('DOMContentLoaded', init);
// Thư viện Markdown nạp async: vẽ lại chế độ xem MD khi đã tải xong
window.addEventListener('load', () => UIController.updatePreviews());
