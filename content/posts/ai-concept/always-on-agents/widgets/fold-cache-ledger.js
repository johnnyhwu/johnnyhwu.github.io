/**
 * Always-on agents widget 1: prompt-cache ledger for foldContext / dropContext.
 * Illustrative arithmetic only (same assumptions as the article): a 10K fixed prefix that always hits,
 * cache reads at 0.1x and cache writes at 1.25x the base price. Folding a region invalidates the cache for
 * everything after it, so the one-off rewrite is (summary + tail after the region) x 1.25, while every later
 * turn reads (region - summary) fewer cached tokens.
 */

const PREFIX = 10;
const READ = 0.1;
const WRITE = 1.25;

const PRESETS = {
  a: { region: 40, summary: 2, after: 0, turns: 20 },
  b: { region: 5, summary: 0, after: 45, turns: 20 },
};

const COPY = {
  zh: {
    presets: { a: '情境 A：折疊尾巴', b: '情境 B：挖掉中間' },
    region: '被折疊／丟棄的區段',
    summary: '代理寫的摘要（0 = 直接 drop）',
    after: '區段之後還有多少內容',
    turns: '之後還要再跑幾輪',
    layout: '上下文配置（長度依 Token 數等比例）',
    legend: { prefix: '固定前綴（快取命中）', region: '被折疊的區段', summary: '摘要（需重寫）', after: '區段之後（快取失效、需重寫）' },
    before: '折疊前',
    afterFold: '折疊後',
    noFold: '不折疊的成本',
    fold: '折疊後的成本',
    net: '淨效益',
    breakeven: '回本輪數',
    never: '永遠回不了本',
    turnsUnit: '輪',
    saves: (x) => `省下 ${x}`,
    loses: (x) => `多花 ${x}`,
    verdictGood: (n) => `划算：一次性重寫費大約 ${n} 輪就攤提完，之後每一輪都是淨省。`,
    verdictBad: (n, t) => `不划算：要跑 ${n} 輪以上才回本，但你只剩 ${t} 輪，這次整理是淨虧損。`,
    verdictNever: '不划算：摘要沒有比原區段短，每輪省不到任何讀取費。',
    formula: '成本以「原價 Token 數」計：快取讀取 0.1×、快取寫入 1.25×，前綴 10K 固定命中。示意計算，不是任何一家的實測。',
    unit: 'K',
  },
  en: {
    presets: { a: 'Scenario A: fold the tail', b: 'Scenario B: cut the middle' },
    region: 'Region folded / dropped',
    summary: 'Agent-written summary (0 = plain drop)',
    after: 'Content after the region',
    turns: 'Turns still to run',
    layout: 'Context layout (drawn to scale by token count)',
    legend: { prefix: 'Fixed prefix (cache hit)', region: 'Region being folded', summary: 'Summary (rewritten)', after: 'After the region (cache lost, rewritten)' },
    before: 'Before',
    afterFold: 'After',
    noFold: 'Cost without folding',
    fold: 'Cost with folding',
    net: 'Net effect',
    breakeven: 'Break-even',
    never: 'never pays back',
    turnsUnit: 'turns',
    saves: (x) => `saves ${x}`,
    loses: (x) => `costs ${x} more`,
    verdictGood: (n) => `Worth it: the one-off rewrite is paid back in about ${n} turns, and every turn after that is pure savings.`,
    verdictBad: (n, t) => `Not worth it: it takes more than ${n} turns to break even, but only ${t} remain, so this clean-up is a net loss.`,
    verdictNever: 'Not worth it: the summary is no shorter than the region, so no turn reads fewer tokens.',
    formula: 'Costs are in base-price tokens: cache reads 0.1×, cache writes 1.25×, a 10K prefix that always hits. Illustrative arithmetic, not anyone’s measurements.',
    unit: 'K',
  },
};

function fmt(x) {
  return parseFloat(x.toFixed(2)) + 'K';
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  let state = { ...PRESETS.a };
  let preset = 'a';

  const styleId = 'dso-aoa-fold-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .aof-wrap { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .aof-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
      .aof-tab { flex: 1 1 160px; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-page); color: var(--text-secondary); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
      .aof-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
      .aof-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 18px; }
      .aof-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .aof-slider-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.78rem; font-weight: 700; color: var(--text-heading); }
      .aof-slider-head span:last-child { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .aof-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .aof-layout-title { font-size: 0.78rem; font-weight: 700; color: var(--text-secondary); margin: 0 0 6px; }
      .aof-row { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 8px; align-items: center; margin-bottom: 6px; }
      .aof-row-label { font-size: 0.74rem; color: var(--text-muted); font-weight: 700; }
      .aof-bar { display: flex; height: 22px; border-radius: 4px; overflow: hidden; border: 1px solid var(--border); background: var(--bg-page); }
      .aof-seg { height: 100%; min-width: 0; transition: width .2s ease; }
      .aof-seg.prefix { background: var(--accent); opacity: .85; }
      .aof-seg.region { background: var(--text-muted); opacity: .45; }
      .aof-seg.summary { background: var(--amber); }
      .aof-seg.after { background: var(--amber); opacity: .55; background-image: repeating-linear-gradient(45deg, transparent 0 4px, rgba(255,255,255,.35) 4px 7px); }
      .aof-seg.after.cached { background: var(--accent); opacity: .5; background-image: none; }
      .aof-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.72rem; color: var(--text-secondary); }
      .aof-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
      .aof-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
      .aof-kpi { border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); padding: 8px 10px; min-width: 0; }
      .aof-kpi small { display: block; font-size: 0.72rem; color: var(--text-muted); font-weight: 700; }
      .aof-kpi b { display: block; font-family: var(--font-mono); font-size: 1.05rem; color: var(--text-heading); overflow-wrap: anywhere; }
      .aof-kpi.good { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .aof-kpi.good b { color: var(--emerald); }
      .aof-kpi.bad { border-color: var(--amber-border); background: var(--amber-bg); }
      .aof-kpi.bad b { color: var(--amber); }
      .aof-verdict { margin: 0; padding: 9px 12px; border-radius: var(--radius-sm); font-size: 0.85rem; line-height: 1.55; border: 1px solid var(--border); color: var(--text-primary); }
      .aof-verdict.good { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .aof-verdict.bad { border-color: var(--amber-border); background: var(--amber-bg); }
      .aof-note { margin: 0; font-size: 0.74rem; line-height: 1.5; color: var(--text-muted); }
    `;
    document.head.appendChild(s);
  }

  function calc() {
    const { region, summary, after, turns } = state;
    const total = PREFIX + region + after;
    const totalAfter = PREFIX + summary + after;
    const rewrite = (summary + after) * WRITE;
    const noFold = turns * total * READ;
    const fold = rewrite + turns * totalAfter * READ;
    const perTurn = (region - summary) * READ;
    const breakeven = perTurn > 0 ? rewrite / perTurn : Infinity;
    return { total, totalAfter, rewrite, noFold, fold, net: noFold - fold, perTurn, breakeven };
  }

  function slider(key, label, min, max) {
    return `<label class="aof-slider">
      <span class="aof-slider-head"><span>${label}</span><span>${state[key]}${key === 'turns' ? ' ' + t.turnsUnit : t.unit}</span></span>
      <input type="range" min="${min}" max="${max}" step="1" value="${state[key]}" data-key="${key}" aria-label="${label}">
    </label>`;
  }

  function bar(segs, total) {
    return `<div class="aof-bar">${segs
      .filter((s) => s.v > 0)
      .map((s) => `<div class="aof-seg ${s.cls}" style="width:${(s.v / total) * 100}%" title="${s.v}K"></div>`)
      .join('')}</div>`;
  }

  function dynamic() {
    const r = calc();
    const scale = Math.max(r.total, 1);
    const good = r.net > 0;
    let verdict;
    if (!isFinite(r.breakeven)) verdict = t.verdictNever;
    else if (good) verdict = t.verdictGood(Math.max(1, Math.ceil(r.breakeven)));
    else verdict = t.verdictBad(Math.floor(r.breakeven), state.turns);
    return `
        <div>
          <p class="aof-layout-title">${t.layout}</p>
          <div class="aof-row"><span class="aof-row-label">${t.before}</span>
            ${bar([{ cls: 'prefix', v: PREFIX }, { cls: 'region', v: state.region }, { cls: 'after cached', v: state.after }], scale)}
          </div>
          <div class="aof-row"><span class="aof-row-label">${t.afterFold}</span>
            ${bar([{ cls: 'prefix', v: PREFIX }, { cls: 'summary', v: state.summary }, { cls: 'after', v: state.after }, { cls: 'pad', v: scale - r.totalAfter }], scale)}
          </div>
          <div class="aof-legend">
            <span><i style="background:var(--accent)"></i>${t.legend.prefix}</span>
            <span><i style="background:var(--text-muted);opacity:.45"></i>${t.legend.region}</span>
            <span><i style="background:var(--amber)"></i>${t.legend.summary}</span>
            <span><i style="background:var(--amber);opacity:.55"></i>${t.legend.after}</span>
          </div>
        </div>
        <div class="aof-kpis">
          <div class="aof-kpi"><small>${t.noFold}</small><b>${fmt(r.noFold)}</b></div>
          <div class="aof-kpi"><small>${t.fold}</small><b>${fmt(r.fold)}</b></div>
          <div class="aof-kpi ${good ? 'good' : 'bad'}"><small>${t.net}</small><b>${good ? t.saves(fmt(r.net)) : t.loses(fmt(-r.net))}</b></div>
          <div class="aof-kpi"><small>${t.breakeven}</small><b>${isFinite(r.breakeven) ? Math.round(r.breakeven * 10) / 10 + ' ' + t.turnsUnit : t.never}</b></div>
        </div>
        <p class="aof-verdict ${good ? 'good' : 'bad'}">${verdict}</p>`;
  }

  function render() {
    rootEl.innerHTML = `
      <div class="aof-wrap">
        <div class="aof-tabs" role="tablist">
          ${Object.keys(t.presets)
            .map((k) => `<button type="button" class="aof-tab${k === preset ? ' active' : ''}" data-preset="${k}" role="tab" aria-selected="${k === preset}">${t.presets[k]}</button>`)
            .join('')}
        </div>
        <div class="aof-sliders">
          ${slider('region', t.region, 1, 60)}
          ${slider('summary', t.summary, 0, 10)}
          ${slider('after', t.after, 0, 60)}
          ${slider('turns', t.turns, 1, 200)}
        </div>
        <div class="aof-dyn" aria-live="polite" style="display:flex;flex-direction:column;gap:14px">${dynamic()}</div>
        <p class="aof-note">${t.formula}</p>
      </div>`;

    rootEl.querySelectorAll('[data-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        preset = b.dataset.preset;
        state = { ...PRESETS[preset] };
        render();
      })
    );
    rootEl.querySelectorAll('input[data-key]').forEach((inp) =>
      inp.addEventListener('input', (e) => {
        const key = e.target.dataset.key;
        state[key] = parseInt(e.target.value, 10);
        e.target.closest('.aof-slider').querySelector('.aof-slider-head span:last-child').textContent =
          state[key] + (key === 'turns' ? ' ' + t.turnsUnit : t.unit);
        if (preset) {
          preset = '';
          rootEl.querySelectorAll('[data-preset]').forEach((b) => {
            b.classList.remove('active');
            b.setAttribute('aria-selected', 'false');
          });
        }
        rootEl.querySelector('.aof-dyn').innerHTML = dynamic();
      })
    );
  }

  render();
}
