// ai-translator: translation orchestrator
'use strict';

/* ================= Translation Orchestrator ================= */
const Translator = {
  current: Promise.resolve(), // request đang chạy
  autoSeq: 0,

  /** Tự dịch sau khi paste: hủy request cũ (nếu có), chỉ lần paste mới nhất được dịch */
  async autoRun() {
    const seq = ++this.autoSeq;
    if (State.isTranslating) {
      this.cancel();
      await this.current;
    }
    if (seq !== this.autoSeq) return;
    this.current = this.run();
  },

  async run() {
    // Tránh gửi nhiều request trùng lặp
    if (State.isTranslating) {
      UIController.toast('Đang có yêu cầu dịch khác — vui lòng chờ hoặc hủy.', 'info');
      return;
    }
    const text = UIController.els.sourceText.value;
    if (!text.trim()) {
      UIController.toast('Nhập văn bản cần dịch trước.', 'info');
      UIController.els.sourceText.focus();
      return;
    }
    const from = UIController.els.sourceLang.value;
    const to = UIController.els.targetLang.value;
    if (from === to && from !== 'auto') {
      UIController.toast('Ngôn ngữ nguồn và đích đang giống nhau.', 'info');
      return;
    }
    // Kiểm tra cấu hình khi dùng AI
    if (State.method === 'ai' && !SettingsManager.isAiConfigured()) {
      UIController.showError('AI chưa được cấu hình đầy đủ (cần API Base URL, API Key, Model). Mở Cài đặt để cấu hình.');
      UIController.toast('Chưa dịch được: AI chưa cấu hình.', 'err');
      return;
    }

    UIController.hideError();
    UIController.showLoading(true);
    State.abortController = new AbortController();

    const signal = State.abortController.signal;
    const method = State.method;
    const doTranslate = (m) => (m === 'ai' ? AiAdapter : GoogleAdapter).translate(text, from, to, signal);

    try {
      let output;
      let usedMethod = method;
      let aiError = '';
      try {
        output = await doTranslate(method);
        if (method === 'ai') State.apiHealth = 'ok';
      } catch (err) {
        if (method === 'ai' && !signal.aborted) State.apiHealth = 'error';
        // Fallback chỉ khi người dùng đã bật, và luôn thông báo rõ
        if (method !== 'ai' || !State.fallbackEnabled || signal.aborted) throw err;
        aiError = friendlyError(err);
        UIController.showError(aiError + '\n\n⏳ Đang thử lại bằng Google Dịch...', '⚠️ Dịch bằng AI thất bại');
        try {
          output = await doTranslate('google');
        } catch (gErr) {
          if (gErr.name === 'AbortError') throw gErr;
          throw new AppError('AI: ' + aiError + '\n\nGoogle dự phòng: ' + friendlyError(gErr), 'fallback');
        }
        usedMethod = 'google';
      }
      UIController.hideError();
      UIController.setTargetText(output.text);
      HistoryManager.add({ source: text, translated: output.text, from, to, method: usedMethod });
      if (aiError) {
        UIController.showError(aiError + '\n\n✅ Kết quả bên trên được dịch bằng Google Dịch (dự phòng).', '⚠️ Dịch bằng AI thất bại');
      } else if (output.truncated) {
        UIController.showError('Model dừng vì chạm giới hạn Max Tokens. Hãy tăng Max Tokens hoặc chia nhỏ văn bản rồi dịch lại.', '⚠️ Bản dịch BỊ CẮT, chưa đầy đủ');
      }
      if (aiError) UIController.toast('AI lỗi — đã dùng Google Dịch dự phòng.', 'err');
      else if (output.truncated) UIController.toast('Bản dịch bị cắt, chưa đầy đủ.', 'err');
      else UIController.toast('Dịch xong.', 'ok', 1800);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        UIController.hideError();
        UIController.toast('Đã hủy yêu cầu dịch.', 'info');
      } else {
        UIController.showError(friendlyError(err));
        UIController.toast('Dịch thất bại — xem chi tiết ở khung Bản dịch.', 'err');
      }
      // Không làm mất nội dung người dùng: giữ nguyên source & kết quả cũ
    } finally {
      UIController.showLoading(false);
      State.abortController = null;
      UIController.updateMethodUi();
    }
  },

  cancel() {
    if (State.abortController) State.abortController.abort();
  },

  swapLanguages() {
    const from = UIController.els.sourceLang.value;
    const to = UIController.els.targetLang.value;
    if (from === 'auto') {
      UIController.toast('Không thể đảo khi nguồn là Tự động nhận diện.', 'info');
      return;
    }
    UIController.els.sourceLang.value = to;
    UIController.els.targetLang.value = from;
    State.from = to; State.to = from;
    UIController.updateLangLabels();
    SettingsManager.save();
  },
};
