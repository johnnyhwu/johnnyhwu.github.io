/**
 * HARNESS² Interactive Widget 2: Two-Level Recursive Loop Stepper + Budget Calculator
 * Walks readers through the real JobBench Producers task1 (43.1 -> 77.8) step by step
 * and lets them explore scaling budget k=1..5 compute accounting.
 */

const COPY = {
  zh: {
    prev: '← 上一步',
    next: '下一步 →',
    reset: '重置',
    scoreLabel: '事後評測分數（系統不可見）',
    harnessState: '目前執行外殼狀態',
    libraryState: '改殼經驗庫 Rₜ 狀態',
    budgetTitle: '探索預算算力帳試算器（k = 1 → 5）',
    budgetHint: '拖曳滑桿比較相同預算下，平行遞迴 vs. 序列遞迴的執行器實跑次數與編輯器數量',
    modeParallel: '平行遞迴（寬度海選＋共享證據池）',
    modeSeq: '序列遞迴（深度接力＋檢查點回滾）',
    rollouts: '執行器總 Rollout',
    editors: '改殼編輯器 (INV+DOM)',
    composers: '外殼合成器',
    selector: '盲選裁判',
    steps: [
      {
        tag: 'Step 0 · 任務重置',
        title: '每題重置回乾淨的初始外殼 H₀，先跑基準 Rollout',
        score: '43.1 分',
        scoreDelta: '基準起點',
        harness: 'H₀（乾淨基準外殼，無上題特化補丁）',
        library: 'Rₜ（凍結唯讀，掛載於 context/library/）',
        body: '面對 JobBench 影視製片對帳任務（Producers task1），系統絕不繼承上一題的特化外殼，而是重置回 H₀ 實跑一次基準。雖然系統全程看不到 43.1 分，但基準軌跡 e⁰ 清楚暴露兩大缺陷：寫數字前沒跨檔核對來源，寫出 Excel 後也沒重開驗證。',
        diff: ['baseline: 0 edits (clean H₀)', 'trace e⁰: missing cross-file check', 'trace e⁰: output files never reopened'],
      },
      {
        tag: 'Step 1 · Propose 分軌提案',
        title: '拆分 INV 通則流程派 vs. DOM 領域專業派，各自提案',
        score: '提案階段',
        scoreDelta: '產生 2 套候選',
        harness: '候選 H_INV（改 C2 + C7）｜ 候選 H_DOM（改 C6 + C4）',
        library: 'Rₜ（提供過往實證元件與教訓供查閱）',
        body: '不派單一全能編輯器，避免把流程與領域混改。INV 派只在 guardrails.md（C2）加入盤點與重開驗收規則，並寫 verify_outputs.py（C7）抓空白公式；DOM 派建立對帳 SKILL.md（C6）定義權威表層級，並在 tool_guidance.md（C4）提醒先剝除 "$50" 字串符號。',
        diff: ['+ [INV] C2 guardrails.md: inventory & reopen check', '+ [INV] C7 scripts/verify_outputs.py', '+ [DOM] C6 skills/reconcile/SKILL.md', '+ [DOM] C4 tool_guidance.md: strip "$" & ","'],
      },
      {
        tag: 'Step 2 · Probe 受控探測',
        title: '相同凍結模型與環境下實跑候選，製造客觀行為對比',
        score: '探測中',
        scoreDelta: '無需標準答案',
        harness: '同一凍結模型 M 分別實跑 H_INV 與 H_DOM',
        library: 'Rₜ（保持凍結）',
        body: '由於開放世界沒有標準答案，系統用「控制變因 A/B 實跑」取代盲猜。並列比對基準軌跡 e⁰ 與兩條探測軌跡後，直接觀測到模型真的執行了跨檔核對與公式驗收，且沒有發生提早耗盡步數或空交卷等副作用。',
        diff: ['probe(H_INV): verify_outputs.py caught blank formulas ✓', 'probe(H_DOM): "$50" parsing error eliminated ✓', 'safety check: no empty deliverables ✓'],
      },
      {
        tag: 'Step 3 · Compose 證據合成',
        title: '外殼合成器只合併有軌跡證據的改動，重跑交卷',
        score: '77.8 分',
        scoreDelta: '+34.7 分！',
        harness: 'H*ₜ = H₀ + C2 + C4 + C6 + C7（四項皆具實證）',
        library: 'Rₜ（準備寫入步驟紀錄 Dₜ）',
        body: '合成器同時檢視基準軌跡、diff 與探測軌跡，拒絕空泛理由（證據不足寧可選 KEEP_BASE）。本案 4 項改動皆有明確行為改善證據，合成重跑後模型成功補齊備忘錄章節並完成對帳，分數由 43.1 躍升至 77.8。',
        diff: ['decision: MERGE(C2, C4, C6, C7) -> H*ₜ', 're-run deliverable: memo complete + reconciled', 'score: 43.1 -> 77.8 (+34.7)'],
      },
      {
        tag: 'Step 4 · Reflect 改殼層遞迴',
        title: '經驗反思器逐元件歸因，Append-only 沉澱至 Rₜ₊₁',
        score: '交卷完成',
        scoreDelta: '經驗庫 +1',
        harness: '下題 t+1 將再度重置回乾淨 H₀',
        library: 'Rₜ₊₁（新增獨立資料夾：H*ₜ 實檔 + EXPERIENCE.md）',
        body: '反思器不以盲選勝負論英雄，逐元件標記 helped / hurt / confounded（若同時改多元件無法隔離功勞就老實標 confounded，證據不足輸出 NO_ENTRY）。通過檢驗的可執行元件樹與教訓以 append-only 存入 context/library/，供下一題安全重用。',
        diff: ['<edits> C2: helped | C6: helped | C7: helped', 'append: context/library/entry_t/harness/ (real files)', 'append: context/library/entry_t/EXPERIENCE.md'],
      },
    ],
  },
  en: {
    prev: '← Prev',
    next: 'Next →',
    reset: 'Reset',
    scoreLabel: 'Offline Eval Score (hidden from system)',
    harnessState: 'Execution Harness State',
    libraryState: 'Improvement Library Rₜ',
    budgetTitle: 'Scaling Budget Compute Calculator (k = 1 → 5)',
    budgetHint: 'Slide k to compare total executor rollouts, editors, and composers across Parallel vs. Sequential recursion',
    modeParallel: 'Parallel Recursion (Pool-and-Aggregate)',
    modeSeq: 'Sequential Recursion (Iterative Checkpoints)',
    rollouts: 'Executor Rollouts',
    editors: 'Harness Editors (INV+DOM)',
    composers: 'Harness Composers',
    selector: 'Final Blind Selector',
    steps: [
      {
        tag: 'Step 0 · Reset to H₀',
        title: 'Reset to clean base harness H₀ and run baseline rollout',
        score: '43.1',
        scoreDelta: 'Baseline',
        harness: 'H₀ (clean base harness, zero carry-over patches)',
        library: 'Rₜ (frozen read-only at context/library/)',
        body: 'On JobBench Producers task1, HARNESS² never inherits the previous task’s patched harness. It resets to H₀ and runs a baseline rollout. Although the 43.1 score is hidden, trace e⁰ exposes two clear flaws: no cross-file reconciliation and outputs are never reopened.',
        diff: ['baseline: 0 edits (clean H₀)', 'trace e⁰: missing cross-file check', 'trace e⁰: output files never reopened'],
      },
      {
        tag: 'Step 1 · Propose (Scoped)',
        title: 'Split INV (procedural) vs. DOM (domain) editors to propose diffs',
        score: 'Proposing',
        scoreDelta: '2 candidates',
        harness: 'H_INV (C2 + C7) | H_DOM (C6 + C4)',
        library: 'Rₜ (consulted for verified past components)',
        body: 'Instead of one monolithic editor, INV targets workflow (guardrails.md C2 + verify_outputs.py C7 to catch blank formulas), while DOM targets domain rules (reconciliation SKILL.md C6 + tool_guidance.md C4 to strip "$50" currency symbols).',
        diff: ['+ [INV] C2 guardrails.md: inventory & reopen check', '+ [INV] C7 scripts/verify_outputs.py', '+ [DOM] C6 skills/reconcile/SKILL.md', '+ [DOM] C4 tool_guidance.md: strip "$" & ","'],
      },
      {
        tag: 'Step 2 · Probe (Controlled)',
        title: 'Run candidates under identical frozen model to create behavioral contrast',
        score: 'Probing',
        scoreDelta: 'No ground truth',
        harness: 'Frozen model M executes H_INV and H_DOM in same container',
        library: 'Rₜ (remains frozen)',
        body: 'Without ground-truth verifiers, HARNESS² runs a controlled A/B probe. Comparing candidate traces directly against e⁰ confirms the new checks actually trigger and do not cause empty deliverables.',
        diff: ['probe(H_INV): verify_outputs.py caught blank formulas ✓', 'probe(H_DOM): "$50" parsing error eliminated ✓', 'safety check: no empty deliverables ✓'],
      },
      {
        tag: 'Step 3 · Compose (Evidence)',
        title: 'Merge only trajectory-backed edits (or KEEP_BASE) and re-run',
        score: '77.8',
        scoreDelta: '+34.7 pts!',
        harness: 'H*ₜ = H₀ + C2 + C4 + C6 + C7',
        library: 'Rₜ (full trace log Dₜ recorded)',
        body: 'The Composer inspects baseline, diffs, and probe traces, rejecting speculative changes (KEEP_BASE is encouraged if evidence is weak). All four edits show concrete gains; re-running lifts the score from 43.1 to 77.8.',
        diff: ['decision: MERGE(C2, C4, C6, C7) -> H*ₜ', 're-run deliverable: memo complete + reconciled', 'score: 43.1 -> 77.8 (+34.7)'],
      },
      {
        tag: 'Step 4 · Reflect (Library)',
        title: 'Attribute per-component impact and append verified assets to Rₜ₊₁',
        score: 'Submitted',
        scoreDelta: 'Library +1',
        harness: 'Next task t+1 resets cleanly to H₀ again',
        library: 'Rₜ₊₁ (append-only: real H*ₜ tree + EXPERIENCE.md)',
        body: 'The Reflector tags each edit as helped / hurt / no effect / confounded—refusing to fabricate causality—and appends executable files plus EXPERIENCE.md to context/library/ only when solid contrast exists (otherwise NO_ENTRY).',
        diff: ['<edits> C2: helped | C6: helped | C7: helped', 'append: context/library/entry_t/harness/ (real files)', 'append: context/library/entry_t/EXPERIENCE.md'],
      },
    ],
  },
};

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  let stepIdx = 0;
  let kVal = 3;

  const styleId = 'dso-rl-widget-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .rl-wrap { display: flex; flex-direction: column; gap: 18px; font-family: var(--font-sans); }
      .rl-stepper-bar { display: flex; flex-wrap: wrap; gap: 6px; }
      .rl-step-pill {
        flex: 1 1 88px; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border);
        background: var(--bg-page); color: var(--text-secondary); font-size: 0.76rem; font-weight: 700;
        cursor: pointer; text-align: center; font-family: inherit; transition: all 0.15s ease;
      }
      .rl-step-pill:hover { border-color: var(--accent-border); color: var(--text-heading); }
      .rl-step-pill.active { background: var(--accent); border-color: var(--accent); color: #ffffff; }
      .rl-stage {
        border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page);
        padding: 16px; display: flex; flex-direction: column; gap: 12px;
      }
      .rl-stage-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
      .rl-stage-title { margin: 0; font-size: 1.02rem; font-weight: 800; color: var(--text-heading); line-height: 1.35; }
      .rl-score-badge {
        display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: var(--radius-sm);
        background: var(--bg-surface); border: 1px solid var(--accent-border); font-family: var(--font-mono);
        font-size: 0.82rem; font-weight: 800; color: var(--accent);
      }
      .rl-score-badge.gain { background: var(--emerald-bg); border-color: var(--emerald-border); color: var(--emerald); }
      .rl-state-grid { display: grid; grid-template-columns: 1fr; gap: 8px; }
      @media (min-width: 600px) { .rl-state-grid { grid-template-columns: 1fr 1fr; } }
      .rl-state-card { background: var(--bg-surface); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 9px 11px; }
      .rl-state-label { font-size: 0.7rem; font-weight: 750; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); margin-bottom: 3px; }
      .rl-state-val { font-size: 0.82rem; font-weight: 680; color: var(--text-heading); }
      .rl-body { margin: 0; font-size: 0.88rem; line-height: 1.66; color: var(--text-primary); }
      .rl-diff {
        margin: 0; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--bg-code); color: var(--text-code);
        font-family: var(--font-mono); font-size: 0.77rem; line-height: 1.55; overflow-x: auto;
      }
      .rl-controls { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .rl-btn {
        padding: 7px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border);
        background: var(--bg-surface); color: var(--text-heading); font-size: 0.82rem; font-weight: 700;
        cursor: pointer; font-family: inherit;
      }
      .rl-btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
      .rl-btn.primary { background: var(--accent); border-color: var(--accent); color: #ffffff; }
      .rl-btn.primary:hover:not(:disabled) { background: var(--accent-hover); color: #ffffff; }
      .rl-btn:disabled { opacity: 0.42; cursor: not-allowed; }
      .rl-calc { border-top: 1px solid var(--border); padding-top: 16px; display: flex; flex-direction: column; gap: 10px; }
      .rl-calc-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
      .rl-calc-title { font-size: 0.92rem; font-weight: 800; color: var(--text-heading); }
      .rl-slider-row { display: flex; align-items: center; gap: 12px; }
      .rl-slider-row input[type="range"] { flex: 1; accent-color: var(--accent); cursor: pointer; }
      .rl-k-badge { font-family: var(--font-mono); font-weight: 800; font-size: 0.9rem; color: var(--accent); min-width: 48px; text-align: right; }
      .rl-calc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      @media (min-width: 640px) { .rl-calc-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
      .rl-kpi { background: var(--bg-page); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 12px; text-align: center; }
      .rl-kpi-num { font-family: var(--font-mono); font-size: 1.15rem; font-weight: 800; color: var(--accent); }
      .rl-kpi-lbl { font-size: 0.72rem; color: var(--text-muted); margin-top: 2px; }
      .rl-calc-note { font-size: 0.79rem; color: var(--text-secondary); line-height: 1.5; }
    `;
    document.head.appendChild(s);
  }

  function render() {
    const st = t.steps[stepIdx];
    // For budget k: k baselines + 2k probes + k composed/checkpoint runs = 4k rollouts; 2k editors; k composers; 1 selector if k > 1
    const totalRollouts = 4 * kVal;
    const totalEditors = 2 * kVal;
    const totalComposers = kVal;
    const selectorRuns = kVal > 1 ? 1 : 0;

    rootEl.innerHTML = `
      <div class="rl-wrap">
        <div class="rl-stepper-bar" role="tablist">
          ${t.steps
            .map(
              (s, i) =>
                `<button type="button" class="rl-step-pill${i === stepIdx ? ' active' : ''}" data-step="${i}">${s.tag.split('·')[0].trim()}</button>`
            )
            .join('')}
        </div>

        <div class="rl-stage" aria-live="polite">
          <div class="rl-stage-head">
            <h4 class="rl-stage-title">${st.title}</h4>
            <span class="rl-score-badge${stepIdx === 3 ? ' gain' : ''}">${st.score} · ${st.scoreDelta}</span>
          </div>

          <div class="rl-state-grid">
            <div class="rl-state-card">
              <div class="rl-state-label">${t.harnessState}</div>
              <div class="rl-state-val">${st.harness}</div>
            </div>
            <div class="rl-state-card">
              <div class="rl-state-label">${t.libraryState}</div>
              <div class="rl-state-val">${st.library}</div>
            </div>
          </div>

          <p class="rl-body">${st.body}</p>
          <pre class="rl-diff"><code>${st.diff.join('\n')}</code></pre>

          <div class="rl-controls">
            <button type="button" class="rl-btn" data-action="prev" ${stepIdx === 0 ? 'disabled' : ''}>${t.prev}</button>
            <div style="display:flex;gap:8px;">
              <button type="button" class="rl-btn" data-action="reset">${t.reset}</button>
              <button type="button" class="rl-btn primary" data-action="next" ${stepIdx === t.steps.length - 1 ? 'disabled' : ''}>${t.next}</button>
            </div>
          </div>
        </div>

        <div class="rl-calc">
          <div class="rl-calc-head">
            <span class="rl-calc-title">${t.budgetTitle}</span>
            <span class="rl-k-badge">k = ${kVal}</span>
          </div>
          <div class="rl-slider-row">
            <input type="range" min="1" max="5" step="1" value="${kVal}" data-k-slider aria-label="Budget k">
          </div>
          <div class="rl-calc-grid">
            <div class="rl-kpi"><div class="rl-kpi-num">${totalRollouts}</div><div class="rl-kpi-lbl">${t.rollouts}</div></div>
            <div class="rl-kpi"><div class="rl-kpi-num">${totalEditors}</div><div class="rl-kpi-lbl">${t.editors}</div></div>
            <div class="rl-kpi"><div class="rl-kpi-num">${totalComposers}</div><div class="rl-kpi-lbl">${t.composers}</div></div>
            <div class="rl-kpi"><div class="rl-kpi-num">${selectorRuns}</div><div class="rl-kpi-lbl">${t.selector}</div></div>
          </div>
          <div class="rl-calc-note">
            ${
              lang === 'en'
                ? `At k = ${kVal}, both Parallel (${kVal} base + ${2 * kVal} probes + ${kVal} composed) and Sequential (${kVal} base + ${kVal}×(2 probes + 1 checkpoint)) spend exactly <strong>${totalRollouts} executor rollouts</strong>.`
                : `在 k = ${kVal} 時，平行（${kVal} 基準＋${2 * kVal} 探測＋${kVal} 合成實跑）與序列（${kVal} 基準＋${kVal}×(2 探測＋1 檢查點)）皆消耗恰好 <strong>${totalRollouts} 次執行器 rollout</strong>。`
            }
          </div>
        </div>
      </div>
    `;

    rootEl.querySelectorAll('[data-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stepIdx = parseInt(btn.getAttribute('data-step'), 10);
        render();
      });
    });

    rootEl.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-action');
        if (act === 'prev' && stepIdx > 0) stepIdx -= 1;
        else if (act === 'next' && stepIdx < t.steps.length - 1) stepIdx += 1;
        else if (act === 'reset') stepIdx = 0;
        render();
      });
    });

    const slider = rootEl.querySelector('[data-k-slider]');
    if (slider) {
      slider.addEventListener('input', (e) => {
        kVal = parseInt(e.target.value, 10) || 1;
        render();
      });
    }
  }

  render();
}
