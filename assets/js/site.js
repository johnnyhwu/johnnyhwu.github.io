/* ==========================================================================
   DataSci Ocean — Client Interactions (v2 Polished)
   Pentatonic Web Audio sounds, Sparkle Heart, Heading Anchors, Progress Ring,
   Theme Toggle, TOC Scroll Spy, Fold/Tabs, Code Copy, Lightbox, ⌘K Search.
   ========================================================================== */
(function () {
  'use strict';

  const root = document.documentElement;
  const MAX_USER_LIKES = 16;

  // 1. Theme Toggle
  const themeBtn = document.getElementById('dso-theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('dso-theme', next); } catch (e) {}
      playTone(next === 'dark' ? 392 : 587.33, 0.08, 'sine');
    });
  }

  // 2. Web Audio API Synthesizer (Major Pentatonic Scale for Heart Clicks)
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
      if (!isMuted) playTone(659.25, 0.08, 'sine');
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

  function playTone(freq, dur, type) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + dur);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.02);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  const PENTATONIC = [
    523.25, 587.33, 659.25, 783.99, 880.0,
    1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
    1046.5, 1174.66, 1318.51, 1567.98, 1760.0, 2093.0
  ];

  function playHeartSound(step) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const idx = Math.max(0, Math.min(step - 1, PENTATONIC.length - 1));
    playTone(PENTATONIC[idx], 0.11, 'triangle');
    if (step === MAX_USER_LIKES) {
      // Celebratory chord on reaching 16/16
      setTimeout(() => playTone(1318.51, 0.18, 'sine'), 60);
      setTimeout(() => playTone(1567.98, 0.22, 'sine'), 120);
      setTimeout(() => playTone(2093.0, 0.28, 'sine'), 180);
    }
  }

  // 3. Mobile Drawer
  const menuBtn = document.getElementById('dso-mobile-menu-btn');
  const drawer = document.getElementById('dso-mobile-drawer');
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', () => {
      const open = drawer.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
  }

  // 4. Reading Progress Bar + Floating Back-to-Top Ring + TOC Scroll Spy
  const progressBar = document.getElementById('dso-reading-progress');
  const backTopBtn = document.getElementById('dso-back-to-top');
  const backTopCircle = document.getElementById('dso-back-to-top-ring');
  const ringCircumference = 2 * Math.PI * 20;

  if (backTopCircle) {
    backTopCircle.style.strokeDasharray = String(ringCircumference);
    backTopCircle.style.strokeDashoffset = String(ringCircumference);
  }

  if (backTopBtn) {
    backTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      playTone(587.33, 0.07, 'sine');
    });
  }

  const updateScrollUI = () => {
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / docH));
    if (progressBar) progressBar.style.width = (ratio * 100).toFixed(1) + '%';
    if (backTopBtn) backTopBtn.classList.toggle('visible', window.scrollY > 420);
    if (backTopCircle) backTopCircle.style.strokeDashoffset = String(ringCircumference * (1 - ratio));
  };
  window.addEventListener('scroll', updateScrollUI, { passive: true });
  updateScrollUI();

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

  const mobileToc = document.querySelector('.toc-mobile');
  if (mobileToc) {
    mobileToc.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => mobileToc.removeAttribute('open'));
    });
  }

  // 5. Heading # Anchor Links
  document.querySelectorAll('.content h2[id], .content h3[id]').forEach((h) => {
    const a = document.createElement('a');
    a.className = 'heading-anchor';
    a.href = '#' + h.id;
    a.textContent = '#';
    a.setAttribute('aria-label', 'Copy section link');
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const url = window.location.origin + window.location.pathname + '#' + h.id;
      history.replaceState(null, '', '#' + h.id);
      if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
      playTone(659.25, 0.06, 'sine');
      a.textContent = '✓';
      setTimeout(() => { a.textContent = '#'; }, 1200);
    });
    h.appendChild(a);
  });

  // 6. Fold / Admonition Toggle (Compatible with tests/check_fold.js)
  document.querySelectorAll('.details.admonition > .details-summary').forEach((summary) => {
    summary.addEventListener('click', () => {
      const box = summary.parentElement;
      const isOpen = box.classList.toggle('open');
      summary.setAttribute('aria-expanded', String(isOpen));
      playTone(isOpen ? 523.25 : 440, 0.05, 'sine');
    });
  });

  // 7. Interactive Tabs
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
      btn.addEventListener('click', () => { activate(idx); playTone(523.25, 0.06, 'sine'); });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); const n = (idx + 1) % buttons.length; activate(n); buttons[n].focus(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); const p = (idx - 1 + buttons.length) % buttons.length; activate(p); buttons[p].focus(); }
      });
    });
  });

  // 8. Rich Dark Code Blocks (macOS header bar + Copy button) & Responsive Tables
  document.querySelectorAll('.content pre').forEach((pre) => {
    if (pre.classList.contains('mermaid') || pre.closest('.code-block-wrap')) return;
    const host = pre.closest('.highlight') || pre;
    if (host.parentElement && host.parentElement.classList.contains('code-block-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-block-wrap';

    const bar = document.createElement('div');
    bar.className = 'code-block-bar';
    bar.innerHTML = '<div class="code-dots"><span></span><span></span><span></span></div>';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy-btn';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      const code = pre.querySelector('code') ? pre.querySelector('code').innerText : pre.innerText;
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'Copied!';
        playTone(659.25, 0.07, 'sine');
        setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
      } catch (e) {
        btn.textContent = 'Error';
      }
    });
    bar.appendChild(btn);

    host.parentNode.insertBefore(wrap, host);
    wrap.appendChild(bar);
    wrap.appendChild(host);
  });

  document.querySelectorAll('.content table').forEach((table) => {
    if (table.closest('.highlight') || table.closest('.table-wrapper')) return;
    const wrap = document.createElement('div');
    wrap.className = 'table-wrapper';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  // 9. Native Dialog Lightbox (Images + Pure-Vector SVG Diagrams)
  const lightbox = document.getElementById('dso-lightbox');
  const lightboxImg = document.getElementById('dso-lightbox-img');
  const lightboxSvg = document.getElementById('dso-lightbox-svg');
  const lightboxCap = document.getElementById('dso-lightbox-caption');
  if (lightbox && lightboxImg) {
    document.querySelectorAll('.content .dso-figure img').forEach((img) => {
      img.addEventListener('click', () => {
        if (lightboxSvg) { lightboxSvg.hidden = true; lightboxSvg.innerHTML = ''; }
        lightboxImg.hidden = false;
        lightboxImg.src = img.currentSrc || img.src;
        lightboxImg.alt = img.alt || '';
        const fig = img.closest('figure');
        const cap = fig ? fig.querySelector('figcaption') : null;
        if (lightboxCap) lightboxCap.textContent = cap ? cap.textContent : (img.alt || '');
        lightbox.showModal();
      });
    });

    document.querySelectorAll('.content .diagram-box .diagram-canvas').forEach((canvas) => {
      canvas.addEventListener('click', () => {
        if (!lightboxSvg) return;
        const desktopSvg = canvas.querySelector('.svg-desktop svg');
        const fallbackSvg = canvas.querySelector('svg');
        const isDesktop = window.innerWidth >= 768;
        const targetSvg = (isDesktop && desktopSvg) ? desktopSvg : (canvas.querySelector('.svg-mobile svg') || fallbackSvg);
        if (!targetSvg) return;
        lightboxImg.hidden = true;
        lightboxImg.src = '';
        lightboxSvg.innerHTML = '';
        lightboxSvg.appendChild(targetSvg.cloneNode(true));
        lightboxSvg.hidden = false;
        const fig = canvas.closest('figure');
        const cap = fig ? fig.querySelector('figcaption') : null;
        if (lightboxCap) lightboxCap.textContent = cap ? cap.textContent : '';
        lightbox.showModal();
      });
    });

    lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });
  }

  // 10. Sparkle Heart + Hit Counter (supports historical GSC base hits + live KV)
  const metricsSlug = document.body.getAttribute('data-metrics-slug');
  const baseHits = parseInt(document.body.getAttribute('data-base-hits') || '0', 10) || 0;
  const metricsApi = (window.DSO_CONFIG && window.DSO_CONFIG.metricsEndpoint) || '';
  const heartBtns = Array.from(document.querySelectorAll('[data-heart-btn]'));
  const hitEls = Array.from(document.querySelectorAll('[data-hit-count]'));

  if (metricsSlug && (heartBtns.length > 0 || hitEls.length > 0)) {
    const likeKey = 'dso-likes:' + metricsSlug;
    const hitKey = 'dso-hits:' + metricsSlug;
    let userLikes = 0;
    let totalLikes = 0;
    let totalHits = baseHits + 1;

    try {
      userLikes = parseInt(localStorage.getItem(likeKey) || '0', 10) || 0;
      totalLikes = userLikes;
      const localHits = (parseInt(localStorage.getItem(hitKey) || '0', 10) || 0) + 1;
      localStorage.setItem(hitKey, String(localHits));
      totalHits = baseHits + localHits;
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
      hitEls.forEach((el) => { el.textContent = totalHits.toLocaleString(); });
    };

    renderMetrics();

    if (metricsApi) {
      fetch(`${metricsApi.replace(/\/$/, '')}/hit?slug=${encodeURIComponent(metricsSlug)}`, { method: 'POST' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          if (typeof data.hits === 'number') totalHits = baseHits + data.hits;
          if (typeof data.likes === 'number') totalLikes = Math.max(data.likes, userLikes);
          renderMetrics();
        })
        .catch(() => {});
    }

    const spawnParticles = (btn, count) => {
      const colors = ['#be2b49', '#dda642', '#076876', '#1f8a8d', '#69b4aa', '#e5b354'];
      for (let i = 0; i < count; i++) {
        const dot = document.createElement('span');
        dot.className = 'heart-particle';
        const angle = (Math.PI * 2 * i) / count + (Math.random() * 0.35 - 0.175);
        const dist = 26 + Math.random() * 24;
        dot.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
        dot.style.setProperty('--ty', `${Math.sin(angle) * dist}px`);
        dot.style.background = colors[i % colors.length];
        btn.appendChild(dot);
        setTimeout(() => dot.remove(), 680);
      }
      const plus = document.createElement('span');
      plus.className = 'heart-float-plus';
      plus.textContent = count > 8 ? 'MAX ♥' : '+1';
      btn.appendChild(plus);
      setTimeout(() => plus.remove(), 680);
    };

    heartBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (userLikes >= MAX_USER_LIKES) {
          playHeartSound(MAX_USER_LIKES);
          spawnParticles(btn, 12);
          return;
        }
        userLikes += 1;
        totalLikes += 1;
        try { localStorage.setItem(likeKey, String(userLikes)); } catch (e) {}
        renderMetrics();
        playHeartSound(userLikes);
        spawnParticles(btn, userLikes === MAX_USER_LIKES ? 14 : 7);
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

  // 11. ⌘K Search Modal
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
    if (!fuseInstance) { ensureSearchReady(); return; }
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
    if (searchInput) { searchInput.focus(); searchInput.select(); }
  }

  searchTriggers.forEach((btn) => btn.addEventListener('click', openSearch));
  if (searchModal) searchModal.addEventListener('click', (e) => { if (e.target === searchModal) searchModal.close(); });
  if (searchInput) searchInput.addEventListener('input', (e) => runSearch(e.target.value.trim()));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchModal && searchModal.open) {
      e.preventDefault();
      searchModal.close();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearch();
    } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      e.preventDefault();
      openSearch();
    }
  });

  // 12. Home Subtitle Typewriter Effect
  const twEl = document.querySelector('[data-typewriter]');
  if (twEl && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const fullText = (twEl.textContent || '').trim();
    if (fullText.length > 0) {
      const h = twEl.getBoundingClientRect().height;
      if (h > 0) twEl.style.minHeight = `${Math.ceil(h)}px`;
      twEl.textContent = '';
      const textSpan = document.createElement('span');
      const cursor = document.createElement('span');
      cursor.className = 'typewriter-cursor';
      cursor.setAttribute('aria-hidden', 'true');
      twEl.appendChild(textSpan);
      twEl.appendChild(cursor);

      const isCJK = /[\u4e00-\u9fff]/.test(fullText);
      const stepMs = isCJK ? 55 : 28;
      let idx = 0;
      const tick = () => {
        idx += 1;
        textSpan.textContent = fullText.slice(0, idx);
        if (idx < fullText.length) {
          setTimeout(tick, stepMs);
        }
      };
      setTimeout(tick, 220);
    }
  }
})();
