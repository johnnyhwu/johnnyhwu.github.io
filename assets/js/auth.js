/* ==========================================================================
   DataSci Ocean — optional sign-in (Google / GitHub SSO), loaded before learning.js
   Owns: GET /auth/me, POST /auth/logout, the header / mobile-drawer account slot (login button, avatar
   menu), the #dso-auth-modal dialog (default copy, the "first done" nudge copy, the newsletter opt-in
   box, pre-ticked on every open and untickable before sign-in) and the OAuth redirect (/auth/<provider>?returnTo=...[&newsletter=1]).
   Progress sync (POST /api/progress/merge, PUT /api/progress) stays in learning.js, which subscribes to
   the 'dso:auth-change' event and reports back through dsoAuth.setSyncStatus().

   window.dsoAuth
     getState()                                  -> { state, user, syncStatus, lastSyncedAt }
     openLoginModal({ source, context })         source: 'header' | 'drawer' | 'roadmap' | 'chat' | 'first_done'
     startOAuth(provider, { newsletterOptIn })   navigates to the Worker's consent redirect
     logout()                                    -> Promise
     setSyncStatus(status, time)                 status: 'idle' | 'syncing' | 'synced' | 'error'
     markAnonymous()                             a 401 from the API: drop back to anonymous
   window 'dso:auth-change' CustomEvent, detail = { state, user, syncStatus, lastSyncedAt, previousState, reason }

   States (<html data-dso-auth> and [data-auth-slot] data-auth-state):
     unknown   -> /auth/me in flight (login button shown)
     anonymous -> login button; [data-auth-open] opens #dso-auth-modal
     signed-in -> avatar menu
     offline   -> API unreachable / not configured: sign-in UI hidden, local-only mode
   Nothing here ever blocks reading: every failure degrades to local-only mode.
   ========================================================================== */
(function () {
  'use strict';

  const root = document.documentElement;
  const CONFIG = window.DSO_CONFIG || {};
  const I18N = CONFIG.i18n || {};
  const LANG = CONFIG.lang === 'en' ? 'en' : 'zh-tw';
  const AUTH_API = (CONFIG.authEndpoint || '').replace(/\/$/, '');
  const PROVIDERS = ['google', 'github'];
  const VARIANT_SOURCES = ['first_done'];

  function t(key, vars) {
    let s = I18N[key] || '';
    if (vars) Object.keys(vars).forEach((k) => { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  const pageKey = document.body.getAttribute('data-post-key') || '';
  // Header slot (avatar + dropdown, >= 820px) and the mobile-drawer slot (< 820px) render the same state.
  const authSlots = Array.from(document.querySelectorAll('[data-auth-slot]'));
  const authSlot = authSlots.find((el) => el.querySelector('[data-auth-avatar]')) || null;
  const authModal = document.getElementById('dso-auth-modal');
  const optInBox = authModal ? authModal.querySelector('[data-auth-newsletter]') : null;
  const roadmap = document.querySelector('[data-roadmap]');
  const rmSync = roadmap ? roadmap.querySelector('[data-rm-sync]') : null;
  const rmToast = roadmap ? roadmap.querySelector('[data-rm-sync-toast]') : null;

  let authState = AUTH_API ? 'unknown' : 'offline';
  let currentUser = null;
  let syncStatus = 'idle';
  let lastSyncedAt = null;
  let toastTimer = null;
  let modalSource = 'header';

  /* ---------------------------------------------------------------- helpers */
  function apiFetch(url, opts) {
    const o = opts || {};
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), o.timeout || 8000) : null;
    const init = {
      method: o.method || 'GET',
      credentials: 'include',
      headers: o.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
      keepalive: !!o.keepalive,
      signal: ctrl ? ctrl.signal : undefined,
    };
    return fetch(url, init)
      .then((res) => res.json().catch(() => null).then((data) => ({ ok: res.ok, status: res.status, data })))
      .finally(() => { if (timer) clearTimeout(timer); });
  }

  // Anonymous event beacon, same contract as learning.js (POST /event, whitelisted names, no PII).
  function track(event, opts) {
    const o = opts || {};
    const detail = { event, slug: o.slug !== undefined ? o.slug : pageKey, lang: LANG, label: o.label || '', value: o.value };
    window.dispatchEvent(new CustomEvent('dso:learning-event', { detail }));
    const api = (CONFIG.metricsEndpoint || '').replace(/\/$/, '');
    if (!api) return;
    const params = new URLSearchParams({ event, lang: LANG });
    if (detail.slug) params.set('slug', detail.slug);
    if (detail.label) params.set('label', String(detail.label).slice(0, 32));
    try {
      fetch(`${api}/event?${params.toString()}`, { method: 'POST', keepalive: true }).catch(() => {});
    } catch (e) {}
  }

  function publicUser() {
    return currentUser ? { ...currentUser } : null;
  }

  function getState() {
    return { state: authState, user: publicUser(), syncStatus, lastSyncedAt: lastSyncedAt ? lastSyncedAt.toISOString() : null };
  }

  function emit(previousState, reason) {
    const detail = { ...getState(), previousState, reason };
    try { window.dispatchEvent(new CustomEvent('dso:auth-change', { detail })); } catch (e) {}
  }

  /* ---------------------------------------------------------------- render */
  function showRoadmapToast(msg) {
    if (!rmToast) return;
    rmToast.textContent = msg;
    rmToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { rmToast.hidden = true; }, 6000);
  }

  function syncLabel() {
    if (syncStatus === 'syncing') return t('authSyncing');
    if (syncStatus === 'error') return t('authSyncError');
    if (syncStatus === 'synced' && lastSyncedAt) {
      let time = '';
      try { time = lastSyncedAt.toLocaleTimeString(LANG === 'en' ? 'en-US' : 'zh-TW', { hour: '2-digit', minute: '2-digit' }); } catch (e) {}
      return t('authSynced', { time });
    }
    return t('authSyncIdle');
  }

  function renderSlot(slot) {
    slot.setAttribute('data-auth-state', authState);
    slot.hidden = authState === 'offline';
    const loginBtn = slot.querySelector('[data-auth-open]');
    const userBox = slot.querySelector('[data-auth-user]');
    const signedIn = authState === 'signed-in' && !!currentUser;
    if (loginBtn) loginBtn.hidden = signedIn;
    if (userBox) userBox.hidden = !signedIn;
    if (!signedIn) return;
    const name = currentUser.name || '';
    const img = slot.querySelector('[data-auth-avatar-img]');
    const initial = slot.querySelector('[data-auth-avatar-initial]');
    const hasAvatar = /^https:\/\//.test(currentUser.avatar || '');
    if (img) {
      if (hasAvatar && img.getAttribute('src') !== currentUser.avatar) img.setAttribute('src', currentUser.avatar);
      img.hidden = !hasAvatar;
    }
    if (initial) { initial.textContent = (name.trim()[0] || '·').toUpperCase(); initial.hidden = hasAvatar; }
    const nameEl = slot.querySelector('[data-auth-name]');
    if (nameEl) nameEl.textContent = t('authSignedInAs', { name }) || name;
    const prov = slot.querySelector('[data-auth-provider-label]');
    if (prov) prov.textContent = currentUser.provider === 'github' ? t('authProviderGithub') : t('authProviderGoogle');
    const status = slot.querySelector('[data-auth-sync-status]');
    if (status) { status.textContent = syncLabel(); status.setAttribute('data-state', syncStatus); }
    const dot = slot.querySelector('[data-auth-sync-dot]');
    if (dot) dot.setAttribute('data-state', syncStatus);
  }

  function renderAuth() {
    root.setAttribute('data-dso-auth', authState);
    root.setAttribute('data-dso-sync', syncStatus);
    authSlots.forEach(renderSlot);
    if (!(authState === 'signed-in' && currentUser)) closeAuthMenu();
    if (rmSync) {
      const signedIn = authState === 'signed-in' && !!currentUser;
      rmSync.classList.toggle('is-synced', signedIn);
      const text = rmSync.querySelector('[data-rm-sync-text]');
      if (text) text.textContent = signedIn ? t('roadmapSyncedText', { name: currentUser.name || '' }) : text.getAttribute('data-default') || text.textContent;
      rmSync.querySelectorAll('[data-auth-open]').forEach((b) => { b.hidden = signedIn; });
      const st = rmSync.querySelector('[data-rm-sync-status]');
      if (st) { st.hidden = !signedIn; st.textContent = signedIn ? syncLabel() : ''; }
    }
  }

  /* ---------------------------------------------------------------- state */
  function setState(next, user, reason) {
    const prev = authState;
    const prevId = currentUser ? currentUser.id : null;
    currentUser = user
      ? { id: String(user.id || ''), name: String(user.name || ''), avatar: String(user.avatar || ''), provider: String(user.provider || '') }
      : null;
    authState = next;
    if (next !== 'signed-in') { syncStatus = 'idle'; lastSyncedAt = null; }
    renderAuth();
    if (prev !== next || prevId !== (currentUser ? currentUser.id : null)) emit(prev, reason);
  }

  function setSyncStatus(status, time) {
    if (['idle', 'syncing', 'synced', 'error'].indexOf(status) < 0) return;
    syncStatus = status;
    if (status === 'synced') {
      const d = time ? new Date(time) : new Date();
      lastSyncedAt = isNaN(d.getTime()) ? new Date() : d;
    }
    renderAuth();
    emit(authState, 'sync');
  }

  function markAnonymous() {
    if (authState === 'offline') return;
    setState('anonymous', null, 'unauthorized');
  }

  /* ---------------------------------------------------------------- OAuth + modal */
  function returnToHere() {
    return window.location.pathname + window.location.search + window.location.hash;
  }

  function oauthUrl(provider, newsletterOptIn) {
    let u = `${AUTH_API}/auth/${provider}?returnTo=${encodeURIComponent(returnToHere())}`;
    if (newsletterOptIn) u += '&newsletter=1';
    return u;
  }

  function newsletterTicked() {
    return !!(optInBox && optInBox.checked);
  }

  function refreshProviderLinks() {
    if (!authModal) return;
    const nl = newsletterTicked();
    authModal.querySelectorAll('[data-auth-provider]').forEach((a) => {
      a.setAttribute('href', oauthUrl(a.getAttribute('data-auth-provider'), nl));
    });
  }

  function startOAuth(provider, opts) {
    if (PROVIDERS.indexOf(provider) < 0 || !AUTH_API) return;
    const nl = !!(opts && opts.newsletterOptIn);
    track('login_cta_click', { label: `go-${provider}${nl ? '-nl' : ''}` });
    window.location.assign(oauthUrl(provider, nl));
  }

  // Swap the dialog copy for the source: [data-auth-variant="first_done"] vs [data-auth-variant="default"].
  function applyVariant(source) {
    if (!authModal) return;
    const variant = VARIANT_SOURCES.indexOf(source) >= 0 ? source : 'default';
    authModal.setAttribute('data-source', source);
    authModal.setAttribute('data-variant', variant);
    authModal.querySelectorAll('[data-auth-variant]').forEach((el) => {
      // toggleAttribute, not .hidden: the badge icons are <svg>, which has no `hidden` property.
      el.toggleAttribute('hidden', el.getAttribute('data-auth-variant') !== variant);
    });
  }

  function openLoginModal(opts) {
    const o = typeof opts === 'string' ? { source: opts } : (opts || {});
    const source = String(o.source || 'header');
    track('login_cta_click', { slug: source === 'roadmap' ? 'roadmap' : pageKey, label: source });
    if (authState === 'offline' || !authModal || typeof authModal.showModal !== 'function') {
      showRoadmapToast(t('authUnavailable'));
      return false;
    }
    if (authState === 'signed-in') return false;
    modalSource = source;
    applyVariant(source);
    // The newsletter box is re-ticked on every open (the reader can untick it before choosing a provider);
    // refresh right away so the provider links carry &newsletter=1 from the moment the dialog shows.
    if (optInBox) optInBox.checked = true;
    refreshProviderLinks();
    if (!authModal.open) authModal.showModal();
    return true;
  }

  function closeAuthMenu() {
    if (!authSlot) return;
    const menu = authSlot.querySelector('[data-auth-menu]');
    const btn = authSlot.querySelector('[data-auth-avatar]');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function logout() {
    closeAuthMenu();
    const done = () => { setState('anonymous', null, 'logout'); };
    if (!AUTH_API) { done(); return Promise.resolve(); }
    return apiFetch(`${AUTH_API}/auth/logout`, { method: 'POST', body: {} }).then(done, done);
  }

  /* ---------------------------------------------------------------- wiring */
  document.querySelectorAll('[data-auth-open]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      openLoginModal({ source: btn.getAttribute('data-auth-open') || 'header' });
    });
  });

  if (authModal) {
    const close = authModal.querySelector('[data-auth-close]');
    if (close) close.addEventListener('click', () => authModal.close());
    authModal.querySelectorAll('[data-auth-dismiss]').forEach((b) => {
      b.addEventListener('click', () => {
        track('login_cta_click', { label: `dismiss-${modalSource}` });
        authModal.close();
      });
    });
    authModal.addEventListener('click', (e) => { if (e.target === authModal) authModal.close(); });
    // Unticking drops &newsletter=1 from both provider links; re-ticking restores it.
    if (optInBox) optInBox.addEventListener('change', refreshProviderLinks);
    authModal.querySelectorAll('[data-auth-provider]').forEach((a) => {
      a.addEventListener('click', () => {
        // Refresh at click time: the hash may have changed and the opt-in box may have been toggled.
        a.setAttribute('href', oauthUrl(a.getAttribute('data-auth-provider'), newsletterTicked()));
        track('login_cta_click', { label: `go-${a.getAttribute('data-auth-provider')}${newsletterTicked() ? '-nl' : ''}` });
      });
    });
    applyVariant('header');
  }

  if (authSlot) {
    const avatarBtn = authSlot.querySelector('[data-auth-avatar]');
    const menu = authSlot.querySelector('[data-auth-menu]');
    if (avatarBtn && menu) {
      avatarBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = menu.hidden;
        menu.hidden = !open;
        avatarBtn.setAttribute('aria-expanded', String(open));
        if (open) renderAuth();
      });
      document.addEventListener('click', (e) => { if (!menu.hidden && !authSlot.contains(e.target)) closeAuthMenu(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { closeAuthMenu(); avatarBtn.focus(); } });
    }
  }

  authSlots.forEach((slot) => {
    slot.querySelectorAll('[data-auth-logout]').forEach((btn) => btn.addEventListener('click', () => { logout(); }));
  });

  if (rmSync) {
    const text = rmSync.querySelector('[data-rm-sync-text]');
    if (text) text.setAttribute('data-default', text.textContent);
  }

  window.dsoAuth = { getState, openLoginModal, startOAuth, logout, setSyncStatus, markAnonymous, apiFetch };
  // Legacy alias (v2 API) kept for older callers.
  window.DSOAuth = {
    state: () => authState,
    user: publicUser,
    syncStatus: () => syncStatus,
    open: (source) => openLoginModal({ source: source || 'header' }),
    sync: () => (window.DSOLearning && typeof window.DSOLearning.syncNow === 'function' ? window.DSOLearning.syncNow() : Promise.resolve()),
  };

  renderAuth();
  if (AUTH_API) {
    apiFetch(`${AUTH_API}/auth/me`, { timeout: 6000 })
      .then((r) => {
        if (r.ok && r.data && r.data.authenticated && r.data.user) setState('signed-in', r.data.user, 'me');
        else if (r.ok) setState('anonymous', null, 'me');
        else setState('offline', null, 'me');
      })
      .catch(() => setState('offline', null, 'me'));
  }
})();
