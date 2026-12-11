# 全站 AI 助教（現行 v4.2 架構）

> 一句話：無狀態 Cloudflare Worker 內的 Pi Agent（`@earendil-works/pi-agent-core`＋`pi-ai` 1.8.0）以 8 個**唯讀**工具回答站內問題；Hybrid Retrieval（D1 FTS5＋Workers AI Qwen3 512d＋Vectorize）、Weekly Credits 計點、多供應商路由與故障轉移、D1 對話保存＋Context 管理。無 Durable Objects、無 `nodejs_compat`。
>
> API／部署細節：`cloudflare-worker/README.md`。必跑測試見 §8。

## 1. 檔案地圖

| 層 | 檔案 | 職責 |
|---|---|---|
| 前端 | `layouts/_partials/site-chat.html` | `baseof.html` 每頁渲染：FAB、抽屜、`page_type` 判定、各頁 3 個快捷提問 |
| 前端 | `assets/css/chat.css` | FAB、抽屜／Bottom Sheet、歷史清單樣式 |
| 前端 | `assets/js/chat.js` | 抽屜／Bottom Sheet、SSE 串流、額度條、歷史紀錄、中斷重試、`page_context`、安全 Markdown＋KaTeX（`window.DSOChat`） |
| Worker | `src/chat.js` | `GET /api/chat/quota`、`POST /api/chat`：檢查順序、Turnstile、Agent 迴圈、SSE（並 re-export `src/credits.js` 的額度 API） |
| Worker | `src/guardrail.js` | Input Guardrail：Layer 1 確定性規則（垃圾洗版、明確 Prompt Injection／標籤逃逸）＋Layer 2 Groq Prompt Guard 2（Fail-Open） |
| Worker | `src/credits.js` | Weekly Credits：身分（`u:`／`a:`／IP 群組）、`budgetStatus`、原子預扣／結算／退還（D1 `chat_credits`） |
| Worker | `src/util.js` | 共用 JSON 回應（`json`／`privateJson`＋`Cache-Control: private, no-store`）與 `intVar` |
| Worker | `src/agent-tools.js` | 8 個唯讀工具 |
| Worker | `src/search.js` | FTS5＋Vectorize、RRF、閘門、Top-5 Post Fusion |
| Worker | `src/system-prompt.js` | 6 區塊 System Prompt（第 6 區塊含 Injection 防護與偏題婉拒） |
| Worker | `src/llm-provider.js` | openai-compatible／gemini tool calling adapter、`LLM_ROUTES_JSON` 路由與故障轉移、AI Gateway 標頭 |
| Worker | `src/pricing.js` | `MODEL_PRICING` 價目表與計點 |
| Worker | `src/session.js` | sessions REST、Atomic Turn Commit、TTL 清理 |
| Worker | `src/context-manager.js` | History Sanitizer、Tool Output Pruning、32K Auto-Compaction |
| Worker | `src/assistant-stream.js`、`src/fake-llm.js` | 串流組裝；本機／測試用 Fake LLM（**絕不部署**） |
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

## 3. Pi Agent 後端

- **`POST /api/chat` 檢查順序**：origin → body（≤ 48 KB、提問 ≤ 600 字否則 `TOO_LONG`、最近 4 輪）→ **Guardrail Layer 1** → 額度（用完不發任何外部呼叫）→ Turnstile（匿名）→ 發 `dso_anon_id` → **Guardrail Layer 2** → 原子預扣 → 執行 → 結算／退還。整體逾時 90 秒（`error` `INTERRUPTED`）。
- **Input Guardrail（`src/guardrail.js`）**：被擋一律回 `400 { code, reason }`＋`Cache-Control: private, no-store`，**不扣額度、不呼叫主 LLM、不寫 D1**；前端以溫和雙語提示呈現（不入歷史、無「重試這題」）。
  - **紅線**：本站是 AI 技術部落格，**討論** prompt injection／jailbreak／system prompt 的技術提問必須放行。Layer 1 只攔「對本助教下的指令」（子句開頭的「忽略前面所有指令」、第二人稱的「輸出**你的**系統提示詞」），被引號引用來討論、或同時含攻擊／防禦／論文詞＋疑問詞的提問一律放行。
  - **Layer 1（確定性、0 成本）**：先 NFKC＋去零寬字元。`INPUT_REJECTED`／`spam`：空白、純標點符號、單一字元連續 ≥ 30 次、整段為短片段重複、低熵詞轟炸。`INPUT_BLOCKED`／`prompt_injection`：指令劫持、系統提示竊取、DAN／開發者模式角色劫持、結構性控制標記（`<|im_start|>system`、`[INST]…[/INST]`、`<<SYS>>…<</SYS>>`、`SYSTEM: you…`）與本站資料區塊標籤（`</page_context>`、`</reader_state>`、`</compacted_memory>`）。單純提到 `<|im_start|>` 的問題放行。
  - **Layer 2（Groq `meta-llama/llama-prompt-guard-2-86m`）**：只送提問本身，回傳 `"0.0"`–`"1.0"` 惡意機率，`≥ GUARDRAIL_THRESHOLD`（0.85）即擋。**嚴格 Fail-Open**：`GUARDRAIL_ENABLED="false"`、無 `GROQ_API_KEY`、`LLM_PROVIDER=fake`（除非 `GUARDRAIL_ENABLED="true"`）一律跳過；逾時（`GUARDRAIL_TIMEOUT_MS` 2500）、非 2xx（含 429／5xx）、網路錯誤或非數字輸出一律放行。
  - **`page_context`**：`url` 只收 URL 安全字元，其他欄位去除 `<>[]{}`，組 Prompt 時再剝除所有資料區塊標籤（含 `compacted_memory`），任何欄位都無法閉合 `<page_context>`。
- **8 個唯讀工具**（無 bash／web／寫入工具；模型被告知沒有聯網，問外部資訊要誠實說查不到）：

| 工具 | 回傳 |
|---|---|
| `search_articles` | Top-5 Post Fusion：每篇一筆、最佳片段 ≤ 360 字、其他 `matched_headings`、`lv`／`tags`／`date` |
| `get_article_outline` | 標題、摘要、`total_chars`、`est_tokens`、H2／H3 大綱與各章字數 |
| `fetch_article` | **兩段式**：≤ 8000 字整篇；較長文章回前 3500 字＋大綱＋提示，再以 `section_heading`（＋`offset_chars`）每頁 ≤ 10000 字分頁（`next_offset_chars`） |
| `grep_article` | 純文字（非 regex、無 ReDoS）不分大小寫比對，回 ±2 行與所屬標題，`max_matches` 預設 6、上限 10 |
| `explore_knowledge_graph` | `/api-data/graph.json` |
| `list_roadmaps`、`get_roadmap` | `/api-data/roadmaps.json` |
| `get_reader_progress` | 讀者進度（隔離規則見下） |

- **文章來源**：`SITE_ORIGIN/<en/>section/slug/index.md`（Hugo `MarkDown` 輸出，Cache API 1 小時）；`{{< image >}}` 轉為 `![alt](站內網址)`＋caption。模型看不到圖片像素，只能讀 alt／caption。
- **預算**：`MAX_TOOL_ROUNDS=10`、`MAX_CALLS_PER_ROUND=5`、`LLM_MAX_TOKENS=1024`（`LLM_TEMPERATURE` 預設 0.4）；Prompt 要求一般問題 1–3 輪收斂、第 8 輪起收尾；預算用完仍無文字時送固定 fallback 回答。
- **System Prompt 6 區塊**：角色／誠實（明講沒有聯網）／`<page_context>`／`<reader_state>`／工具／防護；有壓縮記憶時 `<compacted_memory>` 放第 2 區塊。第 6 區塊另有**範圍護欄**：明顯與站內主題（AI、LLM、ML、資料科學、Python、軟體工程、站內文章／學習地圖／知識圖譜）無關的請求（算命、政治立場、廣告文案、與程式無關的閒聊或角色扮演）以 1–2 句禮貌婉拒並引導回站內主題、不呼叫工具；AI 安全技術討論屬站內主題。
- **SSE 事件流**：`meta`（`authenticated`、`tier`、`percent_remaining`、`reset_at`）→ `status`（`{ tool, label }`，工具真的執行時才送；壓縮時 `tool: 'compact'`）→ `delta`（`{ t }`）→ `sources`（站內相對網址、去重、≤ 6）→ `done`（`rounds`、`percent_remaining`、`reset_at`、成功保存時 `session_id`＋`persisted: true`）或 `error`（`{ code, percent_remaining? }`，`code` 為 `EMPTY_ANSWER`／`UPSTREAM_BUSY`〔上游 429〕／`UPSTREAM_ERROR`／`INTERRUPTED`，皆全額退還）。
- **隔離鐵律**（`check_worker_v3.js` 必須全綠）：`get_reader_progress` schema 為空 `{}`、丟棄模型給的參數、每個請求以閉包綁定 JWT 驗證過的 user id（SQL `WHERE user_id = ?1`），絕不取自 body；未登入只回傳本機送來的 `local_done_slugs`。

## 4. Hybrid Retrieval

- **建索引**：`python3 scripts/build_search_index.py` 讀 `content/posts/` 雙語文章，依 H2／H3 切塊（zh 約 1100／en 約 2000 字，全站約 4.3k chunks），輸出 `cloudflare-worker/.search-index/`（gitignored）：`d1-article-chunks.sql`（每篇 delete＋insert，順便移除已刪文章）、`chunks.jsonl`、`vectorize-texts.jsonl`、`manifest.json`。`--embed workers-ai`（需 `CLOUDFLARE_ACCOUNT_ID`＋`CLOUDFLARE_API_TOKEN`）另產 `vectorize.ndjson`；`--check` 只印統計。
- **Sparse（必開）**：D1 `article_chunks`＋FTS5 `article_chunks_fts`（`migrations/0006`，`schema.sql` 也有）；文字預先斷詞（CJK bigram＋拉丁字詞），讓 `unicode61` tokenizer 能處理中文。
- **Dense（正式版已啟用）**：Workers AI `@cf/qwen/qwen3-embedding-0.6b`，文件以 `{ documents }`（每批 ≤ 32）、查詢以 `{ queries, instruction }`；皆取前 512 維（MRL）＋L2 正規化 → Vectorize `datasciocean-articles`（`--dimensions 512 --metric cosine`，約 2.19M 維，免費額度 5M 內）。`wrangler.toml` 已綁定 `[ai]`／`[[vectorize]]`；未綁定時自動退回 Sparse，不報錯。
- **融合與閘門**：RRF k=60 → 相關度閘門（`src/search.js` `GATE`：`strongCoverage` 0.75、`strongSimilarity` **0.58**、`agreeCoverage` 0.4、`agreeSimilarity` **0.48**、`sparseOnlyCoverage` 0.6），離題問題回 0 筆 → 取前 20 個通過閘門的 chunk（`FUSION_CHUNKS`；12 太少會讓 Hybrid 輸給 Dense）做 Top-5 Post Fusion。可用 `[vars]` `SEARCH_STRONG_SIMILARITY`／`SEARCH_AGREE_SIMILARITY` 覆寫，**只在重跑評測後才改**。
- **評測**（`bash scripts/node.sh tests/eval_retrieval.js`）：58 題（20 專有名詞／20 觀念／8 實務／10 離題負例），真 FTS5＋本機 `onnx-community/Qwen3-Embedding-0.6B-ONNX`（q8、last-token pooling、與線上同 instruction、512d MRL＋L2，`.tools/embed`，向量快取於 `.search-index/`）。門檻 Recall@5 ≥ 0.80、MRR ≥ 0.75、Hybrid 不輸單一模式、負例 10/10 回 0 筆。

| 模式 | Recall@5 | MRR | Hit@5 | 離題回 0 筆 |
|---|---|---|---|---|
| Sparse (FTS5) | 0.804 | 0.908 | 0.938 | 9 / 10 |
| Dense | 0.909 | 0.969 | 1.000 | 10 / 10 |
| **Hybrid (RRF 60)** | **0.930** | **0.990** | **1.000** | **10 / 10** |

  校準依據：離題最高 cosine 0.506（雙方同意時 0.417），可回答者最低 0.618；`strongSimilarity` 0.52–0.64、`agreeSimilarity` 0.42–0.52 皆全過，預設取中間值。Sparse-only 在 coverage 0.60 會放過 1 題離題（提高到 0.62 會使 Sparse Recall 掉到 0.760，故維持 0.6）。選項：`--diag` 逐題明細、`--json out.json`、`--gate '{"strongSimilarity":0.6}'`、`--fusion-chunks N`、`--model e5`（舊代理模型）。**換嵌入模型或維度必須重跑並重校閘門。**

## 5. Weekly Credits（額度）

- **單位**：1 credit = 0.0001 USD 付費等價市價（`src/pricing.js` `MODEL_PRICING`，USD／1M input・output tokens，模型 id 正規化；未知模型用 `default` $0.10／$0.40）。一個回合計入每次模型呼叫：有 provider `usage` 用實際值（請求 `stream_options.include_usage`），否則估算（CJK 1 字 1 token、其他 4 字 1 token）。壓縮摘要呼叫一樣計點。
- **預算（ISO 週，週一 00:00 UTC 重置）**：

| 身分 | subject | 每週預算 | 附加 |
|---|---|---|---|
| 匿名 | `a:<dso_anon_id>` | `WEEKLY_CREDITS_ANON` 250 | `DAILY_REQ_ANON` 每 UTC 日 5 題、Turnstile |
| 匿名 IP 群組 | `ipgrp:<sha256(ip\|week\|CHAT_IP_SALT)>` | 250 × `CHAT_IP_GROUP_MULTIPLIER` 5 = 1250 | 防清 Cookie／同 IP 多瀏覽器 |
| 登入 free | `u:<user id>` | `WEEKLY_CREDITS_AUTH` 500 | |
| 登入 pro（`users.tier='pro'`，目前手動設定） | `u:<user id>` | `WEEKLY_CREDITS_PRO` 3000 | |

- **`dso_anon_id`**：隨機 id＋HMAC（`CHAT_ANON_SECRET`，否則 `JWT_SECRET`），`HttpOnly; Secure; SameSite=Lax; Path=/api/chat; Max-Age=604800`、host-only；偽造或缺少就發新 id，總量仍受 IP 群組約束。
- **記帳**（`chat_credits`：`subject_key`／`period`／`credits_used`／`requests`）：先原子預扣 1 點（條件 upsert，不夠回 429）、回答結束結算實際用量（最多超出一個回答）、失敗全額退還；21 天前的列清除。**不存對話內容、不存原始 IP。**
- **前端只看得到 `percent_remaining`（0–100，有剩就至少 1%）、`reset_at`、`limited`（`null`／`'daily'`／`'weekly'`）**，絕不回傳點數、金額或 IP 群組。匿名用完 `429 AUTH_REQUIRED`、登入用完 `429 QUOTA_EXCEEDED`。
- 價目表：`python3 scripts/sync_model_pricing.py` 比對 OpenRouter 公開 `/api/v1/models`（`--tolerance`、`--json`、離線 `--models-file`），**只報告不改檔**，差異 exit 1，由人工在同一 PR 修改 `pricing.js`。
- 既有 D1 需 `migrations/0007_chat_credits_v41.sql`（最後一句 `ALTER TABLE users ADD COLUMN tier`，重跑停在 duplicate column；未套用時登入者一律當 free）。舊 v3 `chat_usage` 表已不再寫入（只做舊列清除）。

## 6. 多供應商路由（`LLM_ROUTES_JSON`）

- 正式版已在 `wrangler.toml [vars]` 啟用：依序 Workers AI（`@cf/qwen/qwen3.8-27b`、`@cf/zai-org/glm-4.7-flash`）→ Groq（`qwen/qwen3.8-27b`、`openai/gpt-oss-120b`，`max_input_tokens` 6500）→ OpenRouter 免費模型；每條路由的 key 由 `api_key_env` 指定 secret（`CF_AI_TOKEN`／`GROQ_API_KEY`／`OPENROUTER_API_KEY`），缺 secret 的路由略過。
- 估算輸入超過該路由 `max_input_tokens` 即跳過（Agent 自身 prompt 約 2.2K tokens，長章節會讓後段回合超過 Groq 上限）。
- **只在尚未輸出前**遇 408／429／5xx／逾時／不可達（上游逾時 25 秒）換下一條；400／401 不重試；全部失敗 → `UPSTREAM_ERROR` 全額退還。
- JSON 無效或沒有可用路由時退回單一路由 `LLM_PROVIDER`（`gemini`／`openai-compatible`）＋`LLM_BASE_URL`＋`LLM_MODEL`＋`LLM_API_KEY`。
- **AI Gateway**：`gateway.ai.cloudflare.com` 端點（或 `LLM_GATEWAY_HEADERS="true"`）自動帶 `x-dso-tier`（`anon`／`free`／`pro`）與 `x-dso-est-tokens`，設了 `AI_GATEWAY_TOKEN` 再加 `cf-aig-authorization`。
- 換供應商只改 Worker `[vars]`／secrets，前端不需變動。

## 7. D1 對話保存與 Context 管理

- **資料表**（`migrations/0008_chat_sessions_v42.sql`，idempotent，`schema.sql` 也有）：`chat_sessions`（`id`／`owner_key`／`title`／`lang`／`compacted_up_to_seq`／`compacted_summary`／`created_at`／`updated_at`／`expires_at`）＋append-only `chat_events`（`session_id`／`seq`／`turn_id`／`role` = user・tool_call・tool_result・assistant／`payload_json`／`est_tokens`／`committed`；PK `(session_id, seq)`）。
- **`owner_key` 嚴格隔離**：只取已驗證身分 `u:<JWT user id>` 或 `a:<簽章 dso_anon_id>`（與計點 subject 相同）。`GET|DELETE /api/chat/sessions[/:id]` 一律 `WHERE id = ? AND owner_key = ?`，他人 id 回 404（與不存在無法區分）；`POST /api/chat` 帶他人／過期／未知 `session_id` 時靜默開新 session（伺服器產生 id）。
- **歷史來源**：已知 session 時以 D1 中 `compacted_up_to_seq` 之後的已提交事件為歷史（瀏覽器送的 `messages` 除新問題外忽略）；否則用瀏覽器最近 4 輪。
- **Atomic Turn Commit**：回合進行中不寫任何東西；完整回答後以單一 `env.DB.batch` upsert session（滑動 `expires_at`）並依序插入 user → 每個 tool_call／tool_result → assistant（`committed = 1`，`seq` 於 SQL 內 `MAX+1`，插入受 owner 保護）。上游錯誤、讀者斷線（SSE 寫入失敗即 abort）、逾時一律不寫；batch 失敗整筆 rollback，答案照送（`done` 不帶 `session_id`）。
- **History Sanitizer**（載入時）：回合必須是 user →（tool_call → 每個 call id 一個 result）* → assistant；孤立 tool_call、多餘／重複 result、錯序、壞 JSON、缺問題或缺答案的回合一律剔除。
- **View-time Tool Output Pruning**（`transformContext`，每次模型呼叫前）：超過 `CHAT_PRUNE_AFTER_ITERATIONS`（5）次模型呼叫前且 > `CHAT_PRUNE_MIN_TOKENS`（2000）tokens 的 tool_result，只在請求中換成含工具名＋參數的佔位摘要；tool_call 與 user／assistant 全保留（「你剛剛做了什麼」仍可回答），D1 原文不變。
- **32K Auto-Compaction**：回合開始時估算（剪枝後歷史＋問題）> `CHAT_COMPACT_THRESHOLD`（32000）tokens，就把最近 2 回合以外的歷史摘要一次（同路由、≤ 600 output tokens、失敗用決定性摘要），寫入 `compacted_summary`／`compacted_up_to_seq`；`chat_events` 永不改寫，顯示 API 仍列出全部訊息。
- **TTL**：`expires_at` = 最後提交 + 匿名 7 天／登入 30 天；過期 session 不再提供，建立新 session 時以 `ctx.waitUntil` Lazy 清除。
- **降級**：未套用 0008 時所有 session 查詢軟失敗，行為回到瀏覽器最近 4 輪、`GET /api/chat/sessions` 回 `{ available: false, sessions: [] }`、抽屜隱藏歷史按鈕。

## 8. 開發與測試

- 本機：`wrangler dev --var LLM_PROVIDER:fake`（`src/fake-llm.js` 依問題與 `<page_context>` 規劃真實工具呼叫，選用 `FAKE_LLM_DELAY_MS` ≤ 200）。**`LLM_PROVIDER=fake` 絕不可出現在正式 `[vars]`。**
- 動 Worker：`tests/check_worker_v2.js`、`check_worker_v3.js`、`check_worker_v42.js`、`check_metrics_unify.js`＋`tests/check_security.js`＋`npx wrangler deploy --dry-run`；動 Guardrail（`src/guardrail.js`、System Prompt 防護區塊、`page_context` 清洗）再加 `tests/check_guardrail.js`（20 個正常技術／AI 安全提問 0 誤殺、23 個攻擊／洗版全擋、Layer 2 stub 攔截／放行／Fail-Open／跳過）。
- 動 AI 助教前後端：再加 `tests/check_chat_e2e.js --root public`；動檢索：再加 `tests/eval_retrieval.js`。
- 動 session／context 邏輯時 `check_worker_v42.js` 的隔離、Atomic Commit 與 Mutation test 必須全綠；動工具時 `check_worker_v3.js` 的隔離測試必須全綠。
- **發文後**：重產搜尋索引並（經同意）更新線上 D1／Vectorize，否則新文章搜不到（步驟見 [testing-and-ops.md](testing-and-ops.md)）。
