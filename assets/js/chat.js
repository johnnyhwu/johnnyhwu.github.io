/*
 * DataSci Ocean — site-wide AI assistant (v4), layouts/_partials/site-chat.html (rendered on every page).
 *
 *  - Floating "Ask AI" button -> right-side drawer (>= 768px) or full-width bottom sheet (< 768px).
 *  - Conversation survives page changes: localStorage['dso-chat-v1'] keeps the last 20 messages (with their
 *    sources); "New chat" in the title bar clears it. Clicking a cited post re-opens the drawer on that page.
 *  - page_context sent with every question: page_type, url, lang, slug, title, active_heading (IntersectionObserver
 *    over the post's h2 / h3), selected_tag (/tags/ 'dso:tag-select' event, or the tag page itself),
 *    active_roadmap (roadmap card in view on /roadmap/, or the post's first learning-track pill).
 *    Signed-out readers also send local_done_slugs (posts marked done in localStorage['dso-learning-v1']).
 *  - 3 quick-question chips per page type (home / post / roadmap / tags).
 *  - Quota from GET {api}/api/chat/quota (fetched lazily on first open, refreshed on 'dso:auth-change'). v4.1:
 *    the Worker only returns { authenticated, tier, percent_remaining, reset_at, limited, enabled }; the drawer
 *    shows "% of this week's quota left" as a progress bar (amber below 20%), updated from SSE meta / done / error.
 *  - POST {api}/api/chat streams Server-Sent Events: meta / status (soft tool progress line) / delta / sources
 *    (collapsible "Sources" chips under the answer) / done / error. 429 AUTH_REQUIRED shows the Google / GitHub
 *    card, which opens #dso-auth-modal via window.dsoAuth.openLoginModal({ source: 'chat' }).
 *  - Answers are rendered with a small safe Markdown renderer: everything is HTML-escaped first, only http(s) and
 *    site-relative links survive, and \( \) / $$ $$ math goes through KaTeX (lazy-loaded).
 *  - API missing, offline or not configured: a soft notice, never a JS error.
 *  - v4.2 conversations: the Worker keeps the conversation in D1 (7 days anonymous / 30 days signed in). The
 *    current session_id (from SSE done) is stored with the messages and sent with the next question, so the server
 *    history (incl. tool calls) is used. The clock button opens the compact history list (GET /api/chat/sessions,
 *    probed once on first open; hidden when the Worker answers { available: false }): open a conversation
 *    (GET /api/chat/sessions/:id), delete one (two-step confirm, DELETE /api/chat/sessions/:id) or all.
 *  - An answer that stops before `done` (error event, dropped stream, network loss) keeps its partial text with a
 *    soft "interrupted" note and a "Retry this question" button; neither the question nor the partial answer is
 *    added to the history (the Worker does not commit it either).
 *  - Input Guardrail (Worker src/guardrail.js): 400 INPUT_BLOCKED (prompt injection) / INPUT_REJECTED (spam) shows a
 *    gentle bilingual notice in the bubble; nothing is counted, the question stays out of the history, no retry.
 */
(function () {
  'use strict';

  const drawer = document.getElementById('dso-chat');
  const fab = document.getElementById('dso-chat-fab');
  const dataEl = document.getElementById('dso-chat-data');
  if (!drawer || !fab || !dataEl) return;

  let DATA = {};
  try { DATA = JSON.parse(dataEl.textContent || '{}') || {}; } catch (e) { DATA = {}; }
  const CONFIG = window.DSO_CONFIG || {};
  const I18N = DATA.i18n || {};
  const API = String(drawer.getAttribute('data-chat-endpoint') || CONFIG.chatEndpoint || '').replace(/\/$/, '');
  const SITE_KEY = String(CONFIG.turnstileSiteKey || '');
  const MAX_CHARS = 600;
  const MAX_ROUNDS = 4;
  const MAX_STORED = 20;
  const STORE_KEY = 'dso-chat-v1';
  const REOPEN_KEY = 'dso-chat-reopen';
  const PAGE = DATA.page || {};
  const root = document.documentElement;

  const q = (sel) => drawer.querySelector(sel);
  const backdrop = document.querySelector('.chat-backdrop');
  const log = q('[data-chat-log]');
  const body = q('[data-chat-body]');
  const quotaEl = q('[data-chat-quota]');
  const quotaLabel = q('[data-chat-quota-label]');
  const quotaBar = q('[data-chat-quota-bar]');
  const quotaFill = q('[data-chat-quota-fill]');
  const LOW_PERCENT = 20;
  const suggest = q('[data-chat-suggest]');
  const loginCard = q('[data-chat-login]');
  const notice = q('[data-chat-notice]');
  const form = q('[data-chat-form]');
  const input = q('[data-chat-input]');
  const sendBtn = q('[data-chat-send]');
  const countEl = q('[data-chat-count]');
  const tsBox = q('[data-chat-turnstile]');
  const newBtn = q('[data-chat-new]');
  const historyToggle = q('[data-chat-history-toggle]');
  const historyPanel = q('[data-chat-history]');
  const historyList = q('[data-chat-history-list]');
  const historyState = q('[data-chat-history-state]');
  const historyBack = q('[data-chat-history-back]');
  const deleteAllBtn = q('[data-chat-delete-all]');
  const SESSION_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

  function t(key, vars) {
    let s = I18N[key] || '';
    if (vars) Object.keys(vars).forEach((k) => { s = s.split(`{${k}}`).join(String(vars[k])); });
    return s;
  }

  /* ------------------------------------------------------------ state */
  let quota = null;          // { authenticated, tier, percent, resetAt, limited, enabled }
  let status = 'idle';       // idle | loading | ready | offline | disabled
  let busy = false;
  let loadedOnce = false;
  // [{ role, content, sources? }], persisted across pages in localStorage (last MAX_STORED messages).
  const history = loadHistory();
  let sessionId = loadSessionId();   // v4.2: server conversation id ('' = a new one on the next question)
  let sessionsAvailable = null;      // null = not probed, true / false = GET /api/chat/sessions said so
  let historyOpen = false;

  function loadSessionId() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      const id = raw && typeof raw.session_id === 'string' ? raw.session_id : '';
      return SESSION_ID_RE.test(id) ? id : '';
    } catch (e) { return ''; }
  }

  function loadHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (!raw || raw.v !== 1 || !Array.isArray(raw.messages)) return [];
      return raw.messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-MAX_STORED)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 4000), sources: Array.isArray(m.sources) ? m.sources.slice(0, 6) : undefined }));
    } catch (e) { return []; }
  }

  function saveHistory() {
    while (history.length > MAX_STORED) history.shift();
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, updated: Date.now(), session_id: sessionId || undefined, messages: history })); } catch (e) { /* private mode */ }
  }

  /* ------------------------------------------------------------ page_context */
  let activeHeading = '';
  /** Heading text without the hover anchor ("#") that the theme appends to h2 / h3. */
  function headingText(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').replace(/\s*#+\s*$/, '').trim().slice(0, 120);
  }
  let selectedTag = PAGE.selected_tag || '';
  let activeRoadmap = '';

  function watchHeadings() {
    if (PAGE.page_type !== 'post' || typeof IntersectionObserver !== 'function') return;
    const heads = Array.from(document.querySelectorAll('.content h2[id], .content h3[id]'));
    if (!heads.length) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) activeHeading = headingText(e.target);
      });
    }, { rootMargin: '0px 0px -65% 0px' });
    heads.forEach((h) => io.observe(h));
  }

  function headingNow() {
    // IntersectionObserver keeps activeHeading fresh; fall back to the last heading above 35% of the viewport.
    if (PAGE.page_type !== 'post') return '';
    if (activeHeading) return activeHeading;
    let best = '';
    document.querySelectorAll('.content h2[id], .content h3[id]').forEach((h) => {
      if (h.getBoundingClientRect().top < window.innerHeight * 0.35) best = headingText(h);
    });
    return best;
  }

  function watchRoadmap() {
    const pill = document.querySelector('[data-track-pill]');
    if (pill) activeRoadmap = pill.getAttribute('data-track-pill') || '';
    if (PAGE.page_type !== 'roadmap') return;
    const tracks = Array.from(document.querySelectorAll('.rm-track[id]'));
    if (!tracks.length) return;
    activeRoadmap = (location.hash && document.getElementById(location.hash.slice(1)) && location.hash.slice(1)) || tracks[0].id;
    if (typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) activeRoadmap = e.target.id; });
    }, { rootMargin: '-30% 0px -55% 0px' });
    tracks.forEach((t) => io.observe(t));
  }

  window.addEventListener('dso:tag-select', (e) => {
    selectedTag = (e.detail && e.detail.name) || '';
  });

  function pageContext() {
    return {
      page_type: PAGE.page_type || 'other',
      url: location.pathname,
      lang: DATA.lang,
      slug: PAGE.slug || '',
      title: PAGE.title || document.title,
      active_heading: headingNow(),
      selected_tag: selectedTag,
      active_roadmap: activeRoadmap,
    };
  }

  function localDoneSlugs() {
    try {
      const st = JSON.parse(localStorage.getItem('dso-learning-v1') || 'null');
      const posts = st && st.posts ? st.posts : {};
      return Object.keys(posts).filter((k) => posts[k] && posts[k].done).slice(0, 400);
    } catch (e) { return []; }
  }

  function apiFetch(path, opts) {
    const o = opts || {};
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl && o.timeout ? setTimeout(() => ctrl.abort(), o.timeout) : null;
    return fetch(API + path, {
      method: o.method || 'GET',
      credentials: 'include',
      headers: o.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
    }).finally(() => { if (timer) clearTimeout(timer); });
  }

  function isOpen() { return drawer.classList.contains('is-open'); }

  function hasBudget() {
    return !!(quota && quota.enabled && quota.percent > 0 && !quota.limited);
  }

  function canAsk() {
    return status === 'ready' && !busy && hasBudget();
  }

  function resetLabel() {
    if (!quota || !quota.resetAt) return '';
    const d = new Date(quota.resetAt);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleDateString(DATA.lang === 'en' ? 'en-US' : 'zh-TW', { month: 'short', day: 'numeric', weekday: 'short' });
    } catch (e) { return d.toISOString().slice(0, 10); }
  }

  function showNotice(msg) {
    if (!notice) return;
    notice.textContent = msg || '';
    notice.hidden = !msg;
  }

  function render() {
    drawer.setAttribute('data-state', status);
    let label = t('quotaLoading');
    let state = status;
    let showBar = false;
    if (status === 'ready' && quota) {
      const pct = quota.percent;
      showBar = true;
      if (quota.limited === 'daily') {
        label = t('quotaDaily');
        state = 'daily';
      } else {
        label = quota.authenticated ? t('quotaAuth', { percent: pct }) : t('quotaAnon', { percent: pct });
        state = !hasBudget() ? 'empty' : pct < LOW_PERCENT ? 'low' : (quota.authenticated ? 'auth' : 'anon');
      }
    } else if (status === 'offline') {
      label = t('offline');
    } else if (status === 'disabled') {
      label = t('disabled');
    }
    if (quotaEl) quotaEl.setAttribute('data-state', state);
    if (quotaLabel) quotaLabel.textContent = label;
    else if (quotaEl) quotaEl.textContent = label;
    if (quotaBar) {
      quotaBar.hidden = !showBar;
      const pct = showBar ? quota.percent : 0;
      quotaBar.setAttribute('aria-valuenow', String(pct));
      if (quotaFill) quotaFill.style.width = `${pct}%`;
    }

    const needLogin = status === 'ready' && quota && !quota.authenticated && !hasBudget();
    const authAvailable = authStateNow() !== 'offline';
    if (loginCard) loginCard.hidden = !(needLogin && authAvailable);
    if (status === 'offline') showNotice(t('offline'));
    else if (status === 'disabled') showNotice(t('disabled'));
    else if (needLogin && !authAvailable) showNotice(t('offline'));
    else if (status === 'ready' && quota && quota.authenticated && !hasBudget()) showNotice(t('quotaExceeded', { reset: resetLabel() }));
    else if (status === 'ready' && quota && hasBudget() && quota.percent < LOW_PERCENT) showNotice(t('quotaLow', { reset: resetLabel() }));
    else if (notice && notice.getAttribute('data-sticky') !== 'true') showNotice('');

    const enabled = canAsk();
    if (input) input.disabled = !(status === 'ready' && hasBudget());
    if (sendBtn) sendBtn.disabled = !enabled || !input || !input.value.trim() || [...input.value].length > MAX_CHARS;
    if (suggest) {
      suggest.hidden = history.length > 0 || !!(log && log.querySelector('.chat-msg:not(.chat-intro)'));
      suggest.querySelectorAll('[data-chat-chip]').forEach((b) => { b.disabled = !enabled; });
    }
    updateCount();
  }

  function updateCount() {
    if (!countEl || !input) return;
    const n = [...input.value].length;
    countEl.textContent = `${n}/${MAX_CHARS}`;
    countEl.classList.toggle('is-over', n > MAX_CHARS);
  }

  function loadQuota() {
    if (!API) { status = 'offline'; render(); return Promise.resolve(); }
    if (!quota) { status = 'loading'; render(); }
    return apiFetch('/api/chat/quota', { timeout: 7000 })
      .then((res) => res.json().catch(() => null).then((data) => {
        if (!res.ok || !data || typeof data.percent_remaining !== 'number') { status = 'offline'; return; }
        quota = {
          authenticated: !!data.authenticated,
          tier: data.tier || (data.authenticated ? 'free' : 'anon'),
          percent: clampPercent(data.percent_remaining),
          resetAt: typeof data.reset_at === 'string' ? data.reset_at : '',
          limited: data.limited === 'daily' || data.limited === 'weekly' ? data.limited : null,
          enabled: data.enabled !== false,
        };
        status = quota.enabled ? 'ready' : 'disabled';
      }))
      .catch(() => { status = 'offline'; })
      .then(() => { loadedOnce = true; render(); });
  }

  /* ------------------------------------------------------------ open / close */
  let lastFocus = null;
  function open() {
    if (isOpen()) return;
    lastFocus = document.activeElement;
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    fab.setAttribute('aria-expanded', 'true');
    fab.classList.add('is-hidden');
    root.classList.add('dso-chat-open');
    if (backdrop) backdrop.hidden = false;
    if (!loadedOnce || status === 'offline') { loadQuota(); probeSessions(); }
    else render();
    setTimeout(() => { if (input && !input.disabled) input.focus({ preventScroll: true }); }, 60);
  }

  function close() {
    if (!isOpen()) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    fab.setAttribute('aria-expanded', 'false');
    fab.classList.remove('is-hidden');
    root.classList.remove('dso-chat-open');
    if (backdrop) backdrop.hidden = true;
    if (lastFocus && typeof lastFocus.focus === 'function' && drawer.contains(lastFocus) === false) lastFocus.focus({ preventScroll: true });
    else fab.focus({ preventScroll: true });
  }

  function authStateNow() {
    const a = window.dsoAuth;
    try { return a && typeof a.getState === 'function' ? a.getState().state : 'offline'; } catch (e) { return 'offline'; }
  }

  fab.addEventListener('click', open);
  document.querySelectorAll('[data-chat-close]').forEach((el) => el.addEventListener('click', close));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    const authModal = document.getElementById('dso-auth-modal');
    if (authModal && authModal.open) return; // let the dialog close first
    if (historyOpen) { closeHistory(); return; }
    close();
  });

  /* ------------------------------------------------------------ safe Markdown */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ESC[c]); }
  function unesc(s) { return String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[k]); }

  function safeHref(raw) {
    const url = unesc(raw).trim();
    if (/^https?:\/\/[^\s]+$/i.test(url)) return url;
    if (/^\/(?![/\\])[^\s]*$/.test(url)) return url;
    return null;
  }

  function renderMath(tex, display) {
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try { return window.katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html' }); } catch (e) { /* fall through */ }
    }
    const src = display ? `$$${tex}$$` : `\\(${tex}\\)`;
    return `<span class="chat-math-src${display ? ' is-display' : ''}">${esc(src)}</span>`;
  }

  function inline(s) {
    // s is already HTML-escaped.
    return s
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, text, href) => {
        const url = safeHref(href);
        if (!url) return text;
        const external = /^https?:\/\//i.test(url) && !new RegExp(`^${location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(/|$)`).test(url);
        return `<a href="${esc(url)}"${external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}>${text}</a>`;
      })
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  }

  /** Markdown -> HTML string. Every character from the model is escaped before any tag is produced. */
  function renderMarkdown(src) {
    const slots = [];
    const put = (html) => `\u0000${slots.push(html) - 1}\u0000`;
    // NUL delimits the placeholders below: drop it from the model's text so it can never forge a slot reference
    // (e.g. one that would land a slot's quoted HTML inside a link's href attribute).
    let text = String(src || '').replace(/\u0000/g, '').replace(/\r\n?/g, '\n');
    // 1. Fenced code, then math, then inline code: replaced by opaque placeholders.
    text = text.replace(/```([\w+-]*)\n?([\s\S]*?)(```|$)/g, (m, lang, code) => put(`<pre class="chat-code"><code>${esc(code.replace(/\n$/, ''))}</code></pre>`));
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex) => put(`<div class="chat-math-block">${renderMath(tex.trim(), true)}</div>`));
    text = text.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex) => put(`<div class="chat-math-block">${renderMath(tex.trim(), true)}</div>`));
    text = text.replace(/\\\(([\s\S]+?)\\\)/g, (m, tex) => put(renderMath(tex.trim(), false)));
    text = text.replace(/`([^`\n]+)`/g, (m, code) => put(`<code>${esc(code)}</code>`));
    // 2. Escape the rest, then build blocks line by line.
    const lines = esc(text).split('\n');
    const out = [];
    let list = null; // 'ul' | 'ol'
    let para = [];
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join('<br>'))}</p>`); para = []; } };
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
    lines.forEach((line) => {
      const trimmed = line.trim();
      let m;
      if (!trimmed) { flushPara(); closeList(); return; }
      if (/^\u0000\d+\u0000$/.test(trimmed) && /^<(pre|div)/.test(slots[+trimmed.slice(1, -1)] || '')) {
        flushPara(); closeList(); out.push(trimmed); return;
      }
      if ((m = trimmed.match(/^(#{1,6})\s+(.*)$/))) {
        flushPara(); closeList();
        out.push(`<p class="chat-h">${inline(m[2])}</p>`);
        return;
      }
      if ((m = trimmed.match(/^[-*+]\s+(.*)$/)) || (m = trimmed.match(/^\d+[.)]\s+(.*)$/))) {
        const kind = /^\d/.test(trimmed) ? 'ol' : 'ul';
        flushPara();
        if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
        out.push(`<li>${inline(m[1])}</li>`);
        return;
      }
      if ((m = trimmed.match(/^&gt;\s?(.*)$/))) {
        flushPara(); closeList();
        out.push(`<blockquote>${inline(m[1])}</blockquote>`);
        return;
      }
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) { flushPara(); closeList(); out.push('<hr>'); return; }
      closeList();
      para.push(trimmed);
    });
    flushPara();
    closeList();
    // 3. Restore placeholders (they contain only HTML we generated from escaped input).
    return out.join('').replace(/\u0000(\d+)\u0000/g, (m, i) => slots[+i] || '');
  }

  function hasMath(s) { return /\\\(|\\\[|\$\$/.test(s || ''); }

  let katexLoading = null;
  function ensureKatex() {
    if (window.katex) return Promise.resolve(true);
    if (katexLoading) return katexLoading;
    katexLoading = new Promise((resolve) => {
      if (!document.querySelector('link[href$="/lib/katex/katex.min.css"]')) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = '/lib/katex/katex.min.css';
        document.head.appendChild(css);
      }
      const s = document.createElement('script');
      s.src = '/lib/katex/katex.min.js';
      s.async = true;
      s.onload = () => resolve(!!window.katex);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
    return katexLoading;
  }

  /* ------------------------------------------------------------ messages */
  function scrollToEnd() {
    if (body) body.scrollTop = body.scrollHeight;
  }

  function addBubble(role, html, extraClass) {
    const wrap = document.createElement('div');
    wrap.className = `chat-msg is-${role}${extraClass ? ` ${extraClass}` : ''}`;
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    bubble.innerHTML = html;
    wrap.appendChild(bubble);
    if (log) log.appendChild(wrap);
    scrollToEnd();
    return bubble;
  }

  function addUser(text) {
    // Plain text only; CSS keeps line breaks.
    const bubble = addBubble('user', '');
    bubble.textContent = text;
    return bubble.parentNode;
  }

  function finishAnswer(bubble, text) {
    bubble.classList.remove('is-streaming');
    bubble.innerHTML = renderMarkdown(text);
    if (hasMath(text) && !window.katex) {
      ensureKatex().then((ok) => { if (ok) { bubble.innerHTML = renderMarkdown(text); scrollToEnd(); } });
    }
    scrollToEnd();
  }

  const SITE_PATH_RE = /^\/(?![/\\])[A-Za-z0-9._~%/#-]*$/;
  function cleanSources(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : [])
      .filter((x) => x && typeof x.url === 'string' && typeof x.title === 'string' && SITE_PATH_RE.test(x.url) && !seen.has(x.url) && seen.add(x.url))
      .slice(0, 6)
      .map((x) => ({ title: x.title.slice(0, 160), url: x.url }));
  }

  /** Collapsible "Sources" chips under an answer (closed by default). */
  function addSources(bubble, sources) {
    const list = cleanSources(sources);
    if (!list.length || !bubble || !bubble.parentNode) return;
    const box = document.createElement('details');
    box.className = 'chat-sources';
    const sum = document.createElement('summary');
    sum.className = 'chat-sources-sum';
    sum.textContent = `${t('sources')} · ${list.length}`;
    box.appendChild(sum);
    const wrap = document.createElement('div');
    wrap.className = 'chat-sources-list';
    list.forEach((x) => {
      const a = document.createElement('a');
      a.className = 'chat-source';
      a.href = x.url;
      a.textContent = x.title;
      a.setAttribute('data-chat-source', '');
      wrap.appendChild(a);
    });
    box.appendChild(wrap);
    bubble.parentNode.appendChild(box);
  }

  function setStatus(bubble, label) {
    let el = bubble.querySelector('.chat-status');
    if (!el) {
      bubble.innerHTML = '';
      el = document.createElement('div');
      el.className = 'chat-status';
      el.setAttribute('role', 'status');
      bubble.appendChild(el);
    }
    el.innerHTML = `<span class="chat-status-dot" aria-hidden="true"></span><span class="chat-status-text">${esc(label)}</span>`;
    scrollToEnd();
  }

  /** Re-draws the stored conversation (after a page change or on load). */
  function renderHistory() {
    if (!log) return;
    log.querySelectorAll('.chat-msg:not(.chat-intro)').forEach((n) => n.remove());
    history.forEach((m) => {
      if (m.role === 'user') addUser(m.content);
      else {
        const bubble = addBubble('assistant', '');
        finishAnswer(bubble, m.content);
        if (m.sources) addSources(bubble, m.sources);
      }
    });
  }

  function newChat() {
    if (busy) return;
    history.length = 0;
    sessionId = '';
    saveHistory();
    if (historyOpen) closeHistory();
    renderHistory();
    showNotice('');
    render();
    if (input && !input.disabled) input.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------ v4.2 conversation history */
  function showHistoryToggle() {
    if (historyToggle) historyToggle.hidden = !(sessionsAvailable === true && API);
  }

  /** One GET /api/chat/sessions on first open: shows the History button only if the Worker stores conversations. */
  function probeSessions() {
    if (!API || sessionsAvailable !== null) return Promise.resolve();
    return apiFetch('/api/chat/sessions', { timeout: 7000 })
      .then((res) => res.json().catch(() => null).then((data) => {
        sessionsAvailable = !!(res.ok && data && data.available === true && Array.isArray(data.sessions));
        if (sessionsAvailable) renderSessionList(data.sessions);
      }))
      .catch(() => { sessionsAvailable = null; })
      .then(showHistoryToggle);
  }

  function sessionDate(raw) {
    const d = new Date(String(raw || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(raw || '')) ? '' : 'Z'));
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString(DATA.lang === 'en' ? 'en-US' : 'zh-TW', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); }
  }

  function setHistoryState(msg) {
    if (!historyState) return;
    historyState.textContent = msg || '';
    historyState.hidden = !msg;
  }

  const TRASH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';

  /** Two-step confirm on a button: first click arms it for 4 s, the second runs `action`. */
  function confirmClick(btn, action) {
    if (btn.classList.contains('is-confirm')) {
      clearTimeout(btn._dsoTimer);
      btn.classList.remove('is-confirm');
      action();
      return;
    }
    btn.classList.add('is-confirm');
    const label = btn.querySelector('.chat-confirm-label');
    if (label) label.textContent = t('deleteConfirm');
    else { btn.setAttribute('data-label', btn.textContent); btn.textContent = t('deleteConfirm'); }
    btn._dsoTimer = setTimeout(() => {
      btn.classList.remove('is-confirm');
      if (label) label.textContent = '';
      else btn.textContent = btn.getAttribute('data-label') || '';
    }, 4000);
  }

  function renderSessionList(list) {
    if (!historyList) return;
    historyList.innerHTML = '';
    const items = (Array.isArray(list) ? list : []).filter((x) => x && SESSION_ID_RE.test(String(x.id || '')));
    items.forEach((x) => {
      const li = document.createElement('li');
      li.className = 'chat-history-row';
      li.setAttribute('data-session-id', x.id);
      if (x.id === sessionId) li.classList.add('is-current');
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'chat-history-item';
      open.setAttribute('data-chat-session-open', x.id);
      const title = document.createElement('span');
      title.className = 'chat-history-name';
      title.textContent = String(x.title || '').slice(0, 80) || '…';
      const when = document.createElement('span');
      when.className = 'chat-history-date';
      when.textContent = sessionDate(x.updated_at);
      open.appendChild(title);
      open.appendChild(when);
      open.addEventListener('click', () => openSession(x.id));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chat-history-del';
      del.setAttribute('data-chat-session-delete', x.id);
      del.setAttribute('aria-label', `${t('deleteChat')}: ${title.textContent}`);
      del.title = t('deleteChat');
      del.innerHTML = `${TRASH_SVG}<span class="chat-confirm-label"></span>`;
      del.addEventListener('click', () => confirmClick(del, () => deleteSession(x.id, li)));
      li.appendChild(open);
      li.appendChild(del);
      historyList.appendChild(li);
    });
    if (deleteAllBtn) deleteAllBtn.hidden = !items.length;
    setHistoryState(items.length ? '' : t('historyEmpty'));
  }

  function loadSessionList() {
    setHistoryState(t('historyLoading'));
    return apiFetch('/api/chat/sessions', { timeout: 7000 })
      .then((res) => res.json().catch(() => null).then((data) => {
        if (!res.ok || !data || !Array.isArray(data.sessions)) { setHistoryState(t('historyError')); return; }
        sessionsAvailable = data.available === true;
        renderSessionList(data.sessions);
      }))
      .catch(() => setHistoryState(t('historyError')))
      .then(showHistoryToggle);
  }

  function openHistory() {
    if (!historyPanel || busy) return;
    historyOpen = true;
    drawer.setAttribute('data-view', 'history');
    historyPanel.hidden = false;
    if (historyToggle) historyToggle.setAttribute('aria-expanded', 'true');
    if (body) body.scrollTop = 0;
    loadSessionList();
    setTimeout(() => { if (historyBack) historyBack.focus({ preventScroll: true }); }, 30);
  }

  function closeHistory() {
    if (!historyPanel) return;
    historyOpen = false;
    drawer.removeAttribute('data-view');
    historyPanel.hidden = true;
    if (historyToggle) historyToggle.setAttribute('aria-expanded', 'false');
    scrollToEnd();
  }

  function openSession(id) {
    if (busy) return;
    setHistoryState(t('historyLoading'));
    apiFetch(`/api/chat/sessions/${encodeURIComponent(id)}`, { timeout: 7000 })
      .then((res) => res.json().catch(() => null).then((data) => {
        if (!res.ok || !data || !Array.isArray(data.messages)) {
          setHistoryState(t('historyError'));
          if (res.status === 404) loadSessionList(); // expired or deleted elsewhere
          return;
        }
        history.length = 0;
        data.messages
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .slice(-MAX_STORED)
          .forEach((m) => history.push({ role: m.role, content: m.content.slice(0, 4000), sources: m.role === 'assistant' ? cleanSources(m.sources) : undefined }));
        sessionId = id;
        saveHistory();
        renderHistory();
        closeHistory();
        render();
      }))
      .catch(() => setHistoryState(t('historyError')));
  }

  function forgetCurrent(id) {
    if (id && id !== sessionId) return;
    history.length = 0;
    sessionId = '';
    saveHistory();
    renderHistory();
    render();
  }

  function deleteSession(id, li) {
    apiFetch(`/api/chat/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', timeout: 7000 })
      .then((res) => {
        if (!res.ok && res.status !== 404) { setHistoryState(t('historyError')); return; }
        if (li && li.parentNode) li.parentNode.removeChild(li);
        forgetCurrent(id);
        const left = historyList ? historyList.querySelectorAll('.chat-history-row').length : 0;
        if (deleteAllBtn) deleteAllBtn.hidden = !left;
        setHistoryState(left ? '' : t('historyEmpty'));
      })
      .catch(() => setHistoryState(t('historyError')));
  }

  function deleteAllSessions() {
    apiFetch('/api/chat/sessions', { method: 'DELETE', timeout: 7000 })
      .then((res) => {
        if (!res.ok) { setHistoryState(t('historyError')); return; }
        renderSessionList([]);
        forgetCurrent('');
      })
      .catch(() => setHistoryState(t('historyError')));
  }

  /* ------------------------------------------------------------ Turnstile */
  let tsLoading = null;
  let tsWidget = null;
  let tsResolve = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(true);
    if (tsLoading) return tsLoading;
    tsLoading = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = () => resolve(!!window.turnstile);
      s.onerror = () => { tsLoading = null; resolve(false); };
      document.head.appendChild(s);
    });
    return tsLoading;
  }

  function turnstileToken() {
    if (!SITE_KEY || (quota && quota.authenticated)) return Promise.resolve('');
    return loadTurnstile().then((ok) => {
      if (!ok || !window.turnstile || !tsBox) return '';
      return new Promise((resolve) => {
        const done = (tok) => { if (tsResolve) { tsResolve = null; clearTimeout(timer); resolve(tok || ''); } };
        const timer = setTimeout(() => done(''), 20000);
        tsResolve = done;
        try {
          tsBox.hidden = false;
          if (tsWidget === null) {
            tsWidget = window.turnstile.render(tsBox, {
              sitekey: SITE_KEY,
              size: 'flexible',
              appearance: 'interaction-only',
              execution: 'execute',
              language: DATA.lang === 'en' ? 'en' : 'zh-tw',
              theme: root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
              callback: (tok) => { if (tsResolve) tsResolve(tok); },
              'error-callback': () => { if (tsResolve) tsResolve(''); },
              'expired-callback': () => {},
            });
          } else {
            window.turnstile.reset(tsWidget);
          }
          window.turnstile.execute(tsWidget);
        } catch (e) {
          done('');
        }
      });
    });
  }

  /* ------------------------------------------------------------ SSE reading */
  function readSse(res, onEvent) {
    const reader = res.body && res.body.getReader ? res.body.getReader() : null;
    if (!reader) return res.text().then((txt) => parseBlocks(txt + '\n\n', onEvent));
    const decoder = new TextDecoder();
    let buf = '';
    function pump() {
      return reader.read().then(({ value, done }) => {
        buf += done ? decoder.decode() : decoder.decode(value, { stream: true });
        buf = buf.replace(/\r\n?/g, '\n');
        const cut = buf.lastIndexOf('\n\n');
        if (cut >= 0) {
          parseBlocks(buf.slice(0, cut + 2), onEvent);
          buf = buf.slice(cut + 2);
        }
        if (done) { if (buf.trim()) parseBlocks(buf + '\n\n', onEvent); return; }
        return pump();
      });
    }
    return pump();
  }

  function parseBlocks(text, onEvent) {
    text.split('\n\n').forEach((block) => {
      if (!block.trim()) return;
      let event = 'message';
      const data = [];
      block.split('\n').forEach((line) => {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      });
      let payload = null;
      try { payload = JSON.parse(data.join('\n')); } catch (e) { payload = null; }
      onEvent(event, payload);
    });
  }

  /* ------------------------------------------------------------ ask */
  function clampPercent(n) {
    const v = Math.round(Number(n));
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
  }

  /** Budget update from SSE meta / done / error or a 429 body: { percent_remaining, reset_at?, limited? }. */
  function applyBudget(data) {
    if (!quota || !data || typeof data.percent_remaining !== 'number') return;
    quota.percent = clampPercent(data.percent_remaining);
    if (typeof data.reset_at === 'string') quota.resetAt = data.reset_at;
    if ('limited' in data) quota.limited = data.limited === 'daily' || data.limited === 'weekly' ? data.limited : null;
    else if (quota.percent > 0 && quota.limited === 'weekly') quota.limited = null;
  }

  function ask(question) {
    const text = String(question || '').trim();
    if (!text || busy) return;
    if ([...text].length > MAX_CHARS) { showNotice(t('tooLong')); return; }
    if (!canAsk()) { render(); return; }
    busy = true;
    showNotice('');
    if (historyOpen) closeHistory();
    const userRow = addUser(text);
    const messages = history.slice(-MAX_ROUNDS * 2).map((m) => ({ role: m.role, content: m.content })).concat([{ role: 'user', content: text }]);
    history.push({ role: 'user', content: text });
    saveHistory();
    if (input) { input.value = ''; autosize(); }
    render();
    const bubble = addBubble('assistant', `<span class="chat-typing" aria-label="${esc(t('thinking'))}"><i></i><i></i><i></i></span>`);
    bubble.classList.add('is-streaming');
    let answer = '';
    let frame = 0;
    const paint = () => {
      frame = 0;
      bubble.innerHTML = renderMarkdown(answer) + '<span class="chat-caret" aria-hidden="true"></span>';
      scrollToEnd();
    };

    let sources = [];
    let gotDone = false;
    let questionDropped = false;
    const dropQuestion = () => {
      if (questionDropped) return;
      questionDropped = true;
      const last = history[history.length - 1];
      if (last && last.role === 'user' && last.content === text) { history.pop(); saveHistory(); }
    };
    /** "Retry this question": removes the failed pair and asks again. */
    const addRetry = (row) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chat-retry';
      btn.setAttribute('data-chat-retry', '');
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
      const label = document.createElement('span');
      label.textContent = t('retry');
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        if (busy || !canAsk()) { render(); return; }
        if (userRow && userRow.parentNode) userRow.parentNode.removeChild(userRow);
        if (row && row.parentNode) row.parentNode.removeChild(row);
        ask(text);
      });
      row.appendChild(btn);
    };
    const fail = (msg, opts) => {
      bubble.classList.remove('is-streaming');
      bubble.parentNode.classList.add('is-error');
      bubble.textContent = msg;
      if (!(opts && opts.keepQuestion)) dropQuestion();
      if (opts && opts.retry) addRetry(bubble.parentNode);
      scrollToEnd();
    };
    /** The stream stopped before `done`: keep the partial text, mark it, offer a retry, keep it out of history. */
    const interrupted = () => {
      bubble.classList.remove('is-streaming');
      finishAnswer(bubble, answer);
      const row = bubble.parentNode;
      row.classList.add('is-interrupted');
      const note = document.createElement('p');
      note.className = 'chat-interrupted-note';
      note.setAttribute('role', 'status');
      note.textContent = t('interrupted');
      row.appendChild(note);
      addRetry(row);
      dropQuestion();
      scrollToEnd();
    };

    turnstileToken()
      .then((turnstileTokenValue) => apiFetch('/api/chat', {
        method: 'POST',
        body: Object.assign({
          lang: DATA.lang,
          messages,
          page_context: pageContext(),
          turnstileToken: turnstileTokenValue,
        }, sessionId ? { session_id: sessionId } : {}, DATA.slug ? { slug: DATA.slug, related: Array.isArray(DATA.related) ? DATA.related : [] } : {},
        quota && quota.authenticated ? {} : { local_done_slugs: localDoneSlugs() }),
      }))
      .then((res) => {
        const type = res.headers.get('Content-Type') || '';
        if (!res.ok || !type.includes('text/event-stream')) {
          return res.json().catch(() => null).then((data) => {
            const code = data && data.code;
            if (code === 'AUTH_REQUIRED') {
              applyBudget(Object.assign({ percent_remaining: 0, limited: 'weekly' }, data));
              if (quota) quota.authenticated = false;
              fail(quota && quota.limited === 'daily' ? t('quotaDaily') : t('authRequired'));
            } else if (code === 'QUOTA_EXCEEDED') {
              applyBudget(Object.assign({ percent_remaining: 0, limited: 'weekly' }, data));
              fail(t('quotaExceeded', { reset: resetLabel() }));
            } else if (code === 'TURNSTILE_FAILED') {
              fail(t('turnstileFailed'));
            } else if (code === 'CHAT_DISABLED') {
              status = 'disabled';
              fail(t('disabled'));
            } else if (code === 'TOO_LONG') {
              fail(t('tooLong'));
            } else if (code === 'INPUT_BLOCKED' || code === 'INPUT_REJECTED') {
              // Input Guardrail: a soft notice, nothing counted, kept out of the history, no retry button.
              fail(t(code === 'INPUT_BLOCKED' ? 'inputBlocked' : 'inputRejected'));
              bubble.parentNode.classList.add('is-guardrail');
            } else {
              applyBudget(data);
              fail(t('error'), { retry: true });
            }
          });
        }
        return readSse(res, (event, payload) => {
          if (event === 'meta' && payload) {
            applyBudget(payload);
            render();
          } else if (event === 'status' && payload && typeof payload.label === 'string') {
            if (!answer) setStatus(bubble, payload.label.slice(0, 80) || t('working'));
          } else if (event === 'sources' && Array.isArray(payload)) {
            sources = cleanSources(payload);
          } else if (event === 'delta' && payload && typeof payload.t === 'string') {
            answer += payload.t;
            if (!frame) frame = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(paint) : setTimeout(paint, 16);
          } else if (event === 'done') {
            gotDone = true;
            applyBudget(payload);
            if (payload && typeof payload.session_id === 'string' && SESSION_ID_RE.test(payload.session_id)) {
              sessionId = payload.session_id;
              if (sessionsAvailable !== true) { sessionsAvailable = true; showHistoryToggle(); }
            }
          } else if (event === 'error') {
            applyBudget(payload);
            if (!answer) fail(t('error'), { retry: true });
          }
        }).then(() => {
          if (frame) { if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame); clearTimeout(frame); }
          frame = 0;
          if (answer && gotDone) {
            finishAnswer(bubble, answer);
            addSources(bubble, sources);
            history.push({ role: 'assistant', content: answer, sources: sources.length ? sources : undefined });
            saveHistory();
          } else if (answer) {
            interrupted();
          } else if (!bubble.parentNode.classList.contains('is-error')) {
            fail(t('error'), { retry: true });
          }
        });
      })
      .catch(() => {
        if (frame) { if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame); clearTimeout(frame); }
        frame = 0;
        if (answer) { interrupted(); return; }
        status = 'offline';
        fail(t('offline'), { retry: true });
      })
      .then(() => {
        busy = false;
        render();
        if (input && !input.disabled && isOpen()) input.focus({ preventScroll: true });
      });
  }

  /* ------------------------------------------------------------ wiring */
  function autosize() {
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }

  if (input) {
    input.addEventListener('input', () => { autosize(); render(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        ask(input.value);
      }
    });
  }
  if (form) form.addEventListener('submit', (e) => { e.preventDefault(); ask(input ? input.value : ''); });
  if (suggest) {
    suggest.querySelectorAll('[data-chat-chip]').forEach((chip) => {
      chip.addEventListener('click', () => ask(chip.textContent));
    });
  }
  if (newBtn) newBtn.addEventListener('click', newChat);
  if (historyToggle) historyToggle.addEventListener('click', () => (historyOpen ? closeHistory() : openHistory()));
  if (historyBack) historyBack.addEventListener('click', closeHistory);
  if (deleteAllBtn) deleteAllBtn.addEventListener('click', () => confirmClick(deleteAllBtn, deleteAllSessions));
  // A site link inside the drawer (answer or sources) opens the drawer again on the next page.
  drawer.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target === '_blank') return;
    const href = a.getAttribute('href') || '';
    if (/^\/(?![/\\])/.test(href) || href.startsWith(location.origin + '/')) {
      try { sessionStorage.setItem(REOPEN_KEY, '1'); } catch (err) { /* ignore */ }
    }
  });
  // Another tab cleared or extended the conversation.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORE_KEY || busy) return;
    history.length = 0;
    loadHistory().forEach((m) => history.push(m));
    sessionId = loadSessionId();
    renderHistory();
    render();
  });
  drawer.querySelectorAll('[data-chat-login-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.dsoAuth && typeof window.dsoAuth.openLoginModal === 'function') window.dsoAuth.openLoginModal({ source: 'chat' });
    });
  });

  // Sign-in state changes (auth.js 'dso:auth-change'): refresh the quota if the drawer was used.
  let lastAuth = authStateNow();
  window.addEventListener('dso:auth-change', (e) => {
    const now = (e.detail && e.detail.state) || authStateNow();
    if (now === lastAuth) return; // sync-status-only change
    lastAuth = now;
    if (loadedOnce && (now === 'signed-in' || now === 'anonymous')) {
      loadQuota();
      // Another owner now: its own conversations (the previous session id is not theirs).
      sessionsAvailable = null;
      sessionId = '';
      saveHistory();
      probeSessions().then(() => { if (historyOpen) loadSessionList(); });
    } else render();
  });

  watchHeadings();
  watchRoadmap();
  renderHistory();
  render();
  let reopen = false;
  try { reopen = sessionStorage.getItem(REOPEN_KEY) === '1'; sessionStorage.removeItem(REOPEN_KEY); } catch (e) { reopen = false; }
  if (reopen) open();
  window.DSOChat = {
    open, close, ask, newChat, openHistory, closeHistory,
    state: () => ({ status, quota: quota ? { ...quota } : null, busy, messages: history.length, sessionId, sessionsAvailable, historyOpen }),
    pageContext,
    renderMarkdown,
  };
})();
