/**
 * Coding-agent cost widget 1: the append-only context snowball.
 * Simulates an OpenHands-style trajectory where every round re-reads the whole history
 * (cache read), writes the new tool output into the cache (cache write) and generates a
 * little output. Lets the reader add test-log spikes and a phase-transition "context GC"
 * to see why the cheapest token type ends up dominating the bill.
 * Prices are illustrative list prices (USD per 1M tokens), not numbers from the paper.
 */

const PRICE = { read: 0.3, write: 3.75, out: 15 }; // per 1M tokens
const INIT = 12000; // system prompt + issue
const OUT = 500; // output tokens per round
const SPIKE = 25000; // extra tokens from a big test log
const GC_TARGET = 15000; // context size after compression

const COPY = {
  zh: {
    rounds: '回合數',
    perRound: '每回合工具回傳的新內容',
    spikes: '每 8 回合跑一次測試，噴出約 25k token 的 error log',
    gc: 'Context GC：在 Explore → Fix 轉換時把歷史壓到約 15k',
    total: '整條軌跡總花費',
    readShare: 'Cache read 佔帳單',
    outShare: 'Output 佔帳單',
    finalCtx: '最後一回合的 context',
    saved: (p) => `跟不做 GC 相比省下 ${p}%`,
    legend: { read: 'Cache read（重讀歷史）', write: 'Cache write（新內容寫入）', out: 'Output（模型生成）' },
    axisX: '回合',
    axisY: '單回合花費（美分）',
    gcMark: 'GC',
    note: '示意單價（每百萬 token）：cache read 0.30 美元、cache write 3.75 美元、output 15 美元，以 Claude Sonnet 4.5 公開牌價為例；初始 context 12k、每回合 output 500 token。數字只用來看形狀，不是論文的實測值。',
    explain: (r, o) => `單價最便宜的 cache read 佔了 ${r}% 的帳單，單價最貴的 output 只佔 ${o}%。回合數變兩倍，cache read 大約變四倍。`,
  },
  en: {
    rounds: 'Rounds',
    perRound: 'New tool output per round',
    spikes: 'Run the tests every 8 rounds, dumping a ~25k-token error log',
    gc: 'Context GC: compress history to ~15k at the Explore → Fix switch',
    total: 'Total trajectory cost',
    readShare: 'Cache read share',
    outShare: 'Output share',
    finalCtx: 'Context at the last round',
    saved: (p) => `${p}% cheaper than without GC`,
    legend: { read: 'Cache read (re-reading history)', write: 'Cache write (new content)', out: 'Output (generation)' },
    axisX: 'Round',
    axisY: 'Cost per round (US cents)',
    gcMark: 'GC',
    note: 'Illustrative prices per 1M tokens: cache read $0.30, cache write $3.75, output $15 (Claude Sonnet 4.5 list prices). Initial context 12k, 500 output tokens per round. The numbers show the shape of the curve; they are not measurements from the paper.',
    explain: (r, o) => `The cheapest token type, cache read, makes up ${r}% of the bill; the most expensive one, output, only ${o}%. Double the rounds and cache read roughly quadruples.`,
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtK(n) {
  return n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : Math.round(n / 1000) + 'k';
}

function simulate({ rounds, perRound, spikes, gc }) {
  const gcRound = Math.max(2, Math.round(rounds * 0.4));
  const rows = [];
  let ctx = 0;
  for (let r = 1; r <= rounds; r += 1) {
    let fresh = r === 1 ? INIT : perRound;
    if (spikes && r > 1 && r % 8 === 0) fresh += SPIKE;
    let didGc = false;
    if (gc && r === gcRound && ctx > GC_TARGET) {
      ctx = GC_TARGET;
      didGc = true;
    }
    const read = ctx;
    const write = fresh;
    const cost = {
      read: (read * PRICE.read) / 1e6,
      write: (write * PRICE.write) / 1e6,
      out: (OUT * PRICE.out) / 1e6,
    };
    rows.push({ r, read, write, cost, didGc });
    ctx += fresh + OUT;
  }
  const sum = rows.reduce(
    (a, x) => ({ read: a.read + x.cost.read, write: a.write + x.cost.write, out: a.out + x.cost.out }),
    { read: 0, write: 0, out: 0 }
  );
  return { rows, sum, total: sum.read + sum.write + sum.out, finalCtx: ctx, gcRound };
}

export default function initWidget(rootEl, { lang }) {
  const isEn = lang === 'en';
  const t = isEn ? COPY.en : COPY.zh;
  const state = { rounds: 40, perRound: 5000, spikes: true, gc: false };

  const styleId = 'dso-cas-snowball-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .cas-wrap { display: flex; flex-direction: column; gap: 12px; font-family: var(--font-sans); min-width: 0; }
      .cas-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 16px; }
      .cas-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .cas-slider-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .cas-slider-head span:last-child { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .cas-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .cas-toggles { display: flex; flex-direction: column; gap: 6px; }
      .cas-toggle { display: flex; gap: 8px; align-items: flex-start; font-size: 0.82rem; color: var(--text-primary); cursor: pointer; line-height: 1.45; }
      .cas-toggle input { margin-top: 3px; accent-color: var(--accent); flex: none; }
      .cas-chart { width: 100%; height: auto; display: block; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page); }
      .cas-chart text { font-family: var(--font-sans); }
      .cas-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.76rem; color: var(--text-secondary); }
      .cas-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
      .cas-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
      .cas-kpi { padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); min-width: 0; }
      .cas-kpi small { display: block; font-size: 0.72rem; color: var(--text-muted); }
      .cas-kpi b { font-family: var(--font-mono); font-size: 1.05rem; color: var(--text-heading); }
      .cas-kpi.hl { border-color: var(--accent-border); background: var(--accent-bg); }
      .cas-kpi.hl b { color: var(--accent); }
      .cas-kpi em { display: block; font-style: normal; font-size: 0.72rem; color: var(--emerald); font-weight: 700; }
      .cas-note { font-size: 0.8rem; line-height: 1.55; color: var(--text-secondary); margin: 0; }
    `;
    document.head.appendChild(s);
  }

  rootEl.innerHTML = `
    <div class="cas-wrap">
      <div class="cas-controls">
        <label class="cas-slider">
          <span class="cas-slider-head"><span>${t.rounds}</span><span data-v="rounds"></span></span>
          <input type="range" min="10" max="60" step="1" value="${state.rounds}" data-k="rounds" aria-label="${esc(t.rounds)}">
        </label>
        <label class="cas-slider">
          <span class="cas-slider-head"><span>${t.perRound}</span><span data-v="perRound"></span></span>
          <input type="range" min="1000" max="15000" step="500" value="${state.perRound}" data-k="perRound" aria-label="${esc(t.perRound)}">
        </label>
      </div>
      <div class="cas-toggles">
        <label class="cas-toggle"><input type="checkbox" data-k="spikes" checked><span>${t.spikes}</span></label>
        <label class="cas-toggle"><input type="checkbox" data-k="gc"><span>${t.gc}</span></label>
      </div>
      <div data-chart></div>
      <div class="cas-legend">
        <span><i style="background: var(--accent)"></i>${t.legend.read}</span>
        <span><i style="background: var(--amber)"></i>${t.legend.write}</span>
        <span><i style="background: var(--rose)"></i>${t.legend.out}</span>
      </div>
      <div class="cas-kpis" data-kpis aria-live="polite"></div>
      <p class="cas-note" data-explain></p>
      <p class="cas-note">${t.note}</p>
    </div>`;

  const chartEl = rootEl.querySelector('[data-chart]');
  const kpiEl = rootEl.querySelector('[data-kpis]');
  const explainEl = rootEl.querySelector('[data-explain]');

  function money(v) {
    return isEn ? '$' + v.toFixed(2) : v.toFixed(2) + ' 美元';
  }

  function render() {
    rootEl.querySelector('[data-v="rounds"]').textContent = state.rounds;
    rootEl.querySelector('[data-v="perRound"]').textContent = fmtK(state.perRound);

    const sim = simulate(state);
    const base = state.gc ? simulate({ ...state, gc: false }) : null;

    const W = Math.max(300, Math.min(760, Math.round(rootEl.clientWidth || 640)));
    const H = W < 480 ? 230 : 260;
    const m = { l: 44, r: 10, t: 14, b: 38 };
    const maxC = Math.max(...sim.rows.map((x) => x.cost.read + x.cost.write + x.cost.out)) * 100;
    const yMax = Math.max(1, Math.ceil(maxC));
    const n = sim.rows.length;
    const bw = (W - m.l - m.r) / n;
    const sy = (c) => ((c * 100) / yMax) * (H - m.t - m.b);
    const ticks = [];
    const step = yMax > 8 ? Math.ceil(yMax / 4) : yMax > 4 ? 2 : 1;
    for (let v = 0; v <= yMax; v += step) ticks.push(v);

    const bars = sim.rows
      .map((x, i) => {
        const x0 = m.l + i * bw + bw * 0.12;
        const w = Math.max(1, bw * 0.76);
        let y = H - m.b;
        const parts = [
          ['read', 'var(--accent)'],
          ['write', 'var(--amber)'],
          ['out', 'var(--rose)'],
        ]
          .map(([k, c]) => {
            const h = sy(x.cost[k]);
            y -= h;
            return `<rect x="${x0.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${c}"/>`;
          })
          .join('');
        const gcLine = x.didGc
          ? `<line x1="${(x0 - bw * 0.12).toFixed(1)}" x2="${(x0 - bw * 0.12).toFixed(1)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--emerald)" stroke-width="2" stroke-dasharray="4 3"/>
             <text x="${(x0 - bw * 0.12 + 4).toFixed(1)}" y="${m.t + 12}" font-size="12" font-weight="700" fill="var(--emerald)">${t.gcMark}</text>`
          : '';
        return parts + gcLine;
      })
      .join('');

    const xTicks = sim.rows
      .filter((x) => x.r === 1 || x.r % 10 === 0)
      .map((x) => `<text x="${(m.l + (x.r - 0.5) * bw).toFixed(1)}" y="${H - m.b + 16}" text-anchor="middle" font-size="12" fill="var(--text-secondary)">${x.r}</text>`)
      .join('');

    chartEl.innerHTML = `
      <svg class="cas-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t.axisY)}">
        ${ticks
          .map((v) => {
            const yy = H - m.b - ((v / yMax) * (H - m.t - m.b));
            return `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" stroke="var(--border)"/>
              <text x="${m.l - 6}" y="${yy + 4}" text-anchor="end" font-size="12" fill="var(--text-secondary)">${v}</text>`;
          })
          .join('')}
        ${bars}
        ${xTicks}
        <text x="${(W + m.l) / 2}" y="${H - 4}" text-anchor="middle" font-size="12" fill="var(--text-secondary)">${esc(t.axisX)}</text>
        <text x="12" y="${(H - m.b + m.t) / 2}" text-anchor="middle" font-size="12" fill="var(--text-secondary)" transform="rotate(-90 12 ${(H - m.b + m.t) / 2})">${esc(t.axisY)}</text>
      </svg>`;

    const readPct = Math.round((sim.sum.read / sim.total) * 100);
    const outPct = Math.round((sim.sum.out / sim.total) * 100);
    const savedPct = base ? Math.round((1 - sim.total / base.total) * 100) : null;

    kpiEl.innerHTML = `
      <div class="cas-kpi hl"><small>${t.total}</small><b>${money(sim.total)}</b>${savedPct !== null ? `<em>${t.saved(savedPct)}</em>` : ''}</div>
      <div class="cas-kpi"><small>${t.readShare}</small><b>${readPct}%</b></div>
      <div class="cas-kpi"><small>${t.outShare}</small><b>${outPct}%</b></div>
      <div class="cas-kpi"><small>${t.finalCtx}</small><b>${fmtK(sim.finalCtx)}</b></div>`;
    explainEl.textContent = t.explain(readPct, outPct);
  }

  rootEl.querySelectorAll('input[type="range"]').forEach((el) =>
    el.addEventListener('input', () => {
      state[el.dataset.k] = parseInt(el.value, 10);
      render();
    })
  );
  rootEl.querySelectorAll('input[type="checkbox"]').forEach((el) =>
    el.addEventListener('change', () => {
      state[el.dataset.k] = el.checked;
      render();
    })
  );

  render();
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(render, 150);
  });
}
