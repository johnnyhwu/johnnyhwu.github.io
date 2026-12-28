/**
 * Agent Skills widget 2: what happens when the skill library grows?
 * Data: Table 14 (Arm 1 embedding top-1 precision) and Table 15 (Arm 2 explicit selection, Arm 3 real execution)
 * of "Demystifying Agent Skills" (arXiv:2608.14036), SkillsBench, in percent. The three arms are independent
 * experiments; no arm's output is passed to another.
 */

const POOLS = [5, 10, 20, 50, 100];
const AGENTS = [['gemini', 'Gemini CLI'], ['codex', 'Codex']];
const REGIMES = ['random', 'similar', 'dissimilar'];
const EMB = { random: [97.7, 95.5, 95.5, 92.0, 84.1], similar: [70.5, 63.6, 60.2, 56.8, 53.4], dissimilar: [96.6, 96.6, 96.6, 94.3, 93.2] };
// Per agent and regime: [Arm 2 precision, Arm 3 precision, Arm 3 recall, Arm 3 task success] for k = 5..100
const RUN = {
  gemini: {
    random: [[74.4, 72.7, 80.1, 81.2, 77.4], [18.6, 7.1, 3.6, 1.4, 0.7], [69.4, 66.4, 66.0, 65.8, 66.0], [39.2, 38.1, 39.2, 37.6, 39.0]],
    similar: [[54.3, 61.3, 58.4, 59.3, 55.4], [17.6, 7.0, 3.7, 1.4, 0.7], [70.1, 67.3, 66.2, 66.2, 66.7], [38.8, 38.5, 34.0, 36.7, 36.1]],
    dissimilar: [[74.4, 80.1, 82.4, 79.3, 83.5], [14.6, 8.7, 5.1, 1.6, 0.7], [63.2, 66.0, 65.5, 64.4, 61.6], [34.0, 38.8, 35.6, 38.1, 34.5]],
  },
  codex: {
    random: [[81.8, 83.0, 84.1, 71.7, 62.2], [33.1, 39.2, 35.3, 15.8, 8.1], [41.6, 59.7, 69.3, 63.5, 73.6], [24.3, 35.5, 40.9, 35.0, 44.8]],
    similar: [[51.9, 44.4, 35.8, 37.8, 31.9], [51.3, 37.5, 27.7, 13.1, 6.7], [72.4, 66.0, 66.1, 61.8, 54.3], [44.5, 40.7, 44.3, 42.3, 43.0]],
    dissimilar: [[83.3, 83.0, 82.8, 77.5, 72.0], [42.5, 29.7, 12.7, 7.2, 2.7], [63.0, 61.3, 60.5, 65.1, 60.2], [37.3, 35.0, 31.8, 39.5, 38.2]],
  },
};

const COPY = {
  zh: {
    agent: 'Agent', regime: '干擾項', pool: 'Skill 庫大小 k',
    regimes: { random: '隨機', similar: '和正解很像', dissimilar: '和正解很不像' },
    offline: '離線：找不找得到（不執行任務）', online: '線上：真實執行時',
    rows: ['Embedding 排第一名的命中率', 'Agent 明確挑選的 precision', '實際使用的 precision', '實際使用的 recall', '任務成功率'],
    chart: '真實執行：庫變大時三個指標的走勢（%）', legend: ['precision', 'recall', '成功率'],
    say: (a, r, k, p0, p, s0, s, rc) => `${a}、干擾項「${r}」：庫從 5 個放大到 ${k} 個，實際使用的 precision 從 ${p0}% 變成 ${p}%，recall 是 ${rc}%，任務成功率從 ${s0}% 變成 ${s}%。`,
    say5: (a, r, p, s) => `${a}、干擾項「${r}」：庫只有 5 個 skill 時，實際使用的 precision 是 ${p}%，任務成功率 ${s}%。往右拉大 k，看哪些指標會動。`,
    note: '數字取自論文 Table 14 與 Table 15（SkillsBench）。三組實驗各自獨立、分母不同，precision 不能跨組直接比大小。Embedding 那一列與 agent 無關。論文中 Codex 這組用的是 GPT-5.4。',
  },
  en: {
    agent: 'Agent', regime: 'Distractors', pool: 'Skill library size k',
    regimes: { random: 'Random', similar: 'Similar to the right one', dissimilar: 'Unlike the right one' },
    offline: 'Offline: can it be found? (task not executed)', online: 'Online: during real execution',
    rows: ['Embedding top-1 hit rate', 'Precision of explicit agent selection', 'Precision of actual use', 'Recall of actual use', 'Task success rate'],
    chart: 'Real execution: three metrics as the library grows (%)', legend: ['precision', 'recall', 'success'],
    say: (a, r, k, p0, p, s0, s, rc) => `${a}, distractors "${r}": growing the library from 5 to ${k} skills takes actual-use precision from ${p0}% to ${p}%, with recall at ${rc}%, while task success goes from ${s0}% to ${s}%.`,
    say5: (a, r, p, s) => `${a}, distractors "${r}": with only 5 skills in the library, actual-use precision is ${p}% and task success ${s}%. Drag k to the right and watch which metrics move.`,
    note: 'Numbers from Tables 14 and 15 of the paper (SkillsBench). The three experiments are independent and use different denominators, so do not compare precision across them. The embedding row does not depend on the agent. The Codex pairing here runs GPT-5.4.',
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { agent: 'gemini', regime: 'random', i: 0 };
  const LINES = [{ m: 1, c: 'var(--rose)' }, { m: 2, c: 'var(--emerald)' }, { m: 3, c: 'var(--amber)' }];

  if (!document.getElementById('dso-spe-style')) {
    const s = document.createElement('style');
    s.id = 'dso-spe-style';
    s.textContent = `
      .spe { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .spe-row { display: flex; flex-wrap: wrap; gap: 8px 18px; }
      .spe-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .spe-btn { font: inherit; font-weight: 600; min-height: 36px; padding: 5px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .spe-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .spe-btn:focus-visible, .spe input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .spe-slider { display: flex; flex-direction: column; gap: 4px; }
      .spe-slider > span { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .spe-slider b { font-family: var(--font-mono); color: var(--accent); }
      .spe-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .spe-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px 22px; }
      .spe-cap { font-size: 0.8rem; font-weight: 700; color: var(--text-heading); margin-bottom: 6px; }
      .spe-item { margin-bottom: 9px; }
      .spe-lab { display: flex; justify-content: space-between; gap: 10px; font-size: 0.82rem; color: var(--text-primary); }
      .spe-lab b { font-family: var(--font-mono); color: var(--text-heading); }
      .spe-track { height: 12px; margin-top: 3px; border-radius: 4px; background: var(--bg-subtle); }
      .spe-fill { height: 100%; border-radius: 4px; transition: width .25s ease; }
      .spe-chart { width: 100%; height: auto; display: block; background: var(--bg-subtle); border-radius: 6px; }
      .spe-chart text { font-family: var(--font-mono); font-size: 11px; fill: var(--text-secondary); }
      .spe-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 0.78rem; color: var(--text-secondary); margin-bottom: 6px; }
      .spe-legend i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
      .spe-say { margin: 0; font-size: 0.88rem; line-height: 1.65; color: var(--text-primary); }
      .spe-note { margin: 0; font-size: 0.76rem; line-height: 1.6; color: var(--text-secondary); }
      @media (prefers-reduced-motion: reduce) { .spe-fill { transition: none; } }
    `;
    document.head.appendChild(s);
  }

  const group = (k, items, label) => `<div class="spe-group" role="group" aria-label="${esc(label)}">${esc(label)} ${items
    .map(([v, l]) => `<button type="button" class="spe-btn" data-k="${k}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;

  rootEl.innerHTML = `
    <div class="spe">
      <div class="spe-row">${group('agent', AGENTS, t.agent)}${group('regime', REGIMES.map((r) => [r, t.regimes[r]]), t.regime)}</div>
      <label class="spe-slider"><span>${esc(t.pool)}<b data-pool></b></span>
        <input type="range" min="0" max="4" step="1" value="0" aria-label="${esc(t.pool)}"></label>
      <div class="spe-cols"><div data-off></div><div data-on></div></div>
      <div><div class="spe-cap">${esc(t.chart)}</div>
        <div class="spe-legend">${LINES.map((l, n) => `<span><i style="background:${l.c}"></i>${esc(t.legend[n])}</span>`).join('')}</div>
        <svg class="spe-chart" role="img" aria-label="${esc(t.chart)}"></svg></div>
      <p class="spe-say" aria-live="polite" data-say></p>
      <p class="spe-note">${esc(t.note)}</p>
    </div>`;
  const $ = (q) => rootEl.querySelector(q);
  const svg = $('.spe-chart');

  function render() {
    const { i } = state;
    const d = RUN[state.agent][state.regime];
    rootEl.querySelectorAll('.spe-btn').forEach((b) => b.setAttribute('aria-pressed', String(state[b.dataset.k] === b.dataset.v)));
    $('[data-pool]').textContent = POOLS[i];
    $('input').setAttribute('aria-valuetext', String(POOLS[i]));
    const item = (label, v, c) => `<div class="spe-item"><div class="spe-lab"><span>${esc(label)}</span><b>${v.toFixed(1)}%</b></div>
      <div class="spe-track"><div class="spe-fill" style="width:${v}%;background:${c}"></div></div></div>`;
    $('[data-off]').innerHTML = `<div class="spe-cap">${esc(t.offline)}</div>${item(t.rows[0], EMB[state.regime][i], 'var(--accent)')}${item(t.rows[1], d[0][i], 'var(--accent)')}`;
    $('[data-on]').innerHTML = `<div class="spe-cap">${esc(t.online)}</div>${LINES.map((l) => item(t.rows[l.m + 1], d[l.m][i], l.c)).join('')}`;

    const W = Math.max(280, Math.min(760, Math.round(svg.clientWidth || 640)));
    const H = 200, X0 = 34, X1 = W - 14, Y0 = H - 26, Y1 = 14;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const x = (n) => X0 + 16 + ((X1 - X0 - 32) * n) / 4;
    const y = (v) => Y0 - ((Y0 - Y1) * v) / 80;
    svg.innerHTML = `
      <rect x="${x(i) - 15}" y="${Y1 - 6}" width="30" height="${Y0 - Y1 + 6}" rx="4" fill="var(--accent)" fill-opacity="0.12"/>
      ${[0, 20, 40, 60, 80].map((v) => `<line x1="${X0}" x2="${X1}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-width="1"/><text x="${X0 - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
      ${LINES.map((l) => `<polyline fill="none" stroke="${l.c}" stroke-width="2" points="${d[l.m].map((v, n) => `${x(n).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>
        ${d[l.m].map((v, n) => `<circle cx="${x(n).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n === i ? 5 : 3}" fill="${l.c}"/>`).join('')}`).join('')}
      ${POOLS.map((k, n) => `<text x="${x(n)}" y="${H - 8}" text-anchor="middle">k=${k}</text>`).join('')}`;

    const name = AGENTS.find(([a]) => a === state.agent)[1];
    const reg = t.regimes[state.regime];
    $('[data-say]').textContent = i === 0 ? t.say5(name, reg, d[1][0], d[3][0])
      : t.say(name, reg, POOLS[i], d[1][0], d[1][i], d[3][0], d[3][i], d[2][i]);
  }

  rootEl.addEventListener('click', (e) => {
    const b = e.target.closest('.spe-btn');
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
