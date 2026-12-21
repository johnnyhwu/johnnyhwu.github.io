/**
 * Selection-set overfitting (winner's curse) demo.
 * K candidates all share the same true accuracy p. Each is scored on n selection tasks (binomial draw);
 * the top scorer is crowned. The champion is then re-scored on n fresh test tasks, which pulls it back to p.
 * Illustrative simulation only; not data from any of the source papers.
 */

const COPY = {
  zh: {
    k: '候選數（全都一樣好）',
    dot: '其他候選',
    n: '選擇集題數',
    p: '每份候選的真實水準',
    draw: '重抽一次',
    avg: '跑 300 次取平均',
    chart: '每一點是一份候選在選擇集上的分數；虛線是真實水準',
    champSel: '冠軍的選擇集分數',
    truth: '真實水準',
    champTest: '冠軍在新測試集的分數',
    inflation: '虛胖',
    se: (x) => `量測雜訊（標準誤）約 ${x} 個百分點`,
    avgNote: (a, b) => `300 次平均：冠軍在選擇集平均 ${a}，到了新測試集平均 ${b}。差距就是挑選本身造成的，不是候選變好。`,
    verdictBig: (x) => `冠軍看起來比真實水準高 ${x} 個百分點。這些候選其實一樣好，高出來的部分全是運氣，所以對外要報沒參與挑選的測試集分數。`,
    verdictSmall: (x) => `冠軍只比真實水準高 ${x} 個百分點：候選少或題數多時，贏家的詛咒比較輕微，但不會消失。`,
    note: '示意模擬：所有候選的真實水準相同，分數差異純粹來自抽樣雜訊。不是任何論文的實測數據。',
    pp: '個百分點',
  },
  en: {
    k: 'Candidates (all equally good)',
    dot: 'Other candidates',
    n: 'Selection-set tasks',
    p: 'True accuracy of every candidate',
    draw: 'Draw again',
    avg: 'Average over 300 runs',
    chart: 'Each dot is one candidate’s selection-set score; the dashed line is the true accuracy',
    champSel: 'Champion on the selection set',
    truth: 'True accuracy',
    champTest: 'Champion on a fresh test set',
    inflation: 'Inflation',
    se: (x) => `Measurement noise (standard error) is about ${x} points`,
    avgNote: (a, b) => `Average of 300 runs: the champion scores ${a} on the selection set and ${b} on a fresh test set. The gap comes from the selection itself, not from a better candidate.`,
    verdictBig: (x) => `The champion looks ${x} points better than it really is. These candidates are all equally good, so the extra is pure luck. Report the score from a test set that took no part in selection.`,
    verdictSmall: (x) => `The champion is only ${x} points above its true accuracy: with few candidates or many tasks the winner’s curse is mild, but it never disappears.`,
    note: 'Illustrative simulation: every candidate has the same true accuracy, so score differences are pure sampling noise. Not measured data from any paper.',
    pp: 'points',
  },
};

function binom(n, p) {
  let s = 0;
  for (let i = 0; i < n; i++) if (Math.random() < p) s++;
  return s / n;
}

function gauss() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const pct = (x) => (x * 100).toFixed(1) + '%';

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { k: 100, n: 102, p: 70 };
  let run = null;
  let avg = null;

  const styleId = 'dso-sof-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .sof-wrap { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .sof-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 18px; }
      .sof-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .sof-slider-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.78rem; font-weight: 700; color: var(--text-heading); }
      .sof-slider-head span:last-child { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .sof-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .sof-btns { display: flex; gap: 8px; flex-wrap: wrap; }
      .sof-btn { flex: 1 1 150px; padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--accent); background: var(--accent); color: #fff; font: inherit; font-size: 0.82rem; font-weight: 700; cursor: pointer; }
      .sof-btn.ghost { background: var(--bg-page); color: var(--accent); }
      .sof-chart-title { font-size: 0.76rem; font-weight: 700; color: var(--text-secondary); margin: 0 0 6px; }
      .sof-strip { position: relative; height: 64px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-page); overflow: hidden; }
      .sof-dot { position: absolute; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; background: var(--text-muted); opacity: .45; }
      .sof-dot.champ { width: 14px; height: 14px; margin-left: -7px; background: var(--amber); opacity: 1; box-shadow: 0 0 0 2px var(--bg-surface); z-index: 2; }
      .sof-dot.test { width: 14px; height: 14px; margin-left: -7px; background: var(--emerald); opacity: 1; box-shadow: 0 0 0 2px var(--bg-surface); z-index: 2; }
      .sof-truth { position: absolute; top: 0; bottom: 0; border-left: 2px dashed var(--accent); }
      .sof-axis { display: flex; justify-content: space-between; font-size: 0.7rem; color: var(--text-muted); font-family: var(--font-mono); margin-top: 3px; }
      .sof-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.72rem; color: var(--text-secondary); margin-top: 6px; }
      .sof-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; vertical-align: -1px; }
      .sof-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
      .sof-kpi { border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); padding: 8px 10px; min-width: 0; }
      .sof-kpi small { display: block; font-size: 0.72rem; color: var(--text-muted); font-weight: 700; }
      .sof-kpi b { display: block; font-family: var(--font-mono); font-size: 1.05rem; color: var(--text-heading); overflow-wrap: anywhere; }
      .sof-kpi.warn { border-color: var(--amber-border); background: var(--amber-bg); }
      .sof-kpi.warn b { color: var(--amber); }
      .sof-kpi.good { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .sof-kpi.good b { color: var(--emerald); }
      .sof-verdict { margin: 0; padding: 9px 12px; border-radius: var(--radius-sm); font-size: 0.85rem; line-height: 1.55; border: 1px solid var(--amber-border); background: var(--amber-bg); color: var(--text-primary); }
      .sof-note { margin: 0; font-size: 0.74rem; line-height: 1.5; color: var(--text-muted); }
    `;
    document.head.appendChild(s);
  }

  function simulate() {
    const p = state.p / 100;
    const scores = [];
    for (let i = 0; i < state.k; i++) scores.push(binom(state.n, p));
    let best = 0;
    scores.forEach((s, i) => {
      if (s > scores[best]) best = i;
    });
    run = { scores, champ: scores[best], test: binom(state.n, p) };
    avg = null;
  }

  function average() {
    const p = state.p / 100;
    const se = Math.sqrt((p * (1 - p)) / state.n);
    let sel = 0;
    let test = 0;
    const R = 300;
    for (let r = 0; r < R; r++) {
      let m = -Infinity;
      for (let i = 0; i < state.k; i++) m = Math.max(m, p + se * gauss());
      sel += Math.min(1, m);
      test += p + se * gauss();
    }
    avg = { sel: sel / R, test: test / R };
  }

  function dynamic() {
    const p = state.p / 100;
    const se = Math.sqrt((p * (1 - p)) / state.n);
    const lo = Math.max(0, p - 5 * se);
    const hi = Math.min(1, p + 5 * se);
    const x = (v) => Math.max(1.5, Math.min(98.5, ((v - lo) / (hi - lo)) * 100));
    // deterministic vertical jitter so the strip stays stable while re-rendering
    const dots = run.scores
      .map((s, i) => `<span class="sof-dot" style="left:${x(s)}%;top:${10 + ((i * 37) % 40)}px"></span>`)
      .join('');
    const infl = (run.champ - p) * 100;
    const gap = infl.toFixed(1);
    return `
      <div>
        <p class="sof-chart-title">${t.chart}</p>
        <div class="sof-strip">
          ${dots}
          <span class="sof-truth" style="left:${x(p)}%"></span>
          <span class="sof-dot champ" style="left:${x(run.champ)}%;top:25px" title="${pct(run.champ)}"></span>
          <span class="sof-dot test" style="left:${x(run.test)}%;top:44px" title="${pct(run.test)}"></span>
        </div>
        <div class="sof-axis"><span>${pct(lo)}</span><span>${pct(p)}</span><span>${pct(hi)}</span></div>
        <div class="sof-legend">
          <span><i style="background:var(--text-muted);opacity:.45"></i>${t.dot}</span>
          <span><i style="background:var(--amber)"></i>${t.champSel}</span>
          <span><i style="background:var(--emerald)"></i>${t.champTest}</span>
        </div>
      </div>
      <div class="sof-kpis">
        <div class="sof-kpi warn"><small>${t.champSel}</small><b>${pct(run.champ)}</b></div>
        <div class="sof-kpi"><small>${t.truth}</small><b>${pct(p)}</b></div>
        <div class="sof-kpi good"><small>${t.champTest}</small><b>${pct(run.test)}</b></div>
        <div class="sof-kpi warn"><small>${t.inflation}</small><b>${infl >= 0 ? '+' : ''}${gap} ${t.pp}</b></div>
      </div>
      <p class="sof-verdict">${infl >= 3 ? t.verdictBig(gap) : t.verdictSmall(Math.max(0, infl).toFixed(1))}</p>
      ${avg ? `<p class="sof-note" style="color:var(--text-primary)">${t.avgNote(pct(avg.sel), pct(avg.test))}</p>` : ''}
      <p class="sof-note">${t.se((se * 100).toFixed(1))}</p>`;
  }

  function slider(key, label, min, max, step, unit) {
    return `<label class="sof-slider">
      <span class="sof-slider-head"><span>${label}</span><span data-val="${key}">${state[key]}${unit}</span></span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${state[key]}" data-key="${key}" aria-label="${label}">
    </label>`;
  }

  function refresh() {
    rootEl.querySelector('.sof-dyn').innerHTML = dynamic();
  }

  rootEl.innerHTML = `
    <div class="sof-wrap">
      <div class="sof-sliders">
        ${slider('k', t.k, 1, 200, 1, '')}
        ${slider('n', t.n, 10, 500, 1, '')}
        ${slider('p', t.p, 40, 90, 1, '%')}
      </div>
      <div class="sof-btns">
        <button type="button" class="sof-btn" data-act="draw">${t.draw}</button>
        <button type="button" class="sof-btn ghost" data-act="avg">${t.avg}</button>
      </div>
      <div class="sof-dyn" aria-live="polite" style="display:flex;flex-direction:column;gap:14px"></div>
      <p class="sof-note">${t.note}</p>
    </div>`;

  rootEl.querySelectorAll('input[data-key]').forEach((inp) =>
    inp.addEventListener('input', (e) => {
      const key = e.target.dataset.key;
      state[key] = parseInt(e.target.value, 10);
      rootEl.querySelector(`[data-val="${key}"]`).textContent = state[key] + (key === 'p' ? '%' : '');
      simulate();
      refresh();
    })
  );
  rootEl.querySelector('[data-act="draw"]').addEventListener('click', () => {
    simulate();
    refresh();
  });
  rootEl.querySelector('[data-act="avg"]').addEventListener('click', () => {
    average();
    refresh();
  });

  simulate();
  refresh();
}
