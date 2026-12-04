/**
 * СПОРТИВНИЙ НОВИННИЙ ПОРТАЛ КИЄВА ТА КИЇВЩИНИ — КЛІЄНТСЬКИЙ РЕНДЕР
 * Читає data/site.json та data/news.json без кешу, щоб публікації з admin.html
 * з'являлися одразу після оновлення GitHub Pages.
 */
(function () {
  'use strict';

  const CATEGORY_LABELS = {
    all: 'Останні спортивні новини',
    combat: 'Єдиноборства',
    boxing: 'Бокс',
    football: 'Футбол',
    team: 'Ігрові види спорту',
    veteran: 'Ветеранський та адаптивний спорт',
    other: 'Інші види спорту'
  };

  const ICON_ARROW = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>';
  const ICON_EXT = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDateUa(iso, fallback) {
    if (fallback) return fallback;
    if (!iso) return '';
    const months = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    const d = parseInt(parts[2], 10);
    const m = parseInt(parts[1], 10) - 1;
    return `${d} ${months[m] || parts[1]} ${parts[0]}`;
  }

  function catBadgeClass(cat) {
    if (cat === 'veteran') return 'badge-green';
    if (cat === 'boxing' || cat === 'combat') return 'badge-red';
    if (cat === 'football') return 'badge-green';
    return 'badge-blue';
  }

  function applySiteConfig(site) {
    if (!site) return;
    const setText = (id, val) => { const el = document.getElementById(id); if (el && val) el.textContent = val; };
    const setHref = (id, val) => { const el = document.getElementById(id); if (el && val) el.setAttribute('href', val); };

    setText('siteName', site.siteName);
    setText('siteTagline', site.siteTagline);
    setText('footerSiteName', site.siteName);
    setText('footerSiteTagline', site.siteTagline);
    setText('regionLabel', `${site.regionLabel || 'Київ та Київська область'} · Спортивний інформаційний портал`);
    setText('editorialTitle', site.editorialTitle);
    setText('editorialText', site.editorialText);
    setText('footerNote', site.footerNote);

    setHref('editorialTgBtn', site.telegramUrl);
    if (site.telegramLabel) setText('editorialTgBtn', site.telegramLabel);
    if (site.email) {
      setHref('editorialEmailBtn', `mailto:${site.email}?subject=${encodeURIComponent('Новина для спортивного порталу')}`);
      setText('editorialEmailBtn', site.email);
    }
    setHref('footerTg', site.telegramUrl);
    setHref('footerIg', site.instagramUrl);
    setHref('footerFb', site.facebookUrl);
    if (site.phone) {
      const cleanPhone = site.phone.replace(/[^\d+]/g, '');
      setHref('footerPhone', `tel:${cleanPhone}`);
      setText('footerPhone', site.phone);
    }

    const annEl = document.getElementById('announcementsList');
    if (annEl && Array.isArray(site.announcements)) {
      if (!site.announcements.length) {
        annEl.innerHTML = '<p style="font-size:13.5px;color:var(--text-muted);">Наразі анонсів немає.</p>';
      } else {
        annEl.innerHTML = site.announcements.map((a) => `
          <div class="ann-item">
            <div class="ann-item-head">
              <span class="badge badge-gold">${esc(a.badge || 'Подія')}</span>
              <span>${esc(a.date || '')}</span>
            </div>
            <h4>${esc(a.title)}</h4>
            <p>${esc(a.text)}</p>
          </div>
        `).join('');
      }
    }
  }

  function renderTicker(news) {
    const el = document.getElementById('latestTicker');
    if (!el) return;
    el.innerHTML = news.slice(0, 7).map((n) => `
      <a class="ticker-item" href="article.html?slug=${encodeURIComponent(n.slug)}">
        <div class="ticker-meta">
          <span>${esc(formatDateUa(n.date, n.dateLabel))}</span>
          <span>·</span>
          <span>${esc(n.categoryLabel || '')}</span>
        </div>
        <div class="ticker-title">${esc(n.title)}</div>
      </a>
    `).join('');
  }

  function renderCard(n) {
    const img = n.image || 'assets/logo.png';
    return `
      <article class="news-card">
        <a href="article.html?slug=${encodeURIComponent(n.slug)}" class="news-card-media">
          <img src="${esc(img)}" alt="${esc(n.title)}" loading="lazy">
          <div class="news-card-badges">
            <span class="badge badge-dark">${esc(n.categoryLabel || 'Спорт')}</span>
            ${n.badge ? `<span class="badge badge-gold">${esc(n.badge)}</span>` : ''}
          </div>
        </a>
        <div class="news-card-body">
          <div class="news-meta">
            <span>${esc(formatDateUa(n.date, n.dateLabel))}</span>
            ${n.location ? `<span class="meta-dot"></span><span>${esc(n.location)}</span>` : ''}
          </div>
          <h3><a href="article.html?slug=${encodeURIComponent(n.slug)}">${esc(n.title)}</a></h3>
          <p class="news-card-excerpt">${esc(n.excerpt)}</p>
          <div class="news-card-footer">
            <span class="news-source">${n.sourceName ? `Джерело: ${esc(n.sourceName)}` : 'Редакція порталу'}</span>
            <a class="read-link" href="article.html?slug=${encodeURIComponent(n.slug)}">Читати ${ICON_ARROW}</a>
          </div>
        </div>
      </article>
    `;
  }

  function initIndex(news, site) {
    const grid = document.getElementById('newsGrid');
    if (!grid) return;

    if (site && site.siteName) {
      document.title = `${site.siteName} — ${site.siteTagline || 'Спорт Києва та Київщини'}`;
    }

    const leadSlot = document.getElementById('leadStorySlot');
    const heading = document.getElementById('feedHeading');
    const countEl = document.getElementById('feedCount');
    const searchInput = document.getElementById('searchInput');
    const monthFilter = document.getElementById('monthFilter');
    const catNav = document.getElementById('categoryNav');
    const loadMoreWrap = document.getElementById('loadMoreWrap');
    const loadMoreBtn = document.getElementById('loadMoreBtn');

    let currentCat = 'all';
    let currentMonth = 'all';
    let currentQuery = '';
    let visibleLimit = 12;

    function render() {
      const q = currentQuery.trim().toLowerCase();
      const filtered = news.filter((n) => {
        const okCat = currentCat === 'all' || n.category === currentCat;
        const okMonth = currentMonth === 'all' || String(n.date || '').startsWith(currentMonth);
        const hay = `${n.title} ${n.excerpt} ${n.location} ${n.categoryLabel} ${n.content}`.toLowerCase();
        const okQ = !q || hay.includes(q);
        return okCat && okMonth && okQ;
      });

      let leadItem = null;
      let restItems = filtered;

      if (currentCat === 'all' && currentMonth === 'all' && !q && filtered.length) {
        leadItem = filtered.find((n) => n.featured) || filtered[0];
        restItems = filtered.filter((n) => n.slug !== leadItem.slug);
      }

      if (leadSlot) {
        if (leadItem) {
          leadSlot.innerHTML = `
            <a href="article.html?slug=${encodeURIComponent(leadItem.slug)}" class="lead-story">
              <div class="lead-story-media">
                <img src="${esc(leadItem.image || 'assets/logo.png')}" alt="${esc(leadItem.title)}">
                <div class="lead-story-badges">
                  <span class="badge badge-gold">Головна новина</span>
                  <span class="badge badge-dark">${esc(leadItem.categoryLabel || 'Спорт')}</span>
                </div>
              </div>
              <div class="lead-story-body">
                <div class="news-meta">
                  <span>${esc(formatDateUa(leadItem.date, leadItem.dateLabel))}</span>
                  ${leadItem.location ? `<span class="meta-dot"></span><span>${esc(leadItem.location)}</span>` : ''}
                </div>
                <h1>${esc(leadItem.title)}</h1>
                <p>${esc(leadItem.excerpt)}</p>
                <div class="lead-story-footer">
                  <span class="news-source">${leadItem.sourceName ? `Джерело: ${esc(leadItem.sourceName)}` : 'Редакція'}</span>
                  <span class="read-link">Читати повністю ${ICON_ARROW}</span>
                </div>
              </div>
            </a>
          `;
        } else {
          leadSlot.innerHTML = '';
        }
      }

      if (heading) {
        heading.textContent = q ? `Результати пошуку: «${currentQuery.trim()}»` : (CATEGORY_LABELS[currentCat] || 'Новини');
      }
      if (countEl) {
        countEl.textContent = `Матеріалів: ${filtered.length}`;
      }

      const slice = restItems.slice(0, visibleLimit);
      if (!slice.length && !leadItem) {
        grid.innerHTML = '<div class="empty-state">За вашим запитом новин поки немає. Спробуйте іншу рубрику, місяць або ключове слово.</div>';
      } else {
        grid.innerHTML = slice.map(renderCard).join('');
      }

      if (loadMoreWrap && loadMoreBtn) {
        const remaining = restItems.length - visibleLimit;
        loadMoreWrap.style.display = remaining > 0 ? 'block' : 'none';
        if (remaining > 0) {
          loadMoreBtn.textContent = `Показати ще новини (залишилось ${remaining})`;
        }
      }
    }

    if (catNav) {
      catNav.querySelectorAll('.cat-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          catNav.querySelectorAll('.cat-pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          currentCat = btn.dataset.cat || 'all';
          visibleLimit = 12;
          render();
        });
      });
    }

    if (monthFilter) {
      monthFilter.addEventListener('change', () => {
        currentMonth = monthFilter.value || 'all';
        visibleLimit = 12;
        render();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        currentQuery = searchInput.value;
        visibleLimit = 12;
        render();
      });
    }

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', () => {
        visibleLimit += 12;
        render();
      });
    }

    render();
  }

  function initArticle(news, site) {
    const container = document.getElementById('articleContainer');
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const slug = params.get('slug');
    const item = news.find((n) => n.slug === slug) || news[0];

    if (!item) {
      container.innerHTML = '<div class="empty-state">Новину не знайдено. <a href="index.html" style="color:var(--accent);font-weight:700;">На головну</a></div>';
      return;
    }

    document.title = `${item.title} — ${(site && site.siteName) || 'Спорт Києва та Київщини'}`;
    const crumbCat = document.getElementById('crumbCat');
    const crumbTitle = document.getElementById('crumbTitle');
    if (crumbCat) crumbCat.textContent = item.categoryLabel || 'Новини';
    if (crumbTitle) crumbTitle.textContent = item.title;

    const paragraphs = String(item.content || '')
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${esc(p)}</p>`)
      .join('');

    const resultsHtml = Array.isArray(item.results) && item.results.length ? `
      <div class="results-box">
        <h3>Головні факти та результати</h3>
        <ul>${item.results.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      </div>
    ` : '';

    const sourceHtml = item.sourceName ? `
      <div class="source-box">
        <span>Джерело матеріалу:</span>
        ${item.sourceUrl
          ? `<a class="source-link" href="${esc(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${ICON_EXT} ${esc(item.sourceName)}</a>`
          : `<strong>${esc(item.sourceName)}</strong>`
        }
      </div>
    ` : '';

    const tgShare = `https://t.me/share/url?url=${encodeURIComponent(window.location.href)}&text=${encodeURIComponent(item.title)}`;

    container.innerHTML = `
      <div class="news-meta">
        <span class="badge ${catBadgeClass(item.category)}">${esc(item.categoryLabel || 'Спорт')}</span>
        ${item.badge ? `<span class="badge badge-gold">${esc(item.badge)}</span>` : ''}
        <span>${esc(formatDateUa(item.date, item.dateLabel))}</span>
        ${item.location ? `<span class="meta-dot"></span><span>${esc(item.location)}</span>` : ''}
      </div>
      <h1>${esc(item.title)}</h1>
      <p class="article-excerpt">${esc(item.excerpt)}</p>
      <div class="article-cover">
        <img src="${esc(item.image || 'assets/logo.png')}" alt="${esc(item.title)}">
      </div>
      <div class="article-text">
        ${paragraphs}
        ${item.quote ? `<blockquote class="article-quote">«${esc(item.quote)}»</blockquote>` : ''}
      </div>
      ${resultsHtml}
      ${sourceHtml}
      <div class="article-share">
        <a href="index.html" class="btn btn-outline btn-sm">← До всіх новин</a>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="${tgShare}" target="_blank" rel="noopener noreferrer" class="btn btn-tg btn-sm">Поділитися в Telegram</a>
          <button type="button" id="copyBtn" class="btn btn-outline btn-sm">Скопіювати лінк</button>
        </div>
      </div>
    `;

    const copyBtn = document.getElementById('copyBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        if (navigator.clipboard) {
          navigator.clipboard.writeText(window.location.href).then(() => {
            copyBtn.textContent = 'Скопійовано ✓';
            setTimeout(() => { copyBtn.textContent = 'Скопіювати лінк'; }, 2000);
          });
        }
      });
    }

    const relGrid = document.getElementById('relatedGrid');
    if (relGrid) {
      const related = news.filter((n) => n.slug !== item.slug).slice(0, 4);
      relGrid.innerHTML = related.map(renderCard).join('');
    }
  }

  async function boot() {
    const bust = `v=${Date.now()}`;
    try {
      const [siteRes, newsRes] = await Promise.all([
        fetch(`data/site.json?${bust}`),
        fetch(`data/news.json?${bust}`)
      ]);
      const site = siteRes.ok ? await siteRes.json() : {};
      const rawNews = newsRes.ok ? await newsRes.json() : [];
      const news = Array.isArray(rawNews)
        ? rawNews.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
        : [];

      applySiteConfig(site);
      renderTicker(news);
      initIndex(news, site);
      initArticle(news, site);
    } catch (err) {
      console.error('Portal load error:', err);
      const grid = document.getElementById('newsGrid') || document.getElementById('articleContainer');
      if (grid) {
        grid.innerHTML = '<div class="empty-state">Не вдалося завантажити стрічку новин. Оновіть сторінку через кілька секунд.</div>';
      }
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
