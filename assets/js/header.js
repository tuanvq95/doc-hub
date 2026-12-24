// App header shared by index.html and ai-translator.html: theme button and
// compact-on-scroll. Needs theme.js first.
let currentTheme = readTheme();

const SUN_ICON = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
const MOON_ICON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';

function applyTheme(theme) {
  currentTheme = theme === 'dark' ? 'dark' : 'light';
  saveTheme(currentTheme);
  document.documentElement.setAttribute('data-theme', currentTheme);
  document.getElementById('themeIcon').innerHTML = currentTheme === 'dark' ? MOON_ICON : SUN_ICON;
}

function toggleTheme() {
  applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
}

function initHeaderScroll() {
  const header = document.querySelector('.header');
  if (!header) return;
  let ticking = false;
  function update() {
    header.classList.toggle('scrolled', window.scrollY > 12);
    ticking = false;
  }
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  update();
}

applyTheme(currentTheme);
watchTheme(applyTheme);
initHeaderScroll();
