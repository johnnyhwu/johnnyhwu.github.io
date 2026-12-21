/**
 * HarnessTax widget 1: harness tax calculator.
 * Prices one coding-agent run in Pi, Codex and Claude Code from the same task shape, split into
 * prefix (linear in turns), accumulated context (quadratic in turns) and output.
 * Prices: HarnessTax Table 41 (USD per 1M tokens). First-call sizes: Figure 6a / Table 38 (Fable 5).
 * "Measured behaviour" scales turns (Figure 1) and output per turn (Table 28) for Fable 5 on TB4.
 * The per-turn tool-output factors in that mode are back-solved from the accumulated-context cost in Figure 6b.
 * This is a simplified model for seeing the shape of the bill, not a reproduction of the paper's runs.
 */

const MODELS = [
  { id: 'fable5', name: 'Claude Fable 5', fresh: 10, read: 1, write: 12.5, out: 50 },
  { id: 'opus55', name: 'Claude Opus 5.5', fresh: 4, read: 0.2, write: 5, out: 20 },
  { id: 'sonnet46', name: 'Claude Sonnet 4.6', fresh: 3, read: 0.3, write: 3.75, out: 15 },
  { id: 'sol', name: 'GPT-5.6 Sol', fresh: 4, read: 0.4, write: 5, out: 20 },
  { id: 'luna', name: 'GPT-5.6 Luna', fresh: 0.2, read: 0.02, write: 0.25, out: 1.2 },
];

const HARNESSES = [
  { id: 'pi', name: 'Pi', prefix: 2700, turns: 1, out: 1, tool: 1 },
  { id: 'codex', name: 'Codex CLI', prefix: 15000, turns: 79 / 40, out: 2057 / 1984, tool: 0.26 },
  { id: 'cc', name: 'Claude Code', prefix: 32000, turns: 52 / 40, out: 2703 / 1984, tool: 1.15 },
];

const PRESETS = {
  short: { turns: 15, tool: 600, out: 400, cache: true, behave: false },
  long: { turns: 40, tool: 4500, out: 2000, cache: true, behave: true },
};

const PARTS = [
  ['prefix', 'var(--accent)'],
  ['acc', 'var(--gold-bright)'],
  ['out', 'var(--rose)'],
];

const COPY = {
  zh: {
    model: '模型單價',
    presets: '情境',
    short: '短任務',
    long: '長任務',
    turns: '輪數',
    tool: '每輪新增的工具輸出',
    out: '每輪模型輸出',
    cache: '提示快取生效（關掉後，每輪重送的歷史都付全價）',
    behave: '套用 Fable 5 在 TB4 的行為差異：Claude Code 輪數 1.3 倍、每輪多寫 36%；Codex 輪數約 2 倍，但每輪新增的工具輸出較少',
    prefix: '前綴',
    acc: '累積上下文',
    outPart: '輸出',
    taxLabel: '外殼成本倍率（Claude Code ÷ Pi）',
    doubled: '輪數加倍後，Pi 的帳單',
    share: 'Claude Code 多花的錢來自前綴',
    turnUnit: '輪',
    chart: '三套外殼的單次任務成本拆解',
    say: (tax, share, d) =>
      share >= 50
        ? `現在的差距主要是「前綴稅」：多付的錢有 ${share}% 來自工具定義與指令。把輪數往右拉，累積上下文會變大，前綴的佔比就被稀釋。`
        : `前綴只解釋了 ${share}% 的價差，其餘來自更多輪數、更多輸出，以及跟著變肥的歷史。這時只刪工具定義，救不了帳單。`,
    note: '簡化模型：三套外殼做同樣的事，沒有壓縮、沒有 Subagent。單價取自論文 Table 41，前綴大小取自 Fable 5 的首通請求（2.7K／15K／32K），切換模型時只換單價。行為差異中的輪數與輸出是論文實測值，每輪工具輸出的比例則由論文 Figure 6 的成本反推。用來看比例，不是論文的實測值。',
    money: (v) => (v < 1 ? v.toFixed(3) : v.toFixed(2)) + ' 美元',
  },
  en: {
    model: 'Model prices',
    presets: 'Scenario',
    short: 'Short task',
    long: 'Long task',
    turns: 'Turns',
    tool: 'New tool output per turn',
    out: 'Model output per turn',
    cache: 'Prompt caching works (off: every re-sent token is billed at full price)',
    behave: 'Apply Fable 5’s TB4 behavior: Claude Code takes 1.3× the turns and writes 36% more per turn; Codex takes about 2× the turns but adds less tool output in each',
    prefix: 'Prefix',
    acc: 'Accumulated context',
    outPart: 'Output',
    taxLabel: 'Cost ratio (Claude Code ÷ Pi)',
    doubled: 'Pi’s bill if turns double',
    share: 'Claude Code’s extra cost from the prefix',
    turnUnit: 'turns',
    chart: 'Cost of one task in three harnesses, by component',
    say: (tax, share) =>
      share >= 50
        ? `Right now the gap is mostly a prefix tax: ${share}% of the extra money pays for tool definitions and instructions. Drag turns to the right and accumulated context grows until it dilutes that share.`
        : `The prefix explains only ${share}% of the gap. The rest is extra turns, extra output and the history they fatten. Deleting tool definitions alone will not rescue this bill.`,
    note: 'Simplified model: all three harnesses do the same work, with no compaction and no subagents. Prices come from Table 41 of the paper; prefix sizes are Fable 5’s first calls (2.7K / 15K / 32K), and switching models changes prices only. In the behavior option, turns and output are measured values, while the tool-output ratio is back-solved from the costs in Figure 6. Read it for proportions, not as measurements from the paper.',
    money: (v) => '$' + (v < 1 ? v.toFixed(3) : v.toFixed(2)),
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function runCost(h, s, price) {
  const n = Math.max(1, Math.round(s.turns * (s.behave ? h.turns : 1)));
  const out = s.out * (s.behave ? h.out : 1);
  const step = s.tool * (s.behave ? h.tool : 1) + out; // context added by each turn
  const read = s.cache ? price.read : price.fresh;
  const write = s.cache ? price.write : price.fresh;
  // Call 1 writes the prefix; calls 2..n re-send it. Call k (k >= 2) writes the newest chunk and re-sends k-2 older ones.
  const prefix = (h.prefix * (write + (n - 1) * read)) / 1e6;
  const acc = (step * ((n - 1) * write + (((n - 1) * (n - 2)) / 2) * read)) / 1e6;
  const o = (n * out * price.out) / 1e6;
  return { n, prefix, acc, out: o, total: prefix + acc + o };
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { model: 'fable5', preset: 'short', ...PRESETS.short };

  if (!document.getElementById('dso-htx-style')) {
    const s = document.createElement('style');
    s.id = 'dso-htx-style';
    s.textContent = `
      .htx { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .htx-row { display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center; }
      .htx-field { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 0.82rem; font-weight: 700; color: var(--text-heading); }
      .htx select { font: inherit; font-weight: 600; padding: 6px 8px; min-height: 36px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); }
      .htx-btn { font: inherit; font-size: 0.82rem; font-weight: 600; min-height: 36px; padding: 6px 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .htx-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .htx-btn:focus-visible, .htx select:focus-visible, .htx input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .htx-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px 18px; }
      .htx-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .htx-slider > span { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .htx-slider b { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .htx-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .htx-check { display: flex; gap: 8px; align-items: flex-start; font-size: 0.82rem; line-height: 1.5; color: var(--text-primary); cursor: pointer; }
      .htx-check input { margin-top: 4px; flex: none; accent-color: var(--accent); }
      .htx-bars { display: flex; flex-direction: column; gap: 10px; }
      .htx-bar-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.82rem; color: var(--text-primary); margin-bottom: 4px; }
      .htx-bar-head span { color: var(--text-secondary); }
      .htx-bar-head b { font-family: var(--font-mono); color: var(--text-heading); white-space: nowrap; }
      .htx-track { height: 26px; background: var(--bg-subtle); border-radius: 4px; overflow: hidden; }
      .htx-fill { height: 100%; display: flex; gap: 2px; transition: width 0.2s ease; }
      .htx-fill i { display: block; height: 100%; min-width: 0; }
      .htx-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.78rem; color: var(--text-secondary); }
      .htx-legend i { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
      .htx-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
      .htx-stat { padding: 9px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); min-width: 0; }
      .htx-stat small { display: block; font-size: 0.75rem; line-height: 1.4; color: var(--text-secondary); }
      .htx-stat b { font-family: var(--font-mono); font-size: 1.15rem; color: var(--text-heading); }
      .htx p { margin: 0; line-height: 1.6; }
      .htx-say { font-size: 0.88rem; color: var(--text-primary); }
      .htx-note { font-size: 0.78rem; color: var(--text-secondary); }
      @media (prefers-reduced-motion: reduce) { .htx-fill { transition: none; } }
    `;
    document.head.appendChild(s);
  }

  const slider = (k, min, max, step) => `
    <label class="htx-slider"><span>${esc(t[k])}<b data-v="${k}"></b></span>
      <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" aria-label="${esc(t[k])}"></label>`;

  rootEl.innerHTML = `
    <div class="htx">
      <div class="htx-row">
        <div class="htx-field" role="group" aria-label="${esc(t.presets)}">${esc(t.presets)}
          <button type="button" class="htx-btn" data-preset="short">${esc(t.short)}</button>
          <button type="button" class="htx-btn" data-preset="long">${esc(t.long)}</button>
        </div>
        <label class="htx-field">${esc(t.model)}
          <select data-model>${MODELS.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
        </label>
      </div>
      <div class="htx-sliders">
        ${slider('turns', 2, 120, 1)}
        ${slider('tool', 0, 10000, 100)}
        ${slider('out', 100, 4000, 100)}
      </div>
      <label class="htx-check"><input type="checkbox" data-k="cache"><span>${esc(t.cache)}</span></label>
      <label class="htx-check"><input type="checkbox" data-k="behave"><span>${esc(t.behave)}</span></label>
      <div class="htx-bars" data-bars role="group" aria-label="${esc(t.chart)}"></div>
      <div class="htx-legend">
        <span><i style="background:var(--accent)"></i>${esc(t.prefix)}</span>
        <span><i style="background:var(--gold-bright)"></i>${esc(t.acc)}</span>
        <span><i style="background:var(--rose)"></i>${esc(t.outPart)}</span>
      </div>
      <div class="htx-stats" data-stats aria-live="polite"></div>
      <p class="htx-say" data-say></p>
      <p class="htx-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);
  const tokens = (v) => (v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(v));

  function render() {
    const price = MODELS.find((m) => m.id === state.model);
    rootEl.querySelectorAll('input[type="range"]').forEach((el) => {
      el.value = state[el.dataset.k];
      $(`[data-v="${el.dataset.k}"]`).textContent = el.dataset.k === 'turns' ? state.turns : tokens(state[el.dataset.k]);
    });
    rootEl.querySelectorAll('input[type="checkbox"]').forEach((el) => { el.checked = state[el.dataset.k]; });
    rootEl.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === state.preset)));

    const rows = HARNESSES.map((h) => ({ h, c: runCost(h, state, price) }));
    const max = Math.max(...rows.map((r) => r.c.total));
    const names = { prefix: t.prefix, acc: t.acc, out: t.outPart };
    $('[data-bars]').innerHTML = rows
      .map(({ h, c }) => `
        <div>
          <div class="htx-bar-head"><span>${esc(h.name)} · ${c.n} ${esc(t.turnUnit)}</span><b>${t.money(c.total)}</b></div>
          <div class="htx-track"><div class="htx-fill" style="width:${((c.total / max) * 100).toFixed(2)}%">${PARTS.map(
            ([k, color]) => `<i title="${esc(names[k])}: ${t.money(c[k])}" style="background:${color};flex:${(c[k] / c.total).toFixed(4)} 1 0"></i>`
          ).join('')}</div></div>
        </div>`)
      .join('');

    const pi = rows[0].c;
    const cc = rows[2].c;
    const extra = cc.total - pi.total;
    const share = Math.max(0, Math.min(100, Math.round(((cc.prefix - pi.prefix) / extra) * 100)));
    const doubled = runCost(HARNESSES[0], { ...state, turns: state.turns * 2 }, price).total / pi.total;
    $('[data-stats]').innerHTML = `
      <div class="htx-stat"><small>${esc(t.taxLabel)}</small><b data-tax>${(cc.total / pi.total).toFixed(2)}×</b></div>
      <div class="htx-stat"><small>${esc(t.share)}</small><b>${share}%</b></div>
      <div class="htx-stat"><small>${esc(t.doubled)}</small><b>${doubled.toFixed(1)}×</b></div>`;
    $('[data-say]').textContent = t.say(cc.total / pi.total, share);
  }

  rootEl.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    state[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    state.preset = '';
    render();
  });
  $('[data-model]').addEventListener('change', (e) => { state.model = e.target.value; render(); });
  rootEl.querySelectorAll('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      Object.assign(state, PRESETS[b.dataset.preset], { preset: b.dataset.preset });
      render();
    })
  );
  render();
}
