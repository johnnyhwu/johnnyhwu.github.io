---
# weight: 1
title: "VideoDR：多模態 AI 的新戰場 — 當「影片理解」遇上「開放網路搜尋」的挑戰與機遇"
date: 2026-01-25
lastmod: 2026-01-25
draft: false
difficulty: 3
description: "VideoDR 論文導讀：打破影片理解與 Agentic Search 的隔閡。本文深度解析全新的 Video Deep Research 任務，揭示多模態 AI 在處理長序列時的「目標漂移」挑戰。透過 Workflow 與 Agent 的對比實驗，了解視覺錨點 (Visual Anchors) 如何結合開放網路搜尋，重新定義 Video QA 的未來。"
featuredImage: "featured-image.jpg"

tags: ["Vision Language Model", "Deep Research", "Benchmark"]
categories: ["paper-intro"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "paper-intro/:contentbasename"
---

<!--more-->

## 前言

在人工智慧的研究浪潮中，我們見證了 Video Understanding 與 Agentic Search 各自的飛速發展決。然而，這兩個領域之間長期存在著一道鴻溝。今天要探討的這篇論文 **《Watching, Reasoning and Searching: A Video Deep Research Benchmark on Open Web for Agentic Video Reasoning》** (以下簡稱 **VideoDR**)，正是為了填補這塊拼圖而生。([arXiv 原文](https://arxiv.org/abs/2601.06943) | [GitHub](https://github.com/QuantaAlpha/VideoDR-Benchmark))

### 一分鐘摘要
這篇論文定義了一個全新的任務 —— **Video Deep Research**。不同於以往「答案就在影片裡」的封閉式問答，這個任務要求 AI 模型必須先從影片中提取視覺線索 (Visual Anchors)，轉化為搜索查詢，並在 Open Web 上進行多步檢索與推理，才能找到最終答案。作者構建了一個經過嚴格「雙重消融測試」的高難度 Benchmark，並對比了 **Workflow** 與 **Agentic** 兩種主流範式，揭示了模型在處理長序列任務時面臨的「目標漂移」挑戰。

### 核心價值

在我們深入探討之前，必須先釐清這篇論文解決了什麼「痛點」。

1.  **突破「封閉式證據」的限制**: 
    傳統的 Video LLMs 評測 (如 Video-MME) 假設所有答案都在影片裡。但在現實生活中，影片往往只是「引子」。例如，看到旅遊 Vlog 裡的某個無名雕像，我們想知道它的歷史背景。這需要模型**跳出影片，走向網路**。

2.  **彌補「純文字搜索」的不足**: 
    現有的 Search Agents (如 Search-o1，或是專注於文字的 [WebResearcher](../web-researcher/) 架構) 大多從文字問題出發。然而，**視覺資訊具有不可替代性**。很多時候，我們無法用文字精確描述影片中的物體，必須依賴模型對「多幀視覺信號」的理解與提取。

3.  **對 Agent 架構的現實檢驗**: 
    業界對於該用穩定的 Workflow 還是靈活的 Agent 一直爭論不休。這篇論文提供了一個公平的競技場，讓我們看清了兩者的邊界。

### 導讀: 最讓我們驚豔的洞見

這篇論文最讓我們印象深刻的並非某個新模型架構，而是其**對問題本質的深刻剖析**與**反直覺的實驗結果**。以下是貫穿整份論文的兩個核心觀點: 

{{< admonition tip "核心觀念 1: 視覺錨點的雙重依賴" >}}
VideoDR 最精彩的地方在於它對數據集的「潔癖」。作者通過一種**否定式**的定義來篩選數據: 
*   如果不上網只看片能回答 -> **刪除** (這是傳統 Video QA) 。
*   如果不看片只上網能回答 -> **刪除** (這是 Text Search) 。

留下來的，是那些**必須**先看懂影片中的視覺暗示 (Visual Anchors)，才能構建出有效搜索策略的問題。
{{< /admonition >}}

{{< admonition tip "核心觀念 2: Agentic 並非萬靈丹" >}}
我們通常認為 End-to-End 的 Agent 越強越好。但這篇論文的實驗狠狠地打醒了我們: 
**Agent 的表現高度依賴模型能力，且容易受 Goal Drift 影響。**
對於許多模型而言，隨著搜尋次數變多，它們會更容易受到網路上的大量文字資訊的影響，反而「忘記」了最初在影片裡看到的關鍵視覺訊息。這時，看似死板的 Workflow 反而因為將視覺訊息固化為文字，表現得更為穩健。
{{< /admonition >}}

## 問題定義

### 現狀的斷裂: 兩座孤島
在我們深入研究 VideoDR 之前，我們必須先理解為什麼這個領域需要這篇論文。在 VideoDR 出現之前，多模態 AI 的研究彷彿被割裂在兩座互不相通的孤島上: 

*   **孤島 A: 封閉式影片問答**
    *   **現狀**: 傳統的 Benchmark (如 Video-MME, MVBench) 假設**答案就在影片裡**。模型只需要具備足夠強的視覺感知能力，就能從畫面、字幕或旁白中提取答案。
    *   **痛點**: 這與現實脫節。當我們看完一部旅遊 Vlog，想知道「片中那家餐廳的訂位電話」或「那個雕像的歷史背景」時，這些資訊根本不在影片裡。
*   **孤島 B: 純文本深度搜索**
    *   **現狀**: 現有的 Agent 評測 (如 GAIA, Search-o1) 大多從**文字指令**開始。即便支援多模態，也往往只處理靜態截圖。
    *   **痛點**: 它們缺乏**時間維度 (Temporal Dimension)** 的感知。這些模型無法理解「影片第 5 分鐘出現的那個建築」與「第 10 分鐘出現的內部裝潢」是同一個地點，更無法從動態的視覺流中提取搜尋的線索。

### 核心痛點: 缺失的連結
我們發現，現實世界中的 Video Question Answering 往往是 **Open-domain Factoid** 的。這意味著: 
1.  **知識在網上**: 答案分佈在互聯網的海量資訊中，而非影片內。
2.  **索引在片中**: 搜索的關鍵字必須通過理解影片的視覺細節 (Visual Anchors) 來生成。

過去的模型要麼「只懂看片但不能上網」，要麼「只懂上網但看不懂時間序列」。**VideoDR 的核心洞見，就是強行將這兩者綁定，填補了「影片感知」與「網路搜尋」之間的真空地帶。**

## 方法介紹

為了測試模型是否具備這種「看片 + 搜尋」的綜合能力，作者並沒有提出一個新模型，而是精心設計了一套**評測任務**與**數據構建流程**。這部分是論文方法論的精華，特別是其數據過濾的邏輯，充滿了設計巧思。

### 任務定義
首先，我們用數學語言來精確描述這個任務。VideoDR 將任務定義為函數 \( f \): 

$$ f : (V, Q; S) \rightarrow A $$

其中每一個變數都代表了特定的約束: 
*   **\( V \) (Video)**: 輸入的影片。它是所有推理的起點 (Anchor) 。
*   **\( Q \) (Question)**: 自然語言問題。這個問題是設計過的，無法單憑 \( V \) 或外部常識直接回答。
*   **\( S \) (Search Tool)**: 瀏覽器搜索工具。這是模型獲取外部知識 \( K_{web} \) 的唯一途徑。
*   **\( A \) (Answer)**: 最終輸出的事實性答案，必須唯一且可驗證。

{{< admonition tip "核心觀念: Visual Anchor 與 Multi-Hop Reasoning" >}}
這個公式背後隱藏著兩個關鍵操作步驟，這也是我們在討論中反覆強調的重點: 
1.  **Visual Anchor 提取**: 模型必須先「看」影片，將模糊的視覺訊號 (如「那個紅色的圓頂建築」) 轉譯為具體的文本實體 (如「聖保羅大教堂」) 。
2.  **Multi-Hop Reasoning**: 模型不能只搜一次。它通常需要進行 `Video -> Web -> Video -> Web` 的迭代交互。例如: 先確認地點 (Web) ，再回看影片確認路線 (Video) ，最後搜索該路線上的特定商店 (Web) 。
{{< /admonition >}}

{{< image src="figure2.png" alt="VideoDR 任務範例「Video Deep Research」：給定一段博物館參觀影片與問題「在博物館『不容錯過』推薦展品中，離主要入口最近的文物之博物館註冊編號是什麼？」，圖示展示如何透過多幀與多跳推理，依序查閱三個證據來源 (官方博物館網站、參觀指南、一樓地圖)，逐步解出博物館名稱 (大英博物館)、不容錯過清單 (12 個候選)、離入口最近的展品 (Shiva Nataraja)，最終得到註冊編號 WB.67" caption="VideoDR 任務範例: 從識別博物館 (Visual Anchor) ，到搜尋必看清單 (External Knowledge) ，再結合地圖定位具體展品 (Multi-Hop Reasoning) ，最終得出註冊編號。" >}}

### 數據構建: 漏斗式過濾
這篇論文最精彩的部分在於數據集的建立。作者不追求數量 (最終僅 100 題) ，而是追求極致的質量。

#### 負樣本過濾
在人工標註前，先剔除「作弊」的可能性: 
*   剔除 **單一場景**: 缺乏時序推理的必要性。
*   剔除 **熱門話題**: 這是為了防止模型利用訓練數據中的世界知識直接回答 (例如「Taylor Swift 2024 演唱會地點」) 。我們要求模型必須依賴**當下**的影片內容。
*   剔除 **孤立內容**: 網上找不到其他資訊的影片。

#### 雙重消融測試
這是 VideoDR 的黃金標準。每一個標註好的樣本 \((V, Q, A)\)，都必須通過兩項嚴格測試才能存活: 

1.  **唯搜尋測試**: 
    *   **操作**: 只給人類 \( Q \) 和搜尋工具 \( S \)，不給影片 \( V \)。
    *   **判定**: 如果能答對，代表問題洩題了 (Information Leakage) ，**刪除**。
    *   **目的**: 確保問題具有**視覺依賴性**。

2.  **唯影片測試**: 
    *   **操作**: 只給人類 \( V \) 和 \( Q \)，不准上網搜尋。
    *   **判定**: 如果能答對，代表這是傳統 Video QA，**刪除**。
    *   **目的**: 確保問題具有**外部知識依賴性**。

**只有同時通過這兩項測試的樣本，才具備「雙重依賴性」，這就是 VideoDR 數據集的獨特之處。**

{{< image src="figure1.png" alt="兩欄式流程圖，說明 VideoDR 的資料構建流水線：左側顯示從六大主題類別經分層抽樣建立候選影片池、人工篩選淘汰低品質影片，並透過結合多幀推理與多跳推理設計問題；右側顯示品質控管流程，透過 Web-only 與 Video-only 雙重相依性測試淘汰僅靠單一來源就能作答的題目，再經人工難度分級 (低/中/高) 與人工複核，最終得到 100 個任務" caption="VideoDR 的數據構建流水線: 從候選影片池出發，經過嚴格的負樣本過濾，再通過雙重消融測試 (Web-only & Video-only) ，最終得到高質量的評測樣本。" >}}

### 評測範式: Workflow vs. Agent

作者在實驗中標準化了兩種解題策略:

#### Paradigm A: Workflow
這是一種 **「先筆記，後搜尋」** 的策略。
1.  **感知階段**: 
    *   模型讀取影片 \( V \) (轉化為 Visual Tokens) 。
    *   根據問題 \( Q \)，生成一段詳細的**結構化中間文本**，描述影片中的關鍵視覺線索。
    *   **關鍵操作**: 生成文本後，**丟棄原始影片 \( V \)**。
2.  **推理階段**: 
    *   模型僅使用上述生成的文本和問題 \( Q \)，利用搜尋工具 \( S \) 找答案。

*   **實作細節**: 這階段不使用 RAG 來檢索影片幀，而是依賴 MLLM 的 Long Context 能力一次性讀取並總結影片。

#### Paradigm B: Agent
這是一種 **「帶記憶的持續對話」** 策略。
1.  **初始化**: 將影片 \( V \) 的 Visual Tokens 放入 Context 開頭。
2.  **ReAct 循環**: 模型進入 `While` 迴圈: 
    *   觀察 Context (包含原始影片 tokens) 。
    *   生成 **Thought** 與 **Action**。
    *   執行搜尋，將 **Observation** (網頁摘要) Append 到 Context 的尾部。
3.  **決策**: 模型自主決定何時停止搜尋並輸出答案。

*   **實作隱患**: Context 結構為 `[Video Tokens] + [History] + [Search Results]`。隨著搜尋次數增加，Context 尾部的文字越來越多，模型對開頭 Visual Tokens 的注意力會被稀釋，導致我們觀察到的 **Goal Drift** 現象。

## 實驗結果

這篇論文的實驗部分並不是為了證明「某個新模型 SOTA 了」，而是為了回答一個更本質的問題: **「在處理需要長時間推理的影片任務時，我們到底應該把影片轉成文字 (Workflow) ，還是直接讓大模型端到端處理 (Agent) ？」**

作者選用了目前主流的閉源模型 (GPT-4o, Gemini-1.5 Pro) 與開源模型 (Qwen2-VL, MiniCPM-V 等) ，在 Workflow 與 Agent 兩種範式下進行了「雙雄對決」。

### Agent 並非萬靈丹

這大概是實驗中最讓我們意外的發現。直覺上，我們認為讓模型自主決定何時看、何時搜 (Agent) 應該比死板的步驟 (Workflow) 更強，但數據講了一個不同的故事。

{{< image src="table1.png" alt="表格比較六個模型 (Qwen3-Omni-30B-A3B、InternVL3.5-14B、MiniCPM-V 4.5、Gemini-3-pro-preview、GPT-4o、GPT-5.2) 與人類基準在 Workflow 與 Agentic 兩種範式下，依難度 (Low/Mid/High) 劃分的準確率 (%)；Gemini-3-pro-preview 的平均分數在 Agentic 下從 69 上升到 76，而 MiniCPM-V 4.5 則從 25 大幅下滑到 16" caption="Table 1: 不同模型在 Workflow 與 Agent 兩種範式下的表現對比。注意 Gemini 在 Agentic 下提升顯著，但 MiniCPM-V 卻出現暴跌。" >}}

*   **強者更強**: 對於 **Gemini-1.5 Pro** 這樣具有超長 Context Window 和強大推理能力的模型，切換到 Agent 模式帶來了顯著提升 (準確率從 69% 升至 76%)。它能有效駕馭複雜的交互循環。
*   **弱者崩潰**: 對於能力較弱或開源模型 (如 **MiniCPM-V 4.5**) ，切換到 Agent 模式後，表現反而**暴跌** (從 25% 跌至 16%) 。
*   **數據背後的故事**: 這證明了 Agent 是一把雙面刃。對於弱模型而言，Workflow 產出的「結構化中間文本」雖然丟失了部分細節，但它提供了一個**穩定的錨點 (Stable Anchor)**。一旦拿掉這個錨點，讓弱模型直接面對海量的搜尋結果與原始影片 Tokens，它們的注意力機制就會「迷路」。

### 目標漂移: 長影片的詛咒

為了深入探究「為什麼 Agent 會失敗」，作者按**影片時長**對結果進行了分層分析。

{{< image src="table2.png" alt="表格比較同六個模型與人類基準在 Workflow 與 Agentic 兩種範式下，依影片長度 (Short/Medium/Long) 劃分的準確率 (%)；在 Long Video 類別中，多個模型於 Agentic 模式下表現急劇下降，例如 Qwen3-Omni-30B-A3B 從 50 降至 20，GPT-5.2 從 70 降至 50" caption="Table 2: 不同影片時長下的表現。請注意在 Long Video 類別中，許多模型在 Agent 模式下的表現急劇下降。" >}}

{{< admonition tip "驚人發現: 越長越容易忘" >}}
實驗數據顯示，隨著影片變長 (Long Videos)，Agent 的優勢不僅消失，甚至變成劣勢。
例如，**Qwen3-Omni** 在短影片上有 38% 的準確率，但在長影片上掉到了 **20%**。這證實了我們討論過的 **「目標漂移 (Goal Drift)」** 現象: 
在 Agent 模式的長對話歷史中，模型逐漸「稀釋」了對開頭 Visual Tokens 的注意力。搜著搜著，它就忘記了影片中那個「幾分幾秒出現的微小視覺線索」，轉而被網上搜到的熱門但錯誤的信息帶偏。
{{< /admonition >}}

### 錯誤分析: 視覺錨點的丟失
作者進一步分析了錯誤類型，數據再次佐證了上述觀點。

{{< image src="table5.png" alt="表格依錯誤類型 (Categorical、Incomplete、Not Found、Numerical、Context、Semantic、Reasoning、Others) 列出各模型在 Workflow 與 Agentic 設定下的錯誤數量；Categorical (類別錯誤) 在多數模型中都是最主要或接近最主要的錯誤類型，例如 MiniCPM-V 4.5 在 Workflow 下有 25 個、Agentic 下有 36 個類別錯誤，分別佔總錯誤數 75 與 84 的相當比例" caption="Table 5: 錯誤類型分佈。Categorical Error (類別錯誤) 是主要殺手，暗示了搜尋目標的偏離。" >}}

*   **Categorical Error (類別錯誤)** 佔比最高。
    *   這意味著模型並不是「算錯了數值」或「推理邏輯錯誤」，而是**一開始就找錯對象了** (例如: 題目問 A 博物館，模型去搜 B 博物館) 。
    *   這直接證明了模型在多輪搜尋後，丟失了從影片中提取的 **Visual Anchor**。一旦第一步的視覺鎖定失效，後面的推理再強也是白搭。

### 效率分析: 忙碌不代表有效

{{< image src="table4.png" alt="表格列出各模型在 Workflow 與 Agentic 設定下的工具使用統計，包含平均思考 (think) 次數、搜尋 (search) 次數與總耗時 (秒)；GPT-5.2 耗時遠高於其他模型 (Workflow 569 秒、Agentic 1375.8 秒) 且思考與搜尋次數最多，Gemini-3-pro-preview 雖然也偏慢 (422-449 秒) 但準確率最高" caption="Table 4: 工具使用次數統計。Gemini 雖然慢但準，Qwen 搜得多卻沒用。" >}}

*   **無效檢索**: 部分開源模型在 Agent 模式下搜尋次數激增，但準確率不升反降。這說明它們在進行無效的「廣撒網」。
*   **有效反思**: 表現最好的 Gemini，其 **Thinking Steps (思考步數)** 明顯更多。這告訴我們，在 Video Deep Research 中，**「停下來思考 (Reflection)」** (比如反思: 「我搜到的這個信息和影片裡的畫面吻合嗎？」) 比盲目搜尋更關鍵。

## 結論

這篇論文成功地填補了 Video QA 與 Deep Research 之間的空白。
1.  **問題**: 解決了現有評測中「視覺感知」與「外部搜索」脫節的痛點。
2.  **方法**: 提出 **VideoDR** 任務，利用嚴格的「雙重消融過濾」構建了必須同時依賴視訊錨點與網路證據的數據集。
3.  **發現**: 通過 Workflow 與 Agent 的對比實驗，揭示了 **Long-horizon Consistency** 與 **Goal Drift** 是當前多模態 Agent 的最大瓶頸。
