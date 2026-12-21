/**
 * HarnessTax widget 2: long-run bill and compaction threshold simulator.
 * Simulates one long agent run turn by turn. When the context crosses the threshold, the harness writes
 * a summary, the old cache is invalidated, the shortened context is written again, and the model may
 * redo some work. Compares four thresholds (64.8K / 100.8K / 167K / never) on the same task.
 * Prices: HarnessTax Table 41. Post-compaction context (36K) sits inside the 28-45K range in Appendix B.3.
 * Rework per compaction is the reader's assumption, not a number from the paper.
 */

const MODELS = [
  { id: 'opus55', name: 'Claude Opus 5.5', read: 0.2, write: 5, out: 20 },
  { id: 'fable5', name: 'Claude Fable 5', read: 1, write: 12.5, out: 50 },
  { id: 'sonnet46', name: 'Claude Sonnet 4.6', read: 0.3, write: 3.75, out: 15 },
  { id: 'sol', name: 'GPT-5.6 Sol', read: 0.4, write: 5, out: 20 },
];
const THRESHOLDS = [64800, 100800, 167000, Infinity];
const PREFIX = 32000;
const AFTER = 36000; // context left after a compaction, prefix included
const SUMMARY = 6000; // tokens written by one compaction summary
const OUT = 2500; // output tokens per turn
const LOG_EVERY = 10;
const LOG = 20000;
const CAP = 2000;
const MAX_CALLS = 1200;

const COPY = {
  zh: {
    model: '模型單價',
    turns: '完成任務需要的輪數',
    tool: '每輪一般工具輸出',
    rework: '每次壓縮後，重做幾輪',
    log: `每 ${LOG_EVERY} 輪跑一次測試，多噴 20K token 的 log`,
    cap: '工具輸出截到 2K，完整內容存檔',
    pick: '壓縮門檻（點一列看上下文曲線）',
    never: '不壓縮',
    comp: (n) => `壓縮 ${n} 次`,
    calls: (n) => `${n} 輪`,
    read: '快取讀取',
    write: '快取寫入',
    out: '輸出（含摘要）',
    axis: '上下文大小（token）',
    turnAxis: '主代理輪數',
    stuck: '反覆壓縮，跑不完',
    peak: '上下文最高點',
    vs: '相對 167K 預設',
    cheapest: '目前最省的設定',
    line: '門檻',
    say: (read, rest) => `和 167K 相比，100.8K 的快取讀取${read}，寫入與輸出${rest}。`,
    less: (v) => `少花 ${v}`,
    more: (v) => `多花 ${v}`,
    same: '相同',
    note: '簡化模型：前綴 32K、壓縮後剩 36K、每次摘要寫 6K token、每輪輸出 2.5K token。單價取自論文 Table 41；「重做輪數」是你給的假設，論文沒有直接量測。沒有模擬品質變化，也沒有模型視窗上限。',
    money: (v) => v.toFixed(2) + ' 美元',
  },
  en: {
    model: 'Model prices',
    turns: 'Turns the task needs',
    tool: 'Ordinary tool output per turn',
    rework: 'Turns redone after each compaction',
    log: `Run tests every ${LOG_EVERY} turns, adding a 20K-token log`,
    cap: 'Cap tool output at 2K and save the full text to a file',
    pick: 'Compaction threshold (select a row to see its context curve)',
    never: 'Never',
    comp: (n) => `${n} compaction${n === 1 ? '' : 's'}`,
    calls: (n) => `${n} turns`,
    read: 'Cache read',
    write: 'Cache write',
    out: 'Output (incl. summaries)',
    axis: 'Context size (tokens)',
    turnAxis: 'Main-agent turn',
    stuck: 'Keeps compacting, never finishes',
    peak: 'Peak context',
    vs: 'Versus the 167K default',
    cheapest: 'Cheapest setting now',
    line: 'threshold',
    say: (read, rest) => `Compared with 167K, the 100.8K setting ${read} on cache reads and ${rest} on writes and output.`,
    less: (v) => `saves ${v}`,
    more: (v) => `spends ${v} more`,
    same: 'spends the same',
    note: 'Simplified model: 32K prefix, 36K left after compaction, 6K tokens per summary, 2.5K output tokens per turn. Prices come from Table 41 of the paper. Turns redone is your assumption; the paper does not measure it directly. Quality changes and model window limits are not simulated.',
    money: (v) => '$' + v.toFixed(2),
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function simulate(s, limit, price) {
  let left = s.turns; // useful turns still needed
  let ctx = PREFIX;
  let cached = 0;
  let calls = 0;
  let compactions = 0;
  let peak = 0;
  const cost = { read: 0, write: 0, out: 0 };
  const curve = [];
  while (left > 0 && calls < MAX_CALLS) {
    calls += 1;
    cost.read += (cached * price.read) / 1e6;
    cost.write += ((ctx - cached) * price.write) / 1e6;
    cost.out += (OUT * price.out) / 1e6;
    cached = ctx;
    curve.push(ctx);
    peak = Math.max(peak, ctx);
    left -= 1;
    const log = s.log && calls % LOG_EVERY === 0 ? (s.cap ? CAP : LOG) : 0;
    ctx += OUT + (s.cap ? Math.min(s.tool, CAP) : s.tool) + log;
    if (ctx > limit && left > 0) {
      // The summary call re-reads the cached history, reads the newest chunk and writes the summary.
      cost.read += (cached * price.read) / 1e6;
      cost.write += ((ctx - cached) * price.write) / 1e6;
      cost.out += (SUMMARY * price.out) / 1e6;
      compactions += 1;
      peak = Math.max(peak, ctx);
      curve.push(ctx);
      ctx = AFTER;
      cached = PREFIX; // instructions and tools stay cached; the rewritten history does not
      left += s.rework;
    }
  }
  return { calls, compactions, peak, curve, cost, total: cost.read + cost.write + cost.out, stuck: left > 0 };
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { model: 'opus55', turns: 80, tool: 1500, rework: 3, log: true, cap: false, pick: 1 };

  if (!document.getElementById('dso-lrb-style')) {
    const s = document.createElement('style');
    s.id = 'dso-lrb-style';
    s.textContent = `
      .lrb { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .lrb-field { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 0.82rem; font-weight: 700; color: var(--text-heading); }
      .lrb select { font: inherit; font-weight: 600; padding: 6px 8px; min-height: 36px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); }
      .lrb-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px 18px; }
      .lrb-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .lrb-slider > span { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .lrb-slider b { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .lrb-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .lrb-check { display: flex; gap: 8px; align-items: flex-start; font-size: 0.82rem; line-height: 1.5; color: var(--text-primary); cursor: pointer; }
      .lrb-check input { margin-top: 4px; flex: none; accent-color: var(--accent); }
      .lrb-title { font-size: 0.82rem; font-weight: 700; color: var(--text-heading); }
      .lrb-rows { display: flex; flex-direction: column; gap: 6px; }
      .lrb-pick { display: block; width: 100%; text-align: left; font: inherit; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .lrb-pick[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-bg); }
      .lrb-pick:focus-visible, .lrb input:focus-visible, .lrb select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .lrb-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; font-size: 0.82rem; margin-bottom: 5px; }
      .lrb-head small { font-size: 0.76rem; color: var(--text-secondary); margin-left: 6px; }
      .lrb-head strong { font-family: var(--font-mono); color: var(--text-heading); }
      .lrb-track { display: block; height: 16px; background: var(--bg-subtle); border-radius: 3px; overflow: hidden; }
      .lrb-fill { display: flex; gap: 2px; height: 100%; }
      .lrb-fill i { display: block; height: 100%; min-width: 0; }
      .lrb-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.78rem; color: var(--text-secondary); }
      .lrb-legend i { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
      .lrb-chart svg { display: block; width: 100%; height: auto; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page); }
      .lrb-chart text { font-family: var(--font-sans); font-size: 12px; fill: var(--text-secondary); }
      .lrb-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
      .lrb-stat { padding: 9px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); min-width: 0; }
      .lrb-stat small { display: block; font-size: 0.75rem; color: var(--text-secondary); }
      .lrb-stat b { font-family: var(--font-mono); font-size: 1.1rem; color: var(--text-heading); }
      .lrb p { margin: 0; line-height: 1.6; }
      .lrb-say { font-size: 0.88rem; color: var(--text-primary); }
      .lrb-note { font-size: 0.78rem; color: var(--text-secondary); }
    `;
    document.head.appendChild(s);
  }

  const slider = (k, min, max, step) => `
    <label class="lrb-slider"><span>${esc(t[k])}<b data-v="${k}"></b></span>
      <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" aria-label="${esc(t[k])}"></label>`;
  const label = (i) => (THRESHOLDS[i] === Infinity ? t.never : THRESHOLDS[i] / 1000 + 'K');
  const kilo = (v) => Math.round(v / 1000) + 'K';

  rootEl.innerHTML = `
    <div class="lrb">
      <label class="lrb-field">${esc(t.model)}
        <select data-model>${MODELS.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
      </label>
      <div class="lrb-sliders">
        ${slider('turns', 20, 200, 5)}
        ${slider('tool', 500, 8000, 250)}
        ${slider('rework', 0, 8, 1)}
      </div>
      <label class="lrb-check"><input type="checkbox" data-k="log"><span>${esc(t.log)}</span></label>
      <label class="lrb-check"><input type="checkbox" data-k="cap"><span>${esc(t.cap)}</span></label>
      <div class="lrb-title">${esc(t.pick)}</div>
      <div class="lrb-rows">${THRESHOLDS.map((_, i) => `<button type="button" class="lrb-pick" data-pick="${i}"></button>`).join('')}</div>
      <div class="lrb-legend">
        <span><i style="background:var(--accent)"></i>${esc(t.read)}</span>
        <span><i style="background:var(--gold-bright)"></i>${esc(t.write)}</span>
        <span><i style="background:var(--rose)"></i>${esc(t.out)}</span>
      </div>
      <div class="lrb-chart" data-chart></div>
      <div class="lrb-stats" data-stats aria-live="polite"></div>
      <p class="lrb-say" data-say></p>
      <p class="lrb-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);

  function drawChart(r, limit) {
    const W = Math.max(280, Math.min(760, Math.round($('[data-chart]').clientWidth || 640)));
    const H = 210;
    const m = { l: 48, r: 12, t: 26, b: 34 };
    const finite = limit !== Infinity;
    const yMax = Math.max(r.peak, finite ? limit : 0) * 1.08;
    const raw = yMax / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((x) => x * mag).find((x) => x >= raw);
    const x = (i) => m.l + (r.curve.length < 2 ? 0 : (i / (r.curve.length - 1)) * (W - m.l - m.r));
    const y = (v) => H - m.b - (v / yMax) * (H - m.t - m.b);
    let grid = '';
    for (let v = 0; v <= yMax; v += step) {
      grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--border)"/>
        <text x="${m.l - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${kilo(v)}</text>`;
    }
    const d = r.curve.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    const thr = finite
      ? `<line x1="${m.l}" x2="${W - m.r}" y1="${y(limit).toFixed(1)}" y2="${y(limit).toFixed(1)}" stroke="var(--rose)" stroke-width="1.5" stroke-dasharray="5 4"/>`
      : '';
    $('[data-chart]').innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t.axis)}">
        <text x="${m.l}" y="16">${esc(t.axis)}${finite ? ` · - - ${kilo(limit)} ${esc(t.line)}` : ''}</text>
        ${grid}${thr}
        <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <text x="${m.l}" y="${H - 12}">1</text>
        <text x="${(W + m.l) / 2}" y="${H - 12}" text-anchor="middle">${esc(t.turnAxis)}</text>
        <text x="${W - m.r}" y="${H - 12}" text-anchor="end">${r.calls}</text>
      </svg>`;
  }

  function render() {
    const price = MODELS.find((m) => m.id === state.model);
    rootEl.querySelectorAll('input[type="range"]').forEach((el) => {
      const k = el.dataset.k;
      el.value = state[k];
      $(`[data-v="${k}"]`).textContent = k === 'tool' ? (state.tool / 1000).toFixed(2).replace(/\.?0+$/, '') + 'K' : state[k];
    });
    rootEl.querySelectorAll('input[type="checkbox"]').forEach((el) => { el.checked = state[el.dataset.k]; });

    const res = THRESHOLDS.map((l) => simulate(state, l, price));
    const max = Math.max(...res.filter((r) => !r.stuck).map((r) => r.total));
    rootEl.querySelectorAll('[data-pick]').forEach((b) => {
      const i = Number(b.dataset.pick);
      const r = res[i];
      b.setAttribute('aria-pressed', String(i === state.pick));
      const parts = [['read', 'var(--accent)'], ['write', 'var(--gold-bright)'], ['out', 'var(--rose)']];
      b.innerHTML = `
        <span class="lrb-head"><span><strong>${esc(label(i))}</strong><small>${r.stuck ? esc(t.stuck) : `${esc(t.calls(r.calls))} · ${esc(t.comp(r.compactions))}`}</small></span>
          <strong>${r.stuck ? '—' : t.money(r.total)}</strong></span>
        <span class="lrb-track">${r.stuck ? '' : `<span class="lrb-fill" style="width:${((r.total / max) * 100).toFixed(2)}%">${parts
          .map(([k, c]) => `<i title="${esc(t[k])}: ${t.money(r.cost[k])}" style="background:${c};flex:${(r.cost[k] / r.total).toFixed(4)} 1 0"></i>`)
          .join('')}</span>`}</span>`;
    });

    const cur = res[state.pick];
    drawChart(cur, THRESHOLDS[state.pick]);
    const done = res.map((r, i) => ({ r, i })).filter((v) => !v.r.stuck);
    const best = done.reduce((a, b) => (b.r.total < a.r.total - 0.005 ? b : a), done[done.length - 1]);
    const ratio = cur.stuck || res[2].stuck ? '—' : (cur.total / res[2].total).toFixed(2) + '×';
    $('[data-stats]').innerHTML = `
      <div class="lrb-stat"><small>${esc(t.vs)}</small><b data-ratio>${ratio}</b></div>
      <div class="lrb-stat"><small>${esc(t.peak)}</small><b>${kilo(cur.peak)}</b></div>
      <div class="lrb-stat"><small>${esc(t.cheapest)}</small><b>${esc(label(best.i))}</b></div>`;
    const phrase = (v) => (Math.abs(v) < 0.005 ? t.same : v < 0 ? t.less(t.money(-v)) : t.more(t.money(v)));
    const a = res[1];
    const b = res[2];
    $('[data-say]').textContent =
      a.stuck || b.stuck
        ? ''
        : t.say(phrase(a.cost.read - b.cost.read), phrase(a.cost.write + a.cost.out - b.cost.write - b.cost.out));
  }

  rootEl.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    state[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    render();
  });
  $('[data-model]').addEventListener('change', (e) => { state.model = e.target.value; render(); });
  rootEl.querySelectorAll('[data-pick]').forEach((b) =>
    b.addEventListener('click', () => { state.pick = Number(b.dataset.pick); render(); })
  );
  render();
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 150); });
}
