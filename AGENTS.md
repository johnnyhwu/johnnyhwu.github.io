# johnnyhwu.github.io (`AGENTS.md`)

## 1. 定位與權責邊界

本 repo 是 **DataSci Ocean** 的雙語 Hugo 部落格發布端（`https://datasciocean.com`，支援 `zh-TW` 與 `en`），負責把上游 `AI-Research` 的 `article.md` 與視覺素材發佈成高可讀性的互動部落格文章，並維護站內技術 SEO / GEO 與效能基礎設施。

- **只管本 repo**：文章撰寫與雙語排版、封面與動態 OG 圖、互動小元件、站內 SEO/GEO 模板與上線前驗證。
- **範圍外（交由根目錄 Main Agent 處理）**：
  - **禁止跨進 `AI-Research/` submodule 切分支或 `git mv`**（上游 bucket move `done/unpublished` → `done/published` 由根目錄 `distribute` skill 於 `repos/AI-Research/.worktrees/` 執行）。
  - 跨平台流量複盤、月度 GSC 全局分析與選題決策由根目錄 `analytics` skill 統籌（本 repo 只保留發文前後的 on-page SEO 檢查與 `data/gsc_hits.json` / `gsc` MCP 介面）。
  - 絕不新增 `datasciocean-concept-wiki` submodule（防止 Git 循環依賴）。

---

## 2. 目錄與 Skills 地圖

| 路徑 | 職責 |
|---|---|
| `.agents/skills/publish-post/` | **唯一官方發文 Skill**：統一處理論文互動文、AI 觀念文、跨論文綜述文（`synthesis: true`）、Python 教學與時事文。`SKILL.md` 只放主控步驟清單，細則拆到 `references/quiz-guidelines.md`（Quiz 契約與反 Overfit 出題）與 `references/taxonomy-and-roadmap.md`（`difficulty` 1–5 評分尺、Tag 原則、`roadmaps.yaml` 加入／新建／不納入決策） |
| `.agents/skills/seo/` | 發文前關鍵字／slug 檢查、發文後 `seo/followups.md` 追蹤、潛力舊文翻新（Blog Refresher）流程、`scripts/suggest.py` 與 `scripts/link_graph.py` |
| `.agents/plugins/gsc/` | Google Search Console MCP（Service Account 或 OAuth） |
| `.agents/hooks.json` | `SessionStart` 執行 `due.py` 提示到期 SEO 追蹤項目 |
| `scripts/hugo.sh` & `scripts/node.sh` | 專案本地 Hugo (`0.164.0`) 與 Node 22 + Playwright/Chromium 啟動器（全安裝於 `.tools/`） |
| `scripts/generate_og_images.js` | Playwright 產生雙語 `1200×630` 動態 OG 分享圖（`og-zh-tw.png` / `og-en.png`） |
| `scripts/check_post_quality.py` / `check_links.py` / `check_layout.js` | 上線前自動化品質、連結、版面檢查 |
| `scripts/validate_roadmaps.py` | `data/roadmaps.yaml` 契約檢查（id 唯一、`group` 為 `frontier`／`fundamentals`、雙語 title／desc 非空、每條 5–10 篇且存在非 draft）＋全站已發布文章雙語 `difficulty` 為 1–5 整數且中英一致；`--public` 驗證 `/roadmap/` 中英版每條路線 `id="<track-id>"` 且依 (difficulty, date) 排序、路線文章頂部有路線膠囊 |
| `scripts/validate_quiz.py` | 雙語 `quiz.json` 契約檢查（schema、1–5 題、雙語題數對齊、雙語非空、單 `$`／未閉合粗體），`--public` 解析建置後 HTML 驗證每個 `sectionAnchor` 標題 id 真實存在 |
| `tests/check_learning_e2e.js` | Playwright E2E：Quiz、Mark as Done、`/roadmap/`（zh-TW／en × 1440／390px × Light／Dark，0 pageerror、0 水平溢位）；API 不可達時的本機降級，以及 mock `api.datasciocean.com` 的 SSO 登入 modal → merge → PUT → 登出；`auth.js` 早於 `learning.js` 載入與 `window.dsoAuth` API、未登入首次已精讀（全站 0→1）跳 `first_done` 邀請彈窗（電子報 opt-in 每次開啟預設勾選且連結立即帶 `&newsletter=1`、取消勾選移除、重新勾選恢復、「先不用」關閉、第 2 篇／重複標記／已登入／離線皆不再彈）；`--shots DIR` 輸出 `{desktop,mobile}-<lang>-first-done-<theme>.png`；AI 助教抽屜開關、FAB 0 重疊、快捷提問、mock SSE 串流、`AUTH_REQUIRED` 登入卡片；4 種慶祝特效逐一觸發＋清理、隨機連續不重複、全對結果卡（下一篇縮圖、所屬路線的下一站；已移除的 eyebrow／徽章／「含測驗」／★ Quiz 全對標籤不得復活，首頁／列表卡片不得出現任何進度徽章）、學習路線（11 條分 2 區、`id` 錨點、desc、Lv 標記、(difficulty, date) 排序、`page.clock` 固定時間驗證 NEW 30 天內顯示／已精讀或過期隱藏、無「其他文章」折疊區、底部雙按鈕導流、文章頂部路線膠囊）、分享按鈕（無 `share`/`social` 命名、Threads／X 為 `<button>` 經 `window.open` 開正確 intent URL、複製狀態回饋）、文末桌機／手機分工與學習地圖連結（語系前綴、不可巢狀於 `<button>`） |
| `tests/check_tags_graph_e2e.js` | Playwright E2E：`/tags/`、`/en/tags/` 知識圖譜（zh-TW／en × 1440／390px × Light／Dark，0 pageerror、0 水平溢位）：預設只畫 ≥ 2 篇核心節點、每節點 Top-3 關聯（孤點 +1 fallback，78 篇 hub ≤ 3）、核心／全部兩種佈局標籤 0 重疊、桌機畫布 100% 視窗寬且無框（toolbar 與 hero 欄位對齊、群組 pill 單列、佈局舒展 ≥ 75% 寬且不裁切）、抽屜預設隱藏、點節點／搜尋選取滑出毛玻璃抽屜（1-hop 高亮、文章清單與資料一致〔Lv.N＋日期〕、×／Esc／點畫布空白處收合）、抽屜不遮 Zoom 控制項、最右側節點自動避讓、拖曳平移＋縮放／重置、相關標籤跳轉、色群篩選、顯示全部專有標籤、搜尋 SWE-bench／ONNX 等 1 篇專有詞、縮放／重置、主題即時切換、手機版列表預設＋行內展開＋圖譜分頁（左右貼齊、點節點下方精簡卡片附關閉鈕）；`/categories/` 維持原 pill 列表；`--shots DIR` 可輸出截圖（`desktop-<lang>-{default,selected}-<theme>.png`、`mobile-<lang>-{graph,selected}-<theme>.png` 等） |
| `tests/check_worker_v2.js` | Worker 單元測試（`node:sqlite` 載入 `schema.sql` 模擬 D1、stub Google／GitHub／Kit）：舊路由不變、CORS 白名單、JWT、OAuth state（含 newsletter 旗標 HMAC）／returnTo、Google／GitHub 已驗證 Email 儲存（GitHub `/user/emails` primary＋verified fallback）、勾選 newsletter 才經 `ctx.waitUntil` 呼叫 Kit v4、Kit 失敗不影響登入、`migrations/0005` 遷移與部署前相容、`/auth/me` 不外洩 Email、logout、`/api/progress*` 聯集合併 |
| `tests/check_metrics_unify.js` | 中英共用計數單元測試：`canonicalMetricsSlug()` 剝除 `en/`、`/hit`／`/like`／`/metrics` 中英寫入同一列，以及 `migrations/0004_unify_zh_en_metrics.sql` 三情境（中英皆有／僅 en／僅 zh）加總無遺失、`utm_hits` 合併、重跑 idempotent |
| `tests/check_worker_v3.js` | AI 助教 Worker 單元測試（`node:sqlite` D1＋FTS5 索引、mock Turnstile）：v4.1 Weekly Credits（匿名 250／登入 500／pro 3000、匿名每日 5 題、`dso_anon_id` 簽章 Cookie 發放與偽造、IP 群組 1250 上限、只回 `percent_remaining` 不外洩點數、失敗全額退還、無 `users.tier` 欄位時退回 free）、Turnstile 失敗攔截、600 字／4 輪上限、`migrations/0003`／`0006`／`0007`；8 個唯讀工具（兩段式 `fetch_article`、`get_article_outline`、`grep_article` 無 ReDoS、圖片 alt／網址保留、Top-5 Post Fusion、Qwen3 512d MRL＋L2）、Fake LLM 驅動、最多 10 輪 × 每輪 5 次、按每次呼叫實際用量計點、`LLM_ROUTES_JSON` 條件跳過／429・5xx 故障轉移／AI Gateway 標頭、SSE `status`／`sources`、跨讀者隔離（`get_reader_progress` 只認 JWT user id）、無聯網誠實回答、gemini／openai-compatible tool calling 來回、既有路由不變 |
| `tests/check_worker_v42.js` | v4.2 對話保存 Worker 測試（`node:sqlite` D1 真交易 batch、Fake LLM／stub OpenAI 相容端點）：`migrations/0008` 欄位與 idempotent、未套用 0008 時降級（瀏覽器歷史、`{ available: false }`）、Atomic Turn Commit（user → tool_call → tool_result → assistant 同一 `turn_id`、`committed = 1`、匿名 7／登入 30 天 `expires_at`）、上游錯誤／用戶斷線／batch 失敗皆 0 筆（rollback）、跨 Turn 記憶（「你剛剛做了什麼」讀到 tool_call 軌跡、偽造前端歷史不入庫）、跨用戶隔離（他人／匿名／偽造 Cookie 一律 404、外來 `session_id` 開新 session，含移除 owner 過濾的 Mutation test）、History Sanitizer、View-time Pruning（> 5 次模型呼叫且 > 2,000 tokens → 佔位摘要、tool_call 保留、D1 原文不變）、32K Auto-Compaction（`CHAT_COMPACT_THRESHOLD` 覆寫、`compacted_up_to_seq`／`compacted_summary`、events append-only）、Lazy TTL Cleanup、sessions REST（列表／讀取／刪單筆／全部刪除、CORS DELETE、405） |
| `tests/check_chat_e2e.js` | 全站 AI 助教 Playwright E2E：同程序啟動**真 Worker**（`LLM_PROVIDER=fake`＋`node:sqlite` FTS5 索引，Worker 讀的 `index.md`／`/api-data/*` 由 `--root` 提供）以真正串流 SSE 回答；首頁／文章／`/roadmap/`／`/tags/`／列表（zh-TW／en × 1440／390px × Light／Dark，0 pageerror、0 水平溢位、FAB 不重疊）：各頁 3 個快捷提問、工具執行中的狀態列、可收合「參考來源」、`page_context`（slug、`active_heading`、`selected_tag`、`active_roadmap`、`local_done_slugs`）、點來源換頁後對話保留且抽屜自動重開、「開新對話」、儲存上限 20 則、無聯網誠實回答；v4.1 額度條（真 Worker 的「本週剩餘 N%」進度條、HttpOnly `dso_anon_id`、提問計入該 Cookie；stub 額度 API 驗證 < 20% amber＋補滿日期提示、0% 登入卡片、每日上限）；v4.2 對話保存（真 Worker＋D1：SSE `done` 的 `session_id` 存入 localStorage 並隨下一題送出、跨 Turn 記憶、「歷史紀錄」清單開啟／切換／兩段式刪除單筆／全部刪除且 D1 真的刪除、Worker 回 `{ available: false }` 時隱藏按鈕、串流在 `done` 前中斷或 error 時保留半段文字＋柔和中斷提示＋「重試這題」且不寫入歷史、重試取代該組問答）；`--shots DIR` 輸出 `desktop-{post,tags,roadmap}-chat-light.png`、`desktop-post-chat-dark.png`、`mobile-post-chat-light.png`、`desktop-budget-low-light.png`、`mobile-budget-low-dark.png`、`desktop-history-{light,dark}.png`、`mobile-history-dark.png`、`desktop-interrupted-light.png`、`mobile-interrupted-dark.png` |
| `tests/eval_retrieval.js` | Hybrid Retrieval 評測：58 題中英問題（20 專有名詞／20 觀念／8 實務／10 題離題負例），以真 FTS5＋本機 `onnx-community/Qwen3-Embedding-0.6B-ONNX`（q8、last-token pooling、與線上相同 instruction、512d MRL＋L2，`.tools/embed`；段落向量快取於 `.search-index/`）比較 Sparse／Dense／Hybrid（RRF k=60）的 Recall@5 與 MRR，並驗證 Top-5 Post Fusion 形狀；門檻 Recall ≥ 0.80、MRR ≥ 0.75、Hybrid 不輸單一模式、負例 10/10 皆 0 筆（`--diag` 逐題明細、`--model e5` 舊代理、`--json` 輸出） |
| `scripts/build_search_index.py` | 站內搜尋索引（stdlib）：讀 `content/posts/` 雙語文章依 H2／H3 切塊（zh ~1100／en ~2000 字），輸出 `cloudflare-worker/.search-index/`（gitignored）的 `d1-article-chunks.sql`（FTS5 資料，每篇 delete＋insert）、`chunks.jsonl`、`vectorize-texts.jsonl`、`manifest.json`；`--embed workers-ai` 以 Workers AI `@cf/qwen/qwen3-embedding-0.6b`（`documents` 每批 ≤ 32、取前 512 維＋L2 正規化）產出 `vectorize.ndjson`，`--check` 只印統計 |
| `scripts/sync_model_pricing.py` | AI 助教計點價目表檢查（stdlib）：讀 `cloudflare-worker/src/pricing.js` 的 `MODEL_PRICING`，比對 OpenRouter 公開 `/api/v1/models` 市價（同一套模型 id 正規化），印出差異報表（`--tolerance`、`--json`、離線 `--models-file`）；**只報告不改檔**，有差異 exit 1 |
| `assets/js/auth.js` | 選用登入模組（於 `learning.js` 之前載入）：`GET /auth/me`、`POST /auth/logout`、Header／行動抽屜頭像選單、`#dso-auth-modal`（預設／`first_done` 兩種文案、每次開啟預設勾選、登入前可取消勾選的電子報 opt-in）、OAuth 跳轉；公開 `window.dsoAuth`（`getState()`、`openLoginModal({ source, context })`、`startOAuth(provider, { newsletterOptIn })`、`logout()`、`setSyncStatus(status, time)`、`markAnonymous()`）並於狀態變化派發 `CustomEvent('dso:auth-change', { detail })`；保留舊 `window.DSOAuth` 別名 |
| `assets/js/learning.js` | 互動學習層：Progress Store（`localStorage['dso-learning-v1']`＋同步 adapter）、Quiz 判分、Mark as Done、首次已精讀登入邀請、學習地圖、`POST /event` 匿名埋點、訂閱 `dso:auth-change` 的雲端進度同步（merge／PUT）、全對慶祝特效（`window.DSOCelebrate(name?)`） |
| `assets/js/chat.js` ＆ `layouts/_partials/site-chat.html` | v4 全站 AI 助教（`baseof.html` 每頁渲染）：浮動「問 AI」按鈕＋側邊抽屜／Bottom Sheet、v4.1「本週剩餘 N%」額度進度條（< 20% amber、每日上限／用完提示）、SSE 串流（`status` 狀態列、`sources` 可收合參考來源）、`localStorage['dso-chat-v1']` 跨頁保留最近 20 則＋目前 `session_id`＋「開新對話」、v4.2 精簡「歷史紀錄」切換清單（時鐘圖示、兩段式刪除單筆／全部刪除）與中斷降級「重試這題」、`page_context` 收集、依頁型 3 個快捷提問、安全 Markdown＋KaTeX（`window.DSOChat`） |
| `cloudflare-worker/` | `metrics-worker.js`（CORS＋v1 計數路由）＋`src/auth.js`（OAuth／JWT／Cookie／已驗證 Email／Kit 電子報 opt-in）＋`src/progress.js`（進度 API）＋`src/chat.js`（AI 助教 Weekly Credits／Turnstile／Pi Agent 迴圈／SSE）＋`src/pricing.js`（模型價目表與計點）＋`src/agent-tools.js`（8 個唯讀工具）＋`src/search.js`（FTS5＋Vectorize RRF Hybrid＋Top-5 Post Fusion）＋`src/system-prompt.js`（6 區塊 System Prompt）＋`src/llm-provider.js`（openai-compatible／gemini tool calling adapter、`LLM_ROUTES_JSON` 條件路由與故障轉移、AI Gateway 標頭）＋`src/fake-llm.js`（本機／測試用 Fake LLM）＋`src/assistant-stream.js`＋`src/session.js`（v4.2 sessions REST／Atomic Turn Commit／TTL 清理）＋`src/context-manager.js`（v4.2 History Sanitizer／Tool Output Pruning／32K Auto-Compaction）＋`schema.sql`＋`migrations/`；依賴 `@earendil-works/pi-agent-core`／`pi-ai`（`package.json` 鎖 1.8.0，`node_modules/` gitignored）；部署步驟見 `cloudflare-worker/README.md` |
| `layouts/home.agentgraph.json` ＆ `layouts/home.agentroadmaps.json` ＆ `layouts/_partials/tag-graph-data.html` | Hugo 輸出 `/api-data/graph.json`、`/api-data/roadmaps.json`（中英各一份，`config/_default/outputFormats.toml` 的 `AgentGraph`／`AgentRoadmaps`）供 AI 助教工具讀取；圖譜計算抽成 `tag-graph-data.html` partial，與 `/tags/` 頁共用同一份資料 |
| `scripts/notify_indexnow.py` | GitHub Actions 部署後自動推送更新網址與 `llms.txt` 至 IndexNow API |
| `layouts/` & `assets/` | 客製化編輯風 Hugo 主題（無外部 theme submodule） |
| `data/roadmaps.yaml` | 精選學習路線（11 條：`frontier` 8＋`fundamentals` 3，每條 5–10 篇，含雙語 title／desc）：服務 `/roadmap/`、文章頂部路線膠囊與 Quiz 全對後的「下一站」；排序共用 `layouts/_partials/roadmap-nodes.html` |
| `data/tag_groups.yaml` ＆ `layouts/tags/taxonomy.html` ＆ `assets/js/tag-graph.js` | `/tags/` 互動式標籤知識圖譜：6 個主題色群（未列入的專有詞自動中性色）；模板於建置時內嵌靜態 JSON（posts／nodes／共現 edges＋平滑 Jaccard 權重），前端做 Top-3 剪枝、預先穩定化的決定性力導向佈局；Tag 詞彙表與原則見 `publish-post/references/taxonomy-and-roadmap.md` §2 |
| `data/clusters.yaml` & `data/gsc_hits.json` | 主題群聚關聯表（SEO 雙向內鏈與 Quiz 下一篇 fallback，每篇都要登記）與 GSC 歷史點擊基準（key 為無 `/en` 前綴的 canonical 路徑，中英點擊已加總；由 `scripts/import_gsc_hits.py` 產生，`--canonicalize-existing` 可就地重整） |

### 文章分類路由（Section）
- `paper-intro`：單篇論文深度解讀（有作者、arXiv 與實驗圖表）
- `ai-concept`：跨來源 AI/ML 觀念教學、工程實戰或跨論文綜述（`synthesis: true` 一律放此）
- `python-tutorial`：Python 語言教學
- `other`：基礎設施、工具與其他技術筆記

---

## 3. 本 Repo 硬規則、技術基礎設施與 Worktree 環境

### 主題渲染與內容硬規則
- **雙語同步（`zh-TW` + `en`）**：所有文章必須中英文同 bundle，缺單語會破壞圖片解析。
- **Front Matter 必備**：`url: "<section>/:contentbasename"`（使網址落於 `/<section>/<slug>/`）、`featuredImage: "cover.png"`、英文標題 ≤ 52 字元；跨論文綜述文必須加上 `synthesis: true`。
- **數學與粗體**：行內公式一律用 `\(...\)`，區塊用 `$$...$$`（單 `$` 已停用以保護 `$50` 等金額）；避免 CJK 粗體 `**` 緊接全形標點後直接接中文字。
- **Companion Media Front Matter**：由根目錄 `distribute` 回補 `youtubeVideos`（`[{ title, url, duration }]`）與 `podcastUrl`/`podcastEpisodes`，`layouts/posts/single.html` 自動渲染導覽條。

### 互動學習層（Quiz／Mark as Done／Learning Roadmap）
- **每篇新文章必附雙語 `quiz.json`**（bundle 根目錄，單一檔案涵蓋 `zh-tw` 與 `en`，1–5 題 `mc`／`tf`）：契約與出題規範見 `.agents/skills/publish-post/references/quiz-guidelines.md`（`SKILL.md` 步驟 5b），`scripts/validate_quiz.py` 為唯一驗證器。`sectionAnchor` 必須是建置後該語系頁面的真實標題 id。
- **Quiz 品質原則（寧缺勿濫、反 Overfit）**：題數依文章核心觀念密度決定（短文／單一技巧 1–3 題、深度文 3–5 題），不為湊滿 5 題硬出瑣碎題。好題目考讀者真正該帶走的核心觀念、原理直覺、Why／Trade-off、常見實務誤區與可遷移的工程判斷力（過一個月再看仍有價值）；**禁止**考特定實驗數字／分數、作者局部冷門舉例或段落編號（「本文第三節…」）、逐字挖空或無關緊要的小參數（預設值、版本號、錯誤碼、快捷鍵），也不重複考同一觀念。
- 渲染：`layouts/_partials/article-quiz.html`（文末）＋`layouts/_partials/done-button.html`（左側 `.reaction-card` 與文末 `.reaction-bar` 雙處同步）；首頁與列表文章卡片 `post-card.html` **不顯示任何進度徽章**（個人進度只收斂在文章內頁按鈕與 `/roadmap/`）；學習地圖節點、結果卡與已精讀按鈕都不再顯示「含測驗」或「★ Quiz 全對」等冗餘標籤。
- 文末分工：桌機（≥ 1080px）`.reaction-bar` 只放已精讀 checkpoint 卡（含「前往學習地圖」連結，`<a>` 與 `<button>` 並排）＋分享列，愛心與瀏覽數交給左側 `.reaction-card`（閱讀工具卡：愛心列與已精讀列同寬同高同圓角，瀏覽人次以細分隔線收在底部作靜態資訊列）；< 1080px 另顯示精簡愛心列（`.reaction-mobile-only`）。全對結果卡三層：慶祝標頭（獎牌＋標題垂直置中）→ 分享 CTA → 同 cluster 下一篇預覽卡（縮圖取自該篇 `featuredImagePreview`／`featuredImage`）。
- **分享按鈕防 AdBlock 鐵律**：文末分享列與結果卡分享區的 class／`data-*` 一律不含 `share`／`social` 字樣（`.dso-spread-row`、`.dso-spread-actions`、`.dso-pill-btn`、`.quiz-celebrate-spread`、`data-quiz-action`、`data-end-action`），Threads／X 用 `<button>` 於點擊時組 intent URL 並 `window.open(url, '_blank', 'noopener,noreferrer')`，不可寫成 intent `<a href>`（uBlock／Brave／AdGuard 的 Social Filter 會隱藏）。
- UX 鐵律：答錯只用柔和 amber 提示＋解析＋「回到原文段落」（2 秒柔光），**不可出現紅色叉叉**；全對才自動 Mark as Done（隨機播放 confetti／sparkle／bubbles／shimmer 4 種特效之一、不連續重複〔`localStorage['dso-celebrate-last']`〕，尊重 `prefers-reduced-motion` 與 `dso-sound-toggle`）；**滑到文末絕不自動標記**。
- **難度 `difficulty`（必填）**：每篇已發布文章雙語 front matter 都有相同的整數 `difficulty: 1`–`5`（評分尺見 `publish-post/references/taxonomy-and-roadmap.md`），`scripts/validate_roadmaps.py` 把關。
- 公開學習地圖 `/roadmap/`、`/en/roadmap/`（`content/roadmap/`＋`layouts/roadmap/single.html`）：讀 `data/roadmaps.yaml`，分「AI Agent 與 LLM 前沿」與「AI 與程式基礎功」兩區；每張路線卡 `id="<track-id>"`（含 `scroll-margin-top`）、顯示 desc 學習目標與進度條，節點依 (`difficulty` ASC, 發布日期 ASC) 自動排序並顯示低調 `Lv.N`；節點帶 `data-published`，`learning.js` 在發布 ≤ 30 天且讀者未標記已精讀時才顯示 `NEW`。總覽「已精讀文章 x / 全站篇數」以頁面內嵌的全站文章 key 計算。不在路線上的文章不再列出，底部導流區塊連到所有文章（`/posts/`）與知識圖譜（`/tags/`）。
- 文章頂部路線膠囊：文章屬於至少一條路線時，`layouts/posts/single.html` 在 `.article-hero-inner` 標題上方顯示「學習路線 · 路線名 · 第 X / Y 站 · Lv.N →」（最多 2 條），連到 `/roadmap/#<track-id>`；< 640px 隱藏「學習路線」字樣、站數換到第二行。Quiz 全對的「下一篇」優先推薦所屬路線依同一排序的下一站（未讀優先），無路線時 fallback 至 `data/clusters.yaml`。新增文章時記得登記 cluster，並依決策樹評估是否加入路線。
- 進度預設只存本機 `localStorage['dso-learning-v1']`；**選用登入（v2）**：`params.toml [auth]` 的 `authEndpoint`／`apiEndpoint`（`https://api.datasciocean.com`）→ header 登入鈕／頭像選單（< 820px 移到行動版抽屜，避免 header 溢位）＋`#dso-auth-modal`（Google／GitHub）。登入 UI 與狀態全在 `assets/js/auth.js`（`window.dsoAuth`＋`dso:auth-change`），`learning.js` 只訂閱事件做進度同步、`chat.js` 經 `dsoAuth.openLoginModal({ source: 'chat' })` 開彈窗。載入時 `GET /auth/me`；登入後每個分頁 session 跑一次 `POST /api/progress/merge`（聯集：completed／quiz_aced 取 OR、quiz_best_score 取 max），之後 Mark as Done／Quiz 以 `PUT /api/progress`（keepalive，只送變更文章）同步。API 失敗一律靜默降級純本機模式，**絕不影響閱讀**；`/roadmap/` 的登入提示開 modal，已登入顯示雲端同步狀態。
- **首次已精讀登入邀請（Aha Moment Nudge）**：未登入（`anonymous`，離線／已登入不觸發）讀者**親手點擊**「標記已精讀」使全站已精讀數 0→1，且 `localStorage['dso_login_nudge_seen']` 不存在時，先寫入 `'1'`（寫不進就不彈），約 350ms 後 `dsoAuth.openLoginModal({ source: 'first_done' })`；彈窗切換祝賀文案＋「先不用，繼續閱讀」按鈕（`[data-auth-variant]` 以 `hidden` 屬性切換，SVG 必須用 `toggleAttribute`）。全站只出現一次；Quiz 全對自動標記不觸發。
- **電子報 opt-in**：`#dso-auth-modal` 的 `[data-auth-newsletter]` checkbox（`baseof.html` 帶 `checked`）**每次開啟都重設為已勾選**，開啟當下 Google／GitHub 連結即帶 `&newsletter=1`；讀者可在點選登入前取消勾選（`change` 時同步移除，重新勾選恢復），維持勾選才在 `/auth/<provider>?returnTo=...` 後加 `&newsletter=1`；Worker 把旗標簽進 `dso_oauth_state`（`state.provider.returnTo.newsletter.sig`），callback 取得已驗證 Email 且 `KIT_API_KEY`＋`KIT_FORM_ID` 皆設定時，以 `ctx.waitUntil` 呼叫 Kit API v4（`POST /v4/subscribers`＋`POST /v4/forms/{id}/subscribers`），失敗只吞掉不阻斷登入。`users.newsletter_opt_in` 只進不退。
- SSO 安全鐵律：HttpOnly＋HMAC 簽章的 `dso_oauth_state` 防 CSRF、`returnTo` 只允許站內相對路徑、HS256 JWT（30 天）放 `dso_session`（`HttpOnly; Secure; SameSite=Lax; Domain=.datasciocean.com`）；`users` 只存 provider／provider uid／名稱／頭像／服務商已驗證 Email／`newsletter_opt_in`（Google scope `openid profile email` 且需 `email_verified`；GitHub `user:email`，`/user` 無 Email 時取 `/user/emails` 的 primary＋verified），**不存 token**；`/auth/me` 只回 `{ id, provider, name, avatar }`，**絕不回傳 Email**。既有 D1 需套用 `migrations/0005_user_email_newsletter.sql`（SQLite 無 `ADD COLUMN IF NOT EXISTS`，重跑會停在 duplicate column 且不改任何資料；部署前未套用時 Worker 自動退回舊欄位 upsert）。

### 標籤知識圖譜（`/tags/`、`/en/tags/`）
- **Tag 硬規則**：中英 front matter `tags` 必須完全一致（英文、同大小寫）、每篇至少 1 個；優先沿用核心詞彙，不新增近義詞（如 `LLM Agent`、`Neural Network`），具辨識度的單篇專有詞（`SWE-bench`、`ONNX`、`OpenHands`…）保留不刪。詞彙表見 `publish-post/references/taxonomy-and-roadmap.md` §2。
- `layouts/tags/taxonomy.html` 只覆蓋 `/tags/`（`/categories/` 仍用 `layouts/taxonomy.html` pill 列表）；頁首文案在 `content/tags/_index.{zh-tw,en}.md`。伺服器端渲染的分群標籤清單同時是無 JS／手機版預設檢視與可爬連結。
- 防毛線球：預設只顯示 ≥ 2 篇核心節點（工具列「顯示全部專有標籤」切換、搜尋永遠涵蓋全部）、每節點最多 3 條最強關聯、標籤感知碰撞避免重疊、首次繪製前同步算完佈局（不抖動）。桌機 ≥ 900px 為 Full-Bleed 無框原生畫布（100% 視窗寬、高 `clamp(640px, 100vh - 280px, 840px)`、上下淡出細線＋低對比點陣，佈局依畫布長寬比水平舒展），工具列維持 hero 欄寬；右側毛玻璃抽屜只在選取標籤時滑出（×／Esc／點畫布空白處收合），開啟時 Zoom 控制項左移、被遮住的節點自動平移避讓；< 900px 預設「標籤列表」分頁（點標籤行內展開文章），可切「關聯圖譜」（左右貼齊螢幕，點節點於畫布下方顯示精簡文章卡片）。顏色全走 CSS 變數（`--tg-c-<group>`），亮暗主題即時生效。

### 全站 AI 助教（v4.2，Pi Agent＋Hybrid Retrieval＋Weekly Credits＋D1 對話保存）
- 開關：`params.toml [chat]`（`enable`、公開的 `turnstileSiteKey`），端點沿用 `[auth].apiEndpoint`；`baseof.html` 在**每一頁**渲染 `site-chat.html` 並載入 `chat.js`（`page_type`：home／post／roadmap／tags／tag／list／other，各頁 3 個快捷提問）。Worker 未設定 LLM（`enabled: false`）或 API 不可達時，抽屜只顯示柔和提示，**絕不拋 JS error、不影響閱讀**；額度只在第一次打開抽屜時才查詢（不增加一般瀏覽的請求）。
- 額度（v4.1 Weekly Credits，取代 v3 每日題數）：1 credit = 0.0001 USD，依 `src/pricing.js` 市價把每次模型呼叫的實際 usage（無 usage 時估算）加總計點；ISO 週（週一 00:00 UTC 重置）預算：匿名 `WEEKLY_CREDITS_ANON` 250＋每日 `DAILY_REQ_ANON` 5 題＋Turnstile、登入 `WEEKLY_CREDITS_AUTH` 500、`users.tier='pro'` `WEEKLY_CREDITS_PRO` 3000。同 IP 雙層防護：匿名以 HMAC 簽章的 HttpOnly `dso_anon_id`（7 天、host-only、`Path=/api/chat`）計數，另以 `ipgrp:<sha256(ip|week|salt)>` IP 群組上限 250 × `CHAT_IP_GROUP_MULTIPLIER`（5）= 1250。先原子預扣 1 點、結束時結算實際用量、失敗全額退還；`chat_credits`（`subject_key`／`period`／`credits_used`／`requests`）21 天清除，**計點表不存對話內容、不存原始 IP**（對話另存於 v4.2 `chat_sessions`／`chat_events`，見下方「對話保存」）。前端與 SSE **只拿得到 `percent_remaining`／`reset_at`／`limited`**（絕不回傳點數或金額）；匿名用完回 `429 AUTH_REQUIRED` → 抽屜顯示 Google／GitHub 卡片（`window.dsoAuth.openLoginModal({ source: 'chat' })`），登入用完回 `QUOTA_EXCEEDED`；登入狀態變化經 `dso:auth-change` 重新查額度。既有 D1 需套用 `migrations/0007_chat_credits_v41.sql`（最後一句 `ALTER TABLE users ADD COLUMN tier`，重跑只停在 duplicate column；未套用時 Worker 把登入者當 free）。價目表以 `scripts/sync_model_pricing.py` 檢查、人工修改。
- Agent：無狀態 Worker 內跑 `pi-agent-core` 迴圈（無 Durable Objects），只有 8 個**唯讀**工具（`search_articles`、`get_article_outline`、`fetch_article`、`grep_article`、`explore_knowledge_graph`、`list_roadmaps`、`get_roadmap`、`get_reader_progress`），**沒有 bash／web／寫入工具**；`MAX_TOOL_ROUNDS=10`、`MAX_CALLS_PER_ROUND=5`、`LLM_MAX_TOKENS=1024`，Prompt 要求一般問題 1–3 輪收斂、第 8 輪起收尾，並明講看不到圖片像素（只能讀 alt／caption）。模型路由：選用 `LLM_ROUTES_JSON` 依序嘗試多個端點，估算輸入超過該路由 `max_input_tokens` 即跳過（如 Groq），尚未輸出前遇 408／429／5xx／不可達自動換下一個；`gateway.ai.cloudflare.com` 端點自動帶 `x-dso-tier`／`x-dso-est-tokens`（與選用 `cf-aig-authorization`）。System Prompt 6 區塊（角色／誠實〔明講沒有聯網〕／`<page_context>`／`<reader_state>`／工具／防護），`page_context` 由 Worker 清洗。SSE：`meta` → `status`（工具進度）→ `delta` → `sources`（站內相對網址、≤ 6）→ `done`／`error`。
- 隔離鐵律：`get_reader_progress` schema 為空 `{}`、丟棄模型給的參數、閉包綁定 JWT 驗證過的 user id（SQL `WHERE user_id = ?1`）；未登入只回傳本機送來的 `local_done_slugs`。改動工具時 `check_worker_v3.js` 的隔離測試必須維持全綠。
- 檢索：`scripts/build_search_index.py` 產生 D1 FTS5（`migrations/0006_article_chunks_fts.sql`，CJK bigram 預先斷詞）資料；選用 Workers AI `@cf/qwen/qwen3-embedding-0.6b`（查詢帶 instruction；前 512 維 MRL＋L2 正規化，Vectorize `--dimensions 512`）＋Vectorize Dense（`wrangler.toml` 的 `[ai]`／`[[vectorize]]` 預設註解，未綁定時自動退回 Sparse）；RRF k=60 融合＋相關度閘門讓離題問題回 0 筆，`search_articles` 再做 Top-5 Post Fusion（每篇一筆，保留最佳片段、`matched_headings`、Lv／tags／日期）。**每次發文後需重產索引並（經同意）`d1 execute` 上線**，否則新文章搜不到。本機 `tests/eval_retrieval.js` 跑真 Qwen3-Embedding ONNX（512d），閘門門檻已依其分數校準（`strongSimilarity` 0.58、`agreeSimilarity` 0.48、融合取前 20 個 chunk；Hybrid Recall@5 0.930／MRR 0.990／離題 10/10 回 0 筆）；換嵌入模型或維度時必須重跑評測並重校 `SEARCH_STRONG_SIMILARITY`／`SEARCH_AGREE_SIMILARITY`。
- **對話保存（v4.2，`migrations/0008_chat_sessions_v42.sql`）**：D1 `chat_sessions`（`owner_key`／`title`／`compacted_up_to_seq`／`compacted_summary`／`expires_at`）＋append-only `chat_events`（`session_id`／`seq`／`turn_id`／`role` = user・tool_call・tool_result・assistant／`payload_json`／`est_tokens`／`committed`）。`owner_key` 只取已驗證身分（`u:<JWT user id>`／`a:<簽章 dso_anon_id>`，與計點 subject 相同）；`src/session.js` 的 `GET|DELETE /api/chat/sessions[/:id]` 一律 `WHERE id = ? AND owner_key = ?`，他人 id 回 404、POST 帶他人 `session_id` 靜默開新 session。**Atomic Turn Commit**：回合進行中不寫任何東西，只有完整回答（`done`）後以單一 `env.DB.batch` 寫入整個回合（`committed = 1`，`seq` 在 SQL 內 `MAX+1`）；上游錯誤、讀者斷線（SSE 寫入失敗即 abort）、逾時（`error` `INTERRUPTED`）一律不寫，batch 失敗整筆 rollback。`expires_at` 每次提交滑動：匿名 7 天／登入 30 天，建立新 session 時以 `ctx.waitUntil` 清除過期資料。`src/context-manager.js`：載入時 History Sanitizer 剔除孤立 tool_call／錯序／壞 JSON；`transformContext` 每次模型呼叫前做 View-time Tool Output Pruning（> 5 次模型呼叫前且 > 2,000 tokens 的 tool_result 換成含工具名＋參數的佔位摘要，tool_call 與 user／assistant 全保留、D1 原文不變）；回合開始時估算 > `CHAT_COMPACT_THRESHOLD`（預設 32,000）tokens 就把最近 2 回合以外的歷史摘要（同路由、≤ 600 output tokens、失敗用決定性摘要）寫入 `compacted_summary`／`compacted_up_to_seq`，以 `<compacted_memory>` 放進 System Prompt 第 2 區塊。未套用 0008 時優雅降級回 v4.1（瀏覽器最近 4 輪、`GET /api/chat/sessions` 回 `{ available: false }`、抽屜隱藏歷史按鈕）。**動到 session／context 邏輯時 `check_worker_v42.js` 的隔離、Atomic Commit 與 Mutation test 必須維持全綠。**
- 瀏覽器端：`localStorage['dso-chat-v1']`（最近 20 則含來源＋目前 `session_id`，跨頁延續、「開新對話」清除本機副本），送出時帶 `session_id` 與最近 4 輪（無 D1 歷史時的 fallback）；中斷的回答只顯示柔和提示＋「重試這題」，不寫入歷史；點抽屜內站內連結以 `sessionStorage` 旗標在下一頁自動重開抽屜。`page_context.active_heading` 由 IntersectionObserver 追蹤文章 h2／h3，`selected_tag` 來自 `tag-graph.js` 派發的 `dso:tag-select` 事件，`active_roadmap` 取 `/roadmap/` 視窗中的路線卡或文章的路線膠囊。
- Context（`fetch_article` 兩段式）：讀 `SITE_ORIGIN/<en/>section/slug/index.md`（Hugo `MarkDown` 輸出，Cache API 1 小時；`{{< image >}}` 轉為 `![alt](站內網址)`＋caption）；≤ 8000 字整篇回傳，較長文章回前 3500 字＋大綱，再以 `section_heading`＋`offset_chars` 分頁（每頁 ≤ 10000 字）；`get_article_outline` 回摘要與各章字數、`grep_article` 以純文字比對（非 regex）回傳 ±2 行與所屬標題；圖譜／路線讀 `/api-data/*.json`。提問 ≤ 600 字。前端 Markdown 一律先 escape，只放行 http(s) 與站內相對連結。
- 本機開發／測試用 `LLM_PROVIDER=fake`（`src/fake-llm.js`，**絕不部署**）：`wrangler dev --var LLM_PROVIDER:fake`。
- FAB 位置：桌面（≥ 1080px）在 `#dso-back-to-top` 正上方；< 1080px 文章頁疊在 `#dso-toc-fab` 上方、其他頁（無 TOC）直接在 back-to-top 上方，E2E 會檢查按鈕 0 重疊。
- 換 LLM 供應商只改 Worker `[vars]`（`LLM_PROVIDER`／`LLM_BASE_URL`／`LLM_MODEL`）與 `LLM_API_KEY` secret，前端不需變動。

### 技術 SEO / GEO 與圖片效能（自動生效）
- **`/llms.txt` & `/llms-full.txt`**（中／英雙語）：由 `config/_default/{mediaTypes,outputFormats,outputs}.toml` 與 `layouts/home.llms*.txt` 自動產出，依分類直連每篇文章的 `.md` 純文字版；`layouts/robots.txt` 開放所有 AI 搜尋爬蟲。
- **JSON-LD（`layouts/_partials/seo.html`）**：首頁輸出含 8 個官方頻道 `sameAs` 的 `WebSite`；文章頁輸出 `BlogPosting`（含 `sameAs`、`wordCount`、`articleSection`、`keywords`）、`BreadcrumbList`，並依 front matter 自動輸出 `VideoObject` 與 `PodcastEpisode`。
- **動態 OG Image**：`seo.html` 依序解析 `ogImage` → `og-<lang>.png` → `og.png` → `featuredImage` → `/images/brand-mark.png`，並輸出 `og:image:width` / `height`。
- **自動 WebP 與防 CLS**：`layouts/_markup/render-image.html`、`_shortcodes/image.html`、`_partials/post-card.html`（縮圖 `800x` WebP）與 `posts/single.html`（主圖加 `fetchpriority="high"`）全部自動轉 WebP 並鎖定原生 `width`/`height`。
- **IndexNow 自動推播**：`.github/workflows/hugo.yaml` 於 GitHub Pages 部署後自動執行 `scripts/notify_indexnow.py`（驗證金鑰位於 `static/d50e8a4f2c7b491ea36d8f1b9c2e4a70.txt`）。
- **CI `paths-ignore` 注意**：只改 `seo/**`、`plans/**`、`.agents/**`、`AGENTS.md` 不會觸發 GitHub Pages 部署與 IndexNow。

### 外部服務（變更時同步更新 `content/privacy/index.*.md`）
| 服務 | 用途 | 設定位置 |
|---|---|---|
| Cloudflare Workers + D1 | 無 Cookie 瀏覽、愛心與 UTM 跨管道導流彙整計數（`POST /hit`、`GET /utm-summary`；同篇中英文共用無 `en/` 前綴的 canonical slug，前端 `data-metrics-slug` 與 Worker `canonicalMetricsSlug()` 雙重保證）；互動學習匿名事件日彙整（`POST /event` 白名單 7 種事件、`GET /event-summary`，`events` 表）；選用 SSO 與進度同步（`/auth/*`、`/api/progress*`，`users`（含已驗證 Email 與 `newsletter_opt_in`）／`user_progress` 表，自訂網域 `api.datasciocean.com`）；AI 助教額度（`/api/chat*`，`chat_credits` 表只存每週點數與題數；匿名 HttpOnly Cookie `dso_anon_id` 只送 `/api/chat`）＋v4.2 對話保存（`chat_sessions`／`chat_events`，匿名 7 天／登入 30 天、讀者可一鍵刪除，不用於訓練） | `cloudflare-worker/`、`config/_default/params.toml` (`[metrics]`、`[auth]`、`[chat]`) |
| Cloudflare Workers AI＋Vectorize（選用） | AI 助教 Hybrid Retrieval 的 Dense 半部（`@cf/qwen/qwen3-embedding-0.6b` 512d 嵌入文章段落與提問；只處理公開文章與提問文字） | `cloudflare-worker/wrangler.toml` `[ai]`／`[[vectorize]]`（預設註解）、`scripts/build_search_index.py --embed workers-ai` |
| Cloudflare Turnstile | 未登入訪客使用 AI 助教前的人機驗證（僅在提問時才載入） | Site key：`params.toml [chat] turnstileSiteKey`；Secret：`wrangler secret put TURNSTILE_SECRET_KEY` |
| LLM API（免費方案，Gemini 或 OpenAI 相容端點；選用 Cloudflare AI Gateway／多路由） | AI 助教回答（傳送提問、最近幾輪對話與公開文章內容） | Worker `[vars]` `LLM_PROVIDER`／`LLM_BASE_URL`／`LLM_MODEL` 或 `LLM_ROUTES_JSON`＋`wrangler secret put LLM_API_KEY`（路由指定的其他 key、選用 `AI_GATEWAY_TOKEN`） |
| Google／GitHub OAuth | 選用登入（Google `openid profile email`、GitHub `user:email`；只取已驗證 Email） | Callback `https://api.datasciocean.com/auth/{google,github}/callback`；`wrangler secret put` 清單見 `cloudflare-worker/README.md` |
| Kit (`kit.com`) | 中英雙語電子報訂閱；登入時維持勾選 opt-in（預設勾選）由 Worker 以 Kit API v4 加入表單 | `config/_default/params.*.toml` (`[newsletter]`)；Worker `KIT_FORM_ID`（`[vars]`）＋`wrangler secret put KIT_API_KEY` |
| Google AdSense | 廣告聯播 | `config/_default/params.toml` (`[adsense]`)、`static/ads.txt` |
| Google Search Console | SEO 追蹤與點擊基準 | `.agents/plugins/gsc/`、`seo/`、`data/gsc_hits.json` |
| IndexNow | 部署後即時通知 Bing / ChatGPT Search | `scripts/notify_indexnow.py`、`static/*.txt`、`.github/workflows/hugo.yaml` |
| Buy Me a Coffee | 文末贊助按鈕 | `config/_default/params.*.toml` (`[sponsor]`) |

### 工具隔離與 Worktree 並發環境
- **嚴禁全域安裝**：Python 走 `uv`；Hugo 與 Node/Playwright 走 `.tools/`。
- **Worktree 開發流程**：
  1. 在 worktree 內軟連結主 clone 的工具快取：`ln -s ../../.tools .tools`（若需跑 `AI-Research`，於 worktree 內跑 `git submodule update --init --remote AI-Research`）。
  2. Hugo 建置一律輸出至 worktree 內 `-d public`（**嚴禁寫入共用 `.tools/public`** 以免與並行 session 互蓋）。
  3. Commit 前務必清理：`rm -rf public && rm -f .tools`。

---

## 4. 上下游交接契約

所有跨 Repo 契約（`publish-receipt.json`、`synthesis: true`、`AI-Research` bucket move、GSC / UTM 快照與 UTM 歸因規範）統一以根目錄 `docs/contracts.md` 為唯一真相來源（SSOT）。

---

## 5. 驗證、Commit 與 PR 守則

- 開 PR 前務必先 `git fetch origin && git merge origin/main`；`AI-Research` submodule 指標只能指向 `AI-Research` `main` 上已存在的 commit。
- **發文必跑驗證**（全部 exit 0）：`bash scripts/hugo.sh --gc --minify -d public`、`python3 scripts/validate_roadmaps.py --public public`、`python3 scripts/check_links.py public`、`python3 scripts/check_post_quality.py <section>/<slug> --public public`、`python3 scripts/validate_quiz.py --post <section>/<slug> --public public`、`bash scripts/node.sh scripts/check_layout.js <section>/<slug> --root public`、`bash scripts/node.sh tests/check_learning_e2e.js --root public`；動到 tags、`data/tag_groups.yaml` 或圖譜模板／JS／CSS 時加跑 `bash scripts/node.sh tests/check_tags_graph_e2e.js --root public`。
- **Worker 變更不自動上線**：改了 `cloudflare-worker/` 必跑 `bash scripts/node.sh tests/check_worker_v2.js`、`bash scripts/node.sh tests/check_worker_v3.js`、`bash scripts/node.sh tests/check_worker_v42.js` 與 `bash scripts/node.sh tests/check_metrics_unify.js`，並在 `cloudflare-worker/` 執行 `npx wrangler deploy --dry-run` 確認 bundle；動到 AI 助教（Worker 或 `chat.js`／`site-chat.html`）加跑 `bash scripts/node.sh tests/check_chat_e2e.js --root public`，動到檢索（`search.js`／`build_search_index.py`）加跑 `bash scripts/node.sh tests/eval_retrieval.js`。只開 PR；`wrangler d1 execute`（套用 `schema.sql`／`migrations/*.sql`／搜尋索引 SQL）、`wrangler vectorize insert`、`wrangler secret put` 與 `wrangler deploy` 需使用者明確同意後另行執行。
- **文件同步檢查點**：若本 PR 新增／移除 skill、腳本、外部服務或跨 repo 契約，必須在同一 PR 同步更新本檔 `AGENTS.md`（並於根目錄跑 `python3 scripts/audit_workspace.py`）。
