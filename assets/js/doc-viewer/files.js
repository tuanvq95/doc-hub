// doc-viewer: File list, loading and deleting

// ═══════════════════════════════════════════
// Load file list from Python http.server directory browsing
// Python returns <pre><a href="...">...</a></pre> (not a table)
// ═══════════════════════════════════════════
async function loadFileList() {
  try {
    const res = await fetch(MD_FOLDER);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const html = await res.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const links = doc.querySelectorAll('a[href]');

    const files = [];
    links.forEach((a) => {
      let href = a.getAttribute('href');
      if (!href) return;
      href = href.replace(/\/$/, '');
      // Skip parent directory link
      if (href === '..' || href === '../') return;
      const name = href.split('/').pop();
      if (name && /\.md$/i.test(name) && !/^index\.md$/i.test(name)) {
        files.push({
          href: href,
          name: name,
          display: displayName(name),
          icon: cardIcon(name),
          date: formatDate(name)
        });
      }
    });

    files.sort((a, b) => a.name.localeCompare(b.name));
    renderFileList(files);
  } catch (err) {
    console.error('Failed to load file list:', err);
    fileGrid.innerHTML = '';
    emptyState.style.display = 'block';
    emptyState.querySelector('p').textContent = 'Không thể tải danh sách file';
    emptyState.querySelector('.hint').textContent = 'Kiểm tra server đang chạy (python -m http.server). Lỗi: ' + err.message;
  }
}

// ═══════════════════════════════════════════
// Render file cards
// ═══════════════════════════════════════════
function renderFileList(files) {
  fileGrid.innerHTML = '';
  countNum.textContent = files.length + ' tài liệu';

  if (files.length === 0) {
    emptyState.style.display = 'block';
    return;
  }

  emptyState.style.display = 'none';

  files.forEach((f, i) => {
    const card = document.createElement('div');
    card.className = 'file-card';
    card.style.animationDelay = (i * 0.05) + 's';
    card.innerHTML = `
      <div class="card-icon">${f.icon}</div>
      <div class="card-body">
        <div class="card-title"></div>
        <div class="card-meta">${f.date || 'md'}</div>
      </div>
    `;
    card.querySelector('.card-title').textContent = f.display;
    card.addEventListener('click', () => loadFile(f.href));
    fileGrid.appendChild(card);
  });
}

// ═══════════════════════════════════════════
// Load & render a single markdown file
// ═══════════════════════════════════════════
async function loadFile(href) {
  currentFile = href;
  syncDeleteBtn();
  readerBody.innerHTML = `
    <div class="loading">
      <div class="spinner"></div>
      <p>Đang tải tài liệu...</p>
    </div>
  `;
  readerHeader.innerHTML = '';
  showReader();

  try {
    const res = await fetch(href, { cache: 'no-cache' }); // never a stale copy
    if (!res.ok) throw new Error(`HTTP ${res.status} - File not found`);

    const md = await res.text();

    const html = renderMarkdown(md);
    const fileName = href.split('/').pop();
    const displayNameText = displayName(fileName);
    const readingTime = estimateReadingTime(md);
    const dateStr = formatDate(fileName);

    // Populate reader topbar & infobar
    readerTitle.textContent = displayNameText;
    document.title =  'Doc Hub – ' + displayNameText;
    readerMeta.innerHTML = `${dateStr ? `📅 ${dateStr} · ` : ''}⏱ ${readingTime} đọc`;

    // Render body
    readerBody.innerHTML = `
      <article class="md-body">${html}</article>
    `;

    // Order matters: ids → TOC (clean heading text) → anchors
    ensureHeadingIds();
    renderTOC(buildTOC());
    enhanceMarkdown();
    if (window.location.hash) scrollToSection(hashId());

    // Attach copy buttons
    readerBody.querySelectorAll('.copy-btn').forEach(btn => {
      btn.addEventListener('click', function() {
        const code = decodeURIComponent(this.getAttribute('data-code'));
        navigator.clipboard.writeText(code).then(() => {
          this.textContent = 'Copied!';
          setTimeout(() => { this.textContent = 'Copy'; }, 1500);
        }).catch(() => {
          this.textContent = 'Fail';
          setTimeout(() => { this.textContent = 'Copy'; }, 1500);
        });
      });
    });

  } catch (err) {
    console.error('Failed to load file:', err);
    readerHeader.innerHTML = '';
    readerBody.innerHTML = `
      <div class="error-state">
        <div class="error-icon">⚠️</div>
        <h2>Không thể tải tài liệu</h2>
        <p class="error-message"></p>
        <p style="font-size:12px;color:var(--text-muted);margin-top:8px;">
          URL: <code style="font-size:11px;"></code>
        </p>
        <button onclick="showList()" style="margin-top:16px;">Quay lại danh sách</button>
      </div>
    `;
    // href comes from the address bar (?file=): never put it into innerHTML.
    readerBody.querySelector('.error-message').textContent = err.message;
    readerBody.querySelector('.error-state code').textContent = href;
  }
}

// ═══════════════════════════════════════════
// Delete a file being viewed (uploads/ only — server API)
// ═══════════════════════════════════════════
const GATE_KEY = 'doc-hub-settings-gate-v1';

function gateSession() {
  try { return JSON.parse(sessionStorage.getItem(GATE_KEY)) || {}; } catch (e) { return {}; }
}

// The delete button appears only when the settings password has been entered
// in this browser (the gate session key shared with index.html), and only for
// files inside uploads/.
function settingsUnlocked() {
  return !!gateSession().pass;
}

function syncDeleteBtn() {
  const btn = document.getElementById('deleteFileBtn');
  if (btn) btn.hidden = !(isUploadTarget(currentFile) && settingsUnlocked());
}

function uploadFileName(href) {
  try { return decodeURIComponent(href.split('/').pop()); } catch (e) { return href.split('/').pop(); }
}

async function apiPost(route, payload) {
  const res = await fetch('api/' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  return await res.json();
}

async function deleteCurrentFile() {
  if (!isUploadTarget(currentFile)) return;
  const name = uploadFileName(currentFile);
  // Drop focus first: the button keeps its red :focus style while the dialog
  // is open, which would linger after the user presses Cancel.
  if (document.activeElement) document.activeElement.blur();
  if (!confirm('Xóa file "' + name + '"?\n(File sẽ bị xóa vĩnh viễn khỏi thư mục uploads trên server)')) return;
  let pass = gateSession().pass || '';
  const btn = document.getElementById('deleteFileBtn');
  if (btn) btn.disabled = true;
  try {
    let d;
    try {
      d = await apiPost('uploads/delete', { password: pass, file: name });
    } catch (e) {
      throw new Error('không kết nối được server.');
    }
    if (!d.ok && d.error === 'wrong-password') {
      // The button only shows when the password is remembered, so this means
      // it changed elsewhere: ask for the new one, then re-sync the gate.
      const entered = prompt('Mật khẩu cài đặt đã đổi — nhập mật khẩu mới để xóa:\n(bấm Hủy để bỏ qua)');
      if (entered === null || entered === '') return;
      const v = await apiPost('verify-password', { password: entered }).catch(() => null);
      if (!v || !v.ok) throw new Error('sai mật khẩu cài đặt.');
      pass = entered;
      try { sessionStorage.setItem(GATE_KEY, JSON.stringify({ pass: pass })); } catch (e) { /* ignore */ }
      d = await apiPost('uploads/delete', { password: pass, file: name });
    }
    if (!d.ok) throw new Error(d.error === 'not-found' ? 'file không còn trên server.' : 'server từ chối xóa.');
    // Deleted: return to the hub (this page's own list is for docs/md/).
    goBack();
  } catch (e) {
    alert('Không xóa được: ' + e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}
