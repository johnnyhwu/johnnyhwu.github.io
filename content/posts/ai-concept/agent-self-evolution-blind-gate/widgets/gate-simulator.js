/**
 * Six-gate decision simulator.
 * One proposed edit is described by: selection-set size, old / new pass counts, how many tasks flipped from pass
 * to fail (and whether one of them is a must-not-break flow), how many components changed at once, whether the
 * task has a ground truth at all, and whether trajectory evidence backs the edit. Each approach's acceptance rule,
 * as summarised in the article, is reduced to a simple predicate. Illustrative, not the papers' code.
 */

const PRESETS = {
  tie: { n: 20, oldP: 16, newP: 16, reg: 0, crit: false, comps: 1, gt: true, ev: true, tau: 5 },
  win1: { n: 20, oldP: 16, newP: 17, reg: 0, crit: false, comps: 1, gt: true, ev: true, tau: 5 },
  hidden: { n: 20, oldP: 15, newP: 15, reg: 2, crit: true, comps: 1, gt: true, ev: true, tau: 5 },
  bundle: { n: 20, oldP: 15, newP: 18, reg: 0, crit: false, comps: 3, gt: true, ev: true, tau: 5 },
  open: { n: 20, oldP: 15, newP: 15, reg: 0, crit: false, comps: 2, gt: false, ev: false, tau: 5 },
};

const COPY = {
  zh: {
    presets: { tie: '總分持平', win1: '只贏一題', hidden: '持平但關鍵題翻轉', bundle: '一次改三處', open: '沒有標準答案' },
    n: '選擇集題數',
    oldP: '舊版通過題數',
    newP: '新版通過題數',
    reg: '從通過翻成失敗的題數',
    tau: 'EvoOntology 的門檻 τ（自訂）',
    comps: '這次同時改了幾處',
    crit: '翻成失敗的題目裡，有絕對不能錯的流程',
    gt: '任務有標準答案，可以自動打分',
    ev: '有軌跡證據支持這次改動（HARNESS² 用）',
    flips: (lost, won) => `逐題翻轉：${lost} 題 通過→失敗，${won} 題 失敗→通過`,
    delta: (d) => `分數差：${d} 個百分點`,
    noise: (s) => `兩版差距的雜訊約 ±${s} 個百分點`,
    noiseWarn: '差距落在雜訊範圍內，不足以說明真的變好。',
    head: ['做法', '判決', '理由'],
    accept: '收',
    reject: '丟',
    keep: '保留原版',
    na: '無法判定',
    record: '要寫進經驗庫的話',
    rec: {
      confounded: '同時改了多處，元件標 confounded，教訓欄輸出 NO_ENTRY；最多記「這幾項合在一起有效，個別貢獻不明」。',
      helped: '只改一處且有行為對比證據：元件可標 helped，最多寫下一條教訓。',
      none: '證據不足：標 no observed effect，輸出 NO_ENTRY，什麼都不記。',
      rejected: '被拒的改法與分數寫進被拒紀錄回灌給提案者，但不附驗證題內容。',
    },
    why: {
      noScore: '沒有標準答案，無法在驗證題上打分',
      pgYes: '不比舊版差就收，持平也收',
      pgNo: '比舊版差',
      soYes: '在選擇集上嚴格大於舊版',
      soTie: '平手就丟，擋掉沒有幫助的膨脹',
      soNo: '沒有贏過舊版',
      evoYes: (d, t) => `高出 ${d} 個百分點，達到門檻 ${t}`,
      evoNo: (d, t) => `差距 ${d} 個百分點，未達門檻 ${t}`,
      clmYes: '開發集上較好，可留作目前最佳；對外仍要報測試集分數',
      clmNo: '開發集上沒有進步',
      foldCrit: '關鍵流程從通過翻成失敗，單獨就能擋下上線',
      foldNo: '總分退步',
      foldYes: '沒有退步',
      foldWarn: (x) => `沒有退步，但有 ${x} 題翻成失敗，要逐題檢查`,
      hYes: '有軌跡證據才合併',
      hNo: '證據不足，KEEP_BASE 保留原外殼',
    },
    note: '示意：依本文對 6 篇來源閘門規則的歸納，簡化成判斷式，不是各論文的程式碼。τ 的數值論文沒有公開，這裡讓你自己設定。',
    pp: '個百分點',
  },
  en: {
    presets: { tie: 'Flat total', win1: 'Wins by one task', hidden: 'Flat, but a critical flip', bundle: 'Three edits at once', open: 'No ground truth' },
    n: 'Selection-set tasks',
    oldP: 'Old version passes',
    newP: 'New version passes',
    reg: 'Tasks flipped pass → fail',
    tau: 'EvoOntology threshold τ (your choice)',
    comps: 'Components changed at once',
    crit: 'A flipped task is a flow that must never break',
    gt: 'Tasks have a ground truth that can be scored',
    ev: 'Trajectory evidence backs the edit (used by HARNESS²)',
    flips: (lost, won) => `Per-task flips: ${lost} pass → fail, ${won} fail → pass`,
    delta: (d) => `Score difference: ${d} points`,
    noise: (s) => `Noise on the difference between versions: about ±${s} points`,
    noiseWarn: 'The difference sits inside the noise, so it does not show a real improvement.',
    head: ['Approach', 'Verdict', 'Why'],
    accept: 'Accept',
    reject: 'Reject',
    keep: 'Keep base',
    na: 'Can’t judge',
    record: 'What to write into the experience log',
    rec: {
      confounded: 'Several parts changed at once: components are labelled confounded and the lesson is NO_ENTRY. At most, note “these together helped; individual contributions unknown.”',
      helped: 'One change with a behavioural contrast behind it: the component can be labelled helped, with at most one lesson.',
      none: 'Too little evidence: label it no observed effect and output NO_ENTRY; record nothing.',
      rejected: 'The rejected edit and its score go into the rejection log for the proposer, without any validation-task content.',
    },
    why: {
      noScore: 'No ground truth, so nothing to score on validation tasks',
      pgYes: 'Not worse than the old version; ties pass',
      pgNo: 'Worse than the old version',
      soYes: 'Strictly better on the selection set',
      soTie: 'Ties are dropped to block bloat that adds nothing',
      soNo: 'Did not beat the old version',
      evoYes: (d, t) => `Ahead by ${d} points, meets the ${t} threshold`,
      evoNo: (d, t) => `A difference of ${d} points is below the ${t} threshold`,
      clmYes: 'Better on dev, so it becomes the current best; still report the test score',
      clmNo: 'No improvement on dev',
      foldCrit: 'A critical flow flipped to fail, which on its own blocks the release',
      foldNo: 'The total regressed',
      foldYes: 'No regression',
      foldWarn: (x) => `No regression in total, but ${x} task(s) flipped to fail; check them one by one`,
      hYes: 'Trajectory evidence backs it, so merge',
      hNo: 'Too little evidence: KEEP_BASE keeps the original harness',
    },
    note: 'Illustrative: each source’s acceptance rule, as summarised in this post, reduced to a simple predicate. Not the papers’ code. The papers do not publish τ, so you set it here.',
    pp: 'points',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  let preset = 'tie';
  let st = { ...PRESETS.tie };

  const styleId = 'dso-gsim-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .gsim-wrap { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .gsim-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
      .gsim-tab { flex: 1 1 130px; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-page); color: var(--text-secondary); font: inherit; font-size: 0.78rem; font-weight: 700; cursor: pointer; }
      .gsim-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
      .gsim-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 18px; }
      .gsim-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .gsim-slider-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.78rem; font-weight: 700; color: var(--text-heading); }
      .gsim-slider-head span:last-child { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .gsim-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .gsim-checks { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 6px 18px; }
      .gsim-check { display: flex; gap: 8px; align-items: flex-start; font-size: 0.8rem; color: var(--text-primary); cursor: pointer; line-height: 1.45; }
      .gsim-check input { accent-color: var(--accent); margin-top: 3px; flex: none; }
      .gsim-stats { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.78rem; color: var(--text-secondary); font-family: var(--font-mono); }
      .gsim-warn { margin: 0; font-size: 0.8rem; color: var(--amber); font-weight: 700; }
      .gsim-table { display: grid; grid-template-columns: minmax(96px, auto) auto minmax(0, 1fr); border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; font-size: 0.82rem; }
      .gsim-table > div { padding: 7px 10px; border-top: 1px solid var(--border); color: var(--text-primary); min-width: 0; overflow-wrap: anywhere; line-height: 1.45; }
      .gsim-table > .h { border-top: none; background: var(--bg-page); font-weight: 700; font-size: 0.74rem; color: var(--text-muted); }
      .gsim-table .name { font-weight: 700; color: var(--text-heading); }
      .gsim-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.74rem; font-weight: 800; white-space: nowrap; border: 1px solid var(--border); }
      .gsim-badge.ok { color: var(--emerald); background: var(--emerald-bg); border-color: var(--emerald-border); }
      .gsim-badge.no { color: var(--amber); background: var(--amber-bg); border-color: var(--amber-border); }
      .gsim-badge.na { color: var(--text-muted); background: var(--bg-page); }
      .gsim-rec { margin: 0; padding: 9px 12px; border-radius: var(--radius-sm); border: 1px solid var(--accent-border); background: var(--bg-page); font-size: 0.83rem; line-height: 1.55; color: var(--text-primary); }
      .gsim-rec b { color: var(--accent); }
      .gsim-note { margin: 0; font-size: 0.74rem; line-height: 1.5; color: var(--text-muted); }
      @media (max-width: 520px) {
        .gsim-table { grid-template-columns: auto minmax(0, 1fr); }
        .gsim-table > .why { grid-column: 1 / -1; border-top: none; padding-top: 0; color: var(--text-secondary); }
        .gsim-table > .h.why { display: none; }
      }
    `;
    document.head.appendChild(s);
  }

  function clamp() {
    st.oldP = Math.min(st.oldP, st.n);
    st.newP = Math.min(st.newP, st.n);
    const lo = Math.max(0, st.oldP - st.newP);
    const hi = Math.min(st.oldP, st.n - st.newP);
    st.reg = Math.max(lo, Math.min(hi, st.reg));
  }

  function decide() {
    const d = ((st.newP - st.oldP) / st.n) * 100;
    const ds = (Math.round(d * 10) / 10).toString();
    const tau = `${st.tau} ${t.pp}`;
    const W = t.why;
    const rows = [];
    const na = (name) => rows.push([name, 'na', W.noScore]);
    if (!st.gt) {
      ['PG', 'SkillOpt', 'EvoOntology', 'CLM', 'Subagent Fold'].forEach(na);
    } else {
      rows.push(['PG', st.newP >= st.oldP ? 'ok' : 'no', st.newP >= st.oldP ? W.pgYes : W.pgNo]);
      rows.push(['SkillOpt', st.newP > st.oldP ? 'ok' : 'no', st.newP > st.oldP ? W.soYes : st.newP === st.oldP ? W.soTie : W.soNo]);
      rows.push(['EvoOntology', d >= st.tau && d > 0 ? 'ok' : 'no', d >= st.tau && d > 0 ? W.evoYes(ds, tau) : W.evoNo(ds, tau)]);
      rows.push(['CLM', st.newP > st.oldP ? 'ok' : 'no', st.newP > st.oldP ? W.clmYes : W.clmNo]);
      if (st.crit && st.reg > 0) rows.push(['Subagent Fold', 'no', W.foldCrit]);
      else if (st.newP < st.oldP) rows.push(['Subagent Fold', 'no', W.foldNo]);
      else rows.push(['Subagent Fold', 'ok', st.reg > 0 ? W.foldWarn(st.reg) : W.foldYes]);
    }
    rows.push(['HARNESS²', st.ev ? 'ok' : 'keep', st.ev ? W.hYes : W.hNo]);
    return { rows, d, ds };
  }

  function dynamic() {
    clamp();
    const { rows, d, ds } = decide();
    const p = st.oldP / st.n;
    const noise = Math.sqrt((2 * Math.max(p * (1 - p), 0.01)) / st.n) * 100;
    const won = st.newP - st.oldP + st.reg;
    const label = { ok: t.accept, no: t.reject, keep: t.keep, na: t.na };
    const cls = { ok: 'ok', no: 'no', keep: 'no', na: 'na' };
    let rec;
    if (st.comps > 1) rec = t.rec.confounded;
    else if (st.ev && (!st.gt || st.newP >= st.oldP)) rec = t.rec.helped;
    else rec = t.rec.none;
    const anyReject = rows.some((r) => r[1] === 'no');
    return `
      <div class="gsim-stats">
        ${st.gt ? `<span>${t.delta(ds)}</span><span>${t.flips(st.reg, won)}</span><span>${t.noise(noise.toFixed(1))}</span>` : ''}
      </div>
      ${st.gt && Math.abs(d) < noise && d !== 0 ? `<p class="gsim-warn">${t.noiseWarn}</p>` : ''}
      <div class="gsim-table" role="table">
        <div class="h" role="columnheader">${t.head[0]}</div><div class="h" role="columnheader">${t.head[1]}</div><div class="h why" role="columnheader">${t.head[2]}</div>
        ${rows
          .map(
            ([name, v, why]) =>
              `<div class="name">${esc(name)}</div><div><span class="gsim-badge ${cls[v]}">${label[v]}</span></div><div class="why">${esc(why)}</div>`
          )
          .join('')}
      </div>
      <p class="gsim-rec"><b>${t.record}</b><br>${esc(rec)}${anyReject ? '<br>' + esc(t.rec.rejected) : ''}</p>`;
  }

  function slider(key, label, min, max) {
    return `<label class="gsim-slider">
      <span class="gsim-slider-head"><span>${label}</span><span data-val="${key}">${st[key]}${key === 'tau' ? ' ' + t.pp : ''}</span></span>
      <input type="range" min="${min}" max="${max}" step="1" value="${st[key]}" data-key="${key}" aria-label="${label}">
    </label>`;
  }

  function check(key, label) {
    return `<label class="gsim-check"><input type="checkbox" data-check="${key}"${st[key] ? ' checked' : ''}><span>${label}</span></label>`;
  }

  function render() {
    clamp();
    rootEl.innerHTML = `
      <div class="gsim-wrap">
        <div class="gsim-tabs" role="tablist">
          ${Object.keys(t.presets)
            .map((k) => `<button type="button" class="gsim-tab${k === preset ? ' active' : ''}" data-preset="${k}" role="tab" aria-selected="${k === preset}">${t.presets[k]}</button>`)
            .join('')}
        </div>
        <div class="gsim-sliders">
          ${slider('n', t.n, 10, 200)}
          ${slider('oldP', t.oldP, 0, st.n)}
          ${slider('newP', t.newP, 0, st.n)}
          ${slider('reg', t.reg, 0, st.n)}
          ${slider('comps', t.comps, 1, 3)}
          ${slider('tau', t.tau, 0, 10)}
        </div>
        <div class="gsim-checks">
          ${check('gt', t.gt)}
          ${check('ev', t.ev)}
          ${check('crit', t.crit)}
        </div>
        <div class="gsim-dyn" aria-live="polite" style="display:flex;flex-direction:column;gap:12px">${dynamic()}</div>
        <p class="gsim-note">${t.note}</p>
      </div>`;

    rootEl.querySelectorAll('[data-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        preset = b.dataset.preset;
        st = { ...PRESETS[preset] };
        render();
      })
    );
    const clearPreset = () => {
      if (!preset) return;
      preset = '';
      rootEl.querySelectorAll('[data-preset]').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
    };
    const syncInputs = () => {
      rootEl.querySelectorAll('input[data-key]').forEach((inp) => {
        const k = inp.dataset.key;
        if (k === 'oldP' || k === 'newP' || k === 'reg') inp.max = String(st.n);
        inp.value = String(st[k]);
        rootEl.querySelector(`[data-val="${k}"]`).textContent = st[k] + (k === 'tau' ? ' ' + t.pp : '');
      });
    };
    rootEl.querySelectorAll('input[data-key]').forEach((inp) =>
      inp.addEventListener('input', (e) => {
        st[e.target.dataset.key] = parseInt(e.target.value, 10);
        clearPreset();
        const html = dynamic();
        syncInputs();
        rootEl.querySelector('.gsim-dyn').innerHTML = html;
      })
    );
    rootEl.querySelectorAll('input[data-check]').forEach((inp) =>
      inp.addEventListener('change', (e) => {
        st[e.target.dataset.check] = e.target.checked;
        clearPreset();
        rootEl.querySelector('.gsim-dyn').innerHTML = dynamic();
      })
    );
  }

  render();
}
