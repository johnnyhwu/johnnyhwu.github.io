/**
 * ActiveSaddler widget 1: arm prioritizer playground.
 * Follows §4 of arXiv:2610.00906: each arm gets four LLM-estimated axes in [0, 1]
 * (severity s, fixability f, breadth b, side-effect risk e), phi = (s + f + b + (1 - e)) / 4,
 * and the target arm is sampled with softmax(phi / tau), tau_sel = 0.15 by default.
 * The four preset arms and their axis values are illustrative; the paper publishes no per-axis scores.
 * "34 pulls" mirrors the number of arm selections the paper counts on GAIA2 up to iteration 51.
 */

const AXES = ['s', 'f', 'b', 'e'];
const PULLS = 34;

const PRESETS = [
  { id: 'A', s: 0.8, f: 0.7, b: 0.8, e: 0.2 },
  { id: 'B', s: 0.1, f: 0.3, b: 0.4, e: 0.3 },
  { id: 'C', s: 0.9, f: 0.2, b: 0.5, e: 0.5 },
  { id: 'D', s: 0.8, f: 0.8, b: 0.5, e: 0.3 },
];

const COPY = {
  zh: {
    arms: {
      A: '反覆出現、還沒下過補丁（像 P8）',
      B: '剛修好、複檢也通過（像 P3）',
      C: '嚴重但沒有軌跡、難診斷的逾時',
      D: '剛冒出來、有完整軌跡的新臂',
    },
    axes: { s: '嚴重度 s', f: '可修復性 f', b: '泛化廣度 b', e: '副作用風險 e' },
    temp: 'Softmax 溫度 τ',
    greedy: '貪婪（永遠挑最高分）',
    sample: `抽 ${PULLS} 次`,
    reset: '重設',
    phi: 'φ',
    prob: '抽中機率',
    expect: (n) => `預期 ${n} 次`,
    got: (n) => `實抽 ${n} 次`,
    chart: '各臂的抽中機率',
    summary: (top, ratio, low) =>
      `最高分臂拿到 ${top}% 的機率；最高與最低機率相差 ${ratio} 倍；最冷門的臂每 ${PULLS} 次 PULL 預期仍會被抽中約 ${low} 次。`,
    greedySummary: `貪婪模式：最高分的臂拿走 100% 的 PULL，其他臂（包括剛修好、可能被後續補丁改壞的臂）永遠不會被複檢。`,
    drawn: (k) => `這 ${PULLS} 次 PULL 一共抽到 ${k} 個不同的臂。`,
    note: '四個臂與各軸數值是本文為說明設計的假設，論文沒有公布任何臂的分項分數；公式與預設溫度 0.15 依論文設定。',
  },
  en: {
    arms: {
      A: 'Recurring, never patched (like P8)',
      B: 'Just fixed, recheck passed (like P3)',
      C: 'Severe timeout with no trace, hard to diagnose',
      D: 'Brand-new arm with complete traces',
    },
    axes: { s: 'Severity s', f: 'Fixability f', b: 'Breadth b', e: 'Side-effect risk e' },
    temp: 'Softmax temperature τ',
    greedy: 'Greedy (always the top score)',
    sample: `Sample ${PULLS} pulls`,
    reset: 'Reset',
    phi: 'φ',
    prob: 'Pull probability',
    expect: (n) => `expected ${n}`,
    got: (n) => `drawn ${n}`,
    chart: 'Pull probability per arm',
    summary: (top, ratio, low) =>
      `The top arm gets ${top}% of the probability; highest and lowest differ by ${ratio}×; even the least likely arm is expected about ${low} times in ${PULLS} PULLs.`,
    greedySummary: 'Greedy: the top arm takes 100% of PULLs, and every other arm (including a just-fixed arm that a later patch might break) is never rechecked.',
    drawn: (k) => `These ${PULLS} PULLs drew ${k} distinct arms.`,
    note: 'The four arms and their axis values are illustrative assumptions; the paper publishes no per-axis scores for any arm. The formula and the default temperature of 0.15 follow the paper.',
  },
};

export function phi(a) {
  return (a.s + a.f + a.b + (1 - a.e)) / 4;
}

export function softmax(scores, tau, greedy) {
  if (greedy) {
    const m = Math.max(...scores);
    const idx = scores.indexOf(m);
    return scores.map((_, i) => (i === idx ? 1 : 0));
  }
  const m = Math.max(...scores);
  const ex = scores.map((x) => Math.exp((x - m) / tau));
  const z = ex.reduce((p, c) => p + c, 0);
  return ex.map((x) => x / z);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const fresh = () => PRESETS.map((a) => ({ ...a }));
  const state = { arms: fresh(), tau: 0.15, greedy: false, counts: null };

  if (!document.getElementById('dso-aps-style')) {
    const s = document.createElement('style');
    s.id = 'dso-aps-style';
    s.textContent = `
      .aps { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .aps-arms { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; }
      .aps-sliders { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; }
      .aps-arm { border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .aps-arm-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
      .aps-arm-name { font-size: 0.82rem; font-weight: 700; color: var(--text-heading); line-height: 1.35; }
      .aps-arm-name b { color: var(--accent); margin-right: 4px; font-family: var(--font-mono); }
      .aps-phi { font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-secondary); white-space: nowrap; }
      .aps-slider { display: grid; grid-template-columns: minmax(0, 1fr) 2.6em; align-items: center; gap: 2px 8px; font-size: 0.74rem; color: var(--text-secondary); }
      .aps-slider span { grid-column: 1 / -1; display: flex; justify-content: space-between; gap: 4px; }
      .aps-slider b { font-family: var(--font-mono); color: var(--text-heading); font-weight: 700; }
      .aps-slider input { grid-column: 1 / -1; width: 100%; accent-color: var(--accent); cursor: pointer; margin: 0; }
      .aps-controls { display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center; }
      .aps-temp { display: flex; flex-direction: column; gap: 4px; flex: 1 1 220px; min-width: 0; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .aps-temp > span { display: flex; justify-content: space-between; }
      .aps-temp b { font-family: var(--font-mono); color: var(--accent); }
      .aps-temp input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .aps-btn { font: inherit; font-size: 0.8rem; font-weight: 600; min-height: 34px; padding: 5px 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .aps-btn[aria-pressed="true"], .aps-btn.primary { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .aps-btn:focus-visible, .aps input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .aps-bars { display: flex; flex-direction: column; gap: 8px; }
      .aps-bar { display: grid; grid-template-columns: 1.6em minmax(0, 1fr) auto; gap: 8px; align-items: center; font-size: 0.78rem; }
      .aps-bar > b { font-family: var(--font-mono); color: var(--accent); }
      .aps-track { position: relative; height: 18px; background: var(--bg-subtle); border-radius: 4px; overflow: hidden; }
      .aps-fill { position: absolute; inset: 0 auto 0 0; background: var(--accent); opacity: 0.75; border-radius: 4px; transition: width 0.25s ease; }
      .aps-got { position: absolute; inset: auto auto 0 0; height: 4px; background: var(--amber); border-radius: 2px; transition: width 0.25s ease; }
      .aps-val { font-family: var(--font-mono); color: var(--text-primary); white-space: nowrap; text-align: right; }
      .aps-val small { color: var(--text-secondary); margin-left: 6px; }
      .aps-desc { font-size: 0.86rem; line-height: 1.6; margin: 0; color: var(--text-primary); }
      .aps-note { font-size: 0.76rem; line-height: 1.6; color: var(--text-secondary); margin: 0; }
      @media (max-width: 480px) { .aps-val small { display: block; margin-left: 0; } }
    `;
    document.head.appendChild(s);
  }

  const armCard = (a, i) => `
    <div class="aps-arm">
      <div class="aps-arm-head">
        <div class="aps-arm-name"><b>${a.id}</b>${esc(t.arms[a.id])}</div>
        <div class="aps-phi" data-phi="${i}"></div>
      </div>
      <div class="aps-sliders">${AXES.map((k) => `
        <label class="aps-slider"><span>${esc(t.axes[k])}<b data-val="${i}-${k}"></b></span>
          <input type="range" min="0" max="1" step="0.05" data-arm="${i}" data-axis="${k}" aria-label="${esc(a.id + ' ' + t.axes[k])}">
        </label>`).join('')}</div>
    </div>`;

  rootEl.innerHTML = `
    <div class="aps">
      <div class="aps-arms">${state.arms.map(armCard).join('')}</div>
      <div class="aps-controls">
        <label class="aps-temp"><span>${esc(t.temp)}<b data-tau></b></span>
          <input type="range" min="0.05" max="1" step="0.05" data-tau-input aria-label="${esc(t.temp)}">
        </label>
        <button type="button" class="aps-btn" data-greedy aria-pressed="false">${esc(t.greedy)}</button>
        <button type="button" class="aps-btn primary" data-sample>${esc(t.sample)}</button>
        <button type="button" class="aps-btn" data-reset>${esc(t.reset)}</button>
      </div>
      <div class="aps-bars" role="img" aria-label="${esc(t.chart)}" data-bars></div>
      <p class="aps-desc" data-desc aria-live="polite"></p>
      <p class="aps-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);

  function render() {
    const scores = state.arms.map(phi);
    const q = softmax(scores, state.tau, state.greedy);
    state.arms.forEach((a, i) => {
      $(`[data-phi="${i}"]`).textContent = `${t.phi} = ${scores[i].toFixed(2)}`;
      AXES.forEach((k) => {
        $(`[data-val="${i}-${k}"]`).textContent = a[k].toFixed(2);
        const el = rootEl.querySelector(`input[data-arm="${i}"][data-axis="${k}"]`);
        if (Number(el.value) !== a[k]) el.value = a[k];
      });
    });
    $('[data-tau]').textContent = state.greedy ? '→ 0' : state.tau.toFixed(2);
    $('[data-tau-input]').value = state.tau;
    $('[data-tau-input]').disabled = state.greedy;
    $('[data-greedy]').setAttribute('aria-pressed', String(state.greedy));

    $('[data-bars]').innerHTML = state.arms.map((a, i) => {
      const pct = q[i] * 100;
      const got = state.counts ? state.counts[i] : null;
      return `<div class="aps-bar"><b>${a.id}</b>
        <div class="aps-track"><div class="aps-fill" style="width:${pct.toFixed(1)}%"></div>${got !== null ? `<div class="aps-got" style="width:${((got / PULLS) * 100).toFixed(1)}%"></div>` : ''}</div>
        <span class="aps-val">${pct.toFixed(1)}%<small>${esc(got !== null ? t.got(got) : t.expect((q[i] * PULLS).toFixed(1)))}</small></span></div>`;
    }).join('');

    let desc;
    if (state.greedy) desc = t.greedySummary;
    else {
      const max = Math.max(...q), min = Math.min(...q);
      desc = t.summary((max * 100).toFixed(1), min > 0 ? (max / min).toFixed(max / min >= 100 ? 0 : 1) : '∞', (min * PULLS).toFixed(2));
    }
    if (state.counts) desc += ' ' + t.drawn(state.counts.filter((c) => c > 0).length);
    $('[data-desc]').textContent = desc;
  }

  function sample() {
    const q = softmax(state.arms.map(phi), state.tau, state.greedy);
    const counts = q.map(() => 0);
    for (let n = 0; n < PULLS; n++) {
      let r = Math.random(), i = 0;
      while (i < q.length - 1 && r >= q[i]) { r -= q[i]; i++; }
      counts[i]++;
    }
    state.counts = counts;
    render();
  }

  rootEl.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.axis) {
      state.arms[Number(el.dataset.arm)][el.dataset.axis] = Number(el.value);
      state.counts = null;
    } else if (el.hasAttribute('data-tau-input')) {
      state.tau = Number(el.value);
      state.counts = null;
    } else return;
    render();
  });
  rootEl.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-greedy')) { state.greedy = !state.greedy; state.counts = null; render(); }
    else if (b.hasAttribute('data-sample')) sample();
    else if (b.hasAttribute('data-reset')) { state.arms = fresh(); state.tau = 0.15; state.greedy = false; state.counts = null; render(); }
  });
  render();
}
