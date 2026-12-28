# 互動學習層、學習地圖與選用登入

> 適用：匿名事件量測與作者排除開關（§8）、Quiz、Mark as Done、文末互動區、`/roadmap/`、路線膠囊、登入／進度同步、電子報 opt-in。
> 必跑：`AGENTS.md` §5.3 的 A；動 `metrics.js`、事件或其標記再加 F；動 Worker 的 auth／progress 再加 C。API、Cookie、Kit 呼叫與資料表細節以 `cloudflare-worker/README.md` §2.2、§3 為準。

## 1. 模組分工

| 檔案 | 職責 |
|---|---|
| `assets/js/metrics.js` | 匿名事件與作者排除開關，公開 `window.dsoMetrics`（`track(event, { slug, label, value })`、`isOff()`）。與 `site.js` 合併成 `js/dso.js` 並最先執行，`site.js`／`auth.js`／`learning.js` 共用同一個 `track` |
| `assets/js/auth.js` | 選用登入（**早於** `learning.js` 載入）：`GET /auth/me`、`POST /auth/logout`、Header／行動抽屜頭像選單、`#dso-auth-modal`、OAuth 跳轉。公開 `window.dsoAuth`（`getState()`、`openLoginModal({ source, context })`、`startOAuth(provider, { newsletterOptIn })`、`logout()`、`setSyncStatus(status, time)`、`markAnonymous()`），狀態變化派發 `CustomEvent('dso:auth-change', { detail })`；保留舊別名 `window.DSOAuth` |
| `assets/js/learning.js` | Progress Store（`localStorage['dso-learning-v1']`＋同步 adapter）、Quiz 判分、Mark as Done、首次已精讀登入邀請、學習地圖、`POST /event` 匿名埋點、訂閱 `dso:auth-change` 做雲端同步（merge／PUT）、全對慶祝特效 `window.DSOCelebrate(name?)` |
| `layouts/_partials/article-quiz.html` | 文末 Quiz |
| `layouts/_partials/done-button.html` | 已精讀按鈕（左側 `.reaction-card` 與文末 `.reaction-bar` 兩處同步） |
| `layouts/roadmap/single.html`＋`content/roadmap/` | `/roadmap/`、`/en/roadmap/` |
| `layouts/_partials/roadmap-nodes.html` | 路線節點排序（地圖、文章膠囊與下一站共用） |
| `data/roadmaps.yaml` | 精選路線，分 `frontier`／`fundamentals` 兩組 |
| `assets/css/learning.css`、`assets/css/auth.css` | 已精讀、Quiz、`/roadmap/`、文章路線 pill；登入按鈕／頭像選單／`#dso-auth-modal` 樣式 |
| `cloudflare-worker/src/auth.js`、`src/progress.js` | OAuth／JWT／Kit 與進度 API（見 `cloudflare-worker/README.md`） |

## 2. Quiz（每篇新文必附）

- **內容與格式**：`quiz.json` 契約、題數、反 Overfit 規則以 `.agents/skills/publish-post/references/quiz-guidelines.md` 為準；唯一驗證器是 `scripts/validate_quiz.py`。
- **UX 鐵律**：答錯只用柔和 amber 提示＋解析＋「回到原文段落」（2 秒柔光），**不可出現紅色叉叉**。全對才自動 Mark as Done，隨機播放 confetti／sparkle／bubbles／shimmer 4 種特效之一且不連續重複（`localStorage['dso-celebrate-last']`），尊重 `prefers-reduced-motion` 與 `dso-sound-toggle`。**滑到文末絕不自動標記。**
- **全對結果卡三層**：慶祝標頭（獎牌＋標題垂直置中）→ 分享 CTA → 下一篇預覽卡（縮圖取該篇 `featuredImagePreview`／`featuredImage`）。「下一篇」優先推薦所屬路線依同一排序的下一站（未讀優先），無路線時 fallback 至 `data/clusters.yaml` 同 cluster。

- **自選銜接路徑（實驗，目前只有 `other/what-is-computer-architecture`）**：front matter `quizNext: { label, posts: [<section>/<slug>, …] }`（中英 `posts` 一致，不存在的文章會讓建置失敗）。啟用後：
  - 下一篇卡片優先照 `posts` 順序推薦未精讀的文章，**未全對也顯示**；不會因此標記已精讀或播放慶祝特效。
  - 答錯的題目列在 amber「留待複習」清單（連回原文段落），下次來訪在測驗上方提醒，答對即移除，也可手動清除。清單存在 `localStorage['dso-quiz-review-v1']`，刻意不放進會同步雲端的 `dso-learning-v1`。
  - 成效看 `quiz_next_click`：`value` 為 1 表示全對後點擊、0 表示未全對後點擊；分母為同文章的 `quiz_complete`。label 沿用既有的 32 字元截斷。

## 3. Mark as Done 與文末分工

- 桌機（≥ 1080px）：文末 `.reaction-bar` 只放已精讀 checkpoint 卡（含「前往學習地圖」連結，`<a>` 與 `<button>` 並排，**不可巢狀**）＋分享列；愛心與瀏覽數交給左側 `.reaction-card`（閱讀工具卡：愛心列與已精讀列同寬同高同圓角，瀏覽人次以細分隔線收在底部作靜態資訊列）。
- < 1080px：另顯示精簡愛心列（`.reaction-mobile-only`）。
- 首頁與列表卡片 `post-card.html` **不顯示任何進度徽章**（個人進度只收斂在文章內頁按鈕與 `/roadmap/`）；地圖節點、結果卡與已精讀按鈕都不再出現「含測驗」「★ Quiz 全對」等冗餘標籤（E2E 會防止復活）。

## 4. 分享按鈕防 AdBlock 鐵律

- 文末分享列與結果卡分享區的 class／`data-*` **一律不含 `share`／`social` 字樣**：使用 `.dso-spread-row`、`.dso-spread-actions`、`.dso-pill-btn`、`.quiz-celebrate-spread`、`data-quiz-action`、`data-end-action`。
- Threads／X 用 `<button>`，點擊時才組 intent URL 並 `window.open(url, '_blank', 'noopener,noreferrer')`；**不可**寫成 intent `<a href>`（uBlock／Brave／AdGuard 的 Social Filter 會隱藏）。複製連結要有狀態回饋。

## 5. 難度與公開學習地圖

- **資料契約**：`difficulty` 評分尺、`data/roadmaps.yaml` 欄位與「加入／新建／不納入」決策樹以 `.agents/skills/publish-post/references/taxonomy-and-roadmap.md` §1、§3 為準，由 `scripts/validate_roadmaps.py` 把關。
- **`/roadmap/` 版面**：分「AI Agent 與 LLM 前沿」與「AI 與程式基礎功」兩區；每張路線卡 `id="<track-id>"`（含 `scroll-margin-top`）、顯示 desc 學習目標與進度條；節點依 (`difficulty` ASC, 發布日期 ASC) 排序並顯示低調 `Lv.N`。
- **`NEW` 標記**：節點帶 `data-published`，`learning.js` 只在發布 ≤ 30 天且讀者未標記已精讀時顯示。
- 總覽「已精讀文章 x / 全站篇數」以頁面內嵌的全站文章 key 計算；不在路線上的文章不再列出（無「其他文章」折疊區），底部雙按鈕導流至 `/posts/` 與 `/tags/`。登入提示開 modal，已登入顯示雲端同步狀態。
- **文章頂部路線膠囊**：文章屬於至少一條路線時，`layouts/posts/single.html` 在 `.article-hero-inner` 標題上方顯示「學習路線 · 路線名 · 第 X / Y 站 · Lv.N →」（最多 2 條），連到 `/roadmap/#<track-id>`；< 640px 隱藏「學習路線」字樣、站數換到第二行。

## 6. 選用登入與進度同步（v2）

- **開關**：`config/_default/params.toml [auth]` 的 `authEndpoint`／`apiEndpoint`（皆 `https://api.datasciocean.com`）；兩者留空即隱藏登入 UI。
- **UI**：header 登入鈕／頭像選單（< 820px 移到行動版抽屜，避免 header 溢位）＋`#dso-auth-modal`（Google／GitHub）。`chat.js` 經 `dsoAuth.openLoginModal({ source: 'chat' })` 開同一彈窗。
- **同步流程**：載入時 `GET /auth/me`；登入後每個分頁 session 跑一次 `POST /api/progress/merge`（聯集：`completed`／`quiz_aced` 取 OR、`quiz_best_score`／`quiz_attempts` 取 max），之後 Mark as Done／Quiz 以 `PUT /api/progress`（`keepalive`，只送變更文章）同步。
- **降級**：API 失敗一律靜默退回純本機模式，**絕不影響閱讀**。
- **匿名埋點**：見 §8。

### 首次已精讀登入邀請（Aha Moment Nudge）

- 觸發條件全部成立才彈：狀態 `anonymous`（離線、已登入不觸發）＋讀者**親手點擊**「標記已精讀」＋全站已精讀數 0→1＋`localStorage['dso_login_nudge_seen']` 不存在。
- 先寫入 `'1'`（寫不進就不彈），約 350ms 後 `dsoAuth.openLoginModal({ source: 'first_done' })`；彈窗切換祝賀文案＋「先不用，繼續閱讀」按鈕（`[data-auth-variant]` 以 `hidden` 屬性切換，**SVG 必須用 `toggleAttribute`**）。
- 全站只出現一次；Quiz 全對自動標記不觸發。

### 電子報 opt-in（Kit）

- `#dso-auth-modal` 的 `[data-auth-newsletter]` checkbox（`layouts/baseof.html` 帶 `checked`）**每次開啟都重設為已勾選**，開啟當下 Google／GitHub 連結即帶 `&newsletter=1`。
- 讀者可在點選登入前取消勾選（`change` 時同步移除參數，重新勾選恢復）；維持勾選才是 `/auth/<provider>?returnTo=...&newsletter=1`。
- 旗標隨 HMAC 簽章的 state cookie 傳遞，中途無法竄改；callback 才在背景呼叫 Kit，失敗只吞掉，**不阻斷登入**。
- `users.newsletter_opt_in` 只進不退（之後取消勾選不會退訂；退訂走 Kit 信件連結）。

## 7. SSO 安全與隱私

紅線在 `AGENTS.md` §4「Auth／AI 助教安全」，實作規格（state cookie、`returnTo`、JWT、scope、Email 取得規則、migration 0005）在 `cloudflare-worker/README.md` §2.2、§3。改動任一項都要跑 `check_worker_v2.js` 與 `check_security.js`；資料蒐集範圍有變時同步更新 `content/privacy/index.*.md`。

## 8. 匿名事件量測與作者排除開關

`POST /event` 只收白名單事件，D1 只存每日彙整次數，不存 IP／UA／Cookie／user id／Email。白名單與 label 的唯一清單在 `cloudflare-worker/README.md` §2.1。API 失敗一律靜默。

| 轉換事件 | 觸發條件 |
|---|---|
| `newsletter_submit` | 電子報卡片送出且 Kit 接受後才計；Kit 拒絕不計；連不上而改走原生表單時 label 加 `-native`（結果未知，計算轉換率時分開看） |
| `widget_use` | `widget` shortcode 內第一次操作控制項（按鈕、滑桿、可點圖形），每個元件每次瀏覽最多一次；點純文字不計。文章以外的頁面以 `data-slug` 自報路徑：`/tools/agent-cost/` 送 slug `tools/agent-cost`、label `agent-cost-{tax,snowball,compaction}`；切換分頁與開啟分享連結不計 |
| `related_click` | 文末延伸閱讀（同主題 `cluster`／同標籤 `tags`），左鍵與中鍵都計；上一篇／下一篇不計 |
| `sponsor_click` | 文末贊助按鈕 |
| `return_visit` | 本機 `localStorage['dso_last_visit']` 只存上次來訪的「日」；之後某一日的第一次瀏覽才送出一個區間（`d1`／`d2-7`／`d8-28`／`d29-up`），日期與精確天數不離開瀏覽器。以本地日曆日計算，跨午夜繼續閱讀會算 `d1`；清除瀏覽器資料或換裝置視為首次來訪 |

- **新增連結類事件**：在 `<a>` 加 `data-dso-event`＋`data-dso-label`，`metrics.js` 以事件委派送出；其他情況呼叫 `window.dsoMetrics.track()`。同時更新 Worker 的 `EVENT_WHITELIST`／`EVENT_LABELS` 並部署，否則回 400。

### 作者排除開關

每個瀏覽器（含手機、無痕視窗、每個設定檔）各做一次：

| 動作 | 做法 |
|---|---|
| 排除自己 | 開啟 `https://datasciocean.com/?dso_metrics=off`（任何頁面都可以），底部出現「此瀏覽器已排除於站內統計」 |
| 恢復計入 | 開啟 `https://datasciocean.com/?dso_metrics=on` |
| 查看狀態 | Console 執行 `dsoMetrics.isOff()`，或看 `localStorage['dso_metrics_off']` 是否為 `'1'` |

- **作者目前的選擇（2026-12-28）**：自己的電腦與手機瀏覽器都保留計入統計，日常不開啟 `?dso_metrics=off`；日後有需要再依上表手動開關。
- 排除後該瀏覽器**不寫入任何事件、瀏覽數與愛心**（仍可讀取總數）；愛心動畫照常，但只存在本機。
- 參數套用後會自動從網址移除，避免分享連結時誤關他人的統計。清除網站資料後需重設。
- 用自動化瀏覽器檢查正式站時，第一個網址也請帶 `?dso_metrics=off`。本機預覽（localhost）不需設定，Worker 會直接拒收。
