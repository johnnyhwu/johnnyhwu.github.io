/* ==========================================================================
   DataSci Ocean — Anonymous event beacon + author opt-out (window.dsoMetrics)
   Concatenated in front of site.js, so every other script can rely on it.

   track(event, { slug, label, value }) -> POST /event on the metrics Worker. Only whitelisted names are
   counted there, as daily totals: no IP, User-Agent, cookie, user id or email is sent or stored. Failures
   are always silent. Names and labels must match EVENT_WHITELIST / EVENT_LABELS in
   cloudflare-worker/metrics-worker.js.

   Author opt-out: open any page once with ?dso_metrics=off (?dso_metrics=on turns it back on). The choice is
   localStorage['dso_metrics_off'] = '1' in this browser; while set, no event, hit or like is written.
   ========================================================================== */
(function () {
  'use strict';

  const OFF_KEY = 'dso_metrics_off';
  const VISIT_KEY = 'dso_last_visit';
  const CONFIG = window.DSO_CONFIG || {};
  const LANG = CONFIG.lang === 'en' ? 'en' : 'zh-tw';
  const pageKey = document.body.getAttribute('data-post-key') || '';

  /* ------------------------------------------------------------ opt-out */
  let off = false;
  try { off = localStorage.getItem(OFF_KEY) === '1'; } catch (e) {}

  function notice(text) {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.setAttribute('data-dso-metrics-notice', '');
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;max-width:88vw;'
      + 'padding:10px 16px;border-radius:10px;background:#12303a;color:#fff;font-size:14px;line-height:1.5';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }

  function applySwitch() {
    const url = new URL(window.location.href);
    const wanted = url.searchParams.get('dso_metrics');
    if (wanted !== 'off' && wanted !== 'on') return;
    off = wanted === 'off';
    let saved = true;
    try {
      if (off) {
        localStorage.setItem(OFF_KEY, '1');
        localStorage.removeItem(VISIT_KEY); // turning it back on later must not look like a returning reader
      } else {
        localStorage.removeItem(OFF_KEY);
      }
    } catch (e) { saved = false; }
    // Drop the parameter so a copied link never switches somebody else's browser.
    url.searchParams.delete('dso_metrics');
    try { window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash); } catch (e) {}
    const en = LANG === 'en';
    if (!saved) notice(en ? 'Could not save the statistics setting in this browser.' : '無法在此瀏覽器儲存統計設定。');
    else if (off) notice(en ? 'This browser is now excluded from site statistics.' : '此瀏覽器已排除於站內統計。');
    else notice(en ? 'This browser counts in site statistics again.' : '此瀏覽器已恢復計入站內統計。');
  }
  try { applySwitch(); } catch (e) {}

  /* ------------------------------------------------------------- beacon */
  function track(event, opts) {
    const o = opts || {};
    const detail = { event, slug: o.slug !== undefined ? o.slug : pageKey, lang: LANG, label: o.label || '', value: o.value };
    try { window.dispatchEvent(new CustomEvent('dso:learning-event', { detail })); } catch (e) {}
    const api = (CONFIG.metricsEndpoint || '').replace(/\/$/, '');
    if (!api || off) return;
    const params = new URLSearchParams({ event, lang: LANG });
    if (detail.slug) params.set('slug', detail.slug);
    if (detail.label) params.set('label', String(detail.label).slice(0, 32));
    if (typeof detail.value === 'number' && isFinite(detail.value)) params.set('value', String(Math.round(detail.value)));
    try {
      fetch(`${api}/event?${params.toString()}`, { method: 'POST', keepalive: true }).catch(() => {});
    } catch (e) {}
  }

  window.dsoMetrics = { track, isOff: () => off };

  /* -------------------------------- related_click / sponsor_click links */
  function onLinkClick(e) {
    if (e.type === 'auxclick' && e.button !== 1) return; // middle click opens a tab; right click does not
    const a = e.target instanceof Element ? e.target.closest('a[data-dso-event]') : null;
    if (a) track(a.getAttribute('data-dso-event'), { label: a.getAttribute('data-dso-label') || '' });
  }
  document.addEventListener('click', onLinkClick);
  document.addEventListener('auxclick', onLinkClick);

  /* ------------ widget_use: first real interaction per widget per page view */
  const CONTROLS = 'button, a, input, select, textarea, label, summary, canvas, [role="button"], [role="tab"], [tabindex]';
  document.querySelectorAll('.widget-stage[data-widget]').forEach((stage) => {
    let used = false;
    const onUse = (e) => {
      // isTrusted: a widget that drives itself is not a reader using it.
      if (used || !e.isTrusted || !(e.target instanceof Element)) return;
      // Clicks on plain text do not count; clickable SVG marks have no control element but do show a pointer cursor.
      if (!e.target.closest(CONTROLS) && getComputedStyle(e.target).cursor !== 'pointer') return;
      used = true;
      // Pages outside posts (no data-post-key) name themselves, e.g. data-slug="tools/agent-cost".
      track('widget_use', { slug: stage.getAttribute('data-slug') || undefined, label: stage.getAttribute('data-widget') });
    };
    // Capture phase: widgets re-render on click and may detach the target before the event bubbles up here.
    ['click', 'input', 'change'].forEach((type) => stage.addEventListener(type, onUse, true));
  });

  /* --------------------------------- return_visit: computed on this device
     localStorage['dso_last_visit'] holds only the last visit's local calendar day (days since 1970). The first
     page view of a later day sends one coarse bucket; the date and the exact gap never leave the browser. */
  function returnBucket(days) {
    if (days <= 1) return 'd1';
    if (days <= 7) return 'd2-7';
    if (days <= 28) return 'd8-28';
    return 'd29-up';
  }

  function recordVisit() {
    if (off) return;
    const now = new Date();
    const today = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
    let last;
    try {
      last = parseInt(localStorage.getItem(VISIT_KEY) || '', 10);
      if (last === today) return;
      localStorage.setItem(VISIT_KEY, String(today));
    } catch (e) { return; } // storage unavailable: a visit could not be told apart from a return
    if (last > 0 && last < today) track('return_visit', { label: returnBucket(today - last) });
  }
  recordVisit();
})();
