# 測試、驗證與日常維運

> 適用：本機工具、各測試的覆蓋範圍、日常維運。**何時跑什麼與完整指令**只寫在 `AGENTS.md` §2、§5；線上維運指令只寫在 `cloudflare-worker/README.md` §6。

## 1. 本機工具（嚴禁全域安裝）

| 工具 | 啟動方式 | 說明 |
|---|---|---|
| Hugo | `bash scripts/hugo.sh <hugo args>` | 版本讀自 `.github/workflows/hugo.yaml` 的 `HUGO_VERSION`，二進位與快取放 `.tools/hugo/` |
| Node＋Playwright／Chromium | `bash scripts/node.sh <script.js>` | Node 在 `.tools/node/`、Playwright 在 `.tools/node_modules/`、瀏覽器在 `.tools/browsers/`、npm 快取 `.tools/npm-cache` |
| Python | `python3`（驗證腳本皆 stdlib）／需要第三方套件時 `uv run` | 不裝全域套件 |
| Wrangler | 先把 `.tools/node/*/bin` 放進 `PATH`（指令見 `AGENTS.md` §5.3 C） | 每個新 worktree 都要在 `cloudflare-worker/` 跑一次 `npm ci`（`node_modules/` gitignored），否則載入真 Worker 的測試（含 `check_security.js`、`check_chat_e2e.js`）會在 import 時失敗 |
| 本機嵌入模型 | `.tools/embed` | `tests/eval_retrieval.js` 的 Qwen3-Embedding ONNX |

## 2. 驗證矩陣（覆蓋範圍）

### 2.1 建置與內容（`scripts/`）

| 指令 | 覆蓋重點 |
|---|---|
| `bash scripts/hugo.sh --gc --minify -d public` | 建置（其他網頁驗證的前提） |
| `python3 scripts/validate_roadmaps.py [--public public]` | `data/roadmaps.yaml` 契約（id 唯一、`group`、雙語 title／desc、每條 5–10 篇且存在非 draft）＋全站雙語 `difficulty` 1–5 且中英一致；`--public` 驗證中英 `/roadmap/` 的 `id`、(difficulty, date) 排序與文章路線膠囊 |
| `python3 scripts/check_links.py public` | 站內連結 |
| `python3 scripts/check_math.py public` | 全站建置期公式：無殘留 `\(`／`$$`（含目錄）、無 `katex-error`、頁面不載入 KaTeX JS、CSS 與字型齊全、`static/lib/katex` 版本與 Hugo 內嵌的 KaTeX 相同 |
| `python3 scripts/check_post_quality.py <section>/<slug> --public public` | 單篇品質：雙語檔與 `url` 欄位、零單 `$` 行內公式、建置後零未閉合 `**`（Goldmark CJK 粗體陷阱）、英文標題 > 52 警告／> 58 失敗（規格仍是 ≤ 52；`--base <ref>` 時，該 ref 上已存在的過長舊標題只警告）、圖說不外洩實作註記、引用的 widget 腳本存在、閱讀時間合理（見下列）；`date` 為 2026-12-29 起的新文另檢查文首與關鍵 H2 的答案塊（只警告、不失敗，舊文不檢查；規格見 `.agents/skills/publish-post/references/answer-blocks.md`） |
| `python3 scripts/check_post_quality.py --all-reading-time --public public` | 全站中英文章的閱讀時間：不得為 0 分鐘、Hugo 字數與獨立計算的可見內文字數比例須在 0.85–1.6（容許少量固定餘裕）、顯示分鐘數與內文相符；公式只以 TeX 原始碼計一次 |
| `python3 scripts/validate_quiz.py --post <section>/<slug> [--public public]` | `quiz.json` schema、1–5 題、雙語對齊與非空、單 `$`／未閉合粗體；`--public` 驗證 `sectionAnchor` 真實存在 |
| `bash scripts/node.sh scripts/check_layout.js <section>/<slug> --root public` | 單篇版面（Playwright，雙語 × 桌機／手機）：水平溢位、KaTeX render error、行內公式超出欄寬 |
| `bash scripts/node.sh tests/check_fold.js <section>/<slug> --root public` | `fold` shortcode：非 open admonition 的 `.details` 預設收合、點標題展開／再點收合（雙語 × 桌機／手機）。頁面沒有任何 fold 時回報失敗，因此只對用了 `fold` 的文章執行 |
| `bash scripts/node.sh scripts/generate_og_images.js --post <section>/<slug>` | 產生雙語 1200×630 OG 圖（`--recent N`、`--all`、`--force`） |

### 2.2 互動前端 E2E（`tests/`，皆需先建置；`--shots DIR` 輸出截圖）

| 指令 | 覆蓋重點 |
|---|---|
| `tests/check_learning_e2e.js --root public` | Quiz、Mark as Done、`/roadmap/`（zh-TW／en × 1440／390px × Light／Dark，0 pageerror、0 水平溢位）；API 不可達降級；mock `api.datasciocean.com` 的 SSO modal → merge → PUT → 登出；`auth.js` 早於 `learning.js` 與 `window.dsoAuth` API；`quizNext` 銜接卡與本機「留待複習」清單（截圖 `quiz-path-*.png`）；首次已精讀邀請（opt-in 每次開啟預設勾選且連結立即帶 `&newsletter=1`、取消／重新勾選、「先不用」、第 2 篇／重複／已登入／離線不再彈）；4 種慶祝特效與不連續重複；全對結果卡與「下一站」、已移除徽章不得復活、列表卡無進度徽章；全部路線、錨點、Lv、排序、`page.clock` 驗證 NEW 30 天；路線膠囊；分享按鈕（無 `share`／`social` 命名、`window.open` intent URL、複製回饋）；文末桌機／手機分工與學習地圖連結不可巢狀於 `<button>`。截圖：`{desktop,mobile}-<lang>-first-done-<theme>.png` |
| `tests/check_agent_cost_e2e.js --root public` | `/tools/agent-cost/`（zh-TW／en × 1440／390px）：三個試算器的金額對照測試內獨立重寫的公開公式、單價表與元件一致、複製連結在全新瀏覽器還原全部輸入、異常參數夾限或忽略、公式展開與 KaTeX、`widget_use`、0 水平溢位；靜態檢查 canonical／hreflang／sitemap、無 AdSense、無 `/tools/` 列表頁、站內連結 |
| `tests/check_events_e2e.js --root public` | 以 `https://datasciocean.com` 來源載入建置結果，事件送進**真 Worker**＋`node:sqlite` D1（zh-TW／en × 1440／390px）：5 個轉換事件的觸發、不觸發與去重、`return_visit` 四個區間、Email 不外送；`?dso_metrics=off／on`（網址清除、跨頁保留、事件／瀏覽數／愛心零寫入、恢復計入）；API 斷線與 localStorage 被封鎖時的靜默降級。需先在 `cloudflare-worker/` 跑 `npm ci` |
| `tests/check_tags_graph_e2e.js --root public` | `/tags/`、`/en/tags/`（同上 4 維矩陣）：≥ 2 篇核心節點、Top-3 關聯、標籤 0 重疊、Full-Bleed 畫布與佈局舒展、抽屜開合與避讓、拖曳／縮放／重置、色群篩選、顯示全部專有標籤、搜尋 1 篇專有詞、主題切換、手機列表＋圖譜分頁；`/categories/` 維持 pill 列表。截圖：`desktop-<lang>-{default,selected}-<theme>.png`、`mobile-<lang>-{graph,selected}-<theme>.png` |
| `tests/check_chat_e2e.js --root public` | 同程序啟動**真 Worker**（`LLM_PROVIDER=fake`＋`node:sqlite` FTS5）以真 SSE 回答；首頁／文章／`/roadmap/`／`/tags/`／列表（4 維矩陣、FAB 0 重疊）：快捷提問、狀態列、參考來源、`page_context`、跨頁保留與自動重開、開新對話、20 則上限、無聯網誠實回答；額度條（真 `dso_anon_id`；stub < 20% amber、0% 登入卡片、每日上限）；v4.2 `session_id`、跨 Turn 記憶、歷史清單開啟／切換／兩段式刪除且 D1 真刪、`{ available: false }` 隱藏按鈕、中斷保留半段＋重試；Input Guardrail（Injection／洗版提問顯示溫和雙語提示、無重試、不入歷史、D1 無 session 與額度紀錄，討論 prompt injection 的技術提問正常回答）。截圖：`desktop-{post,tags,roadmap}-chat-light.png`、`desktop-post-chat-dark.png`、`mobile-post-chat-light.png`、`desktop-budget-low-light.png`、`mobile-budget-low-dark.png`、`desktop-history-{light,dark}.png`、`mobile-history-dark.png`、`desktop-interrupted-light.png`、`mobile-interrupted-dark.png` |

### 2.3 Worker 與檢索（`tests/`，`node:sqlite` 模擬 D1，外部服務皆 stub）

| 指令 | 覆蓋重點 |
|---|---|
| `tests/check_worker_v2.js` | 舊路由不變、5 個轉換事件（label 白名單、localhost／缺 Origin 403、`totals` 不受明細上限影響）、CORS 白名單、JWT、OAuth state（含 newsletter 旗標 HMAC）／returnTo、Google／GitHub 已驗證 Email（GitHub `/user/emails` fallback）、勾選才經 `ctx.waitUntil` 呼叫 Kit v4、Kit 失敗不影響登入、`0005` 遷移與部署前相容、`/auth/me` 不外洩 Email、logout、`/api/progress*` 聯集合併 |
| `tests/check_metrics_unify.js` | `canonicalMetricsSlug()` 剝除 `en/`、中英寫入同一列；`0004` 三情境（中英皆有／僅 en／僅 zh）加總無遺失、`utm_hits` 合併、重跑 idempotent |
| `tests/check_worker_v3.js` | Weekly Credits（250／500／3000、匿名每日 5 題、`dso_anon_id` 發放與偽造、IP 群組 1250、只回 `percent_remaining`、失敗退還、無 `tier` 欄位退回 free）、Turnstile、600 字／4 輪、`0003`／`0006`／`0007`；8 個工具（兩段式 `fetch_article`、`grep_article` 無 ReDoS、Top-5 Post Fusion、512d MRL＋L2）、10 輪 × 5 次、按呼叫計點、路由跳過／故障轉移／Gateway 標頭、SSE、**跨讀者隔離**、無聯網誠實回答、gemini／openai-compatible tool calling |
| `tests/check_worker_v42.js` | `0008` 欄位與 idempotent、未套用降級、Atomic Turn Commit（同一 `turn_id`、`committed = 1`、7／30 天 `expires_at`）、錯誤／斷線／batch 失敗 0 筆、跨 Turn 記憶與偽造歷史不入庫、**跨用戶隔離＋Mutation test**、Sanitizer、Pruning、32K Compaction、Lazy TTL、sessions REST（CORS DELETE、405） |
| `tests/check_rate_limit.js` | `/hit`、`/like`、`/event` 邊緣限流：上限內全過、超量 429＋`Retry-After`＋CORS 且 0 筆 D1 寫入、超量時 `GET /metrics` 與彙整照常、依路由與用戶分開計數、IPv6 以 /64 計、key 不含原始 IP、403 不耗額度、無 binding／出錯 Fail-Open、`wrangler.toml` binding 設定 |
| `tests/check_guardrail.js` | Input Guardrail：Layer 1 ≥ 10 個正常技術／AI 安全提問（中英、討論 prompt injection／jailbreak／system prompt）0 誤殺、≥ 10 個 Injection／系統提示竊取／標籤逃逸／洗版全擋（400＋`private, no-store`、不扣點、不呼叫主 LLM 與 Layer 2、D1 無紀錄）；Layer 2 安全分類模型 stub：0.95 攔截、0.03 放行、門檻邊界與覆寫、逾時／429／5xx／非數字／壞 JSON／網路錯誤 Fail-Open、`GUARDRAIL_ENABLED="false"`／無 `GROQ_API_KEY`／`fake` 跳過、Turnstile 未過不呼叫；`page_context` 閉合標籤逃逸；第 6 區塊偏題規則 |
| `tests/eval_retrieval.js [--diag] [--json out.json] [--model qwen\|e5]` | Hybrid Retrieval 58 題評測，門檻 Recall@5 ≥ 0.80、MRR ≥ 0.75、Hybrid 不輸單一模式、離題 10/10 回 0 筆（細節見 [ai-assistant.md](ai-assistant.md) §4） |
| `tests/check_security.js [--root public]` | 安全回歸：JWT `alg` none／HS512／竄改／過期、`returnTo` open redirect 矩陣與實際 302、Cookie 屬性、look-alike Origin 無 credentialed CORS、所有寫入路由外來／缺 Origin 403、非 JSON 415、Body 上限（Content-Length 先擋、chunked 串流截斷、CJK 契約不變）、`/event` 不讀 body 且不存 IP／UA／user id、每帳號進度列上限、avatar／name 讀出時重驗、FTS5 MATCH 注入、`fetch_article` 路徑穿越／SSRF、`get_reader_progress` 忽略模型參數、Sessions IDOR 與壞 `%` 編碼 404、全回應 `nosniff`、未預期例外→通用 500；`chat.js` Markdown XSS（標籤／屬性白名單、NUL 佔位偽造）；模板 `safe*` 白名單、CI 最小權限＋所有 action 鎖 40 碼 SHA＋`persist-credentials: false`＋Hugo checksum、tracked 檔案無 secret；加 `--root` 時檢查建置後所有內嵌 JSON 區塊可解析且無 `<` |
| `cd cloudflare-worker && npx wrangler deploy --dry-run` | Worker bundle 檢查 |

### 2.4 Python 腳本

| 指令 | 覆蓋重點 |
|---|---|
| `python3 tests/test_syndicate_en.py` | 英文外站同步（HTTP 全 mock，僅轉址測試連 localhost）：shortcode／公式／連結／程式碼轉換、全站英文文章可轉換、canonical 與圖片網址、tag 正規化、Dev.to／Hashnode payload、dry-run 零請求零寫入、防重紀錄（草稿、`--force`、紀錄檔損壞即停）、缺 key、錯誤訊息遮蔽 key、轉址不轉送憑證 |

## 3. 日常維運

> 凡寫入線上 Cloudflare 資源**皆需使用者明確同意後才執行**（`AGENTS.md` §5.4）。

| 工作 | 時機 | 做法 |
|---|---|---|
| 更新搜尋索引（D1＋Vectorize） | 每次發文合併後 | `cloudflare-worker/README.md` §6.2。不做的話新文章在 AI 助教中搜不到，網站本身不受影響 |
| Worker 變更上線（含 migration） | Worker PR 合併後 | `cloudflare-worker/README.md` §6.3；migration 的順序與冪等性見 §3 |
| 英文外站同步（Dev.to＋Hashnode） | 文章上線後，使用者同意時 | 指令見 `AGENTS.md` §5.5。key 放 `.env`（範本 `.env.example`）；Hashnode API 需要該 publication 訂閱 Pro，端點為 `gql-beta.hashnode.com`（舊的 `gql.hashnode.com` 已停用）。腳本不自動重試：逾時或回應異常時，先到平台確認有沒有發出，再決定是否重跑 |
| 價目表比對 | 定期 | `python3 scripts/sync_model_pricing.py` 與 OpenRouter 公開價目比對（`--tolerance`、`--json`、離線 `--models-file`）。**只報告不改檔**；有差異（exit 1）時人工修改 `cloudflare-worker/src/pricing.js` 並開 PR |
| 本機開發 AI 助教 | 需要看 UI 時 | `cloudflare-worker/README.md` §5（Fake LLM；**絕不部署**） |
| 刪除讀者資料 | 讀者要求 | `cloudflare-worker/README.md` §6.4 |
