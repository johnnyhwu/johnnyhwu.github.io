# johnnyhwu.github.io (`AGENTS.md`)

> 30 秒地圖：§1 你能做什麼、不能做什麼；§2 依任務找文件與驗證；§4 不可違反的紅線；§5 流程與指令。每項細節只有一個真相來源，本檔只放指標。

## 1. 定位與權責邊界

DataSci Ocean 的雙語 Hugo 部落格（`https://datasciocean.com`，`zh-TW`＋`en`）：把上游 `AI-Research` 的 `article.md` 發佈成互動文章，並維護站內 SEO/GEO、互動學習層、標籤圖譜與 Cloudflare Worker（計數、登入、AI 助教）。

| 角色 | 負責 | 不可做 |
|---|---|---|
| **本 Repo Agent** | 只在本 repo 的 worktree 內：製作／修改 → 驗證與測試 → commit、push、開 PR → 回報（含待交接事項）。PR 合併後，若使用者同意並指派，執行本 repo 的線上維運（§5.4） | 修改其他 repo 或 submodule 內容；自行 merge PR；自行移除 worktree 或刪分支；未經使用者同意寫入線上資源 |
| **Root Main Agent**（或使用者） | PR 把關與合併、worktree 收尾、跨 repo 交接（`distribute`：`AI-Research` bucket move、Companion Media 回補）、跨平台分析與選題（`analytics`）、綜述素材（`synthesize`） | — |

- **禁止**在 `AI-Research/` submodule 內切分支、`git mv` 或 commit；本 repo 只讀取它；唯一可提交的是主 repo 裡的 submodule 指標（§5.2）。
- **絕不新增** `datasciocean-concept-wiki` submodule（防循環依賴）。
- 跨 repo 契約（`publish-receipt.json`、`synthesis: true`、UTM／GSC 快照）唯一真相：工作區根目錄（本 repo 之外）的 `docs/contracts.md`。

文章分類（`content/posts/<section>/<slug>/`）：

| Section | 內容 |
|---|---|
| `paper-intro` | 單篇論文深度解讀（有作者、論文連結與實驗圖表） |
| `ai-concept` | AI/ML 觀念、工程實戰、跨論文綜述（`synthesis: true` 一律放此） |
| `python-tutorial` | Python 教學 |
| `other` | 基礎設施、工具與其他技術筆記 |

## 2. 任務導航（Decision Table）

「必跑」指令全文在 §5.3，全部必須 exit 0。

| 任務 | 必讀 | 必跑 |
|---|---|---|
| 發新文 | `.agents/skills/publish-post/SKILL.md`（會在對應步驟帶到 `seo` skill） | A |
| 改舊文、翻新（Blog Refresher） | `.agents/skills/seo/SKILL.md`；寫作規格同 `publish-post` 的 Hard Rules | A |
| SEO 到期追蹤、GSC 分析 | `.agents/skills/seo/SKILL.md` | 只改 `seo/**` 免跑；改到文章跑 A |
| SEO 模板、sitemap、廣告、CI | [docs/content-and-seo.md](docs/content-and-seo.md) | A（用最新一篇文章）＋C 的 PATH、`npm ci` 與 `check_security.js --root public` |
| Quiz、已精讀、`/roadmap/`、登入、Kit | [docs/learning-and-auth.md](docs/learning-and-auth.md) | A；動 Worker 加 C |
| 匿名事件、作者排除開關 | [docs/learning-and-auth.md](docs/learning-and-auth.md) §8 | A＋C＋F |
| `/tools/agent-cost/` 試算器，或其來源元件（`harness-tax-calculator`、`context-snowball`、`long-run-bill`） | [docs/content-and-seo.md](docs/content-and-seo.md) §2 | A（用來源文章）＋G；動事件加 C＋F |
| Tags、`/tags/` 圖譜 | [docs/tags-graph.md](docs/tags-graph.md) | A＋B |
| AI 助教、檢索、Worker、Input Guardrail | [docs/ai-assistant.md](docs/ai-assistant.md)、`cloudflare-worker/README.md` | C；動助教前端或後端加 D；動檢索加 E |
| 英文文章／工具頁同步到 Dev.to（`scripts/syndicate_en.py`） | §5.5、[docs/testing-and-ops.md](docs/testing-and-ops.md) §3 | 改腳本跑 H；只發文免跑 |
| 測試、工具、維運 | [docs/testing-and-ops.md](docs/testing-and-ops.md) | 依改動範圍 |
| 只改 `AGENTS.md`、`docs/`、skill 文字 | 被改的檔案 | 確認提到的路徑、腳本、指令都存在 |

## 3. 目錄與核心模組

| 路徑 | 職責 |
|---|---|
| `content/posts/<section>/<slug>/` | 雙語 bundle（`index.{zh-tw,en}.md`、`quiz.json`、`cover.png`、`og-<lang>.png`） |
| `.agents/skills/publish-post/` | 唯一發文 skill；`references/` 放答案塊規範、Quiz 規範與 difficulty／tag／路線決策 |
| `.agents/skills/seo/`、`.agents/plugins/gsc/`、`.agents/hooks.json` | SEO 檢查與追蹤、GSC MCP、SessionStart 到期提示 |
| `seo/` | SEO 狀態：`followups.md`（到期佇列）、`plan.md`、`log.md`、`reports/`（舊報告不可改）；`syndication_log.json` 為外站同步防重紀錄（腳本寫入） |
| `layouts/`、`assets/css/` | 自製編輯風主題（無外部 theme）；CSS 依 cascade 順序 `tokens`→`main`→`components`→`learning`→`auth`→`chat`→`tag-graph` 由 `baseof.html` 合併成單一 bundle |
| `assets/js/metrics.js` | 匿名事件 `track()`、回訪區間、作者排除開關（`window.dsoMetrics`；與 `site.js` 合併成單一檔，最先執行） |
| `assets/js/site.js` | 全站互動（主題、TOC、搜尋、fold、計數與愛心） |
| `assets/js/auth.js` | 選用登入（`window.dsoAuth`＋`dso:auth-change`） |
| `assets/js/learning.js` | 進度、Quiz、已精讀、學習地圖、雲端同步、慶祝特效 |
| `content/tools/agent-cost/`＋`layouts/_shortcodes/agent-cost.html`＋`assets/js/agent-cost.js` | 獨立試算器：重用文章元件、網址參數還原 |
| `assets/js/tag-graph.js` | `/tags/` 知識圖譜 |
| `assets/js/chat.js`＋`layouts/_partials/site-chat.html` | 全站 AI 助教抽屜 |
| `cloudflare-worker/` | 單一 Worker：計數、OAuth／進度、AI 助教；檔案地圖見 `cloudflare-worker/README.md` §1 |
| `data/` | `roadmaps.yaml`（精選路線）、`clusters.yaml`（主題群聚）、`tag_groups.yaml`（色群）、`gsc_hits.json`（GSC 基準） |
| `.github/workflows/` | `ci.yaml`（PR 檢查）、`hugo.yaml`（部署）；共用建置步驟在 `.github/actions/build-site/` |
| `scripts/` | 工具啟動（`hugo.sh`、`node.sh`）、上線前驗證、OG 圖、搜尋索引、IndexNow、價目表比對、英文外站同步（`syndicate_en.py`） |
| `tests/` | 瀏覽器 E2E、Worker 與外站同步單元測試、安全回歸、檢索評測 |
| `docs/` | 專題文件（§2） |
| `plans/` | 已退役發文管線的歷史存檔：不讀、不改、不新增 |

## 4. 全站紅線（Redlines）

**內容**
- 中英同 bundle；front matter 必備 `url: "<section>/:contentbasename"`、`featuredImage: "cover.png"`、英文標題 ≤ 52 字元、`difficulty` 1–5（中英一致）、`tags`（中英完全一致、≥ 1）；綜述文加 `synthesis: true`。
- 忠於來源：數字、結論與限制必須能在上游 `article.md` 或引用來源找到，不可杜撰。
- 新文中英皆須在文首與關鍵 H2 下附可獨立引用的答案塊（英文 40–60 words／中文約 60–90 字，含具體數字與限定條件）；規格唯一來源：`.agents/skills/publish-post/references/answer-blocks.md`。
- 數學只用 `\(...\)`／`$$...$$`（單 `$` 停用），建置時渲染、語法錯誤即建置失敗，頁面不可再載入 KaTeX JS；CJK 粗體避免 `**` 緊接全形標點後接中文，收尾 `**` 前不可有空白。
- 新文必附雙語 `quiz.json`（1–5 題，寧缺勿濫、反 Overfit：不考數字、段落編號、小參數）；必登記 `data/clusters.yaml`。
- 答錯只用柔和 amber 提示，不可出現紅色叉叉；全對才自動標記已精讀，滑到文末絕不自動標記。
- 首頁／列表卡片不顯示任何進度徽章；個人進度只在文章內頁與 `/roadmap/`。

**前端**
- 分享相關 class／`data-*` 不可含 `share`／`social`（AdBlock）；Threads／X 用 `<button>`＋`window.open`，不用 intent `<a href>`。
- 登入／助教 API 失敗一律靜默降級，絕不拋錯、不影響閱讀。
- 匿名事件一律走 `window.dsoMetrics.track()`（尊重 `?dso_metrics=off`），不可夾帶 Email、精確來訪日期或任何識別碼；新事件／label 須同步 Worker 白名單。
- 首次已精讀登入邀請全站只彈一次（`localStorage['dso_login_nudge_seen']`）；電子報 checkbox 每次開啟預設勾選。
- AdSense 只在文章頁與首頁第 1 頁載入（`_partials/adsense.html` 允許清單）；薄內容判斷唯一來源是 `_partials/is-thin.html`（robots、廣告、`sitemap.xml` 共用），列表分頁一律經 `_partials/paginator.html`。
- 頁尾必須保留 About／Contact／Privacy／Terms 中英連結；文章頁保留作者連結。

**憑證**
- `.env`、API key、OAuth token、service account 不可印出、不可 commit。Worker secrets 只用 `wrangler secret put`；GSC 憑證只放 `~/.config/gsc/`；外站同步的 key 只放 `.env`（變數名稱見 `.env.example`）。本 repo 公開，任何個資與憑證都不得入庫。

**Auth／AI 助教安全**
- `/auth/me` 只回 `{ id, provider, name, avatar }`，絕不回 Email；`users` 不存 token；`returnTo` 只收站內相對路徑。
- `get_reader_progress` 只認 JWT user id；`/api/chat/sessions` 一律 `WHERE id = ? AND owner_key = ?`，他人 id 回 404。
- 前端只拿得到 `percent_remaining`／`reset_at`／`limited`，絕不外洩點數或金額；不存原始 IP。
- OAuth state 必須 HMAC 簽章＋HttpOnly；Session 為 HS256 JWT（`dso_session`，30 天）。
- Agent 工具只能唯讀（無 bash／web／寫入）；`LLM_PROVIDER=fake` 絕不部署。
- Input Guardrail（`src/guardrail.js`）被擋回 `400 INPUT_BLOCKED｜INPUT_REJECTED`，不扣點、不呼叫主 LLM、不寫 D1；**絕不可誤殺討論 prompt injection／jailbreak／system prompt 的技術提問**；Layer 2（外部安全分類模型）必須 Fail-Open。
- 對話只在完整回答後以單一 batch 寫入（Atomic Turn Commit）；動 session／工具邏輯時隔離測試必須全綠。
- 公開寫入端點（`/hit`、`/like`、`/event`）必經 `src/rate-limit.js` 限流（超量 429）；讀取絕不限流，限流器故障一律 Fail-Open。
- 讀 request body 一律走 `src/util.js` `readBodyText()`（Content-Length 先擋＋串流位元組上限），不可直接 `request.text()`／`json()`；所有回應帶 `X-Content-Type-Options: nosniff`（`SECURITY_HEADERS`）。
- 前端動態 HTML 一律先 escape；Hugo 模板 `safeJS` 只能接在 `jsonify` 後，新增 `safeHTML`／`safeURL` 須更新 `tests/check_security.js` 白名單；GitHub Actions 一律鎖 40 碼 commit SHA（附版本註解）；CI job 權限最小化、checkout `persist-credentials: false`。

**外部服務**（變更時同步更新 `content/privacy/index.*.md`）

| 服務 | 用途 |
|---|---|
| Cloudflare Workers＋D1 | 計數／UTM／學習事件、SSO 與進度、AI 助教額度與對話（匿名 7／登入 30 天） |
| Workers AI＋Vectorize | 檢索嵌入（只處理公開文章與提問） |
| LLM 路由（Workers AI／Groq／OpenRouter，選用 AI Gateway） | AI 助教回答；Groq 另作輸入安全分類。模型 id 只寫在 `wrangler.toml` 與 `src/` |
| Turnstile | 匿名提問人機驗證 |
| Google／GitHub OAuth | 選用登入（只取已驗證 Email） |
| Kit | 雙語電子報；登入 opt-in（預設勾選） |
| AdSense、GSC、IndexNow、Buy Me a Coffee | 廣告、SEO、即時索引、贊助 |

## 5. 流程、指令與 PR

### 5.1 工具與 Worktree

- **嚴禁全域安裝**：Python 走 `python3`（驗證腳本為 stdlib）或 `uv`；Hugo／Node／Playwright 走 `.tools/`（`scripts/hugo.sh`、`scripts/node.sh`）。
- **只在 worktree 開發**，不碰主 clone。已被派進 `.worktrees/<task-slug>` 就直接使用；否則先 `git fetch origin`，再依工作區根目錄 `AGENTS.md` 從 `origin/main` 開一個。
- 沒有 `.tools` 時軟連結：`ln -s ../../.tools .tools`。需要上游素材時：`git submodule update --init --remote AI-Research`。
- Hugo 只輸出到 worktree 內 `-d public`（**嚴禁**寫入共用 `.tools/public`；部分腳本預設讀該處，所以一律明確帶 `--root public`／`--public public`）。

### 5.2 交付（依序）

1. 跑完 §2 指定的驗證。
2. 用明確路徑 `git add <path>…` 後 commit，不用 `git add -A`。`git status` 確認沒有加入軟連結（`.tools`／`.venv`）、憑證（`.env`／`.dev.vars`）、`public/` 或未版控大檔。
   - `AI-Research` 指標：文章取自上游主題時一併提交，且只能指向其 `main` 上已存在的 commit；其他任務不提交。
3. `git fetch origin && git merge origin/main`；合併帶進的改動若影響本任務，重建並重跑驗證。
4. 清理：`rm -rf public && rm -f .tools`（`.tools` 是軟連結時才刪，結尾不可加 `/`）。
5. push → `gh pr create`，**停在 PR**。
6. 回報：PR URL、驗證結果、跳過的步驟，以及待交接事項（有上游主題時的 bucket move、合併後的索引更新、Worker 部署）。

**文件同步**：新增／移除 skill、腳本、測試、外部服務或跨 repo 契約時，同一 PR 更新本檔與對應 `docs/*.md`。工作區根目錄的 `scripts/audit_workspace.py` 讀 `origin/main`，由 Root Main Agent 在合併後執行。

### 5.3 驗證指令（唯一清單；各測試覆蓋範圍見 [docs/testing-and-ops.md](docs/testing-and-ops.md)）

**A. 建置與文章**
```bash
bash scripts/hugo.sh --gc --minify -d public
python3 scripts/validate_roadmaps.py --public public
python3 scripts/check_links.py public
python3 scripts/check_math.py public
python3 scripts/check_post_quality.py <section>/<slug> --public public
python3 scripts/check_post_quality.py --all-reading-time --public public   # 全站閱讀時間
python3 scripts/validate_quiz.py --post <section>/<slug> --public public
bash scripts/node.sh scripts/check_layout.js <section>/<slug> --root public
bash scripts/node.sh tests/check_learning_e2e.js --root public
# 只有文章用了 fold shortcode 才跑（沒有 fold 會回報失敗）
bash scripts/node.sh tests/check_fold.js <section>/<slug> --root public
```

舊文的英文標題若原本就過長，`check_post_quality.py` 會失敗。這是既有問題：不要為了過關順手改標題（改標題須另開 PR，見 `seo` skill），確認它是唯一失敗項，並在 PR 說明註明。新文不適用此例外。

**B. 標籤圖譜**（動 tags、`data/tag_groups.yaml` 或圖譜；新文帶入新 tag 也算）
```bash
bash scripts/node.sh tests/check_tags_graph_e2e.js --root public
```

**C. Worker**（改 `cloudflare-worker/` 必跑；需先建置 `public`）
```bash
export PATH="$(ls -d "$PWD"/.tools/node/*/ | tail -1)bin:$PATH"
(cd cloudflare-worker && npm ci --cache ../.tools/npm-cache)   # 新 worktree 必做，否則 C、D 與 check_security.js 無法載入
bash scripts/node.sh tests/check_worker_v2.js
bash scripts/node.sh tests/check_worker_v3.js
bash scripts/node.sh tests/check_worker_v42.js
bash scripts/node.sh tests/check_metrics_unify.js
bash scripts/node.sh tests/check_guardrail.js
bash scripts/node.sh tests/check_rate_limit.js
bash scripts/node.sh tests/check_security.js --root public
(cd cloudflare-worker && npx --cache ../.tools/npm-cache wrangler deploy --dry-run)
```

**D. AI 助教 E2E**（先做 C 的 `npm ci`）：`bash scripts/node.sh tests/check_chat_e2e.js --root public`

**E. 檢索評測**（動 `search.js`／`build_search_index.py`）：`bash scripts/node.sh tests/eval_retrieval.js`

**F. 匿名事件 E2E**（先做 C 的 `npm ci`；動 `metrics.js`、`/event` 或事件標記）：`bash scripts/node.sh tests/check_events_e2e.js --root public`

**G. Agent 成本試算器**：`bash scripts/node.sh tests/check_agent_cost_e2e.js --root public`

**H. 英文外站同步**（免建置、不連外網）：`python3 tests/test_syndicate_en.py`

### 5.4 上線

- 每個 PR 自動執行 `.github/workflows/ci.yaml`（A、C、D、F、G、H 與 B 的全站部分）；紅燈不可合併。本機仍須先跑 §2 指定的驗證。
- push 到 `main` 自動部署 GitHub Pages 並通知 IndexNow；只改 `seo/**`、`plans/**`、`.agents/**`、`docs/**`、`AGENTS.md`、`README.md` 不觸發。
- **Worker 不自動上線**。`wrangler secret put` 與 `wrangler deploy` 一律在 PR 合併後、**使用者明確同意**才執行，由被指派的 Repo Agent 在含最新 `origin/main` 的 worktree 執行，步驟見 `cloudflare-worker/README.md` §6。
- **每次新文合併後（已獲常態授權，免另行詢問）**：自動載入 `.env`（若含 `CLOUDFLARE_ACCOUNT_ID`／`CLOUDFLARE_API_TOKEN`）重產搜尋索引並更新線上 D1 FTS5（`wrangler d1 execute --remote`）與 Vectorize（`--embed workers-ai` ＋ `wrangler vectorize upsert`，見 `cloudflare-worker/README.md` §6.2），確保 AI 助教立即可搜到新文。

### 5.5 英文外站同步（Dev.to）

```bash
python3 scripts/syndicate_en.py <section>/<slug>                                         # 預設 dry-run：不連網、不寫紀錄（--show-body 看轉換結果）
python3 scripts/syndicate_en.py <section>/<slug> --draft --ai-disclosure some_ai --confirm  # 建立草稿
python3 scripts/syndicate_en.py <section>/<slug> --ai-disclosure some_ai --confirm          # 正式發布
```

- 工具頁用 `tools/<slug>`；建議固定加 `--ai-disclosure some_ai` 以免 Dev.to API 提示警告。
- `--confirm` 屬對外發布：須**使用者明確同意**，且文章已在 `datasciocean.com` **完成 GitHub Pages 部署**（確保 `hugo.yaml` 旁路生成的 `*-desktop.png` 2× 流程圖已上線；Dev.to 圖片代理不支援 `.svg`，原本主站 HTML 仍維持載入響應式 `.svg`）。
- 已在 `seo/syndication_log.json` 的項目（含草稿）會跳過，`--force` 才重發；發送後走 PR 提交該檔。
- 新增 shortcode 時須同步在腳本加上轉換，否則該文章會停止轉換（測試會擋）。
