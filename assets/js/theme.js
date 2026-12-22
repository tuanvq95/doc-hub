// Light/dark choice shared by index.html and doc-viewer.html
const THEME_KEY = 'doc-hub-theme';

function readTheme() {
  // The two older keys are read once so an existing choice is not lost
  const saved = localStorage.getItem(THEME_KEY) ||
    localStorage.getItem('index-theme') || localStorage.getItem('viewer-theme');
  return saved === 'dark' ? 'dark' : 'light';
}

function saveTheme(theme) {
  localStorage.setItem(THEME_KEY, theme);
}

// Re-apply when another tab changes the theme, or when this page is
// restored by the browser's Back/Forward button without reloading
function watchTheme(apply) {
  window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) apply(readTheme()); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) apply(readTheme()); });
}
