/* ==========================================================================
   DataSci Ocean — /tools/agent-cost/ (layouts/_shortcodes/agent-cost.html)
   Mounts the articles' own cost widgets in tabs and keeps their inputs in the URL, so a copied link restores
   them. The widgets are not modified: inputs are read from and written to their controls, which also means the
   browser clamps out-of-range numbers from a hand-edited link to each slider's min / max / step.

   URL: ?calc=tax|snowball|compaction plus the inputs of that calculator (the controls' data-k names, model,
   preset, limit). Unknown names and values are ignored. The widgets write only numbers they computed and their
   own copy, never the parameters, into the page.
   ========================================================================== */
const root = document.querySelector('[data-agent-cost]');
const LIMITS = ['64.8k', '100.8k', '167k', 'never']; // order of the compaction rows (data-pick)
const LANG = root.dataset.lang === 'en' ? 'en' : 'zh-tw';
const panels = Array.from(root.querySelectorAll('[data-calc]'));
const tabs = Array.from(root.querySelectorAll('.dso-tab-btn'));
const status = root.querySelector('[data-agent-cost-status]');
const mounted = new Map(); // panel -> promise of its stage

const activePanel = () => panels.find((p) => !p.hidden) || panels[0];

/* --------------------------------------------------- controls <-> params */
function readInputs(stage) {
  const out = {};
  const model = stage.querySelector('select[data-model]');
  if (model) out.model = model.value;
  const preset = stage.querySelector('[data-preset][aria-pressed="true"]');
  if (preset) out.preset = preset.dataset.preset;
  stage.querySelectorAll('input[data-k]').forEach((el) => {
    out[el.dataset.k] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
  });
  const pick = stage.querySelector('[data-pick][aria-pressed="true"]');
  if (pick) out.limit = LIMITS[Number(pick.dataset.pick)];
  return out;
}

function fire(el) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function writeInputs(stage, params) {
  const model = stage.querySelector('select[data-model]');
  const wanted = params.get('model');
  if (model && Array.from(model.options).some((o) => o.value === wanted)) { model.value = wanted; fire(model); }
  // Preset first: it sets several inputs at once, and editing one of them afterwards releases it.
  const preset = Array.from(stage.querySelectorAll('[data-preset]')).find((b) => b.dataset.preset === params.get('preset'));
  if (preset) preset.click();
  stage.querySelectorAll('input[data-k]').forEach((el) => {
    const v = params.get(el.dataset.k);
    if (el.type === 'checkbox') {
      if ((v === '0' || v === '1') && el.checked !== (v === '1')) { el.checked = v === '1'; fire(el); }
    } else if (v !== null && /^\d{1,9}$/.test(v)) {
      const before = el.value;
      el.value = v;
      if (el.value !== before) fire(el);
    }
  });
  const pick = stage.querySelector(`[data-pick="${LIMITS.indexOf(params.get('limit'))}"]`);
  if (pick) pick.click();
}

/* ---------------------------------------------------------------- URL */
const OWN = new Set(['calc', 'model', 'preset', 'limit']); // plus every data-k seen so far
let written = '';
let timer = null;

function currentQuery() {
  const panel = activePanel();
  return new URLSearchParams({ calc: panel.dataset.calc, ...readInputs(panel.querySelector('.widget-stage')) });
}

function writeUrl() {
  clearTimeout(timer);
  const own = currentQuery();
  if (own.toString() === written) return;
  written = own.toString();
  const url = new URL(window.location.href);
  Array.from(url.searchParams.keys()).forEach((k) => { if (OWN.has(k)) url.searchParams.delete(k); });
  own.forEach((v, k) => { OWN.add(k); url.searchParams.set(k, v); });
  try { window.history.replaceState(window.history.state, '', url); } catch (e) {}
  syncLangLink();
}

// Browsers rate-limit replaceState, and dragging a slider fires dozens of events a second.
function scheduleUrl() {
  clearTimeout(timer);
  timer = setTimeout(writeUrl, 200);
}

// Switching language keeps the inputs.
function syncLangLink() {
  document.querySelectorAll('a.lang-switch').forEach((a) => {
    a.setAttribute('href', `${a.getAttribute('href').split('?')[0]}?${written}`);
  });
}

/* --------------------------------------------------------------- mount */
function mount(panel, params) {
  if (!mounted.has(panel)) {
    const stage = panel.querySelector('.widget-stage');
    mounted.set(panel, import(stage.dataset.src).then((m) => {
      m.default(stage, { lang: LANG });
      stage.querySelectorAll('input[data-k]').forEach((el) => OWN.add(el.dataset.k));
      if (params) writeInputs(stage, params);
      ['input', 'change', 'click'].forEach((type) => stage.addEventListener(type, scheduleUrl));
      return stage;
    }));
  }
  return mounted.get(panel);
}

const failed = () => { status.textContent = status.dataset.error; };

// site.js drives the tabs; a panel is mounted the first time it shows, because the charts measure their width.
new MutationObserver(() => {
  const panel = activePanel();
  const again = mounted.has(panel);
  mount(panel).then(() => {
    if (panel !== activePanel()) return;
    if (again) window.dispatchEvent(new Event('resize')); // the window may have changed size while it was hidden
    writeUrl();
  }).catch(failed);
}).observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden'] });

root.querySelector('[data-agent-cost-copy]').addEventListener('click', async () => {
  if (!mounted.has(activePanel())) return;
  try {
    await mounted.get(activePanel());
    writeUrl();
    await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?${currentQuery()}`);
    status.textContent = status.dataset.copied;
  } catch (e) {
    status.textContent = status.dataset.failed;
  }
  setTimeout(() => { status.textContent = ''; }, 4000);
});

/* --------------------------------------------------------------- start */
const params = new URLSearchParams(window.location.search);
const first = panels.find((p) => p.dataset.calc === params.get('calc')) || panels[0];
mount(first, params).then(() => {
  written = currentQuery().toString(); // opening the page never rewrites its URL; the first change does
  if (params.has('calc')) syncLangLink();
}).catch(failed);
panels.forEach((p, i) => {
  if (p.hidden !== (p !== first)) p.hidden = p !== first;
  tabs[i].setAttribute('aria-selected', String(p === first));
  tabs[i].tabIndex = p === first ? 0 : -1;
});
