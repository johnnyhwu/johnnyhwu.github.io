/* ==========================================================================
   DataSci Ocean — Interactive Learning (v1)
   Progress Store (localStorage 'dso-learning-v1' + v2 sync hook), Mark as Done,
   end-of-article Quiz, confetti, quiz sharing, next-post pick, /roadmap/ page,
   and anonymous event beacons (POST /event on the metrics Worker).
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

    function write(state) {
      state.updatedAt = new Date().toISOString();
      memory = state;
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
      notify();
      schedulePush(state);
    }

    function notify() { listeners.forEach((fn) => { try { fn(); } catch (e) {} }); }

    function schedulePush(state) {
      if (syncAdapters.length === 0) return;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        syncAdapters.forEach((a) => {
          if (a && typeof a.push === 'function') {
            try { Promise.resolve(a.push(JSON.parse(JSON.stringify(state)))).catch(() => {}); } catch (e) {}
          }
        });
      }, 800);
    }

    function entry(state, key) {
      if (!state.posts[key]) state.posts[key] = { done: false, doneAt: null, quiz: null };
      return state.posts[key];
    }

    // Union merge for v2 cross-device sync: a post stays done/aced if either side says so,
    // the best quiz score wins, and the later doneAt wins for explicit "not done" toggles.
    function merge(local, remote) {
      const out = JSON.parse(JSON.stringify(local || empty()));
      if (!remote || typeof remote.posts !== 'object') return out;
      Object.keys(remote.posts).forEach((key) => {
        const r = remote.posts[key] || {};
        const l = out.posts[key];
        if (!l) { out.posts[key] = r; return; }
        const lt = Date.parse(l.doneAt || 0) || 0;
        const rt = Date.parse(r.doneAt || 0) || 0;
        if (rt > lt) { l.done = !!r.done; l.doneAt = r.doneAt; }
        if (r.quiz) {
          if (!l.quiz) l.quiz = r.quiz;
          else {
            l.quiz.best = Math.max(l.quiz.best || 0, r.quiz.best || 0);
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
        write(s);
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
        write(s);
      },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      /* v2 hook: adapter = { push(state) -> Promise, pull() -> Promise<state> }.
         Called by the future Google / GitHub sign-in flow; v1 registers nothing. */
      registerSyncAdapter(adapter) {
        if (!adapter) return;
        syncAdapters.push(adapter);
        if (typeof adapter.pull === 'function') {
          Promise.resolve(adapter.pull())
            .then((remote) => { if (remote) write(merge(read(), remote)); })
            .catch(() => {});
        }
      },
      merge
    };
  })();

  window.DSOLearning = Store;

  /* ------------------------------------------------------------------------
     2. Anonymous event beacon (POST /event, whitelisted names, no PII)
     ------------------------------------------------------------------------ */
  const pageKey = document.body.getAttribute('data-post-key') || '';

  function track(event, opts) {
    const o = opts || {};
    const detail = { event, slug: o.slug || pageKey, lang: LANG, label: o.label || '', value: o.value };
    window.dispatchEvent(new CustomEvent('dso:learning-event', { detail }));
    const api = (CONFIG.metricsEndpoint || '').replace(/\/$/, '');
    if (!api) return;
    const params = new URLSearchParams({ event, lang: LANG });
    if (detail.slug) params.set('slug', detail.slug);
    if (detail.label) params.set('label', String(detail.label).slice(0, 32));
    if (typeof detail.value === 'number' && isFinite(detail.value)) params.set('value', String(Math.round(detail.value)));
    try {
      fetch(`${api}/event?${params.toString()}`, { method: 'POST', keepalive: true }).catch(() => {});
    } catch (e) {}
  }

  /* ------------------------------------------------------------------------
     3. Sound (respects the header's dso-sound-toggle) + confetti
        (respects prefers-reduced-motion)
     ------------------------------------------------------------------------ */
  let audioCtx = null;
  function chime() {
    if (root.getAttribute('data-muted') === 'true') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!audioCtx) audioCtx = new AC();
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
    if (root.getAttribute('data-muted') === 'true') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!audioCtx) audioCtx = new AC();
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

  function confetti() {
    if (prefersReducedMotion()) {
      root.setAttribute('data-dso-confetti', 'skipped');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'dso-confetti';
    canvas.setAttribute('aria-hidden', 'true');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    document.body.appendChild(canvas);
    root.setAttribute('data-dso-confetti', 'playing');
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }
    ctx.scale(dpr, dpr);
    const colors = ['#076876', '#52b8b2', '#dda642', '#e5b354', '#0f766e', '#f4f0e8', '#be2b49'];
    const count = W < 600 ? 90 : 150;
    const parts = [];
    for (let i = 0; i < count; i++) {
      const fromLeft = i % 2 === 0;
      parts.push({
        x: fromLeft ? -10 : W + 10,
        y: H * (0.55 + Math.random() * 0.3),
        vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 7),
        vy: -(9 + Math.random() * 8),
        w: 5 + Math.random() * 6,
        h: 3 + Math.random() * 4,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.35,
        c: colors[i % colors.length]
      });
    }
    const start = performance.now();
    const DURATION = 2000;
    function frame(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, W, H);
      const fade = elapsed > DURATION - 500 ? Math.max(0, (DURATION - elapsed) / 500) : 1;
      ctx.globalAlpha = fade;
      parts.forEach((p) => {
        p.vy += 0.32;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (elapsed < DURATION) requestAnimationFrame(frame);
      else { canvas.remove(); root.setAttribute('data-dso-confetti', 'done'); }
    }
    requestAnimationFrame(frame);
  }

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
      const star = btn.querySelector('[data-done-star]');
      if (star) star.hidden = !(done && aced);
    });
  }

  if (pageKey && doneBtns.length > 0) {
    doneBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = !Store.isDone(pageKey);
        Store.setDone(pageKey, next);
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
     5. Post-card "Done" chips on lists, home, taxonomy pages
     ------------------------------------------------------------------------ */
  function renderCardChips() {
    const posts = Store.all().posts;
    document.querySelectorAll('.post-card[data-post-key]').forEach((card) => {
      const chip = card.querySelector('[data-card-done]');
      if (!chip) return;
      const p = posts[card.getAttribute('data-post-key')];
      const done = !!(p && p.done);
      chip.hidden = !done;
      if (done && p.quiz && p.quiz.perfect) chip.classList.add('is-aced');
      else chip.classList.remove('is-aced');
    });
  }
  if (document.querySelector('.post-card[data-post-key]')) {
    renderCardChips();
    Store.subscribe(renderCardChips);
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
        jump.addEventListener('click', (e) => {
          const id = jump.getAttribute('data-quiz-jump');
          const target = id ? document.getElementById(id) : null;
          if (!target) return;
          e.preventDefault();
          scrollToEl(target, 16);
          glow(target);
          showBackPill(li);
        });
      }
    });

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

      if (perfect) {
        track('quiz_perfect', { slug: key, value: total });
        if (!Store.isDone(key)) Store.setDone(key, true);
        else renderDoneButtons();
        setupShare(score, total);
        setupNext();
        confetti();
        chime();
      } else {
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

    function setupShare(score, total) {
      const title = quiz.getAttribute('data-title') || document.title;
      const url = quiz.getAttribute('data-url') || window.location.href.split('#')[0];
      const text = t('quizShareText', { title, score, total });
      const threads = quiz.querySelector('[data-quiz-share="threads"]');
      const x = quiz.querySelector('[data-quiz-share="x"]');
      const copy = quiz.querySelector('[data-quiz-share="copy"]');
      if (threads) threads.href = 'https://www.threads.net/intent/post?text=' + encodeURIComponent(`${text} ${url}`);
      if (x) x.href = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url);
      [threads, x].forEach((a) => {
        if (a && !a.dataset.bound) {
          a.dataset.bound = '1';
          a.addEventListener('click', () => track('quiz_share_click', { slug: key, label: a.getAttribute('data-quiz-share') }));
        }
      });
      if (copy && !copy.dataset.bound) {
        copy.dataset.bound = '1';
        copy.addEventListener('click', async () => {
          track('quiz_share_click', { slug: key, label: 'copy' });
          try {
            await navigator.clipboard.writeText(`${text} ${url}`);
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
      // Prefer the nearest unread sibling that also has a quiz, otherwise the nearest unread one.
      const pick = pending.find((p) => p.quiz && list.indexOf(p) < 4) || pending[0] || null;
      const nextBox = quiz.querySelector('[data-quiz-next]');
      const nextLink = quiz.querySelector('[data-quiz-next-link]');
      const allDone = quiz.querySelector('[data-quiz-next-done]');
      if (pick && nextBox && nextLink) {
        nextLink.href = pick.url;
        nextLink.textContent = pick.title + ' →';
        nextBox.hidden = false;
        if (allDone) allDone.hidden = true;
        if (!nextLink.dataset.bound) {
          nextLink.dataset.bound = '1';
          nextLink.addEventListener('click', () => track('quiz_next_click', { slug: key, label: (nextLink.getAttribute('href') || '').replace(/^\/(en\/)?|\/$/g, '').slice(0, 32) }));
        }
      } else {
        if (nextBox) nextBox.hidden = true;
        if (allDone) allDone.hidden = list.length === 0;
      }
    }

    if (submitBtn) submitBtn.addEventListener('click', grade);
    if (retryBtn) retryBtn.addEventListener('click', reset);
    updateProgress();
    quiz.classList.add('is-enhanced');
  }

  document.querySelectorAll('[data-quiz]').forEach(initQuiz);

  /* ------------------------------------------------------------------------
     8. /roadmap/ page
     ------------------------------------------------------------------------ */
  const roadmap = document.querySelector('[data-roadmap]');

  function renderRoadmap() {
    if (!roadmap) return;
    const posts = Store.all().posts;
    const isDone = (k) => !!(posts[k] && posts[k].done);
    const isAced = (k) => !!(posts[k] && posts[k].quiz && posts[k].quiz.perfect);

    const allKeys = new Set();
    roadmap.querySelectorAll('.rm-node[data-post-key]').forEach((n) => allKeys.add(n.getAttribute('data-post-key')));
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

    roadmap.querySelectorAll('[data-rm-others] .rm-node[data-post-key]').forEach((n) => {
      const k = n.getAttribute('data-post-key');
      n.classList.toggle('is-done', isDone(k));
      n.classList.toggle('is-aced', isDone(k) && isAced(k));
      n.setAttribute('data-state', isDone(k) ? (isAced(k) ? 'aced' : 'done') : 'todo');
    });
    roadmap.classList.add('is-hydrated');
  }

  if (roadmap) {
    renderRoadmap();
    Store.subscribe(renderRoadmap);
    const toast = roadmap.querySelector('[data-rm-sync-toast]');
    let toastTimer = null;
    roadmap.querySelectorAll('[data-login-cta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        track('login_cta_click', { slug: 'roadmap', label: btn.getAttribute('data-login-cta') });
        if (toast) {
          toast.textContent = t('roadmapSyncSoon');
          toast.hidden = false;
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
        }
      });
    });
  }
})();
