// doc-viewer: Markdown rendering and heading ids

// ═══════════════════════════════════════════
// marked.js setup
// ═══════════════════════════════════════════
// Note: marked v13+ removed headerIds/mangle — heading ids are assigned
// manually in ensureHeadingIds() instead.
marked.setOptions({
  gfm: true,
  breaks: false,
  highlight: function(code, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try { return hljs.highlight(code, { language: lang }).value; } catch (e) {}
    }
    return hljs.highlightAuto(code).value;
  }
});

// ═══════════════════════════════════════════
// Render markdown with code headers
// ═══════════════════════════════════════════
function renderMarkdown(md) {
  const html = marked.parse(md);

  // Wrap <pre> blocks with language label + copy button.
  // Matches BOTH language-tagged and plain (no-language) code blocks so
  // every code block gets the same .code-block panel treatment.
  const wrapped = html.replace(/<pre><code(?: class="language-(\w+)")?>([\s\S]*?)<\/code><\/pre>/g, function(match, lang, code) {
    const langLabel = lang ? lang.charAt(0).toUpperCase() + lang.slice(1) : 'Code';
    const langClass = lang ? ' class="language-' + lang + '"' : '';
    return `
      <div class="code-block">
        <div class="code-header">
          <span>${langLabel}</span>
          <button class="copy-btn" data-code="${encodeURIComponent(code)}" title="Copy">Copy</button>
        </div>
        <pre><code${langClass}>${code}</code></pre>
      </div>
    `.trim();
  });
  // Sanitize last: rewriting already-sanitized HTML could re-open an injection.
  return DOMPurify.sanitize(wrapped);
}

// ═══════════════════════════════════════════
// Heading IDs — marked v13+ no longer generates them.
// GitHub-style slugs, so in-document links like [x](#cài-đặt) resolve.
// ═══════════════════════════════════════════
function slugify(text) {
  return text
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')   // \p{M} keeps combining marks
    .replace(/\s/g, '-');
}

function ensureHeadingIds() {
  const mdBody = readerBody.querySelector('.md-body');
  if (!mdBody) return;

  mdBody.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
    if (h.id) return;
    const base = slugify(h.textContent) || 'heading';
    let id = base, n = 1;
    // Also avoids clashing with the page's own element ids
    while (document.getElementById(id)) id = base + '-' + n++;
    h.id = id;
  });
}

// Scroll to a heading of the current document; false if there is no such id
function scrollToSection(id) {
  const el = document.getElementById(id);
  if (!el || !el.closest('.md-body')) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.style.transition = 'box-shadow 0.3s';
  el.style.boxShadow = '0 0 0 3px var(--accent-glow)';
  setTimeout(() => { el.style.boxShadow = ''; }, 1500);
  return true;
}

function hashId() {
  const raw = window.location.hash.slice(1);
  try { return decodeURIComponent(raw); } catch (e) { return raw; }
}

// Keeps ?file= in the URL, so a copied section link reopens the same document
function setSectionUrl(id) {
  const file = encodeURIComponent(currentFile).replace(/%2F/g, '/');
  history.replaceState(null, '', '?file=' + file + '#' + encodeURIComponent(id));
}

// ═══════════════════════════════════════════
// Post-process rendered markdown DOM
// (heading anchors, table wrappers — reading UX)
// ═══════════════════════════════════════════
function enhanceMarkdown() {
  const mdBody = readerBody.querySelector('.md-body');
  if (!mdBody) return;

  // Heading anchor links (hover to reveal, click to jump & copy link)
  mdBody.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]').forEach((h) => {
    const a = document.createElement('a');
    a.className = 'heading-anchor';
    a.href = '#' + h.id;
    a.textContent = '#';
    a.setAttribute('aria-label', 'Liên kết đến mục này');
    a.title = 'Sao chép liên kết mục';
    a.addEventListener('click', function(e) {
      e.preventDefault();
      scrollToSection(h.id);
      setSectionUrl(h.id);
      if (navigator.clipboard) {
        navigator.clipboard.writeText(location.href).catch(() => {});
      }
    });
    h.appendChild(a);
  });

  // In-document links ([x](#section)): handle here so the router never sees them
  mdBody.querySelectorAll('a[href^="#"]:not(.heading-anchor)').forEach((a) => {
    a.addEventListener('click', (e) => {
      let id = a.getAttribute('href').slice(1);
      try { id = decodeURIComponent(id); } catch (err) { /* keep raw */ }
      if (scrollToSection(id) || scrollToSection(id.toLowerCase())) {
        e.preventDefault();
        setSectionUrl((document.getElementById(id) ? id : id.toLowerCase()));
      }
    });
  });

  // Wrap tables for horizontal scroll on narrow screens
  mdBody.querySelectorAll('table').forEach((table) => {
    if (table.parentElement && table.parentElement.classList.contains('table-wrapper')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'table-wrapper';
    table.parentNode.insertBefore(wrapper, table);
    wrapper.appendChild(table);
  });
}
