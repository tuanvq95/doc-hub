// doc-viewer: Router and init (load last)

// ═══════════════════════════════════════════
// Router
// ═══════════════════════════════════════════
// Hash routing (#docs/md/x.md) or query (?file=...). Any other hash is a
// section id inside the document named by ?file=.
function routeTarget() {
  const hash = window.location.hash.slice(1);
  if (isMdTarget(hash)) return hash;
  return new URLSearchParams(window.location.search).get('file') || '';
}

function handleRoute() {
  const target = routeTarget();
  if (!isMdTarget(target)) {
    showList();
  } else if (target === currentFile && readerView.classList.contains('active')) {
    scrollToSection(hashId());
  } else {
    loadFile(target);
  }
}

window.addEventListener('hashchange', handleRoute);

// ═══════════════════════════════════════════
// Init
// ═══════════════════════════════════════════
(async function init() {
  // Apply saved theme
  applyTheme(currentTheme);
  // Apply saved view mode
  applyViewMode(viewMode);
  // Apply saved width mode
  applyWidth();

  const target = routeTarget();

  if (isMdTarget(target)) {
    showReader();
    await loadFileList();
    await loadFile(target);
  } else {
    await loadFileList();
  }
})();
