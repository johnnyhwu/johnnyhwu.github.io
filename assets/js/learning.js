/* ==========================================================================
   DataSci Ocean — Interactive Learning (v1 + v2 sign-in sync)
   Progress Store (localStorage 'dso-learning-v1' + sync adapters), Mark as Done,
   end-of-article Quiz, perfect-score celebrations (4 canvas effects), quiz sharing, next-post pick, /roadmap/ page,
   anonymous event beacons (POST /event on the metrics Worker), the first-done sign-in nudge, and the
   cloud progress sync for signed-in readers (POST /api/progress/merge, PUT /api/progress). Sign-in state
   itself comes from auth.js (window.dsoAuth + the 'dso:auth-change' event). If the API is
   unreachable everything silently stays in local-only mode.
   Nothing here ever marks a post done because the reader scrolled: only an
   explicit click on a Mark-as-Done button or a perfect quiz does.
   ========================================================================== */
(function () {
  'use strict';

  const root = document.documentElement;
  const CONFIG = window.DSO_CONFIG || {};
  const I18N = CONFIG.i18n || {};
  const LANG = CONFIG.lang === 'en' ? 'en' : 'zh-tw';
  const STORE_KEY = 'dso-learning-v1';
  const prefersReducedMotion = () =>
    !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function t(key, vars) {
    let s = I18N[key] || '';
    if (vars) Object.keys(vars).forEach((k) => { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  /* ------------------------------------------------------------------------
     1. Progress Store
     Shape: { v: 1, updatedAt, posts: { '<section>/<slug>': {
       done: bool, doneAt: ISO, quiz: { best, total, perfect, attempts, at } } } }
     ------------------------------------------------------------------------ */
  const Store = (function () {
    let memory = null; // fallback when localStorage is unavailable (private mode, blocked storage)
    const listeners = new Set();
    const syncAdapters = [];
    const dirtyKeys = new Set();
    let pushTimer = null;

    function empty() { return { v: 1, updatedAt: null, posts: {} }; }

    function read() {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (!raw) return memory ? JSON.parse(JSON.stringify(memory)) : empty();
        const data = JSON.parse(raw);
        if (!data || data.v !== 1 || typeof data.posts !== 'object' || data.posts === null) return empty();
        return data;
      } catch (e) {
        return memory ? JSON.parse(JSON.stringify(memory)) : empty();
      }
    }

    // changedKeys: the posts this write touched (pushed to sync adapters); null = nothing to push.
    function write(state, changedKeys) {
      state.updatedAt = new Date().toISOString();
      memory = state;
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
      notify();
      if (changedKeys) schedulePush(changedKeys);
    }

    function notify() { listeners.forEach((fn) => { try { fn(); } catch (e) {} }); }

    function flushPush() {
      clearTimeout(pushTimer);
      pushTimer = null;
      if (syncAdapters.length === 0 || dirtyKeys.size === 0) return;
      const keys = Array.from(dirtyKeys);
      dirtyKeys.clear();
      const state = read();
      syncAdapters.forEach((a) => {
        if (a && typeof a.push === 'function') {
          try { Promise.resolve(a.push(JSON.parse(JSON.stringify(state)), keys)).catch(() => {}); } catch (e) {}
        }
      });
    }

    function schedulePush(keys) {
      if (syncAdapters.length === 0) return;
      keys.forEach((k) => dirtyKeys.add(k));
      clearTimeout(pushTimer);
      pushTimer = setTimeout(flushPush, 600);
    }

    // Leaving the page right after Mark as Done must not lose the push (adapters use fetch keepalive).
    window.addEventListener('pagehide', () => { if (pushTimer) flushPush(); });

    function entry(state, key) {
      if (!state.posts[key]) state.posts[key] = { done: false, doneAt: null, quiz: null };
      return state.posts[key];
    }

    // Union merge, same rule as the Worker's POST /api/progress/merge: a post stays done / aced if
    // either side says so, the best quiz score and attempt count win.
    function merge(local, remote) {
      const out = JSON.parse(JSON.stringify(local || empty()));
      if (!remote || typeof remote.posts !== 'object' || remote.posts === null) return out;
      Object.keys(remote.posts).forEach((key) => {
        const r = remote.posts[key];
        if (!r || typeof r !== 'object') return;
        const l = out.posts[key];
        if (!l) { out.posts[key] = JSON.parse(JSON.stringify(r)); return; }
        if (r.done && !l.done) { l.done = true; l.doneAt = r.doneAt || l.doneAt || null; }
        if (r.quiz) {
          if (!l.quiz) l.quiz = JSON.parse(JSON.stringify(r.quiz));
          else {
            l.quiz.best = Math.max(l.quiz.best || 0, r.quiz.best || 0);
            l.quiz.total = Math.max(l.quiz.total || 0, r.quiz.total || 0);
            l.quiz.perfect = !!(l.quiz.perfect || r.quiz.perfect);
            l.quiz.attempts = Math.max(l.quiz.attempts || 0, r.quiz.attempts || 0);
          }
        }
      });
      return out;
    }

    window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) notify(); });

    return {
      key: STORE_KEY,
      all: read,
      get(key) { return read().posts[key] || null; },
      isDone(key) { const p = read().posts[key]; return !!(p && p.done); },
      isAced(key) { const p = read().posts[key]; return !!(p && p.quiz && p.quiz.perfect); },
      setDone(key, done) {
        if (!key) return;
        const s = read();
        const e = entry(s, key);
        e.done = !!done;
        e.doneAt = new Date().toISOString();
        write(s, [key]);
      },
      recordQuiz(key, score, total) {
        if (!key) return;
        const s = read();
        const e = entry(s, key);
        const prev = e.quiz || { best: 0, total, perfect: false, attempts: 0 };
        e.quiz = {
          best: Math.max(prev.best || 0, score),
          total,
          perfect: !!(prev.perfect || (total > 0 && score === total)),
          attempts: (prev.attempts || 0) + 1,
          at: new Date().toISOString()
        };
        write(s, [key]);
      },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      /* Sync hook: adapter = { push(state, changedKeys) -> Promise, pull() -> Promise<state> (optional) }.
         The built-in sign-in sync below registers a push-only adapter after /auth/me says the reader is
         signed in; pulling happens through applyRemote() with the merged table from the Worker. */
      registerSyncAdapter(adapter) {
        if (!adapter || syncAdapters.indexOf(adapter) >= 0) return;
        syncAdapters.push(adapter);
        if (typeof adapter.pull === 'function') {
          Promise.resolve(adapter.pull())
            .then((remote) => { if (remote) write(merge(read(), remote), null); })
            .catch(() => {});
        }
      },
      unregisterSyncAdapter(adapter) {
        const i = syncAdapters.indexOf(adapter);
        if (i >= 0) syncAdapters.splice(i, 1);
      },
      /* Union-merge a server progress table ({ key: entry }) into localStorage without pushing it back.
         Union (not replace) so a Mark-as-Done made while the merge request was in flight survives. */
      applyRemote(posts) {
        if (!posts || typeof posts !== 'object') return;
        write(merge(read(), { posts }), null);
      },
      merge
    };
  })();

  window.DSOLearning = Store;

  /* ------------------------------------------------------------------------
     2. Anonymous event beacon (assets/js/metrics.js: POST /event, no PII, author opt-out)
     ------------------------------------------------------------------------ */
  const pageKey = document.body.getAttribute('data-post-key') || '';

  const track = (window.dsoMetrics && window.dsoMetrics.track) || (() => {});

  /* ------------------------------------------------------------------------
     3. Sound (respects the header's dso-sound-toggle) + confetti
        (respects prefers-reduced-motion)
     ------------------------------------------------------------------------ */
  let audioCtx = null;
  // The shared AudioContext, or null when muted / unsupported. May throw (autoplay policies): callers wrap it.
  function audio() {
    if (root.getAttribute('data-muted') === 'true') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    return audioCtx;
  }

  function chime() {
    try {
      if (!audio()) return;
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      [659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
        const now = audioCtx.currentTime + i * 0.09;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.3);
      });
    } catch (e) {}
  }

  function softTone(freq) {
    try {
      if (!audio()) return;
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } catch (e) {}
  }

  /* Perfect-score celebration: one of four light canvas effects, picked at random but never the same one
     twice in a row (last pick kept in localStorage). Every effect runs ~2s, then removes its canvas.
     html[data-dso-confetti] = playing | done | skipped (reduced motion); html[data-dso-celebration] = name. */
  const CELEBRATIONS = ['confetti', 'sparkle', 'bubbles', 'shimmer'];
  const CELEBRATE_KEY = 'dso-celebrate-last';
  const PALETTE = {
    ocean: ['#076876', '#52b8b2', '#dda642', '#e5b354', '#0f766e', '#f4f0e8', '#be2b49'],
    gold: ['#dda642', '#c88f2a', '#e5b354', '#f6d58c'],
    sea: ['#52b8b2', '#7fd3cf', '#076876', '#a9e4e0']
  };
  const rand = (a, b) => a + Math.random() * (b - a);

  function pickCelebration() {
    let last = null;
    try { last = localStorage.getItem(CELEBRATE_KEY); } catch (e) {}
    const pool = CELEBRATIONS.filter((n) => n !== last);
    const name = pool[Math.floor(Math.random() * pool.length)];
    try { localStorage.setItem(CELEBRATE_KEY, name); } catch (e) {}
    return name;
  }

  function star(ctx, r) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rr = i % 2 === 0 ? r : r * 0.32;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Each factory gets the viewport size and returns { draw(ctx, t01, dt) }.
  const EFFECTS = {
    // 1. Ocean confetti: two cannons from the lower corners.
    confetti(W, H) {
      const count = W < 600 ? 90 : 150;
      const parts = [];
      for (let i = 0; i < count; i++) {
        const fromLeft = i % 2 === 0;
        parts.push({ x: fromLeft ? -10 : W + 10, y: H * rand(0.55, 0.85), vx: (fromLeft ? 1 : -1) * rand(4, 11), vy: -rand(9, 17),
          w: rand(5, 11), h: rand(3, 7), r: Math.random() * Math.PI, vr: rand(-0.18, 0.18), c: PALETTE.ocean[i % 7] });
      }
      return { draw(ctx, t, k) {
        parts.forEach((p) => {
          p.vy += 0.32 * k; p.vx *= Math.pow(0.985, k); p.x += p.vx * k; p.y += p.vy * k; p.r += p.vr * k;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
        });
      } };
    },
    // 2. Stardust burst: three staggered fireworks of twinkling four-point stars.
    sparkle(W, H) {
      const bursts = [[0.28, 0.32, 0], [0.72, 0.28, 0.12], [0.5, 0.45, 0.24]];
      const parts = [];
      const per = W < 600 ? 30 : 46;
      bursts.forEach(([bx, by, delay], b) => {
        for (let i = 0; i < per; i++) {
          const a = (i / per) * Math.PI * 2 + rand(-0.1, 0.1);
          const sp = rand(3, 9.5);
          parts.push({ x: W * bx, y: H * by, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, delay, size: rand(3.5, 7.5),
            c: (b === 1 ? PALETTE.sea : PALETTE.gold)[i % 4], tw: rand(0, 6) });
        }
      });
      return { draw(ctx, t, k) {
        parts.forEach((p) => {
          if (t < p.delay) return;
          p.vx *= Math.pow(0.965, k); p.vy = p.vy * Math.pow(0.965, k) + 0.06 * k; p.x += p.vx * k; p.y += p.vy * k; p.tw += 0.35 * k;
          const life = Math.pow(Math.max(0, 1 - (t - p.delay) / (1 - p.delay)), 0.5);
          ctx.save(); ctx.globalAlpha *= life * (0.55 + 0.45 * Math.abs(Math.sin(p.tw)));
          ctx.translate(p.x, p.y); ctx.fillStyle = p.c; star(ctx, p.size * (0.6 + life * 0.6)); ctx.restore();
        });
      } };
    },
    // 3. Ocean bubbles: translucent bubbles rising and wobbling from the bottom edge.
    bubbles(W, H) {
      const count = W < 600 ? 38 : 64;
      const parts = [];
      for (let i = 0; i < count; i++) {
        parts.push({ x: rand(0, W), y: H + rand(10, H * 0.5), r: rand(5, W < 600 ? 16 : 22), vy: -rand(4, 9),
          ph: rand(0, 6), amp: rand(0.4, 1.6), c: PALETTE.sea[i % 4] });
      }
      return { draw(ctx, t, k) {
        parts.forEach((p) => {
          p.y += p.vy * k; p.ph += 0.08 * k; p.x += Math.sin(p.ph) * p.amp * k;
          ctx.save(); ctx.translate(p.x, p.y);
          ctx.globalAlpha *= 0.28; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha /= 0.28; ctx.globalAlpha *= 0.85; ctx.strokeStyle = p.c; ctx.lineWidth = 1.4; ctx.stroke();
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-p.r * 0.38, -p.r * 0.38, Math.max(1.2, p.r * 0.2), 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        });
      } };
    },
    // 4. Golden wave shimmer: brass meteors sweeping across with a glittering wake.
    shimmer(W, H) {
      const count = W < 600 ? 11 : 18;
      const meteors = [];
      const dust = [];
      for (let i = 0; i < count; i++) {
        meteors.push({ x: rand(-W * 0.4, W * 0.5), y: rand(-H * 0.15, H * 0.45), v: rand(13, 21), len: rand(90, 190), delay: rand(0, 0.35), c: PALETTE.gold[i % 3] });
      }
      return { draw(ctx, t, k) {
        const dx = Math.cos(0.5);
        const dy = Math.sin(0.5);
        meteors.forEach((m) => {
          if (t < m.delay) return;
          m.x += dx * m.v * k; m.y += dy * m.v * k;
          const g = ctx.createLinearGradient(m.x, m.y, m.x - dx * m.len, m.y - dy * m.len);
          g.addColorStop(0, m.c); g.addColorStop(1, 'rgba(221,166,66,0)');
          ctx.strokeStyle = g; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - dx * m.len, m.y - dy * m.len); ctx.stroke();
          ctx.fillStyle = '#fff4d6'; ctx.beginPath(); ctx.arc(m.x, m.y, 2.6, 0, Math.PI * 2); ctx.fill();
          if (Math.random() < 0.5 * k) dust.push({ x: m.x - dx * rand(0, m.len * 0.6), y: m.y - dy * rand(0, m.len * 0.6), life: 1, s: rand(1.5, 3.5) });
        });
        for (let i = dust.length - 1; i >= 0; i--) {
          const d = dust[i];
          d.life -= 0.03 * k; d.y += 0.4 * k;
          if (d.life <= 0) { dust.splice(i, 1); continue; }
          ctx.save(); ctx.globalAlpha *= d.life; ctx.translate(d.x, d.y); ctx.fillStyle = '#f6d58c'; star(ctx, d.s); ctx.restore();
        }
      } };
    }
  };

  function celebrate(forced) {
    const name = CELEBRATIONS.indexOf(forced) >= 0 ? forced : pickCelebration();
    root.setAttribute('data-dso-celebration', name);
    if (prefersReducedMotion()) {
      root.setAttribute('data-dso-confetti', 'skipped');
      return name;
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'dso-confetti';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-effect', name);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    document.body.appendChild(canvas);
    root.setAttribute('data-dso-confetti', 'playing');
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); root.setAttribute('data-dso-confetti', 'done'); return name; }
    ctx.scale(dpr, dpr);
    const fx = EFFECTS[name](W, H);
    const start = performance.now();
    const DURATION = 2000;
    let prev = start;
    function frame(now) {
      const elapsed = now - start;
      const k = Math.min(3, Math.max(0.2, (now - prev) / 16.67)); // frame-rate independent step
      prev = now;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = elapsed > DURATION - 500 ? Math.max(0, (DURATION - elapsed) / 500) : 1;
      try { fx.draw(ctx, Math.min(1, elapsed / DURATION), k); } catch (e) { canvas.remove(); root.setAttribute('data-dso-confetti', 'done'); return; }
      if (elapsed < DURATION) requestAnimationFrame(frame);
      else { canvas.remove(); root.setAttribute('data-dso-confetti', 'done'); }
    }
    requestAnimationFrame(frame);
    return name;
  }
  window.DSOCelebrate = celebrate;

  /* ------------------------------------------------------------------------
     4. Mark as Done buttons (sidebar card + end-of-article bar, kept in sync)
     ------------------------------------------------------------------------ */
  const doneBtns = Array.from(document.querySelectorAll('[data-done-btn]'));

  function renderDoneButtons() {
    if (!pageKey) return;
    const done = Store.isDone(pageKey);
    const aced = Store.isAced(pageKey);
    doneBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(done));
      btn.classList.toggle('is-done', done);
      btn.classList.toggle('is-aced', done && aced);
      const label = btn.querySelector('[data-done-label]');
      if (label) label.textContent = done ? t('doneDone') : t('doneMark');
    });
  }

  /* First-done sign-in nudge ("aha moment"): an anonymous reader whose click takes the site-wide done count
     from 0 to 1 sees the sign-in modal once, in its congratulation variant. The flag is written before the
     modal opens, so it never shows again on this browser (whatever the reader picks). No flag storage, no nudge. */
  const NUDGE_KEY = 'dso_login_nudge_seen';
  const NUDGE_DELAY_MS = 350;

  function doneCount() {
    const posts = Store.all().posts || {};
    return Object.keys(posts).filter((k) => posts[k] && posts[k].done).length;
  }

  function maybeNudgeFirstDone(before) {
    const a = window.dsoAuth;
    if (!a || typeof a.openLoginModal !== 'function' || typeof a.getState !== 'function') return;
    if (a.getState().state !== 'anonymous') return;
    if (before !== 0 || doneCount() !== 1) return;
    try {
      if (localStorage.getItem(NUDGE_KEY)) return;
      localStorage.setItem(NUDGE_KEY, '1');
      if (localStorage.getItem(NUDGE_KEY) !== '1') return;
    } catch (e) {
      return;
    }
    setTimeout(() => {
      if (a.getState().state === 'anonymous') a.openLoginModal({ source: 'first_done', context: { postKey: pageKey } });
    }, NUDGE_DELAY_MS);
  }

  if (pageKey && doneBtns.length > 0) {
    doneBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = !Store.isDone(pageKey);
        const before = next ? doneCount() : -1;
        Store.setDone(pageKey, next);
        if (next) maybeNudgeFirstDone(before);
        track('done_toggle', { value: next ? 1 : 0, label: btn.classList.contains('done-btn-bar') ? 'bar' : 'side' });
        if (next) {
          softTone(783.99);
          btn.classList.remove('just-done');
          void btn.offsetWidth;
          btn.classList.add('just-done');
        } else {
          softTone(440);
        }
      });
    });
    renderDoneButtons();
    Store.subscribe(renderDoneButtons);
  }

  /* ------------------------------------------------------------------------
     6. Smooth jump to a section heading with a 2s soft glow
     ------------------------------------------------------------------------ */
  let backPill = null;
  let backPillTimer = null;

  function scrollToEl(el, offset) {
    const header = document.querySelector('.site-header');
    const headerH = header ? header.getBoundingClientRect().height : 62;
    const top = el.getBoundingClientRect().top + window.scrollY - headerH - (offset || 16);
    window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  function glow(el) {
    el.classList.remove('dso-anchor-glow');
    void el.offsetWidth;
    el.classList.add('dso-anchor-glow');
    setTimeout(() => el.classList.remove('dso-anchor-glow'), 2000);
  }

  function showBackPill(targetEl) {
    if (!backPill) {
      backPill = document.createElement('button');
      backPill.type = 'button';
      backPill.className = 'quiz-back-pill';
      backPill.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg><span></span>';
      backPill.querySelector('span').textContent = t('quizBackToQuiz');
      document.body.appendChild(backPill);
    }
    backPill.onclick = () => {
      hideBackPill();
      scrollToEl(targetEl, 24);
    };
    backPill.classList.add('visible');
    clearTimeout(backPillTimer);
    backPillTimer = setTimeout(hideBackPill, 15000);
  }

  function hideBackPill() {
    if (backPill) backPill.classList.remove('visible');
    clearTimeout(backPillTimer);
  }

  /* ------------------------------------------------------------------------
     7. End-of-article Quiz
     ------------------------------------------------------------------------ */
  /* Questions missed on the latest attempt, per post: { v: 1, posts: { '<section>/<slug>': [question id] } }.
     Kept in its own key so it stays on this device: the Progress Store above is what gets synced to the cloud. */
  const ReviewList = (function () {
    const REVIEW_KEY = 'dso-quiz-review-v1';
    function read() {
      try {
        const d = JSON.parse(localStorage.getItem(REVIEW_KEY) || 'null');
        if (d && d.v === 1 && d.posts && typeof d.posts === 'object') return d;
      } catch (e) {}
      return { v: 1, posts: {} };
    }
    return {
      get(key) { const ids = read().posts[key]; return Array.isArray(ids) ? ids : []; },
      set(key, ids) {
        const d = read();
        if (ids.length) d.posts[key] = ids;
        else delete d.posts[key];
        try { localStorage.setItem(REVIEW_KEY, JSON.stringify(d)); return true; } catch (e) { return false; }
      }
    };
  })();

  function initQuiz(quiz) {
    const key = quiz.getAttribute('data-post-key') || pageKey;
    const items = Array.from(quiz.querySelectorAll('[data-quiz-q]'));
    const total = items.length;
    const submitBtn = quiz.querySelector('[data-quiz-submit]');
    const retryBtn = quiz.querySelector('[data-quiz-retry]');
    const progressEl = quiz.querySelector('[data-quiz-progress]');
    const resultEl = quiz.querySelector('[data-quiz-result]');
    const scoreEl = quiz.querySelector('[data-quiz-score]');
    const hintEl = quiz.querySelector('[data-quiz-result-hint]');
    const perfectEl = quiz.querySelector('[data-quiz-perfect]');
    // Hand-picked path (front matter quizNext): the next card and the review list also show below a perfect score.
    const pathLabel = quiz.getAttribute('data-quiz-path') || '';
    let started = false;
    let graded = false;

    function answeredCount() {
      return items.filter((li) => li.querySelector('input[type="radio"]:checked')).length;
    }

    function updateProgress() {
      const n = answeredCount();
      if (progressEl) progressEl.textContent = `${t('quizAnswered')} ${n} / ${total}`;
      if (submitBtn) submitBtn.disabled = graded || n < total;
      quiz.classList.toggle('is-ready', n === total && !graded);
    }

    function jumpTo(li, id, e) {
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      e.preventDefault();
      scrollToEl(target, 16);
      glow(target);
      showBackPill(li);
    }

    items.forEach((li) => {
      li.querySelectorAll('input[type="radio"]').forEach((input) => {
        input.addEventListener('change', () => {
          if (graded) return;
          if (!started) { started = true; track('quiz_start', { slug: key }); }
          li.classList.add('is-answered');
          updateProgress();
        });
      });
      const jump = li.querySelector('[data-quiz-jump]');
      if (jump) {
        jump.addEventListener('click', (e) => jumpTo(li, jump.getAttribute('data-quiz-jump'), e));
      }
    });

    // "Saved for review": the questions missed on the latest attempt, linked to their sections.
    function renderLater(where, ids) {
      const box = quiz.querySelector(`[data-quiz-later="${where}"]`);
      if (!box) return;
      const missed = items.filter((li) => ids.indexOf(li.getAttribute('data-qid')) >= 0);
      const title = box.querySelector('[data-quiz-later-title]');
      const listEl = box.querySelector('[data-quiz-later-list]');
      title.textContent = (title.getAttribute('data-tpl') || '').replace('{n}', String(missed.length));
      listEl.textContent = '';
      missed.forEach((li) => {
        const id = li.getAttribute('data-anchor');
        const a = document.createElement('a');
        a.href = '#' + id;
        const body = li.querySelector('.quiz-q-body');
        if (body) a.append(...body.cloneNode(true).childNodes);
        a.addEventListener('click', (e) => jumpTo(li, id, e));
        const row = document.createElement('li');
        row.appendChild(a);
        listEl.appendChild(row);
      });
      box.hidden = missed.length === 0;
    }

    function grade() {
      if (answeredCount() < total) return;
      graded = true;
      let score = 0;
      items.forEach((li) => {
        const answer = parseInt(li.getAttribute('data-answer'), 10);
        const chosen = li.querySelector('input[type="radio"]:checked');
        const chosenIdx = chosen ? parseInt(chosen.value, 10) : -1;
        const ok = chosenIdx === answer;
        if (ok) score++;
        li.classList.add(ok ? 'is-correct' : 'is-review');
        const opts = Array.from(li.querySelectorAll('.quiz-opt'));
        opts.forEach((opt, idx) => {
          const input = opt.querySelector('input');
          if (input) input.disabled = true;
          opt.classList.toggle('is-answer', idx === answer && !ok);
          opt.classList.toggle('is-chosen', idx === chosenIdx);
        });
        const fb = li.querySelector('[data-quiz-feedback]');
        const title = li.querySelector('[data-quiz-feedback-title]');
        if (title) title.textContent = ok ? t('quizCorrect') : t('quizReview');
        if (fb) fb.hidden = false;
      });

      if (submitBtn) { submitBtn.disabled = true; submitBtn.hidden = true; }
      if (retryBtn) retryBtn.hidden = score === total;
      if (progressEl) progressEl.hidden = true;
      quiz.classList.remove('is-ready');
      quiz.classList.add('is-graded');

      Store.recordQuiz(key, score, total);
      track('quiz_complete', { slug: key, value: score, label: `${score}/${total}` });

      const perfect = score === total;
      quiz.classList.toggle('is-perfect', perfect);
      if (scoreEl) scoreEl.textContent = perfect ? t('quizPerfect') : t('quizScore', { score, total });
      if (hintEl) hintEl.textContent = perfect ? t('quizPerfectHint') : t('quizScoreHint');
      if (resultEl) resultEl.hidden = false;
      if (perfectEl) perfectEl.hidden = !perfect;

      if (pathLabel) {
        const missed = items.filter((li) => li.classList.contains('is-review')).map((li) => li.getAttribute('data-qid'));
        const saved = ReviewList.set(key, missed);
        renderLater('return', []);
        renderLater('result', missed);
        const note = quiz.querySelector('[data-quiz-later-note]');
        if (note) note.hidden = !saved; // never claim it was remembered when storage is blocked
      }

      if (perfect) {
        track('quiz_perfect', { slug: key, value: total });
        if (!Store.isDone(key)) Store.setDone(key, true);
        else renderDoneButtons();
        setupShare(score, total);
        setupNext();
        celebrate();
        chime();
      } else {
        if (pathLabel) setupNext();
        const firstReview = quiz.querySelector('.quiz-q.is-review');
        if (firstReview) scrollToEl(firstReview, 24);
      }
    }

    function reset() {
      graded = false;
      quiz.classList.remove('is-graded', 'is-perfect');
      items.forEach((li) => {
        li.classList.remove('is-correct', 'is-review', 'is-answered');
        li.querySelectorAll('.quiz-opt').forEach((opt) => opt.classList.remove('is-answer', 'is-chosen'));
        li.querySelectorAll('input[type="radio"]').forEach((input) => { input.checked = false; input.disabled = false; });
        const fb = li.querySelector('[data-quiz-feedback]');
        if (fb) fb.hidden = true;
      });
      if (resultEl) resultEl.hidden = true;
      if (perfectEl) perfectEl.hidden = true;
      if (submitBtn) submitBtn.hidden = false;
      if (retryBtn) retryBtn.hidden = true;
      if (progressEl) progressEl.hidden = false;
      hideBackPill();
      updateProgress();
      scrollToEl(quiz, 16);
      const first = quiz.querySelector('input[type="radio"]');
      if (first) first.focus({ preventScroll: true });
    }

    // Score card spread buttons. Threads / X are <button>s (not intent <a href>s) and nothing here is named
    // "share": ad-block social filters hide such widgets. The intent URLs only exist at click time.
    const spread = { text: '', url: '' };
    function setupShare(score, total) {
      const title = quiz.getAttribute('data-title') || document.title;
      spread.url = quiz.getAttribute('data-url') || window.location.href.split('#')[0];
      spread.text = t('quizShareText', { title, score, total });
      const copy = quiz.querySelector('[data-quiz-action="copy"]');
      quiz.querySelectorAll('[data-quiz-action="threads"], [data-quiz-action="x"]').forEach((btn) => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => {
          const target = btn.getAttribute('data-quiz-action');
          track('quiz_share_click', { slug: key, label: target });
          const u = target === 'threads'
            ? 'https://www.threads.net/intent/post?text=' + encodeURIComponent(`${spread.text} ${spread.url}`)
            : 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(spread.text) + '&url=' + encodeURIComponent(spread.url);
          window.open(u, '_blank', 'noopener,noreferrer');
        });
      });
      if (copy && !copy.dataset.bound) {
        copy.dataset.bound = '1';
        copy.addEventListener('click', async () => {
          track('quiz_share_click', { slug: key, label: 'copy' });
          try {
            await navigator.clipboard.writeText(`${spread.text} ${spread.url}`);
            copy.textContent = t('quizShareCopied');
            copy.classList.add('is-copied');
            setTimeout(() => { copy.textContent = t('quizShareCopy'); copy.classList.remove('is-copied'); }, 1600);
          } catch (e) {}
        });
      }
    }

    function setupNext() {
      let list = [];
      try { list = JSON.parse(quiz.getAttribute('data-next') || '[]') || []; } catch (e) { list = []; }
      const posts = Store.all().posts;
      const pending = list.filter((p) => !(posts[p.key] && posts[p.key].done));
      // A post on a learning track (data/roadmaps.yaml) recommends that track's next unread stop first.
      // Otherwise (clusters.yaml siblings) prefer the nearest unread sibling with a quiz, then the nearest unread one.
      // A hand-picked path (quizNext) comes before both.
      const pick = pending.find((p) => p.path) || pending.find((p) => p.rm) || pending.find((p) => p.quiz && list.indexOf(p) < 4) || pending[0] || null;
      const nextBox = quiz.querySelector('[data-quiz-next]');
      const nextLink = quiz.querySelector('[data-quiz-next-link]');
      const allDone = quiz.querySelector('[data-quiz-next-done]');
      if (pick && nextBox && nextLink) {
        nextLink.href = pick.url;
        const labelEl = nextLink.querySelector('[data-quiz-next-label]');
        if (labelEl) {
          if (!labelEl.dataset.base) labelEl.dataset.base = labelEl.textContent;
          labelEl.textContent = pick.path ? pathLabel : pick.rm ? (t('quizNextTrack') || labelEl.dataset.base) : labelEl.dataset.base;
        }
        const titleEl = nextLink.querySelector('[data-quiz-next-title]');
        if (titleEl) titleEl.textContent = pick.title;
        else nextLink.textContent = pick.title + ' →';
        const thumb = nextLink.querySelector('[data-quiz-next-thumb]');
        if (thumb) {
          thumb.textContent = '';
          if (pick.img) {
            const img = document.createElement('img');
            img.src = pick.img;
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            thumb.appendChild(img);
          }
          // Banner-like or near-square covers would be cropped badly by a 16:9 cover fit: letterbox them.
          const r = (pick.ratio || 0) / 100;
          thumb.classList.toggle('is-contain', !!r && (r > 2.3 || r < 1.4));
          nextLink.classList.toggle('has-thumb', !!pick.img);
        }
        const minEl = nextLink.querySelector('[data-quiz-next-min]');
        if (minEl) {
          const tpl = minEl.getAttribute('data-tpl') || '';
          minEl.textContent = pick.min > 0 && tpl ? tpl.replace('{min}', String(pick.min)) : '';
        }
        nextBox.hidden = false;
        if (allDone) allDone.hidden = true;
        if (!nextLink.dataset.bound) {
          nextLink.dataset.bound = '1';
          nextLink.addEventListener('click', () => track('quiz_next_click', { slug: key, value: quiz.classList.contains('is-perfect') ? 1 : 0, label: (nextLink.getAttribute('href') || '').replace(/^\/(en\/)?|\/$/g, '').slice(0, 32) }));
        }
      } else {
        if (nextBox) nextBox.hidden = true;
        if (allDone) allDone.hidden = list.length === 0;
      }
    }

    if (submitBtn) submitBtn.addEventListener('click', grade);
    if (retryBtn) retryBtn.addEventListener('click', reset);
    if (pathLabel) {
      renderLater('return', ReviewList.get(key));
      const clear = quiz.querySelector('[data-quiz-later-clear]');
      if (clear) clear.addEventListener('click', () => { ReviewList.set(key, []); renderLater('return', []); });
    }
    updateProgress();
    quiz.classList.add('is-enhanced');
  }

  document.querySelectorAll('[data-quiz]').forEach(initQuiz);

  /* ------------------------------------------------------------------------
     8. /roadmap/ page
     ------------------------------------------------------------------------ */
  const roadmap = document.querySelector('[data-roadmap]');

  // "NEW" = published within the last 30 days (and, at the call site, not yet marked done by this reader).
  const NEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  function isFresh(published) {
    if (!published) return false;
    const ts = Date.parse(published + 'T00:00:00');
    if (isNaN(ts)) return false;
    const age = Date.now() - ts;
    return age >= -NEW_WINDOW_MS && age <= NEW_WINDOW_MS;
  }

  // Overall counts cover every published post (embedded as JSON), not only the curated tracks. The page never
  // changes them, so they are read once instead of on every Store change.
  let roadmapKeys = null;
  function roadmapAllKeys() {
    if (roadmapKeys) return roadmapKeys;
    roadmapKeys = new Set();
    try {
      const keysEl = roadmap.querySelector('[data-rm-all-keys]');
      (JSON.parse((keysEl && keysEl.textContent) || '[]') || []).forEach((k) => roadmapKeys.add(k));
    } catch (e) {}
    roadmap.querySelectorAll('.rm-node[data-post-key]').forEach((n) => roadmapKeys.add(n.getAttribute('data-post-key')));
    return roadmapKeys;
  }

  function renderRoadmap() {
    if (!roadmap) return;
    const posts = Store.all().posts;
    const isDone = (k) => !!(posts[k] && posts[k].done);
    const isAced = (k) => !!(posts[k] && posts[k].quiz && posts[k].quiz.perfect);
    const allKeys = roadmapAllKeys();
    let doneCount = 0;
    let acedCount = 0;
    allKeys.forEach((k) => { if (isDone(k)) doneCount++; if (isAced(k)) acedCount++; });
    const totalAttr = parseInt(roadmap.getAttribute('data-total') || '0', 10);
    const total = totalAttr || allKeys.size;
    const setText = (sel, val) => roadmap.querySelectorAll(sel).forEach((el) => { el.textContent = String(val); });
    setText('[data-rm-done-count]', doneCount);
    setText('[data-rm-aced-count]', acedCount);
    const overall = roadmap.querySelector('[data-rm-overall-bar]');
    if (overall) overall.style.width = (total ? (doneCount / total) * 100 : 0).toFixed(1) + '%';

    roadmap.querySelectorAll('[data-rm-track]').forEach((track) => {
      const nodes = Array.from(track.querySelectorAll('.rm-node[data-post-key]'));
      let tDone = 0;
      let nextNode = null;
      nodes.forEach((n) => {
        const k = n.getAttribute('data-post-key');
        const d = isDone(k);
        const a = isAced(k);
        if (d) tDone++;
        n.classList.toggle('is-done', d);
        n.classList.toggle('is-aced', d && a);
        n.classList.remove('is-next');
        n.setAttribute('data-state', d ? (a ? 'aced' : 'done') : 'todo');
        if (!d && !nextNode) nextNode = n;
        const newTag = n.querySelector('[data-rm-new]');
        if (newTag) newTag.hidden = d || !isFresh(n.getAttribute('data-published'));
      });
      if (nextNode) { nextNode.classList.add('is-next'); nextNode.setAttribute('data-state', 'next'); }
      const countEl = track.querySelector('[data-rm-track-count]');
      if (countEl) countEl.textContent = `${tDone} / ${nodes.length}`;
      const bar = track.querySelector('[data-rm-track-bar]');
      if (bar) bar.style.width = (nodes.length ? (tDone / nodes.length) * 100 : 0).toFixed(1) + '%';
      track.classList.toggle('is-complete', nodes.length > 0 && tDone === nodes.length);
      const cta = track.querySelector('[data-rm-continue]');
      if (cta) {
        const label = cta.querySelector('[data-rm-continue-label]');
        const titleEl = cta.querySelector('[data-rm-continue-title]');
        if (nextNode) {
          const link = nextNode.querySelector('a');
          cta.hidden = false;
          cta.setAttribute('href', link ? link.getAttribute('href') : '#');
          cta.classList.remove('is-complete');
          if (label) label.textContent = tDone === 0 ? t('roadmapStart') : t('roadmapContinue');
          if (titleEl) titleEl.textContent = link ? link.textContent.trim() : '';
        } else {
          cta.removeAttribute('href');
          cta.classList.add('is-complete');
          if (label) label.textContent = t('roadmapTrackDone');
          if (titleEl) titleEl.textContent = '';
        }
      }
    });

    roadmap.classList.add('is-hydrated');
  }

  if (roadmap) {
    renderRoadmap();
    Store.subscribe(renderRoadmap);
  }

  /* ------------------------------------------------------------------------
     9. Cloud progress sync for signed-in readers (sign-in itself lives in auth.js)
        Subscribes to window.dsoAuth / 'dso:auth-change':
          signed-in -> register the PUT adapter; POST /api/progress/merge once per tab session
          anonymous / offline -> unregister, local-only
        Sync status is reported back with dsoAuth.setSyncStatus(); a 401 calls dsoAuth.markAnonymous().
        Any API failure silently keeps progress in localStorage.
     ------------------------------------------------------------------------ */
  const DATA_API = (CONFIG.apiEndpoint || CONFIG.authEndpoint || '').replace(/\/$/, '');
  const MERGED_KEY = 'dso-sync-merged'; // sessionStorage: user id already merged in this tab session
  const auth = () => window.dsoAuth || null;
  let syncedUserId = null;

  function sessionGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionSet(k, v) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) {} }

  function authInfo() {
    const a = auth();
    try { return a && typeof a.getState === 'function' ? a.getState() : { state: 'offline', user: null }; } catch (e) { return { state: 'offline', user: null }; }
  }

  function setSync(status) {
    const a = auth();
    if (a && typeof a.setSyncStatus === 'function') a.setSyncStatus(status);
  }

  function unauthorized() {
    const a = auth();
    if (a && typeof a.markAnonymous === 'function') a.markAnonymous();
  }

  function apiFetch(url, opts) {
    const a = auth();
    if (a && typeof a.apiFetch === 'function') return a.apiFetch(url, opts);
    return Promise.reject(new Error('auth.js not loaded'));
  }

  /* Push adapter: PUT only the posts that changed (keepalive so it survives navigation). */
  const pushAdapter = {
    push(state, keys) {
      if (authInfo().state !== 'signed-in' || !DATA_API) return Promise.resolve();
      const posts = {};
      (keys && keys.length ? keys : Object.keys(state.posts || {})).forEach((k) => {
        if (state.posts && state.posts[k]) posts[k] = state.posts[k];
      });
      if (Object.keys(posts).length === 0) return Promise.resolve();
      setSync('syncing');
      return apiFetch(`${DATA_API}/api/progress`, { method: 'PUT', body: { posts }, keepalive: true })
        .then((r) => {
          if (r.status === 401) { unauthorized(); return; }
          setSync(r.ok ? 'synced' : 'error');
        })
        .catch(() => setSync('error'));
    }
  };

  function mergeNow() {
    const info = authInfo();
    if (!DATA_API || info.state !== 'signed-in' || !info.user) return Promise.resolve();
    const userId = info.user.id;
    setSync('syncing');
    return apiFetch(`${DATA_API}/api/progress/merge`, { method: 'POST', body: { posts: Store.all().posts || {} }, timeout: 12000 })
      .then((r) => {
        if (r.status === 401) { unauthorized(); return; }
        if (!r.ok || !r.data || typeof r.data.posts !== 'object') { setSync('error'); return; }
        Store.applyRemote(r.data.posts);
        sessionSet(MERGED_KEY, userId);
        setSync('synced');
        window.dispatchEvent(new CustomEvent('dso:sync-merged', { detail: { count: r.data.count || 0 } }));
      })
      .catch(() => setSync('error'));
  }
  Store.syncNow = mergeNow;

  function onAuthState(info) {
    const signedIn = info && info.state === 'signed-in' && info.user;
    const userId = signedIn ? String(info.user.id || '') : null;
    if (userId === syncedUserId) return; // a sync-status-only change, or nothing new
    syncedUserId = userId;
    if (signedIn) {
      Store.registerSyncAdapter(pushAdapter);
      if (sessionGet(MERGED_KEY) !== userId) mergeNow();
      else setSync('synced');
      return;
    }
    Store.unregisterSyncAdapter(pushAdapter);
    if (info && info.state === 'anonymous') sessionSet(MERGED_KEY, null);
  }

  window.addEventListener('dso:auth-change', (e) => onAuthState(e.detail || authInfo()));
  onAuthState(authInfo());
})();
