/**
 * АДМІН-ПАНЕЛЬ ДЛЯ GITHUB PAGES (БЕЗ СЕРВЕРА ТА БД)
 * Працює напряму через офіційний GitHub Contents API:
 * - читає та записує data/news.json і data/site.json
 * - стискає фото через <canvas> і завантажує в assets/uploads/
 * - автоматично визначає owner/repo при хостингу на *.github.io
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'kyiv_sport_admin_cfg_v1';
  const CATEGORY_NAMES = {
    combat: 'Єдиноборства',
    boxing: 'Бокс',
    football: 'Футбол',
    team: 'Ігрові види',
    veteran: 'Ветеранський спорт',
    other: 'Інші види'
  };

  let state = {
    mode: 'idle', // 'github' | 'demo'
    owner: '',
    repo: '',
    branch: 'main',
    token: '',
    news: [],
    newsSha: null,
    site: {},
    siteSha: null,
    pendingUploadBase64: null,
    pendingUploadExt: 'jpg'
  };

  /* -------------------- HELPERS -------------------- */
  function $(id) { return document.getElementById(id); }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showStatus(msg, type) {
    const box = $('statusBox');
    if (!box) return;
    box.className = `admin-status visible ${type || 'info'}`;
    box.innerHTML = msg;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function clearStatus() {
    const box = $('statusBox');
    if (box) box.className = 'admin-status';
  }

  // UTF-8 safe Base64 helpers (Cyrillic-safe!)
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // Transliterate Ukrainian title -> clean URL slug
  function makeSlug(title, dateStr) {
    const map = {
      а:'a',б:'b',в:'v',г:'h',ґ:'g',д:'d',е:'e',є:'ye',ж:'zh',з:'z',и:'y',і:'i',ї:'yi',й:'y',
      к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',
      ш:'sh',щ:'shch',ь:'',ю:'yu',я:'ya',ы:'y',э:'e',ё:'yo',ъ:''
    };
    const base = String(title || 'news')
      .toLowerCase()
      .split('')
      .map((ch) => (map[ch] !== undefined ? map[ch] : ch))
      .join('')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    const suffix = (dateStr || new Date().toISOString().slice(0, 10)).replace(/[^0-9]/g, '').slice(0, 8);
    return `${base || 'article'}-${suffix}`;
  }

  function formatDateLabel(iso) {
    if (!iso) return '';
    const months = ['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
    const p = iso.split('-');
    if (p.length !== 3) return iso;
    return `${parseInt(p[2], 10)} ${months[parseInt(p[1], 10) - 1] || p[1]} ${p[0]}`;
  }

  function autoDetectRepo() {
    const host = window.location.hostname || '';
    const pathParts = (window.location.pathname || '').split('/').filter(Boolean);
    if (host.endsWith('.github.io')) {
      const owner = host.replace('.github.io', '');
      const repo = (pathParts.length >= 2 || (pathParts.length === 1 && !pathParts[0].includes('.')))
        ? pathParts[0]
        : `${owner}.github.io`;
      return { owner, repo, detected: true };
    }
    return { owner: '', repo: '', detected: false };
  }

  /* -------------------- GITHUB API -------------------- */
  async function ghRequest(path, options) {
    const url = `https://api.github.com/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}/${path}`;
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${state.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...((options && options.headers) || {})
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) throw new Error('Невірний або прострочений ключ доступу (401).');
      if (res.status === 403) throw new Error('Недостатньо прав у ключа доступу. Потрібен дозвіл Contents: Read & Write (403).');
      if (res.status === 404) throw new Error('Репозиторій або файл не знайдено. Перевірте назву власника, репозиторію та гілку (404).');
      if (res.status === 409) throw new Error('Конфлікт оновлення: хтось щойно змінив дані. Натисніть «Оновити список» і спробуйте ще раз (409).');
      throw new Error(data.message || `Помилка GitHub API (${res.status})`);
    }
    return data;
  }

  async function readJsonFromGitHub(filePath) {
    const data = await ghRequest(`contents/${filePath}?ref=${encodeURIComponent(state.branch)}&_=${Date.now()}`, { method: 'GET' });
    let rawBase64 = data.content;
    // Fallback to Git Blobs API automatically if file ever exceeds GitHub Contents 1MB inline limit
    if (!rawBase64 && data.sha) {
      const blob = await ghRequest(`git/blobs/${data.sha}`, { method: 'GET' });
      rawBase64 = blob.content;
    }
    return {
      json: JSON.parse(base64ToUtf8(rawBase64)),
      sha: data.sha
    };
  }

  async function writeFileToGitHub(filePath, base64Content, message, sha) {
    const body = {
      message,
      content: base64Content,
      branch: state.branch
    };
    if (sha) body.sha = sha;
    const res = await ghRequest(`contents/${filePath}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.content && res.content.sha;
  }

  async function saveNewsToGitHub(commitMsg) {
    if (state.mode === 'demo') {
      showStatus('<strong>Тестовий режим:</strong> зміни застосовано локально в браузері (на сайт не відправлено, бо ви увійшли без ключа).', 'info');
      return;
    }
    // Fetch fresh SHA to avoid conflicts
    try {
      const fresh = await ghRequest(`contents/data/news.json?ref=${encodeURIComponent(state.branch)}&_=${Date.now()}`, { method: 'GET' });
      state.newsSha = fresh.sha;
    } catch (_) { /* new file */ }

    const content = utf8ToBase64('[\n' + state.news.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n');
    state.newsSha = await writeFileToGitHub('data/news.json', content, commitMsg, state.newsSha);
  }

  async function saveSiteToGitHub(commitMsg) {
    if (state.mode === 'demo') {
      showStatus('<strong>Тестовий режим:</strong> налаштування оновлено локально в браузері (без збереження на GitHub).', 'info');
      return;
    }
    try {
      const fresh = await ghRequest(`contents/data/site.json?ref=${encodeURIComponent(state.branch)}&_=${Date.now()}`, { method: 'GET' });
      state.siteSha = fresh.sha;
    } catch (_) { /* new file */ }

    const content = utf8ToBase64(JSON.stringify(state.site, null, 2) + '\n');
    state.siteSha = await writeFileToGitHub('data/site.json', content, commitMsg, state.siteSha);
  }

  /* -------------------- IMAGE COMPRESSION -------------------- */
  function compressImageToJpegBase64(file, maxWidth) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Не вдалося прочитати файл зображення.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Непідтримуваний формат зображення.'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0F172A';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          const base64 = dataUrl.split(',')[1];
          resolve({ dataUrl, base64, width: w, height: h, kb: Math.round((base64.length * 0.75) / 1024) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* -------------------- DATA LOADING -------------------- */
  async function loadAllData() {
    if (state.mode === 'github') {
      const [nRes, sRes] = await Promise.all([
        readJsonFromGitHub('data/news.json'),
        readJsonFromGitHub('data/site.json')
      ]);
      state.news = Array.isArray(nRes.json) ? nRes.json : [];
      state.newsSha = nRes.sha;
      state.site = sRes.json || {};
      state.siteSha = sRes.sha;
    } else {
      const [nRes, sRes] = await Promise.all([
        fetch(`data/news.json?v=${Date.now()}`),
        fetch(`data/site.json?v=${Date.now()}`)
      ]);
      state.news = nRes.ok ? await nRes.json() : [];
      state.site = sRes.ok ? await sRes.json() : {};
    }
    state.news.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    renderNewsList();
    renderAnnList();
    populateSettingsForm();
  }

  /* -------------------- UI RENDERING -------------------- */
  function enterWorkspace() {
    $('loginCard').style.display = 'none';
    $('adminWorkspace').style.display = 'block';
    $('logoutBtn').style.display = 'inline-flex';
    const pill = $('connPill');
    pill.style.display = 'inline-flex';
    if (state.mode === 'github') {
      pill.className = 'conn-pill live';
      pill.textContent = `Підключено: ${state.owner}/${state.repo}`;
    } else {
      pill.className = 'conn-pill demo';
      pill.textContent = 'Тестовий режим (без збереження)';
    }
    if (!$('nDate').value) {
      $('nDate').value = new Date().toISOString().slice(0, 10);
    }
  }

  let adminListLimit = 25;
  let adminListQuery = '';

  function renderNewsList() {
    const list = $('adminNewsList');
    const count = $('adminNewsCount');
    const moreBtn = $('adminMoreBtn');
    const q = adminListQuery.trim().toLowerCase();
    const filtered = q
      ? state.news.filter((n) => `${n.title} ${n.location} ${n.categoryLabel} ${n.date}`.toLowerCase().includes(q))
      : state.news;

    if (count) count.textContent = String(filtered.length);
    if (!list) return;

    if (!filtered.length) {
      list.innerHTML = '<p style="color:var(--text-muted);">Новин за цим запитом не знайдено.</p>';
      if (moreBtn) moreBtn.style.display = 'none';
      return;
    }

    const slice = filtered.slice(0, adminListLimit);
    list.innerHTML = slice.map((n) => `
      <div class="admin-row">
        <div class="admin-row-left">
          <img class="admin-row-thumb" src="${esc(n.image || 'assets/logo.png')}" alt="" loading="lazy">
          <div style="min-width:0;">
            <div class="admin-row-title">
              ${n.featured ? '<span class="badge badge-gold" style="margin-right:6px;">Головна</span>' : ''}
              ${esc(n.title)}
            </div>
            <div class="admin-row-meta">
              ${esc(n.date || '')} · ${esc(n.categoryLabel || CATEGORY_NAMES[n.category] || '')} · ${esc(n.location || '')}
            </div>
          </div>
        </div>
        <div class="admin-row-actions">
          <a href="article.html?slug=${encodeURIComponent(n.slug)}" target="_blank" class="btn btn-outline btn-sm">Відкрити</a>
          <button type="button" class="btn btn-outline btn-sm js-edit-news" data-id="${esc(n.id)}">Редагувати</button>
          <button type="button" class="btn btn-danger btn-sm js-del-news" data-id="${esc(n.id)}">Видалити</button>
        </div>
      </div>
    `).join('');

    if (moreBtn) {
      const rem = filtered.length - adminListLimit;
      moreBtn.style.display = rem > 0 ? 'inline-flex' : 'none';
      if (rem > 0) moreBtn.textContent = `Показати ще (залишилось ${rem})`;
    }

    list.querySelectorAll('.js-edit-news').forEach((btn) => {
      btn.addEventListener('click', () => startEditNews(btn.dataset.id));
    });
    list.querySelectorAll('.js-del-news').forEach((btn) => {
      btn.addEventListener('click', () => deleteNews(btn.dataset.id));
    });
  }

  function resetNewsForm() {
    $('newsForm').reset();
    $('editNewsId').value = '';
    $('nDate').value = new Date().toISOString().slice(0, 10);
    $('newsFormHeading').textContent = 'Додати нову новину';
    $('publishNewsBtn').textContent = 'Опублікувати новину';
    $('cancelEditNewsBtn').style.display = 'none';
    state.pendingUploadBase64 = null;
    $('uploadPreview').classList.remove('visible');
    $('uploadInfo').textContent = 'Автоматично зменшується до 1280px (JPEG) і зберігається на сайт.';
  }

  function startEditNews(id) {
    const item = state.news.find((n) => n.id === id);
    if (!item) return;
    $('editNewsId').value = item.id;
    $('nTitle').value = item.title || '';
    $('nCategory').value = item.category || 'combat';
    $('nDate').value = item.date || new Date().toISOString().slice(0, 10);
    $('nLocation').value = item.location || '';
    $('nBadge').value = item.badge || '';
    $('nImageUrl').value = item.image || '';
    $('nFeatured').checked = Boolean(item.featured);
    $('nExcerpt').value = item.excerpt || '';
    $('nContent').value = item.content || '';
    $('nQuote').value = item.quote || '';
    $('nResults').value = Array.isArray(item.results) ? item.results.join('\n') : '';
    $('nSourceName').value = item.sourceName || '';
    $('nSourceUrl').value = item.sourceUrl || '';
    state.pendingUploadBase64 = null;
    $('nImageFile').value = '';

    if (item.image) {
      $('uploadPreviewImg').src = item.image;
      $('uploadPreview').classList.add('visible');
    } else {
      $('uploadPreview').classList.remove('visible');
    }

    $('newsFormHeading').textContent = 'Редагування новини';
    $('publishNewsBtn').textContent = 'Зберегти зміни';
    $('cancelEditNewsBtn').style.display = 'inline-flex';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteNews(id) {
    const item = state.news.find((n) => n.id === id);
    if (!item) return;
    if (!window.confirm(`Видалити новину «${item.title}»?`)) return;
    try {
      showStatus('Видаляю новину...', 'info');
      state.news = state.news.filter((n) => n.id !== id);
      await saveNewsToGitHub(`Delete news: ${item.slug}`);
      renderNewsList();
      if (state.mode === 'github') {
        showStatus('Новину видалено. Сайт оновиться автоматично протягом 30–60 секунд.', 'ok');
      }
    } catch (err) {
      showStatus(`Помилка видалення: ${esc(err.message)}`, 'err');
    }
  }

  function renderAnnList() {
    const list = $('adminAnnList');
    if (!list) return;
    const anns = Array.isArray(state.site.announcements) ? state.site.announcements : [];
    if (!anns.length) {
      list.innerHTML = '<p style="color:var(--text-muted);">Анонсів поки немає.</p>';
      return;
    }
    list.innerHTML = anns.map((a) => `
      <div class="admin-row">
        <div class="admin-row-left">
          <div>
            <div class="admin-row-title"><span class="badge badge-gold" style="margin-right:6px;">${esc(a.badge)}</span>${esc(a.title)}</div>
            <div class="admin-row-meta">${esc(a.date)} · ${esc(a.text)}</div>
          </div>
        </div>
        <div class="admin-row-actions">
          <button type="button" class="btn btn-danger btn-sm js-del-ann" data-id="${esc(a.id)}">Видалити</button>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('.js-del-ann').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm('Видалити цей анонс?')) return;
        try {
          state.site.announcements = (state.site.announcements || []).filter((x) => x.id !== btn.dataset.id);
          await saveSiteToGitHub('Remove announcement');
          renderAnnList();
          if (state.mode === 'github') showStatus('Анонс видалено. Сайт оновиться за 30–60 секунд.', 'ok');
        } catch (err) {
          showStatus(`Помилка: ${esc(err.message)}`, 'err');
        }
      });
    });
  }

  function populateSettingsForm() {
    const s = state.site || {};
    $('sName').value = s.siteName || '';
    $('sTagline').value = s.siteTagline || '';
    $('sRegion').value = s.regionLabel || '';
    $('sPhone').value = s.phone || '';
    $('sEmail').value = s.email || '';
    $('sTgUrl').value = s.telegramUrl || '';
    $('sTgLabel').value = s.telegramLabel || '';
    $('sIgUrl').value = s.instagramUrl || '';
    $('sFbUrl').value = s.facebookUrl || '';
    $('sEdTitle').value = s.editorialTitle || '';
    $('sEdText').value = s.editorialText || '';
    $('sFooter').value = s.footerNote || '';
  }

  /* -------------------- EVENT HANDLERS -------------------- */
  function initEvents() {
    // Tabs
    document.querySelectorAll('.admin-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.admin-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        ['news', 'announcements', 'settings', 'help'].forEach((name) => {
          const sec = $(`tab-${name}`);
          if (sec) sec.style.display = name === tab.dataset.tab ? 'block' : 'none';
        });
      });
    });

    // Login
    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      clearStatus();
      const token = $('ghToken').value.trim();
      const owner = $('ghOwner').value.trim();
      const repo = $('ghRepo').value.trim();
      const branch = $('ghBranch').value.trim() || 'main';

      if (!token) {
        showStatus('Вставте ключ доступу (GitHub Token).', 'err');
        return;
      }
      if (!owner || !repo) {
        $('repoDetails').open = true;
        showStatus('Вкажіть власника (username) і назву репозиторію у блоці «Параметри репозиторію».', 'err');
        return;
      }

      state.mode = 'github';
      state.token = token;
      state.owner = owner;
      state.repo = repo;
      state.branch = branch;

      try {
        showStatus('Перевіряю доступ до репозиторію...', 'info');
        await loadAllData();
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, owner, repo, branch }));
        enterWorkspace();
        showStatus('Успішний вхід! Можете додавати та редагувати новини.', 'ok');
      } catch (err) {
        showStatus(esc(err.message), 'err');
      }
    });

    // Demo mode
    $('demoModeBtn').addEventListener('click', async () => {
      clearStatus();
      state.mode = 'demo';
      try {
        await loadAllData();
        enterWorkspace();
        showStatus('Відкрито у тестовому режимі. Щоб публікувати на живий сайт, увійдіть із ключем доступу.', 'info');
      } catch (err) {
        showStatus(`Помилка завантаження: ${esc(err.message)}`, 'err');
      }
    });

    // Logout
    $('logoutBtn').addEventListener('click', () => {
      localStorage.removeItem(STORAGE_KEY);
      state.token = '';
      state.mode = 'idle';
      $('adminWorkspace').style.display = 'none';
      $('logoutBtn').style.display = 'none';
      $('connPill').style.display = 'none';
      $('loginCard').style.display = 'block';
      $('ghToken').value = '';
      showStatus('Ви вийшли з кабінету редактора.', 'info');
    });

    // Refresh, search & pagination in admin list
    $('refreshBtn').addEventListener('click', async () => {
      try {
        showStatus('Оновлюю список новин...', 'info');
        await loadAllData();
        showStatus('Список оновлено.', 'ok');
      } catch (err) {
        showStatus(esc(err.message), 'err');
      }
    });

    if ($('adminNewsSearch')) {
      $('adminNewsSearch').addEventListener('input', (e) => {
        adminListQuery = e.target.value;
        adminListLimit = 25;
        renderNewsList();
      });
    }
    if ($('adminMoreBtn')) {
      $('adminMoreBtn').addEventListener('click', () => {
        adminListLimit += 25;
        renderNewsList();
      });
    }

    // Image file pick -> compress right in browser
    $('nImageFile').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        $('uploadInfo').textContent = 'Стискаю фото...';
        const res = await compressImageToJpegBase64(file, 1280);
        state.pendingUploadBase64 = res.base64;
        $('uploadPreviewImg').src = res.dataUrl;
        $('uploadPreview').classList.add('visible');
        $('uploadInfo').textContent = `Готово до завантаження: ${res.width}×${res.height} px (~${res.kb} КБ)`;
      } catch (err) {
        state.pendingUploadBase64 = null;
        showStatus(esc(err.message), 'err');
      }
    });

    $('cancelEditNewsBtn').addEventListener('click', resetNewsForm);
    $('resetNewsBtn').addEventListener('click', resetNewsForm);

    // Publish / Save News
    $('newsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      clearStatus();

      const btn = $('publishNewsBtn');
      const prevBtnText = btn.textContent;
      btn.disabled = true;

      try {
        const editId = $('editNewsId').value.trim();
        const title = $('nTitle').value.trim();
        const category = $('nCategory').value;
        const date = $('nDate').value || new Date().toISOString().slice(0, 10);
        const location = $('nLocation').value.trim();
        const badge = $('nBadge').value.trim();
        const featured = $('nFeatured').checked;
        const excerpt = $('nExcerpt').value.trim();
        const content = $('nContent').value.trim();
        const quote = $('nQuote').value.trim();
        const results = $('nResults').value.split('\n').map((s) => s.trim()).filter(Boolean);
        const sourceName = $('nSourceName').value.trim();
        const sourceUrl = $('nSourceUrl').value.trim();
        let imagePath = $('nImageUrl').value.trim() || 'assets/logo.png';

        const existing = editId ? state.news.find((n) => n.id === editId) : null;
        const slug = existing ? existing.slug : makeSlug(title, date);
        const id = existing ? existing.id : `news-${Date.now()}`;

        // Upload compressed photo if selected
        if (state.pendingUploadBase64) {
          const uploadName = `assets/uploads/${Date.now()}-${slug.slice(0, 36)}.jpg`;
          if (state.mode === 'github') {
            showStatus('Завантажую фото на сайт...', 'info');
            await writeFileToGitHub(uploadName, state.pendingUploadBase64, `Upload photo: ${uploadName}`, null);
            imagePath = uploadName;
          } else {
            imagePath = $('uploadPreviewImg').src;
          }
        }

        const record = {
          id,
          slug,
          featured,
          date,
          dateLabel: formatDateLabel(date),
          category,
          categoryLabel: CATEGORY_NAMES[category] || 'Спорт',
          location,
          badge,
          image: imagePath,
          title,
          excerpt,
          content,
          quote,
          results,
          sourceName,
          sourceUrl
        };

        if (featured) {
          state.news.forEach((n) => { n.featured = false; });
        }

        if (existing) {
          state.news = state.news.map((n) => (n.id === editId ? record : n));
        } else {
          state.news.unshift(record);
        }
        state.news.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

        showStatus('Зберігаю новину в базу сайту...', 'info');
        await saveNewsToGitHub(existing ? `Update news: ${slug}` : `Add news: ${slug}`);
        renderNewsList();
        resetNewsForm();

        if (state.mode === 'github') {
          showStatus(
            `<strong>Готово! Новину збережено.</strong> Вона з’явиться на живому сайті через 30–60 секунд. <a href="article.html?slug=${encodeURIComponent(slug)}" target="_blank" style="text-decoration:underline;font-weight:700;">Відкрити статтю ↗</a>`,
            'ok'
          );
        }
      } catch (err) {
        showStatus(`Помилка збереження: ${esc(err.message)}`, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = prevBtnText;
      }
    });

    // Add Announcement
    $('annForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      clearStatus();
      try {
        if (!Array.isArray(state.site.announcements)) state.site.announcements = [];
        state.site.announcements.unshift({
          id: `ann-${Date.now()}`,
          badge: $('aBadge').value.trim(),
          date: $('aDate').value.trim(),
          title: $('aTitle').value.trim(),
          text: $('aText').value.trim()
        });
        showStatus('Зберігаю анонс...', 'info');
        await saveSiteToGitHub('Add announcement');
        $('annForm').reset();
        renderAnnList();
        if (state.mode === 'github') showStatus('Анонс опубліковано! З’явиться на сайті за 30–60 секунд.', 'ok');
      } catch (err) {
        showStatus(`Помилка: ${esc(err.message)}`, 'err');
      }
    });

    // Save Site Settings
    $('settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      clearStatus();
      try {
        state.site = {
          ...state.site,
          siteName: $('sName').value.trim(),
          siteTagline: $('sTagline').value.trim(),
          regionLabel: $('sRegion').value.trim(),
          phone: $('sPhone').value.trim(),
          email: $('sEmail').value.trim(),
          telegramUrl: $('sTgUrl').value.trim(),
          telegramLabel: $('sTgLabel').value.trim(),
          instagramUrl: $('sIgUrl').value.trim(),
          facebookUrl: $('sFbUrl').value.trim(),
          editorialTitle: $('sEdTitle').value.trim(),
          editorialText: $('sEdText').value.trim(),
          footerNote: $('sFooter').value.trim()
        };
        showStatus('Зберігаю налаштування сайту...', 'info');
        await saveSiteToGitHub('Update site settings');
        if (state.mode === 'github') showStatus('Налаштування збережено! Сайт оновиться за 30–60 секунд.', 'ok');
      } catch (err) {
        showStatus(`Помилка: ${esc(err.message)}`, 'err');
      }
    });

    // Backup download
    $('backupBtn').addEventListener('click', () => {
      const payload = JSON.stringify({ site: state.site, news: state.news }, null, 2);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-sport-portal-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  /* -------------------- BOOT -------------------- */
  async function boot() {
    initEvents();
    const detected = autoDetectRepo();
    if (detected.detected) {
      $('ghOwner').value = detected.owner;
      $('ghRepo').value = detected.repo;
      $('autoDetectHint').textContent = `(автовизначено: ${detected.owner}/${detected.repo})`;
    } else {
      $('repoDetails').open = true;
    }

    // Restore saved session if present
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && saved.token && saved.owner && saved.repo) {
        state.mode = 'github';
        state.token = saved.token;
        state.owner = saved.owner;
        state.repo = saved.repo;
        state.branch = saved.branch || 'main';
        $('ghToken').value = saved.token;
        $('ghOwner').value = saved.owner;
        $('ghRepo').value = saved.repo;
        $('ghBranch').value = state.branch;
        await loadAllData();
        enterWorkspace();
      }
    } catch (_) {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
