// "AI API" and "Prompt" tabs of the settings drawer. Needs config.js + client.js.
// Emits on window:
//   ai-settings-changed    after the configuration is saved or deleted
//   ai-connection-tested   { ok } after testing the *saved* connection
'use strict';

const AiSettings = {
  els: {},

  template() {
    return `
  <div class="settings-pane ai-pane" data-pane="api" role="tabpanel">
    <div class="ai-row">
      <div class="ai-field">
        <label for="cfgProviderName">Tên nhà cung cấp</label>
        <input type="text" id="cfgProviderName" placeholder="VD: Fujinet Gateway">
      </div>
      <div class="ai-field">
        <label for="cfgModel">Model</label>
        <input type="text" id="cfgModel" class="ai-mono" placeholder="VD: coder-high">
      </div>
    </div>
    <div class="ai-field">
      <label for="cfgBaseUrl">API Base URL</label>
      <input type="url" id="cfgBaseUrl" class="ai-mono" placeholder="https://models-gateway.fujinet.net/v1">
      <span class="ai-hint">Endpoint sẽ là {Base URL}/chat/completions — dấu / dư thừa được tự chuẩn hóa</span>
    </div>
    <div class="ai-field">
      <label for="cfgApiKey">API Key</label>
      <div class="ai-key">
        <input type="password" id="cfgApiKey" class="ai-mono" placeholder="sk-xxxxxxxx" autocomplete="off">
        <button type="button" class="ai-btn" id="toggleKeyBtn" title="Hiện/Ẩn API Key" aria-label="Hiện/Ẩn API Key">👁</button>
      </div>
    </div>
    <div class="ai-row">
      <div class="ai-field">
        <label for="cfgTemperature">Temperature</label>
        <input type="number" id="cfgTemperature" min="0" max="2" step="0.1" placeholder="0.3">
        <span class="ai-hint">0–2, càng cao càng sáng tạo</span>
      </div>
      <div class="ai-field">
        <label for="cfgMaxTokens">Max Tokens</label>
        <input type="number" id="cfgMaxTokens" min="1" step="1" placeholder="524288">
      </div>
    </div>
    <div class="ai-field">
      <label for="cfgTimeout">Thời gian chờ tối đa (giây)</label>
      <input type="number" id="cfgTimeout" min="5" max="600" step="5" placeholder="120">
    </div>
    <div class="ai-note">🔒 API Key được lưu trong LocalStorage của trình duyệt này, không gửi lên server doc-hub. Không dùng trên máy dùng chung.</div>
  </div>

  <div class="settings-pane ai-pane" data-pane="prompt" role="tabpanel">
    <div class="ai-field">
      <label for="cfgSystemPrompt">System Prompt</label>
      <textarea id="cfgSystemPrompt" rows="14"></textarea>
    </div>
    <div class="ai-field">
      <label for="cfgUserPrompt">User Prompt — biến <code>$text</code>, <code>$from</code>, <code>$to</code></label>
      <textarea id="cfgUserPrompt" rows="6" class="ai-mono"></textarea>
      <span class="ai-hint">$text: nội dung cần dịch · $from: ngôn ngữ nguồn · $to: ngôn ngữ đích. Tự thay thế trước khi gửi request.</span>
    </div>
    <div><button type="button" class="ai-btn" id="restorePromptsBtn">↺ Khôi phục prompt mặc định</button></div>
  </div>

  <div class="ai-foot">
    <div class="ai-msg" id="apiTestMsg" role="status" hidden></div>
    <div class="ai-foot-actions">
      <button type="button" class="ai-btn danger" id="deleteConfigBtn">🗑 Xóa cấu hình</button>
      <button type="button" class="ai-btn" id="testConnBtn">🔌 Kiểm tra kết nối</button>
      <button type="button" class="ai-btn primary" id="saveConfigBtn">💾 Lưu cấu hình</button>
    </div>
  </div>`;
  },

  mount(panel) {
    panel.insertAdjacentHTML('beforeend', this.template());
    ['cfgProviderName', 'cfgModel', 'cfgBaseUrl', 'cfgApiKey', 'cfgTemperature', 'cfgMaxTokens', 'cfgTimeout',
      'cfgSystemPrompt', 'cfgUserPrompt', 'toggleKeyBtn', 'restorePromptsBtn', 'apiTestMsg',
      'deleteConfigBtn', 'saveConfigBtn', 'testConnBtn'].forEach((id) => { this.els[id] = document.getElementById(id); });
    this.els.toggleKeyBtn.addEventListener('click', () => this.showKey(this.els.cfgApiKey.type === 'password'));
    this.els.saveConfigBtn.addEventListener('click', () => this.save());
    this.els.deleteConfigBtn.addEventListener('click', () => this.remove());
    this.els.testConnBtn.addEventListener('click', () => this.test());
    this.els.restorePromptsBtn.addEventListener('click', () => this.restorePrompts());
  },

  showKey(show) {
    this.els.cfgApiKey.type = show ? 'text' : 'password';
    this.els.toggleKeyBtn.textContent = show ? '🙈' : '👁';
  },

  /** Đổ cấu hình đã lưu vào form */
  fill() {
    const s = AiStore.settings();
    const e = this.els;
    e.cfgProviderName.value = s.providerName || '';
    e.cfgBaseUrl.value = s.baseUrl || '';
    e.cfgApiKey.value = s.apiKey || '';
    this.showKey(false);
    e.cfgModel.value = s.model || '';
    e.cfgTemperature.value = s.temperature;
    e.cfgMaxTokens.value = s.maxTokens;
    e.cfgTimeout.value = s.timeout;
    e.cfgSystemPrompt.value = s.systemPrompt;
    e.cfgUserPrompt.value = s.userPrompt;
    this.message('');
  },

  /** Đọc các trường trong form (chưa lưu) */
  collect() {
    const e = this.els;
    const temperature = parseFloat(e.cfgTemperature.value);
    return {
      providerName: e.cfgProviderName.value.trim(),
      baseUrl: e.cfgBaseUrl.value,
      apiKey: e.cfgApiKey.value,
      model: e.cfgModel.value,
      temperature: Number.isFinite(temperature) ? temperature : 0.3,
      maxTokens: parseInt(e.cfgMaxTokens.value, 10) || DEFAULT_MAX_TOKENS,
      timeout: parseInt(e.cfgTimeout.value, 10) || 120,
      systemPrompt: e.cfgSystemPrompt.value,
      userPrompt: e.cfgUserPrompt.value,
    };
  },

  validate(f) {
    if (!normalizeBaseUrl(f.baseUrl)) return 'Nhập API Base URL.';
    if (!/^https?:\/\//i.test(normalizeBaseUrl(f.baseUrl))) return 'API Base URL phải bắt đầu bằng http:// hoặc https://';
    if (!(f.apiKey || '').trim()) return 'Nhập API Key.';
    if (!(f.model || '').trim()) return 'Nhập Model.';
    if (!/\$text\b/.test(f.systemPrompt + f.userPrompt)) return 'Prompt phải chứa biến $text, nếu không nội dung cần dịch sẽ không được gửi đi.';
    return null;
  },

  message(text, ok) {
    const el = this.els.apiTestMsg;
    el.textContent = text;
    el.classList.toggle('err', !ok);
    el.hidden = !text;
  },

  changed() {
    window.dispatchEvent(new CustomEvent('ai-settings-changed'));
  },

  save() {
    const f = this.collect();
    const err = this.validate(f);
    if (err) return this.message('❌ ' + err, false);
    f.baseUrl = normalizeBaseUrl(f.baseUrl);
    const saved = AiStore.update({ settings: f });
    this.changed();
    if (!saved) {
      return this.message('❌ Không ghi được LocalStorage (bộ nhớ đầy hoặc bị chặn). Cấu hình chỉ có hiệu lực đến khi đóng trang.', false);
    }
    this.message('✅ Đã lưu cấu hình. (' + (f.providerName || f.model) + ')', true);
  },

  /** Xóa cấu hình kết nối, giữ nguyên prompt */
  remove() {
    if (!confirm('Xóa API Key và đưa Base URL, Model về mặc định?\nCác prompt sẽ được giữ nguyên.')) return;
    const settings = Object.assign(AiStore.settings(), DEFAULT_CONNECTION, { apiKey: '' });
    const removed = AiStore.update({ settings });
    this.fill();
    this.changed();
    this.message(removed ? 'Đã xóa cấu hình AI.' : '❌ Không ghi được LocalStorage — API Key cũ có thể vẫn còn lưu trong trình duyệt.', false);
  },

  /** Test bằng giá trị trong form (chưa lưu cũng test được) */
  async test() {
    const cfg = this.collect();
    const err = this.validate(cfg);
    if (err) return this.message('❌ ' + err, false);
    // Chỉ báo cho trang dịch nếu đang test đúng cấu hình đã lưu
    const stored = AiStore.settings();
    const isSaved = normalizeBaseUrl(cfg.baseUrl) === stored.baseUrl
      && cfg.apiKey === stored.apiKey && cfg.model === stored.model;
    const report = (ok) => {
      if (isSaved) window.dispatchEvent(new CustomEvent('ai-connection-tested', { detail: { ok } }));
    };
    this.message('⏳ Đang test kết nối…', true);
    this.els.testConnBtn.disabled = true;
    try {
      await AiApi.test(cfg);
      report(true);
      this.message('✅ Kết nối thành công với model "' + cfg.model.trim() + '".' + (isSaved ? '' : ' Nhớ bấm Lưu cấu hình.'), true);
    } catch (e) {
      report(false);
      this.message('❌ ' + friendlyError(e), false);
    } finally {
      this.els.testConnBtn.disabled = false;
    }
  },

  restorePrompts() {
    const e = this.els;
    if (e.cfgSystemPrompt.value.trim() !== DEFAULT_SYSTEM_PROMPT.trim()
      || e.cfgUserPrompt.value.trim() !== DEFAULT_USER_PROMPT.trim()) {
      if (!confirm('Khôi phục System Prompt và User Prompt về mặc định?')) return;
    }
    e.cfgSystemPrompt.value = DEFAULT_SYSTEM_PROMPT;
    e.cfgUserPrompt.value = DEFAULT_USER_PROMPT;
    this.message('Đã khôi phục prompt mặc định (nhớ bấm Lưu cấu hình).', true);
  },
};

AiSettings.mount(document.getElementById('settingsPanel'));
