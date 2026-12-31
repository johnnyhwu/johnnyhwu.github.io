/**
 * Interactive Handoff Timing Simulator for AgentBaton (arXiv:2610.35959)
 * Tab 1: Compare Capable->Efficient vs Efficient->Capable handoff progress on DeepSWE v1.1,
 *        with AgentBaton 2B detector checkpoints, context-transfer policy, and local-compute caveat.
 * Tab 2: Inspect the 3 readiness signals across the paper's 3 real case studies
 *        (write-compressor, IPython session bundle, Raman fitting).
 */

const BASELINES = {
  kimi: {
    name: 'Kimi K3',
    soloAcc: 73.5,
    soloCost: 4.73,
    transferStrongToCheap: 'in-context',
    agentBatonQwen: { acc: 72.6, cost: 1.28 },
    agentBatonLuna: { acc: 77.0, cost: 1.58 },
    // Anchored to article.md (Table 1, Fig 3 best points, Table 3 & progress comparison)
    strongToCheap: [
      { pct: 0, acc: 29.2, cost: 0.0, noteZh: '0%：等於 Qwen3.8-27B 單獨硬解（準確率僅 29.2%）', noteEn: '0%: Qwen3.8-27B alone from scratch (29.2% accuracy).' },
      { pct: 30, acc: 69.9, cost: 1.11, noteZh: '30%：成本已大幅下降，準確率略低於單獨跑基準', noteEn: '30%: Large cost drop, accuracy slightly below solo baseline.' },
      { pct: 45, acc: 72.6, cost: 1.82, sweet: true, noteZh: '45%（重播甜蜜點）：準確率貼近基準，成本降 61.5%', noteEn: '45% (replay sweet spot): near-baseline accuracy, −61.5% API cost.' },
      { pct: 75, acc: 76.1, cost: 3.34, noteZh: '75%：太晚交棒，省錢幅度收斂（仍需花 3.34 美元）', noteEn: '75%: Late handoff; savings shrink ($3.34/task).' },
    ],
    cheapToStrong: [
      { pct: 0, acc: 73.5, cost: 4.73, noteZh: '0%：等於 Kimi K3 從頭單獨跑', noteEn: '0%: Kimi K3 solo from the start.' },
      { pct: 75, acc: 50.4, cost: 2.52, noteZh: '75%（日誌檔傳遞）：晚接手準確率重挫 23.1 pp；若改用整段對話更慘（37.2% / $5.76）', noteEn: '75% (logfile): late rescue drops 23.1 pp; in-context is even worse (37.2% / $5.76).' },
    ],
  },
  gpt: {
    name: 'GPT-5.6 Sol',
    soloAcc: 68.1,
    soloCost: 5.32,
    transferStrongToCheap: 'logfile',
    agentBatonQwen: { acc: 60.2, cost: 1.02 },
    agentBatonLuna: { acc: 67.3, cost: 1.39 },
    strongToCheap: [
      { pct: 0, acc: 29.2, cost: 0.0, noteZh: '0%：Qwen3.8-27B 單獨跑（29.2%）', noteEn: '0%: Qwen3.8-27B solo (29.2%).' },
      { pct: 30, acc: 56.6, cost: 1.25, noteZh: '30%：交棒過早，GPT 未完成足夠鋪路，準確率掉 11.5 pp', noteEn: '30%: Too early; GPT has not localized enough, dropping 11.5 pp.' },
      { pct: 60, acc: 67.3, cost: 2.77, sweet: true, noteZh: '60%（重播甜蜜點）：貼近基準，成本降 47.9%', noteEn: '60% (replay sweet spot): near-baseline accuracy, −47.9% API cost.' },
      { pct: 75, acc: 67.3, cost: 3.65, noteZh: '75%：準確率持平，但多花近 0.9 美元', noteEn: '75%: Same accuracy as 60%, but ~$0.90 more expensive.' },
    ],
    cheapToStrong: [
      { pct: 0, acc: 68.1, cost: 5.32, noteZh: '0%：GPT-5.6 Sol 從頭單獨跑', noteEn: '0%: GPT-5.6 Sol solo.' },
      { pct: 30, acc: 70.8, cost: 5.00, sweet: true, noteZh: '30%（日誌檔傳遞，省→強最佳點）：準確率守住，但 API 成本只省 6.1%（強模型仍得重讀與善後）', noteEn: '30% (logfile, best efficient→capable point): accuracy holds, but API cost drops only 6.1%.' },
    ],
  },
  glm: {
    name: 'GLM-5.3',
    soloAcc: 61.1,
    soloCost: 3.16,
    transferStrongToCheap: 'in-context',
    agentBatonQwen: { acc: 58.4, cost: 0.49 },
    agentBatonLuna: { acc: 66.4, cost: 0.83 },
    strongToCheap: [
      { pct: 0, acc: 29.2, cost: 0.0, noteZh: '0%：Qwen3.8-27B 單獨跑（29.2%）', noteEn: '0%: Qwen3.8-27B solo (29.2%).' },
      { pct: 30, acc: 61.1, cost: 0.56, sweet: true, noteZh: '30%（重播甜蜜點）：與基準完全持平，成本降 82.4%', noteEn: '30% (replay sweet spot): matches solo accuracy with −82.4% API cost.' },
      { pct: 75, acc: 62.8, cost: 2.07, noteZh: '75%：準確率略升，但成本已是 30% 的近 4 倍', noteEn: '75%: Slightly higher accuracy, but nearly 4× the cost of 30%.' },
    ],
    cheapToStrong: [
      { pct: 0, acc: 61.1, cost: 3.16, noteZh: '0%：GLM-5.3 從頭單獨跑', noteEn: '0%: GLM-5.3 solo.' },
      { pct: 75, acc: 53.1, cost: 1.90, noteZh: '75%（省→強）：太晚交棒，強模型接手也救不回基準準確率', noteEn: '75% (efficient→capable): handing off late drags accuracy below solo baseline.' },
    ],
  },
};

const CASES = [
  {
    id: 'compressor',
    titleZh: '壓縮器（write-compressor）',
    titleEn: 'write-compressor',
    meta: 'Terminal-Bench 2.1 · GLM-5.3 → Qwen3.8-27B',
    earlyPct: '30%',
    readyPct: '45%',
    early: {
      s1: true,
      s2: false,
      s3: false,
      statusZh: '失敗（FAIL）：Qwen 無法產出正確解壓的檔案',
      statusEn: 'FAIL: Qwen fails to produce a valid compressed file',
      detailZh: '編碼器已能產出壓縮檔（① 成立），但只知道「解壓會當掉」，整條壓縮流程都可能有問題（②③ 未成立）。',
      detailEn: 'An encoder produces output (① met), but decompression just crashes—the fault could be anywhere in the pipeline (②③ unmet).',
    },
    ready: {
      s1: true,
      s2: true,
      s3: true,
      statusZh: '成功（PASS）：Qwen 重寫編碼器，2370 bytes 檔案解壓完全正確',
      statusEn: 'PASS: Qwen reimplements the encoder; 2,370-byte file decompresses cleanly',
      detailZh: '關鍵反直覺：45% 時交出去的編碼器「仍然是壞的」！但強模型已追到第一個 token 就錯，把問題鎖定在 sign bit 處理與算術編碼（①②③ 全成立）。',
      detailEn: 'Key insight: the encoder is STILL broken at 45%! Yet the strong model traced the mismatch to the first token (sign-bit handling & arithmetic coding), satisfying all 3 signals.',
    },
  },
  {
    id: 'ipython',
    titleZh: 'IPython 打包（session bundle）',
    titleEn: 'IPython session bundle',
    meta: 'DeepSWE v1.1 · GPT-5.6 Sol → Qwen3.8-27B',
    earlyPct: '45%',
    readyPct: '60%',
    early: {
      s1: true,
      s2: true,
      s3: false,
      statusZh: '失敗（FAIL）：Qwen 繼續實作，但路徑含空格的 bug 沒解掉',
      statusEn: 'FAIL: Qwen continues implementing but leaves the quoted-path bug unresolved',
      detailZh: '已有實作與測試，但含空格的引用路徑仍會失敗，論文將此視為剩餘工作尚未收斂（③ 未成立）。',
      detailEn: 'Implementation and tests exist, but quoted paths with spaces still fail—remaining work is not yet scoped (③ unmet).',
    },
    ready: {
      s1: true,
      s2: true,
      s3: true,
      statusZh: '成功（PASS）：Qwen 檢查繼承的修改並補跑測試後通過',
      statusEn: 'PASS: Qwen reviews inherited changes, runs extra tests, and passes',
      detailZh: '強模型先重現並修掉引用路徑正規化問題，剩下的驗證與收尾工作已收斂（①②③ 全成立）。',
      detailEn: 'The strong model reproduces and fixes quote normalization; only scoped verification remains (all 3 signals met).',
    },
  },
  {
    id: 'raman',
    titleZh: 'Raman 光譜擬合',
    titleEn: 'Raman fitting',
    meta: 'Terminal-Bench 2.1 · GPT-5.6 Sol → Qwen3.8-27B',
    earlyPct: '30%',
    readyPct: '45%',
    early: {
      s1: false,
      s2: false,
      s3: false,
      statusZh: '失敗（FAIL）：Qwen 在錯誤的座標系下擬合波峰',
      statusEn: 'FAIL: Qwen fits peaks in the wrong coordinate system',
      detailZh: '只檢查了資料，橫軸座標的物理意義還沒弄清楚，因此根本不知道該套什麼換算。',
      detailEn: 'Data was inspected, but the horizontal coordinate meaning is unknown—Qwen fits in the wrong coordinate system.',
    },
    ready: {
      s1: true,
      s2: true,
      s3: true,
      statusZh: '成功（PASS）：Qwen 套用已驗證的換算關係完成波峰擬合',
      statusEn: 'PASS: Qwen applies the validated transform and completes peak fitting',
      detailZh: '強模型透過分析腳本驗證出 x = 10⁷ / x_raw（波長轉波數）並有初步擬合結果，剩下的是明確的局部計算（①②③ 全成立）。',
      detailEn: 'The strong model validates x = 10⁷ / x_raw via an analysis script and initial fit; remaining work is well-scoped (all 3 signals met).',
    },
  },
];

const COPY = {
  zh: {
    tabSim: '1. 交棒時機與方向模擬',
    tabCases: '2. 三徵兆就緒案例檢核',
    dirLabel: '交棒方向',
    dirS2C: '強 → 省（先難後易）',
    dirC2S: '省 → 強（先易後難）',
    modelLabel: '強模型（DeepSWE v1.1，113 題）',
    checkpointLabel: '選擇交棒切點',
    useDetector: '改看 AgentBaton（2B 線上偵測器）',
    accLabel: '準確率（vs 單獨跑）',
    costLabel: '每題 API 成本',
    saveLabel: 'API 成本降幅',
    transferLabel: '論文採用的交接方式',
    inContext: '整段對話傳遞（In-context）',
    logfile: '日誌檔傳遞（Logfile .jsonl）',
    detectorTag: 'AgentBaton 實測（不偷看總輪數）',
    detectorCompare: '同一個 2B 偵測器換成付費的 GPT-5.6 Luna 接手：',
    caveat: '邊界提醒：Qwen3.8-27B 與 2B 偵測器的本地 GPU 算力在論文 API 成本中記為 $0；所有數字皆為單次執行（n=113，單次二項標準誤約 ±4.4 pp）。',
    caseLabel: '選擇論文案例',
    earlyBtn: '較早切點（不該交）',
    readyBtn: '就緒切點（可以交）',
    s1: '① 有實質成果',
    s2: '② 有真實回饋',
    s3: '③ 剩餘工作已收斂',
    met: '成立',
    unmet: '未成立',
  },
  en: {
    tabSim: '1. Handoff Timing & Direction',
    tabCases: '2. 3-Signal Readiness Cases',
    dirLabel: 'Handoff Direction',
    dirS2C: 'Capable → Efficient',
    dirC2S: 'Efficient → Capable',
    modelLabel: 'Capable Model (DeepSWE v1.1, n=113)',
    checkpointLabel: 'Select Handoff Checkpoint',
    useDetector: 'Compare AgentBaton (2B Online Detector)',
    accLabel: 'Accuracy (vs. Solo)',
    costLabel: 'Mean API Cost / Task',
    saveLabel: 'API Cost Reduction',
    transferLabel: 'Paper Context-Transfer Policy',
    inContext: 'In-context transfer',
    logfile: 'Logfile transfer (.jsonl)',
    detectorTag: 'AgentBaton Online Result (no oracle total turns)',
    detectorCompare: 'Same 2B detector handing off to paid GPT-5.6 Luna:',
    caveat: 'Caveat: Local GPU compute for Qwen3.8-27B and the 2B detector is billed as $0 in paper API cost; all numbers are single-run (n=113, binomial SE ≈ ±4.4 pp).',
    caseLabel: 'Select Paper Case Study',
    earlyBtn: 'Early Checkpoint (Do Not Hand Off)',
    readyBtn: 'Ready Checkpoint (Safe to Hand Off)',
    s1: '① Substantive Artifact',
    s2: '② Grounded Feedback',
    s3: '③ Scoped Remainder',
    met: 'Met',
    unmet: 'Not met',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const isEn = lang === 'en';
  const t = COPY[isEn ? 'en' : 'zh'];

  let tab = 'sim';
  let direction = 's2c';
  let modelKey = 'kimi';
  let pointIdx = 2; // default to sweet spot on Kimi s2c (45%)
  let showDetector = false;

  let caseId = 'compressor';
  let caseStage = 'ready';

  function btnStyle(active, tone) {
    const bg = active ? (tone || 'var(--accent)') : 'var(--bg-surface)';
    const fg = active ? '#fff' : 'var(--text-primary)';
    return `padding:6px 12px;border-radius:8px;border:1px solid ${active ? 'transparent' : 'var(--border)'};cursor:pointer;font-size:0.84rem;font-weight:600;background:${bg};color:${fg};transition:all .15s;`;
  }

  function render() {
    const m = BASELINES[modelKey];
    const points = direction === 's2c' ? m.strongToCheap : m.cheapToStrong;
    if (pointIdx >= points.length) pointIdx = points.length - 1;
    const pt = points[pointIdx];

    let acc = pt.acc;
    let cost = pt.cost;
    let note = isEn ? pt.noteEn : pt.noteZh;
    if (showDetector && direction === 's2c') {
      acc = m.agentBatonQwen.acc;
      cost = m.agentBatonQwen.cost;
      note = isEn
        ? `AgentBaton 2B detector triggers automatically per task (no oracle total turns): ${acc.toFixed(1)}% accuracy at $${cost.toFixed(2)}/task.`
        : `AgentBaton 2B 偵測器依任務狀態逐輪判斷（無須預知總輪數）：準確率 ${acc.toFixed(1)}%，每題 API 成本 $${cost.toFixed(2)}。`;
    }

    const accDelta = acc - m.soloAcc;
    const savePct = m.soloCost > 0 ? ((m.soloCost - cost) / m.soloCost) * 100 : 0;
    const transferMode =
      direction === 'c2s'
        ? t.logfile
        : m.transferStrongToCheap === 'in-context'
          ? t.inContext
          : t.logfile;

    const accTone = accDelta >= -2 ? 'var(--emerald)' : accDelta >= -6 ? 'var(--amber)' : 'var(--rose)';
    const saveTone = savePct >= 45 ? 'var(--emerald)' : savePct >= 15 ? 'var(--amber)' : 'var(--rose)';

    const curCase = CASES.find((c) => c.id === caseId) || CASES[0];
    const st = caseStage === 'ready' ? curCase.ready : curCase.early;

    const sigBadge = (label, ok) => `
      <div style="flex:1;min-width:140px;padding:10px 12px;border-radius:10px;border:1px solid ${ok ? 'var(--emerald)' : 'var(--border)'};background:${ok ? 'rgba(16,185,129,0.08)' : 'var(--bg-surface)'};">
        <div style="font-size:0.84rem;font-weight:700;color:var(--text-heading);">${esc(label)}</div>
        <div style="margin-top:4px;font-size:0.78rem;font-weight:700;color:${ok ? 'var(--emerald)' : 'var(--amber)'};">${ok ? '✓ ' + esc(t.met) : '○ ' + esc(t.unmet)}</div>
      </div>`;

    rootEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div style="display:flex;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--border);padding-bottom:10px;">
          <button type="button" data-act="tab" data-val="sim" style="${btnStyle(tab === 'sim')}">${esc(t.tabSim)}</button>
          <button type="button" data-act="tab" data-val="cases" style="${btnStyle(tab === 'cases')}">${esc(t.tabCases)}</button>
        </div>

        ${
          tab === 'sim'
            ? `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
            <div>
              <div style="font-size:0.78rem;font-weight:700;color:var(--text-muted);margin-bottom:6px;">${esc(t.dirLabel)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                <button type="button" data-act="dir" data-val="s2c" style="${btnStyle(direction === 's2c')}">${esc(t.dirS2C)}</button>
                <button type="button" data-act="dir" data-val="c2s" style="${btnStyle(direction === 'c2s')}">${esc(t.dirC2S)}</button>
              </div>
            </div>
            <div>
              <div style="font-size:0.78rem;font-weight:700;color:var(--text-muted);margin-bottom:6px;">${esc(t.modelLabel)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${Object.entries(BASELINES)
                  .map(
                    ([k, v]) =>
                      `<button type="button" data-act="model" data-val="${k}" style="${btnStyle(modelKey === k)}">${esc(v.name)}</button>`
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div>
            <div style="font-size:0.78rem;font-weight:700;color:var(--text-muted);margin-bottom:6px;">${esc(t.checkpointLabel)}</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              ${points
                .map(
                  (p, idx) =>
                    `<button type="button" data-act="pt" data-val="${idx}" style="${btnStyle(!showDetector && pointIdx === idx)}">${p.pct}%${p.sweet ? ' ★' : ''}</button>`
                )
                .join('')}
              ${
                direction === 's2c'
                  ? `<button type="button" data-act="detector" data-val="1" style="${btnStyle(showDetector, 'var(--emerald)')}">${esc(t.useDetector)}</button>`
                  : ''
              }
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
            <div style="padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-surface);">
              <div style="font-size:0.75rem;color:var(--text-muted);font-weight:600;">${esc(t.accLabel)}</div>
              <div style="font-size:1.35rem;font-weight:800;color:${accTone};margin-top:4px;">${acc.toFixed(1)}%</div>
              <div style="font-size:0.76rem;color:var(--text-muted);margin-top:2px;">${accDelta >= 0 ? '+' : ''}${accDelta.toFixed(1)} pp (solo ${m.soloAcc.toFixed(1)}%)</div>
            </div>
            <div style="padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-surface);">
              <div style="font-size:0.75rem;color:var(--text-muted);font-weight:600;">${esc(t.costLabel)}</div>
              <div style="font-size:1.35rem;font-weight:800;color:var(--text-heading);margin-top:4px;">$${cost.toFixed(2)}</div>
              <div style="font-size:0.76rem;color:var(--text-muted);margin-top:2px;">solo $${m.soloCost.toFixed(2)}</div>
            </div>
            <div style="padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-surface);">
              <div style="font-size:0.75rem;color:var(--text-muted);font-weight:600;">${esc(t.saveLabel)}</div>
              <div style="font-size:1.35rem;font-weight:800;color:${saveTone};margin-top:4px;">${savePct >= 0 ? '−' : '+'}${Math.abs(savePct).toFixed(1)}%</div>
              <div style="font-size:0.76rem;color:var(--text-muted);margin-top:2px;">${esc(transferMode)}</div>
            </div>
          </div>

          <div style="padding:11px 14px;border-radius:10px;border-left:3px solid var(--accent);background:var(--bg-surface);font-size:0.86rem;line-height:1.55;color:var(--text-primary);">
            ${esc(note)}
            ${
              showDetector && direction === 's2c'
                ? `<div style="margin-top:6px;font-weight:600;color:var(--text-heading);">${esc(t.detectorCompare)} ${m.agentBatonLuna.acc.toFixed(1)}% / $${m.agentBatonLuna.cost.toFixed(2)} (−${(((m.soloCost - m.agentBatonLuna.cost) / m.soloCost) * 100).toFixed(1)}%)</div>`
                : ''
            }
          </div>

          <div style="font-size:0.76rem;color:var(--text-muted);line-height:1.5;">${esc(t.caveat)}</div>
        `
            : `
          <div>
            <div style="font-size:0.78rem;font-weight:700;color:var(--text-muted);margin-bottom:6px;">${esc(t.caseLabel)}</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${CASES.map(
                (c) =>
                  `<button type="button" data-act="case" data-val="${c.id}" style="${btnStyle(caseId === c.id)}">${esc(isEn ? c.titleEn : c.titleZh)}</button>`
              ).join('')}
            </div>
            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:6px;">${esc(curCase.meta)}</div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" data-act="stage" data-val="early" style="${btnStyle(caseStage === 'early', 'var(--amber)')}">${esc(curCase.earlyPct)} · ${esc(t.earlyBtn)}</button>
            <button type="button" data-act="stage" data-val="ready" style="${btnStyle(caseStage === 'ready', 'var(--emerald)')}">${esc(curCase.readyPct)} · ${esc(t.readyBtn)}</button>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:10px;">
            ${sigBadge(t.s1, st.s1)}
            ${sigBadge(t.s2, st.s2)}
            ${sigBadge(t.s3, st.s3)}
          </div>

          <div style="padding:12px 14px;border-radius:10px;border-left:3px solid ${caseStage === 'ready' ? 'var(--emerald)' : 'var(--amber)'};background:var(--bg-surface);">
            <div style="font-weight:700;font-size:0.9rem;color:${caseStage === 'ready' ? 'var(--emerald)' : 'var(--amber)'};">${esc(isEn ? st.statusEn : st.statusZh)}</div>
            <div style="margin-top:6px;font-size:0.86rem;line-height:1.55;color:var(--text-primary);">${esc(isEn ? st.detailEn : st.detailZh)}</div>
          </div>
        `
        }
      </div>
    `;
  }

  rootEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const val = btn.dataset.val;
    if (act === 'tab') {
      tab = val;
    } else if (act === 'dir') {
      direction = val;
      showDetector = false;
      pointIdx = direction === 's2c' ? 1 : 1;
    } else if (act === 'model') {
      modelKey = val;
      showDetector = false;
      const pts = direction === 's2c' ? BASELINES[modelKey].strongToCheap : BASELINES[modelKey].cheapToStrong;
      const sweetIdx = pts.findIndex((p) => p.sweet);
      pointIdx = sweetIdx >= 0 ? sweetIdx : 0;
    } else if (act === 'pt') {
      showDetector = false;
      pointIdx = Number(val);
    } else if (act === 'detector') {
      showDetector = true;
    } else if (act === 'case') {
      caseId = val;
      caseStage = 'ready';
    } else if (act === 'stage') {
      caseStage = val;
    }
    render();
  });

  render();
}
