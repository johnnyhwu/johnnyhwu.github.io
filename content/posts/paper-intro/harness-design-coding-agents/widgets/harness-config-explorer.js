/**
 * Harness design widget 1: configuration explorer over all 176 measured settings.
 * Data: success rate (%) and mean cost per task (USD) from Tables 3 (SWE-Bench Verified) and 4 (Terminal-Bench 2.1)
 * of "An Empirical Study of Harness Design for Coding Agents" (arXiv:2609.20804).
 * Each model has 20 context-management cells (T0-T4 x 32k/64k/96k/128k) plus two ablations at T4/128k
 * (planning off, bash-only). A trailing "*" in the source marks a significant difference from the matched baseline
 * (T0 at the same budget for T1-T4, T4/128k for the ablations; exact McNemar + Benjamini-Hochberg, q < 0.05).
 */

const WINDOWS = ['32k', '64k', '96k', '128k'];
const TIERS = ['T0', 'T1', 'T2', 'T3', 'T4'];
const MODELS = [
  { id: 'n30', name: 'Nemotron-3 30B' },
  { id: 'n120', name: 'Nemotron-3 120B' },
  { id: 'n550', name: 'Nemotron-3 550B' },
  { id: 'mis', name: 'Mistral-3.5-128B' },
];

// Per benchmark, per model: 22 "sr/cost" entries. Order: 32k T0..T4, 64k T0..T4, 96k T0..T4, 128k T0..T4, -plan, bash.
const RAW = {
  swe: {
    n30: '9.40/.04 20.60*/.09 20.80*/.09 23.80*/.11 21.20*/.11 20.80/.07 23.40/.09 24.40/.09 26.40*/.10 25.80*/.08 24.00/.09 23.20/.09 23.60/.09 23.60/.09 24.80/.09 24.80/.09 25.00/.10 26.00/.10 23.60/.11 25.20/.09 13.60*/.02 10.20*/.03',
    n120: '11.40/.05 43.00*/.35 42.20*/.36 39.60*/.18 42.20*/.17 34.00/.10 45.40*/.39 43.20*/.32 43.60*/.23 41.80*/.21 39.60/.20 43.20/.33 45.40*/.37 46.20*/.36 43.40/.30 40.20/.25 44.40/.39 45.20*/.35 44.00/.35 44.00/.34 46.60/.25 42.40/.35',
    n550: '6.40/.26 51.40*/2.57 53.60*/2.70 58.40*/1.25 55.60*/1.45 29.40/.97 63.80*/2.22 64.60*/2.17 65.80*/1.78 63.40*/1.78 51.00/1.60 65.00*/2.25 67.20*/2.33 66.80*/2.32 66.80*/1.97 59.80/2.08 65.20*/2.47 67.40*/2.64 65.80*/2.54 65.80*/2.33 67.80/3.31 69.40*/1.11',
    mis: '12.60/.87 64.40*/2.16 66.20*/2.12 63.20*/2.52 63.80*/2.04 52.80/2.47 69.00*/2.65 67.80*/2.61 68.40*/2.66 66.00*/2.48 66.20/3.01 68.80/3.13 66.20/3.15 67.60/3.12 68.60/2.85 67.40/3.27 68.60/3.25 67.00/3.10 66.60/3.26 68.60/3.14 69.00/4.65 45.40*/1.72',
  },
  tb: {
    n30: '6.74/.04 11.24/.12 7.87/.12 14.61/.11 17.98*/.11 11.24/.08 14.61/.12 11.24/.12 14.61/.12 13.48/.10 12.36/.11 15.73/.14 11.24/.15 17.98/.16 13.48/.13 11.24/.12 10.11/.15 16.85/.15 12.36/.16 13.48/.14 8.99/.08 3.37*/.02',
    n120: '19.10/.09 33.71*/.44 25.84/.46 22.47/.13 21.35/.14 20.22/.13 29.21/.28 26.97/.32 26.97/.20 25.84/.22 19.10/.28 22.47/.23 21.35/.37 28.09/.32 25.84/.25 25.84/.27 22.47/.40 25.84/.32 26.97/.30 28.09/.28 28.09/.38 23.56/.41',
    n550: '28.09/.26 33.33/1.97 33.33/1.80 38.20*/.74 32.58/.82 30.34/.66 41.57/2.11 40.45/2.35 43.82*/1.61 44.94*/1.16 33.71/1.14 42.70/2.47 43.82*/2.71 34.83/2.14 44.94*/1.66 34.83/1.65 40.45/2.68 40.45/2.37 37.08/2.26 44.94*/2.43 46.07/2.52 50.56/1.70',
    mis: '21.35/.76 39.33*/2.15 35.96*/2.45 42.70*/1.91 42.70*/1.88 30.34/1.78 37.08*/2.74 37.08/2.17 42.70*/2.51 38.20/2.51 33.71/2.60 37.08/3.00 38.20/3.12 39.33/2.84 35.96/2.79 34.83/3.32 40.45/3.71 37.08/4.16 38.20/3.65 37.08/2.22 39.33/3.71 43.82/2.75',
  },
};

function parse(str) {
  return str.split(/\s+/).map((tok) => {
    const [a, b] = tok.split('/');
    return { sr: parseFloat(a), sig: a.endsWith('*'), cost: parseFloat(b) };
  });
}
const DATA = {};
for (const b of Object.keys(RAW)) {
  DATA[b] = {};
  for (const m of Object.keys(RAW[b])) DATA[b][m] = parse(RAW[b][m]);
}

const COPY = {
  zh: {
    bench: '基準',
    model: '模型',
    metric: '顯示',
    swe: 'SWE-Bench Verified',
    tb: 'Terminal-Bench 2.1',
    sr: '成功率',
    cost: '每題成本',
    cps: '每解一題成本',
    window: '視窗',
    ablation: 'T4／128k 消融',
    noplan: '關規劃',
    bash: '純 Bash',
    grid: '上下文管理等級 × 視窗預算',
    legendSig: '＊＝與對照組差異顯著（q < 0.05）',
    legendBest: '框線＝此模型在此基準的最高成功率',
    vsT0: (d) => `比同視窗的 T0 ${d >= 0 ? '高' : '低'} ${Math.abs(d).toFixed(1)} 個百分點`,
    vsT4: (d) => `比 T4／128k ${d >= 0 ? '高' : '低'} ${Math.abs(d).toFixed(1)} 個百分點`,
    costVs: (r) => `成本是對照組的 ${r.toFixed(2)} 倍`,
    sigYes: '統計上顯著',
    sigNo: '不顯著，可能只是雜訊',
    baseline: '這是 T0：沒有任何上下文管理，視窗爆了就直接失敗。',
    t4base: '這是後兩組消融的共同基準：T4、128k、開規劃、全工具集。',
    tierName: {
      T0: 'T0 無管理',
      T1: 'T1 純規則省略',
      T2: 'T2 省略＋回溯',
      T3: 'T3 只做 LLM 摘要',
      T4: 'T4 先省略再摘要',
      noplan: '關掉規劃（其他同 T4／128k）',
      bash: '純 Bash 介面（其他同 T4／128k）',
    },
    money: (v) => v.toFixed(2) + ' 美元',
    insight: (b, m) => insightZh(b, m),
    note: '數字來自論文 Table 3 與 Table 4，每題只跑一次（temperature 0）。Terminal-Bench 只有 89 題，一題就差約 1.1 個百分點，單格差距請搭配顯著性一起看。「每解一題成本」是本文用每題成本除以成功率換算的參考值，不是論文指標。',
  },
  en: {
    bench: 'Benchmark',
    model: 'Model',
    metric: 'Show',
    swe: 'SWE-Bench Verified',
    tb: 'Terminal-Bench 2.1',
    sr: 'Success rate',
    cost: 'Cost per task',
    cps: 'Cost per solved task',
    window: 'Window',
    ablation: 'T4/128k ablations',
    noplan: 'No plan',
    bash: 'Bash-only',
    grid: 'Context-management tier × window budget',
    legendSig: '* = significant vs. its baseline (q < 0.05)',
    legendBest: 'Outline = this model’s best success rate on this benchmark',
    vsT0: (d) => `${Math.abs(d).toFixed(1)} pp ${d >= 0 ? 'above' : 'below'} T0 at the same window`,
    vsT4: (d) => `${Math.abs(d).toFixed(1)} pp ${d >= 0 ? 'above' : 'below'} T4/128k`,
    costVs: (r) => `cost is ${r.toFixed(2)}× its baseline`,
    sigYes: 'statistically significant',
    sigNo: 'not significant; could be noise',
    baseline: 'This is T0: no context management, so a full window ends the run.',
    t4base: 'This is the shared baseline for both ablations: T4, 128k, planning on, full tool set.',
    tierName: {
      T0: 'T0 no management',
      T1: 'T1 rule-based elision',
      T2: 'T2 elision + recall',
      T3: 'T3 LLM summary only',
      T4: 'T4 elide first, then summarize',
      noplan: 'Planning off (otherwise T4/128k)',
      bash: 'Bash-only interface (otherwise T4/128k)',
    },
    money: (v) => '$' + v.toFixed(2),
    insight: (b, m) => insightEn(b, m),
    note: 'Numbers are from Tables 3 and 4 of the paper, one run per task (temperature 0). Terminal-Bench has only 89 tasks, so one task moves the rate by about 1.1 points; read single-cell gaps together with significance. "Cost per solved task" is our own reference value (cost per task ÷ success rate), not a metric from the paper.',
  },
};

function stats(b, m) {
  const d = DATA[b][m];
  const at = (w, t) => d[w * 5 + t];
  const base = at(3, 4);
  return { d, at, base, noplan: d[20], bash: d[21] };
}

function insightZh(b, m) {
  const { at, base, noplan, bash } = stats(b, m);
  const gap32 = at(0, 4).sr - at(0, 0).sr;
  const gap128 = base.sr - at(3, 0).sr;
  const parts = [`在 32k 下，T4 比 T0 ${gap32 >= 0 ? '多' : '少'} ${Math.abs(gap32).toFixed(1)} 個百分點；到 128k 只剩 ${gap128.toFixed(1)}。`];
  const dp = base.sr - noplan.sr;
  parts.push(
    dp > 3
      ? `開規劃讓成功率多 ${dp.toFixed(1)} 個百分點，代價是成本變成 ${(base.cost / noplan.cost).toFixed(1)} 倍：它在救分。`
      : base.cost < noplan.cost
      ? `開規劃幾乎不改分數（${dp >= 0 ? '+' : ''}${dp.toFixed(1)}），成本卻降到 ${Math.round((base.cost / noplan.cost) * 100)}%：它在省錢。`
      : `開規劃對分數影響不大（${dp >= 0 ? '+' : ''}${dp.toFixed(1)}），成本反而上升：處於過渡區間。`
  );
  const db = bash.sr - base.sr;
  parts.push(
    db > 0
      ? `換成純 Bash 反而多 ${db.toFixed(1)} 個百分點，成本 ${bash.cost < base.cost ? '還更低' : '略高'}。`
      : `換成純 Bash 少 ${Math.abs(db).toFixed(1)} 個百分點，工具集對它是保護。`
  );
  return parts.join('');
}

function insightEn(b, m) {
  const { at, base, noplan, bash } = stats(b, m);
  const gap32 = at(0, 4).sr - at(0, 0).sr;
  const gap128 = base.sr - at(3, 0).sr;
  const parts = [`At 32k, T4 is ${Math.abs(gap32).toFixed(1)} points ${gap32 >= 0 ? 'above' : 'below'} T0; at 128k the gap is ${gap128.toFixed(1)}. `];
  const dp = base.sr - noplan.sr;
  parts.push(
    dp > 3
      ? `Planning adds ${dp.toFixed(1)} points at ${(base.cost / noplan.cost).toFixed(1)}× the cost: it is rescuing accuracy. `
      : base.cost < noplan.cost
      ? `Planning barely moves accuracy (${dp >= 0 ? '+' : ''}${dp.toFixed(1)}) but cuts cost to ${Math.round((base.cost / noplan.cost) * 100)}%: it is saving money. `
      : `Planning barely moves accuracy (${dp >= 0 ? '+' : ''}${dp.toFixed(1)}) and raises cost: a transition zone. `
  );
  const db = bash.sr - base.sr;
  parts.push(
    db > 0
      ? `Bash-only gains ${db.toFixed(1)} points${bash.cost < base.cost ? ' at lower cost' : ' at slightly higher cost'}.`
      : `Bash-only loses ${Math.abs(db).toFixed(1)} points, so the tool set is protecting it.`
  );
  return parts.join('');
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { bench: 'swe', model: 'n30', metric: 'sr', sel: 19 };

  if (!document.getElementById('dso-hce-style')) {
    const s = document.createElement('style');
    s.id = 'dso-hce-style';
    s.textContent = `
      .hce { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .hce-row { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
      .hce-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .hce-group > span { margin-right: 2px; }
      .hce-btn { font: inherit; font-size: 0.8rem; font-weight: 600; min-height: 34px; padding: 5px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .hce-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .hce-btn:focus-visible, .hce-cell:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .hce-grid { display: grid; grid-template-columns: minmax(44px, 0.8fr) repeat(4, minmax(0, 1fr)); gap: 4px; }
      .hce-h { font-size: 0.74rem; font-weight: 700; color: var(--text-secondary); display: flex; align-items: center; justify-content: center; padding: 2px; text-align: center; }
      .hce-h.l { justify-content: flex-start; }
      .hce-cell { font: inherit; position: relative; min-height: 42px; border: 1px solid transparent; border-radius: 4px; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; font-family: var(--font-mono); font-size: 0.8rem; font-weight: 700; color: var(--text-heading); padding: 2px; min-width: 0; }
      .hce-cell small { font-size: 0.66rem; font-weight: 600; color: var(--text-secondary); }
      .hce-cell.best { border-color: var(--emerald); box-shadow: inset 0 0 0 1px var(--emerald); }
      .hce-cell[aria-pressed="true"] { outline: 2px solid var(--accent); outline-offset: 1px; }
      .hce-sep { grid-column: 1 / -1; font-size: 0.74rem; font-weight: 700; color: var(--text-secondary); margin-top: 6px; }
      .hce-abl { display: grid; grid-template-columns: minmax(44px, 0.8fr) repeat(3, minmax(0, 1fr)); gap: 4px; }
      .hce-legend { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 0.74rem; color: var(--text-secondary); }
      .hce-detail { border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
      .hce-detail h4 { margin: 0; font-size: 0.92rem; color: var(--text-heading); }
      .hce-kv { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px 14px; }
      .hce-kv div small { display: block; font-size: 0.72rem; color: var(--text-secondary); }
      .hce-kv div b { font-family: var(--font-mono); font-size: 1.05rem; color: var(--text-heading); }
      .hce p { margin: 0; line-height: 1.6; font-size: 0.86rem; color: var(--text-primary); }
      .hce .hce-note { font-size: 0.76rem; color: var(--text-secondary); }
      .hce-up { color: var(--emerald); } .hce-down { color: var(--amber); }
    `;
    document.head.appendChild(s);
  }

  const btns = (key, items) =>
    items.map(([v, label]) => `<button type="button" class="hce-btn" data-k="${key}" data-v="${v}">${esc(label)}</button>`).join('');

  rootEl.innerHTML = `
    <div class="hce">
      <div class="hce-row">
        <div class="hce-group" role="group" aria-label="${esc(t.bench)}"><span>${esc(t.bench)}</span>${btns('bench', [['swe', t.swe], ['tb', t.tb]])}</div>
        <div class="hce-group" role="group" aria-label="${esc(t.metric)}"><span>${esc(t.metric)}</span>${btns('metric', [['sr', t.sr], ['cost', t.cost]])}</div>
      </div>
      <div class="hce-group" role="group" aria-label="${esc(t.model)}"><span>${esc(t.model)}</span>${btns('model', MODELS.map((m) => [m.id, m.name]))}</div>
      <div class="hce-grid" data-grid role="group" aria-label="${esc(t.grid)}"></div>
      <div class="hce-legend"><span>${esc(t.legendSig)}</span><span>${esc(t.legendBest)}</span></div>
      <div class="hce-detail" data-detail aria-live="polite"></div>
      <p data-insight></p>
      <p class="hce-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);

  function color(v, lo, hi, metric) {
    const x = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    const pct = Math.round(8 + x * 52);
    const base = metric === 'sr' ? 'var(--accent)' : 'var(--amber)';
    return `color-mix(in srgb, ${base} ${pct}%, var(--bg-surface))`;
  }

  function cellHtml(i, v, lo, hi, bestIdx) {
    const val = state.metric === 'sr' ? v.sr.toFixed(1) + '%' : t.money(v.cost);
    const sub = state.metric === 'sr' ? t.money(v.cost) : v.sr.toFixed(1) + '%';
    const metricVal = state.metric === 'sr' ? v.sr : v.cost;
    return `<button type="button" class="hce-cell${i === bestIdx ? ' best' : ''}" data-i="${i}" aria-pressed="${i === state.sel}"
      style="background:${color(metricVal, lo, hi, state.metric)}">${val}${v.sig ? '*' : ''}<small>${esc(sub)}</small></button>`;
  }

  function render() {
    rootEl.querySelectorAll('.hce-btn').forEach((b) => b.setAttribute('aria-pressed', String(state[b.dataset.k] === b.dataset.v)));
    const { d } = stats(state.bench, state.model);
    const vals = d.map((v) => (state.metric === 'sr' ? v.sr : v.cost));
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const bestIdx = d.reduce((bi, v, i) => (v.sr > d[bi].sr ? i : bi), 0);

    let html = `<div class="hce-h l"></div>${WINDOWS.map((w) => `<div class="hce-h">${w}</div>`).join('')}`;
    TIERS.forEach((tier, ti) => {
      html += `<div class="hce-h l">${tier}</div>`;
      WINDOWS.forEach((_, wi) => { const i = wi * 5 + ti; html += cellHtml(i, d[i], lo, hi, bestIdx); });
    });
    html += `<div class="hce-sep">${esc(t.ablation)}</div>`;
    html += `<div class="hce-abl" style="grid-column:1/-1">
      <div class="hce-h l"></div><div class="hce-h">T4</div><div class="hce-h">${esc(t.noplan)}</div><div class="hce-h">${esc(t.bash)}</div>
      <div class="hce-h l">128k</div>${cellHtml(19, d[19], lo, hi, bestIdx)}${cellHtml(20, d[20], lo, hi, bestIdx)}${cellHtml(21, d[21], lo, hi, bestIdx)}
    </div>`;
    $('[data-grid]').innerHTML = html;

    const i = state.sel;
    const v = d[i];
    let name;
    let cmp = '';
    if (i >= 20) {
      name = t.tierName[i === 20 ? 'noplan' : 'bash'];
      const base = d[19];
      cmp = `${t.vsT4(v.sr - base.sr)}；${t.costVs(v.cost / base.cost)}；${v.sig ? t.sigYes : t.sigNo}`;
    } else {
      const wi = Math.floor(i / 5);
      const ti = i % 5;
      name = `${t.tierName[TIERS[ti]]} · ${WINDOWS[wi]}`;
      if (ti === 0) cmp = t.baseline;
      else {
        const t0 = d[wi * 5];
        cmp = `${t.vsT0(v.sr - t0.sr)}；${t.costVs(v.cost / t0.cost)}；${v.sig ? t.sigYes : t.sigNo}`;
      }
      if (i === 19) cmp += ' ' + t.t4base;
    }
    if (lang === 'en') cmp = cmp.replace(/；/g, '; ');
    const cps = v.sr > 0 ? v.cost / (v.sr / 100) : 0;
    $('[data-detail]').innerHTML = `
      <h4>${esc(name)}</h4>
      <div class="hce-kv">
        <div><small>${esc(t.sr)}</small><b>${v.sr.toFixed(1)}%${v.sig ? '*' : ''}</b></div>
        <div><small>${esc(t.cost)}</small><b>${t.money(v.cost)}</b></div>
        <div><small>${esc(t.cps)}</small><b>${t.money(cps)}</b></div>
      </div>
      <p>${esc(cmp)}</p>`;
    $('[data-insight]').textContent = t.insight(state.bench, state.model);
  }

  rootEl.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !rootEl.contains(b)) return;
    if (b.dataset.k) state[b.dataset.k] = b.dataset.v;
    else if (b.dataset.i) state.sel = Number(b.dataset.i);
    render();
  });
  render();
}
