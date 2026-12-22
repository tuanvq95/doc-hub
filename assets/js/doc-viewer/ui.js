// doc-viewer: Views, theme, width and scrolling

// ═══════════════════════════════════════════
// View switching
// ═══════════════════════════════════════════
function showList() {
  listView.classList.add('active');
  readerView.classList.remove('active');
  backBtn.style.display = 'none';
  document.body.classList.remove('reader-active');
  closeTOC();
  window.location.hash = '';
  window.scrollTo(0, 0);
}

function showReader() {
  listView.classList.remove('active');
  readerView.classList.add('active');
  backBtn.style.display = 'inline-flex';
  document.body.classList.add('reader-active');
  window.scrollTo(0, 0);
}

function goBack() {
  window.location.href = 'index.html';
}

// ═══════════════════════════════════════════
// View mode toggle (grid ↔ list)
// ═══════════════════════════════════════════
let viewMode = localStorage.getItem('viewer-view-mode') || 'grid';

function applyViewMode(mode) {
  viewMode = mode;
  localStorage.setItem('viewer-view-mode', mode);
  const gridEl = document.getElementById('fileGrid');
  gridEl.classList.toggle('list-mode', mode === 'list');
}

// ═══════════════════════════════════════════
// Theme toggle (light/dark)
// ═══════════════════════════════════════════
let currentTheme = localStorage.getItem('viewer-theme') === 'dark' ? 'dark' : 'light';

function applyTheme(theme) {
  theme = theme === 'dark' ? 'dark' : 'light';
  currentTheme = theme;
  localStorage.setItem('viewer-theme', theme);

  if (theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.getElementById('hljs-light').disabled = true;
    document.getElementById('hljs-dark').disabled = false;
    themeIcon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
  } else {
    document.documentElement.removeAttribute('data-theme');
    document.getElementById('hljs-light').disabled = false;
    document.getElementById('hljs-dark').disabled = true;
    themeIcon.innerHTML = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
  }
}

function cycleTheme() {
  applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
}

// ═══════════════════════════════════════════
// Content width toggle (single button)
// ═══════════════════════════════════════════
const NARROW_WIDTH = 1024;   // px — narrow width
let isWide = localStorage.getItem('viewer-width') === 'wide';

function applyWidth() {
  // Header & content share the same column width via --reader-width
  document.documentElement.style.setProperty(
    '--reader-width',
    isWide ? '85%' : NARROW_WIDTH + 'px'
  );
  const btn = document.getElementById('widthToggleBtn');
  if (btn) btn.setAttribute('aria-pressed', isWide ? 'true' : 'false');
  localStorage.setItem('viewer-width', isWide ? 'wide' : 'narrow');
}

function toggleWidth() {
  isWide = !isWide;
  applyWidth();
}

// ═══════════════════════════════════════════
// Sticky header on scroll
// ═══════════════════════════════════════════
function updateStickyHeader() {
  if (readerViewEl) {
    if (window.scrollY > 80) {
      readerViewEl.classList.add('scrolled');
    } else {
      readerViewEl.classList.remove('scrolled');
    }
  }
}
window.addEventListener('scroll', updateStickyHeader, { passive: true });
window.addEventListener('resize', updateStickyHeader, { passive: true });

// ═══════════════════════════════════════════
// Scroll to top
// ═══════════════════════════════════════════
function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Show/hide scroll-to-top button
window.addEventListener('scroll', function() {
  if (window.scrollY > 300) {
    scrollTopBtn.classList.add('visible');
  } else {
    scrollTopBtn.classList.remove('visible');
  }
}, { passive: true });
