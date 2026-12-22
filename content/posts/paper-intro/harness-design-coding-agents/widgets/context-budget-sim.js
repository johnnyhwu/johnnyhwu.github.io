/**
 * Harness design widget 2: context-budget simulator for the five context-management tiers (T0-T4).
 * Mechanisms follow §2.3 of arXiv:2609.20804: the history H is split into preamble / middle M / recent window
 * (30% of the window, at least 2 turns); only M is compressed. M1 replaces bulky tool outputs with short stubs,
 * M3 folds the oldest middle events into a running summary through an extra LLM call. T1-T3 act at the hard
 * threshold B2 = 0.85; T4 elides at the soft threshold B1 = 0.60 and summarizes only if still above B2.
 * Tool outputs are truncated at 24k characters (about 6k tokens here) before they enter H.
 * Event sizes, stub size, preamble and summary growth are illustrative assumptions, not values from the paper.
 */

const WINDOWS = [32, 64, 96, 128];
const TIERS = ['T0', 'T1', 'T2', 'T3', 'T4'];
const PREAMBLE = 3000;
const RESPONSE = 80; // model tokens per turn (mostly the tool call itself)
const STUB = 30;
const BULKY = 500; // only outputs above this are elided
const CAP = 6000; // 24k-character truncation, roughly 6k tokens
const PATTERN = [0.35, 1.9, 0.55, 0.8, 2.6, 0.4, 1.1, 0.6, 1.5, 0.3, 0.9, 2.1, 0.5, 0.7, 1.3, 0.45];

export function simulate(tier, windowK, avgOut, turns) {
  const W = windowK * 1000;
  const B1 = 0.6 * W;
  const B2 = 0.85 * W;
  const recentBudget = 0.3 * W;
  const ev = []; // { out, elided, folded }
  let summary = 0;
  let m1 = 0, m3 = 0, sumTok = 0, inputTok = 0, peak = 0, overflowAt = 0;
  const series = [];

  const size = (e) => RESPONSE + (e.elided ? STUB : e.out);
  const live = () => ev.filter((e) => !e.folded);
  const recentStart = (L) => {
    // newest events that fit in the recent budget, at least 2
    let acc = 0, k = L.length;
    while (k > 0) {
      const s = size(L[k - 1]);
      if (L.length - k >= 2 && acc + s > recentBudget) break;
      acc += s; k--;
    }
    return k;
  };
  const usage = () => PREAMBLE + summary + live().reduce((a, e) => a + size(e), 0);
  const elide = (keepLast) => {
    const L = live();
    const r = keepLast ? Math.max(0, L.length - keepLast) : recentStart(L);
    let did = false;
    for (let i = 0; i < r; i++) if (!L[i].elided && L[i].out > BULKY) { L[i].elided = true; did = true; }
    if (did) m1++;
    return did;
  };
  const summarize = (target) => {
    const L = live();
    const r = recentStart(L);
    let i = 0, folded = 0;
    while (i < r && usage() > target) {
      folded += size(L[i]); L[i].folded = true; i++;
      summary = Math.min(3500, summary + 0.12 * size(L[i - 1]));
    }
    if (folded) { m3++; sumTok += folded + summary + 600; }
  };

  for (let t = 0; t < turns; t++) {
    const u0 = usage();
    inputTok += u0; // the model reads the whole managed history this turn
    ev.push({ out: Math.min(CAP, Math.round(avgOut * PATTERN[t % PATTERN.length])), elided: false, folded: false });
    let u = usage();
    if (tier === 'T0') {
      if (u > W) { overflowAt = t + 1; series.push(Math.min(u, W * 1.08)); break; }
    } else if (tier === 'T1' || tier === 'T2') {
      if (u >= B2) elide();
    } else if (tier === 'T3') {
      if (u >= B2) summarize(B1);
    } else if (tier === 'T4') {
      if (u >= B1) elide();
      if (usage() >= B2) summarize(B1);
    }
    // safety valve: if a managed tier is still past the window, elide everything but the 2-turn floor
    if (tier !== 'T0' && usage() > W) elide(2);
    u = usage();
    peak = Math.max(peak, u);
    series.push(u);
  }
  return { series, m1, m3, sumTok, inputTok, peak: peak / W, overflowAt, W };
}

const COPY = {
  zh: {
    window: '視窗預算',
    tier: '管理等級',
    out: '每回合工具輸出（平均）',
    turns: '回合數',
    chart: '每回合結束時的上下文用量',
    b1: 'B1 軟門檻 0.60',
    b2: 'B2 硬門檻 0.85',
    table: '同樣條件下，五個等級並排比較',
    cols: ['等級', '峰值／視窗', 'M3 摘要次數', '摘要額外 tokens', '主模型累計輸入'],
    overflow: (t) => `第 ${t} 回合爆窗`,
    tierDesc: {
      T0: 'T0：什麼都不做，用量一路往上，撞到視窗就終止。',
      T1: 'T1：用到 85% 才把中段的肥大輸出換成短 Stub。省錢，但峰值常常貼著天花板。',
      T2: 'T2：和 T1 一樣，只是原文另外存起來可以取回；對用量曲線沒有影響。',
      T3: 'T3：用到 85% 就呼叫 LLM 把最舊的中段事件摺成摘要，每次都要多付一筆摘要費。',
      T4: 'T4：60% 先免費省略，仍超過 85% 才摘要。曲線壓得最低，摘要也最少。',
    },
    say: (r) => r,
    tok: (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.round(v / 1000) + 'k'),
    note: '簡化模型：每回合工具輸出大小依固定的波動序列產生，單次上限約 6k tokens（對應 24k 字元截斷）；前言 3k、Stub 30 tokens、每回合模型輸出 80 tokens、摘要最多 3.5k 都是本文假設。門檻與「只壓縮中段、保留前言與最近 30%」照論文設定。用來看機制的形狀，不是論文的實測值。',
  },
  en: {
    window: 'Window budget',
    tier: 'Tier',
    out: 'Tool output per turn (avg)',
    turns: 'Turns',
    chart: 'Context in use at the end of each turn',
    b1: 'B1 soft 0.60',
    b2: 'B2 hard 0.85',
    table: 'All five tiers under the same settings',
    cols: ['Tier', 'Peak / window', 'M3 summaries', 'Extra summary tokens', 'Main-model input'],
    overflow: (t) => `Overflow at turn ${t}`,
    tierDesc: {
      T0: 'T0: does nothing. Usage climbs until it hits the window and the run ends.',
      T1: 'T1: at 85% it swaps bulky middle outputs for short stubs. Cheap, but the peak often sits near the ceiling.',
      T2: 'T2: same curve as T1; the originals are just stored so they can be recalled.',
      T3: 'T3: at 85% it calls the LLM to fold the oldest middle events into a summary, paying for a summary call each time.',
      T4: 'T4: elides for free at 60% and summarizes only if still above 85%. Lowest curve, fewest summaries.',
    },
    say: (r) => r,
    tok: (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.round(v / 1000) + 'k'),
    note: 'Simplified model: tool-output sizes follow a fixed fluctuating sequence, capped at about 6k tokens (the 24k-character truncation); the 3k preamble, 30-token stubs, 80 model tokens per turn and 3.5k summary cap are our assumptions. Thresholds and "compress only the middle, keep the preamble and the newest 30%" follow the paper. It shows the shape of each mechanism, not measurements from the paper.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { win: 32, tier: 'T4', out: 2500, turns: 80 };

  if (!document.getElementById('dso-cbs-style')) {
    const s = document.createElement('style');
    s.id = 'dso-cbs-style';
    s.textContent = `
      .cbs { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .cbs-row { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
      .cbs-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .cbs-btn { font: inherit; font-size: 0.8rem; font-weight: 600; min-height: 34px; padding: 5px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .cbs-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .cbs-btn:focus-visible, .cbs input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .cbs-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px 18px; }
      .cbs-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .cbs-slider > span { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .cbs-slider b { font-family: var(--font-mono); color: var(--accent); }
      .cbs-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .cbs-chart { width: 100%; height: auto; display: block; background: var(--bg-subtle); border-radius: 6px; }
      .cbs-chart text { font-family: var(--font-mono); font-size: 11px; fill: var(--text-secondary); }
      .cbs-desc { font-size: 0.86rem; line-height: 1.6; margin: 0; color: var(--text-primary); }
      .cbs-tablewrap { overflow-x: auto; }
      .cbs .table-wrapper { margin: 0; box-shadow: none; border: 0; }
      .cbs table { width: 100%; border-collapse: collapse; font-size: 0.78rem; margin: 0; }
      .cbs th, .cbs td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: right; white-space: nowrap; color: var(--text-primary); }
      .cbs th:first-child, .cbs td:first-child { text-align: left; }
      .cbs th { font-weight: 700; color: var(--text-secondary); font-size: 0.72rem; }
      .cbs td { font-family: var(--font-mono); }
      .cbs tr.on td { background: var(--accent-bg); color: var(--text-heading); font-weight: 700; }
      .cbs .cbs-bad { color: var(--amber); }
      .cbs-cap { font-size: 0.78rem; font-weight: 700; color: var(--text-heading); }
      .cbs-note { font-size: 0.76rem; line-height: 1.6; color: var(--text-secondary); margin: 0; }
    `;
    document.head.appendChild(s);
  }

  const group = (k, items, label) =>
    `<div class="cbs-group" role="group" aria-label="${esc(label)}">${esc(label)} ${items
      .map(([v, l]) => `<button type="button" class="cbs-btn" data-k="${k}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;

  rootEl.innerHTML = `
    <div class="cbs">
      <div class="cbs-row">
        ${group('win', WINDOWS.map((w) => [w, w + 'k']), t.window)}
        ${group('tier', TIERS.map((x) => [x, x]), t.tier)}
      </div>
      <div class="cbs-sliders">
        <label class="cbs-slider"><span>${esc(t.out)}<b data-v="out"></b></span><input type="range" data-s="out" min="500" max="6000" step="100" aria-label="${esc(t.out)}"></label>
        <label class="cbs-slider"><span>${esc(t.turns)}<b data-v="turns"></b></span><input type="range" data-s="turns" min="20" max="150" step="5" aria-label="${esc(t.turns)}"></label>
      </div>
      <svg class="cbs-chart" data-chart viewBox="0 0 640 220" role="img" aria-label="${esc(t.chart)}"></svg>
      <p class="cbs-desc" data-desc aria-live="polite"></p>
      <div class="cbs-cap">${esc(t.table)}</div>
      <div class="cbs-tablewrap"><table data-table></table></div>
      <p class="cbs-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);

  function render() {
    rootEl.querySelectorAll('.cbs-btn').forEach((b) => b.setAttribute('aria-pressed', String(String(state[b.dataset.k]) === b.dataset.v)));
    rootEl.querySelectorAll('input[data-s]').forEach((el) => { el.value = state[el.dataset.s]; });
    $('[data-v="out"]').textContent = t.tok(state.out);
    $('[data-v="turns"]').textContent = state.turns;

    const r = simulate(state.tier, state.win, state.out, state.turns);
    const X0 = 40, X1 = 630, Y0 = 200, Y1 = 14;
    const ymax = r.W * 1.08;
    const x = (i) => X0 + ((X1 - X0) * i) / Math.max(1, state.turns - 1);
    const y = (v) => Y0 - ((Y0 - Y1) * Math.min(v, ymax)) / ymax;
    const pts = r.series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const area = r.series.length ? `${X0},${Y0} ${pts} ${x(r.series.length - 1).toFixed(1)},${Y0}` : '';
    const line = (v, label, col, dash) =>
      `<line x1="${X0}" x2="${X1}" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-width="1.2" ${dash ? 'stroke-dasharray="5 4"' : ''}/>
       <text x="${X1 - 4}" y="${y(v) - 4}" text-anchor="end">${esc(label)}</text>`;
    const ovf = r.overflowAt
      ? `<line x1="${x(r.overflowAt - 1)}" x2="${x(r.overflowAt - 1)}" y1="${Y1}" y2="${Y0}" stroke="var(--rose)" stroke-width="1.5"/>
         <text x="${Math.min(x(r.overflowAt - 1) + 6, X1 - 110)}" y="${Y1 + 26}" style="fill:var(--rose)">${esc(t.overflow(r.overflowAt))}</text>`
      : '';
    $('[data-chart]').innerHTML = `
      <polygon points="${area}" fill="var(--accent)" fill-opacity="0.16"/>
      <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2"/>
      ${line(r.W, `${state.win}k`, 'var(--text-heading)', false)}
      ${line(0.85 * r.W, t.b2, 'var(--amber)', true)}
      ${state.tier === 'T4' ? line(0.6 * r.W, t.b1, 'var(--emerald)', true) : ''}
      ${ovf}
      <text x="${X0 - 6}" y="${Y0 + 4}" text-anchor="end">0</text>
      <text x="${X0}" y="${Y0 + 16}">1</text>
      <text x="${X1}" y="${Y0 + 16}" text-anchor="end">${state.turns}</text>`;
    $('[data-desc]').textContent = t.tierDesc[state.tier];

    const rows = TIERS.map((tier) => ({ tier, r: simulate(tier, state.win, state.out, state.turns) }));
    $('[data-table]').innerHTML = `<thead><tr>${t.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows
      .map(({ tier, r: q }) => `<tr class="${tier === state.tier ? 'on' : ''}"><td>${tier}</td>
        <td class="${q.overflowAt ? 'cbs-bad' : ''}">${q.overflowAt ? esc(t.overflow(q.overflowAt)) : Math.round(q.peak * 100) + '%'}</td>
        <td>${tier === 'T3' || tier === 'T4' ? q.m3 : '—'}</td>
        <td>${tier === 'T3' || tier === 'T4' ? t.tok(q.sumTok) : '—'}</td>
        <td>${q.overflowAt ? "—" : t.tok(q.inputTok)}</td></tr>`).join('')}</tbody>`;
  }

  rootEl.addEventListener('click', (e) => {
    const b = e.target.closest('.cbs-btn');
    if (!b) return;
    state[b.dataset.k] = b.dataset.k === 'win' ? Number(b.dataset.v) : b.dataset.v;
    render();
  });
  rootEl.addEventListener('input', (e) => {
    const k = e.target.dataset.s;
    if (!k) return;
    state[k] = Number(e.target.value);
    render();
  });
  render();
}
