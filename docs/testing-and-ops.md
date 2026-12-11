# 測試、驗證與日常維運

> 適用：本機開發環境、驗證矩陣、發文後維運、Worker 上線流程。Worker 指令細節見 `cloudflare-worker/README.md`。

## 1. 本機工具（嚴禁全域安裝）

| 工具 | 啟動方式 | 說明 |
|---|---|---|
| Hugo 0.164.0 | `bash scripts/hugo.sh <hugo args>` | 版本讀自 `.github/workflows/hugo.yaml` 的 `HUGO_VERSION`，二進位與快取放 `.tools/hugo/` |
| Node 22＋Playwright／Chromium | `bash scripts/node.sh <script.js>` | Node 在 `.tools/node/`、Playwright 在 `.tools/node_modules/`、瀏覽器在 `.tools/browsers/`、npm 快取 `.tools/npm-cache` |
| Python | `python3`（驗證腳本皆 stdlib）／`uv run`（封面繪製用 `pillow`／`numpy`，見 `pyproject.toml`） | 不裝全域套件 |
| Wrangler | 在 repo 根目錄：`export PATH="$PWD/.tools/node/<node 版本目錄>/bin:$PATH"`、`W="npx --cache .tools/npm-cache wrangler"` | Worker 依賴在 `cloudflare-worker/` 執行 `npm ci`（`node_modules/` gitignored） |
| 本機嵌入模型 | `.tools/embed` | `tests/eval_retrieval.js` 的 Qwen3-Embedding ONNX |

## 2. Worktree 開發流程

1. 依根目錄 `AGENTS.md` 規則從 `origin/main` 開 worktree（`.worktrees/<task-slug>`），絕不在主 clone 開發或 `pull`。
2. 在 worktree 內軟連結工具快取：`ln -s ../../.tools .tools`；需要 `AI-Research` 時跑 `git submodule update --init --remote AI-Research`（只讀，不在 submodule 內切分支或 `git mv`）。
3. Hugo 一律輸出到 worktree 內 `-d public`（**嚴禁寫入共用 `.tools/public`**，避免與並行 session 互蓋）。
4. Commit 前清理：`rm -rf public && rm -f .tools`。
5. 開 PR 前 `git fetch origin && git merge origin/main`；`AI-Research` submodule 指標只能指向其 `main` 上已存在的 commit。

## 3. 驗證矩陣

### 3.1 建置與內容（`scripts/`）

| 指令 | 覆蓋重點 |
|---|---|
| `bash scripts/hugo.sh --gc --minify -d public` | 建置（其他網頁驗證的前提） |
| `python3 scripts/validate_roadmaps.py [--public public]` | `data/roadmaps.yaml` 契約（id 唯一、`group`、雙語 title／desc、每條 5–10 篇且存在非 draft）＋全站雙語 `difficulty` 1–5 且中英一致；`--public` 驗證中英 `/roadmap/` 的 `id`、(difficulty, date) 排序與文章路線膠囊 |
| `python3 scripts/check_links.py public` | 站內連結 |
| `python3 scripts/check_post_quality.py <section>/<slug> --public public` | 單篇品質：雙語檔與 `url` 欄位、零單 `$` 行內公式、建置後零未閉合 `**`（Goldmark CJK 粗體陷阱）、英文標題 > 52 警告／> 55 失敗、圖說不外洩實作註記、引用的 widget 腳本存在 |
| `python3 scripts/validate_quiz.py --post <section>/<slug> [--public public]` | `quiz.json` schema、1–5 題、雙語對齊與非空、單 `$`／未閉合粗體；`--public` 驗證 `sectionAnchor` 真實存在 |
| `bash scripts/node.sh scripts/check_layout.js <section>/<slug> --root public` | 單篇版面（Playwright，雙語 × 桌機／手機）：水平溢位、KaTeX render error、行內公式超出欄寬 |
| `bash scripts/node.sh tests/check_fold.js <section>/<slug> --root public` | `fold` shortcode：非 open admonition 的 `.details` 預設收合、點標題展開／再點收合（雙語 × 桌機／手機） |
| `bash scripts/node.sh scripts/generate_og_images.js --post <section>/<slug>` | 產生雙語 1200×630 OG 圖（`--recent N`、`--all`、`--force`） |

### 3.2 互動前端 E2E（`tests/`，皆需先建置；`--shots DIR` 輸出截圖）

| 指令 | 覆蓋重點 |
|---|---|
| `tests/check_learning_e2e.js --root public` | Quiz、Mark as Done、`/roadmap/`（zh-TW／en × 1440／390px × Light／Dark，0 pageerror、0 水平溢位）；API 不可達降級；mock `api.datasciocean.com` 的 SSO modal → merge → PUT → 登出；`auth.js` 早於 `learning.js` 與 `window.dsoAuth` API；首次已精讀邀請（opt-in 每次開啟預設勾選且連結立即帶 `&newsletter=1`、取消／重新勾選、「先不用」、第 2 篇／重複／已登入／離線不再彈）；4 種慶祝特效與不連續重複；全對結果卡與「下一站」、已移除徽章不得復活、列表卡無進度徽章；11 條路線、錨點、Lv、排序、`page.clock` 驗證 NEW 30 天；路線膠囊；分享按鈕（無 `share`／`social` 命名、`window.open` intent URL、複製回饋）；文末桌機／手機分工與學習地圖連結不可巢狀於 `<button>`。截圖：`{desktop,mobile}-<lang>-first-done-<theme>.png` |
| `tests/check_tags_graph_e2e.js --root public` | `/tags/`、`/en/tags/`（同上 4 維矩陣）：≥ 2 篇核心節點、Top-3 關聯、標籤 0 重疊、Full-Bleed 畫布與佈局舒展、抽屜開合與避讓、拖曳／縮放／重置、色群篩選、顯示全部專有標籤、搜尋 1 篇專有詞、主題切換、手機列表＋圖譜分頁；`/categories/` 維持 pill 列表。截圖：`desktop-<lang>-{default,selected}-<theme>.png`、`mobile-<lang>-{graph,selected}-<theme>.png` |
| `tests/check_chat_e2e.js --root public` | 同程序啟動**真 Worker**（`LLM_PROVIDER=fake`＋`node:sqlite` FTS5）以真 SSE 回答；首頁／文章／`/roadmap/`／`/tags/`／列表（4 維矩陣、FAB 0 重疊）：快捷提問、狀態列、參考來源、`page_context`、跨頁保留與自動重開、開新對話、20 則上限、無聯網誠實回答；額度條（真 `dso_anon_id`；stub < 20% amber、0% 登入卡片、每日上限）；v4.2 `session_id`、跨 Turn 記憶、歷史清單開啟／切換／兩段式刪除且 D1 真刪、`{ available: false }` 隱藏按鈕、中斷保留半段＋重試；Input Guardrail（Injection／洗版提問顯示溫和雙語提示、無重試、不入歷史、D1 無 session 與額度紀錄，討論 prompt injection 的技術提問正常回答）。截圖：`desktop-{post,tags,roadmap}-chat-light.png`、`desktop-post-chat-dark.png`、`mobile-post-chat-light.png`、`desktop-budget-low-light.png`、`mobile-budget-low-dark.png`、`desktop-history-{light,dark}.png`、`mobile-history-dark.png`、`desktop-interrupted-light.png`、`mobile-interrupted-dark.png` |

### 3.3 Worker 與檢索（`tests/`，`node:sqlite` 模擬 D1，外部服務皆 stub）

| 指令 | 覆蓋重點 |
|---|---|
| `tests/check_worker_v2.js` | 舊路由不變、CORS 白名單、JWT、OAuth state（含 newsletter 旗標 HMAC）／returnTo、Google／GitHub 已驗證 Email（GitHub `/user/emails` fallback）、勾選才經 `ctx.waitUntil` 呼叫 Kit v4、Kit 失敗不影響登入、`0005` 遷移與部署前相容、`/auth/me` 不外洩 Email、logout、`/api/progress*` 聯集合併 |
| `tests/check_metrics_unify.js` | `canonicalMetricsSlug()` 剝除 `en/`、中英寫入同一列；`0004` 三情境（中英皆有／僅 en／僅 zh）加總無遺失、`utm_hits` 合併、重跑 idempotent |
| `tests/check_worker_v3.js` | Weekly Credits（250／500／3000、匿名每日 5 題、`dso_anon_id` 發放與偽造、IP 群組 1250、只回 `percent_remaining`、失敗退還、無 `tier` 欄位退回 free）、Turnstile、600 字／4 輪、`0003`／`0006`／`0007`；8 個工具（兩段式 `fetch_article`、`grep_article` 無 ReDoS、Top-5 Post Fusion、512d MRL＋L2）、10 輪 × 5 次、按呼叫計點、路由跳過／故障轉移／Gateway 標頭、SSE、**跨讀者隔離**、無聯網誠實回答、gemini／openai-compatible tool calling |
| `tests/check_worker_v42.js` | `0008` 欄位與 idempotent、未套用降級、Atomic Turn Commit（同一 `turn_id`、`committed = 1`、7／30 天 `expires_at`）、錯誤／斷線／batch 失敗 0 筆、跨 Turn 記憶與偽造歷史不入庫、**跨用戶隔離＋Mutation test**、Sanitizer、Pruning、32K Compaction、Lazy TTL、sessions REST（CORS DELETE、405） |
| `tests/check_guardrail.js` | Input Guardrail：Layer 1 ≥ 10 個正常技術／AI 安全提問（中英、討論 prompt injection／jailbreak／system prompt）0 誤殺、≥ 10 個 Injection／系統提示竊取／標籤逃逸／洗版全擋（400＋`private, no-store`、不扣點、不呼叫主 LLM 與 Prompt Guard、D1 無紀錄）；Layer 2 Groq Prompt Guard 2 stub：0.95 攔截、0.03 放行、門檻邊界與覆寫、逾時／429／5xx／非數字／壞 JSON／網路錯誤 Fail-Open、`GUARDRAIL_ENABLED="false"`／無 `GROQ_API_KEY`／`fake` 跳過、Turnstile 未過不呼叫；`page_context` 閉合標籤逃逸；第 6 區塊偏題規則 |
| `tests/eval_retrieval.js [--diag] [--json out.json] [--model qwen\|e5]` | Hybrid Retrieval 58 題評測，門檻 Recall@5 ≥ 0.80、MRR ≥ 0.75、Hybrid 不輸單一模式、離題 10/10 回 0 筆（細節見 [ai-assistant.md](ai-assistant.md) §4） |
| `tests/check_security.js [--root public]` | 安全回歸（Backlog #8）：JWT `alg` none／HS512／竄改／過期、`returnTo` open redirect 矩陣與實際 302、Cookie 屬性、look-alike Origin 無 credentialed CORS、所有寫入路由外來／缺 Origin 403、非 JSON 415、Body 上限（Content-Length 先擋、chunked 串流截斷、CJK 契約不變）、每帳號進度列上限、avatar／name 讀出時重驗、FTS5 MATCH 注入、`fetch_article` 路徑穿越／SSRF、`get_reader_progress` 忽略模型參數、Sessions IDOR 與壞 `%` 編碼 404、全回應 `nosniff`、未預期例外→通用 500；`chat.js` Markdown XSS（標籤／屬性白名單、NUL 佔位偽造）；模板 `safe*` 白名單、CI 最小權限＋`persist-credentials: false`＋Hugo checksum、tracked 檔案無 secret；加 `--root` 時檢查建置後所有內嵌 JSON 區塊可解析且無 `<` |
| `cd cloudflare-worker && npx wrangler deploy --dry-run` | Worker bundle 檢查 |

### 3.4 何時跑什麼

- **發文／改文**：3.1 全部（OG 圖依需要）＋`check_learning_e2e.js`；動 tags 或圖譜時加 `check_tags_graph_e2e.js`。
- **動 `cloudflare-worker/`**：3.3 的 6 個單元測試（含 `check_guardrail.js`、`check_security.js`）＋dry-run；動模板 `safe*`、`chat.js` Markdown、`.github/workflows/` 也跑 `check_security.js --root public`；動 AI 助教（Worker 或 `chat.js`／`site-chat.html`）加 `check_chat_e2e.js`；動 `search.js`／`build_search_index.py` 加 `eval_retrieval.js`。
- 所有指令都必須 exit 0。

## 4. 日常維運 SOP

> 以下凡寫入線上 Cloudflare 資源（`d1 execute`、`vectorize insert`、`secret put`、`deploy`）**皆需使用者明確同意後才執行**；PR 只改程式碼與文件。

### 4.1 發文後更新搜尋索引

```bash
python3 scripts/build_search_index.py                                  # Sparse：產生 D1 SQL
$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/.search-index/d1-article-chunks.sql --config cloudflare-worker/wrangler.toml
CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… python3 scripts/build_search_index.py --embed workers-ai   # Dense
$W vectorize insert datasciocean-articles --file cloudflare-worker/.search-index/vectorize.ndjson --config cloudflare-worker/wrangler.toml
```

不做的話新文章在 AI 助教中搜不到（網站本身不受影響）。

### 4.2 價目表同步

`python3 scripts/sync_model_pricing.py` 定期比對；有差異（exit 1）時人工修改 `cloudflare-worker/src/pricing.js` 並開 PR。

### 4.3 本機開發 AI 助教

`cd cloudflare-worker && npx wrangler dev --var LLM_PROVIDER:fake`；`LLM_PROVIDER=fake` **絕不部署**。

### 4.4 Worker 變更上線

PR 合併後（經同意）：先套用需要的 migration（`schema.sql` 與 `migrations/*.sql`，順序與冪等性見 `cloudflare-worker/README.md`）→ `npm ci && npx wrangler deploy --dry-run` → `$W deploy --config cloudflare-worker/wrangler.toml`。

### 4.5 CI `paths-ignore`

只改 `seo/**`、`plans/**`、`.agents/**`、`docs/**`、`AGENTS.md`、`README.md` 不觸發 GitHub Pages 部署與 IndexNow。

### 4.6 文件同步檢查點

新增／移除 skill、腳本、測試、外部服務或跨 repo 契約時，同一 PR 更新 `AGENTS.md` 與對應 `docs/*.md`（外部服務另更新 `content/privacy/index.*.md`），並於根目錄跑 `python3 scripts/audit_workspace.py`。
