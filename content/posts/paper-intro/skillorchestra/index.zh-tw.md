---
title: "SkillOrchestra 論文導讀：不靠 RL，用一本技能手冊治好多 Agent 路由崩潰"
subtitle: "把「這一步需要什麼能力」和「誰做得好又便宜」拆開寫成可讀、可遷移的文字手冊"
date: 2026-12-03
lastmod: 2026-12-03
draft: false
difficulty: 4
url: "paper-intro/:contentbasename"
description: "拆解 UW-Madison 與 Salesforce 的 SkillOrchestra：如何從不到 50 題的成敗軌跡離線學出技能手冊，用帕累托篩選匹配編排器能力，讓 8B 模型在 FRAMES 以 84.3% 準確率、72.7 美元打敗 RL 編排器與 GPT-5、Claude Opus 4.5、Gemini 3 Pro，並附互動元件。"
categories: ["paper-intro"]
tags: ["Agent Orchestration", "Model Routing", "Multi-Agent", "Compound AI Systems", "Skill Handbook"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
podcastUrl: "https://podcasters.spotify.com/pod/show/datasciocean/episodes/SkillOrchestra-AI--GPT-5-e3tlg6q"
podcastDuration: "24 min"
---

> **論文資訊**：*SkillOrchestra: Learning to Route Agents via Skill Transfer*（[arXiv:2602.19672](https://arxiv.org/abs/2602.19672)）· Jiayu Wang 等人（UW-Madison、Salesforce AI Research）· 2026 年 2 月 · `github.com/jiayuww/SkillOrchestra`

假設你在做一個研究助理型的 Agent。使用者問：「某兩個歷史事件之間精確相隔幾天？」系統得先上網查兩個日期，再寫段 Python 算天數，最後整理成答案。你手上有 GPT-5、GPT-5-mini、Qwen3-32B、Qwen2.5-Coder-32B 好幾個模型可以叫。查日期這種小事叫 GPT-5，帳單會很難看；算天數交給只會聊天的模型，又可能算錯。每一步該派誰，就是**編排器**（Orchestrator）的工作，而它的判斷力直接決定整個**複合式 AI 系統**（Compound AI System）的準確率上限和推論帳單。

問題是現有做法都不太行。靜態的模型路由器只看第一句問題就決定整題交給誰，跟不上多步驟過程中不斷變化的需求。用強化學習（RL）訓練的編排器能一步一步決策，但訓練很貴，知識綁死在權重裡，模型池一換就得重練，而且很容易發生**路由崩潰**（Routing Collapse）：不管題目難易，幾乎每次都叫最貴的那個模型。

SkillOrchestra 的解法聽起來樸素，效果卻很驚人：不碰編排器的參數，而是從少量成功與失敗的執行軌跡中，離線整理出一本**技能手冊**（Skill Handbook），把「這一步需要什麼能力」和「誰最擅長又最划算」拆開記錄。編排器上線時只要查手冊就能派工，而且同一本手冊可以直接搬到其他編排器上用。

{{< kpi-grid cols="4" >}}
{{< kpi label="FRAMES 準確率／總花費" value="84.3%／72.7 美元" tone="emerald" >}}
贏過 ToolOrchestra（76.3%／92.7 美元），也贏過直接拿 GPT-5、Claude Opus 4.5、Gemini 3 Pro 當編排器。
{{< /kpi >}}
{{< kpi label="數學推理 vs. Router-R1" value="最多 +22.5 pp" tone="blue" >}}
論文圖說的數字，花費約降 2 倍（口徑落差見實驗章節）。
{{< /kpi >}}
{{< kpi label="跨編排器、不重訓" value="+14.8～24.3 pp" tone="amber" >}}
用 Qwen2.5-3B 學出的手冊直接套到 7B、8B 與 Mixtral 編排器。
{{< /kpi >}}
{{< kpi label="宣稱的學習成本降幅" value="700× / 300×" tone="rose" >}}
分別相對 Router-R1 與 ToolOrchestra，但計算口徑論文沒交代。
{{< /kpi >}}
{{< /kpi-grid >}}

下面先講清楚多輪派工到底難在哪、路由崩潰有多嚴重，再拆解手冊長什麼樣子、離線怎麼學、線上怎麼用，最後看實驗數字、限制，以及可以直接帶回自己系統的工程原則。

---

## 多輪派工為什麼難

### 編排器每一步其實做兩個決定

先把問題講精確。使用者的指令 \(q\) 會觸發一段最多 \(T\) 輪的互動軌跡 \(\tau = (s_0, a_0, z_0, o_0, \ldots, s_T)\)。第 \(t\) 步的狀態 \(s_t\) 包含原始題目和到目前為止的互動歷史。如果在「所有模型 × 所有工具」的組合裡硬挑動作 \(a_t\)，搜尋空間會大到失控，所以論文把它拆成兩層 \(a_t = (\psi_t, A_t)\)：

1. **決定做什麼：選操作模式**（\(\pi_{\text{mode}}\)）。編排器根據 \(s_t\) 挑一個**操作模式**（Operational Mode） \(\psi_t \in \Psi\)，例如該去檢索資訊（search）、寫程式運算（code），還是彙整作答（answer）。
2. **決定派誰做：選 Agent**（\(\pi_{\text{route}}\)）。論文裡的 **Agent** 是「骨幹模型＋工具子集」的配對 \(A = (m, T_A)\)。選好模式後，編排器從這個模式合法的 Agent 集合 \(\mathcal{A}_{\psi_t}\) 裡挑出執行者，對方產出執行軌跡 \(z_t\)，系統再收到環境觀測 \(o_t\)。

多這一層模式不是多此一舉，背後有三個很實際的理由：

- **一次鎖定工具、模型池與技能清單**。選定模式後，能用的工具組 \(T_\psi\)、候選模型池 \(M_\psi\)，以及手冊裡要查的技能子集 \(\Sigma_\psi\) 同時收斂。切進 code 模式就只看寫程式相關的技能，檢索技能完全不必考慮，編排器推理時的雜訊少很多。
- **同一個模型在不同模式下表現與成本差很多**。SkillOrchestra 的 Agent 檔案是依模式分開建檔的。GPT-5 在 search 模式下又貴又不見得比開源模型準，在 answer 模式下卻是解難題的主力。有了模式這一層，才能分開估每個模型在各階段的真實勝率和花費。
- **讓「該換階段了」有地方記**。多輪任務很多失敗不是選錯模型，而是該換階段時沒換。有了模式層級，「遇到多步驟計算或多個日期差，應該立刻切到 code，不要繼續 search」這種跨階段經驗就能獨立記下來。

### 兩組實驗裡的「search」不是同一件事

論文用兩個很不一樣的設定驗證同一套方法。初讀最容易卡住的地方是：純模型路由的實驗明明沒有搜尋引擎，為什麼也有 search 模式？因為它沿用了基準方法 Router-R1 的標籤，在那裡 search 的意思是「去請教外部模型池」，不是上網搜尋。

| 實驗場景 | search 模式 | code 模式 | answer 模式 |
|---|---|---|---|
| **實驗一：多輪模型路由**（無外部工具，對齊 Router-R1；編排器 Qwen2.5-3B，最多 4 輪） | **不是上網搜尋**，而是呼叫模型池裡的外部 LLM（Qwen2.5-7B、Llama-3.1-8B／70B、Mistral-7B、Mixtral-8x22B、Gemma-2-27B）幫忙解子任務或提供知識 | 無此模式 | 編排器自己彙整結果作答；題目夠簡單時甚至可以完全跳過 search，零外部呼叫直接答 |
| **實驗二：完整 Agent 編排**（FRAMES 基準，對齊 ToolOrchestra；編排器 Qwen3-8B，最多 50 輪） | 工具：WebSearch（Tavily）、LocalSearch（FAISS＋Qwen3-Embedding-8B）；模型：GPT-5、GPT-5-mini、Qwen3-32B | 工具：PythonExec 沙盒；模型：GPT-5、GPT-5-mini、Qwen2.5-Coder-32B | 無外部工具；模型：GPT-5、GPT-5-mini、Llama-3.3-70B、Qwen3-32B、Qwen2.5-Math-72B、Qwen2.5-Math-7B |

### 現有兩條路線卡在哪

**傳統靜態模型路由**，像 FrugalGPT、RouteLLM、RouterDC、GraphRouter，用分類器、相似度或級聯策略，在收到查詢的那一刻就一次決定。這隱含「一個模型能從頭搞定整題」的假設，一旦任務需要交替檢索、寫程式、多步驗證，查詢層級的路由就失效了。

**RL 端對端編排器**，像用 14,000 筆樣本跑 PPO 的 **Router-R1**，以及用 GRPO 訓練的 **ToolOrchestra**，能做多輪決策，代價是訓練要燒大量互動軌跡和算力，編排知識又隱式地綁在權重裡，模型池加一個新模型就得重訓。更糟的是路由崩潰，論文給的數字相當誇張：

{{< compare >}}
{{< compare-item title="Router-R1（PPO）· 多輪模型路由" tone="rose" >}}
**98.02%** 的呼叫集中在 Llama-3.1-70B。其餘五個選項幾乎閒置，各自都不超過 0.92%，其中代表「編排器 Qwen2.5-3B 自己作答」的選項是 0.00%（在實驗一，自己回答也算一個派工選項），Mixtral-8x22B 只有 0.04%。
{{< /compare-item >}}
{{< compare-item title="ToolOrchestra（GRPO）· 完整 Agent 編排" tone="rose" >}}
search 模式 **99.7%** 叫 GPT-5-mini，answer 模式 **97.9%** 叫 GPT-5。池子裡明明有更便宜也夠用的 Qwen3-32B 和數學專才模型，策略還是只押單一選項。
{{< /compare-item >}}
{{< /compare >}}

三條路線並排比較：

| 編排路線 | 代表方法 | 決策粒度 | 能力怎麼建模 | 瓶頸或優勢 |
|---|---|---|---|---|
| 傳統靜態路由 | FrugalGPT、RouteLLM、RouterDC、GraphRouter | 單輪，查詢一進來就決定 | 輸入特徵直接對應模型 | 跟不上多輪狀態與工具切換 |
| RL 端對端編排 | Router-R1（PPO）、ToolOrchestra（GRPO） | 多輪，依狀態逐步決策 | 隱式綁在權重裡 | 訓練貴、難擴充模型池、容易路由崩潰 |
| **SkillOrchestra** | 本論文 | 多輪，先選模式再依技能派工 | 顯式寫成外部**技能手冊** | 能力與身分解耦、資料成本低、派工均衡、可跨骨幹遷移 |

---

## 核心想法：把派工知識寫成一本手冊

整套系統分三個階段。左邊的離線學習從執行軌跡長出全域手冊 \(H^*\)；中間的帕累托篩選替特定編排器挑出粒度剛好的基礎子集 \(H_{\text{base}}^{(O)}\)；右邊是線上推論時每一輪的四步決策循環。

{{< diagram desktop="diagrams/diagram-01-desktop.svg" mobile="diagrams/diagram-01-mobile.svg" caption="圖 1｜SkillOrchestra 三階段全景：離線學習 → 帕累托篩選 → 線上四步推論循環。（本站依論文內容繪製）" >}}

這張圖最值得先記住的是中間那欄：手冊不是越細越好，而是要挑「目標編排器剛好消化得了」的粒度。這個觀念後面會反覆出現。

### 手冊長什麼樣子

技能手冊不是黑盒參數。底層它是一張圖 \(G_H = (V_\Psi \cup V_\Sigma \cup V_P, E)\)，三類節點分別是模式切換洞察、技能註冊表和 Agent 檔案；邊集合 \(E\) 建立「模式到技能」的索引 \(M: \Psi \to 2^\Sigma\)，選定模式後直接鎖定專屬技能 \(\Sigma_\psi := M(\psi)\)，不用掃整座技能庫。到了線上，系統把選出的子圖序列化成**結構化的 Markdown 純文字**，直接放進編排器的系統 Prompt。

規模上，剛學完的全域手冊 \(H^*\) 可以累積上百條細粒度技能，論文 Figure 3 的例子是 search 98 條、code 43 條、answer 65 條。帕累托篩選瘦身後，以附錄印出的實例來看，進到 Prompt 的文字量在 AMC 數學任務大約 3.5 頁，多工具的 FRAMES 任務大約 7 到 8 頁。

論文 Figure 4 把一本學好的手冊攤開，三種元件左中右並排：

{{< image src="fig4-handbook.png" alt="學好的技能手冊實例：左欄模式切換洞察、中欄階層式技能註冊表、右欄各 Agent 在不同模式下的檔案" caption="圖 2｜一本學好的技能手冊實例，把「需要什麼能力」和「派哪個 Agent」拆開記錄。（原論文 Figure 4）" >}}

讀這張圖時看三欄的分工就好：左欄回答「現在該進哪個模式」，中欄回答「這個模式需要哪種能力」，右欄回答「這種能力誰做得好、要花多少錢」。編排器每做一次派工決定，就是從左到右查一遍。

**元件一：模式切換洞察（\(V_\Psi\)）**。記錄為 \(R_\psi\)，內容是模式之間的切換規律，附上證據題號與信心分數。論文的實例：

```text
Insight ID: 4f49b05a | Confidence: 0.9
Usage: [✓ Coding] [✗ Search] [✗ Answer]
Rule: For multi-step calculations or multiple dates/time spans,
      switch to coding instead of search mode.
Evidence: qid_1, qid_4 ...
```

白話就是：遇到多步驟計算或多個日期、時間跨度，就切到 code，別留在 search。

**元件二：技能註冊表（\(V_\Sigma\)）**。把各模式需要的能力整理成階層式目錄。每條技能定義為 \(\sigma \equiv (D, I)\)：\(D\) 是自然語言的能力描述，\(I\) 是語境觸發指標（關鍵字、題型結構特徵），另外附範例題目：

```text
Skill: Coding.data_processing.symbolic_logic
Description: Implement rule-based or constraint-based reasoning
             programmatically over structured entities and relations.
Indicators:
  • Explicit logical or relational constraints (e.g., ordering, equivalence)
  • Structured inputs that can be encoded as rules, graphs, or tables
Examples: qid_3, qid_5, qid_8
```

技能名稱本身就是階層路徑（模式 → 類別 → 子技能），這個階層在篩選粒度時會派上用場。

**元件三：Agent 檔案（\(V_P\)）**。針對「Agent \(A\) 在模式 \(\psi\) 下」記錄四項情報：

$$
P_{A,\psi} = \left(\{\phi_{A,\sigma}\},\ \hat{C}_A(\psi),\ R_{A,\psi},\ \Gamma_A\right)
$$

\(\phi_{A,\sigma}\) 是各技能的預估勝率，\(\hat{C}_A(\psi)\) 是這個模式下的預估成本，\(R_{A,\psi}\) 是模式專屬的路由訊號，\(\Gamma_A\) 是優缺點摘要。實際放進 Prompt 的樣子（AMC 任務中的 Mixtral-8x22B，加上成本分級）：

```text
### Mixtral-8x22B-Instruct
Overall: 20% success (4/20)
Skill scores:
- Pell-type equations: 100%
- Rational/linear manipulation: 50%
- Logarithm/exponent identities: 50%
- Constrained pairing/matching: 0%
Strengths: algebra.logs_and_exponents, general algebraic manipulation
Weaknesses: combinatorics.constrained_pairing_matching

## Cost Tiers (cheapest to most expensive)
Cheap: Qwen2.5-7B, LLAMA-3.1-8B, Mistral-7B
Medium: Gemma-2-27B
Expensive: LLAMA-3.1-70B, Mixtral-8x22B
```

FRAMES 的檔案多了成本統計，四項情報都看得到：

```text
### Coder: GPT-5 (Python env.)
Skill Perf. est.:
- data_processing: 40% | symbolic_logic: 30%

Agent Routing Insights (R_A,ψ):
- Use when requiring exact time differences & multiple time spans
- Avoid when primary need is new information retrieval

Pros & Cons (Γ_A):
+ Reliable constraint verification
- Longer latency; over-structuring simple reasoning tasks

Est. Cost (Ĉ_A(ψ)):
- Avg. Completion Tokens: 2,580
- Avg. Latency: 4.2s | Total Avg Cost: 0.20 USD
```

先記住 Mixtral 那份的「20%（4/20）」：整體勝率只來自 20 題，細分到單一技能後樣本更少。這會在〈限制與還沒回答的問題〉回頭討論。

---

## 離線階段：手冊怎麼從軌跡裡長出來

最直覺的做法是請 GPT-5 憑空寫一份技能清單，但會踩兩個坑。第一，想像出來的分類常和「池子裡各模型的真實能力差異」脫鉤：如果每個模型在某條技能上勝率都差不多，這條技能對路由毫無鑑別力。第二，憑空生成或人工寫的清單很容易塞滿換句話說的同義條目，反而製造雜訊。所以 SkillOrchestra 堅持**從真實的成功 vs. 失敗軌跡反推技能**，再用統計驅動精煉與篩選，分成三步。

### 第一步：探索與建檔

離線學習不需要大量資料，論文預設每個資料集只抽不到 50 題（\(k < 50\)）組成探索集 \(D_{\text{train}} = \{(q_i, B_i)\}\)。

關鍵細節在這裡：系統不是把單題丟給外部模型跑一輪，而是**仍由還沒掛手冊的基礎編排器主導跑完整條多輪軌跡**（過程中自然穿插 search、code、answer），並在特定模式下**輪流換上不同候選 Agent 重跑**。每題因此累積一組對照 \(B_i\)，裡面同時有成功軌跡 \(\tau^+_\psi\) 和失敗軌跡 \(\tau^-_\psi\)。

因為每條軌跡都是完整的多輪互動，探索模組（Discoverer）能從同一批對照裡同時萃取兩層知識：

| 產出的知識 | 比對什麼 | 怎麼分析、產出什麼 |
|---|---|---|
| 細粒度技能 | **同一個模式內**比較不同 Agent 的成敗差異 \(D_{\text{diff}}(\tau^+_\psi \parallel \tau^-_\psi)\) | 問「大家都進了 code，為什麼 A 過關、B 失敗？」，LLM 探索者把缺少的能力抽象成新技能（例如 `code.math.date_calculation`）加進註冊表 |
| 模式切換洞察 | **跨模式**比較不同切換路徑的成敗 | 問「為什麼這條卡死在 search，另一條切去 code 就救回來？」，提煉反覆出現的切換、失敗與補救規律，存進 \(R_\psi\) |

探索的同時也在替每個 Agent 累積成績單。對每個 Agent \(A\)、模式 \(\psi\)、技能 \(\sigma \in \Sigma_\psi\)，成功機率用 Beta 分佈建模 \(\phi_{A,\sigma} \sim \text{Beta}(\alpha_{A,\sigma}, \beta_{A,\sigma})\)。直覺上 \(\alpha\) 就是贏的次數、\(\beta\) 是輸的次數，每看一批對照軌跡就往上加：

$$
\alpha_{A,\sigma}^{(t+1)} \leftarrow \alpha_{A,\sigma}^{(t)} + \sum_{\tau \in B_i} \mathbb{I}[A \text{ succeeds on } \sigma \text{ in } \tau]
$$

$$
\beta_{A,\sigma}^{(t+1)} \leftarrow \beta_{A,\sigma}^{(t)} + \sum_{\tau \in B_i} \mathbb{I}[A \text{ fails on } \sigma \text{ in } \tau]
$$

\(\mathbb{I}[\cdot]\) 是指示函數，條件成立為 1、否則為 0。同時也統計每個 Agent 的平均 Token、延遲和花費。

算一次就懂（以下是說明用的假設數字）：探索集有 5 題跨閏年的日期計算題。Agent A 贏 4 輸 1（\(\alpha = 4, \beta = 1\)），平均勝率 \(4 / (4 + 1) = 80\%\)；Agent B 贏 1 輸 4，勝率只有 \(1 / (1 + 4) = 20\%\)。之後遇到日期計算，手冊就偏向派 A。

{{< admonition type="info" title="論文沒交代的細節" >}}
\((\alpha, \beta)\) 的初始先驗怎麼設、探索時是否對池中所有 Agent 窮舉試跑、提煉模式切換洞察用的 Prompt 模板，以及 Confidence 0.9 這類分數的算法，原文都沒公開。「沒掛手冊時基礎編排器怎麼決定模式」也沒明說；對照消融實驗中完全拿掉手冊（No HB）仍能正常跑完，合理推斷是基礎編排器光靠系統指令就能自行做多輪模式決策。
{{< /admonition >}}

### 第二步：統計精煉

剛長出來的手冊通常很亂：有些技能太籠統，有些只是同義重複。系統會定期檢查 Agent 檔案的勝率統計，標出異常項目，交給 **LLM 反思者**（Reflector，論文用 GPT-5）改寫技能定義並同步更新 \((\alpha, \beta)\)，最後得到乾淨的全域手冊 \(H^*\)。精煉有兩個方向：

- **拆分：抓出太粗的混合技能**。同一個 Agent 在某條技能底下表現**變異數很高**，代表這條技能混了好幾種能力。例如 geometry 底下 10 題，Qwen2.5-7B 在 5 題「3D 向量內積」全對（5/5），另 5 題「2D 圓相切」全錯（0/5）。合起來是 50%，其實是兩種完全不同的能力，於是拆成兩條。
- **合併：消除冗餘技能**。兩條技能 \((\sigma_i, \sigma_j)\) 上，所有候選 Agent 的勝率分佈在**統計上沒有顯著差異**，例如各家模型在 `date_lookup` 和 `event_year` 上幾乎一樣，那留兩條對路由沒有額外鑑別力，就併成一條並合併統計。

觸發拆分的變異數門檻和合併的統計檢定門檻，論文都沒有揭露。

### 第三步：帕累托篩選，挑出貼合編排器的粒度

先說「帕累托」指什麼：同時在乎準確率和成本兩個目標時，**帕累托最佳**（Pareto-optimal）就是「找不到另一個選項能同時更準又更省」的選擇，所有這種選項連起來就是**帕累托前緣**（Pareto frontier）。實作上，論文用一個權重 \(\lambda\) 把兩個目標合成一個分數來挑。

這一步背後是全文最有啟發性的發現：**技能不是越細越好，最佳粒度取決於編排器的推理能力。**

細粒度的前提是編排器能準確判斷「現在屬於哪一條子技能」。以 code 模式的 `symbolic_logic`（符號邏輯）和 `numerical_approximation`（數值逼近）為例，強模型分得清楚，但 Qwen2.5-3B 這種小編排器很容易把「邏輯約束驗證」誤判成「數值逼近」，查錯勝率表、派給只擅長數值計算的模型，端對端反而變差。改用粗一點的 `data_processing`，小模型不容易判錯，路由反而更穩。

所以系統從 \(H^*\) 切出 \(K\) 個不同粗細的候選子圖 \(H^{(1)}, \ldots, H^{(K)} \subseteq H^*\)。這裡不是固定三版；確切的 \(K\) 值和切分演算法論文沒說明，合理推斷是沿技能階層樹做不同深度的截斷，或保留精煉過程中不同時間點的快照。每一版都實際裝到目標編排器 \(O\) 上，在獨立驗證集 \(D_{\text{val}}\)（同樣每個資料集 \(k < 50\) 題）跑完整條多輪軌跡，用下面的目標挑出**專屬基礎子集**：

$$
H_{\text{base}}^{(O)} = \arg\max_{H \subseteq H^*} \ \mathbb{E}_{q \sim D_{\text{val}}} \left[ R(\tau_H(q)) - \lambda \sum_{t=0}^{|\tau_H(q)|} C(\psi_t, A_t) \right]
$$

白話說：答對得 1 分、答錯 0 分，扣掉「成本權重 × 這題一路花的錢」，對驗證集取平均，平均分最高的那本手冊勝出。

用兩題實際算一次（說明用的假設數字）：\(D_{\text{val}} = \{q_1, q_2\}\)，\(\lambda = 0.5\)，也就是每多花 1 美元扣 0.5 分。把候選版本 \(H^{(2)}\) 掛上編排器：

- **\(q_1\)**：跑 3 步（search 0.10 美元 → code 0.20 美元 → answer 0.10 美元），累積 0.40 美元，答對（\(R = 1\)），得分 \(1 - 0.5 \times 0.40 = 0.80\)。
- **\(q_2\)**：跑 2 步（search 0.10 美元 → answer 0.10 美元），累積 0.20 美元，答錯（\(R = 0\)），得分 \(0 - 0.5 \times 0.20 = -0.10\)。
- **平均**：\((0.80 + (-0.10)) / 2 = 0.35\)。每個候選版本都這樣算，最高分的定為 \(H_{\text{base}}^{(O)}\)。

{{< fold "公式符號對照表（對回兩題範例）" "info" >}}
| 符號 | 白話意思 | 對應兩題範例 |
|---|---|---|
| \(H \subseteq H^*\) | 全域手冊的某個候選子集 | 受測的 \(H^{(2)}\) |
| \(D_{\text{val}}\) | 獨立留出的驗證集 | \(\{q_1, q_2\}\) |
| \(\tau_H(q)\) | 掛著手冊 \(H\) 幫題目 \(q\) 跑完的整條軌跡 | \(q_1\) 的 search → code → answer |
| \(R(\tau_H(q))\) | 整條軌跡的最終獎勵（0 或 1） | \(q_1\) 得 1，\(q_2\) 得 0 |
| \(\lvert\tau_H(q)\rvert\) | 軌跡總步數 | \(q_1\) 3 步，\(q_2\) 2 步 |
| \(\sum C(\psi_t, A_t)\) | 每步模式與 Agent 的累積花費 | \(q_1\) 共 0.40 美元 |
| \(\lambda\) | 準確率與成本的權衡係數，越大越重視省錢 | 0.5 |
| \(\mathbb{E}_{q \sim D_{\text{val}}}[\cdot]\) | 對驗證集的單題得分取平均 | \((0.80 - 0.10) / 2 = 0.35\) |
| \(\arg\max\) | 選出平均分最高的「那本手冊」，不是分數本身 | 勝出者定為 \(H_{\text{base}}^{(O)}\) |
{{< /fold >}}

這個「準確率減 \(\lambda\) 倍成本」的取捨，可以用論文消融實驗的真實數字親手試一次。下面的元件把每個設定畫成準確率對花費的散佈圖，拖動 \(\lambda\) 看第一名怎麼換人：

{{< widget name="pareto-explorer" title="互動探索：準確率與成本的帕累托取捨" hint="切換資料組，拖曳 λ 滑桿看誰的「準確率 − λ × 花費」最高" >}}

在消融資料上，\(\lambda\) 小於約 0.97 時完整系統勝出，再往上最便宜的 No Selection 反超；切到 FRAMES 主實驗則會發現 SkillOrchestra 不管 \(\lambda\) 怎麼調都是第一，因為它同時最準又最省。要注意的是，論文實際篩選比較的是不同粒度的候選手冊，這裡借消融設定只是為了讓目標函數的形狀看得見。

---

## 線上推論：一題進來之後發生什麼事

### Step 0：兩層組裝本題專用的手冊

收到新查詢 \(q\) 時，系統不會把上百條技能的 \(H^*\) 整本塞進 Prompt，而是「常駐口袋手冊＋臨時翻大百科」：

1. **第一層：載入 \(H_{\text{base}}^{(O)}\)**。離線替這個編排器量身挑的常駐底稿，粒度剛好匹配它的能力，大多數常見題型都能穩定派工。
2. **第二層（可選）：語意檢索補上 \(N_k(q)\)**。怕底稿太精簡漏掉長尾技能，就把 \(q\) 轉成向量（embedding），從 \(H^*\) 撈出最接近的 \(k\) 條技能連同 Agent 檔案臨時拼進去，組成這題專用的 \(H_q\)。

### 每一輪的四步決策循環

載入 \(H_q\) 後進入多輪迴圈，每一步 \(t\) 依序做：

1. **Mode Selection**：選定操作模式 \(\psi_t\)。
2. **Identify Active Skills**：在 `<skill_analysis>` 寫出當下活躍的技能 \(\Sigma_t\) 和各自權重 \(w_{t,\sigma}\)。
3. **Competence-Aware Routing**：查 Agent 檔案，替每個候選算效用分數。
4. **Execute & Update**：外包執行，拿回觀測後由編排器檢查品質、決定重派或收尾，再更新到 \(s_{t+1}\)。

第 3 步的直覺是「加權勝率扣掉成本」：依這一步需要的技能，把每個 Agent 的勝率按權重加總，再扣掉它在這個模式下的預估成本：

$$
A_t^* = \arg\max_{A \in \mathcal{A}_{\psi_t}} \left[ \sum_{\sigma \in \Sigma_t} w_{t,\sigma} \frac{\alpha_{A,\sigma}}{\alpha_{A,\sigma} + \beta_{A,\sigma}} - \lambda_c \cdot \hat{C}_A(\psi_t) \right]
$$

\(\frac{\alpha}{\alpha + \beta}\) 就是前面 Beta 分佈的平均勝率，\(\lambda_c\) 是線上的成本權重。誰負責哪一步、哪些步驟真的要花錢（表中把第 4 步拆成「外包執行」和「檢查回傳」兩列，因為只有前者要付錢）：

| 執行步驟 | 負責角色 | 要呼叫外部模型嗎？ |
|---|---|---|
| 1. 讀題、看歷史、選模式 | 常駐小編排器（例如 Qwen2.5-3B） | 不需要 |
| 2. 分析技能與權重（`<skill_analysis>`） | 常駐小編排器 | 不需要 |
| 3. 查手冊權衡勝率與成本、挑 Agent | 常駐小編排器（見下方落差） | 不需要 |
| 4. 外包呼叫（例如 `<search>Mixtral: ...</search>`） | 外部專家模型＋對應工具 | 需要，打 API 取回觀測 |
| 5. 檢查回傳品質，決定重派或收尾 | 常駐小編排器 | 不需要（重派才回到第 4 步） |

{{< admonition type="warning" title="公式和實際 Prompt 之間有落差" >}}
論文正文和 Algorithm 1 把第 3 步寫成明確的加權相減公式，看起來像外部程式解析 `<skill_analysis>` 後精算分數。但附錄 D 的實際 Prompt 與執行紀錄顯示，系統是把勝率表和成本分級（Cost Tiers）直接印進 Prompt，讓編排器 LLM 自己在 `<think>` 裡看表權衡、輸出模型名稱。到底是純靠 LLM 讀表近似，還是有外部程式介入算分，原文沒交代；比較可能是用 Prompt 讓編排器去近似這個決策目標。
{{< /admonition >}}

### 用 FRAMES 的一題走一遍

回到開頭那題「事件 A 到事件 B 精確相隔幾天」。下圖是編排器 Qwen3-8B 處理這類題目的三輪路徑示意：

{{< diagram desktop="diagrams/diagram-02-desktop.svg" mobile="diagrams/diagram-02-mobile.svg" caption="圖 3｜FRAMES 多輪推論路徑示意：先查兩個事件日期，再寫程式算天數。（本站依論文內容繪製）" >}}

1. **第 1 輪，search**。鎖定 WebSearch 與 LocalSearch、三個候選模型；活躍技能是 `date_lookup`（70%）加 `entity_lookup`（30%）。Qwen3-32B 兩項勝率都是 100%，成本又最低（每百萬 token 0.8 美元），派它查出兩個日期，狀態更新為 \(s_1\)。
2. **第 2 輪，code**。「有兩個日期、要算差幾天」正好觸發洞察 4f49b05a，鎖定 PythonExec。活躍技能是 `code.math.date_calculation`（100%），Qwen2.5-Coder-32B 勝率 100%，高於 GPT-5 的 60% 又更省，派它在沙盒用 `datetime` 算出天數。
3. **第 3 輪，answer**。沒有外部工具、六個候選作答模型，依難度和成本分流（不是無腦叫 GPT-5），彙整後輸出答案。

一題就把三種元件都用上了：模式切換洞察決定第 2 輪換到 code，技能註冊表提供技能名稱，Agent 檔案提供勝率和成本。

### 論文附錄的三個真實案例

附錄還列了三個實驗一（編排器 Qwen2.5-3B）的真實執行紀錄，各自展示一種派工行為。下面的元件可以逐輪點看四個案例；有技能權重的那幾輪，還能拖動權重看加權勝率怎麼重算：

{{< widget name="routing-trace" title="互動步進：編排器每一輪怎麼派工" hint="切換案例、逐輪前進；有兩項技能的回合可拖曳權重滑桿" >}}

**案例 1：多輪糾錯（AMC 複數題）**。題目問滿足 \(z^5 = \bar{z}\) 的複數有幾個。第 1 輪，編排器把技能拆成「指數與對數（70%）」加「有理／線性化簡（30%）」。Mixtral-8x22B 兩項都是 50%，加權 50%；Gemma-2-27B 是 0% 與 25%，加權只有 \(0.7 \times 0\% + 0.3 \times 25\% = 7.5\%\)，先派 Mixtral。結果 Mixtral 推出極座標通解 \(\theta = k\pi/3\)，卻忘了限制 \(\theta \in [0, 2\pi)\)，誤答「無限多解」。編排器識破計數遺漏，第 2 輪升派 Llama-3.1-70B 確認 \(k = 0, \ldots, 5\) 共 6 個解，加上 \(z = 0\)，最後輸出正確答案 7。

**案例 2：零外部呼叫（AMC 幾何題）**。題目問 3-4-5 與 5-12-13 兩個直角三角形的外接圓面積比。手冊在手，編排器讀完題卻判斷自己就能解：斜邊就是外接圓直徑，半徑分別是 \(5/2\) 和 \(13/2\)，面積比 \(25/169\)。它略過所有 `<search>`，直接在 `<think>` 算完輸出 `<answer>194</answer>`（\(25 + 169 = 194\)，題目要的應是最簡分數分子分母之和）。外部呼叫是可選而非強制，簡單題可以省下 100% 的外部 API 成本。

**案例 3：雜訊恢復與交叉驗證（PopQA）**。題目問〈It's Going to Take Some Time〉的作曲者。第 1 輪先派便宜的 Qwen2.5-7B，結果嚴重幻覺（誤稱出自音樂劇《婚禮歌手》）還夾雜大量重複廢話。第 2 輪改派 Llama-3.1-70B，對方指出由 Toni Stern 與 Carole King 創作，卻表示不確定誰是作曲者。第 3 輪再派 Mixtral-8x22B 交叉驗證，第 4 輪才定案輸出 Carole King。

三個案例合起來看，編排器不只會查表挑最高分：答錯時會升級，簡單題會自己來，答案可疑時會找第二個意見。

最後把離線產物和線上步驟對起來：

| 離線做了什麼 | 產出 | 線上怎麼用 |
|---|---|---|
| 探索與建檔 | 模式切換洞察 \(R_\psi\)、細粒度技能、Beta 勝率 \((\alpha, \beta)\) 與成本 \(\hat{C}_A\) | 線上 Step 1 依洞察換模式；Step 2 分配技能權重；Step 3 查勝率與成本挑 Agent |
| 統計精煉 | 拆粗、併冗餘後的全域手冊 \(H^*\) | 避免重複條目干擾，同時當線上 Step 0 語意檢索 \(N_k(q)\) 的大百科 |
| 帕累托篩選 | 貼合編排器能力的 \(H_{\text{base}}^{(O)}\) | 線上常駐底稿，讓小模型不會因技能太細而判錯 |

---

## 實驗結果與批判性閱讀

### 指標，以及「單價便宜不等於總花費便宜」

實驗一涵蓋 7 個一般與多跳問答（General／Multi-hop QA）資料集，以及數學推理的 MATH 與 AMC23，指標是 **Exact Match**（EM，完全命中率）和總推論花費（美分）。實驗二在 FRAMES 上由 GPT-5-mini 當裁判判定準確率，並統計總系統花費（美元）。

論文特別點出一件常被忽略的事：**每個 Token 單價低，不代表總花費低**。總成本是「單價 × 生成長度 × 互動步數」相乘。便宜的小模型常因能力不足產出又長又沒用的思考鏈或反覆重試，反而燒更多錢。SkillOrchestra 權衡的是整體成本，所以能同時拉高準確率、壓低帳單。

### 主實驗：又準又省

Router-R1 與 SkillOrchestra 同樣用 Qwen2.5-3B 當編排器；SkillOrchestra+ 則是同一本手冊換上更強的編排器骨幹（是哪一個，本文手邊資訊沒有說明）：

| 場景 | 方法 | 準確率（%） | 總花費 | 解讀 |
|---|---|---|---|---|
| 7 個 QA 平均（EM） | Router-R1（PPO） | 41.6 | 51.8 美分 | 98.02% 呼叫崩潰到 Llama-3.1-70B |
| 7 個 QA 平均（EM） | SkillOrchestra | 47.4（+5.8） | 38.4 美分 | 同樣用 Qwen2.5-3B 當編排器，又準又省 |
| 7 個 QA 平均（EM） | SkillOrchestra+ | 51.6（+10.0） | 41.6 美分 | 同一本手冊換更強的編排器，站上帕累托前緣 |
| MATH／AMC23 | Router-R1 | 55.8／25.0 | 6.5／1.6 美分 | |
| MATH／AMC23 | SkillOrchestra | 73.6／52.5 | 3.6／0.5 美分 | 數學推理大幅領先 |

數學推理的差距特別大，論文單獨畫了一張圖比較：

{{< image src="fig5-math-vs-router-r1.png" alt="SkillOrchestra 與 Router-R1 在數學推理上的準確率與推論花費對比長條圖" caption="圖 4｜數學推理上 SkillOrchestra 與 Router-R1 的準確率與花費對比。（原論文 Figure 5）" width="560px" >}}

圖說寫的是「準確率最多提升 22.5 個百分點，花費降低約 2 倍」。但拿上表直接相減，MATH 高 17.8 個百分點、AMC23 高 27.5 個百分點，兩個都不是 22.5。花費則是 Router-R1 的約 55%（3.6 對 6.5）與 31%（0.5 對 1.6），和「約 2 倍」相符。22.5 對應的是哪個資料集或哪種平均，手邊資訊無法確認，引用時最好連同這個落差一起說。

再看完整 Agent 編排。論文第一張圖把兩組實驗的準確率對花費畫在一起：

{{< image src="fig1-pareto.png" alt="兩組實驗的準確率對花費散佈圖，SkillOrchestra 與 SkillOrchestra+ 位於左上角的帕累托前緣" caption="圖 5｜多輪模型路由（左）與 Agent 編排（右）的效能與成本取捨，SkillOrchestra 位於帕累托前緣。（原論文 Figure 1）" >}}

越往左上角越好（越準、越省）。SkillOrchestra 落在帕累托前緣上，也就是在它的花費水準下，沒有別的方法能同時更準又更省。FRAMES 的具體數字：

| 方法 | 準確率（%） | 總花費（美元） | 解讀 |
|---|---|---|---|
| ToolOrchestra（GRPO） | 76.3 | 92.7 | search 99.7% 叫 GPT-5-mini，answer 97.9% 叫 GPT-5 |
| GPT-5（單一大模型編排） | 74.6 | 120.4 | 大模型硬扛多輪，性價比落後 |
| Claude Opus 4.5 | 77.9 | 758.1 | 成本超過 SkillOrchestra 十倍 |
| Gemini 3 Pro | 78.9 | 1729.3 | 長程多輪的 Token 帳單非常驚人 |
| **SkillOrchestra**（Qwen3-8B） | **84.3**（+8.0） | **72.7**（−21.6%） | 全場最準、最省 |

一個 8B 的開源編排器靠一本手冊，準確率贏 Gemini 3 Pro 5.4 個百分點，花費只有它的約 4%。表中的 +8.0 與 −21.6% 是相對 ToolOrchestra：\(84.3 - 76.3 = 8.0\)，\((92.7 - 72.7) / 92.7 \approx 21.6\%\)。

### 路由分佈：不再全押同一個模型

要確認 SkillOrchestra 真的分工了，而不是換個模型崩潰，得看呼叫分佈。論文把分佈和跨編排器遷移畫在同一張圖：

{{< image src="fig6-routing-transfer.png" alt="左半為 Router-R1 與 SkillOrchestra 的模型呼叫分佈，Router-R1 幾乎全押 Llama-3.1-70B；右半為同一本手冊套到不同編排器骨幹後的準確率提升" caption="圖 6｜技能式編排緩解路由崩潰（左），並能遷移到不同編排器（右）。（原論文 Figure 6）" >}}

左半是實驗一的分佈：Mixtral-8x22B 44.53%、Qwen2.5-7B 25.99%、Llama-3.1-70B 15.38%，另有 11.50% 由編排器 Qwen2.5-3B 自己回答，剩下約 2.6% 分散在其他模型。對照 Router-R1 把 98.02% 押在 Llama-3.1-70B，差別一目了然。

FRAMES 的分佈更有意思：search 模式 100% 派給最便宜又夠用的 Qwen3-32B；answer 模式只有 58.4% 動用 GPT-5，其餘分給 GPT-5-mini（10.0%）、Qwen3-32B 和數學專才模型（後兩者各自的比例此處未列出，合計約 31.6%）。

### 跨編排器遷移：同一本手冊，直接換骨幹

圖 6 右半最能說明「把知識寫成文字」的好處。從 Qwen2.5-3B 軌跡學出的手冊原封不動套到其他骨幹，完全不重訓，3 個一般問答資料集取平均：

| 編排器骨幹 | 沒有手冊 | 掛上手冊 | 增益（百分點） |
|---|---|---|---|
| Qwen2.5-3B（手冊來源） | 40.7 | 56.1 | +15.4 |
| Qwen2.5-7B | 35.7 | 60.0 | +24.3 |
| Mistral-7B | 36.5 | 59.8 | +23.3 |
| Llama-3.1-8B | 35.5 | 58.0 | +22.5 |
| Mixtral-8x22B | 46.5 | 61.3 | +14.8 |

所有骨幹都大幅進步，掛上手冊後的絕對表現大致隨骨幹變強而提高，最強的 Mixtral-8x22B 到 61.3%。增益最大的反而不是手冊來源，而是沒參與學習的 7B、8B 模型（+22.5 到 +24.3），說明手冊記下的派工知識不只對某個特定模型有效。

### 消融實驗：每個元件負責什麼

論文 Table 2 在 FRAMES 隨機 100 題、編排器 Qwen3-8B 上逐一拿掉元件（HB：手冊、Ref：精煉、Sel：帕累托篩選、FG：細粒度技能）：

| 消融設定 | 準確率 | 總花費 | 怎麼解讀 |
|---|---|---|---|
| No HB（完全拿掉手冊） | 71.0% | 122.9 美元 | 沒有結構化指引，亂繞路、狂燒錢又不準 |
| No Ref + Sel（只有探索） | 79.0% | 5.5 美元 | 光是粗糙的手冊就省下超過 95% 成本，漲 8 個百分點 |
| No Selection（探索＋精煉，無篩選） | 79.3% | 3.4 美元 | 合併冗餘後最省，但粒度沒對齊編排器，準確率卡住 |
| No FG Skills（只留粗技能） | 80.4% | 15.1 美元 | 粒度太粗、派工不準，又貴又掉分 |
| **Full System** | **85.0%** | **9.3 美元** | 效能與成本的最佳平衡 |

分工很清楚：**探索加精煉負責止血省錢**（122.9 美元降到 3.4 美元）**，細粒度技能加帕累托篩選負責把準確率推上去**（79.3% 升到 85.0%）。有三點值得多看一眼。第一，完整系統其實比 No Selection 貴（9.3 對 3.4 美元），它用一點成本換 5.7 個百分點，正是前面互動元件裡看到的取捨。第二，No FG Skills 掉分看似和「小編排器適合粗技能」矛盾，其實不衝突：重點不是一律粗或一律細，而是要先有細粒度的選項，再由帕累托篩選替編排器挑出它消化得了的深度；直接砍掉細粒度，等於拿走篩選能挑的選項。第三，這裡的 85.0% 是隨機 100 題的成績，和主實驗的 84.3% 不是同一組題目，不必強求一致。

---

## 限制與還沒回答的問題

這篇論文最大的價值，是用很低的資料與工程成本，證明「把路由策略寫成結構化文字手冊」打得贏昂貴的端對端 RL。但搬進生產環境前，有四件事要想清楚。

1. **強大模型的蒸餾紅利，以及成本算式的缺口**。離線精煉用的反思者是 GPT-5，某種程度上等於把頂尖商用模型的歸納能力蒸餾進手冊，小編排器的進步可能有一部分來自這裡。摘要主打的 700 倍與 300 倍學習成本降幅，原文沒給計算口徑，例如有沒有算進收集對照軌跡和 GPT-5 反思的 API 費用。
2. **長程多輪的 Prompt 負擔**。篩選瘦身後，附錄的 FRAMES 系統 Prompt 仍長達 7 到 8 頁。最多 50 輪的互動中，每一步都要重讀這份手冊，會吃掉可觀的輸入上下文、拉長延遲，實務上很依賴 Prefix Cache 或 KV Cache 來緩解。
3. **極小樣本的勝率雜訊，以及「良性的集中」**。探索集不到 50 題很省資料，但附錄 AMC 檔案顯示有些模型的勝率只來自 20 題，細分到單一技能後，合理推斷常只剩 1 到 2 題（論文未列出每項技能的樣本數），Beta 估計容易出現極端的 0% 或 100%。前面 Mixtral 檔案裡的「Pell-type equations: 100%」和「Constrained pairing/matching: 0%」，很可能就是這種情況（這是本文的推測）。FRAMES 的 search 模式 100% 派給 Qwen3-32B，本質上也是一種集中，只是剛好集中到便宜又夠用的選項；它和 RL 的路由崩潰在機制上是否真的不同，仍是值得追問的問題。
4. **依賴可評估的軌跡，以及冷啟動成本**。對照探索和帕累托驗證都需要「有標準答案或能自動判定成敗」的軌跡。面對全新領域、剛接入的工具，或沒有唯一答案的開放式生成任務，還得額外設計試跑與可靠的裁判機制。

此外，前文提過的實作細節（Beta 初始先驗、拆分與合併門檻、\(K\) 值與子圖切分方式、Confidence 怎麼算、第 3 步到底是程式算分還是 LLM 讀表）都會影響重現難度。

---

## 脫離這篇論文也成立的工程原則

就算不打算照抄 SkillOrchestra，下面幾條設計多 Agent 系統時都直接用得上。

**把編排知識從權重搬到可版控的手冊**。多模型、多工具的路由不必急著上 RL 微調。把能力需求、各 Agent 的勝率與成本寫成人讀得懂、能進 Git 的結構化文字，學習與除錯成本都低很多，之後熱插拔新模型、換工具、升級編排器時，只要局部更新檔案就能遷移。

**用操作模式當第一道閘門**。別讓編排器在「所有模型 × 所有工具」裡硬選。先拆成「先選模式、再挑 Agent」，選定模式的瞬間就鎖定合法工具、候選模型和專屬技能，也替「什麼時候該從查資料切去寫程式」這類規則找到存放位置。

**技能粒度要配合編排器，採兩層組裝**。規則不是越細越好，太細反而讓小編排器判錯子技能、派錯人。用驗證集做帕累托篩選挑出常駐底稿，長尾題再用語意檢索補 2 到 3 條相關技能，是準確率、穩定度和 Token 預算之間最務實的折衷。

**用成敗軌跡對比加統計拆併維護規則庫**。人工手寫的路由 Prompt 久了一定過胖、同義重複。借鏡這篇的閉環：用成功與失敗軌跡的差異反推能力缺口，再用「同一技能內變異太大就拆、不同技能間勝率沒差就合」定期重整。

{{< admonition type="tip" title="搬進產品時的兩個防坑提醒" >}}
**冷啟動與小樣本保護**。別只憑 1 到 2 題就把某模型在某技能標成 0%（等於永久封殺）或 100%（等於盲目信任）。可以替 Beta 分佈設保守的初始先驗（例如 \(\alpha_0 = 2, \beta_0 = 2\)），並設最小樣本數，不夠時退回該模式的整體勝率。拿前面 4 勝 1 敗的例子算，加上先驗後平均勝率是 \((2 + 4) / (2 + 2 + 4 + 1) = 6/9 \approx 67\%\)，比 80% 保守，也比較不會被少數幾題帶著走。

**把「LLM 判技能」和「程式算分」分開**。與其把整張勝率與價格表塞進 Prompt 讓小編排器心算，不如讓它專心輸出結構化的模式與技能權重（`<skill_analysis>`），再把「加權勝率 − \(\lambda\) × 成本」的算分和排序交給確定性的程式。決策更穩，也省下大量重複輸入的 Token，剛好補上前面提到的公式與 Prompt 落差。
{{< /admonition >}}

如果你對「把 Agent 的經驗寫成可演化的文件」這個方向有興趣，可以接著讀本站的 [SkillOpt 導讀](../skillopt/)（把技能文件當成可訓練的權重來優化）；想看另一種從成本角度挑模型組合的做法，可以讀 [AgentOpt](../agentopt/)。

---

## 結論

- **問題**：多輪複合式 AI 系統的派工，靜態路由跟不上狀態變化，RL 編排器又貴、難遷移，還會路由崩潰（Router-R1 98.02% 押同一個模型，ToolOrchestra 在 search 與 answer 分別 99.7%、97.9%）。
- **做法**：先選模式再選 Agent；從不到 50 題的成敗對照軌跡學出三元件手冊，用統計拆併精煉，再用帕累托篩選挑出貼合編排器的粒度；線上兩層組裝、每輪四步查表派工。
- **成果**：FRAMES 上 84.3%、72.7 美元，同時贏過 ToolOrchestra 和三個頂級商用模型；同一本手冊不重訓就讓其他骨幹提升 14.8 到 24.3 個百分點；呼叫分佈明顯分散。
- **要留意**：GPT-5 反思者的蒸餾紅利與成本倍數口徑、長 Prompt 負擔、極小樣本雜訊，以及對可自動判定成敗之軌跡的依賴。

路由知識可以是一份可讀、可版控、可遷移的文件，而它的粒度，要配合讀它的那個模型。
