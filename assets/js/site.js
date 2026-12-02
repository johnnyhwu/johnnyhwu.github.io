/* ==========================================================================
   DataSci Ocean — Client Interactions
   Theme toggle, Web Audio sound effects, Heart & Hit metrics, TOC scroll spy,
   Fold/Admonition toggle, Tabs, Code copy, Lightbox, and ⌘K Fuse Search.
   ========================================================================== */
(function () {
  'use strict';

  const root = document.documentElement;
  const MAX_USER_LIKES = 16;

  // ------------------------------------------------------------------------
  // 1. Theme Toggle (Light default, persisted in localStorage)
  // ------------------------------------------------------------------------
  const themeBtn = document.getElementById('dso-theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('dso-theme', next); } catch (e) {}
      playClickSound(next === 'dark' ? 420 : 580);
    });
  }

  // ------------------------------------------------------------------------
  // 2. Sound Effects (Web Audio API — zero audio files, Josh Comeau feel)
  // ------------------------------------------------------------------------
  let audioCtx = null;
  let isMuted = false;
  try { isMuted = localStorage.getItem('dso-muted') === 'true'; } catch (e) {}
  root.setAttribute('data-muted', String(isMuted));

  const muteBtn = document.getElementById('dso-sound-toggle');
  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      isMuted = !isMuted;
      root.setAttribute('data-muted', String(isMuted));
      try { localStorage.setItem('dso-muted', String(isMuted)); } catch (e) {}
      if (!isMuted) playClickSound(620);
    });
  }

  function getAudioCtx() {
    if (isMuted) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playClickSound(freq) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  function playHeartSound(step) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Ascending pentatonic pop as user clicks heart multiple times
    const baseFreq = 340 * Math.pow(1.055, Math.min(step, MAX_USER_LIKES));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.48, now + 0.09);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  // ------------------------------------------------------------------------
  // 3. Mobile Navigation Drawer
  // ------------------------------------------------------------------------
  const menuBtn = document.getElementById('dso-mobile-menu-btn');
  const drawer = document.getElementById('dso-mobile-drawer');
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', () => {
      const open = drawer.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
  }

  // ------------------------------------------------------------------------
  // 4. Reading Progress Bar + Sticky TOC Scroll Spy
  // ------------------------------------------------------------------------
  const progressBar = document.getElementById('dso-reading-progress');
  const articleMain = document.querySelector('.article-main');
  if (progressBar && articleMain) {
    const updateProgress = () => {
      const rect = articleMain.getBoundingClientRect();
      const total = Math.max(1, articleMain.offsetHeight - window.innerHeight * 0.7);
      const scrolled = Math.min(total, Math.max(0, -rect.top));
      progressBar.style.width = ((scrolled / total) * 100).toFixed(1) + '%';
    };
    window.addEventListener('scroll', updateProgress, { passive: true });
    updateProgress();
  }

  const tocLinks = Array.from(document.querySelectorAll('.toc-card nav a'));
  if ('IntersectionObserver' in window && tocLinks.length > 0) {
    const targets = tocLinks
      .map((a) => {
        const href = a.getAttribute('href') || '';
        return href.startsWith('#') ? document.getElementById(decodeURIComponent(href.slice(1))) : null;
      })
      .filter(Boolean);

    const setActive = (id) => {
      tocLinks.forEach((a) => {
        const match = decodeURIComponent((a.getAttribute('href') || '').slice(1)) === id;
        a.classList.toggle('active', match);
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(entry.target.id);
        });
      },
      { rootMargin: '-12% 0px -74% 0px', threshold: 0 }
    );
    targets.forEach((el) => observer.observe(el));
  }

  // Close mobile TOC after tapping a link
  const mobileToc = document.querySelector('.toc-mobile');
  if (mobileToc) {
    mobileToc.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => mobileToc.removeAttribute('open'));
    });
  }

  // ------------------------------------------------------------------------
  // 5. Fold / Admonition Toggle (Compatible with tests/check_fold.js)
  // ------------------------------------------------------------------------
  document.querySelectorAll('.details.admonition > .details-summary').forEach((summary) => {
    summary.addEventListener('click', () => {
      const box = summary.parentElement;
      const isOpen = box.classList.toggle('open');
      summary.setAttribute('aria-expanded', String(isOpen));
    });
  });

  // ------------------------------------------------------------------------
  // 6. Interactive Tabs Shortcode
  // ------------------------------------------------------------------------
  document.querySelectorAll('.dso-tabs').forEach((tabs) => {
    const buttons = Array.from(tabs.querySelectorAll('.dso-tab-btn'));
    const panels = Array.from(tabs.querySelectorAll('.dso-tabpanel'));
    const activate = (idx) => {
      buttons.forEach((b, i) => {
        b.setAttribute('aria-selected', String(i === idx));
        b.tabIndex = i === idx ? 0 : -1;
      });
      panels.forEach((p, i) => {
        if (i === idx) p.removeAttribute('hidden');
        else p.setAttribute('hidden', '');
      });
    };
    buttons.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        activate(idx);
        playClickSound(520);
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          const next = (idx + 1) % buttons.length;
          activate(next);
          buttons[next].focus();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          const prev = (idx - 1 + buttons.length) % buttons.length;
          activate(prev);
          buttons[prev].focus();
        }
      });
    });
  });

  // ------------------------------------------------------------------------
  // 7. Code Copy Buttons + Responsive Table Wrapping
  // ------------------------------------------------------------------------
  document.querySelectorAll('.content pre').forEach((pre) => {
    if (pre.classList.contains('mermaid') || pre.closest('.code-block-wrap')) return;
    const host = pre.closest('.highlight') || pre;
    if (host.parentElement && host.parentElement.classList.contains('code-block-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-block-wrap';
    host.parentNode.insertBefore(wrap, host);
    wrap.appendChild(host);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy-btn';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      const code = pre.querySelector('code') ? pre.querySelector('code').innerText : pre.innerText;
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'Copied!';
        playClickSound(640);
        setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
      } catch (e) {
        btn.textContent = 'Error';
      }
    });
    wrap.appendChild(btn);
  });

  document.querySelectorAll('.content table').forEach((table) => {
    if (table.closest('.highlight') || table.closest('.table-wrapper')) return;
    const wrap = document.createElement('div');
    wrap.className = 'table-wrapper';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  // ------------------------------------------------------------------------
  // 8. Native Dialog Lightbox for Article Images
  // ------------------------------------------------------------------------
  const lightbox = document.getElementById('dso-lightbox');
  const lightboxImg = document.getElementById('dso-lightbox-img');
  const lightboxCap = document.getElementById('dso-lightbox-caption');
  if (lightbox && lightboxImg) {
    document.querySelectorAll('.content .dso-figure img').forEach((img) => {
      img.addEventListener('click', () => {
        lightboxImg.src = img.currentSrc || img.src;
        lightboxImg.alt = img.alt || '';
        const fig = img.closest('figure');
        const cap = fig ? fig.querySelector('figcaption') : null;
        if (lightboxCap) lightboxCap.textContent = cap ? cap.textContent : (img.alt || '');
        lightbox.showModal();
      });
    });
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) lightbox.close();
    });
  }

  // ------------------------------------------------------------------------
  // 9. Heart Reaction + Hit Counter (Local immediate + Pluggable CF Worker)
  // ------------------------------------------------------------------------
  const metricsSlug = document.body.getAttribute('data-metrics-slug');
  const metricsApi = (window.DSO_CONFIG && window.DSO_CONFIG.metricsEndpoint) || '';
  const heartBtns = Array.from(document.querySelectorAll('[data-heart-btn]'));
  const hitEls = Array.from(document.querySelectorAll('[data-hit-count]'));

  if (metricsSlug && (heartBtns.length > 0 || hitEls.length > 0)) {
    const likeKey = 'dso-likes:' + metricsSlug;
    const hitKey = 'dso-hits:' + metricsSlug;
    let userLikes = 0;
    let totalLikes = 0;
    let totalHits = 1;

    try {
      userLikes = parseInt(localStorage.getItem(likeKey) || '0', 10) || 0;
      totalLikes = userLikes;
      totalHits = (parseInt(localStorage.getItem(hitKey) || '0', 10) || 0) + 1;
      localStorage.setItem(hitKey, String(totalHits));
    } catch (e) {}

    const renderMetrics = () => {
      const fillPct = Math.min(100, Math.round((userLikes / MAX_USER_LIKES) * 100));
      heartBtns.forEach((btn) => {
        btn.classList.toggle('liked', userLikes > 0);
        const countEl = btn.querySelector('[data-like-count]');
        if (countEl) countEl.textContent = totalLikes.toLocaleString();
        const clipRect = btn.querySelector('.heart-fill-rect');
        if (clipRect) {
          const y = 24 - (24 * fillPct) / 100;
          clipRect.setAttribute('y', y.toFixed(1));
          clipRect.setAttribute('height', ((24 * fillPct) / 100).toFixed(1));
        }
      });
      hitEls.forEach((el) => {
        el.textContent = totalHits.toLocaleString();
      });
    };

    renderMetrics();

    // Sync with Cloudflare Workers API if configured
    if (metricsApi) {
      fetch(`${metricsApi.replace(/\/$/, '')}/hit?slug=${encodeURIComponent(metricsSlug)}`, { method: 'POST' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          if (typeof data.hits === 'number') totalHits = data.hits;
          if (typeof data.likes === 'number') totalLikes = Math.max(data.likes, userLikes);
          renderMetrics();
        })
        .catch(() => {});
    }

    const spawnParticles = (btn) => {
      const colors = ['#e11d48', '#f59e0b', '#2563eb', '#7c3aed', '#10b981'];
      for (let i = 0; i < 6; i++) {
        const dot = document.createElement('span');
        dot.className = 'heart-particle';
        const angle = (Math.PI * 2 * i) / 6 + (Math.random() * 0.4 - 0.2);
        const dist = 24 + Math.random() * 18;
        dot.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
        dot.style.setProperty('--ty', `${Math.sin(angle) * dist}px`);
        dot.style.background = colors[i % colors.length];
        btn.appendChild(dot);
        setTimeout(() => dot.remove(), 620);
      }
    };

    heartBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (userLikes >= MAX_USER_LIKES) {
          playHeartSound(MAX_USER_LIKES);
          spawnParticles(btn);
          return;
        }
        userLikes += 1;
        totalLikes += 1;
        try { localStorage.setItem(likeKey, String(userLikes)); } catch (e) {}
        renderMetrics();
        playHeartSound(userLikes);
        spawnParticles(btn);
        btn.classList.add('pop');
        setTimeout(() => btn.classList.remove('pop'), 180);

        if (metricsApi) {
          fetch(`${metricsApi.replace(/\/$/, '')}/like?slug=${encodeURIComponent(metricsSlug)}`, { method: 'POST' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (data && typeof data.likes === 'number') {
                totalLikes = Math.max(totalLikes, data.likes);
                renderMetrics();
              }
            })
            .catch(() => {});
        }
      });
    });
  }

  // ------------------------------------------------------------------------
  // 10. ⌘K / / Search Modal (Lazy-loaded Fuse.js + index.json)
  // ------------------------------------------------------------------------
  const searchModal = document.getElementById('dso-search-modal');
  const searchInput = document.getElementById('dso-search-input');
  const searchResults = document.getElementById('dso-search-results');
  const searchTriggers = Array.from(document.querySelectorAll('[data-search-open]'));

  let fuseInstance = null;
  let searchLoading = false;

  async function ensureSearchReady() {
    if (fuseInstance || searchLoading) return;
    searchLoading = true;
    const indexUrl = (window.DSO_CONFIG && window.DSO_CONFIG.searchIndex) || '/index.json';
    try {
      if (!window.Fuse) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/lib/fuse/fuse.min.js';
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
      }
      const res = await fetch(indexUrl);
      const data = await res.json();
      fuseInstance = new window.Fuse(data, {
        keys: [
          { name: 'title', weight: 0.5 },
          { name: 'tags', weight: 0.2 },
          { name: 'categories', weight: 0.15 },
          { name: 'content', weight: 0.15 }
        ],
        threshold: 0.25,
        ignoreLocation: true,
        minMatchCharLength: 2
      });
      if (searchInput && searchInput.value.trim()) runSearch(searchInput.value.trim());
    } catch (e) {
      if (searchResults) searchResults.innerHTML = '<div class="search-empty">Search index unavailable.</div>';
    } finally {
      searchLoading = false;
    }
  }

  function runSearch(q) {
    if (!searchResults) return;
    if (!q) {
      searchResults.innerHTML = `<div class="search-empty">${searchResults.getAttribute('data-hint') || ''}</div>`;
      return;
    }
    if (!fuseInstance) {
      ensureSearchReady();
      return;
    }
    const hits = fuseInstance.search(q).slice(0, 12);
    if (hits.length === 0) {
      searchResults.innerHTML = `<div class="search-empty">${searchResults.getAttribute('data-empty') || 'No results.'}</div>`;
      return;
    }
    searchResults.innerHTML = hits
      .map(({ item }) => {
        const title = escapeHtml(item.title || '');
        const desc = escapeHtml(item.description || item.summary || '');
        const uri = escapeHtml(item.uri || '#');
        return `<a class="search-result-item" href="${uri}"><div class="search-result-title">${title}</div>${desc ? `<div class="search-result-desc">${desc}</div>` : ''}</a>`;
      })
      .join('');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function openSearch() {
    if (!searchModal) return;
    searchModal.showModal();
    ensureSearchReady();
    if (searchInput) {
      searchInput.focus();
      searchInput.select();
    }
  }

  searchTriggers.forEach((btn) => btn.addEventListener('click', openSearch));
  if (searchModal) {
    searchModal.addEventListener('click', (e) => {
      if (e.target === searchModal) searchModal.close();
    });
  }
  if (searchInput) {
    searchInput.addEventListener('input', (e) => runSearch(e.target.value.trim()));
  }
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearch();
    } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      e.preventDefault();
      openSearch();
    }
  });
})();
