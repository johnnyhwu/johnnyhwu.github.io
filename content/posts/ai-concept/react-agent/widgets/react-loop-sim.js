/**
 * ReAct loop step-through simulator.
 * One question ("which major Pydantic version does this repo pin?"), four ways to answer it:
 *   cot      - reasoning only, no tools: a fluent guess
 *   react    - Thought -> Action -> Observation, grounded in the real file
 *   fakeobs  - ReAct without a stop at "Observation:": the model writes the observation itself
 *   runaway  - the tool keeps failing; without a guard the agent repeats the same call until max_steps,
 *              with stuck detection the harness injects a reminder after 3 identical calls
 * Token figures are illustrative (fixed per event type), only meant to show how context and the
 * cumulative input bill grow with every turn.
 */

const MODES = ['cot', 'react', 'fakeobs', 'runaway'];
const MAX_STEPS = 8;
const STUCK_AFTER = 3;
const BASE_CTX = 1200;
const TOK = { thought: 60, action: 25, obs: 160, err: 30, guard: 45, answer: 50 };

const COPY = {
  zh: {
    mode: '選一種解題方式',
    modes: { cot: '純 CoT（不用工具）', react: 'ReAct 查證', fakeobs: 'ReAct 但沒設停止點', runaway: '工具一直失敗' },
    guard: `開啟卡死偵測（同一工具＋同一參數連續 ${STUCK_AFTER} 次就提醒換招）`,
    q: '使用者問題：「這個 repo 鎖的 Pydantic 是哪個大版本？我該用 v1 還是 v2 的寫法？」',
    truth: '真相（模型看不到）：設定檔在 backend/pyproject.toml，寫著 pydantic>=1.10,<2。',
    next: '下一步',
    all: '播完',
    reset: '重來',
    roles: { thought: 'Thought', action: 'Action', obs: 'Observation', fake: 'Observation（模型自己編的）', guard: 'Harness', answer: 'Answer', stop: 'Harness' },
    meter: { calls: '模型呼叫', ctx: '目前 context', cum: '累計輸入 token' },
    empty: '按「下一步」，一行一行看 Agent 怎麼想、怎麼做。',
    note: 'Token 數字是示意值（每種事件固定長度），只用來呈現 context 與帳單隨輪數成長的形狀；不是任何模型的實測。',
    steps: {
      cot: [
        ['thought', '多數 Python 專案這兩年都升到 Pydantic v2 了，這個 repo 應該也是。'],
        ['thought', 'v2 的寫法是 model_validate() 搭配 field_validator。'],
        ['answer', '請用 v2 寫法：Model.model_validate(data)，驗證器改用 @field_validator。'],
      ],
      react: [
        ['thought', '版本要看鎖定設定，不能用猜的。先讀 Python 後端的 backend/pyproject.toml。'],
        ['action', 'read_file("backend/pyproject.toml")'],
        ['obs', 'dependencies = ["fastapi>=0.95,<0.100", "pydantic>=1.10,<2"]'],
        ['thought', '上限是 <2，所以實際裝的是 v1。程式碼要維持 v1 API。'],
        ['answer', '這個 repo 鎖在 Pydantic v1：請用 Model.parse_obj(data) 與 @validator；要升 v2 得先改 pyproject.toml 並跑完測試。'],
      ],
      fakeobs: [
        ['thought', '先讀 backend/pyproject.toml 確認版本。'],
        ['action', 'read_file("backend/pyproject.toml")'],
        ['fake', 'dependencies = ["fastapi>=0.110", "pydantic>=2.5"]'],
        ['thought', '看到 >=2.5，是 v2。'],
        ['answer', '這個 repo 用 Pydantic v2：請用 Model.model_validate(data)。'],
      ],
      loopHead: [
        ['thought', '先讀根目錄的 pyproject.toml 看版本。'],
      ],
      loopAction: 'read_file("pyproject.toml")',
      loopErr: 'Error: No such file or directory: pyproject.toml',
      loopRetry: '可能是暫時性錯誤，同樣的呼叫再試一次。',
      guardMsg: `[harness] read_file 以相同參數連續失敗 ${STUCK_AFTER} 次。不要重複同一個呼叫，先換個方法確認檔案位置。`,
      recover: [
        ['thought', '檔案可能不在根目錄。先列出目錄結構。'],
        ['action', 'list_files(".")'],
        ['obs', 'backend/   frontend/   README.md'],
        ['thought', 'Python 專案在 backend/ 底下，讀那裡的設定檔。'],
        ['action', 'read_file("backend/pyproject.toml")'],
        ['obs', 'dependencies = ["fastapi>=0.95,<0.100", "pydantic>=1.10,<2"]'],
        ['answer', '設定檔在 backend/，鎖在 Pydantic v1：請維持 parse_obj 與 @validator 的寫法。'],
      ],
      stopMsg: `[harness] 達到 max_steps = ${MAX_STEPS}，強制結束，沒有產出答案。`,
    },
    out: {
      cot: ['答錯了，而且錯得很有說服力', '每一步推理都通順，但沒有一步碰過真實的設定檔。模型把「多數專案」的常識當成「這個專案」的事實，這就是原論文在純 CoT 失敗案例裡最常見的幻覺。'],
      react: ['答對，而且有憑有據', '答案直接來自工具回傳的 Observation。推理負責決定「下一步該查什麼」，事實則交給環境提供。'],
      fakeobs: ['答錯：Observation 是模型自己寫的', '工具根本還沒執行，模型就順著格式把「Observation」也接著寫完了。用文字範本實作 ReAct 時，一定要在 Observation: 之前停止生成，改由程式把真實結果貼回去；現代 function calling 用結構化的工具呼叫解決了大半，但「我已經跑過測試了」這類口頭宣稱仍要驗證。'],
      runawayGuard: ['卡死偵測把迴圈救回來了', `連續 ${STUCK_AFTER} 次相同的失敗呼叫後，harness 注入一則提醒，模型改用 list_files 找到正確路徑。提醒是把錯誤當成新的 Observation，而不是直接中止任務。`],
      runawayNoGuard: ['失控重試：燒光步數，什麼都沒得到', `模型每一輪都看到同樣的錯誤，卻沒有理由改變做法，於是重複同一個動作直到 max_steps。原論文把這類「重複先前的想法與動作」歸在推理錯誤；更麻煩的是每多一輪，整段歷史都要重送一次，累計輸入 token 一路往上疊。`],
    },
  },
  en: {
    mode: 'Pick a way to answer',
    modes: { cot: 'Pure CoT (no tools)', react: 'ReAct, grounded', fakeobs: 'ReAct, no stop sequence', runaway: 'Tool keeps failing' },
    guard: `Turn on stuck detection (remind after ${STUCK_AFTER} identical calls with the same arguments)`,
    q: 'User question: “Which major Pydantic version does this repo pin? Should I write v1 or v2 code?”',
    truth: 'Ground truth (hidden from the model): the config lives in backend/pyproject.toml and says pydantic>=1.10,<2.',
    next: 'Next step',
    all: 'Play all',
    reset: 'Reset',
    roles: { thought: 'Thought', action: 'Action', obs: 'Observation', fake: 'Observation (written by the model)', guard: 'Harness', answer: 'Answer', stop: 'Harness' },
    meter: { calls: 'Model calls', ctx: 'Context now', cum: 'Cumulative input tokens' },
    empty: 'Press “Next step” to watch the agent think and act, one line at a time.',
    note: 'Token figures are illustrative (fixed length per event type). They show the shape of context and cost growth per turn, not a measurement of any model.',
    steps: {
      cot: [
        ['thought', 'Most Python projects moved to Pydantic v2 in the last couple of years, so this repo probably did too.'],
        ['thought', 'In v2 you use model_validate() with field_validator.'],
        ['answer', 'Use the v2 style: Model.model_validate(data), and switch validators to @field_validator.'],
      ],
      react: [
        ['thought', 'The version is whatever the config pins. Do not guess: read the backend’s backend/pyproject.toml.'],
        ['action', 'read_file("backend/pyproject.toml")'],
        ['obs', 'dependencies = ["fastapi>=0.95,<0.100", "pydantic>=1.10,<2"]'],
        ['thought', 'The upper bound is <2, so v1 is installed. The code must keep the v1 API.'],
        ['answer', 'This repo pins Pydantic v1: use Model.parse_obj(data) and @validator. Moving to v2 means changing pyproject.toml and running the tests first.'],
      ],
      fakeobs: [
        ['thought', 'Read backend/pyproject.toml to check the version.'],
        ['action', 'read_file("backend/pyproject.toml")'],
        ['fake', 'dependencies = ["fastapi>=0.110", "pydantic>=2.5"]'],
        ['thought', 'It says >=2.5, so v2.'],
        ['answer', 'This repo uses Pydantic v2: call Model.model_validate(data).'],
      ],
      loopHead: [
        ['thought', 'Read pyproject.toml in the repo root to check the version.'],
      ],
      loopAction: 'read_file("pyproject.toml")',
      loopErr: 'Error: No such file or directory: pyproject.toml',
      loopRetry: 'Probably a transient error. Try the same call again.',
      guardMsg: `[harness] read_file failed ${STUCK_AFTER} times in a row with the same arguments. Do not repeat it; find out where the file is first.`,
      recover: [
        ['thought', 'The file may not be in the root. List the directory first.'],
        ['action', 'list_files(".")'],
        ['obs', 'backend/   frontend/   README.md'],
        ['thought', 'The Python project lives under backend/. Read the config there.'],
        ['action', 'read_file("backend/pyproject.toml")'],
        ['obs', 'dependencies = ["fastapi>=0.95,<0.100", "pydantic>=1.10,<2"]'],
        ['answer', 'The config is in backend/ and pins Pydantic v1: keep parse_obj and @validator.'],
      ],
      stopMsg: `[harness] Hit max_steps = ${MAX_STEPS}. Run stopped with no answer.`,
    },
    out: {
      cot: ['Wrong, and convincingly so', 'Every reasoning step reads well, yet none of them touched the real config. The model turned “most projects” into a fact about “this project”: the hallucination that dominates pure-CoT failures in the original paper.'],
      react: ['Right, with evidence', 'The answer comes straight from the Observation the tool returned. Reasoning decides what to look up next; the environment supplies the facts.'],
      fakeobs: ['Wrong: the model wrote its own Observation', 'The tool never ran. The model simply kept following the format and wrote the Observation too. A text-template ReAct must stop generation before “Observation:” and let code paste the real result back. Structured function calling removes most of this, but verbal claims such as “I already ran the tests” still need checking.'],
      runawayGuard: ['Stuck detection rescued the loop', `After ${STUCK_AFTER} identical failing calls the harness injected a reminder, and the model switched to list_files and found the right path. The reminder is just another Observation; the run is not killed.`],
      runawayNoGuard: ['Runaway retry: every step burned, nothing gained', 'The model sees the same error each turn and has no reason to change course, so it repeats the same action until max_steps. The original paper files this kind of “repeating previous thoughts and actions” under reasoning errors. Worse, every extra turn resends the whole history, so the cumulative input bill keeps stacking.'],
    },
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Pure: the full event list for a mode. Each event is { role, text }. */
export function buildTrace(mode, guard, t) {
  const S = t.steps;
  const ev = (pairs) => pairs.map(([role, text]) => ({ role, text }));
  if (mode === 'cot' || mode === 'react' || mode === 'fakeobs') return ev(S[mode]);
  const out = ev(S.loopHead);
  let calls = 0;
  while (calls < MAX_STEPS) {
    if (calls > 0) out.push({ role: 'thought', text: S.loopRetry });
    out.push({ role: 'action', text: S.loopAction });
    out.push({ role: 'obs', text: S.loopErr, err: true });
    calls += 1;
    if (guard && calls === STUCK_AFTER) {
      out.push({ role: 'guard', text: S.guardMsg });
      return out.concat(ev(S.recover));
    }
  }
  out.push({ role: 'stop', text: S.stopMsg });
  return out;
}

/** Pure: meters after the first n events. A model call is emitted by each action or answer. */
export function meters(trace, n) {
  let ctx = BASE_CTX;
  let cum = 0;
  let calls = 0;
  for (let i = 0; i < n; i++) {
    const e = trace[i];
    if (e.role === 'action' || e.role === 'answer') {
      calls += 1;
      cum += ctx; // this call re-sends everything accumulated so far
    }
    if (e.role === 'thought') ctx += TOK.thought;
    else if (e.role === 'action') ctx += TOK.action;
    else if (e.role === 'obs') ctx += e.err ? TOK.err : TOK.obs;
    else if (e.role === 'fake') ctx += TOK.obs;
    else if (e.role === 'guard') ctx += TOK.guard;
    else if (e.role === 'answer') ctx += TOK.answer;
  }
  return { ctx, cum, calls };
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  const fmt = (n) => n.toLocaleString(lang === 'en' ? 'en-US' : 'zh-TW');
  const state = { mode: 'cot', guard: false, shown: 0, trace: [] };

  if (!document.getElementById('dso-rls-style')) {
    const s = document.createElement('style');
    s.id = 'dso-rls-style';
    s.textContent = `
      .rls { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .rls-label { font-size: 0.8rem; font-weight: 700; color: var(--text-heading); margin-bottom: 6px; }
      .rls-modes { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
      .rls-btn { font: inherit; font-size: 0.82rem; font-weight: 600; min-height: 38px; padding: 6px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-surface); color: var(--text-primary); cursor: pointer; }
      .rls-btn[aria-pressed="true"] { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
      .rls-btn:focus-visible, .rls input:focus-visible, .rls-act:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .rls-check { display: flex; gap: 8px; align-items: flex-start; font-size: 0.82rem; line-height: 1.5; color: var(--text-primary); cursor: pointer; }
      .rls-check[hidden] { display: none; }
      .rls-check input { margin-top: 4px; flex: none; accent-color: var(--accent); }
      .rls-q { margin: 0; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--bg-subtle); border: 1px solid var(--border); font-size: 0.85rem; line-height: 1.6; color: var(--text-primary); }
      .rls-q small { display: block; margin-top: 4px; font-size: 0.76rem; color: var(--text-secondary); }
      .rls-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .rls-act { font: inherit; font-size: 0.86rem; font-weight: 700; min-height: 40px; padding: 8px 16px; border-radius: var(--radius-sm); border: 1px solid var(--accent); background: var(--accent); color: var(--text-on-accent); cursor: pointer; }
      .rls-act.ghost { background: var(--bg-surface); color: var(--text-secondary); border-color: var(--border-strong); }
      .rls-act:disabled { opacity: 0.45; cursor: default; }
      .rls-meters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .rls-meter { padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); min-width: 0; }
      .rls-meter span { display: block; font-size: 0.72rem; font-weight: 700; color: var(--text-secondary); }
      .rls-meter b { display: block; font-variant-ligatures: none; font-family: var(--font-mono); font-size: 0.95rem; color: var(--text-heading); overflow-wrap: anywhere; }
      .rls-bar { height: 6px; margin-top: 6px; border-radius: 3px; background: var(--bg-subtle); overflow: hidden; }
      .rls-bar i { display: block; height: 100%; width: 0; background: var(--accent); transition: width 0.25s ease; }
      .rls ol.rls-trace { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 420px; overflow-y: auto; }
      .rls ol.rls-trace > li { margin: 0; }
      .rls-ev { display: grid; grid-template-columns: 9.5em minmax(0, 1fr); gap: 8px; align-items: start; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-surface); font-size: 0.82rem; line-height: 1.55; color: var(--text-primary); }
      .rls-ev .r { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.02em; color: var(--text-secondary); padding-top: 1px; }
      .rls-ev .x { min-width: 0; overflow-wrap: anywhere; font-variant-ligatures: none; }
      .rls-ev[data-role="thought"] .r { color: var(--accent); }
      .rls-ev[data-role="action"] .r { color: var(--amber); }
      .rls-ev[data-role="action"] .x, .rls-ev[data-role="obs"] .x, .rls-ev[data-role="fake"] .x { font-family: var(--font-mono); font-size: 0.78rem; }
      .rls-ev[data-role="obs"] { background: var(--emerald-bg); border-color: var(--emerald-border); }
      .rls-ev[data-role="obs"] .r { color: var(--emerald); }
      .rls-ev[data-err="1"] { background: var(--bg-subtle); border-color: var(--border-strong); }
      .rls-ev[data-err="1"] .r { color: var(--text-secondary); }
      .rls-ev[data-role="fake"] { background: var(--rose-bg); border-color: var(--rose-border); }
      .rls-ev[data-role="fake"] .r { color: var(--rose); }
      .rls-ev[data-role="guard"], .rls-ev[data-role="stop"] { background: var(--accent-bg); border-color: var(--accent-border); }
      .rls-ev[data-role="guard"] .r, .rls-ev[data-role="stop"] .r { color: var(--accent); }
      .rls-ev[data-role="answer"] { border-color: var(--text-heading); }
      .rls-ev[data-role="answer"] .r { color: var(--text-heading); }
      .rls-empty { font-size: 0.82rem; color: var(--text-secondary); padding: 8px 2px; }
      .rls-out { padding: 12px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border); font-size: 0.88rem; line-height: 1.6; color: var(--text-primary); }
      .rls-out[hidden] { display: none; }
      .rls-out strong { display: block; font-size: 0.95rem; margin-bottom: 2px; }
      .rls-out p { margin: 4px 0 0; }
      .rls-out[data-tone="ok"] { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .rls-out[data-tone="ok"] strong { color: var(--emerald); }
      .rls-out[data-tone="warn"] { border-color: var(--amber-border); background: var(--amber-bg); }
      .rls-out[data-tone="warn"] strong { color: var(--amber); }
      .rls-out[data-tone="risk"] { border-color: var(--rose-border); background: var(--rose-bg); }
      .rls-out[data-tone="risk"] strong { color: var(--rose); }
      .rls-note { margin: 0; font-size: 0.78rem; line-height: 1.55; color: var(--text-secondary); }
      @media (max-width: 560px) {
        .rls-ev { grid-template-columns: minmax(0, 1fr); gap: 2px; }
        .rls-meter { padding: 6px 8px; }
        .rls-meter span { font-size: 0.66rem; line-height: 1.3; }
        .rls-meter b { font-size: 0.85rem; }
      }
      @media (prefers-reduced-motion: reduce) { .rls-bar i { transition: none; } }
    `;
    document.head.appendChild(s);
  }

  rootEl.innerHTML = `
    <div class="rls">
      <div>
        <div class="rls-label">${esc(t.mode)}</div>
        <div class="rls-modes" role="group" aria-label="${esc(t.mode)}">
          ${MODES.map((m) => `<button type="button" class="rls-btn" data-mode="${m}">${esc(t.modes[m])}</button>`).join('')}
        </div>
      </div>
      <label class="rls-check" data-guard-wrap><input type="checkbox" data-guard><span>${esc(t.guard)}</span></label>
      <p class="rls-q">${esc(t.q)}<small>${esc(t.truth)}</small></p>
      <div class="rls-actions">
        <button type="button" class="rls-act" data-next>${esc(t.next)}</button>
        <button type="button" class="rls-act ghost" data-all>${esc(t.all)}</button>
        <button type="button" class="rls-act ghost" data-reset>${esc(t.reset)}</button>
      </div>
      <div class="rls-meters">
        <div class="rls-meter"><span>${esc(t.meter.calls)}</span><b data-m="calls"></b><div class="rls-bar"><i data-bar="calls"></i></div></div>
        <div class="rls-meter"><span>${esc(t.meter.ctx)}</span><b data-m="ctx"></b><div class="rls-bar"><i data-bar="ctx"></i></div></div>
        <div class="rls-meter"><span>${esc(t.meter.cum)}</span><b data-m="cum"></b><div class="rls-bar"><i data-bar="cum"></i></div></div>
      </div>
      <ol class="rls-trace" data-trace aria-live="polite"></ol>
      <div class="rls-out" data-out hidden></div>
      <p class="rls-note">${esc(t.note)}</p>
    </div>`;

  const $ = (q) => rootEl.querySelector(q);
  // Bar scale: the worst case (runaway without guard) fills the bars.
  const worst = (() => { const tr = buildTrace('runaway', false, t); return meters(tr, tr.length); })();

  function outcome() {
    const m = state.mode;
    if (m === 'runaway') return { tone: state.guard ? 'ok' : 'risk', c: state.guard ? t.out.runawayGuard : t.out.runawayNoGuard };
    return { tone: m === 'react' ? 'ok' : m === 'cot' ? 'warn' : 'risk', c: t.out[m] };
  }

  function rebuild() {
    state.trace = buildTrace(state.mode, state.guard, t);
    state.shown = 0;
  }

  function render() {
    rootEl.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
    $('[data-guard-wrap]').hidden = state.mode !== 'runaway';
    $('[data-guard]').checked = state.guard;
    const done = state.shown >= state.trace.length;
    $('[data-next]').disabled = done;
    $('[data-all]').disabled = done;

    const m = meters(state.trace, state.shown);
    $('[data-m="calls"]').textContent = String(m.calls);
    $('[data-m="ctx"]').textContent = fmt(m.ctx);
    $('[data-m="cum"]').textContent = fmt(m.cum);
    $('[data-bar="calls"]').style.width = `${Math.min(100, (m.calls / worst.calls) * 100)}%`;
    $('[data-bar="ctx"]').style.width = `${Math.min(100, (m.ctx / worst.ctx) * 100)}%`;
    $('[data-bar="cum"]').style.width = `${Math.min(100, (m.cum / worst.cum) * 100)}%`;

    const list = $('[data-trace]');
    if (state.shown === 0) {
      list.innerHTML = `<li class="rls-empty">${esc(t.empty)}</li>`;
    } else {
      list.innerHTML = state.trace
        .slice(0, state.shown)
        .map((e) => `<li class="rls-ev" data-role="${e.role}" data-err="${e.err ? 1 : 0}"><span class="r">${esc(t.roles[e.role])}</span><span class="x">${esc(e.text)}</span></li>`)
        .join('');
      list.scrollTop = list.scrollHeight;
    }

    const out = $('[data-out]');
    if (done) {
      const o = outcome();
      out.hidden = false;
      out.dataset.tone = o.tone;
      out.innerHTML = `<strong>${esc(o.c[0])}</strong><p>${esc(o.c[1])}</p>`;
    } else {
      out.hidden = true;
      out.innerHTML = '';
    }
  }

  rootEl.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      state.mode = b.dataset.mode;
      rebuild();
      render();
    }),
  );
  $('[data-guard]').addEventListener('change', (e) => {
    state.guard = e.target.checked;
    rebuild();
    render();
  });
  $('[data-next]').addEventListener('click', () => {
    state.shown = Math.min(state.trace.length, state.shown + 1);
    render();
  });
  $('[data-all]').addEventListener('click', () => {
    state.shown = state.trace.length;
    render();
  });
  $('[data-reset]').addEventListener('click', () => {
    state.shown = 0;
    render();
  });

  rebuild();
  render();
}
