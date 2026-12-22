// doc-viewer: Config, DOM refs and helpers

// ═══════════════════════════════════════════
// Config
// ═══════════════════════════════════════════
const MD_FOLDER = 'docs/md/';
// Any relative .md path under the server root (folders are configurable in index.html)
function isMdTarget(t) {
  return !!t && /\.md$/i.test(t) && !/^([a-z][a-z0-9+.-]*:|\/|\\)/i.test(t) && !/(^|[\\/])\.\.([\\/]|$)/.test(t);
}

// Path of the document being viewed
let currentFile = '';

// Files directly in uploads/ are deletable.
const UPLOAD_PREFIX = 'uploads/';
function isUploadTarget(t) {
  return !!t && t.replace(/\\/g, '/').startsWith(UPLOAD_PREFIX) &&
         t.split('/').length === 2 && !/\/$/.test(t);
}

// ═══════════════════════════════════════════
// DOM refs
// ═══════════════════════════════════════════
const listView      = document.getElementById('listView');
const readerView    = document.getElementById('readerView');
const readerViewEl  = document.getElementById('readerView');
const fileGrid      = document.getElementById('fileGrid');
const countNum      = document.getElementById('countNum');
const emptyState    = document.getElementById('emptyState');
const readerHeader  = document.getElementById('readerHeader');
const readerBody    = document.getElementById('readerBody');
const readerTitle   = document.getElementById('readerTitle');
const readerMeta    = document.getElementById('readerMeta');
const backBtn       = document.getElementById('backBtn');
const scrollTopBtn  = document.getElementById('scrollTopBtn');
const themeBtn      = document.getElementById('themeBtn');
const themeIcon     = document.getElementById('themeIcon');

// ═══════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════
function displayName(filename) {
  return filename
    .replace(MD_FOLDER, '')
    .replace(/\.md$/i, '')
    .replace(/[_-]/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function cardIcon(name) {
  const lower = name.toLowerCase();
  if (/config|tool|setting/i.test(lower)) return '⚙️';
  if (/handbook|guide|implement/i.test(lower)) return '📘';
  if (/script|code|api/i.test(lower)) return '📜';
  if (/feature|spec/i.test(lower)) return '✨';
  if (/plan|summary|report/i.test(lower)) return '📊';
  if (/readme|note|intro/i.test(lower)) return '📄';
  if (/test/i.test(lower)) return '🧪';
  if (/security|auth|login/i.test(lower)) return '🔒';
  if (/execution|flow/i.test(lower)) return '🔄';
  if (/phase/i.test(lower)) return '🚀';
  return '📎';
}

function formatDate(filename) {
  const match = filename.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) {
    const d = new Date(match[1] + 'T00:00:00');
    return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  return '';
}

// Estimate reading time (200 words per minute)
function estimateReadingTime(text) {
  const words = text.trim().split(/\s+/).length;
  const minutes = Math.ceil(words / 200);
  return minutes < 1 ? '< 1 phút' : `${minutes} phút`;
}
