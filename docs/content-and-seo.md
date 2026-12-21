# 內容產製與技術 SEO / GEO

> 適用：發新文、改舊文、調整 SEO 模板或 CI。發文完整步驟以 `.agents/skills/publish-post/SKILL.md` 為準；本檔整理背後的規格與基礎設施。

## 1. 文章分類（Section 路由）

| Section | 收錄內容 |
|---|---|
| `paper-intro` | 單篇論文深度解讀（有作者、arXiv 與實驗圖表） |
| `ai-concept` | 跨來源 AI/ML 觀念教學、工程實戰或跨論文綜述（`synthesis: true` 一律放此） |
| `python-tutorial` | Python 語言教學 |
| `other` | 基礎設施、工具與其他技術筆記 |

上游素材來自 `AI-Research/done/unpublished/<Topic>/`（`article.md` 與視覺素材）。發布後的 bucket move（`done/unpublished` → `done/published`）由根目錄 `distribute` skill 處理，**本 repo 不得在 `AI-Research/` submodule 內切分支或 `git mv`**。

## 2. 雙語 Bundle 與 Front Matter

- **雙語同步**：每篇文章 `zh-TW` 與 `en` 必須在同一個 bundle（`content/posts/<section>/<slug>/index.zh-tw.md`＋`index.en.md`），缺單語會破壞圖片解析。
- **必備欄位**：
  - `url: "<section>/:contentbasename"`（網址落在 `/<section>/<slug>/`）
  - `featuredImage: "cover.png"`
  - 英文標題 ≤ 52 字元
  - `difficulty: 1`–`5` 整數，中英一致（評分尺見 `.agents/skills/publish-post/references/taxonomy-and-roadmap.md`）
  - `tags`：中英完全一致（英文、同大小寫）、至少 1 個（規則見 [tags-graph.md](tags-graph.md)）
  - 跨論文綜述文加 `synthesis: true`（契約見根目錄 `docs/contracts.md`）
- **Bundle 附件**：雙語 `quiz.json`（規範見 [learning-and-auth.md](learning-and-auth.md)）、`cover.png`、動態 OG 圖 `og-zh-tw.png`／`og-en.png`（`scripts/generate_og_images.js` 以 Playwright 產生 1200×630）。
- **數學**：行內公式一律 `\(...\)`，區塊 `$$...$$`；單 `$` 已停用（保護 `$50` 等金額）。
- **CJK 粗體**：避免 `**` 緊接全形標點後又直接接中文字（Goldmark 會判定不成立而印出星號）。
- **Companion Media**：根目錄 `distribute` 依 `publish-receipt.json` 回補 `youtubeVideos`（`[{ title, url, duration }]`）與 `podcastUrl`／`podcastEpisodes`，`layouts/posts/single.html` 自動渲染導覽條。
- **登記**：每篇都要登記 `data/clusters.yaml`（主題群聚，供 SEO 雙向內鏈與 Quiz「下一篇」fallback），並依決策樹評估是否加入 `data/roadmaps.yaml`。

## 3. 技術 SEO / GEO（自動生效）

| 項目 | 實作 |
|---|---|
| `/llms.txt`、`/llms-full.txt`（中／英） | `config/_default/{mediaTypes,outputFormats,outputs}.toml`＋`layouts/home.llms*.txt`，依分類直連每篇文章的 `.md` 純文字版（Hugo `MarkDown` 輸出，也是 AI 助教 `fetch_article` 的來源） |
| `robots.txt` | `layouts/robots.txt` 開放所有 AI 搜尋爬蟲與 AdSense 爬蟲；不可 `Disallow` 任何 `noindex` 頁（爬蟲會讀不到 `noindex`） |
| 薄內容與 sitemap | `layouts/_partials/is-thin.html`：taxonomy／term／404 與 front matter `noindex: true` 的頁面輸出 `noindex, follow`，並由 `layouts/sitemap.xml` 排除；列表第 2 頁起也是 `noindex`（`layouts/_partials/paginator.html` 是分頁器唯一建立處） |
| AdSense | `layouts/_partials/adsense.html`：只在文章頁與首頁第 1 頁載入；`static/ads.txt` 的 publisher ID 須與 `params.toml` `[adsense]` 一致 |
| JSON-LD | `layouts/_partials/seo.html`：首頁 `WebSite`（含 8 個官方頻道 `sameAs`）；文章頁 `BlogPosting`（`sameAs`、`wordCount`、`articleSection`、`keywords`）＋`BreadcrumbList`，並依 front matter 自動輸出 `VideoObject` 與 `PodcastEpisode` |
| 動態 OG Image | `seo.html` 依序解析 `ogImage` → `og-<lang>.png` → `og.png` → `featuredImage` → `/images/brand-mark.png`，並輸出 `og:image:width`／`height` |
| 自動 WebP＋防 CLS | `layouts/_markup/render-image.html`、`layouts/_shortcodes/image.html`、`layouts/_partials/post-card.html`（縮圖 `800x` WebP）與 `layouts/posts/single.html`（主圖 `fetchpriority="high"`）全部轉 WebP 並鎖原生 `width`／`height` |
| IndexNow | `.github/workflows/hugo.yaml` 部署後執行 `scripts/notify_indexnow.py --diff-range HEAD~1..HEAD`，推送更新網址與 `llms.txt`（驗證金鑰 `static/d50e8a4f2c7b491ea36d8f1b9c2e4a70.txt`） |
| AI 助教資料端點 | `layouts/home.agentgraph.json`、`layouts/home.agentroadmaps.json` 輸出 `/api-data/graph.json`、`/api-data/roadmaps.json`（中英各一份，`outputFormats.toml` 的 `AgentGraph`／`AgentRoadmaps`） |

## 4. CI 與部署

- `.github/workflows/hugo.yaml`：push 到 `main` 觸發 Hugo（`HUGO_VERSION` 0.164.0，與 `scripts/hugo.sh` 共用）建置 → GitHub Pages → IndexNow。
- **`paths-ignore`**：只改 `seo/**`、`plans/**`、`.agents/**`、`docs/**`、`AGENTS.md`、`README.md` 時**不會**觸發部署與 IndexNow（同一次 push 只要有一個檔案不在清單內就照常部署）。
- Cloudflare Worker **不在** CI 內部署，見 [testing-and-ops.md](testing-and-ops.md) 與 `cloudflare-worker/README.md`。

## 5. SEO Skill 與資料

- `.agents/skills/seo/`：發文前關鍵字／slug 檢查、發文後 `seo/followups.md` 追蹤、潛力舊文翻新（Blog Refresher）、`.agents/skills/seo/scripts/suggest.py` 與 `link_graph.py`。
- `.agents/hooks.json`：`SessionStart` 執行 `.agents/skills/seo/scripts/due.py` 提示到期 SEO 追蹤項目。
- `.agents/plugins/gsc/`：Google Search Console MCP（Service Account 或 OAuth；憑證在 `~/.config/gsc/`，不入 repo）。
- `data/gsc_hits.json`：GSC 歷史點擊基準，key 為無 `/en` 前綴的 canonical 路徑（中英點擊已加總）；由 `scripts/import_gsc_hits.py <Pages.csv>` 產生，`--canonicalize-existing` 可就地重整。
- 跨平台流量複盤、月度 GSC 全局分析與選題決策屬根目錄 `analytics` skill，本 repo 只做 on-page SEO。
