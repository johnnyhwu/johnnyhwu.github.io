# 全站 AI 助教

> 一句話：無狀態 Cloudflare Worker 內的 Pi Agent（`@earendil-works/pi-agent-core`＋`pi-ai`，版本鎖在 `cloudflare-worker/package.json`）以 8 個**唯讀**工具回答站內問題，搭配 Hybrid Retrieval、Weekly Credits、多供應商故障轉移與 D1 對話保存。無 Durable Objects、無 `nodejs_compat`。
>
> **本檔**：前端 UX、設計理由、護欄紅線、檢索校準。**`cloudflare-worker/README.md`**：API、SSE、工具回傳、計點、路由、session、設定、部署的唯一規格（§2.3–§6）。模型 id 只寫在 `wrangler.toml` 與 `src/`。

## 1. 檔案地圖

| 層 | 檔案 | 職責 |
|---|---|---|
| 前端 | `layouts/_partials/site-chat.html` | `baseof.html` 每頁渲染：FAB、抽屜、`page_type` 判定、各頁 3 個快捷提問 |
| 前端 | `assets/css/chat.css` | FAB、抽屜／Bottom Sheet、歷史清單樣式 |
| 前端 | `assets/js/chat.js` | 抽屜／Bottom Sheet、SSE 串流、額度條、歷史紀錄、中斷重試、`page_context`、安全 Markdown＋KaTeX（`window.DSOChat`） |
| Worker | `cloudflare-worker/src/*.js` | 逐檔職責見 `cloudflare-worker/README.md` §1 |
| 資料 | `scripts/build_search_index.py`、`layouts/home.agent*.json` | 搜尋索引；`/api-data/graph.json`、`/api-data/roadmaps.json` |

## 2. 前端與 UX

- **開關**：`config/_default/params.toml [chat]`（`enable`、公開的 `turnstileSiteKey`），端點沿用 `[auth].apiEndpoint`。
- **7 種 `page_type`**：`home`／`post`／`roadmap`／`tags`／`tag`／`list`／`other`，各頁 3 個快捷提問。
- **`page_context`**：`page_type`、`url`、`lang`、`slug`、`title`、`active_heading`（IntersectionObserver 追蹤文章 h2／h3）、`selected_tag`（`tag-graph.js` 的 `dso:tag-select` 事件）、`active_roadmap`（`/roadmap/` 視窗中的路線卡或文章的路線膠囊），另送 `local_done_slugs`。Worker 端一律清洗。
- **本機保存**：`localStorage['dso-chat-v1']` 保留最近 20 則（含來源）＋目前 `session_id`，跨頁延續；「開新對話」清除本機副本。送出時帶 `session_id` 與最近 4 輪（D1 無歷史時的 fallback）。點抽屜內站內連結以 `sessionStorage` 旗標在下一頁自動重開抽屜。
- **額度條**：「本週剩餘 N%」進度條；< 20% 轉 amber＋補滿日期提示；匿名用完 → Google／GitHub 登入卡片（`dsoAuth.openLoginModal({ source: 'chat' })`）；登入用完、每日上限各有提示。額度只在**第一次打開抽屜**時查詢，`dso:auth-change` 時重查。
- **歷史紀錄**：時鐘圖示開精簡切換清單，兩段式刪除單筆／全部刪除；Worker 回 `{ available: false }` 時隱藏按鈕。
- **Guardrail 提示**：`400 INPUT_BLOCKED`／`INPUT_REJECTED` 在泡泡內顯示溫和雙語說明（`chatInputBlocked`／`chatInputRejected`，`.is-guardrail`），不扣額度、不寫入對話歷史、不出現「重試這題」。
- **中斷降級**：串流在 `done` 前中斷或 `error` 時保留半段文字＋柔和提示＋「重試這題」，不寫入歷史；重試取代該組問答。
- **安全渲染**：Markdown 一律先 escape，只放行 http(s) 與站內相對連結；提問 ≤ 600 字。
- **FAB 位置**：桌面（≥ 1080px）在 `#dso-back-to-top` 正上方；< 1080px 文章頁疊在 `#dso-toc-fab` 上方、其他頁直接在 back-to-top 上方；E2E 檢查 0 重疊。
- **降級**：Worker 未設定 LLM（`enabled: false`）或 API 不可達時抽屜只顯示柔和提示，**絕不拋 JS error、不影響閱讀**。

## 3. Pi Agent 後端（設計重點）

檢查順序、SSE 事件、錯誤碼、8 個工具的回傳格式見 `cloudflare-worker/README.md` §2.3。以下是改動時要守住的設計決定：

- **先擋便宜的、再花錢**：Layer 1 規則與額度檢查都在任何外部呼叫之前；失敗與中斷一律全額退還。
- **Input Guardrail 紅線**：本站是 AI 技術部落格，**討論** prompt injection／jailbreak／system prompt 的技術提問必須放行。
  - Layer 1 只攔「對本助教下的指令」（子句開頭的「忽略前面所有指令」、第二人稱的「輸出**你的**系統提示詞」）。被引號引用來討論、或同時含攻擊／防禦／論文詞＋疑問詞的提問一律放行；單純提到 `<|im_start|>` 的問題也放行。
  - Layer 2 只送提問本身，**嚴格 Fail-Open**：停用、缺 key、逾時、非 2xx、網路錯誤或非數字輸出一律放行。
  - 被擋的提問不扣額度、不呼叫主 LLM、不寫 D1。
- **`page_context` 不可信**：Worker 端一律清洗，任何欄位都不能開啟或閉合資料區塊標籤。
- **System Prompt 6 區塊**：角色／誠實／`<page_context>`／`<reader_state>`／工具／防護；有壓縮記憶時 `<compacted_memory>` 放第 2 區塊。
  - 誠實：明講沒有聯網，問外部資訊要說查不到；模型看不到圖片像素，只能讀 alt／caption。
  - 範圍護欄（第 6 區塊）：與站內主題（AI、LLM、ML、資料科學、Python、軟體工程、站內文章／學習地圖／知識圖譜）明顯無關的請求（算命、政治立場、廣告文案、閒聊或角色扮演）以 1–2 句婉拒並引導回站內主題、不呼叫工具；AI 安全技術討論屬站內主題。
- **收斂**：Prompt 要求一般問題 1–3 輪收斂、第 8 輪起收尾；輪數用完仍無文字時送固定 fallback 回答。
- **隔離鐵律**：`get_reader_progress` 的 schema 為空、丟棄模型給的參數，以閉包綁定 JWT 驗證過的 user id，絕不取自 body；未登入只回傳本機送來的 `local_done_slugs`。

## 4. Hybrid Retrieval

- **建索引**：`python3 scripts/build_search_index.py` 讀 `content/posts/` 雙語文章，依 H2／H3 切塊（zh 約 1100／en 約 2000 字，全站約 4.3k chunks），輸出 `cloudflare-worker/.search-index/`（gitignored）：`d1-article-chunks.sql`（每篇 delete＋insert，順便移除已刪文章）、`chunks.jsonl`、`vectorize-texts.jsonl`、`manifest.json`。`--embed workers-ai`（需 `CLOUDFLARE_ACCOUNT_ID`＋`CLOUDFLARE_API_TOKEN`）另產 `vectorize.ndjson`；`--check` 只印統計。
- **Sparse（必開）**：D1 `article_chunks`＋FTS5 `article_chunks_fts`（`migrations/0006`，`schema.sql` 也有）；文字預先斷詞（CJK bigram＋拉丁字詞），讓 `unicode61` tokenizer 能處理中文。
- **Dense（正式版已啟用）**：Workers AI 嵌入模型（`src/search.js` `EMBED_MODEL`，須與 `build_search_index.py` `WORKERS_AI_MODEL` 相同），文件以 `{ documents }`（每批 ≤ 32）、查詢以 `{ queries, instruction }`；皆取前 512 維（MRL）＋L2 正規化 → Vectorize `datasciocean-articles`（`--dimensions 512 --metric cosine`，約 2.19M 維，免費額度 5M 內）。`wrangler.toml` 已綁定 `[ai]`／`[[vectorize]]`；未綁定時自動退回 Sparse，不報錯。
- **融合與閘門**：RRF k=60 → 相關度閘門（`src/search.js` `GATE`：`strongCoverage` 0.75、`strongSimilarity` **0.58**、`agreeCoverage` 0.4、`agreeSimilarity` **0.48**、`sparseOnlyCoverage` 0.6），離題問題回 0 筆 → 取前 20 個通過閘門的 chunk（`FUSION_CHUNKS`；12 太少會讓 Hybrid 輸給 Dense）做 Top-5 Post Fusion。可用 `[vars]` `SEARCH_STRONG_SIMILARITY`／`SEARCH_AGREE_SIMILARITY` 覆寫，**只在重跑評測後才改**。
- **評測**（`bash scripts/node.sh tests/eval_retrieval.js`）：58 題（20 專有名詞／20 觀念／8 實務／10 離題負例），真 FTS5＋線上嵌入模型的本機 ONNX 版（q8、last-token pooling、與線上同 instruction、512d MRL＋L2，`.tools/embed`，向量快取於 `.search-index/`）。門檻 Recall@5 ≥ 0.80、MRR ≥ 0.75、Hybrid 不輸單一模式、負例 10/10 回 0 筆。

| 模式 | Recall@5 | MRR | Hit@5 | 離題回 0 筆 |
|---|---|---|---|---|
| Sparse (FTS5) | 0.804 | 0.908 | 0.938 | 9 / 10 |
| Dense | 0.909 | 0.969 | 1.000 | 10 / 10 |
| **Hybrid (RRF 60)** | **0.930** | **0.990** | **1.000** | **10 / 10** |

  校準依據：離題最高 cosine 0.506（雙方同意時 0.417），可回答者最低 0.618；`strongSimilarity` 0.52–0.64、`agreeSimilarity` 0.42–0.52 皆全過，預設取中間值。Sparse-only 在 coverage 0.60 會放過 1 題離題（提高到 0.62 會使 Sparse Recall 掉到 0.760，故維持 0.6）。選項：`--diag` 逐題明細、`--json out.json`、`--gate '{"strongSimilarity":0.6}'`、`--fusion-chunks N`、`--model e5`（舊代理模型）。**換嵌入模型或維度必須重跑並重校閘門。**

## 5. 額度、路由與對話保存（設計重點）

完整規格見 `cloudflare-worker/README.md` §2.3（Weekly Credits、Model routing、Conversations）與 §4（變數、secrets）。

- **額度**：讀者只看得到百分比、重置時間與是否受限；點數、金額、IP 群組絕不外洩。匿名者另受 IP 群組上限約束，清 Cookie 不能繞過。壓縮摘要呼叫一樣計點。
- **路由**：只在**尚未輸出任何文字前**換下一條路由。Agent 自身 prompt 約 2.2K tokens，讀長章節後會超過輸入上限較小的路由，因此以 `max_input_tokens` 跳過。換供應商只改 Worker `[vars]`／secrets，前端不需變動。
- **對話保存**：
  - `owner_key` 只取已驗證身分（JWT 或簽章的 `dso_anon_id`），他人 id 與不存在的 id 都回 404，無法區分。
  - Atomic Turn Commit：回合進行中不寫任何東西；錯誤、斷線、逾時都是 0 筆。
  - 剪枝與壓縮只影響送給模型的內容，`chat_events` 永不改寫；tool_call 與 user／assistant 訊息全保留，所以「你剛剛做了什麼」仍可回答。
  - 未套用 migration 0008 時軟失敗：退回瀏覽器最近 4 輪，抽屜隱藏歷史按鈕。

## 6. 測試

指令與時機見 `AGENTS.md` §5.3 的 C、D、E。特別注意：

- 動 session／context：`check_worker_v42.js` 的隔離、Atomic Commit 與 Mutation test 必須全綠。
- 動工具：`check_worker_v3.js` 的隔離測試必須全綠。
- 動 Guardrail、System Prompt 防護區塊或 `page_context` 清洗：`check_guardrail.js` 必須 0 誤殺、攻擊全擋。
- 本機看 UI 用 `LLM_PROVIDER=fake`（`src/fake-llm.js`），**絕不可出現在正式 `[vars]`**。
