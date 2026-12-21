# johnnyhwu.github.io (`AGENTS.md`)

> 30 秒地圖：§2 依任務找文件與驗證，§4 是不可違反的紅線。細節一律在 `docs/`，本檔不重複。

## 1. 定位與權責邊界

DataSci Ocean 的雙語 Hugo 部落格（`https://datasciocean.com`，`zh-TW`＋`en`）：把上游 `AI-Research` 的 `article.md` 發佈成互動文章，並維護站內 SEO/GEO、互動學習層、標籤圖譜與 Cloudflare Worker（計數、登入、AI 助教）。

- **只管本 repo**。跨平台分析、選題、Companion Media 回補屬根目錄 Main Agent（`analytics`／`distribute`）。
- **禁止**在 `AI-Research/` submodule 內切分支或 `git mv`（bucket move 由根目錄 `distribute` 處理）。
- **絕不新增** `datasciocean-concept-wiki` submodule（防循環依賴）。
- 跨 repo 契約（`publish-receipt.json`、`synthesis: true`、UTM／GSC 快照）唯一真相：根目錄 `docs/contracts.md`。

文章分類（`content/posts/<section>/<slug>/`）：

| Section | 內容 |
|---|---|
| `paper-intro` | 單篇論文深度解讀 |
| `ai-concept` | AI/ML 觀念、工程實戰、跨論文綜述（`synthesis: true` 一律放此） |
| `python-tutorial` | Python 教學 |
| `other` | 基礎設施、工具與其他技術筆記 |

## 2. 任務導航（Decision Table）

| 任務 | 必讀 | 必跑（全部 exit 0） |
|---|---|---|
| 發文／改文 | `.agents/skills/publish-post/SKILL.md`、[docs/content-and-seo.md](docs/content-and-seo.md) | 建置＋內容 5 件套＋`check_layout.js`＋`check_learning_e2e.js`（§5） |
| SEO／GSC | `.agents/skills/seo/SKILL.md` | 同上（若改文） |
| Quiz、已精讀、`/roadmap/`、登入、Kit | [docs/learning-and-auth.md](docs/learning-and-auth.md) | `tests/check_learning_e2e.js`；動 Worker 加 Worker 套件 |
| Tags、`/tags/` 圖譜 | [docs/tags-graph.md](docs/tags-graph.md) | `tests/check_tags_graph_e2e.js` |
| AI 助教、檢索、Worker、Input Guardrail | [docs/ai-assistant.md](docs/ai-assistant.md)、`cloudflare-worker/README.md` | Worker 套件；前端加 `check_chat_e2e.js`；檢索加 `eval_retrieval.js` |
| 測試、部署、維運 | [docs/testing-and-ops.md](docs/testing-and-ops.md) | 依該檔 §3.4 |

## 3. 目錄與核心模組

| 路徑 | 職責 |
|---|---|
| `content/posts/<section>/<slug>/` | 雙語 bundle（`index.{zh-tw,en}.md`、`quiz.json`、`cover.png`、`og-<lang>.png`） |
| `.agents/skills/publish-post/` | 唯一發文 skill；`references/` 放 Quiz 規範與 difficulty／tag／路線決策 |
| `.agents/skills/seo/`、`.agents/plugins/gsc/`、`.agents/hooks.json` | SEO 檢查與追蹤、GSC MCP、SessionStart 到期提示 |
| `layouts/`、`assets/css/` | 自製編輯風主題（無外部 theme）；CSS 依 cascade 順序 `tokens`→`main`→`components`→`learning`→`auth`→`chat`→`tag-graph` 由 `baseof.html` `resources.Concat` 成單一 bundle |
| `assets/js/auth.js` | 選用登入（`window.dsoAuth`＋`dso:auth-change`） |
| `assets/js/learning.js` | 進度、Quiz、已精讀、學習地圖、雲端同步、慶祝特效 |
| `assets/js/tag-graph.js` | `/tags/` 知識圖譜 |
| `assets/js/chat.js`＋`layouts/_partials/site-chat.html` | 全站 AI 助教抽屜 |
| `cloudflare-worker/` | 單一 Worker：計數、OAuth／進度、AI 助教（Pi Agent 1.8.0、D1、Vectorize）；額度記帳 `src/credits.js`、輸入護欄 `src/guardrail.js`、共用回應 helper `src/util.js` |
| `data/roadmaps.yaml`、`clusters.yaml`、`tag_groups.yaml`、`gsc_hits.json` | 11 條路線、主題群聚、6 色群、GSC 基準 |
| `scripts/hugo.sh`、`scripts/node.sh` | 本地 Hugo 0.164.0、Node 22＋Playwright（`.tools/`） |
| `scripts/validate_*.py`、`check_*.py`、`check_layout.js` | 上線前驗證 |
| `scripts/build_search_index.py`、`sync_model_pricing.py` | 搜尋索引、價目表檢查（只報告） |
| `scripts/generate_og_images.js`、`notify_indexnow.py`、`import_gsc_hits.py` | OG 圖、IndexNow、GSC 匯入 |
| `tests/` | E2E（learning／tags／chat／fold）、Worker 單元測試（含 `check_guardrail.js`）、安全回歸 `check_security.js`、檢索評測 |
| `docs/` | 專題文件（§2） |

## 4. 全站紅線（Redlines）

**內容**
- 中英同 bundle；front matter 必備 `url: "<section>/:contentbasename"`、`featuredImage: "cover.png"`、英文標題 ≤ 52 字元、`difficulty` 1–5（中英一致）、`tags`（中英完全一致、≥ 1）；綜述文加 `synthesis: true`。
- 數學只用 `\(...\)`／`$$...$$`（單 `$` 停用）；CJK 粗體避免 `**` 緊接全形標點後接中文。
- 新文必附雙語 `quiz.json`（1–5 題，寧缺勿濫、反 Overfit：不考數字、段落編號、小參數）；必登記 `data/clusters.yaml`。
- 答錯只用柔和 amber 提示，不可出現紅色叉叉；全對才自動標記已精讀，滑到文末絕不自動標記。
- 首頁／列表卡片不顯示任何進度徽章；個人進度只在文章內頁與 `/roadmap/`。

**前端**
- 分享相關 class／`data-*` 不可含 `share`／`social`（AdBlock）；Threads／X 用 `<button>`＋`window.open`，不用 intent `<a href>`。
- 登入／助教 API 失敗一律靜默降級，絕不拋錯、不影響閱讀。
- 首次已精讀登入邀請全站只彈一次（`localStorage['dso_login_nudge_seen']`）；電子報 checkbox 每次開啟預設勾選。
- AdSense 只在文章頁與首頁第 1 頁載入（`_partials/adsense.html` 允許清單）；薄內容判斷唯一來源是 `_partials/is-thin.html`（robots、廣告、`sitemap.xml` 共用），列表分頁一律經 `_partials/paginator.html`。
- 頁尾必須保留 About／Contact／Privacy／Terms 中英連結；文章頁保留作者連結。

**Auth／AI 助教安全**
- `/auth/me` 只回 `{ id, provider, name, avatar }`，絕不回 Email；`users` 不存 token；`returnTo` 只收站內相對路徑。
- `get_reader_progress` 只認 JWT user id；`/api/chat/sessions` 一律 `WHERE id = ? AND owner_key = ?`，他人 id 回 404。
- 前端只拿得到 `percent_remaining`／`reset_at`／`limited`，絕不外洩點數或金額；不存原始 IP。
- OAuth state 必須 HMAC 簽章＋HttpOnly；Session 為 HS256 JWT（`dso_session`，30 天）。
- Agent 工具只能唯讀（無 bash／web／寫入）；`LLM_PROVIDER=fake` 絕不部署。
- Input Guardrail（`src/guardrail.js`）被擋回 `400 INPUT_BLOCKED｜INPUT_REJECTED`，不扣點、不呼叫主 LLM、不寫 D1；**絕不可誤殺討論 prompt injection／jailbreak／system prompt 的技術提問**；Layer 2（Groq Prompt Guard 2）必須 Fail-Open。
- 對話只在完整回答後以單一 batch 寫入（Atomic Turn Commit）；動 session／工具邏輯時隔離測試必須全綠。
- 讀 request body 一律走 `src/util.js` `readBodyText()`（Content-Length 先擋＋串流位元組上限），不可直接 `request.text()`／`json()`；所有回應帶 `X-Content-Type-Options: nosniff`（`SECURITY_HEADERS`）。
- 前端動態 HTML 一律先 escape；Hugo 模板 `safeJS` 只能接在 `jsonify` 後，新增 `safeHTML`／`safeURL` 須更新 `tests/check_security.js` 白名單；CI job 權限最小化、checkout `persist-credentials: false`。

**外部服務**（變更時同步更新 `content/privacy/index.*.md`）

| 服務 | 用途 |
|---|---|
| Cloudflare Workers＋D1 | 計數／UTM／學習事件、SSO 與進度、AI 助教額度與對話（匿名 7／登入 30 天） |
| Workers AI＋Vectorize | 檢索嵌入（Qwen3 512d，只處理公開文章與提問） |
| LLM 路由（Workers AI／Groq／OpenRouter，選用 AI Gateway） | AI 助教回答；Groq Prompt Guard 2 輸入安全分類 |
| Turnstile | 匿名提問人機驗證 |
| Google／GitHub OAuth | 選用登入（只取已驗證 Email） |
| Kit | 雙語電子報；登入 opt-in（預設勾選） |
| AdSense、GSC、IndexNow、Buy Me a Coffee | 廣告、SEO、即時索引、贊助 |

**發文後必做**：重產搜尋索引，並**經使用者同意**更新線上 D1／Vectorize（[docs/testing-and-ops.md](docs/testing-and-ops.md) §4.1），否則 AI 助教搜不到新文。

## 5. 工具、Worktree、驗證與 PR

- **嚴禁全域安裝**：Python 走 `uv`（驗證腳本為 stdlib）；Hugo／Node／Playwright 走 `.tools/`（`scripts/hugo.sh`、`scripts/node.sh`）。
- **Worktree 流程**：
  1. 依根目錄規則從 `origin/main` 開 `.worktrees/<task-slug>`，不在主 clone 開發。
  2. 軟連結工具：`ln -s ../../.tools .tools`；需要上游時 `git submodule update --init --remote AI-Research`。
  3. Hugo 只輸出到 worktree 內 `-d public`（**嚴禁**寫入共用 `.tools/public`）。
  4. Commit 前清理：`rm -rf public && rm -f .tools`。
- **發文驗證**：
  ```bash
  bash scripts/hugo.sh --gc --minify -d public
  python3 scripts/validate_roadmaps.py --public public
  python3 scripts/check_links.py public
  python3 scripts/check_post_quality.py <section>/<slug> --public public
  python3 scripts/validate_quiz.py --post <section>/<slug> --public public
  bash scripts/node.sh scripts/check_layout.js <section>/<slug> --root public
  bash scripts/node.sh tests/check_learning_e2e.js --root public
  ```
  動 tags／圖譜加 `tests/check_tags_graph_e2e.js --root public`。
- **Worker 套件**（改了 `cloudflare-worker/` 必跑）：
  ```bash
  bash scripts/node.sh tests/check_worker_v2.js
  bash scripts/node.sh tests/check_worker_v3.js
  bash scripts/node.sh tests/check_worker_v42.js
  bash scripts/node.sh tests/check_metrics_unify.js
  bash scripts/node.sh tests/check_guardrail.js
  bash scripts/node.sh tests/check_security.js --root public
  (cd cloudflare-worker && npx wrangler deploy --dry-run)
  ```
  動 AI 助教前端或 Worker 加 `tests/check_chat_e2e.js --root public`；動 `search.js`／`build_search_index.py` 加 `tests/eval_retrieval.js`。
- **Worker 變更不自動上線**：只開 PR；`wrangler d1 execute`、`vectorize insert`、`secret put`、`deploy` 必須使用者明確同意後另行執行。
- **PR**：先 `git fetch origin && git merge origin/main`；`AI-Research` 指標只能指向其 `main` 上已存在的 commit。
- **CI**：只改 `seo/**`、`plans/**`、`.agents/**`、`docs/**`、`AGENTS.md`、`README.md` 不觸發部署與 IndexNow。
- **文件同步檢查點**：新增／移除 skill、腳本、測試、外部服務或跨 repo 契約時，同一 PR 更新本檔與對應 `docs/*.md`，並於根目錄跑 `python3 scripts/audit_workspace.py`。
