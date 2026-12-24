// Settings drawer shared by index.html and ai-translator.html: open/close/tabs.
// A page may define onSettingsOpen() / onSettingsClose() to react.
function settingsPanelEl() {
  return document.getElementById('settingsPanel');
}

function isSettingsOpen() {
  return settingsPanelEl().classList.contains('open');
}

function setSettingsTab(tab) {
  const panel = settingsPanelEl();
  panel.dataset.tab = tab;
  panel.querySelectorAll('.settings-tab[data-tab]').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  panel.querySelectorAll('.settings-pane').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
}

function setSettingsOpen(open) {
  settingsPanelEl().classList.toggle('open', open);
  document.getElementById('settingsOverlay').classList.toggle('open', open);
  document.getElementById('settingsBtn').setAttribute('aria-expanded', String(open));
}

function openSettings(tab) {
  // Refill only when opening: switching tabs must keep unsaved edits
  if (!isSettingsOpen()) AiSettings.fill();
  setSettingsTab(tab || settingsPanelEl().dataset.tab);
  setSettingsOpen(true);
  if (typeof onSettingsOpen === 'function') onSettingsOpen();
  settingsPanelEl().querySelector('.settings-close').focus({ preventScroll: true });
}

function closeSettings() {
  if (typeof onSettingsClose === 'function') onSettingsClose();
  setSettingsOpen(false);
  document.getElementById('settingsBtn').focus({ preventScroll: true });
}

function toggleSettings() {
  if (isSettingsOpen()) closeSettings(); else openSettings();
}

setSettingsTab(settingsPanelEl().dataset.tab);
