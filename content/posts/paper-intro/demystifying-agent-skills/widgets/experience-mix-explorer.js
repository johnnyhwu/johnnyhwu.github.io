/**
 * Agent Skills widget 1: what source trajectories should a skill be distilled from?
 * Data: downstream success rates from Table 1 (Raw, Workflow Memory, Skill) and Table 16 (Skill built without
 * outcome labels, "no-hint") of "Demystifying Agent Skills" (arXiv:2608.14036), in percent.
 * Mixtures run from 5 successful + 0 failed source trajectories (5s0f) to 0 + 5 (0s5f).
 */

const MIX = ['5s0f', '4s1f', '3s2f', '2s3f', '1s4f', '0s5f'];
const AGENTS = [['codex', 'Codex'], ['gemini', 'Gemini CLI']];
const BENCHES = [['tb2', 'Terminal-Bench 2.0'], ['sb', 'SkillsBench'], ['pro', 'Terminal-Bench-Pro']];
export const DATA = {
  codex: {
    tb2: { raw: 59.35, wf: [44.52, 40.0, 41.94, 36.77, 27.1, 28.39], skill: [75.48, 72.9, 78.06, 68.39, 70.97, 51.61], nohint: [76.77, 73.55, 58.71, 49.68, 55.48, 38.71] },
    sb: { raw: 50.83, wf: [52.5, 56.67, 64.17, 60.83, 51.67, 58.33], skill: [72.5, 61.67, 62.5, 70.83, 61.67, 45.0], nohint: [66.67, 64.17, 55.83, 50.0, 50.83, 35.0] },
    pro: { raw: 53.94, wf: [73.33, 73.33, 69.7, 66.67, 61.21, 47.88], skill: [74.55, 79.39, 73.33, 66.67, 58.18, 43.03], nohint: [83.64, 66.06, 57.58, 51.52, 48.48, 37.58] },
  },
  gemini: {
    tb2: { raw: 50.0, wf: [62.31, 53.08, 64.62, 60.0, 58.46, 52.31], skill: [79.23, 76.15, 74.62, 70.0, 69.23, 47.69], nohint: [42.31, 49.23, 40.0, 36.92, 52.31, 43.08] },
    sb: { raw: 47.62, wf: [55.24, 52.38, 56.19, 55.24, 48.57, 42.86], skill: [74.29, 61.9, 66.67, 67.62, 60.0, 40.95], nohint: [61.9, 51.43, 40.95, 41.9, 40.95, 40.0] },
    pro: { raw: 56.15, wf: [53.08, 69.23, 64.62, 68.46, 59.23, 47.69], skill: [66.92, 63.08, 54.62, 50.77, 56.92, 46.15], nohint: [61.54, 57.69, 63.85, 59.23, 56.92, 51.54] },
  },
};

// Round half up despite binary floats (56.15 -> 56.2).
const one = (v) => (Math.round(v * 10 + 1e-6) / 10).toFixed(1);

const COPY = {
  zh: {
    agent: 'Agent', bench: '基準', mix: '來源案例組成', mixVal: (s) => `${s} 成功＋${5 - s} 失敗`,
    raw: 'Raw（無先驗經驗）', wf: 'Workflow memory', skill: 'Skill（看得到成敗標籤）', nohint: 'Skill（隱藏成敗標籤）',
    chart: '六種來源組成下的成功率（%）',
    vs: (d) => `${d > 0 ? '+' : d < 0 ? '−' : '±'}${one(Math.abs(d))} pp 對 Raw`, base: '基準線',
    across: (m, n) => `把兩種 agent、三個基準合起來看：來源是 ${m} 時，6 組裡有 ${n} 組的 Skill 高過 Raw。`,
    all0: '全部用失敗案例蒸餾時，沒有任何一組的 Skill 贏過什麼都不給的 Raw。',
    all6: '只要來源以成功案例為主（5s0f、4s1f），六組全數贏過 Raw。',
    note: '數字取自論文 Table 1 與 Table 16，單位為成功率（%）；pp 為百分點。論文沒有為單格提供信賴區間，幾個百分點以內的差距不要過度解讀。',
  },
  en: {
    agent: 'Agent', bench: 'Benchmark', mix: 'Source mixture', mixVal: (s) => `${s} successful + ${5 - s} failed`,
    raw: 'Raw (no prior experience)', wf: 'Workflow memory', skill: 'Skill (outcome labels visible)', nohint: 'Skill (outcome labels hidden)',
    chart: 'Success rate (%) across the six source mixtures',
    vs: (d) => `${d > 0 ? '+' : d < 0 ? '−' : '±'}${one(Math.abs(d))} pp vs Raw`, base: 'baseline',
    across: (m, n) => `Across both agents and all three benchmarks: with a ${m} source, Skill beats Raw in ${n} of 6 combinations.`,
    all0: 'Distilled from failures only, no combination beats giving the agent nothing at all.',
    all6: 'With mostly successful sources (5s0f, 4s1f), all six combinations beat Raw.',
    note: 'Numbers are success rates (%) from Tables 1 and 16 of the paper; pp means percentage points. The paper gives no confidence interval per cell, so do not read much into gaps of a few points.',
  },
};

const SERIES = [
  { k: 'wf', color: 'var(--amber)', dash: '' },
  { k: 'skill', color: 'var(--accent)', dash: '' },
  { k: 'nohint', color: 'var(--rose)', dash: '5 4' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { agent: 'codex', bench: 'tb2', i: 0 };

  if (!document.getElementById('dso-eme-style')) {
    const s = document.createElement('style');
    s.id = 'dso-eme-style';
    s.textContent = `
      .eme { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .eme-row { display: flex; flex-wrap: wrap; gap: 8px 18px; }
      .eme-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .eme-btn { font: inherit; font-weight: 600; min-height: 36px; padding: 5px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .eme-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .eme-btn:focus-visible, .eme input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .eme-slider { display: flex; flex-direction: column; gap: 4px; }
      .eme-slider > span { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .eme-slider b { font-family: var(--font-mono); color: var(--accent); }
      .eme-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .eme-bars { display: flex; flex-direction: column; gap: 10px; }
      .eme-lab { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0 10px; font-size: 0.82rem; color: var(--text-primary); }
      .eme-lab b { font-family: var(--font-mono); color: var(--text-heading); }
      .eme-track { position: relative; height: 14px; margin-top: 3px; border-radius: 4px; background: var(--bg-subtle); }
      .eme-fill { height: 100%; border-radius: 4px; transition: width .25s ease; }
      .eme-rawline { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--text-heading); }
      .eme-chart { width: 100%; height: auto; display: block; background: var(--bg-subtle); border-radius: 6px; }
      .eme-chart text { font-family: var(--font-mono); font-size: 11px; fill: var(--text-secondary); }
      .eme-cap { font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .eme-say { margin: 0; font-size: 0.88rem; line-height: 1.65; color: var(--text-primary); }
      .eme-note { margin: 0; font-size: 0.76rem; line-height: 1.6; color: var(--text-secondary); }
      @media (prefers-reduced-motion: reduce) { .eme-fill { transition: none; } }
    `;
    document.head.appendChild(s);
  }

  const group = (k, items, label) => `<div class="eme-group" role="group" aria-label="${esc(label)}">${esc(label)} ${items
    .map(([v, l]) => `<button type="button" class="eme-btn" data-k="${k}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;

  rootEl.innerHTML = `
    <div class="eme">
      <div class="eme-row">${group('agent', AGENTS, t.agent)}${group('bench', BENCHES, t.bench)}</div>
      <label class="eme-slider"><span>${esc(t.mix)}<b data-mix></b></span>
        <input type="range" min="0" max="5" step="1" value="0" aria-label="${esc(t.mix)}"></label>
      <div class="eme-bars" data-bars></div>
      <div class="eme-cap">${esc(t.chart)}</div>
      <svg class="eme-chart" role="img" aria-label="${esc(t.chart)}"></svg>
      <p class="eme-say" aria-live="polite" data-say></p>
      <p class="eme-note">${esc(t.note)}</p>
    </div>`;
  const $ = (q) => rootEl.querySelector(q);
  const svg = $('.eme-chart');

  function render() {
    const d = DATA[state.agent][state.bench];
    const i = state.i;
    rootEl.querySelectorAll('.eme-btn').forEach((b) => b.setAttribute('aria-pressed', String(state[b.dataset.k] === b.dataset.v)));
    $('[data-mix]').textContent = `${MIX[i]} · ${t.mixVal(5 - i)}`;
    $('input').setAttribute('aria-valuetext', t.mixVal(5 - i));

    const bar = (label, v, color, tail) => `<div><div class="eme-lab"><span>${esc(label)}</span><span><b>${one(v)}%</b> · ${esc(tail)}</span></div>
      <div class="eme-track"><div class="eme-fill" style="width:${v}%;background:${color}"></div><div class="eme-rawline" style="left:${d.raw}%"></div></div></div>`;
    $('[data-bars]').innerHTML = bar(t.raw, d.raw, 'var(--text-muted)', t.base)
      + SERIES.map((s) => bar(t[s.k], d[s.k][i], s.color, t.vs(d[s.k][i] - d.raw))).join('');

    // Draw at the real pixel width so labels stay readable on phones.
    const W = Math.max(280, Math.min(760, Math.round(svg.clientWidth || 640)));
    const H = 210, X0 = 34, X1 = W - 14, Y0 = H - 26, Y1 = 14, LO = 20, HI = 90;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const pad = 16;
    const x = (n) => X0 + pad + ((X1 - X0 - 2 * pad) * n) / 5;
    const y = (v) => Y0 - ((Y0 - Y1) * (v - LO)) / (HI - LO);
    svg.innerHTML = `
      <rect x="${x(i) - 15}" y="${Y1 - 6}" width="30" height="${Y0 - Y1 + 6}" rx="4" fill="var(--accent)" fill-opacity="0.12"/>
      ${[20, 40, 60, 80].map((v) => `<line x1="${X0}" x2="${X1}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-width="1"/><text x="${X0 - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
      <line x1="${X0}" x2="${X1}" y1="${y(d.raw)}" y2="${y(d.raw)}" stroke="var(--text-heading)" stroke-width="1.5" stroke-dasharray="2 3"/>
      <text x="${X1 - 2}" y="${y(d.raw) - 5}" text-anchor="end">Raw</text>
      ${SERIES.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} points="${d[s.k].map((v, n) => `${x(n).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>
        ${d[s.k].map((v, n) => `<circle cx="${x(n).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n === i ? 5 : 3}" fill="${s.color}"/>`).join('')}`).join('')}
      ${MIX.map((m, n) => `<text x="${x(n)}" y="${H - 8}" text-anchor="middle">${m}</text>`).join('')}`;

    let wins = 0;
    for (const [a] of AGENTS) for (const [b] of BENCHES) if (DATA[a][b].skill[i] > DATA[a][b].raw) wins++;
    $('[data-say]').textContent = `${t.across(MIX[i], wins)} ${i === 5 ? t.all0 : i < 2 ? t.all6 : ''}`.trim();
  }

  rootEl.addEventListener('click', (e) => {
    const b = e.target.closest('.eme-btn');
    if (!b) return;
    state[b.dataset.k] = b.dataset.v;
    render();
  });
  $('input').addEventListener('input', (e) => { state.i = Number(e.target.value); render(); });
  render();
  if (typeof ResizeObserver === 'function') {
    let last = svg.clientWidth;
    new ResizeObserver(() => { if (Math.abs(svg.clientWidth - last) > 4) { last = svg.clientWidth; render(); } }).observe(rootEl);
  }
}
