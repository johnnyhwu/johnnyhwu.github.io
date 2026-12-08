---
title: "HARNESS² 論文導讀：開放世界的雙層遞迴 Agent 外殼優化，不靠標準答案也能越改越強"
subtitle: "將執行外殼與改進外殼解耦，透過對比式探測與 Append-only 經驗庫在無標準答案下持續演化"
date: 2026-12-02
lastmod: 2026-12-02
draft: false
difficulty: 5
url: "paper-intro/:contentbasename"
description: "拆解 Google Cloud AI Research 的 HARNESS²：如何在缺乏標準答案的開放世界任務流中，透過任務層對比探測（Propose-Probe-Compose）與改殼層經驗庫（Harness Improvement Library）同步演化 Agent 外殼，並附互動元件與原論文實驗圖表。"
categories: ["paper-intro"]
tags: ["Agent Harness", "Recursive Self-Improvement", "Single-Agent", "Test-Time Scaling", "Open World"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **論文資訊**：*HARNESS²: Recursive Agent Harnessing for an Open World*（[arXiv:2610.14224v1](https://arxiv.org/abs/2610.14224v1)）· Ruiyao Xu（Northwestern University）、Yanfei Chen 等（Google Cloud AI Research）· 2026-10-12 · `github.com/google-research/harness2`

想像一下這個日常場景：你讓 AI Agent 幫你把排程、人力名冊與預算表整合成一份交付報表，結果它沒先跨檔案對帳，寫完 Excel 也沒重開檢查，最後直接把充滿空白公式的檔案交了出去。為了修這個坑，你在 System Prompt 裡加上一條規則；下週換成審閱法律合約，你又多疊了三條規則——很快地，你的 Agent 外殼越疊越肥，上一題的補丁變成下一題的雜訊，而且上線當下根本**沒有標準答案**（ground-truth verifier）能告訴系統該怎麼改。

Google Cloud AI Research 提出的 **HARNESS²** 給出了一個極具工程啟發性的解法：把「解任務的**執行外殼**（Execution Harness）」與「學改殼的**改進外殼**（Improvement Harness）」徹底拆開。每個新任務都先重置回乾淨的初始外殼 \(H_0\)，透過對比式實跑在當下客製化外殼；交卷後再把經過實證檢驗的可執行元件與教訓沉澱至經驗庫，讓系統越改越會改。

{{< kpi-grid cols="4" >}}
{{< kpi label="WorkBuddy-Bench (GLM-5)" value="+11.5 分" tone="blue" >}}
單步改進（\(k=1\)）從 64.2 → 75.7，直接反超 Gemini 3.5 Flash 基準（72.4）；\(k=5\) 達 79.6。
{{< /kpi >}}
{{< kpi label="LAB 法律基準 (GLM-5)" value="+11.8pp" tone="emerald" >}}
Partial pass rate 單步由 59.6% → 71.4%，平行遞迴（\(k=5\)）再躍升至 78.1%。
{{< /kpi >}}
{{< kpi label="Skills (C6) 消融掉分" value="-5.3 分" tone="rose" >}}
拔除按需載入的專業 SOP 傷害最重；拔除全部 Prompt 類僅掉 -1.5 分。
{{< /kpi >}}
{{< kpi label="同模型自改 (Opus 5)" value="+5.5 分" tone="amber" >}}
最強模型自己改自己（JobBench 62.4 → 67.9），證實收益非純靠「大帶小」。
{{< /kpi >}}
{{< /kpi-grid >}}

---

## 一、問題背景：開放世界的兩道牆

現代自主 Agent 的實戰表現取決於一個常被低估的等式：\(\text{Agent} = \text{Model} + \text{Harness}\)（詳見本站先前的 [Harness Engineering 觀念整理](../../ai-concept/harness-engineering/)）。即使底層模型權重完全凍結（frozen），包覆在模型外圍的執行外殼——系統提示詞、硬性護欄、記憶、Skills、工具指引、確定性腳本、子代理編排與中介層——依然足以讓同一個模型在相同任務上出現懸殊的成敗差距。

然而，當我們想讓系統在真實的**開放世界**（Open World）中自主演化外殼（Recursive Self-Improvement, RSI），現有方法會立刻撞上兩道高牆：

1. **第一道牆：測試時缺乏標準答案（No Ground-Truth Verifiers）**。離線外殼優化方法（例如 Meta-Harness 與 AHE）依賴訓練集與單元測試，在部署前挑出一套靜態外殼；一旦面對未見過的任務分布就迅速失靈。若改成在測試當下直接讓模型憑空修改外殼，缺乏客觀驗證訊號會讓改殼變成賭博——論文實驗證實，沒有執行證據與經驗庫就盲改基礎外殼，WorkBuddy-Bench Code 的分數反而從 **73.4 暴跌至 63.2（-10.2）**。
2. **第二道牆：改殼經驗無法跨任務累積（Task-Specific RSI Fails to Generalize）**。無狀態的單題改殼（如 Harness Scaling）每題重頭來過，交卷就丟掉所有心得；而直接繼承上一題執行外殼的方法（如 TTHE），一旦任務分布偏移，為特定欄位名或單一法規寫死的特化補丁就會瞬間淪為雜訊，導致越改越亂。

| 技術路線 | 代表方法 | 優化時機 | 需標準答案／評分器 | 跨任務傳遞機制 | 開放世界核心痛點 |
|---|---|---|---|---|---|
| **離線搜尋優化** | Meta-Harness | 部署前離線 | 需要 | 部署單一靜態執行外殼 | 遇到未見過的新任務分布即失效 |
| **單次測試時改殼** | Harness Scaling | 線上逐任務 | 不需要 | 不傳遞，每題重頭來過 | 重複踩坑，缺乏對比極易越改越糟 |
| **直接繼承執行外殼** | TTHE | 線上批次 | 依賴代理／測試 | 直接繼承執行外殼本體 | 任務特化補丁在分布偏移時成為雜訊 |
| **雙層遞迴改殼** | **HARNESS²（本文）** | **線上逐任務** | **不需要（行為對比）** | **每題重置 \(H_0\)；持續更新改殼經驗庫** | **即時客製化當下外殼，跨任務只累積實證經驗** |

{{< admonition type="tip" title="破局視角：從「萬用瑞士刀」轉向「工匠＋滿牆工具箱」" >}}
傳統離線方法試圖打造一把出廠即定型的**萬用瑞士刀（單一靜態外殼）**，但把所有領域規則硬塞進常駐外殼只會讓 context 膨脹且規則衝突。HARNESS² 真正培養並留下的，是一個**經驗老道的工匠與滿牆工具箱（改進外殼與改殼經驗庫）**：每當新任務進來，工匠都從乾淨的工作台（\(H_0\)）出發，按需挑選牆上驗證過的舊工具改裝並實測，交卷後再把這次的新工具與實證心得掛回牆上。
{{< /admonition >}}

---

## 二、執行外殼的編輯面：8 種元件與成本分層

為了讓外殼演化具備可審計性與可重用性，HARNESS² 將執行期外殼暴露為 **\(K = 8\) 種可編輯元件**。每一項元件都直接掛載為執行環境中的獨立檔案，因此任何一次外殼修改本質上都是一份乾淨的檔案 `diff`，同時相容 OpenCode 與 Codex 等開源執行外殼。

先用下方的互動探索器點點看這 8 種元件（可依常駐成本、按需零常駐、硬性攔截篩選），直觀對比每種元件的 Token 成本與消融掉分幅度：

{{< widget name="harness-components" title="互動探索：HARNESS² 的 8 種可編輯外殼元件（C1–C8）" hint="點擊元件卡片或上方分類，查看常駐成本、消融數據與實戰案例" >}}

從執行期資料流來看，這 8 種元件分別作用在「上下文建構」、「工具介面」、「編排委派」與「中介層控制」四個層面，全部圍繞權重凍結的基礎模型 \(M\) 運作：

{{< diagram desktop="diagrams/components-desktop.svg" mobile="diagrams/components-mobile.svg" caption="圖 1｜HARNESS² 的 8 種可編輯執行外殼元件執行期架構。" >}}

{{< fold "靜態驗證器三條硬規則（防止自動改殼產出壞檔案樹）" "warning" >}}
Prompt 1 在提案上線前設有嚴格的靜態驗證器，違反以下任一條即整份提案作廢（重試一次仍失敗則退回原外殼）：
1. **每份 Skill 必須在常駐文字具名觸發行**：必須於 `systemprompt.md` 或 `guardrails.md` 寫明載入條件與精確目錄名，否則模型永遠不會主動開啟它。
2. **常駐文字禁止出現 Jinja 雙大括號 `{{` 或語句標籤**：避免執行前樣板渲染直接報錯。
3. **所有被引用的腳本必須隨提案實體交付**：且 Skill 專屬輔助腳本須置於 `skills/<skill-name>/scripts/` 路徑內。
{{< /fold >}}

---

## 三、核心方法：雙層遞迴架構詳解

HARNESS² 在不重播已完成任務的線上任務流（one-pass deployment stream）中運行，核心由兩層耦合的遞迴構成：面對當前任務 \(q_t\)，系統先重置回乾淨的 \(H_0\)，在改進外殼 \(R_t\) 凍結的條件下進行**任務層遞迴**；交卷後再啟動**改殼層遞迴**，將實證有效的元件與教訓更新至 \(R_{t+1}\)。

{{< diagram desktop="diagrams/two-level-desktop.svg" mobile="diagrams/two-level-mobile.svg" caption="圖 2｜HARNESS² 雙層遞迴全景架構：對內以行為對比優化當下外殼，對外將實證經驗沉澱至改進外殼。" >}}

### 3.1 任務層遞迴：對比式改進步驟（Propose → Probe → Compose）

直接讓單一編輯器讀完失敗軌跡就改外殼，最常遇到兩個災難：一是把「通用流程疏失」與「專業領域缺漏」混在一起亂改；二是改完未經實測就上線，常駐文字過肥導致模型提早耗盡步數而空交卷。

因此 HARNESS² 把單次改殼拆成受控 A/B 實驗的三階段——**Propose（分軌提案）→ Probe（控制變因探測）→ Compose（證據導向合成）**。以論文中的 **JobBench 影視製片對帳任務**（Producers task1）為例：基準外殼 \(H_0\) 最初只拿到 **43.1 分**，軌跡暴露出沒先跨檔對帳、也沒重開驗收兩大問題；系統先拆分 **INV 通則派**（補上硬護欄 C2 與檢查空白公式的腳本 C7）與 **DOM 領域派**（補上對帳 SOP C6 與字串金額清洗提醒 C4），放回同一凍結模型實跑探測後，再由合成器只合併有軌跡證據的 4 項改動，一舉將分數拉升至 **77.8 分（+34.7）**。

下方互動步進器讓你親手走一遍這五個步驟，並試算不同探索預算 \(k\) 的算力帳：

{{< widget name="recursive-loop" title="互動模擬：雙層遞迴步進器（Producers Task1）＋ 預算算力計算器" hint="點擊 Step 0–4 逐步觀察外殼與經驗庫變化，或拖曳下方 k 滑桿試算算力" >}}

以數學形式表示單次對比改進步驟（Equation 1）：

$$(H', e', \xi) = \Phi(q_t, H, E; R_t)$$

輸入當前任務 \(q_t\)、目前執行外殼 \(H\)（初始為 \(H_0\)）、任務內歷史紀錄 \(E\)（含基準軌跡），以及本題期間凍結的改進外殼 \(R_t\)；輸出合成後的新外殼 \(H'\)、其實跑紀錄 \(e' = (\tau, y)\)（軌跡與最終交付物），以及記錄所有候選探測與合成決策依據的步驟紀錄 \(\xi\)。合成器明確拒絕「看起來像好習慣」的空泛理由——若某項改動造成交白卷直接丟棄，證據不足時更鼓勵直接選擇 `KEEP_BASE`。

### 3.2 擴大探索預算（k > 1）：平行遞迴 vs. 序列遞迴

當願意投入更多測試時算力（論文主實驗設 \(k = 5\)），HARNESS² 提供**平行遞迴**（Parallel）與**序列遞迴**（Sequential）兩種路線。兩者在相同預算 \(k\) 下的算力帳完全對齊——以 \(k = 3\) 為例，兩者都消耗恰好 **12 次執行器 rollout、6 個改殼編輯器與 3 個外殼合成器**：

{{< diagram desktop="diagrams/parallel-seq-desktop.svg" mobile="diagrams/parallel-seq-mobile.svg" caption="圖 3｜預算 k = 3 時平行遞迴與序列遞迴的結構與算力對照。兩者皆消耗 12 次執行器實跑，最後交由同一套盲選裁判把關。" >}}

- **平行遞迴（Pool-and-Aggregate）**：先跑 \(k\) 次基準形成共享基準池 \(B\)，讓全部 \(2k\) 個編輯器同時看完整 \(B\)，以區分「系統性缺陷」與「抽樣雜訊」；接著 \(2k\) 次探測全數匯入共享大證據池 \(P\)，最後由 \(k\) 個獨立合成器各自混搭並實跑。為何同模型、同證據池不會產出相同外殼？因為每個合成器都是多步驟 Agentic Session，在非零採樣溫度下（原文未說明具體 temperature 數值，推論為非零值）加上 Prompt 3 的「**反共識**」指令（*"Do not aim for the consensus answer — commit to the harness you can defend"*），自然產生路徑分化。
- **序列遞迴（Iterative Refinement）**：將相同算力改排為深度接力（\(H_0 \to H^{(1)} \to \dots \to H^{(k)}\)）。後續輪次能讀到上一輪檢查點的 on-policy 證據，並支援跨輪撿回舊點子或直接回滾。所有軌跡與 diff 都掛載於 `context/` 檔案系統按需讀取，避免塞爆 context window（原文未說明 \(k > 5\) 時是否自動摘要壓縮；推論檔案量膨脹仍會拉高翻查步數，這也是 \(k=5\) 時平行略勝序列的原因）。

### 3.3 最後一關：盲選裁判（Final Selector）與渲染盲區

當 \(k > 1\) 時，最終由**盲選裁判**從 \(n\) 份已執行狀態中盲選 1 份交卷。裁判的工作目錄嚴格隔離，只能看到 `context/task.md`、`context/source/`（原始輸入素材）與匿名洗牌後的 `context/candidates/<random_id>.md`（渲染成 Markdown 的候選成品），完全看不到外殼、軌跡與分數，且 Prompt 5 明確鼓勵在必要時挑回未修改基準成品。裁判嚴格依六條優先序評斷：**交付完整度 → 格式服從度 → 事實忠實度 → 內部一致性 → 實務可用性 → 完成度**。

{{< fold "盲選天花板與邊界說明（原文未說明 vs. 推論）" "abstract" >}}
面對動輒數千列的 Excel 報表，系統會先將候選成品渲染為 Markdown 並在過長時插入截斷標記（renderer-truncation marker）；裁判並未附上原始二進位交付檔，Prompt 5 指示「只針對實際看得到的內容評斷」。

- **原文未說明**：進入盲選的 \(n\) 份候選精確組成公式，以及 Excel 轉 Markdown 渲染器實作細節。
- **合理推論**：平行模式匯入 \(k\) 個合成外殼（含 `KEEP_BASE`）與／或基準成品，序列模式匯入各輪檢查點 \(H^{(1)}\dots H^{(k)}\) 與基準成品，且渲染器會讀取求值後的儲存格數值以抓出未計算公式。

這種「只看渲染截斷成品、無法跑隱藏測試」存在真實天花板：Figure 14 坦承在 WB-code 某題中，候選池有 95、85、85、80 與 55 分五個版本，裁判卻因 55 分外觀「最簡潔完整」而誤選；在 WB-web 某題中，5 個候選有 4 個滿分 100，裁判卻挑了漏掉全域狀態檢查的 70 分版本。
{{< /fold >}}

### 3.4 改殼層遞迴：經驗反思器與 Append-only 經驗庫

交卷後啟動**改殼層遞迴**，由**經驗反思器**（Experience Reflector）讀取完整紀錄 \(D_t\)，遵循一條關鍵的防汙染原則：**「被盲選挑中的候選，並不是唯一的證據」**。反思器無視最終勝負，直接比對每個候選的 diff 與軌跡：

1. **逐元件歸因表（`<edits>`）**：標記 `helped`、`hurt`、`no observed effect` 或最關鍵的 **`confounded`（因素混淆）**。只要同時更動多個元件導致無法隔離功勞，就強制標記 `confounded`——老實承認無法歸因很有價值，瞎猜假因果會毒害後續所有任務。
2. **最多一條可遷移教訓（`<experience>`）**：唯有歸因表具備紮實行為對比證據（不能只靠 `confounded`）才提煉一條粒度適中的跨任務模式，否則輸出 `NO_ENTRY`。

$$R_{t+1} = \mathrm{UPDATE}(R_t, H_t^*, D_t)$$

跨任務過程中，模型權重、Prompt 與規則全程凍結，唯一成長的只有**按領域獨立、只增不改（append-only）的改殼經驗庫**（不覆寫也不自動合併舊條目，且存的是真實可執行外殼樹而非散文摘要）：

```text
context/library/
├── index               # 目錄索引：列出所有條目清單，供後續編輯器按需查閱
├── entry_01/           # 第 1 題獨立條目（Append-only，不覆寫、不合併）
│   ├── EXPERIENCE.md   # 記錄適用情境 (cue)、可遷移做法 (lesson)、證據與信心度
│   └── harness/        # 第 1 題採納的完整可執行外殼樹 H*₁（真實程式碼與 Skill）
│       ├── guardrails.md
│       ├── skills/reconcile-budget/SKILL.md
│       └── scripts/verify_outputs.py
└── entry_02/
    ├── EXPERIENCE.md
    └── harness/
```

下一題啟動時，執行外殼重置回 \(H_0\)，經驗庫唯讀掛載供 Propose（主要）與 Compose（輔助）查閱。借用歷史元件必須遵守兩條硬紀律：**必須實體複製檔案到當前工作區**，且嚴守「**流程可借、工作區事實必須重驗**」——舊元件裡的欄位對照或門檻值在新任務一律只能視為待驗證假設。

---

## 四、關鍵實驗結果、算力權衡與深度評價

作者在三大跨領域專業基準（三次隨機排序任務流平均）進行評測：**WorkBuddy-Bench**（Code / Web / Office）、**JobBench**（長週期跨檔案專業專案）與 **LAB**（Harvey 法律基準，報告單項標準通過率 Partial）。主實驗以 Gemini 3.5 Flash 與 GLM-5 作為凍結執行器，搭配 OpenCode 與 Codex 兩套現成初始外殼，預設編輯器與盲選裁判為 Claude Opus 4.8。

### 4.1 主戰果與基線對照

{{< image src="fig1-overall.png" caption="Figure 1｜HARNESS² 在 WorkBuddy-Bench、JobBench 與 LAB 三大專業基準的整體表現總覽（原論文 Figure 1）。" >}}

| 代表性配置（OpenCode 外殼） | 基準外殼 | HARNESS² (\(k=1\)) | + 平行遞迴 (\(k=5\)) | 關鍵戰果解讀 |
|---|---|---|---|---|
| **WorkBuddy-Bench（GLM-5）** | 64.2 | 75.7（**+11.5**） | 79.6（**再 +3.9**） | 單步改進即反超 Gemini 3.5 Flash 基準（72.4） |
| **WorkBuddy-Bench（3.5 Flash）** | 72.4 | 77.5（**+5.1**） | 80.8（**再 +3.3**） | 全面超越未改版 Claude Code（76.2 / 71.2 / 78.5） |
| **JobBench（3.5 Flash）** | 31.5 | 36.0（**+4.5**） | 39.0（**再 +3.0**） | 長週期複雜專業專案穩定擴展收益 |
| **LAB Partial（GLM-5）** | 59.6 | 71.4（**+11.8pp**） | 78.1（**再 +6.7pp**） | 高風險法律基準大幅受惠於外殼補強 |

這組主結果傳達兩個關鍵訊號：第一，**弱模型配上優化後的外殼，足以反超強模型的原廠基準**；第二，在缺乏標準答案下，缺乏對比探測與經驗庫的線上基線極易翻車——只檢索記憶不改外殼的 ReasoningBank 在程式任務最低倒扣 **6.6 分**，無分軌無經驗庫的 Harness Scaling 更在 12 組配置中有 **7 組輸給未改版基準**。

### 4.2 最具工程價值的消融實驗

以 Gemini 3.5 Flash + OpenCode 為例，機制消融（Table 3，\(k = 1\)）證實三個核心設計缺一不可：拔掉**改殼經驗庫**使 WorkBuddy 掉 **3.1 分**、JobBench 掉 **1.8 分**；把 INV/DOM 分軌換成通用編輯器（w/o scoping）使 WorkBuddy 掉 **2.9 分**、JobBench 狂掉 **3.7 分**；跳過合成直接二選一（w/o composition）則掉 **1.6** 與 **1.9 分**。

更具衝擊力的是**元件消融（Table 6，於 \(k = 5\) 改完後拔除元件重跑）**：
- 拔除 **Skills（C6）**：三領域平均暴跌 **-5.3 分**（傷害最重）
- 拔除 **Scripts（C7）**：平均掉 **-3.7 分**，且在 Office 報表任務單項暴跌 **-7.4 分**
- 拔除所有 **Prompt 類元件**：三領域平均僅微降 **-1.5 分**

這直接打破了「調校 Agent 就是不斷加長 System Prompt」的迷思（與 [SkillOpt 論文導讀](../skillopt/) 強調結構化技能演化的方向高度呼應）。

### 4.3 是「強模型帶弱模型」的紅利嗎？同模型自改檢驗

主實驗用 Claude Opus 4.8 幫 Flash 與 GLM-5 改殼，難免令人懷疑收益全來自「大帶小」。作者在 Figure 8 補做了**同模型自改實驗（\(k = 2\)）**，橫跨 GLM-5、Gemini 3.5/3.7 Flash、Opus 4.8 與最強的 **Claude Opus 5**：

{{< image src="fig8-same-model.png" caption="Figure 8｜同模型自改實驗（Executor 與 Editor 使用相同模型，k = 2）。五個模型在三大基準上全數呈現正成長（原論文 Figure 8）。" >}}

五個模型在三個基準上**全數正成長**：GLM-5 自己改自己在 LAB 大漲 **+13.7 分**，最強的 Claude Opus 5 自己改自己也在 JobBench 斬獲 **+5.5 分（62.4 → 67.9）**。此外，跨模型遷移實驗（Figure 12）顯示，為 Flash 優化的外殼直接套給 GLM-5，在 Code 領域也能直接暴漲 **+17.3 分**。

{{< image src="fig12-cross-model.png" caption="Figure 12｜跨模型外殼遷移：為 Gemini 3.5 Flash 優化的外殼直接套用到 GLM-5，於 WorkBuddy-Bench 三領域皆帶來顯著提升（原論文 Figure 12）。" >}}

### 4.4 線上算力帳與工程逃生通道

完整版 HARNESS² 的線上成本非常沉重：即使 \(k = 1\) 仍卡著 3 段串行執行；\(k = 5\) 時 WorkBuddy-Bench 單題消耗**超過 1,000 萬（>10M）tokens**，長週期 JobBench 單題更衝破 **1 億（>100M）tokens**。不過在算力—分數 Pareto 曲線上（Figure 6），HARNESS² 仍以更少總 token 擊敗需要訓練集離線搜尋的 Meta-Harness。

{{< image src="fig6-compute-pareto.png" caption="Figure 6｜JobBench 與 WorkBuddy-Bench 的算力（總 Token 消耗）與表現權衡曲線，對比離線搜尋方法 Meta-Harness（原論文 Figure 6）。" >}}

更重要的是，論文的 **Direct Editing w/o Execution（Figure 7 左圖）** 為工程落地保留了一條實用的逃生通道——上線面對新任務時完全跳過基準與 Probe 探測，只靠累積好的經驗庫對 \(H_0\) 一次性修改即執行交卷：

{{< image src="fig7-library-transfer.png" caption="Figure 7｜改殼層遞迴效果：左圖為不跑探測、直接查經驗庫改殼的表現；右圖為將 JobBench 經驗庫跨基準遷移至 WorkBuddy-Bench 的收益（原論文 Figure 7）。" >}}

| 線上直接改殼設定（完全不跑基準與 Probe，3.5 Flash + OpenCode） | WB-code | WB-web | WB-office |
|---|---|---|---|
| 初始基準外殼（Base harness） | 73.4 | 69.9 | 74.0 |
| 無經驗庫直接盲改（w/o library） | 63.2（**-10.2**） | 65.0（**-4.9**） | 77.1（**+3.1**） |
| 掛載 \(k = 1\) 累積之經驗庫 | 73.8（**+0.4**） | 72.6（**+2.7**） | 77.5（**+3.5**） |
| **掛載 \(k = 5\) 累積之經驗庫** | **74.3（+0.9）** | **74.3（+4.4）** | **79.1（+5.1）** |

**工程落地推論**：將昂貴的完整版 Propose-Probe-Compose（甚至 \(k = 5\)）搬到**背景非同步排程**，定期針對失敗或高價值歷史 trace 養肥經驗庫；面向使用者的**線上服務**則不跑探測迴圈，僅靠經驗庫做一次性輕量組裝即執行交付。

### 4.5 綜合評價：核心強項 vs. 無法迴避的硬傷

{{< image src="fig14-failure-cases.png" caption="Figure 14｜遞迴改殼的九個失敗案例分析，揭露盲選挑到較弱候選與同模型共享錯誤前提的真實限制（原論文 Figure 14）。" >}}

{{< compare >}}
{{< compare-item title="核心強項" tone="emerald" >}}
- **無標準答案下實現穩定的正期望值**：多數線上改殼法一沒驗證器就退化，HARNESS² 不僅穩住下限，還在算力—分數曲線上超越離線搜尋的 Meta-Harness。
- **跨基準與跨模型的真實遷移**：JobBench 經驗庫遷至 WorkBuddy Office 再賺 **+2.9 分**；Flash 外殼套給 GLM-5 在 Code 暴漲 **+17.3 分**。
{{< /compare-item >}}
{{< compare-item title="無法迴避的硬傷" tone="rose" >}}
- **高昂的測試時算力與延遲**：單題千萬至破億 token 消耗，無法直接用於低延遲即時對話。
- **盲選天花板與共享偏見**：只看截斷成品仍可能把 95 分丟掉選 55 分，同模型多個候選也易集體陷入相同錯誤前提。
- **經驗庫膨脹問題未解**：目前僅為純 append-only 檔案櫃，尚未解決去重合併、過時淘汰與大規模檢索。
{{< /compare-item >}}
{{< /compare >}}

---

## 五、值得帶走的 3 項實務工程啟發

即使短期內不部署高算力的線上遞迴管線，HARNESS² 仍有三個可直接帶進日常 Agent 開發的黃金原則：

1. **外殼設計的「成本分層」：別再把所有規矩都往 System Prompt 塞**
   有明確觸發情境的流程首選獨立 `SKILL.md`（並在常駐文字補上具名觸發行，未觸發零成本）；重複的格式清洗與輸出驗收一律外包給確定性 **Scripts**；僅在「大輸入、小輸出」調查任務使用 **Subagent**；遇到模型屢教不改的行為，改用 **Middleware Plugin** 程式攔截（如 Figure 19 的 `deliverable_watchdog.ts`，工具呼叫達 25 次且 `output/` 為空就直接把警告貼在工具回傳尾端——*寫在 Prompt 裡的指令模型可以無視，掛在工具結果後面的警告它躲不掉*）。Always-on Prompt 留作最後手段。
2. **把「執行外殼」跟「經驗庫」拆開：用「背景養庫＋線上輕量」務實落地**
   戒掉每踩一次客訴坑就往全域 System Prompt 疊加規則的反模式。讓線上保持乾淨的 \(H_0\)，把經驗沉澱移到背景非同步執行，存成**真實可執行的元件檔（Skill / Script）＋ `EXPERIENCE.md`**；重用時嚴守「流程可借、事實重驗」。
3. **調校 Agent 要像做受控實驗：分軌診斷、留證據、承認 `confounded`**
   將流程工具問題（INV）與領域專業知識問題（DOM）分開修補；每條新改動都要能指認出軌跡出錯瞬間，沒證據就維持 `KEEP_BASE`；一次改多處導致無法隔離功勞時，誠實標記 `confounded` 或 `NO_ENTRY`，絕不把假因果寫進團隊知識庫。
