/**
 * Widget 1: FHA vs EoCC vs SAC context trajectory simulator + 6-field handoff brief explorer.
 * Mechanisms follow "You don't need long context" (arXiv:2611.05306):
 * - FHA accumulates full history monotonically.
 * - EoCC compacts when usage crosses threshold (e.g. 24K in 32K/24K), briefly spikes while writing
 *   the handoff brief, then starts a fresh conversation with Task + Brief.
 * - SAC resets after every single action (2 LLM calls per action: action + state update).
 * Per-step token increments and brief size are illustrative assumptions for visualizing the curve shape.
 */

const PRESETS = [
  { id: '32k', label: '32K / 24K', limit: 32, thresh: 24 },
  { id: '16k', label: '16K / 12K', limit: 16, thresh: 12 },
  { id: '48k', label: '48K / 40K', limit: 48, thresh: 40 },
];

const STEP_GROWTH = [2.1, 3.4, 1.8, 2.9, 4.1, 2.2, 3.0, 1.9, 3.6, 2.4, 2.8, 3.3, 1.7, 2.6, 3.1, 2.0, 2.5, 3.2];
const BASE_TASK = 2.4;
const BRIEF_SIZE = 2.2;
const WRITE_OVERHEAD = 2.8;

function simulateRegimes(limitK, threshK, steps) {
  const fha = [BASE_TASK];
  const eocc = [BASE_TASK];
  const sac = [BASE_TASK];
  let curFha = BASE_TASK;
  let curEocc = BASE_TASK;
  let eoccCompactions = 0;
  let eoccPeak = BASE_TASK;
  let sacPeak = BASE_TASK;

  for (let i = 0; i < steps; i++) {
    const inc = STEP_GROWTH[i % STEP_GROWTH.length];
    curFha += inc;
    fha.push(curFha);

    curEocc += inc;
    if (curEocc >= threshK) {
      const spike = Math.min(limitK, curEocc + WRITE_OVERHEAD);
      eoccPeak = Math.max(eoccPeak, spike);
      eoccCompactions += 1;
      curEocc = BASE_TASK + BRIEF_SIZE;
    } else {
      eoccPeak = Math.max(eoccPeak, curEocc);
    }
    eocc.push(curEocc);

    const sacStepPeak = BASE_TASK + BRIEF_SIZE + inc;
    sacPeak = Math.max(sacPeak, sacStepPeak);
    sac.push(sacStepPeak);
  }

  return {
    fha,
    eocc,
    sac,
    fhaPeak: curFha,
    eoccPeak,
    sacPeak,
    eoccCompactions,
    sacCalls: steps * 2,
  };
}

const FIELDS = [
  {
    key: 'goal',
    zh: { name: '1. 目標', what: '一句話定義最終要達成的結果', ex: '讓 parse_date("2024-01-01+08:00") 不再崩潰，且原有測試全過。' },
    en: { name: '1. Goal', what: 'One line stating the concrete target outcome', ex: 'Make parse_date("2024-01-01+08:00") succeed while keeping all existing tests green.' },
  },
  {
    key: 'facts',
    zh: { name: '2. 已確認的事實', what: '精確路徑、指令、錯誤與觀察值；「已驗證」與「未驗證猜測」分開寫', ex: '錯誤在 utils/dates.py:42；（未驗證）格式字串可能少了 %z。' },
    en: { name: '2. Confirmed Facts', what: 'Exact paths, commands, observations and errors; separate verified facts from guesses', ex: 'Crash at utils/dates.py:42; (unverified) format string may be missing %z.' },
  },
  {
    key: 'edits',
    zh: { name: '3. 已做的修改', what: '改了哪些檔案、改了什麼、是否已驗證', ex: 'dates.py 新增 %z 分支，尚未跑完整測試。' },
    en: { name: '3. Edits Made', what: 'Which files changed, what changed, and whether verified', ex: 'Added %z branch in dates.py; full suite not yet re-run.' },
  },
  {
    key: 'verify',
    zh: { name: '4. 驗證紀錄', what: '跑過的檢查、結果與遇到的障礙', ex: 'pytest tests/test_dates.py：2 個失敗，原因是時區比較。' },
    en: { name: '4. Verification Log', what: 'Checks executed, pass/fail outcomes, and blockers', ex: 'pytest tests/test_dates.py: 2 failures on timezone-aware comparison.' },
  },
  {
    key: 'deadends',
    zh: { name: '5. 死路（最關鍵）', what: '試過但行不通的做法——舊對話丟掉後，這欄防止下一班重蹈覆轍', ex: '不能改用 dateutil：執行環境禁止安裝外部套件。' },
    en: { name: '5. Dead Ends (Critical)', what: 'Approaches that failed—prevents the next shift from repeating them after history is dropped', ex: 'Cannot switch to dateutil: environment blocks installing new packages.' },
  },
  {
    key: 'plan',
    zh: { name: '6. 剩餘計畫', what: '依序排列的待辦、下一個具體指令、明確的完成條件', ex: '下一步修時區比較；完成條件為 test_dates 全過且重現腳本成功。' },
    en: { name: '6. Remaining Plan', what: 'Ordered next steps, next concrete command, and done criteria', ex: 'Next: normalize tz before comparison; done when test_dates and repro script pass.' },
  },
];

const COPY = {
  zh: {
    presetLabel: 'EoCC 設定（上限／門檻）',
    stepsLabel: '任務動作步數',
    fha: '全程記錄 FHA',
    eocc: '滿了才交接 EoCC',
    sac: '每步交接 SAC',
    threshLine: 'EoCC 交接門檻',
    peak: '峰值長度',
    compactions: '交接次數',
    llmCalls: '模型呼叫次數',
    callsUnit: '次',
    briefTitle: '交接單對比：流水帳摘要 vs 六欄工作簡報',
    tabBrief: '六欄工作簡報（論文做法）',
    tabSummary: '一般摘要（容易被重複內容帶偏）',
    summaryText: '「先讀了 README，接著 grep parse_date，打開三個檔案，跑了五次測試都失敗，又試著裝 dateutil 失敗，再改了一次格式字串……」——按時間記的流水帳，真正該避開的死路與下一步被埋在細節裡。',
    pointerTip: '關鍵規則：輸出被截斷時不要硬抄內容，只存「用哪個指令可以再撈回來」（存指標，不存原文）。',
    note: '示意模擬：以固定每步增量模擬三種機制的曲線形狀（單位 K tokens），用於理解交接時機與峰值差異，非論文實測軌跡。',
  },
  en: {
    presetLabel: 'EoCC setting (limit / threshold)',
    stepsLabel: 'Agent action steps',
    fha: 'Full History (FHA)',
    eocc: 'End-of-Conv (EoCC)',
    sac: 'Single-Action (SAC)',
    threshLine: 'EoCC threshold',
    peak: 'Peak context',
    compactions: 'Compactions',
    llmCalls: 'LLM calls',
    callsUnit: 'calls',
    briefTitle: 'Handoff Comparison: Summary vs 6-Field Work Brief',
    tabBrief: '6-Field Work Brief (Paper)',
    tabSummary: 'Generic Summary (Biased by Repetition)',
    summaryText: '"Read README, grepped parse_date, opened three files, ran tests five times and failed, tried installing dateutil and failed, edited format string again..." — A chronological log that buries dead ends and next actions.',
    pointerTip: 'Key rule: when tool output is truncated, do not copy raw text—record the exact command to retrieve it again (store pointers, not blobs).',
    note: 'Illustrative simulation: uses a fixed per-step token sequence (in K tokens) to show curve shapes, peak bounds and compaction counts—not raw paper traces.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const t = COPY[lang === 'en' ? 'en' : 'zh'];
  let presetIdx = 0;
  let steps = 14;
  let mode = 'brief';
  let activeField = 'deadends';

  const wrap = document.createElement('div');
  wrap.className = 'dso-nlc-regime';
  rootEl.innerHTML = '';
  rootEl.appendChild(wrap);

  function render() {
    const p = PRESETS[presetIdx];
    const sim = simulateRegimes(p.limit, p.thresh, steps);
    const maxY = Math.max(sim.fhaPeak * 1.08, p.limit * 1.15);

    const W = 560, H = 200, padL = 42, padR = 16, padT = 16, padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const xOf = (i) => padL + (i / steps) * plotW;
    const yOf = (v) => padT + plotH - (v / maxY) * plotH;
    const poly = (arr) => arr.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

    const threshY = yOf(p.thresh).toFixed(1);
    const yTicks = [0, Math.round(maxY * 0.33), Math.round(maxY * 0.66), Math.round(maxY)];

    const selectedField = FIELDS.find((f) => f.key === activeField) || FIELDS[0];
    const fd = lang === 'en' ? selectedField.en : selectedField.zh;

    wrap.innerHTML = `
      <style>
        .dso-nlc-regime { font-family: var(--font-sans, inherit); color: var(--text-primary); }
        .dso-nlc-controls { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; justify-content: space-between; margin-bottom: 14px; }
        .dso-nlc-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .dso-nlc-label { font-size: 0.82rem; color: var(--text-muted, var(--text-primary)); font-weight: 600; margin-right: 4px; }
        .dso-nlc-btn { padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-primary); font-size: 0.82rem; cursor: pointer; transition: all 0.15s; }
        .dso-nlc-btn[aria-pressed="true"] { background: var(--accent); color: #fff; border-color: var(--accent); font-weight: 600; }
        .dso-nlc-slider-wrap { display: flex; align-items: center; gap: 8px; }
        .dso-nlc-slider-wrap input { width: 110px; accent-color: var(--accent); }
        .dso-nlc-chart-box { background: var(--bg-page); border: 1px solid var(--border); border-radius: 8px; padding: 10px; overflow: hidden; }
        .dso-nlc-svg { width: 100%; height: auto; display: block; }
        .dso-nlc-legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.78rem; margin-top: 8px; color: var(--text-primary); }
        .dso-nlc-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; vertical-align: -1px; }
        .dso-nlc-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 12px 0 16px; }
        @media (max-width: 540px) { .dso-nlc-kpis { grid-template-columns: 1fr; } }
        .dso-nlc-kpi { background: var(--bg-surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
        .dso-nlc-kpi-name { font-size: 0.78rem; font-weight: 700; margin-bottom: 4px; }
        .dso-nlc-kpi-row { font-size: 0.82rem; display: flex; justify-content: space-between; gap: 6px; }
        .dso-nlc-brief { background: var(--bg-surface); border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; }
        .dso-nlc-brief-hd { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 10px; }
        .dso-nlc-brief-title { font-size: 0.88rem; font-weight: 700; color: var(--text-heading); }
        .dso-nlc-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
        .dso-nlc-detail { background: var(--bg-page); border-left: 3px solid var(--accent); padding: 10px 12px; border-radius: 0 6px 6px 0; font-size: 0.85rem; line-height: 1.55; }
        .dso-nlc-detail-ex { margin-top: 6px; font-family: var(--font-mono, monospace); font-size: 0.8rem; opacity: 0.9; }
        .dso-nlc-tip { margin-top: 8px; font-size: 0.78rem; color: var(--amber); font-weight: 500; }
        .dso-nlc-note { margin-top: 10px; font-size: 0.76rem; opacity: 0.78; line-height: 1.45; }
      </style>

      <div class="dso-nlc-controls">
        <div class="dso-nlc-group">
          <span class="dso-nlc-label">${esc(t.presetLabel)}</span>
          ${PRESETS.map((pr, idx) => `<button type="button" class="dso-nlc-btn" data-preset="${idx}" aria-pressed="${idx === presetIdx}">${esc(pr.label)}</button>`).join('')}
        </div>
        <div class="dso-nlc-slider-wrap">
          <label class="dso-nlc-label" for="nlc-steps">${esc(t.stepsLabel)}: <strong>${steps}</strong></label>
          <input id="nlc-steps" type="range" min="6" max="18" step="1" value="${steps}">
        </div>
      </div>

      <div class="dso-nlc-chart-box">
        <svg class="dso-nlc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Context length trajectory">
          ${yTicks.map((tk) => `
            <line x1="${padL}" y1="${yOf(tk).toFixed(1)}" x2="${W - padR}" y2="${yOf(tk).toFixed(1)}" stroke="var(--border)" stroke-width="1" stroke-dasharray="2,3" />
            <text x="${padL - 6}" y="${(yOf(tk) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-primary)" opacity="0.7">${tk}K</text>
          `).join('')}
          <line x1="${padL}" y1="${threshY}" x2="${W - padR}" y2="${threshY}" stroke="var(--amber)" stroke-width="1.4" stroke-dasharray="5,4" />
          <text x="${W - padR - 4}" y="${(parseFloat(threshY) - 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--amber)">${esc(t.threshLine)} (${p.thresh}K)</text>
          <polyline fill="none" stroke="var(--rose)" stroke-width="2.4" points="${poly(sim.fha)}" />
          <polyline fill="none" stroke="var(--accent)" stroke-width="2.4" points="${poly(sim.eocc)}" />
          <polyline fill="none" stroke="var(--emerald)" stroke-width="2.2" points="${poly(sim.sac)}" />
          <text x="${padL}" y="${H - 6}" font-size="10" fill="var(--text-primary)" opacity="0.7">Step 0</text>
          <text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="10" fill="var(--text-primary)" opacity="0.7">Step ${steps}</text>
        </svg>
        <div class="dso-nlc-legend">
          <span><span class="dso-nlc-dot" style="background:var(--rose)"></span>${esc(t.fha)}</span>
          <span><span class="dso-nlc-dot" style="background:var(--accent)"></span>${esc(t.eocc)}</span>
          <span><span class="dso-nlc-dot" style="background:var(--emerald)"></span>${esc(t.sac)}</span>
        </div>
      </div>

      <div class="dso-nlc-kpis">
        <div class="dso-nlc-kpi">
          <div class="dso-nlc-kpi-name" style="color:var(--rose)">${esc(t.fha)}</div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.peak)}</span><strong>${sim.fhaPeak.toFixed(1)}K</strong></div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.compactions)}</span><strong>0</strong></div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.llmCalls)}</span><strong>${steps} ${esc(t.callsUnit)}</strong></div>
        </div>
        <div class="dso-nlc-kpi">
          <div class="dso-nlc-kpi-name" style="color:var(--accent)">${esc(t.eocc)} (${esc(p.label)})</div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.peak)}</span><strong>${sim.eoccPeak.toFixed(1)}K</strong></div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.compactions)}</span><strong>${sim.eoccCompactions}</strong></div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.llmCalls)}</span><strong>${steps + sim.eoccCompactions} ${esc(t.callsUnit)}</strong></div>
        </div>
        <div class="dso-nlc-kpi">
          <div class="dso-nlc-kpi-name" style="color:var(--emerald)">${esc(t.sac)}</div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.peak)}</span><strong>${sim.sacPeak.toFixed(1)}K</strong></div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.compactions)}</span><strong>${steps}</strong></div>
          <div class="dso-nlc-kpi-row"><span>${esc(t.llmCalls)}</span><strong>${sim.sacCalls} ${esc(t.callsUnit)}</strong></div>
        </div>
      </div>

      <div class="dso-nlc-brief">
        <div class="dso-nlc-brief-hd">
          <span class="dso-nlc-brief-title">${esc(t.briefTitle)}</span>
          <div class="dso-nlc-group">
            <button type="button" class="dso-nlc-btn" data-mode="brief" aria-pressed="${mode === 'brief'}">${esc(t.tabBrief)}</button>
            <button type="button" class="dso-nlc-btn" data-mode="summary" aria-pressed="${mode === 'summary'}">${esc(t.tabSummary)}</button>
          </div>
        </div>
        ${mode === 'brief' ? `
          <div class="dso-nlc-chips">
            ${FIELDS.map((f) => {
              const label = lang === 'en' ? f.en.name : f.zh.name;
              return `<button type="button" class="dso-nlc-btn" data-field="${f.key}" aria-pressed="${f.key === activeField}">${esc(label)}</button>`;
            }).join('')}
          </div>
          <div class="dso-nlc-detail">
            <div><strong>${esc(fd.name)}</strong>：${esc(fd.what)}</div>
            <div class="dso-nlc-detail-ex">${esc(fd.ex)}</div>
          </div>
          <div class="dso-nlc-tip">${esc(t.pointerTip)}</div>
        ` : `
          <div class="dso-nlc-detail" style="border-left-color:var(--rose)">
            ${esc(t.summaryText)}
          </div>
        `}
      </div>
      <div class="dso-nlc-note">${esc(t.note)}</div>
    `;

    wrap.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        presetIdx = Number(btn.getAttribute('data-preset'));
        render();
      });
    });
    const slider = wrap.querySelector('#nlc-steps');
    if (slider) {
      slider.addEventListener('input', (e) => {
        steps = Number(e.target.value);
        render();
      });
    }
    wrap.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.getAttribute('data-mode');
        render();
      });
    });
    wrap.querySelectorAll('[data-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeField = btn.getAttribute('data-field');
        render();
      });
    });
  }

  render();
}
