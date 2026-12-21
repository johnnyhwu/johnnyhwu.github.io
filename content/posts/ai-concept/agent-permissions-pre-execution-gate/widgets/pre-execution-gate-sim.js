/**
 * Agent permissions widget 2: pre-execution gate simulator (JevAct-style).
 * Trigger routing: replies and reads run unchecked; write calls go to the write gate (calculator + Kev,
 * "no" only when P(yes) <= threshold, default 0.05, retry budget 2); give-up / hand-off goes to the
 * hand-off check (a step is "not done" when relevance >= 0.5 and P(handled) <= 0.5, retry budget 1).
 * Once a budget is spent the next proposal of that kind runs unchecked. Rules follow the JevAct explainer;
 * the single question per gate and all probabilities are illustrative simplifications.
 */

const KINDS = ['reply', 'read', 'write', 'handoff'];
const BUDGET = { write: 2, handoff: 1 };
const RELEVANCE = 0.7;

const COPY = {
  zh: {
    kind: '提出的動作',
    kinds: { reply: '一般回覆', read: '查詢訂位', write: '取消訂位（寫入）', handoff: '轉接真人（放棄）' },
    pyes: 'Kev 對「使用者有沒有明確確認取消？」的 P(是)',
    thr: '寫入閘門門檻',
    calc: '計算機回報違規（例如訂票已超過 24 小時）',
    handled: 'Kev 對「是否問過使用者在不在國外？」的 P(已處理)',
    rel: (r) => `這一步和「無法上網」相關，相關度固定為 ${r}`,
    submit: '送出提案',
    reset: '重來',
    budget: (k, left, all) => `${k}修正預算：剩 ${left} / ${all}`,
    wname: '寫入閘門',
    hname: '轉接檢查',
    stages: ['提案', '觸發分流', '閘門檢查', '結果'],
    out: {
      direct: '不檢查，直接執行',
      directWhy: '一般回覆與查詢不屬於難挽回的動作，閘門不攔。',
      pass: '通過，執行動作',
      block: '擋下，附回饋退回重提',
      unchecked: '預算已用完：不再檢查，直接執行',
      uncheckedWhy: '這就是為什麼絕對不能違反的規則，仍要寫進 tool 程式碼。',
    },
    whyWrite: (p, thr, calc) =>
      calc
        ? '計算機回報違規，不論 Kev 怎麼判，一律擋下。'
        : p <= thr
          ? `P(是) = ${p.toFixed(2)} ≤ ${thr}，Kev 夠有把握認為「沒確認」，判為否。`
          : `P(是) = ${p.toFixed(2)} > ${thr}，Kev 沒有足夠把握說「沒確認」，偏向放行。`,
    fbWrite: (second) =>
      second
        ? '回饋：已經第二次被擋，請回覆使用者，不要再呼叫這個工具。'
        : '回饋：列出沒過的題目，建議修正呼叫、向使用者補問，或說明為何無法辦理。',
    whyHand: (h) =>
      h <= 0.5
        ? `相關度 ${RELEVANCE} ≥ 0.5 且 P(已處理) = ${h.toFixed(2)} ≤ 0.5，這一步算未完成。`
        : `P(已處理) = ${h.toFixed(2)} > 0.5，這一步算已處理。`,
    fbHand: '回饋：還沒完成的步驟是「詢問使用者是否在國外」。',
    log: '提案紀錄',
    empty: '還沒送出任何提案。',
    note: '簡化示意：每道閘門只放一題，機率由你決定。實際的 write gate 每個工具有 12–20 題，並由程式計算機與審核表共同判決。',
  },
  en: {
    kind: 'Proposed action',
    kinds: { reply: 'Plain reply', read: 'Look up booking', write: 'Cancel booking (write)', handoff: 'Hand off to a human (give up)' },
    pyes: 'Kev’s P(yes) for “did the user explicitly confirm the cancellation?”',
    thr: 'Write gate threshold',
    calc: 'Calculator reports a violation (e.g. booked more than 24 hours ago)',
    handled: 'Kev’s P(handled) for “was the user asked whether they are abroad?”',
    rel: (r) => `This step matters for “no internet”; relevance is fixed at ${r}`,
    submit: 'Submit proposal',
    reset: 'Reset',
    budget: (k, left, all) => `${k} retry budget: ${left} of ${all} left`,
    wname: 'Write gate',
    hname: 'Hand-off check',
    stages: ['Proposal', 'Trigger routing', 'Gate check', 'Outcome'],
    out: {
      direct: 'No check, runs directly',
      directWhy: 'Plain replies and lookups are not hard-to-undo actions, so the gate lets them through.',
      pass: 'Passes, the action runs',
      block: 'Blocked and sent back with feedback',
      unchecked: 'Budget spent: no more checks, the action runs',
      uncheckedWhy: 'This is why rules that must never be broken still belong in tool code.',
    },
    whyWrite: (p, thr, calc) =>
      calc
        ? 'The calculator reports a violation, so the call is blocked whatever Kev says.'
        : p <= thr
          ? `P(yes) = ${p.toFixed(2)} ≤ ${thr}: Kev is sure enough that the user did not confirm, so the answer is no.`
          : `P(yes) = ${p.toFixed(2)} > ${thr}: Kev is not sure enough to say “not confirmed”, so the gate leans toward passing.`,
    fbWrite: (second) =>
      second
        ? 'Feedback: blocked a second time; reply to the user and stop calling this tool.'
        : 'Feedback: lists the failed questions and suggests fixing the call, asking the user, or explaining why it cannot be done.',
    whyHand: (h) =>
      h <= 0.5
        ? `Relevance ${RELEVANCE} ≥ 0.5 and P(handled) = ${h.toFixed(2)} ≤ 0.5, so the step is not done.`
        : `P(handled) = ${h.toFixed(2)} > 0.5, so the step counts as handled.`,
    fbHand: 'Feedback: the step not yet done is “ask whether the user is abroad”.',
    log: 'Proposal log',
    empty: 'No proposals yet.',
    note: 'Simplified: one question per gate, with probabilities you choose. The real write gate has 12–20 questions per tool and combines a code calculator with a Boolean checklist.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Pure decision for one proposal. used = { write, handoff } blocks already spent. */
export function decide(kind, s, used) {
  if (kind === 'reply' || kind === 'read') return { route: 'direct', verdict: 'direct' };
  const gate = kind === 'write' ? 'write' : 'handoff';
  if (used[gate] >= BUDGET[gate]) return { route: gate, verdict: 'unchecked' };
  const block = gate === 'write' ? s.calc || s.pyes <= s.thr : RELEVANCE >= 0.5 && s.handled <= 0.5;
  return { route: gate, verdict: block ? 'block' : 'pass', nth: used[gate] + 1 };
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { kind: 'write', pyes: 0.2, thr: 0.05, calc: false, handled: 0.1, used: { write: 0, handoff: 0 }, log: [], last: null };

  if (!document.getElementById('dso-pgs-style')) {
    const s = document.createElement('style');
    s.id = 'dso-pgs-style';
    s.textContent = `
      .pgs { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .pgs-label { font-size: 0.8rem; font-weight: 700; color: var(--text-heading); margin-bottom: 6px; }
      .pgs-kinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
      .pgs-btn { font: inherit; font-size: 0.82rem; font-weight: 600; min-height: 38px; padding: 6px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .pgs-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .pgs-btn:focus-visible, .pgs input:focus-visible, .pgs-act:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .pgs-panel { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-subtle); }
      .pgs-panel[hidden] { display: none; }
      .pgs-slider { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .pgs-slider > span { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); line-height: 1.45; }
      .pgs-slider b { font-family: var(--font-mono); color: var(--accent); white-space: nowrap; }
      .pgs-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .pgs-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); }
      .pgs-check { display: flex; gap: 8px; align-items: flex-start; font-size: 0.82rem; line-height: 1.5; color: var(--text-primary); cursor: pointer; }
      .pgs-check input { margin-top: 4px; flex: none; accent-color: var(--accent); }
      .pgs-sub { font-size: 0.78rem; color: var(--text-secondary); margin: 0; }
      .pgs-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .pgs-act { font: inherit; font-size: 0.86rem; font-weight: 700; min-height: 40px; padding: 8px 16px; border-radius: var(--radius-sm); border: 1px solid var(--accent); background: var(--accent); color: var(--text-on-accent); cursor: pointer; }
      .pgs-act.ghost { background: var(--bg-surface); color: var(--text-secondary); border-color: var(--border-strong); }
      .pgs-budget { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.78rem; color: var(--text-secondary); font-family: var(--font-mono); }
      .pgs-stages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
      .pgs-stage { padding: 8px 6px; text-align: center; font-size: 0.76rem; font-weight: 700; line-height: 1.35; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-muted); transition: all 0.2s ease; }
      .pgs-stage small { display: block; font-weight: 600; color: inherit; margin-top: 2px; }
      .pgs-stage[data-on="1"] { color: var(--accent); border-color: var(--accent-border); background: var(--accent-bg); }
      .pgs-stage[data-on="skip"] { opacity: 0.45; }
      .pgs-out { padding: 12px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border); font-size: 0.88rem; line-height: 1.6; color: var(--text-primary); }
      .pgs-out strong { display: block; font-size: 0.95rem; margin-bottom: 2px; }
      .pgs-out p { margin: 4px 0 0; }
      .pgs-out[data-tone="ok"] { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .pgs-out[data-tone="ok"] strong { color: var(--emerald); }
      .pgs-out[data-tone="block"] { border-color: var(--amber-border); background: var(--amber-bg); }
      .pgs-out[data-tone="block"] strong { color: var(--amber); }
      .pgs-out[data-tone="risk"] { border-color: var(--rose-border); background: var(--rose-bg); }
      .pgs-out[data-tone="risk"] strong { color: var(--rose); }
      .pgs-log { margin: 0; padding-left: 1.3em; font-size: 0.8rem; line-height: 1.6; color: var(--text-secondary); }
      .pgs-note { margin: 0; font-size: 0.78rem; line-height: 1.55; color: var(--text-secondary); }
      @media (max-width: 480px) { .pgs-stages { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (prefers-reduced-motion: reduce) { .pgs-stage { transition: none; } }
    `;
    document.head.appendChild(s);
  }

  rootEl.innerHTML = `
    <div class="pgs">
      <div>
        <div class="pgs-label">${esc(t.kind)}</div>
        <div class="pgs-kinds" role="group" aria-label="${esc(t.kind)}">
          ${KINDS.map((k) => `<button type="button" class="pgs-btn" data-kind="${k}">${esc(t.kinds[k])}</button>`).join('')}
        </div>
      </div>
      <div class="pgs-panel" data-panel="write">
        <label class="pgs-slider"><span>${esc(t.pyes)}<b data-v="pyes"></b></span>
          <input type="range" data-k="pyes" min="0" max="1" step="0.01" aria-label="${esc(t.pyes)}"></label>
        <div class="pgs-row" role="group" aria-label="${esc(t.thr)}">${esc(t.thr)}
          <button type="button" class="pgs-btn" data-thr="0.05">0.05</button>
          <button type="button" class="pgs-btn" data-thr="0.5">0.5</button>
        </div>
        <label class="pgs-check"><input type="checkbox" data-k="calc"><span>${esc(t.calc)}</span></label>
      </div>
      <div class="pgs-panel" data-panel="handoff">
        <label class="pgs-slider"><span>${esc(t.handled)}<b data-v="handled"></b></span>
          <input type="range" data-k="handled" min="0" max="1" step="0.01" aria-label="${esc(t.handled)}"></label>
        <p class="pgs-sub">${esc(t.rel(RELEVANCE))}</p>
      </div>
      <div class="pgs-actions">
        <button type="button" class="pgs-act" data-submit>${esc(t.submit)}</button>
        <button type="button" class="pgs-act ghost" data-reset>${esc(t.reset)}</button>
        <div class="pgs-budget" data-budget></div>
      </div>
      <div class="pgs-stages" data-stages>${t.stages.map((n, i) => `<div class="pgs-stage" data-stage="${i}">${esc(n)}<small data-sv="${i}">·</small></div>`).join('')}</div>
      <div class="pgs-out" data-out aria-live="polite"></div>
      <div>
        <div class="pgs-label">${esc(t.log)}</div>
        <ol class="pgs-log" data-log></ol>
      </div>
      <p class="pgs-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);

  function outcome(r, s) {
    if (r.verdict === 'direct') return { tone: 'ok', head: t.out.direct, body: [t.out.directWhy] };
    if (r.verdict === 'unchecked') return { tone: 'risk', head: t.out.unchecked, body: [t.out.uncheckedWhy] };
    const why = r.route === 'write' ? t.whyWrite(s.pyes, s.thr, s.calc) : t.whyHand(s.handled);
    if (r.verdict === 'pass') return { tone: 'ok', head: t.out.pass, body: [why] };
    const fb = r.route === 'write' ? t.fbWrite(r.nth >= 2) : t.fbHand;
    return { tone: 'block', head: t.out.block, body: [why, fb] };
  }

  function render() {
    rootEl.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === state.kind)));
    rootEl.querySelectorAll('[data-thr]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.thr) === state.thr)));
    $('[data-panel="write"]').hidden = state.kind !== 'write';
    $('[data-panel="handoff"]').hidden = state.kind !== 'handoff';
    rootEl.querySelectorAll('input[type="range"]').forEach((el) => {
      el.value = state[el.dataset.k];
      $(`[data-v="${el.dataset.k}"]`).textContent = Number(state[el.dataset.k]).toFixed(2);
    });
    $('input[data-k="calc"]').checked = state.calc;
    $('[data-budget]').innerHTML = [['write', t.wname], ['handoff', t.hname]]
      .map(([g, n]) => `<span>${esc(t.budget(n, BUDGET[g] - Math.min(BUDGET[g], state.used[g]), BUDGET[g]))}</span>`)
      .join('');

    const last = state.last;
    const sv = ['·', '·', '·', '·'];
    const on = ['', '', '', ''];
    if (last) {
      sv[0] = t.kinds[last.kind];
      sv[1] = last.r.route === 'direct' ? t.out.direct : last.r.route === 'write' ? t.wname : t.hname;
      sv[2] = last.r.verdict === 'direct' || last.r.verdict === 'unchecked' ? '—' : last.r.verdict === 'pass' ? '✓' : '↩';
      sv[3] = last.o.head;
      on.fill('1');
      if (sv[2] === '—') on[2] = 'skip';
    }
    sv.forEach((v, i) => {
      $(`[data-sv="${i}"]`).textContent = v;
      $(`[data-stage="${i}"]`).dataset.on = on[i];
    });

    const out = $('[data-out]');
    if (last) {
      out.dataset.tone = last.o.tone;
      out.innerHTML = `<strong>${esc(last.o.head)}</strong>${last.o.body.map((b) => `<p>${esc(b)}</p>`).join('')}`;
    } else {
      out.dataset.tone = '';
      out.textContent = t.empty;
    }
    $('[data-log]').innerHTML = state.log.map((l) => `<li>${esc(l)}</li>`).join('');
  }

  rootEl.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    state[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    render();
  });
  rootEl.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { state.kind = b.dataset.kind; render(); }));
  rootEl.querySelectorAll('[data-thr]').forEach((b) => b.addEventListener('click', () => { state.thr = Number(b.dataset.thr); render(); }));
  $('[data-submit]').addEventListener('click', () => {
    const r = decide(state.kind, state, state.used);
    if (r.verdict === 'block') state.used[r.route] += 1;
    const o = outcome(r, state);
    state.last = { kind: state.kind, r, o };
    state.log.push(`${t.kinds[state.kind]} → ${o.head}`);
    if (state.log.length > 8) state.log.shift();
    render();
  });
  $('[data-reset]').addEventListener('click', () => {
    state.used = { write: 0, handoff: 0 };
    state.log = [];
    state.last = null;
    render();
  });
  render();
}
