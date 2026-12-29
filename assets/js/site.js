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
      window.dispatchEvent(new CustomEvent('dso:themechange', { detail: { theme: next } }));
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

  // 4. Reading Progress Bar + Floating Back-to-Top Ring + TOC Scroll Spy & Mobile TOC Sheet
  const progressBar = document.getElementById('dso-reading-progress');
  const backTopBtn = document.getElementById('dso-back-to-top');
  const backTopCircle = document.getElementById('dso-back-to-top-ring');
  const tocFab = document.getElementById('dso-toc-fab');
  const tocSheet = document.getElementById('dso-toc-sheet');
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

  if (tocFab && tocSheet) {
    tocFab.addEventListener('click', () => {
      tocSheet.showModal();
      const activeInSheet = tocSheet.querySelector('nav a.active');
      if (activeInSheet) activeInSheet.scrollIntoView({ block: 'center' });
    });
    tocSheet.addEventListener('click', (e) => {
      if (e.target === tocSheet) tocSheet.close();
    });
    tocSheet.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => tocSheet.close());
    });
  }

  const updateScrollUI = () => {
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / docH));
    if (progressBar) progressBar.style.width = (ratio * 100).toFixed(1) + '%';
    if (backTopBtn) backTopBtn.classList.toggle('visible', window.scrollY > 420);
    if (tocFab) tocFab.classList.toggle('visible', window.scrollY > 280);
    if (backTopCircle) backTopCircle.style.strokeDashoffset = String(ringCircumference * (1 - ratio));
  };
  window.addEventListener('scroll', updateScrollUI, { passive: true });
  updateScrollUI();

  const tocCard = document.querySelector('.toc-card');
  const tocLinks = Array.from(document.querySelectorAll('.toc-card nav a'));
  const sheetTocLinks = Array.from(document.querySelectorAll('#dso-toc-sheet nav a'));
  const allTocLinks = tocLinks.concat(sheetTocLinks);
  if ('IntersectionObserver' in window && tocLinks.length > 0) {
    const targets = tocLinks
      .map((a) => {
        const href = a.getAttribute('href') || '';
        return href.startsWith('#') ? document.getElementById(decodeURIComponent(href.slice(1))) : null;
      })
      .filter(Boolean);

    const setActive = (id) => {
      allTocLinks.forEach((a) => {
        const match = decodeURIComponent((a.getAttribute('href') || '').slice(1)) === id;
        a.classList.toggle('active', match);
      });
      if (tocCard) {
        const activeLink = tocCard.querySelector('nav a.active');
        if (activeLink) {
          const cardRect = tocCard.getBoundingClientRect();
          const linkRect = activeLink.getBoundingClientRect();
          if (linkRect.top < cardRect.top + 28) {
            tocCard.scrollTop -= (cardRect.top + 28 - linkRect.top);
          } else if (linkRect.bottom > cardRect.bottom - 28) {
            tocCard.scrollTop += (linkRect.bottom - (cardRect.bottom - 28));
          }
        }
      }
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

  // 8. Rich Dark Code Blocks (macOS header bar + language badge + Copy button) & Responsive Tables
  document.querySelectorAll('.content pre').forEach((pre) => {
    if (pre.classList.contains('mermaid') || pre.closest('.code-block-wrap')) return;
    const host = pre.closest('.highlight') || pre;
    if (host.parentElement && host.parentElement.classList.contains('code-block-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-block-wrap';

    const codeEl = host.querySelector('code[data-lang], code[class*="language-"]') || pre.querySelector('code');
    let lang = (codeEl && codeEl.getAttribute('data-lang')) || '';
    if (!lang && codeEl) {
      const m = (codeEl.className || '').match(/language-([a-z0-9+#._-]+)/i);
      if (m) lang = m[1];
    }
    const cleanLang = lang && lang.toLowerCase() !== 'fallback' && lang.toLowerCase() !== 'plaintext' ? lang.toUpperCase() : '';

    const bar = document.createElement('div');
    bar.className = 'code-block-bar';
    const leftGroup = document.createElement('div');
    leftGroup.className = 'code-bar-left';
    leftGroup.innerHTML = '<div class="code-dots"><span></span><span></span><span></span></div>';
    if (cleanLang) {
      const langBadge = document.createElement('span');
      langBadge.className = 'code-lang-badge';
      langBadge.textContent = cleanLang;
      leftGroup.appendChild(langBadge);
    }
    bar.appendChild(leftGroup);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy-btn';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      const code = codeEl ? codeEl.innerText : pre.innerText;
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

  // Horizontal scroll fade hints for wide tables and display math. One shared resize listener re-syncs every bound
  // element (instead of one window listener per table / formula).
  const scrollHintSyncs = [];
  function bindScrollHints() {
    const scrollables = document.querySelectorAll('.content .table-wrapper, .content .katex-display');
    scrollables.forEach((el) => {
      if (el.dataset.scrollHintBound) return;
      el.dataset.scrollHintBound = '1';
      const sync = () => {
        const overflow = el.scrollWidth - el.clientWidth > 6;
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
        el.classList.toggle('has-scroll-right', overflow && !atEnd);
        el.classList.toggle('has-scroll-left', overflow && el.scrollLeft > 4);
      };
      el.addEventListener('scroll', sync, { passive: true });
      scrollHintSyncs.push(sync);
      sync();
    });
  }
  window.addEventListener('resize', () => scrollHintSyncs.forEach((sync) => sync()), { passive: true });
  bindScrollHints();
  // Formula widths change once the KaTeX fonts arrive.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => scrollHintSyncs.forEach((sync) => sync()));

  // 9. Native Dialog Lightbox (Images + Pure-Vector SVG Diagrams + 1x/1.8x Zoom)
  const lightbox = document.getElementById('dso-lightbox');
  const lightboxStage = document.getElementById('dso-lightbox-stage');
  const lightboxImg = document.getElementById('dso-lightbox-img');
  const lightboxSvg = document.getElementById('dso-lightbox-svg');
  const lightboxCap = document.getElementById('dso-lightbox-caption');
  const lightboxZoomBtn = document.getElementById('dso-lightbox-zoom');

  function setLightboxZoom(zoomed) {
    if (!lightbox || !lightboxStage) return;
    lightbox.classList.toggle('is-zoomed', zoomed);
    if (lightboxZoomBtn) {
      lightboxZoomBtn.setAttribute('aria-pressed', String(zoomed));
      lightboxZoomBtn.textContent = zoomed ? '180%' : '100%';
      lightboxZoomBtn.title = zoomed
        ? (lightboxZoomBtn.getAttribute('data-zoom-out') || 'Reset zoom')
        : (lightboxZoomBtn.getAttribute('data-zoom-in') || 'Zoom in');
    }
    if (!zoomed) {
      lightboxStage.scrollLeft = 0;
      lightboxStage.scrollTop = 0;
    }
  }

  if (lightbox && lightboxImg) {
    const toggleZoom = () => setLightboxZoom(!lightbox.classList.contains('is-zoomed'));
    [lightboxZoomBtn, lightboxImg, lightboxSvg].forEach((el) => { if (el) el.addEventListener('click', toggleZoom); });
    lightbox.addEventListener('close', () => setLightboxZoom(false));

    document.querySelectorAll('.content .dso-figure img').forEach((img) => {
      img.addEventListener('click', () => {
        setLightboxZoom(false);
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
        setLightboxZoom(false);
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

  // 10. Sparkle Heart + Hit Counter (supports historical GSC base hits + live D1 Worker)
  const metricsSlug = document.body.getAttribute('data-metrics-slug');
  const baseHits = parseInt(document.body.getAttribute('data-base-hits') || '0', 10) || 0;
  // Local previews (hugo server, the E2E static server) and automated browsers (Playwright / WebDriver set
  // navigator.webdriver) must never write hits / likes into the production D1 counters: they fall back to the
  // localStorage-only mode below, exactly like a build without a metrics endpoint.
  const isLocalOrAutomated = (() => {
    try {
      const host = String(window.location.hostname || '').toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') return true;
      return navigator.webdriver === true;
    } catch (e) {
      return false;
    }
  })();
  // The author opt-out (?dso_metrics=off, see metrics.js) keeps this browser out of the public counters too: it may
  // still read the totals, but never writes a hit or a like.
  const metricsOff = !!(window.dsoMetrics && window.dsoMetrics.isOff());
  const track = (window.dsoMetrics && window.dsoMetrics.track) || (() => {});
  const metricsApi = isLocalOrAutomated ? '' : ((window.DSO_CONFIG && window.DSO_CONFIG.metricsEndpoint) || '');
  const heartBtns = Array.from(document.querySelectorAll('[data-heart-btn]'));
  const hitEls = Array.from(document.querySelectorAll('[data-hit-count]'));

  if (metricsSlug && (heartBtns.length > 0 || hitEls.length > 0)) {
    const apiBase = metricsApi.replace(/\/$/, '');
    const likeKey = 'dso-likes:' + metricsSlug;
    const hitKey = 'dso-hits:' + metricsSlug;
    const sessionHitKey = 'dso-hit-sent:' + metricsSlug;
    let userLikes = 0;
    let totalLikes = 0;
    let totalHits = baseHits;

    try {
      // data-metrics-slug is language-neutral (zh-TW and en share one counter). Fold the reader's own likes
      // stored under the old per-language key (e.g. "dso-likes:en/paper-intro/mem0") into the shared key once.
      const pageSlug = window.location.pathname.replace(/^\/+|\/+$/g, '');
      if (pageSlug && pageSlug !== metricsSlug) {
        const legacyLikeKey = 'dso-likes:' + pageSlug;
        const legacyLikes = parseInt(localStorage.getItem(legacyLikeKey) || '0', 10) || 0;
        if (legacyLikes > 0) {
          const current = parseInt(localStorage.getItem(likeKey) || '0', 10) || 0;
          localStorage.setItem(likeKey, String(Math.min(MAX_USER_LIKES, Math.max(current, legacyLikes))));
        }
        localStorage.removeItem(legacyLikeKey);
      }
      userLikes = parseInt(localStorage.getItem(likeKey) || '0', 10) || 0;
      totalLikes = userLikes;
      if (!metricsApi) {
        const localHits = (parseInt(localStorage.getItem(hitKey) || '0', 10) || 0) + 1;
        localStorage.setItem(hitKey, String(localHits));
        totalHits = baseHits + localHits;
      } else {
        totalHits = baseHits + 1;
      }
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
      let alreadyCounted = false;
      try { alreadyCounted = sessionStorage.getItem(sessionHitKey) === '1'; } catch (e) {}

      const hitParams = new URLSearchParams({ slug: metricsSlug });
      if (!alreadyCounted) {
        try {
          const pageParams = new URLSearchParams(window.location.search);
          const utmLimits = { utm_source: 48, utm_medium: 48, utm_campaign: 80, utm_content: 64 };
          Object.entries(utmLimits).forEach(([key, maxLen]) => {
            const val = (pageParams.get(key) || '').trim();
            if (val) hitParams.set(key, val.slice(0, maxLen));
          });
        } catch (e) {}
      }

      const readOnly = alreadyCounted || metricsOff;
      const hitUrl = readOnly
        ? `${apiBase}/metrics?slug=${encodeURIComponent(metricsSlug)}`
        : `${apiBase}/hit?${hitParams.toString()}`;
      const hitOpts = readOnly ? { method: 'GET' } : { method: 'POST' };

      fetch(hitUrl, hitOpts)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          if (!readOnly) {
            try { sessionStorage.setItem(sessionHitKey, '1'); } catch (e) {}
          }
          if (typeof data.hits === 'number') totalHits = baseHits + data.hits;
          if (typeof data.likes === 'number') totalLikes = Math.max(data.likes, userLikes);
          renderMetrics();
        })
        .catch(() => {});
    }

    let pendingLikes = 0;
    let likeFlushTimer = null;

    const flushLikes = (useKeepalive = false) => {
      if (!metricsApi || metricsOff || pendingLikes <= 0) return;
      const delta = pendingLikes;
      pendingLikes = 0;
      if (likeFlushTimer) {
        clearTimeout(likeFlushTimer);
        likeFlushTimer = null;
      }
      const url = `${apiBase}/like?slug=${encodeURIComponent(metricsSlug)}&delta=${delta}`;
      fetch(url, { method: 'POST', keepalive: useKeepalive })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && typeof data.likes === 'number') {
            totalLikes = Math.max(totalLikes, data.likes);
            renderMetrics();
          }
        })
        .catch(() => {
          pendingLikes += delta;
        });
    };

    if (metricsApi) {
      window.addEventListener('pagehide', () => flushLikes(true));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushLikes(true);
      });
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
          pendingLikes += 1;
          if (likeFlushTimer) clearTimeout(likeFlushTimer);
          if (userLikes >= MAX_USER_LIKES) {
            flushLikes(false);
          } else {
            likeFlushTimer = setTimeout(() => flushLikes(false), 600);
          }
        }
      });
    });
  }

  // 11. ⌘K Search Modal (with ↑/↓/Enter keyboard navigation + match highlight + category badge)
  const searchModal = document.getElementById('dso-search-modal');
  const searchInput = document.getElementById('dso-search-input');
  const searchResults = document.getElementById('dso-search-results');
  const searchTriggers = Array.from(document.querySelectorAll('[data-search-open]'));

  let fuseInstance = null;
  let searchLoading = false;
  let activeSearchIdx = -1;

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

  function highlightTerms(text, query) {
    const safe = escapeHtml(text || '');
    const tokens = String(query || '').trim().split(/\s+/).filter((t) => t.length >= 2);
    if (tokens.length === 0) return safe;
    const pattern = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    try {
      return safe.replace(new RegExp(`(${pattern})`, 'gi'), '<mark class="search-hl">$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  function setActiveSearchItem(idx) {
    if (!searchResults) return;
    const items = Array.from(searchResults.querySelectorAll('.search-result-item'));
    if (items.length === 0) { activeSearchIdx = -1; return; }
    activeSearchIdx = ((idx % items.length) + items.length) % items.length;
    items.forEach((el, i) => {
      const isAct = i === activeSearchIdx;
      el.classList.toggle('is-active', isAct);
      el.setAttribute('aria-selected', String(isAct));
      if (isAct) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function runSearch(q) {
    if (!searchResults) return;
    activeSearchIdx = -1;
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
        const title = highlightTerms(item.title || '', q);
        const desc = highlightTerms(item.description || item.summary || '', q);
        const uri = escapeHtml(item.uri || '#');
        const cat = escapeHtml(item.category || '');
        const catLabel = escapeHtml(item.categoryLabel || '');
        const date = escapeHtml(item.date || '');
        const metaHtml = (catLabel || date)
          ? `<div class="search-result-meta">${catLabel ? `<span class="badge-cat cat-${cat}">${catLabel}</span>` : ''}${date ? `<span class="search-result-date">${date}</span>` : ''}</div>`
          : '';
        return `<a class="search-result-item" href="${uri}">${metaHtml}<div class="search-result-title">${title}</div>${desc ? `<div class="search-result-desc">${desc}</div>` : ''}</a>`;
      })
      .join('');
    setActiveSearchItem(0);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function openSearch() {
    if (!searchModal) return;
    if (!searchModal.open) searchModal.showModal();
    ensureSearchReady();
    if (searchInput) {
      searchInput.focus();
      requestAnimationFrame(() => {
        searchInput.focus();
        searchInput.select();
      });
      setTimeout(() => {
        if (searchModal.open && document.activeElement !== searchInput) {
          searchInput.focus();
        }
      }, 30);
    }
  }

  searchTriggers.forEach((btn) => btn.addEventListener('click', openSearch));
  if (searchModal) searchModal.addEventListener('click', (e) => { if (e.target === searchModal) searchModal.close(); });
  if (searchInput) {
    searchInput.addEventListener('input', (e) => runSearch(e.target.value.trim()));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveSearchItem(activeSearchIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveSearchItem(activeSearchIdx - 1);
      } else if (e.key === 'Enter' && searchResults) {
        const active = searchResults.querySelector('.search-result-item.is-active') || searchResults.querySelector('.search-result-item');
        if (active && active.href) {
          e.preventDefault();
          window.location.href = active.href;
        }
      }
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchModal && searchModal.open) {
      e.preventDefault();
      searchModal.close();
    } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      e.stopPropagation();
      openSearch();
    } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName) && !document.activeElement.isContentEditable) {
      e.preventDefault();
      openSearch();
    }
  }, true);

  // Close companion media dropdowns when clicking outside
  document.addEventListener('click', (e) => {
    document.querySelectorAll('.companion-dropdown[open]').forEach((dd) => {
      if (!dd.contains(e.target)) dd.removeAttribute('open');
    });
  });

  // 12. Home Curated Cluster Expand / Collapse (scrollable list inside card)
  document.querySelectorAll('.cluster-expand-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = btn.closest('.cluster-card');
      if (!card) return;
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      const next = !expanded;
      card.classList.toggle('is-expanded', next);
      card.querySelectorAll('.cluster-extra').forEach((li) => {
        if (next) li.removeAttribute('hidden');
        else li.setAttribute('hidden', '');
      });
      if (!next) {
        const list = card.querySelector('.cluster-post-list');
        if (list) list.scrollTop = 0;
      }
      btn.setAttribute('aria-expanded', String(next));
      const labelSpan = btn.querySelector('span:first-child');
      const chevron = btn.querySelector('.cluster-expand-chevron');
      if (labelSpan) labelSpan.textContent = next ? (btn.getAttribute('data-collapse-label') || 'Show less') : (btn.getAttribute('data-expand-label') || 'Show more');
      if (chevron) chevron.textContent = next ? '↑' : '↓';
      playTone(next ? 587.33 : 440, 0.05, 'sine');
    });
  });

  // 13. End-of-article spread row: copy link + Threads / X. Threads / X are <button>s that build the intent URL on
  // click (no "share" class names, no intent <a href>s), so ad-block social filters do not hide the row.
  document.querySelectorAll('[data-end-spread]').forEach((row) => {
    const title = row.getAttribute('data-end-title') || document.title;
    const url = row.getAttribute('data-end-url') || (window.location.origin + window.location.pathname);
    row.querySelectorAll('[data-end-action="threads"], [data-end-action="x"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = btn.getAttribute('data-end-action') === 'threads'
          ? 'https://www.threads.net/intent/post?text=' + encodeURIComponent(`${title} ${url}`)
          : 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(title) + '&url=' + encodeURIComponent(url);
        window.open(u, '_blank', 'noopener,noreferrer');
      });
    });
  });
  document.querySelectorAll('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = window.location.origin + window.location.pathname;
      const labelSpan = btn.querySelector('span');
      const orig = btn.getAttribute('data-label') || 'Copy link';
      const copied = btn.getAttribute('data-copied') || 'Copied';
      try {
        await navigator.clipboard.writeText(url);
        btn.classList.add('is-copied');
        if (labelSpan) labelSpan.textContent = copied + ' ✓';
        playTone(659.25, 0.07, 'sine');
        setTimeout(() => {
          btn.classList.remove('is-copied');
          if (labelSpan) labelSpan.textContent = orig;
        }, 1800);
      } catch (e) {}
    });
  });

  // 14. Home Subtitle Typewriter Effect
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

  // 15. Newsletter Subscription (Kit AJAX submit with native form fallback)
  document.querySelectorAll('[data-newsletter-form]').forEach(form => {
    const btn = form.querySelector('[data-newsletter-btn]');
    const btnSpan = btn?.querySelector('span');
    const input = form.querySelector('input[type="email"]');
    const statusEl = form.querySelector('[data-newsletter-status]');
    const origLabel = btnSpan?.textContent || '';
    const place = document.body.getAttribute('data-post-key') ? 'post' : 'home';

    form.addEventListener('submit', async (e) => {
      if (!window.fetch || !input || !input.value.trim()) return;
      e.preventDefault();

      if (btn) btn.disabled = true;
      if (btnSpan && form.dataset.msgSubmitting) {
        btnSpan.textContent = form.dataset.msgSubmitting;
      }
      if (statusEl) {
        statusEl.hidden = true;
        statusEl.className = 'newsletter-status';
      }

      try {
        const res = await fetch(form.action, {
          method: 'POST',
          body: new FormData(form),
          headers: { Accept: 'application/json' },
        });
        const data = await res.json().catch(() => null);
        if (res.ok && (!data || data.status !== 'failed')) {
          if (statusEl) {
            statusEl.textContent = form.dataset.msgSuccess || 'Subscribed!';
            statusEl.classList.add('is-success');
            statusEl.hidden = false;
          }
          track('newsletter_submit', { label: place });
          input.value = '';
          playTone(659.25, 0.08, 'sine');
        } else {
          throw new Error('kit-rejected');
        }
      } catch (err) {
        if (err && err.message === 'kit-rejected') {
          if (statusEl) {
            statusEl.textContent = form.dataset.msgError || 'Something went wrong.';
            statusEl.classList.add('is-error');
            statusEl.hidden = false;
          }
        } else {
          // Network/CORS fallback: submit natively to Kit (outcome unknown here, hence its own label)
          track('newsletter_submit', { label: `${place}-native` });
          form.submit();
          return;
        }
      } finally {
        if (btn) btn.disabled = false;
        if (btnSpan) btnSpan.textContent = origLabel;
      }
    });
  });
})();
