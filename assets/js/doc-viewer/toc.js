// doc-viewer: Table of contents

// ═══════════════════════════════════════════
// TOC (Table of Contents)
// ═══════════════════════════════════════════
// Build TOC from the rendered DOM. Must run before enhanceMarkdown(),
// which appends a "#" anchor inside each heading.
function buildTOC() {
  const headings = [];
  readerBody.querySelectorAll('.md-body :is(h1, h2, h3, h4, h5, h6)').forEach((h) => {
    headings.push({ level: Number(h.tagName.charAt(1)), text: h.textContent.trim(), id: h.id });
  });
  return headings;
}

function renderTOC(headings) {
  const tocBody = document.getElementById('tocBody');
  if (headings.length === 0) {
    tocBody.innerHTML = '<div class="toc-empty">Không có mục lục — file chưa có heading</div>';
    return;
  }

  // Built with DOM calls: heading text and ids come from untrusted documents.
  const list = document.createElement('ul');
  list.className = 'toc-list';
  headings.forEach(h => {
    const li = document.createElement('li');
    li.className = 'toc-h' + h.level;
    const a = document.createElement('a');
    a.href = '#' + h.id;
    a.addEventListener('click', (e) => navigateToTOC(e, h.id));
    const dot = document.createElement('span');
    dot.className = 'toc-dot';
    a.append(dot, h.text);
    li.appendChild(a);
    list.appendChild(li);
  });
  tocBody.replaceChildren(list);
  updateActiveTOC();
}

function navigateToTOC(e, id) {
  e.preventDefault();
  // The sidebar stays open; on narrow screens it covers the text, so close it
  if (window.matchMedia('(max-width: 899px)').matches) closeTOC();
  scrollToSection(id);
}

function setTOC(open) {
  document.body.classList.toggle('toc-open', open);
  document.getElementById('tocBtn').setAttribute('aria-expanded', String(open));
  if (open) updateActiveTOC();
}

function toggleTOC() {
  setTOC(!document.body.classList.contains('toc-open'));
}

function closeTOC() {
  setTOC(false);
}

// Highlight the section being read and keep its entry visible in the sidebar
function updateActiveTOC() {
  if (!document.body.classList.contains('toc-open')) return;
  const headings = readerBody.querySelectorAll('.md-body :is(h1, h2, h3, h4, h5, h6)');
  const links = document.querySelectorAll('#tocBody a');
  if (!headings.length || headings.length !== links.length) return;

  // Last heading above the reading line; at page bottom, the last one
  let index = 0;
  headings.forEach((h, i) => { if (h.getBoundingClientRect().top <= 100) index = i; });
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
    index = headings.length - 1;
  }

  links.forEach((a, i) => a.classList.toggle('active', i === index));

  // Scroll only the sidebar list (scrollIntoView would also move the page)
  const tocBody = document.getElementById('tocBody');
  const box = tocBody.getBoundingClientRect();
  const item = links[index].getBoundingClientRect();
  if (item.top < box.top) tocBody.scrollTop -= box.top - item.top;
  else if (item.bottom > box.bottom) tocBody.scrollTop += item.bottom - box.bottom;
}

window.addEventListener('scroll', updateActiveTOC, { passive: true });
window.addEventListener('resize', updateActiveTOC, { passive: true });
