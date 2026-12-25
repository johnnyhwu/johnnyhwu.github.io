/**
 * ActiveSaddler widget 2: rollout-budget simulator on a toy task pool.
 * Three task-selection policies share one "repair engine" and one rollout budget (the decoupling of §3 in
 * arXiv:2610.00906: the optimizer O is fixed, only the curriculum pi changes):
 *   fixed    - a shuffled order, cycled epoch after epoch (AutoSaddler's fixed random order);
 *   uniform  - failure-pattern arms sampled uniformly, DRAW every 5th round (both ablations at once);
 *   adaptive - softmax(phi / 0.15) over arms, where an arm stays "open" until a patch for it is accepted
 *              (a lucky pass does not close it); PULL while open arms exist, otherwise DRAW; when the unseen
 *              pool is empty, tasks that passed without growing an arm become eligible again
 *              (regression rediscovery).
 * World model, rates and costs are illustrative assumptions, not values from the paper:
 * 75 training tasks, 30 hidden weaknesses with long-tailed popularity, 20% of tasks touch none; a run fails when any
 * active weakness of the task triggers; batches hold up to 3 tasks; every patch attempt also pays 4 rollouts of
 * validation. Expected Pass@1 is measured on a separate 300-task pool drawn from the same distribution.
 */

const N_TRAIN = 75;
const N_TEST = 300;
const W = 30;
const BATCH = 3;
const DEV_COST = 4;
const RUNS = 120;
const TAU = 0.15;
const POLICIES = ['fixed', 'uniform', 'adaptive'];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POP = Array.from({ length: W }, (_, k) => 1 / Math.pow(k + 1, 0.9));
const POP_SUM = POP.reduce((a, b) => a + b, 0);

function pickWeakness(r) {
  let x = r() * POP_SUM, k = 0;
  while (k < W - 1 && x >= POP[k]) { x -= POP[k]; k++; }
  return k;
}

function makeTask(r) {
  if (r() < 0.2) return [];
  const a = pickWeakness(r);
  if (r() < 0.6) return [a];
  let b = pickWeakness(r);
  if (b === a) b = (a + 1 + Math.floor(r() * (W - 1))) % W;
  return [a, b];
}

function shuffle(arr, r) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function makeWorld(seed) {
  const r = rng(seed);
  return {
    train: Array.from({ length: N_TRAIN }, () => makeTask(r)),
    test: Array.from({ length: N_TEST }, () => makeTask(r)),
  };
}

function passRate(tasks, fixed, luck) {
  let s = 0;
  for (const ws of tasks) { let p = 1; for (const w of ws) if (!fixed[w]) p *= luck; s += p; }
  return s / tasks.length;
}

/** One optimization run for one policy. Returns the step curve and counters. */
export function runOnce(policy, world, params, seed) {
  const { budget, pFix, luck, pReg } = params;
  const r = rng(seed);
  const fixed = new Array(W).fill(false);
  const curve = [[0, passRate(world.test, fixed, luck)]];
  let used = 0, rounds = 0;

  // policy state
  const order = shuffle([...Array(N_TRAIN).keys()], r);
  let ptr = 0;
  let unseen = shuffle([...Array(N_TRAIN).keys()], r);
  const arms = new Map(); // weakness -> { support:Set, open:boolean }
  const everArm = new Set(); // tasks that grew an arm
  let refilled = false;

  const runTask = (i) => world.train[i].filter((w) => !fixed[w] && r() >= luck);

  const drawBatch = () => { const b = unseen.slice(0, BATCH); unseen = unseen.slice(BATCH); return b; };
  const pullBatch = (w) => shuffle([...arms.get(w).support], r).slice(0, BATCH);
  const softPick = (ids, score) => {
    const s = ids.map(score), m = Math.max(...s);
    const ex = s.map((x) => Math.exp((x - m) / TAU)), z = ex.reduce((a, b) => a + b, 0);
    let x = r() * z, k = 0;
    while (k < ids.length - 1 && x >= ex[k]) { x -= ex[k]; k++; }
    return ids[k];
  };
  const refill = () => {
    if (refilled) return;
    refilled = true;
    unseen = shuffle([...Array(N_TRAIN).keys()].filter((i) => !everArm.has(i)), r);
  };

  while (used < budget) {
    rounds++;
    let batch;
    if (policy === 'fixed') {
      batch = [];
      for (let k = 0; k < BATCH; k++) { batch.push(order[ptr % N_TRAIN]); ptr++; }
    } else {
      const ids = [...arms.keys()];
      let draw;
      if (policy === 'uniform') {
        draw = unseen.length > 0 && (ids.length === 0 || rounds % 5 === 1);
      } else {
        const open = ids.filter((w) => arms.get(w).open);
        if (open.length === 0 && unseen.length === 0) refill();
        draw = unseen.length > 0 && open.length === 0;
        if (ids.length === 0 && unseen.length === 0) draw = false;
      }
      if (draw) batch = drawBatch();
      else if (ids.length) {
        const w = policy === 'uniform'
          ? ids[Math.floor(r() * ids.length)]
          : softPick(ids, (k) => (arms.get(k).open ? 0.8 : 0.2) + 0.1 * Math.min(1, arms.get(k).support.size / 4));
        batch = pullBatch(w);
      } else batch = [];
    }
    if (!batch.length) break;

    // execute
    used += batch.length;
    const counts = new Map();
    for (const i of batch) {
      const failed = runTask(i);
      for (const w of failed) {
        counts.set(w, (counts.get(w) || 0) + 1);
        if (!arms.has(w)) arms.set(w, { support: new Set(), open: true });
        const a = arms.get(w);
        a.support.add(i); a.open = true; everArm.add(i);
      }
    }
    // shared repair engine: patch the most frequent failing weakness in this batch
    if (counts.size) {
      let best = -1, bc = -1;
      for (const [w, c] of counts) if (c > bc || (c === bc && r() < 0.5)) { best = w; bc = c; }
      used += DEV_COST;
      if (r() < pFix) {
        fixed[best] = true;
        arms.get(best).open = false;
        if (r() < pReg) {
          const others = fixed.map((f, k) => (f && k !== best ? k : -1)).filter((k) => k >= 0);
          if (others.length) fixed[others[Math.floor(r() * others.length)]] = false; // silent regression
        }
      }
    }
    curve.push([Math.min(used, budget), passRate(world.test, fixed, luck)]);
  }
  return { curve, fixedCount: fixed.filter(Boolean).length };
}

export function simulate(params, runs = RUNS) {
  const grid = [];
  for (let x = 0; x <= params.budget; x += 10) grid.push(x);
  const out = {};
  for (const p of POLICIES) {
    const mean = new Array(grid.length).fill(0);
    let fx = 0;
    for (let k = 0; k < runs; k++) {
      const world = makeWorld(1000 + k);
      const res = runOnce(p, world, params, 77 + k * 31 + POLICIES.indexOf(p) * 7919);
      let j = 0;
      grid.forEach((x, gi) => {
        while (j < res.curve.length - 1 && res.curve[j + 1][0] <= x) j++;
        mean[gi] += res.curve[j][1];
      });
      fx += res.fixedCount;
    }
    out[p] = { curve: mean.map((v) => v / runs), fixed: fx / runs };
  }
  out.grid = grid;
  out.base = out.fixed.curve[0];
  return out;
}

const COPY = {
  zh: {
    budget: 'Rollout 預算',
    pFix: '補丁一次修好的機率',
    luck: '弱點沒觸發的機率（隨機過關）',
    pReg: '補丁改壞舊修復的機率',
    names: { fixed: '固定順序', uniform: '均勻臂＋每 5 輪探索', adaptive: '自適應課程' },
    cols: ['策略', '最終期望 Pass@1', '修好的弱點'],
    chart: '期望 Pass@1 對累計 rollout 次數',
    xlab: '累計 rollout',
    of: (v) => `${v.toFixed(1)} / ${W}`,
    desc: (d, rel) => `同樣花完預算，自適應課程的期望 Pass@1 比固定順序${d >= 0 ? '高' : '低'} ${Math.abs(d).toFixed(1)} 個百分點；${rel}`,
    reach: (x, y) => `固定順序最後達到的水準，自適應課程大約在第 ${x} 次 rollout 就達到（約 ${y}% 的預算）。`,
    noreach: '這組參數下自適應課程沒有在預算內追上固定順序的最終水準。',
    note: `玩具模型：${N_TRAIN} 道訓練題底下藏 ${W} 個熱門程度不一的弱點（2 成題目不碰任何弱點），每輪最多 ${BATCH} 題，每次嘗試補丁另付 ${DEV_COST} 次驗證 rollout，期望 Pass@1 在另一個 ${N_TEST} 題的測試池上計算，每條曲線是 ${RUNS} 次模擬的平均。題庫、比例與成本都是本文假設，不是論文的實測值。`,
  },
  en: {
    budget: 'Rollout budget',
    pFix: 'Chance a patch lands first time',
    luck: 'Chance a weakness stays quiet (lucky pass)',
    pReg: 'Chance a patch breaks an old fix',
    names: { fixed: 'Fixed order', uniform: 'Uniform arms + explore every 5', adaptive: 'Adaptive curriculum' },
    cols: ['Policy', 'Final Pass@1', 'Weaknesses fixed'],
    chart: 'Expected Pass@1 against cumulative rollouts',
    xlab: 'cumulative rollouts',
    of: (v) => `${v.toFixed(1)} / ${W}`,
    desc: (d, rel) => `With the budget spent, the adaptive curriculum's expected Pass@1 is ${Math.abs(d).toFixed(1)} pp ${d >= 0 ? 'above' : 'below'} the fixed order; ${rel}`,
    reach: (x, y) => `it reaches the fixed order's final level at about rollout ${x} (around ${y}% of the budget).`,
    noreach: 'with these settings it does not catch the fixed order\'s final level within the budget.',
    note: `Toy model: ${N_TRAIN} training tasks hide ${W} weaknesses of uneven popularity (20% of tasks touch none), up to ${BATCH} tasks per round, each patch attempt pays ${DEV_COST} extra validation rollouts, and expected Pass@1 is computed on a separate ${N_TEST}-task test pool; each curve averages ${RUNS} simulations. The pool, rates and costs are our assumptions, not measurements from the paper.`,
  },
};

const COLORS = { fixed: 'var(--text-secondary)', uniform: 'var(--amber)', adaptive: 'var(--accent)' };
const DASH = { fixed: '6 4', uniform: '2 3', adaptive: '' };

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { budget: 360, pFix: 0.5, luck: 0.25, pReg: 0.1 };
  const SL = [
    ['budget', t.budget, 150, 600, 30, (v) => String(v)],
    ['pFix', t.pFix, 0.2, 0.9, 0.05, (v) => Math.round(v * 100) + '%'],
    ['luck', t.luck, 0, 0.5, 0.05, (v) => Math.round(v * 100) + '%'],
    ['pReg', t.pReg, 0, 0.3, 0.05, (v) => Math.round(v * 100) + '%'],
  ];

  if (!document.getElementById('dso-rbs-style')) {
    const s = document.createElement('style');
    s.id = 'dso-rbs-style';
    s.textContent = `
      .rbs { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .rbs-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 18px; }
      .rbs-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .rbs-slider > span { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .rbs-slider b { font-family: var(--font-mono); color: var(--accent); }
      .rbs-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .rbs-slider input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .rbs-chart { width: 100%; height: auto; display: block; background: var(--bg-subtle); border-radius: 6px; }
      .rbs-chart text { font-family: var(--font-mono); font-size: 11px; fill: var(--text-secondary); }
      .rbs-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.78rem; color: var(--text-primary); }
      .rbs-legend span { display: inline-flex; align-items: center; gap: 6px; }
      .rbs-legend svg { flex: none; }
      .rbs-desc { font-size: 0.86rem; line-height: 1.6; margin: 0; color: var(--text-primary); }
      .rbs-tablewrap { overflow-x: auto; }
      .rbs .table-wrapper { margin: 0; box-shadow: none; border: 0; }
      .rbs table { width: 100%; border-collapse: collapse; font-size: 0.78rem; margin: 0; }
      .rbs th, .rbs td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: right; white-space: nowrap; color: var(--text-primary); }
      .rbs th:first-child, .rbs td:first-child { text-align: left; }
      .rbs th { font-weight: 700; color: var(--text-secondary); font-size: 0.72rem; }
      .rbs td { font-family: var(--font-mono); }
      .rbs td:first-child { font-family: var(--font-sans); white-space: normal; }
      .rbs tr.on td { background: var(--accent-bg); color: var(--text-heading); font-weight: 700; }
      .rbs-note { font-size: 0.76rem; line-height: 1.6; color: var(--text-secondary); margin: 0; }
    `;
    document.head.appendChild(s);
  }

  const swatch = (p) => `<svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke="${COLORS[p]}" stroke-width="2.5" ${DASH[p] ? `stroke-dasharray="${DASH[p]}"` : ''}/></svg>`;

  rootEl.innerHTML = `
    <div class="rbs">
      <div class="rbs-sliders">${SL.map(([k, label, min, max, step]) => `
        <label class="rbs-slider"><span>${esc(label)}<b data-v="${k}"></b></span>
          <input type="range" data-s="${k}" min="${min}" max="${max}" step="${step}" aria-label="${esc(label)}"></label>`).join('')}
      </div>
      <svg class="rbs-chart" data-chart viewBox="0 0 640 240" role="img" aria-label="${esc(t.chart)}"></svg>
      <div class="rbs-legend">${POLICIES.map((p) => `<span>${swatch(p)}${esc(t.names[p])}</span>`).join('')}</div>
      <p class="rbs-desc" data-desc aria-live="polite"></p>
      <div class="rbs-tablewrap"><table data-table></table></div>
      <p class="rbs-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);
  let timer = 0;

  function render() {
    SL.forEach(([k, , , , , fmt]) => {
      $(`[data-v="${k}"]`).textContent = fmt(state[k]);
      const el = $(`input[data-s="${k}"]`);
      if (Number(el.value) !== state[k]) el.value = state[k];
    });
    const res = simulate(state);
    const VW = Math.round(Math.max(320, Math.min(640, rootEl.clientWidth || 640)));
    const VH = VW < 480 ? 260 : 240;
    $('[data-chart]').setAttribute('viewBox', `0 0 ${VW} ${VH}`);
    const X0 = 44, X1 = VW - 12, Y0 = VH - 30, Y1 = 14;
    const all = POLICIES.flatMap((p) => res[p].curve);
    const lo = Math.max(0, Math.floor((Math.min(...all) - 0.03) * 20) / 20);
    const hi = Math.min(1, Math.ceil((Math.max(...all) + 0.03) * 20) / 20);
    const x = (v) => X0 + ((X1 - X0) * v) / state.budget;
    const y = (v) => Y0 - ((Y0 - Y1) * (v - lo)) / (hi - lo || 1);
    const ticks = [];
    for (let v = lo; v <= hi + 1e-9; v += 0.1) ticks.push(v);
    const grid = ticks.map((v) => `<line x1="${X0}" x2="${X1}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--border)" stroke-width="1"/>
      <text x="${X0 - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${Math.round(v * 100)}%</text>`).join('');
    const lines = POLICIES.map((p) => {
      const pts = res.grid.map((g, i) => `${x(g).toFixed(1)},${y(res[p].curve[i]).toFixed(1)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${COLORS[p]}" stroke-width="${p === 'adaptive' ? 2.6 : 2}" ${DASH[p] ? `stroke-dasharray="${DASH[p]}"` : ''}/>`;
    }).join('');
    $('[data-chart]').innerHTML = `${grid}${lines}
      <text x="${X0}" y="${Y0 + 18}">0</text>
      <text x="${X1}" y="${Y0 + 18}" text-anchor="end">${state.budget}</text>
      <text x="${(X0 + X1) / 2}" y="${Y0 + 18}" text-anchor="middle">${esc(t.xlab)}</text>`;

    const last = (p) => res[p].curve[res[p].curve.length - 1];
    const d = (last('adaptive') - last('fixed')) * 100;
    const target = last('fixed');
    const gi = res.adaptive.curve.findIndex((v) => v >= target);
    const rel = gi >= 0 ? t.reach(res.grid[gi], Math.round((res.grid[gi] / state.budget) * 100)) : t.noreach;
    $('[data-desc]').textContent = t.desc(d, rel);

    $('[data-table]').innerHTML = `<thead><tr>${t.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${POLICIES.map((p) =>
      `<tr class="${p === 'adaptive' ? 'on' : ''}"><td>${esc(t.names[p])}</td><td>${(last(p) * 100).toFixed(1)}%</td><td>${t.of(res[p].fixed)}</td></tr>`).join('')}</tbody>`;
  }

  rootEl.addEventListener('input', (e) => {
    const k = e.target.dataset.s;
    if (!k) return;
    state[k] = Number(e.target.value);
    $(`[data-v="${k}"]`).textContent = SL.find((s) => s[0] === k)[5](state[k]);
    clearTimeout(timer);
    timer = setTimeout(render, 60);
  });
  let lastW = rootEl.clientWidth;
  window.addEventListener('resize', () => {
    if (Math.abs(rootEl.clientWidth - lastW) < 24) return;
    lastW = rootEl.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  });
  render();
}
