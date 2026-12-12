/**
 * Always-on agents widget 2: multi-day approval drill (TOCTOU).
 * The reader toggles four defenses and steps through Day 1 -> Day 2 -> Day 4 -> outcome of a deferred
 * $150 refund whose premise (order #9821 = paid, v3) is invalidated on Day 2 by a manual refund (v4).
 * Evaluation order follows the event's path: Defense 4 can void the card on Day 2; on Day 4 the approval
 * meets Defense 1 at the HTTP handler, then the agent resumes (Defense 3 re-reads state), and finally the
 * refund backend compares versions (Defense 2), the deterministic backstop for hard side effects.
 */

const COPY = {
  zh: {
    defenses: {
      d1: { name: '防線 1：TTL 時效檢查', where: 'HTTP Handler' },
      d2: { name: '防線 2：樂觀版本鎖＋冪等鍵', where: '退款後端' },
      d3: { name: '防線 3：喚醒後強制重查', where: '代理續跑時' },
      d4: { name: '防線 4：綁定跟進計時器', where: '審批卡本身' },
    },
    d4modes: { off: '關閉', nudge: '只催辦', void: '撤回卡片' },
    on: '開',
    off: '關',
    steps: ['Day 1', 'Day 2', 'Day 4', '結果'],
    prev: '上一步',
    next: '下一步',
    reset: '重來',
    titles: ['檢查並凍結放人', '外部狀態改變', '遲來的核准', '結果'],
    day1: (s) => [
      '代理查到訂單 #9821 = paid（v3），呼叫退款 150 美元。',
      '權限 Hook 攔下 → Session 寫入檢查點、釋放 Worker、送出審批卡。',
      s.d2 ? '待審動作綁定 expected_v=3 與冪等鍵。' : '待審動作沒有綁定版本與冪等鍵。',
      s.d4 !== 'off' ? '同步掛上 24 小時跟進計時器。' : '沒有設定跟進計時器。',
    ],
    day2: (s) => [
      '客戶等不及，打客服專線；真人客服手動退款，訂單變成 refunded（v4）。',
      s.d4 === 'void'
        ? '24 小時跟進計時器到期：沒人按，系統主動撤回舊卡片。'
        : s.d4 === 'nudge'
          ? '24 小時跟進計時器到期：只送出催辦，舊卡片還留在聊天室裡。'
          : '沒有計時器，舊卡片靜靜留在聊天室裡。',
    ],
    day4Voided: ['卡片已經撤回，沒有任何按鈕可以按，核准根本不會發生。'],
    day4: (s) => [
      '主管 72 小時後才按下「同意」，請求進入 HTTP Handler。',
      s.d1 ? '先檢查 TTL：核准已逾時 → 直接擋回並更新卡片，不寫進 Inbox、不喚醒代理。' : '沒有 TTL 檢查：核准寫進 Event Inbox，Worker 喚醒原本的 Session。',
    ],
    resume: (s) => [
      s.d3 ? '續跑時注入「已經過了 72 小時」，代理重讀訂單 → 發現已是 refunded，主動煞車。' : '續跑時沒有提醒經過的時間，代理照著三天前的認知送出退款。',
      ...(s.d3
        ? []
        : [s.d2 ? '後端比對 expected_v=3 ≠ 目前 v4 → 回傳 409 Conflict 退回 Session。' : '後端沒有版本比對，直接執行退款。']),
    ],
    caught: (n) => `安全：由防線 ${n} 擋下，零重複退款。`,
    backups: (list) => (list.length ? `就算這一道失守，後面還有：${list.join('、')}。` : '而且這是最後一道，後面已經沒有備援。'),
    fail: '重複退款：客戶拿到兩筆 150 美元。四道防線都沒開，TOCTOU 的地雷就這樣引爆了。',
    note: '時間順序：防線 4 在 Day 2 就能出手；Day 4 的核准先過 Handler（防線 1），代理續跑時重讀狀態（防線 3），真正送出退款時後端再比對版本（防線 2）。金流這類硬副作用，防線 2 是不依賴模型判斷的最後保險。',
  },
  en: {
    defenses: {
      d1: { name: 'Defense 1: TTL check', where: 'HTTP handler' },
      d2: { name: 'Defense 2: version lock + idempotency key', where: 'refund backend' },
      d3: { name: 'Defense 3: forced re-read on wake', where: 'agent resume' },
      d4: { name: 'Defense 4: bound follow-up timer', where: 'the approval card' },
    },
    d4modes: { off: 'Off', nudge: 'Nudge only', void: 'Void card' },
    on: 'On',
    off: 'Off',
    steps: ['Day 1', 'Day 2', 'Day 4', 'Result'],
    prev: 'Back',
    next: 'Next',
    reset: 'Reset',
    titles: ['Check, freeze, release', 'The world changes', 'A late approval', 'Result'],
    day1: (s) => [
      'The agent sees order #9821 = paid (v3) and calls a $150 refund.',
      'The permission hook intercepts → the Session checkpoints, the worker is released, an approval card goes out.',
      s.d2 ? 'The pending action is bound to expected_v=3 and an idempotency key.' : 'The pending action carries no version or idempotency key.',
      s.d4 !== 'off' ? 'A 24-hour follow-up timer is set alongside it.' : 'No follow-up timer is set.',
    ],
    day2: (s) => [
      'The customer calls support; a human refunds the order by hand. It is now refunded (v4).',
      s.d4 === 'void'
        ? 'The 24-hour timer fires: nobody clicked, so the system voids the old card.'
        : s.d4 === 'nudge'
          ? 'The 24-hour timer fires: it only sends a reminder, and the old card stays in the chat.'
          : 'No timer, so the old card just sits in the chat.',
    ],
    day4Voided: ['The card was voided, so there is no button to click and the approval never happens.'],
    day4: (s) => [
      'A manager clicks “Approve” 72 hours later; the request hits the HTTP handler.',
      s.d1 ? 'TTL check first: the approval has expired → rejected, card updated, nothing written to the inbox, agent not woken.' : 'No TTL check: the approval is written to the Event Inbox and the worker wakes the original Session.',
    ],
    resume: (s) => [
      s.d3 ? 'On resume, “72 hours have passed” is injected; the agent re-reads the order, sees it is refunded, and stops.' : 'Nothing tells the agent how much time passed, so it sends the refund based on a three-day-old picture.',
      ...(s.d3
        ? []
        : [s.d2 ? 'The backend compares expected_v=3 ≠ current v4 → returns 409 Conflict to the Session.' : 'The backend has no version check and executes the refund.']),
    ],
    caught: (n) => `Safe: stopped by Defense ${n}, no double refund.`,
    backups: (list) => (list.length ? `Even if this one failed, these would still catch it: ${list.join(', ')}.` : 'And it was the last line: there is no backup behind it.'),
    fail: 'Double refund: the customer gets $150 twice. With all four defenses off, the TOCTOU mine goes off.',
    note: 'Order in time: Defense 4 can act on day 2; the day-4 approval meets the handler first (Defense 1), the agent re-reads state when it resumes (Defense 3), and the backend compares versions when the refund is actually sent (Defense 2). For hard side effects like money, Defense 2 is the backstop that doesn’t depend on the model’s judgement.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const state = { d1: false, d2: false, d3: false, d4: 'off' };
  let step = 0;

  const styleId = 'dso-aoa-toctou-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .aot-wrap { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .aot-toggles { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 8px; }
      .aot-toggle { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); min-width: 0; }
      .aot-toggle.active { border-color: var(--accent-border); background: var(--accent-bg); }
      .aot-toggle b { display: block; font-size: 0.8rem; color: var(--text-heading); }
      .aot-toggle small { display: block; font-size: 0.72rem; color: var(--text-muted); }
      .aot-seg { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; flex: none; }
      .aot-seg button { border: 0; background: var(--bg-page); color: var(--text-secondary); font: inherit; font-size: 0.72rem; font-weight: 700; padding: 5px 8px; cursor: pointer; }
      .aot-seg button + button { border-left: 1px solid var(--border); }
      .aot-seg button.on { background: var(--accent); color: #fff; }
      .aot-steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
      .aot-stepdot { text-align: center; font-size: 0.74rem; font-weight: 800; padding: 6px 4px; border-radius: var(--radius-sm); border: 1px solid var(--border); color: var(--text-muted); background: var(--bg-page); }
      .aot-stepdot.done { color: var(--accent); border-color: var(--accent-border); }
      .aot-stepdot.cur { color: #fff; background: var(--accent); border-color: var(--accent); }
      .aot-card { border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-surface); padding: 12px 14px; min-height: 150px; }
      .aot-card h4 { margin: 0 0 8px; font-size: 0.9rem; color: var(--text-heading); }
      .aot-card ul { margin: 0; padding-left: 1.1em; display: flex; flex-direction: column; gap: 5px; }
      .aot-card li { font-size: 0.84rem; line-height: 1.55; color: var(--text-primary); }
      .aot-card.good { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .aot-card.bad { border-color: var(--rose-border); background: var(--rose-bg); }
      .aot-result { font-size: 0.92rem; font-weight: 800; margin: 0 0 6px; color: var(--text-heading); }
      .aot-card.good .aot-result { color: var(--emerald); }
      .aot-card.bad .aot-result { color: var(--rose); }
      .aot-card p { margin: 0; font-size: 0.84rem; line-height: 1.55; color: var(--text-primary); }
      .aot-nav { display: flex; gap: 8px; flex-wrap: wrap; }
      .aot-nav button { flex: 1 1 90px; padding: 8px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-page); color: var(--text-heading); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
      .aot-nav button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
      .aot-nav button:disabled { opacity: .45; cursor: default; }
      .aot-note { margin: 0; font-size: 0.74rem; line-height: 1.5; color: var(--text-muted); }
    `;
    document.head.appendChild(s);
  }

  function outcome() {
    // which defense catches first, following the event's path in time
    const order = [];
    if (state.d4 === 'void') order.push(4);
    if (state.d1) order.push(1);
    if (state.d3) order.push(3);
    if (state.d2) order.push(2);
    return { first: order[0] || null, rest: order.slice(1) };
  }

  function card() {
    const o = outcome();
    const voided = state.d4 === 'void';
    if (step === 0) return { title: t.titles[0], items: t.day1(state) };
    if (step === 1) return { title: t.titles[1], items: t.day2(state) };
    if (step === 2) {
      if (voided) return { title: t.titles[2], items: t.day4Voided };
      const items = t.day4(state);
      if (!state.d1) items.push(...t.resume(state));
      return { title: t.titles[2], items };
    }
    if (o.first) {
      const names = o.rest.map((n) => t.defenses['d' + n].name.split(/[：:]/)[0]);
      return { title: t.titles[3], tone: 'good', result: t.caught(o.first), text: t.backups(names) };
    }
    return { title: t.titles[3], tone: 'bad', result: t.fail.split(/[：:]/)[0], text: t.fail.slice(t.fail.search(/[：:]/) + 1).trim() };
  }

  function toggleRow(key) {
    const d = t.defenses[key];
    const active = key === 'd4' ? state.d4 !== 'off' : state[key];
    const controls =
      key === 'd4'
        ? Object.keys(t.d4modes)
            .map((m) => `<button type="button" class="${state.d4 === m ? 'on' : ''}" data-d4="${m}" aria-pressed="${state.d4 === m}">${t.d4modes[m]}</button>`)
            .join('')
        : [true, false]
            .map((v) => `<button type="button" class="${state[key] === v ? 'on' : ''}" data-key="${key}" data-val="${v}" aria-pressed="${state[key] === v}">${v ? t.on : t.off}</button>`)
            .join('');
    return `<div class="aot-toggle${active ? ' active' : ''}"><div><b>${esc(d.name)}</b><small>${esc(d.where)}</small></div><div class="aot-seg">${controls}</div></div>`;
  }

  function render() {
    const c = card();
    const body = c.result
      ? `<p class="aot-result">${esc(c.result)}</p><p>${esc(c.text)}</p>`
      : `<ul>${c.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    rootEl.innerHTML = `
      <div class="aot-wrap">
        <div class="aot-toggles">${['d1', 'd2', 'd3', 'd4'].map(toggleRow).join('')}</div>
        <div class="aot-steps">${t.steps
          .map((s, i) => `<div class="aot-stepdot${i === step ? ' cur' : i < step ? ' done' : ''}">${s}</div>`)
          .join('')}</div>
        <div class="aot-card${c.tone ? ' ' + c.tone : ''}" aria-live="polite"><h4>${step < 3 ? esc(t.steps[step]) + '｜' + esc(c.title) : esc(c.title)}</h4>${body}</div>
        <div class="aot-nav">
          <button type="button" data-nav="prev"${step === 0 ? ' disabled' : ''}>${t.prev}</button>
          <button type="button" class="primary" data-nav="next"${step === 3 ? ' disabled' : ''}>${t.next}</button>
          <button type="button" data-nav="reset">${t.reset}</button>
        </div>
        <p class="aot-note">${esc(t.note)}</p>
      </div>`;

    if (lang === 'en') {
      const h = rootEl.querySelector('.aot-card h4');
      h.textContent = h.textContent.replace('｜', ' · ');
    }

    rootEl.querySelectorAll('[data-key]').forEach((b) =>
      b.addEventListener('click', () => {
        state[b.dataset.key] = b.dataset.val === 'true';
        render();
      })
    );
    rootEl.querySelectorAll('[data-d4]').forEach((b) =>
      b.addEventListener('click', () => {
        state.d4 = b.dataset.d4;
        render();
      })
    );
    rootEl.querySelectorAll('[data-nav]').forEach((b) =>
      b.addEventListener('click', () => {
        const n = b.dataset.nav;
        if (n === 'prev') step = Math.max(0, step - 1);
        else if (n === 'next') step = Math.min(3, step + 1);
        else step = 0;
        render();
      })
    );
  }

  render();
}
