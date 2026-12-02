/**
 * HARNESS² Interactive Widget 1: 8 Editable Harness Components (C1–C8) Explorer
 * Supports zh-tw & en, light & dark themes, and mobile viewports (390px+).
 */

const COPY = {
  zh: {
    filters: [
      { id: 'all', label: '全部元件 (8)' },
      { id: 'always', label: '常駐成本 (Every call)' },
      { id: 'ondemand', label: '按需零常駐 (On-demand)' },
      { id: 'hard', label: '硬性攔截 / 隔離' },
    ],
    costLabel: '常駐 Token 成本',
    ablationLabel: '元件消融實證 (Table 6, k=5)',
    pathLabel: '掛載檔案路徑',
    triggerLabel: '啟動時機',
    roleLabel: '執行期角色',
    caseLabel: '製片對帳案例實戰',
    priorityNote: '設計優先序建議：先用按需 Skills (C6) 與確定性 Scripts (C7)，最後才動常駐 Prompt (C1–C4)。',
    items: [
      {
        id: 'C1',
        name: 'System prompt',
        zhName: '系統提示詞',
        group: 'always',
        path: 'systemprompt.md',
        trigger: 'Every call（每輪必帶）',
        costLevel: 4,
        costText: '高（常駐消耗每輪上下文）',
        ablation: '拔除所有 Prompt 類僅掉 -1.5 分',
        tone: 'amber',
        role: '定義 Agent 角色定位、頂層工作流程與 Skill 的具名觸發條件。每多寫一行都在每輪呼叫中持續付費，應嚴守「加一段就刪一段」紀律。',
        example: '僅保留頂層流程與具名觸發行（例如明確寫出何時載入 reconcile-budget Skill），避免塞入單一案件的欄位特例。',
      },
      {
        id: 'C2',
        name: 'Guardrails',
        zhName: '硬性護欄',
        group: 'always',
        path: 'guardrails.md',
        trigger: 'Every call（每輪必帶）',
        costLevel: 4,
        costText: '高（常駐消耗每輪上下文）',
        ablation: '屬於常駐 Prompt 類（整組拔除 -1.5 分）',
        tone: 'amber',
        role: '宣告不分任務與工具皆成立的底線禁令與必做檢查，防止常見的程序性疏失。',
        example: 'INV 通則派新增硬規則：「動手寫報表前必須先盤點全部輸入檔；交卷前必須重新開啟輸出檔驗證。」',
      },
      {
        id: 'C3',
        name: 'Memory',
        zhName: '長期記憶',
        group: 'always',
        path: 'LongTermMEMORY.md',
        trigger: 'Every call（每輪必帶）',
        costLevel: 4,
        costText: '高（常駐消耗每輪上下文）',
        ablation: '屬於常駐 Prompt 類（整組拔除 -1.5 分）',
        tone: 'amber',
        role: '存放跨任務皆成立的通用領域事實與常識；嚴禁寫入只適用單一案件的硬編碼細節，以免在新任務形成雜訊。',
        example: '記錄通用會計或報表核對原則，而非寫死某一個案的特定場地名稱或單一日期費率。',
      },
      {
        id: 'C4',
        name: 'Tool guidance',
        zhName: '工具使用指引',
        group: 'always',
        path: 'tool_descriptions/tool_guidance.md',
        trigger: 'Every call（每輪必帶）',
        costLevel: 3,
        costText: '中高（常駐工具層指引）',
        ablation: '防止工具呼叫格式錯誤與型別踩坑',
        tone: 'amber',
        role: '規定既有工具的使用時機、參數格式與資料解析避坑守則。',
        example: 'DOM 領域派在此註記：「Excel 儲存格常將金額存成 "$50"、"1,200" 等字串，計算前務必先剝除符號再轉數值。」',
      },
      {
        id: 'C5',
        name: 'Subagents',
        zhName: '獨立子代理',
        group: 'hard',
        path: 'sub_agents/<name>/AGENT.md',
        trigger: 'task tool（呼叫時啟動）',
        costLevel: 2,
        costText: '低常駐（隔離主視窗，按需付費）',
        ablation: '唯一可開獨立推理視窗的元件',
        tone: 'rose',
        role: '將「輸入龐大、輸出精簡」的調查或驗證子任務委派至獨立上下文視窗，只回傳精簡結論，避免主對話視窗被原始日誌淹沒。',
        example: '適合派去掃描數百頁法律條文或大量原始紀錄檔，只帶回結構化核對摘要。',
      },
      {
        id: 'C6',
        name: 'Skills',
        zhName: '按需專業 SOP',
        group: 'ondemand',
        path: 'skills/<name>/SKILL.md',
        trigger: 'skill tool（觸發才載入）',
        costLevel: 1,
        costText: '極低（未觸發時零常駐成本）',
        ablation: '拔除暴跌 -5.3 分（全元件影響最大！）',
        tone: 'emerald',
        role: '封裝特定領域的專業步驟、權威規則與專屬輔助腳本。靜態驗證器規定必須在常駐文字具名觸發行，確保模型知道何時開啟。',
        example: 'DOM 領域派建立對帳 SKILL.md，明確定義排程、場地、人力與預算表衝突時的權威層級與工時上限。',
      },
      {
        id: 'C7',
        name: 'Scripts',
        zhName: '確定性腳本',
        group: 'ondemand',
        path: 'scripts/<name>.py',
        trigger: 'Via bash（按需執行）',
        costLevel: 1,
        costText: '極低（用程式取代 LLM 逐字硬算）',
        ablation: '拔除平均掉 -3.7 分（Office 單項暴跌 -7.4 分！）',
        tone: 'emerald',
        role: '將重複性的格式轉換、數字加總與交付物驗收外包給確定性 Python 程式，徹底消滅 LLM 算錯與漏看。',
        example: 'INV 通則派撰寫 verify_outputs.py，在交卷前自動掃描輸出的 Excel 公式，抓出顯示為空白的未求值儲存格。',
      },
      {
        id: 'C8',
        name: 'Plugin',
        zhName: '中介層掛鉤',
        group: 'hard',
        path: 'plugin/<name>.ts',
        trigger: 'Inside tool loop（強制攔截）',
        costLevel: 1,
        costText: '零常駐提示詞（程式級強制執行）',
        ablation: '模型無法無視的硬性安全網',
        tone: 'purple',
        role: '在模型裁量之外直接攔截每次工具呼叫與回合邊界，根治模型「看過規則卻仍偷懶跳過」的頑疾。',
        example: 'Figure 19 的 deliverable_watchdog.ts：當工具呼叫達 25 次且 output/ 仍為空，強制在工具回傳值尾端附加交卷警告。',
      },
    ],
  },
  en: {
    filters: [
      { id: 'all', label: 'All (8)' },
      { id: 'always', label: 'Always-on (Every call)' },
      { id: 'ondemand', label: 'On-demand (Zero idle)' },
      { id: 'hard', label: 'Hard Hook / Isolation' },
    ],
    costLabel: 'Always-on Token Tax',
    ablationLabel: 'Component Ablation (Table 6, k=5)',
    pathLabel: 'Mounted File Path',
    triggerLabel: 'Activation',
    roleLabel: 'Runtime Role',
    caseLabel: 'Producers Task1 Example',
    priorityNote: 'Design order: reach for on-demand Skills (C6) & deterministic Scripts (C7) first; treat always-on Prompts (C1–C4) as a last resort.',
    items: [
      {
        id: 'C1',
        name: 'System prompt',
        zhName: 'Role & Top Flow',
        group: 'always',
        path: 'systemprompt.md',
        trigger: 'Every call',
        costLevel: 4,
        costText: 'High (paid on every turn)',
        ablation: 'Removing all prompt components: only -1.5 pts',
        tone: 'amber',
        role: 'Sets core persona, top-level workflow, and explicit trigger lines naming when to invoke Skills. Every extra line taxes every turn.',
        example: 'Keeps only high-level workflow and explicit skill trigger lines, never hardcoding single-case exceptions.',
      },
      {
        id: 'C2',
        name: 'Guardrails',
        zhName: 'Hard Constraints',
        group: 'always',
        path: 'guardrails.md',
        trigger: 'Every call',
        costLevel: 4,
        costText: 'High (paid on every turn)',
        ablation: 'Part of prompt group (-1.5 pts combined)',
        tone: 'amber',
        role: 'Universal procedural invariants that hold regardless of task or tool.',
        example: 'INV editor adds: "Inventory all input files before drafting; reopen and verify every output file before submission."',
      },
      {
        id: 'C3',
        name: 'Memory',
        zhName: 'Domain Facts',
        group: 'always',
        path: 'LongTermMEMORY.md',
        trigger: 'Every call',
        costLevel: 4,
        costText: 'High (paid on every turn)',
        ablation: 'Part of prompt group (-1.5 pts combined)',
        tone: 'amber',
        role: 'Durable cross-task domain facts; strictly forbids single-case details that become noise on new tasks.',
        example: 'Stores reusable accounting/reconciliation invariants rather than one-off dates or venue names.',
      },
      {
        id: 'C4',
        name: 'Tool guidance',
        zhName: 'Tool Playbook',
        group: 'always',
        path: 'tool_descriptions/tool_guidance.md',
        trigger: 'Every call',
        costLevel: 3,
        costText: 'Medium-High (always loaded)',
        ablation: 'Prevents parsing & tool-usage pitfalls',
        tone: 'amber',
        role: 'Specifies when to call existing tools and how to avoid edge-case traps.',
        example: 'DOM editor notes: spreadsheet cells store amounts like "$50" or "1,200" as strings—strip formatting before arithmetic.',
      },
      {
        id: 'C5',
        name: 'Subagents',
        zhName: 'Isolated Window',
        group: 'hard',
        path: 'sub_agents/<name>/AGENT.md',
        trigger: 'task tool',
        costLevel: 2,
        costText: 'Zero idle (isolated context)',
        ablation: 'Only component adding a separate context window',
        tone: 'rose',
        role: 'Delegates heavy-input / small-output investigations so raw logs do not pollute the main context window.',
        example: 'Ideal for scanning long contracts or multi-file logs and returning a concise verification digest.',
      },
      {
        id: 'C6',
        name: 'Skills',
        zhName: 'On-Demand SOP',
        group: 'ondemand',
        path: 'skills/<name>/SKILL.md',
        trigger: 'skill tool (on invoke)',
        costLevel: 1,
        costText: 'Minimal (zero cost until invoked)',
        ablation: 'Removing drops -5.3 pts (largest impact!)',
        tone: 'emerald',
        role: 'Encapsulates specialized domain SOPs plus optional bundled scripts. Static validator requires an explicit trigger line in always-on text.',
        example: 'DOM editor creates a reconciliation SKILL.md defining source-of-truth precedence across schedule, crew, and budget sheets.',
      },
      {
        id: 'C7',
        name: 'Scripts',
        zhName: 'Deterministic Code',
        group: 'ondemand',
        path: 'scripts/<name>.py',
        trigger: 'Via bash',
        costLevel: 1,
        costText: 'Minimal (replaces LLM manual math)',
        ablation: 'Removing drops -3.7 pts (-7.4 pts on Office!)',
        tone: 'emerald',
        role: 'Offloads repetitive transformations, arithmetic, and deliverable checks to deterministic Python.',
        example: 'INV editor writes verify_outputs.py to catch unevaluated Excel formulas that would render blank for readers.',
      },
      {
        id: 'C8',
        name: 'Plugin',
        zhName: 'Middleware Hook',
        group: 'hard',
        path: 'plugin/<name>.ts',
        trigger: 'Inside tool loop',
        costLevel: 1,
        costText: 'Zero prompt tax (enforced in code)',
        ablation: 'Hard safety net the model cannot ignore',
        tone: 'purple',
        role: 'Intercepts tool calls and turn boundaries outside model discretion.',
        example: 'deliverable_watchdog.ts (Fig. 19): after 25 tool calls with an empty output/, appends an unignorable warning directly to the tool return.',
      },
    ],
  },
};

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  let activeFilter = 'all';
  let selectedId = 'C6';

  const styleId = 'dso-hc-widget-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .hc-wrap { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); }
      .hc-filters { display: flex; flex-wrap: wrap; gap: 6px; }
      .hc-filter-btn {
        padding: 6px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border);
        background: var(--bg-page); color: var(--text-secondary); font-size: 0.8rem; font-weight: 650;
        cursor: pointer; transition: all 0.15s ease; font-family: inherit;
      }
      .hc-filter-btn:hover { border-color: var(--accent-border); color: var(--text-heading); }
      .hc-filter-btn.active { background: var(--accent); border-color: var(--accent); color: #ffffff; }
      .hc-grid { display: grid; grid-template-columns: 1fr; gap: 14px; }
      @media (min-width: 720px) { .hc-grid { grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.15fr); align-items: start; } }
      .hc-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .hc-card {
        text-align: left; padding: 10px 11px; border-radius: var(--radius-sm); border: 1px solid var(--border);
        background: var(--bg-page); cursor: pointer; display: flex; flex-direction: column; gap: 4px;
        transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease; font-family: inherit;
      }
      .hc-card:hover { border-color: var(--accent-border); transform: translateY(-1px); }
      .hc-card.selected { border-color: var(--accent); background: var(--accent-bg); box-shadow: inset 0 0 0 1px var(--accent); }
      .hc-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
      .hc-id { font-family: var(--font-mono); font-size: 0.72rem; font-weight: 800; padding: 1px 6px; border-radius: 4px; background: var(--accent); color: #fff; }
      .hc-card[data-tone="amber"] .hc-id { background: var(--amber); }
      .hc-card[data-tone="emerald"] .hc-id { background: var(--emerald); }
      .hc-card[data-tone="purple"] .hc-id { background: var(--purple); }
      .hc-card[data-tone="rose"] .hc-id { background: var(--rose); }
      .hc-card-name { font-weight: 760; font-size: 0.86rem; color: var(--text-heading); line-height: 1.25; }
      .hc-card-sub { font-size: 0.74rem; color: var(--text-muted); line-height: 1.3; }
      .hc-detail {
        border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page);
        padding: 16px; display: flex; flex-direction: column; gap: 11px;
      }
      .hc-detail-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
      .hc-detail-title { font-size: 1.05rem; font-weight: 800; color: var(--text-heading); }
      .hc-detail-path { font-family: var(--font-mono); font-size: 0.76rem; color: var(--accent); background: var(--bg-surface); border: 1px solid var(--border); padding: 2px 7px; border-radius: 5px; word-break: break-all; }
      .hc-meta-row { display: grid; grid-template-columns: 1fr; gap: 8px; }
      @media (min-width: 520px) { .hc-meta-row { grid-template-columns: 1fr 1fr; } }
      .hc-box { background: var(--bg-surface); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 9px 11px; }
      .hc-box-label { font-size: 0.7rem; font-weight: 750; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); margin-bottom: 4px; }
      .hc-box-val { font-size: 0.83rem; font-weight: 680; color: var(--text-heading); line-height: 1.4; }
      .hc-bars { display: flex; gap: 4px; margin-top: 5px; }
      .hc-bar { height: 6px; flex: 1; border-radius: 3px; background: var(--border); }
      .hc-bar.on-low { background: var(--emerald); }
      .hc-bar.on-mid { background: var(--amber); }
      .hc-bar.on-high { background: var(--rose); }
      .hc-text { margin: 0; font-size: 0.86rem; line-height: 1.62; color: var(--text-primary); }
      .hc-example { background: var(--accent-bg); border-left: 3px solid var(--accent); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; padding: 9px 12px; font-size: 0.84rem; line-height: 1.58; color: var(--text-primary); }
      .hc-footnote { font-size: 0.78rem; color: var(--text-muted); border-top: 1px dashed var(--border); padding-top: 8px; }
    `;
    document.head.appendChild(s);
  }

  function render() {
    const visible = activeFilter === 'all' ? t.items : t.items.filter((i) => i.group === activeFilter);
    if (!visible.some((i) => i.id === selectedId) && visible.length > 0) {
      selectedId = visible[0].id;
    }
    const sel = visible.find((i) => i.id === selectedId) || t.items[0];
    const barClass = sel.costLevel <= 1 ? 'on-low' : sel.costLevel <= 2 ? 'on-mid' : 'on-high';

    rootEl.innerHTML = `
      <div class="hc-wrap">
        <div class="hc-filters" role="tablist">
          ${t.filters
            .map(
              (f) =>
                `<button type="button" class="hc-filter-btn${f.id === activeFilter ? ' active' : ''}" data-filter="${f.id}">${f.label}</button>`
            )
            .join('')}
        </div>
        <div class="hc-grid">
          <div class="hc-cards">
            ${visible
              .map(
                (item) => `
              <button type="button" class="hc-card${item.id === sel.id ? ' selected' : ''}" data-id="${item.id}" data-tone="${item.tone}">
                <div class="hc-card-top">
                  <span class="hc-id">${item.id}</span>
                  <span class="hc-card-sub">${item.trigger.split('（')[0]}</span>
                </div>
                <div class="hc-card-name">${item.name}</div>
                <div class="hc-card-sub">${item.zhName}</div>
              </button>
            `
              )
              .join('')}
          </div>
          <div class="hc-detail" aria-live="polite">
            <div class="hc-detail-head">
              <div class="hc-detail-title">${sel.id} · ${sel.name}（${sel.zhName}）</div>
              <span class="hc-detail-path">${sel.path.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>
            </div>
            <div class="hc-meta-row">
              <div class="hc-box">
                <div class="hc-box-label">${t.costLabel}</div>
                <div class="hc-box-val">${sel.costText}</div>
                <div class="hc-bars" aria-hidden="true">
                  ${[1, 2, 3, 4].map((n) => `<span class="hc-bar${n <= sel.costLevel ? ' ' + barClass : ''}"></span>`).join('')}
                </div>
              </div>
              <div class="hc-box">
                <div class="hc-box-label">${t.ablationLabel}</div>
                <div class="hc-box-val">${sel.ablation}</div>
              </div>
            </div>
            <div>
              <div class="hc-box-label">${t.roleLabel}</div>
              <p class="hc-text">${sel.role}</p>
            </div>
            <div class="hc-example">
              <div class="hc-box-label">${t.caseLabel}</div>
              <div>${sel.example}</div>
            </div>
            <div class="hc-footnote">${t.priorityNote}</div>
          </div>
        </div>
      </div>
    `;

    rootEl.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.getAttribute('data-filter');
        render();
      });
    });

    rootEl.querySelectorAll('[data-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedId = btn.getAttribute('data-id');
        render();
      });
    });
  }

  render();
}
