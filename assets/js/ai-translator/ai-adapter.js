// ai-translator: prompt template and AI translation
'use strict';

/* ================= 5. Prompt Template Engine ================= */
const PromptEngine = {
  /**
   * Thay thế biến $text, $from, $to trong template.
   * Dùng hàm thay thể để tránh hiểu nhầm $& / $1 trong String.replace.
   */
  render(template, vars) {
    return String(template).replace(/\$(text|from|to)\b/g, (m, key) => {
      return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : m;
    });
  },
};

/* ================= Dịch bằng AI ================= */
const AiAdapter = {
  /** Trả về Promise<{ text, truncated }> */
  async translate(text, from, to, signal) {
    const s = State.settings;
    const vars = {
      text,
      from: from === 'auto' ? 'auto-detect (infer from the text)' : langName(from),
      to: langName(to),
    };
    const choice = await AiApi.request(s, {
      messages: [
        { role: 'system', content: PromptEngine.render(s.systemPrompt, vars) },
        { role: 'user', content: PromptEngine.render(s.userPrompt, vars) },
      ],
      temperature: Number(s.temperature),
      max_tokens: Number(s.maxTokens),
    }, signal);

    const content = choice.message && choice.message.content;
    const truncated = choice.finish_reason === 'length';
    if (typeof content !== 'string' || !content.trim()) {
      throw new AppError(
        'API không trả về nội dung dịch (choices[0].message.content rỗng).' +
        (truncated ? ' Đã chạm giới hạn Max Tokens — hãy tăng Max Tokens.' : ' Kiểm tra lại model.'),
        'invalid-response'
      );
    }
    const quoted = !text.trim().startsWith('"""') && content.trim().match(/^"""\n?([\s\S]*?)\n?"""$/);
    return { text: quoted ? quoted[1] : content, truncated };
  },
};
