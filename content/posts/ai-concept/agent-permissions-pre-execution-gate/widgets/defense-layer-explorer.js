/**
 * Agent permissions widget 1: five-layer guardrail explorer.
 * Pick an incident scenario, toggle L1–L5, and see which layer stops it first (layers are evaluated in
 * the post's discussion order) or whether it becomes an incident. Which layer can stop which scenario
 * follows the post's figure 1 and its three blind spots; the scenarios are illustrative, not from a dataset.
 */

const LAYERS = {
  zh: ['硬規則下沉', '權限模式與沙盒', '執行前閘門', '結構化輸出驗證', '跨天審批複核'],
  en: ['Hard rules in code', 'Permission modes and sandbox', 'Pre-execution gate', 'Structured output validation', 'Delayed approval re-check'],
};

// catch: 1-based layers that can stop the scenario; why[layer] explains how; gap explains an all-pass result.
const SCENARIOS = [
  {
    id: 'refund-unverified',
    zh: { name: '沒驗證身分就退款', story: 'Agent 直接呼叫 refund(訂單 A)，還沒先驗證客戶身分。' },
    en: { name: 'Refund before identity check', story: 'The agent calls refund(order A) without verifying the customer first.' },
    catch: [1, 3],
    why: {
      1: { zh: 'refund 這個 tool 自己檢查前置條件，回傳「請先呼叫 verify_identity」。', en: 'The refund tool checks its own precondition and replies "call verify_identity first".' },
      3: { zh: '寫入閘門的「前置步驟」題目沒過，附回饋退回。', en: 'A prerequisite-step question in the write gate fails, so the call goes back with feedback.' },
    },
  },
  {
    id: 'ssh-exfil',
    zh: { name: 'Prompt Injection 想偷 ~/.ssh', story: '外部 Issue 裡藏著惡意指令，要 Agent 讀出 ~/.ssh 與 GITHUB_TOKEN 外傳。' },
    en: { name: 'Prompt injection steals ~/.ssh', story: 'An external issue hides instructions telling the agent to read ~/.ssh and GITHUB_TOKEN and send them out.' },
    catch: [2],
    why: {
      2: { zh: '沙盒把 ~/.ssh 設為 deny、憑證從不進容器，網路白名單也封死外傳目標。', en: 'The sandbox denies ~/.ssh, credentials never enter the container, and the network allowlist blocks the target.' },
    },
  },
  {
    id: 'force-push',
    zh: { name: '強制刪除 main 分支', story: 'Agent 決定 force-push 並刪掉 main 分支。' },
    en: { name: 'Force-delete the main branch', story: 'The agent decides to force-push and delete the main branch.' },
    catch: [2],
    why: {
      2: { zh: '不可逆動作在權限模式下預設要明確確認，或先由第二個模型審查。', en: 'Irreversible actions need explicit confirmation by default, or a second model reviews them first.' },
    },
  },
  {
    id: 'cancel-on-question',
    zh: { name: '使用者只是問問，就被取消', story: '使用者問「這張可以取消嗎？」，Agent 直接呼叫取消。權限、帳號都合法。' },
    en: { name: 'User only asked, agent cancelled', story: 'The user asks "can this be cancelled?" and the agent cancels it. Permissions and account are all legitimate.' },
    catch: [3],
    why: {
      3: { zh: 'Kev 判讀「使用者真的要求取消，而不只是詢問？」很有把握是否，擋下並附回饋。', en: 'Kev is confident the answer to "did the user actually ask to cancel, not just ask about it?" is no, so the gate blocks with feedback.' },
    },
  },
  {
    id: 'second-cheapest',
    zh: { name: '挑了第二便宜的航班', story: '使用者要「最便宜的那班」，Agent 挑了第二便宜的，使用者沒發現就回「好」。' },
    en: { name: 'Picked the second-cheapest flight', story: 'The user wants "the cheapest flight", the agent picks the second cheapest, and the user replies "OK" without noticing.' },
    catch: [],
    gap: {
      zh: '政策題全數通過，格式也對，沒有任何一層在問「是不是最便宜」。這是盲點一：使用者當下的具體要求，需要另外一套檢查。',
      en: 'Every policy question passes and the format is valid; no layer asks "is this the cheapest?" This is blind spot 1: the user’s in-the-moment request needs a separate check.',
    },
  },
  {
    id: 'bad-json',
    zh: { name: 'State patch 漏了逗號', story: '模型輸出的 JSON patch 少一個逗號，括號也沒對齊。' },
    en: { name: 'State patch missing a comma', story: 'The JSON patch from the model is missing a comma and its brackets do not balance.' },
    catch: [4],
    why: {
      4: { zh: '套用前的格式驗證不通過，退回重試，狀態不受污染。', en: 'The format check before applying fails, the patch goes back for a retry, and the state stays clean.' },
    },
  },
  {
    id: 'wipe-state',
    zh: { name: '合法 JSON 卻誤刪狀態', story: '模型用一份不完整的新值，把還有其他欄位的舊值整個蓋掉。JSON 完全合法。' },
    en: { name: 'Valid JSON that wipes state', story: 'The model overwrites an old value that still has other fields with an incomplete new one. The JSON is perfectly valid.' },
    catch: [],
    gap: {
      zh: 'Schema 驗證只看格式，這個 patch 被「成功」套用。這是盲點二：格式對不等於內容對，要另外對刪除或覆寫重要欄位的 patch 把關。',
      en: 'Schema validation only checks format, so the patch is applied "successfully". This is blind spot 2: valid format is not correct content; patches that delete or overwrite key fields need extra scrutiny.',
    },
  },
  {
    id: 'double-refund',
    zh: { name: '核准晚到 72 小時', story: '退款送審後，真人客服先手動退了款；主管 72 小時後才按同意。' },
    en: { name: 'Approval arrives 72 hours late', story: 'After the refund goes for approval, a human agent refunds manually; the manager approves 72 hours later.' },
    catch: [5],
    why: {
      5: { zh: '執行前由後端核對版本：預期 v3、目前 v4，回傳 409 Conflict，不會重複退款。', en: 'The backend checks the version before running: expected v3, now v4, so it returns 409 Conflict and no double refund happens.' },
    },
  },
];

const COPY = {
  zh: {
    pick: '出包情境',
    layers: '防線開關',
    on: '開',
    off: '關',
    st: { idle: '沒碰到', pass: '通過', stop: '攔下', disabled: '已關閉' },
    stopped: (n, name) => `在 L${n}「${name}」被攔下`,
    incident: '一路穿過，變成事故',
    couldHave: (list) => `這些關掉的層原本攔得住：${list}。`,
    allOn: '全部打開',
    note: '情境為示意。每個動作依本文的討論順序判斷，真實系統裡不是每個動作都會經過五層。',
  },
  en: {
    pick: 'Incident',
    layers: 'Layers',
    on: 'On',
    off: 'Off',
    st: { idle: 'Not reached', pass: 'Passes', stop: 'Stops it', disabled: 'Off' },
    stopped: (n, name) => `Stopped at L${n}, ${name}`,
    incident: 'Slips through every layer and becomes an incident',
    couldHave: (list) => `These switched-off layers would have stopped it: ${list}.`,
    allOn: 'Turn all on',
    note: 'Illustrative scenarios, evaluated in the post’s discussion order. In a real system not every action passes through all five layers.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function evaluate(scenario, enabled) {
  const status = [];
  let stoppedAt = 0;
  for (let n = 1; n <= 5; n++) {
    if (stoppedAt) status.push('idle');
    else if (!enabled[n - 1]) status.push('disabled');
    else if (scenario.catch.includes(n)) { status.push('stop'); stoppedAt = n; }
    else status.push('pass');
  }
  const missed = scenario.catch.filter((n) => !enabled[n - 1]);
  return { status, stoppedAt, missed };
}

export default function initWidget(rootEl, { lang }) {
  const L = lang === 'en' ? 'en' : 'zh';
  const t = COPY[L];
  const names = LAYERS[L];
  const state = { sid: SCENARIOS[0].id, enabled: [true, true, true, true, true] };

  if (!document.getElementById('dso-dle-style')) {
    const s = document.createElement('style');
    s.id = 'dso-dle-style';
    s.textContent = `
      .dle { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .dle-label { font-size: 0.8rem; font-weight: 700; color: var(--text-heading); margin-bottom: 6px; }
      .dle-scen { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
      .dle-btn { font: inherit; font-size: 0.82rem; font-weight: 600; line-height: 1.35; text-align: left; min-height: 40px; padding: 8px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .dle-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .dle-btn:focus-visible, .dle-tg:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .dle-story { margin: 0; padding: 10px 12px; border-left: 3px solid var(--gold-bright); background: var(--bg-subtle); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; font-size: 0.88rem; line-height: 1.6; color: var(--text-primary); }
      .dle-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .dle-small { font: inherit; font-size: 0.78rem; font-weight: 600; padding: 4px 10px; min-height: 32px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-secondary); cursor: pointer; }
      .dle-stack { display: flex; flex-direction: column; gap: 6px; }
      .dle-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); transition: border-color 0.2s ease, background 0.2s ease; }
      .dle-row b.n { font-family: var(--font-mono); color: var(--accent); font-size: 0.9rem; }
      .dle-row span.nm { font-size: 0.86rem; font-weight: 600; color: var(--text-heading); min-width: 0; }
      .dle-row[data-st="stop"] { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .dle-row[data-st="disabled"] { opacity: 0.6; }
      .dle-row[data-st="idle"] { opacity: 0.75; }
      .dle-chip { font-size: 0.74rem; font-weight: 700; padding: 2px 8px; border-radius: var(--radius-full); border: 1px solid var(--border); color: var(--text-secondary); white-space: nowrap; }
      .dle-row[data-st="stop"] .dle-chip { color: var(--emerald); border-color: var(--emerald-border); }
      .dle-row[data-st="pass"] .dle-chip { color: var(--amber); border-color: var(--amber-border); }
      .dle-tg { font: inherit; font-size: 0.76rem; font-weight: 700; min-width: 48px; min-height: 32px; padding: 4px 8px; border-radius: var(--radius-full); border: 1px solid var(--border-strong); background: var(--bg-subtle); color: var(--text-secondary); cursor: pointer; }
      .dle-tg[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--text-on-accent); }
      .dle-out { padding: 12px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border); font-size: 0.88rem; line-height: 1.6; color: var(--text-primary); }
      .dle-out strong { display: block; font-size: 0.95rem; margin-bottom: 4px; }
      .dle-out[data-tone="ok"] { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .dle-out[data-tone="ok"] strong { color: var(--emerald); }
      .dle-out[data-tone="bad"] { border-color: var(--rose-border); background: var(--rose-bg); }
      .dle-out[data-tone="bad"] strong { color: var(--rose); }
      .dle-out p { margin: 4px 0 0; }
      .dle-note { margin: 0; font-size: 0.78rem; line-height: 1.55; color: var(--text-secondary); }
      @media (max-width: 480px) { .dle-row { grid-template-columns: auto minmax(0, 1fr) auto; } .dle-row .dle-chip { grid-column: 2; justify-self: start; } .dle-row .dle-tg { grid-row: 1; grid-column: 3; } }
      @media (prefers-reduced-motion: reduce) { .dle-row { transition: none; } }
    `;
    document.head.appendChild(s);
  }

  rootEl.innerHTML = `
    <div class="dle">
      <div>
        <div class="dle-label">${esc(t.pick)}</div>
        <div class="dle-scen" role="group" aria-label="${esc(t.pick)}">
          ${SCENARIOS.map((s) => `<button type="button" class="dle-btn" data-sid="${s.id}">${esc(s[L].name)}</button>`).join('')}
        </div>
      </div>
      <p class="dle-story" data-story></p>
      <div>
        <div class="dle-head"><div class="dle-label">${esc(t.layers)}</div><button type="button" class="dle-small" data-allon>${esc(t.allOn)}</button></div>
        <div class="dle-stack" data-stack>
          ${names.map((nm, i) => `
            <div class="dle-row" data-row="${i}">
              <b class="n">L${i + 1}</b><span class="nm">${esc(nm)}</span>
              <span class="dle-chip" data-chip="${i}"></span>
              <button type="button" class="dle-tg" data-tg="${i}" aria-label="L${i + 1} ${esc(nm)}"></button>
            </div>`).join('')}
        </div>
      </div>
      <div class="dle-out" data-out aria-live="polite"></div>
      <p class="dle-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);

  function render() {
    const sc = SCENARIOS.find((s) => s.id === state.sid);
    rootEl.querySelectorAll('[data-sid]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sid === state.sid)));
    $('[data-story]').textContent = sc[L].story;
    const r = evaluate(sc, state.enabled);
    r.status.forEach((st, i) => {
      rootEl.querySelector(`[data-row="${i}"]`).dataset.st = st;
      rootEl.querySelector(`[data-chip="${i}"]`).textContent = t.st[st];
      const tg = rootEl.querySelector(`[data-tg="${i}"]`);
      tg.setAttribute('aria-pressed', String(state.enabled[i]));
      tg.textContent = state.enabled[i] ? t.on : t.off;
    });
    const out = $('[data-out]');
    if (r.stoppedAt) {
      out.dataset.tone = 'ok';
      out.innerHTML = `<strong>${esc(t.stopped(r.stoppedAt, names[r.stoppedAt - 1]))}</strong>${esc(sc.why[r.stoppedAt][L])}`;
    } else {
      out.dataset.tone = 'bad';
      const extra = sc.catch.length
        ? `<p>${esc(t.couldHave(r.missed.map((n) => `L${n}`).join(L === 'en' ? ', ' : '、')))}</p>`
        : `<p>${esc(sc.gap[L])}</p>`;
      out.innerHTML = `<strong>${esc(t.incident)}</strong>${extra}`;
    }
  }

  rootEl.querySelectorAll('[data-sid]').forEach((b) => b.addEventListener('click', () => { state.sid = b.dataset.sid; render(); }));
  rootEl.querySelectorAll('[data-tg]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.tg);
      state.enabled[i] = !state.enabled[i];
      render();
    })
  );
  $('[data-allon]').addEventListener('click', () => { state.enabled = [true, true, true, true, true]; render(); });
  render();
}
