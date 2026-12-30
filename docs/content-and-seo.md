# 內容產製與技術 SEO / GEO

> 適用：調整文章渲染、SEO 模板、sitemap、廣告或 CI。寫文章的規格與步驟以 `.agents/skills/publish-post/SKILL.md` 為準；分類定義見 `AGENTS.md` §1。

## 1. 文章 Bundle 如何被渲染

- **雙語同 bundle**：`index.zh-tw.md`＋`index.en.md` 必須並存，缺單語會破壞圖片解析。
- **綜述文** `synthesis: true`：下游據此跳過提煉，契約見工作區根目錄 `docs/contracts.md`。
- **Companion Media**：`youtubeVideos`（`[{ title, url, duration }]`）與 `podcastUrl`／`podcastEpisodes` 由根目錄 `distribute` 依 `publish-receipt.json` 回補，`layouts/posts/single.html` 自動渲染導覽條；發文時不需自行填寫。
- **內鏈與路線**：`data/clusters.yaml` 供 SEO 雙向內鏈與 Quiz「下一篇」fallback；`data/roadmaps.yaml` 供學習地圖。兩者的登記規則見 `.agents/skills/publish-post/references/taxonomy-and-roadmap.md` §3。
- **數學公式**：建置時由 `layouts/_markup/render-passthrough.html`（`transform.ToMath`）轉成 HTML＋MathML，頁面只載入 KaTeX CSS、字型與 1 KB 的 `copy-tex`；語法錯誤會讓建置失敗。目錄中的公式由 `_partials/toc.html` 處理；字數、閱讀時間與搜尋索引一律經 `_partials/page-text.html`（直接用 `.Plain`／`.WordCount`／`.ReadingTime` 會把公式重複計算）。`katex.min.js` 只剩 AI 助教在回答含公式時才載入。升級 Hugo 時須同步 `static/lib/katex`（`scripts/check_math.py` 會擋）。
- **單 `$` 停用**：設定在 `config/_default/markup.toml`，用來保護 `$50` 等金額。

## 2. 技術 SEO / GEO（自動生效）

| 項目 | 實作與不變條件 |
|---|---|
| 主網域 | `https://datasciocean.com`；舊網域 `datasciocean.tech` 絕不提交到 GSC 或 AdSense |
| `/llms.txt`、`/llms-full.txt`（中／英） | `config/_default/{mediaTypes,outputFormats,outputs}.toml`＋`layouts/home.llms*.txt`，依分類直連每篇文章的 `.md` 純文字版（Hugo `MarkDown` 輸出，也是 AI 助教 `fetch_article` 的來源） |
| `robots.txt` | `layouts/robots.txt` 宣告 `Sitemap: https://datasciocean.com/sitemap.xml`、開放所有 AI 搜尋爬蟲與 AdSense 爬蟲；不可 `Disallow` 任何 `noindex` 頁（爬蟲會讀不到 `noindex`） |
| 薄內容與 sitemap | `layouts/_partials/is-thin.html`：taxonomy／term（`/tags/*`、`/categories/*`）／404 與 front matter `noindex: true` 的頁面（如 `/offline/`）輸出 `noindex, follow`，並由 `layouts/sitemap.xml` 排除；列表第 2 頁起也是 `noindex`（`layouts/_partials/paginator.html` 是分頁器唯一建立處） |
| AdSense | `layouts/_partials/adsense.html`：只在文章頁與首頁第 1 頁載入；`static/ads.txt` 的 publisher ID 須與 `params.toml` `[adsense]` 一致 |
| 多語系 | `seo.html` 對有翻譯的頁面輸出互相對應的 `hreflang`（`zh-TW`、`en`）＋指向 `zh-TW` 的 `x-default`；文章 canonical 指向自己、不含 query string |
| JSON-LD | `layouts/_partials/seo.html`：首頁 `WebSite`（官方頻道 `sameAs` 來自 `params.toml` `[author]`）；文章頁 `BlogPosting`（`publisher.logo`、`sameAs`、`wordCount`、`articleSection`、`keywords`）＋`BreadcrumbList`，並依 front matter 自動輸出 `VideoObject` 與 `PodcastEpisode` |
| 動態 OG Image | `seo.html` 依序解析 `ogImage` → `og-<lang>.png` → `og.png` → `featuredImage` → `/images/brand-mark.png`，並輸出 `og:image:width`／`height` |
| 自動 WebP＋防 CLS | `layouts/_markup/render-image.html`、`layouts/_shortcodes/image.html`、`layouts/_partials/post-card.html`（縮圖 `800x` WebP）、`layouts/home.html`（首頁精選大圖，`fetchpriority="high"`）與 `layouts/posts/single.html`（主圖 `fetchpriority="high"`）全部轉 WebP 並鎖原生 `width`／`height` |
| IndexNow | `.github/workflows/hugo.yaml` 部署後執行 `scripts/notify_indexnow.py --diff-range HEAD~1..HEAD`，推送更新網址與 `llms.txt`（驗證金鑰 `static/d50e8a4f2c7b491ea36d8f1b9c2e4a70.txt`） |
| AI 助教資料端點 | `layouts/home.agentgraph.json`、`layouts/home.agentroadmaps.json` 輸出 `/api-data/graph.json`、`/api-data/roadmaps.json`（中英各一份，`outputFormats.toml` 的 `AgentGraph`／`AgentRoadmaps`） |
| GSC 歷史點擊基準 | `data/gsc_hits.json`：key 為無 `/en` 前綴的 canonical 路徑（中英點擊已加總），由 `scripts/import_gsc_hits.py <Pages.csv>` 產生，`--canonicalize-existing` 可就地重整。線上計數 `[metrics].endpoint` 已啟用，因此這份檔案是**凍結的上線前基準**，不再匯入新點擊，以免重複計算 |

### 獨立工具頁 `/tools/agent-cost/`

- 內容在 `content/tools/agent-cost/`，由 `layouts/_shortcodes/agent-cost.html`＋`assets/js/agent-cost.js` 直接載入文章 bundle 內的 `harness-tax-calculator`、`context-snowball`、`long-run-bill`。**公式與單價只有文章元件一份**；改元件時須同步頁面上的公式與單價表，`tests/check_agent_cost_e2e.js` 會比對。
- 網址參數：`calc=tax|snowball|compaction`＋該試算器控制項的 `data-k` 名稱、`model`、`preset`、`limit`。改名會讓已分享的連結失效。canonical 不含參數。
- 可索引、列入 sitemap，但**不載入 AdSense**（不在 `adsense.html` 允許清單）。`/tools/` 列表頁刻意不產生（`content/tools/_index.*.md` 的 `build.render: never`），避免薄內容。
- 文章的 `widget` shortcode 加 `tool="tax|snowball|compaction"` 會在元件下方顯示連到對應試算器的連結。

## 3. CI 與部署

- `.github/workflows/ci.yaml`：每個 PR 跑四組檢查（Worker 單元測試＋dry-run、外站同步單元測試、建置與全站內容檢查＋改動文章的品質／版面、5 組瀏覽器 E2E），唯讀、不部署、不使用 secret。要真正擋下合併，須在 GitHub 的 branch protection 將這些 job 設為必要檢查。
- 所有 action 一律鎖 40 碼 commit SHA 並註解版本（`tests/check_security.js` 會檢查）；升級時同時改 SHA 與註解。
- `.github/workflows/hugo.yaml`：push 到 `main` 觸發 Hugo 建置 → GitHub Pages → IndexNow。`HUGO_VERSION` 是 Hugo 版本的唯一來源，`scripts/hugo.sh` 也讀它。
- 不觸發部署的路徑寫在該檔 `paths-ignore`；同一次 push 只要有一個檔案不在清單內就照常部署。
- Cloudflare Worker **不在** CI 內部署（`AGENTS.md` §5.4）。

## 4. SEO 流程與資料

- 流程（發文前檢查、發文後追蹤、每月站內分析、Blog Refresher）在 `.agents/skills/seo/SKILL.md`；狀態在 `seo/`（說明見 `seo/README.md`）。
- `.agents/hooks.json`：`SessionStart` 執行 `.agents/skills/seo/scripts/due.py` 提示到期項目。
- GSC MCP 設定與憑證位置：`.agents/plugins/gsc/README.md`。
- 分工：本 repo 做單站 on-page SEO 與每月站內分析；跨平台成效總報與選題決策屬根目錄 `analytics`。
