---
# weight: 1
title: "Mem0 是什麼？AI Agent 長期記憶架構介紹與論文解析"
date: 2025-05-13
lastmod: 2026-12-21
draft: false
difficulty: 3
description: "Mem0 是什麼？它是替 AI Agent 加上長期記憶的開源工具。本文介紹 Mem0 論文的原理與兩種架構，和 RAG、完整對話、MemGPT、LangMem 比較，並整理 2026 年開源版拿掉圖記憶與更新機制後的差異。"
featuredImage: "featured-image.png"

tags: ["Large Language Model", "Agent Memory"]
categories: ["paper-intro"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "paper-intro/:contentbasename"
podcastUrl: "https://podcasters.spotify.com/pod/show/datasciocean/episodes/Mem0-AI-Agent--4-e3p45a7"
podcastDuration: "27 min"
---

<!--more-->

## Mem0 是什麼？

**Mem0 是一套開源的 AI Agent 記憶層：用 LLM 從對話中挑出值得記住的事實，存在模型外部，之後每次回答問題時，只取出最相關的幾筆。** 這樣 Agent 就能跨對話記住使用者，不必每次都把整段聊天紀錄重讀一遍。

它由 [mem0.ai](https://mem0.ai/research) 開發，2023 年 7 月就在 GitHub 上[釋出第一版](https://github.com/mem0ai/mem0/releases/tag/release)，到了 2025 年 4 月才以論文 [Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413) 完整說明設計。本篇文章介紹的就是這篇論文：它想解決什麼問題、兩種架構怎麼運作，以及實驗結果能說明什麼、不能說明什麼。

**先提醒一件事**：開源版現在的做法已經和論文不同。2026 年 4 月的改版拿掉了更新與刪除記憶的操作，也移除了下面會介紹的圖版本。想理解設計理念，論文仍然是最好的入口；目前的差異整理在[後面的段落](#mem0-現在和論文有什麼不同)。

## Mem0 想解決的問題

{{< image src="problem.png" alt="兩組並列的聊天範例：左側沒有長期記憶的 Agent 隔天忘記使用者吃素且不吃乳製品，推薦了 Chicken Alfredo；右側有記憶的 Agent 則正確記得這些偏好，推薦了素食且不含乳製品的義大利麵醬" caption="[Figure 1] Illustration of memory importance in AI agents." >}}

Mem0 主要是希望解決 Agent 在長期記憶 (Long-Term Memory) 上的問題。當 Agent 缺乏長期記憶時，就無法記住過去與人類互動的經驗，就無法根據人類的偏好，提供最適合的回答。如上圖 Figure 1 左圖所示，當人類在對話的一開始告訴 Agent 自己是一位素食主義者，要避免含有奶製品的食物時，Agent 在對話的後期因為缺乏記憶能力而忘記這些資訊，導致提供的建議不符合人類的需求。相反的，在 Figure 1 右圖中，Agent 透過長期記憶的能力，能夠記住人類的偏好，並且在後續的對話中提供符合人類需求的建議。

即使現在的 LLM 的 Context Window 不斷的增加，仍然無法完全解決長期記憶的問題。Mem0 的作者提出以下三點：
- 隨著與人類互動的次數增加，累積的對話內容以及思考過程終究會超過 LLM 的 Context Window，導致 LLM 無法記住所有的資訊
- 人類與 LLM 的互動過程中，經常會跳脫不同主題的討論。換句話說，當今天人類詢問一個主題 A 的問題時，LLM 的 Context Window 卻充斥著各種主題 A 不相關的資訊，可能會影響 LLM 的回答
- 大多數 LLM 都是基於 Transformer 架構，Transformer 的 Self-Attention 機制除了會隨著 Context Window 的增加而增加計算的複雜度，表現也會隨之下降

## Mem0 方法簡介

Mem0 主要包含以下兩種 Memory Architecture：
- **Mem0**: 單純透過 LLM 以及 Vector/Relational Database 來管理記憶
- **Mem0<sup>g</sup>**: 在 **Mem0** 的基礎上，加入了 Graph-Based 的記憶結構

下表把這兩種架構，和兩個更簡單的做法放在一起比較：把整段對話都放進 Prompt（Full Context），以及直接對聊天紀錄做 RAG。數字來自論文的 Table 2，在 LOCOMO 資料集上測得。

| | Full Context | 對聊天紀錄做 RAG | Mem0 | Mem0<sup>g</sup> |
|---|---|---|---|---|
| **存了什麼** | 原始對話 | 原始文字片段與 Embedding | 以自然語言寫成的簡短事實 | 事實，加上 Entity 與關係組成的圖 |
| **寫入時要做的事** | 無 | 切段、計算 Embedding | LLM 萃取事實，再和舊記憶比對 | 同 Mem0，再多做 Entity 與關係萃取 |
| **事實改變時** | 靠模型自己發現 | 不處理，新舊片段並存 | 更新或刪除舊記憶 | 在圖上偵測衝突後更新 |
| **每題讀取的 Token** | 26,031 | 512（最佳設定：兩段各 256） | 1,764 | 3,616 |
| **總延遲 p95** | 17.12 秒 | 1.91 秒 | 1.44 秒 | 2.59 秒 |
| **Judge 分數 (J)** | **72.90%** | 60.97% | 66.88% | 68.44% |

這裡答得最好的其實是 Full Context，因為 LOCOMO 的對話長度還塞得進 Context Window。Mem0 的賣點在於：只讀大約 7% 的 Token，分數就能追到相差約 6 個百分點。

### Mem0 的記憶管理方式

{{< image src="mem0.png" alt="Mem0 架構圖，擷取階段由 LLM 結合對話摘要與近期訊息產生新的擷取記憶，更新階段則由具工具呼叫能力的 LLM 將其與最相似的既有記憶比對，決定新增、更新、刪除或不做任何動作" caption="[Figure 2] Architectural overview of the Mem0 system showing extraction and update phase." >}}

Mem0 的記憶管理方式如上圖 Figure 2 所示，主要分為兩個階段：Extraction Phase 以及 Update Phase。
- **Extraction Phase**: 從對話紀錄中，提取值得被記住的資訊
- **Update Phase**: 將這些新的資訊與既有的記憶進行比對，再對既有記憶進行更新或是刪除

具體來說，在 Extraction Phase 中，會由一個 LLM 根據以下資訊，提取出一些 Candidate Fact，也就是有機會成為記憶的新資訊：
- 過去長時間的對話摘要 (Summary): 這個摘要由另外一個 LLM 根據資料庫中所儲存的對話紀錄定期產生
- 過去 M 則對話紀錄: 代表最新的 M 則對話紀錄，也是 Extraction Phase 要提取 Candidate Fact 的來源

而在 Update Phase 中，每個 Candidate Fact 都會與既有的記憶進行比對，確保記憶資料庫中的一致性。具體來說，針對每一個 Candidate Fact，都會從資料庫中取出與其 Embedding 最相似的 K 個 Retrieved Memory，然後將這些 Retrieved Memory 與 Memory Candidate 進行比對。

比對的方式是透過一個 LLM 以 Function-Calling 的方式，來決定要進行以下哪一種操作：
- ADD: 由於這個 Candidate Fact 是全新的資訊，因此將 Candidate Fact 加入到記憶資料庫中
- UPDATE: 透過 Candidate Fact 來更新資料庫中已經存在的記憶
- DELETE: 由於資料庫中已經存在的記憶與 Candidate Fact 是矛盾的，因此將資料庫中的記憶刪除
- NOOP: 不做任何操作

用一個例子來看會更清楚。假設資料庫裡已經有「Alice 吃素」和「Alice 住在台北」兩筆記憶：

| Alice 說 | Candidate Fact | 操作 | 資料庫的變化 |
|---|---|---|---|
| 「我最近養了一隻狗，叫 Max。」 | Alice 有一隻狗叫 Max | ADD | 新增一筆記憶 |
| 「我吃素，而且也不吃乳製品。」 | Alice 吃素且不吃乳製品 | UPDATE | 飲食那筆記憶補上乳製品 |
| 「我最近又開始吃肉了。」 | Alice 吃肉 | DELETE | 刪掉「吃素」那筆記憶 |
| 「我說過啦，我住台北。」 | Alice 住在台北 | NOOP | 不變 |

這一步正是 Mem0 和「直接對聊天紀錄做 RAG」最大的差別。RAG 會同時留著「吃素」和「吃肉」，等到回答時才讓模型自己處理矛盾。

作者在後續的實驗階段中，在 Extraction Phase 會取 M = 10 作為最新的對話紀錄。在 Update Phase 中，會取 K = 10 作為 Retrieved Memory。 在兩個階段所使用的 LLM 都是 GPT-4o-mini。

### Mem0<sup>g</sup> 的記憶管理方式

{{< image src="mem0-g.png" alt="Mem0g 圖式架構示意圖，entity extractor 與 relations generator 將訊息轉為三元組，conflict detector 在既有圖節點中搜尋衝突，update resolver 再套用變更以更新圖記憶" caption="[Figure 3] Graph-based memory architecture of Mem0<sup>g</sup> illustrating entity extraction and update phase." >}}

從上圖 Figure 3 可以看到，**Mem0<sup>g</sup>** 與 **Mem0** 的 Memory Architecture 相當類似，兩者都有 Extraction Phase 以及 Update Phase。不同的地方在於 **Mem0<sup>g</sup>** 是以 Graph-Based 的方式來管理記憶，而 **Mem0** 則是以 Vector/Relational Database 的方式來管理記憶。

在 Mem0<sup>g</sup> 中，Memory 會透過一個 Graph 來表示，一個 Graph \(G\) 會包含 Node \( V \), Edge \( E \) 以及 Label \( L \)。具體來說：

- **Node \( V \)**: 代表實體 (Entity)，例如：Alice, San Francisco
- **Edges \( E \)**: 代表實體之間的關係 (e.g., lives_in)
- **Labels \( L \)**: 代表實體的語意類型 (e.g., Alice - Person, San Francisco - City)

每個 Entity Node \(v \in V\) 包含三個組成部分:

1. Entity 的類別 (例如：Person, Location, Event)
2. Entity 的 Embedding \(e_v\)，捕捉實體的語意
3. Entity 的 Metadata，包括創建時間 \(t_v\)

在 Mem0<sup>g</sup> 中，Node 之間的關係會透過一個 Triplet \((v_s, r, v_d)\) 表示，其中 \(v_s\) 和 \(v_d\) 是 Source Node 和 Target Node，\(r\) 是連接它們的 Edge。

在 **Extraction Phase** 中，會透過 LLM 進行兩階段的處理：**Entity Extraction** 以及 **Relationship Generation**。

Entity Extraction 就是透過一個 Entity Extractor LLM 來從對話紀錄中提取出所有的 Entity，並且標示出這些 Entity 的類型。例如，如果對話內容是討論與旅遊相關的主題，那麼 Entity 就可能是「出發地點」、「目的地」、「出發時間」等。這些 Entity 會被轉換成 Graph 中的 Node，並且會被標示上類別 (Label)，例如「出發地點」的類別可能是「Location」，而「出發時間」的類別可能是「Date」。

Relationship Generation 則是透過一個 Relationship Generator LLM 來從對話紀錄中提取出所有的 Entity 之間的關係，並且標示出這些關係的類型。例如，如果對話內容是討論與旅遊相關的主題，那麼 Entity 之間的關係就可能是「出發地點」和「目的地」之間的關係是「Travel From-To」，而「出發時間」和「目的地」之間的關係是「Travel Date」。

在 **Update Phase** 中，則是根據目前新建立的 Triplet \((v_s, r, v_d)\) ，比較 Source Node 以及 Target Node 與 Graph 中既有的 Node 的 Embedding，從 Graph 中取出與這兩個 Node 較為類似的 Node，然後透過 Conflict Detection 以及 Update Resolver 來決定要將新的 Source Node 以及 Target Node 都加入到 Graph 中，還是只加入一個 Node，或是都不加入僅更新 Graph 中的資訊。

在 Mem0<sup>g</sup> 中，採用兩種 Memory Retrieval 的方式：
- Entity-Centric Approach: 基於一個 Query，先分析 Query 中的 Entity，然後從 Graph 中取出與這些 Entity 相關的 Node，並將這些 Node 既有的 Relationship 建立一個 Subgraph，這個 Subgraph 就是代表這個 Query 的 Relevant Contextual Information。
- Semantic Triplet Approach: 基於一個 Query，先將這個 Query 轉為一個 Dense Embedding，再拿這個 Embedding 與 Graph 中所有 Triplet 的 Textual Encoding 的 Embedding 進行比對，取出最相似的 K 個 Triplet，這 K 個 Triplet 就是代表這個 Query 的 Relevant Contextual Information。

在實驗階段中，作者使用 [Neo4j](https://neo4j.com/) 作為 Graph Database，並且使用 GPT-4o-mini 作為 Entity Extractor LLM 以及 Relationship Generator LLM。

## Mem0 的實驗結果

### 測試資料集的選擇

作者選用 [LOCOMO](https://aclanthology.org/2024.acl-long.747.pdf) 資料集作為 Benchmark，LOCOMO 專門用來評估對話系統中模型的長期記憶能力。LOCOMO 包含 10 個 Conversation，每個 Conversation 平均包含 600 則對話（平均約為 26K 個 Tokens）。每個 Conversation 平均有 200 個問題及其對應的標準答案。這些問題被分為多種類型：Single-Hop, Multi-Hop, Temporal (時間相關)以及 Open-domain。

### 衡量指標上的選擇

除了基本的 **F1 Score (F1)** 與 **BLEU-1 (B1)** 之外，作者再加入 **LLM-as-a-Judge (J)** 來提昇衡量的準確性。這三個指標都是衡量 LLM 的輸出與 Groundtruth 之間是否足夠一致。

除了上述指標外，作者也加入了 **Token Consumption** 來衡量不同的方法平均在處理每一個 Query 時，需要從 Memory Database 中取出多少 Tokens (這些 Tokens 會變成 LLM 的輸入)，以及 **Latency** 來衡量不同的方法平均在處理每一個 Query 時，所需要的時間。

### 實驗結果

{{< image src="exp.png" alt="LOCOMO 上的結果表格，列出 single-hop、multi-hop、open-domain 與 temporal 問題的 F1、BLEU-1 與 judge 分數，涵蓋 LoCoMo、MemGPT、A-Mem、LangMem、Zep 與 Mem0 等方法，Mem0 與 Mem0g 在多數欄位領先，例如 Mem0 在 single hop 的 J 達 67.13" caption="[Table 1] Performance comparison of memory-enabled systems across different question types in the LOCOMO dataset." >}}

從 Table 1 可以看到，Mem0 在 Single-Hop（67.13）與 Multi-Hop（51.15）的 Judge 分數最高，Mem0<sup>g</sup> 則在 Temporal（58.13）拿下第一。[MemGPT](../memgpt/) 這類只有 F1 與 BLEU-1 數據的 Baseline，在每一類問題的這兩個指標上都落後。至於 Open-domain，第一名是 Zep 的 76.60，Mem0<sup>g</sup> 以 75.71 緊追在後。

領先的幅度則各有不同。依照論文的說法，相對於各類別中最強的對手，Single-Hop 進步 5%、Multi-Hop 進步 7%、Temporal 進步 11%。

LOCOMO 這個 Benchmark 的有效性也在 Reddit 上被討論。有人認為 LOCOMO 這個資料集是有一些問題存在的，稍微修改一些實驗設定 [Zep 的表現甚至超越 Mem0 24%](https://www.reddit.com/r/LangChain/comments/1kg5qas/lies_damn_lies_statistics_is_mem0_really_sota_in/)，又或者是許多鄉民認為 [Mem0 的實驗設定有問題，才導致 Mem0 遠遠勝過其他的方法](https://www.reddit.com/r/LangChain/comments/1kash7b/i_benchmarked_openai_memory_vs_langmem_vs_letta/)。

此外，第二個值得注意的點是，Mem0<sup>g</sup> 相對於 Mem0 加入了 Graph-Based 的結構來儲存記憶，設計更複雜的 Extraction Phase 以及 Update Phase，然而卻只有在 Open-Domain 與 Temporal 的類別上表現的比 Mem0 好。作者針對原因並沒有做太深入的分析。

{{< image src="exp-2.png" alt="圖表繪出檢索延遲 p50 與 p95 (秒) 並疊加 LLM-as-a-judge 分數，涵蓋 A-Mem、LangMem、RAG、Zep、Mem0 與 Mem0g，Mem0 延遲最低 (p50 0.15 秒) 同時仍有具競爭力的 66.9% 分數" caption="[Figure 4a] Comparison of search latency at p50 (median) and p95 (95th percentile) across different memory methods (Mem0, Mem0<sup>g</sup>, best RAG variant, Zep, LangMem, and A-Mem)." >}}

{{< image src="exp-3.png" alt="圖表繪出總回應延遲 p50 與 p95 (秒) 並疊加 LLM-as-a-judge 分數，涵蓋 A-Mem、OpenAI、LangMem、RAG、Zep、Mem0、Mem0g 與 full-context，Mem0 延遲維持低點 (p50 0.71 秒) 且有 66.9% 分數，而 full-context 最慢但分數最高達 72.9%" caption="[Figure 4b] Comparison of total response latency at p50 and p95 across different memory methods (Mem0, Mem0<sup>g</sup>, best RAG variant, Zep, LangMem, OpenAI, full-context, and A-Mem)." >}}

上圖的 Figure 4a 與 Figure 4b 分別是針對不同方法衡量在 LOCOMO 整體資料集上的 LLM-as-a-Judge Score, Search Latency 以及 Total Response Latency 的表現。Mem0 的檢索速度是所有方法中最快的（p50 為 0.148 秒），而且兩個版本的分數都高於其他記憶系統與所有 RAG 設定。

不過圖中有兩點很容易被忽略。第一，分數最高的仍然是 Full Context 的 72.9%，所以 Mem0 提供的是一種取捨：答案稍微差一點，換來低很多的延遲與 Token 用量。第二，LOCOMO 的對話平均只有 26K 個 Token，而「對話長到塞不進 Context Window」這個 Mem0 最想解決的情境，在這裡並沒有被測試到。

加上 Graph 的版本，整體分數多了約 1.6 個百分點，代價是儲存量變成兩倍（每段對話約 14K 對 7K 個 Token），檢索也比較慢（p50 為 0.476 秒對 0.148 秒）。除非你的問題特別依賴時間，或是人事物之間的關係，否則先用簡單的版本會比較划算。

## Mem0 現在和論文有什麼不同

**目前的開源版 Mem0 已經不是論文描述的樣子。從 2026 年 4 月的改版開始，它只會新增記憶，不再更新或刪除；圖記憶也只在 Mem0 的雲端平台上提供。** 完整的變更可以看官方的[升級指南](https://docs.mem0.ai/migration/oss-v2-to-v3)。

| | 論文（2025 年 4 月） | 開源版（2026 年 4 月之後） |
|---|---|---|
| **寫入流程** | 先萃取事實，再由 LLM 判斷如何處理 | 只呼叫一次 LLM 萃取事實 |
| **記憶操作** | ADD、UPDATE、DELETE、NOOP | 只有 ADD |
| **事實改變時** | 修改或刪除舊記憶 | 新舊都保留，檢索時把最新的排在前面 |
| **檢索方式** | Embedding 相似度 | 結合 Embedding 相似度、BM25 關鍵字與 Entity 比對 |
| **圖記憶** | Mem0<sup>g</sup>，使用 Neo4j | 已移除，改為雲端平台的內建功能 |

這個改變，是把困難的判斷從「寫入時」移到「讀取時」。寫入時就刪除，資料庫會比較精簡，但只要 LLM 判斷錯一次，資訊就永遠消失了。全部保留比較安全，代價是檢索的排序必須夠準，才能讓最新的事實排在最前面。

Mem0 官方[表示](https://github.com/mem0ai/mem0)，新設計讓 LoCoMo 分數從 71.4 提升到 92.5。這個數字要保守看待：它是廠商自己做的測試，跑在雲端平台上，官方也說明開源版不會得到完全相同的結果。另外，因為實驗設定不同，它也不能直接和論文裡的 66.88 相比。

### 最精簡的使用範例

安裝目前的版本（`pip install mem0ai`）之後，新增與搜尋記憶的寫法如下：

```python
from mem0 import Memory

memory = Memory()   # 預設使用 OpenAI，需先設定 OPENAI_API_KEY

memory.add(
    [{"role": "user", "content": "我吃素，而且不吃乳製品。"}],
    user_id="alice",
)

hits = memory.search("今天晚餐煮什麼好？", filters={"user_id": "alice"}, top_k=3)
for hit in hits["results"]:
    print(hit["memory"], hit["score"])
```

如果你參考的是比較舊的教學，要注意 `search()` 現在必須把使用者 ID 放在 `filters` 裡，直接傳 `user_id=` 會報錯。

## Mem0 vs MemGPT vs LangMem 比較

**最大的差別在於「誰來管理記憶」。Mem0 由 Agent 外部的獨立流程處理；MemGPT 讓 Agent 自己透過工具呼叫修改記憶；LangMem 則是一套工具，讓你在 LangGraph 應用中做出這兩種設計。**

| | Mem0 | [MemGPT](../memgpt/)（現為 Letta） | [LangMem](../../other/langmem-intro/) |
|---|---|---|---|
| **核心概念** | 任何 Agent 都能呼叫的記憶層 | 像作業系統一樣管理 Agent 的 Context Window | 搭配 LangGraph 的記憶工具 |
| **誰決定要記什麼** | 流程中的萃取步驟 | Agent 自己 | Agent 自己，或背景程式 |
| **適合的情況** | 已經有 Agent，想加上使用者記憶 | 想打造以自主記憶為核心的 Agent | 本來就在用 LangGraph |

想看比較新的研究方向，可以參考把記憶拆成多種類型的 [MIRIX](../mirix/)，以及把大量記憶小判斷交給小型評分模型的 [Jev-Mem](../jev-mem/)。

## 常見問題（FAQ）

### Mem0 就是 RAG 嗎？

不太一樣。兩者都會檢索文字再放進 Prompt，但 RAG 搜尋的通常是現成文件，Mem0 則是先從對話中寫出自己的記憶，再搜尋這些記憶。同一個 Agent 可以兩種都用：用 RAG 查公司文件，用 Mem0 記住每位使用者說過的話。

### 模型的 Context Window 已經很長，還需要 Mem0 嗎？

對話不長的話，多半不需要。在論文自己的實驗裡，Full Context 的分數反而更高。當對話會持續好幾週、有大量使用者各自累積歷史，或是每次回覆都重讀全部內容太慢太貴時，記憶層才真正划算。

### Mem0 要付費嗎？

開源版可以免費自行架設，但它呼叫的 LLM 與 Embedding 仍然要付費。Mem0 另外有雲端平台，提供免費方案；以 2026 年 12 月的[定價頁](https://mem0.ai/pricing)來看，圖記憶只列在客製方案中。

## 結語

本篇文章介紹 [Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413) 論文，了解 **Mem0** 與 **Mem0<sup>g</sup>** 是如何從原始的對話紀錄透過 Extraction Phase 與 Update Phase 來管理長期記憶；以及 Mem0<sup>g</sup> 如何透過 Graph-Based 的結構來儲存記憶。

在 LOCOMO 資料集上，兩個版本的整體分數都勝過其他記憶系統，回答速度也遠快於讀完整段對話，不過答得最好的仍然是後者。最值得帶走的，是每個記憶系統都得回答的設計問題：矛盾的資訊，要像論文一樣在寫入時解決，還是像現在的 Mem0 一樣留到讀取時再處理？

在論文中並沒有詳細的呈現 Mem0 與 Mem0<sup>g</sup> 中所使用的 Prompt，但是在 GitHub 上可以找到兩個 Prompt 檔案。因為圖記憶的程式碼已經從主分支移除，以下連結指向 1.0.0 版：
- **Mem0**: [mem0/configs/prompts.py](https://github.com/mem0ai/mem0/blob/v1.0.0/mem0/configs/prompts.py) 
- **Mem0<sup>g</sup>**: [mem0/graphs/utils.py](https://github.com/mem0ai/mem0/blob/v1.0.0/mem0/graphs/utils.py)
