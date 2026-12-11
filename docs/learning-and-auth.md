# 互動學習層、學習地圖與選用登入

> 適用：Quiz、Mark as Done、文末互動區、`/roadmap/`、路線膠囊、登入／進度同步、電子報 opt-in。
> 必跑：`bash scripts/node.sh tests/check_learning_e2e.js --root public`；動 Worker 的 auth／progress 再加 `tests/check_worker_v2.js`（見 [testing-and-ops.md](testing-and-ops.md)）。

## 1. 模組分工

| 檔案 | 職責 |
|---|---|
| `assets/js/auth.js` | 選用登入（**早於** `learning.js` 載入）：`GET /auth/me`、`POST /auth/logout`、Header／行動抽屜頭像選單、`#dso-auth-modal`、OAuth 跳轉。公開 `window.dsoAuth`（`getState()`、`openLoginModal({ source, context })`、`startOAuth(provider, { newsletterOptIn })`、`logout()`、`setSyncStatus(status, time)`、`markAnonymous()`），狀態變化派發 `CustomEvent('dso:auth-change', { detail })`；保留舊別名 `window.DSOAuth` |
| `assets/js/learning.js` | Progress Store（`localStorage['dso-learning-v1']`＋同步 adapter）、Quiz 判分、Mark as Done、首次已精讀登入邀請、學習地圖、`POST /event` 匿名埋點、訂閱 `dso:auth-change` 做雲端同步（merge／PUT）、全對慶祝特效 `window.DSOCelebrate(name?)` |
| `layouts/_partials/article-quiz.html` | 文末 Quiz |
| `layouts/_partials/done-button.html` | 已精讀按鈕（左側 `.reaction-card` 與文末 `.reaction-bar` 兩處同步） |
| `layouts/roadmap/single.html`＋`content/roadmap/` | `/roadmap/`、`/en/roadmap/` |
| `layouts/_partials/roadmap-nodes.html` | 路線節點排序（地圖、文章膠囊與下一站共用） |
| `data/roadmaps.yaml` | 11 條精選路線（`frontier` 8＋`fundamentals` 3） |
| `assets/css/learning.css`、`assets/css/auth.css` | 已精讀、Quiz、`/roadmap/`、文章路線 pill；登入按鈕／頭像選單／`#dso-auth-modal` 樣式 |
| `cloudflare-worker/src/auth.js`、`src/progress.js` | OAuth／JWT／Kit 與進度 API（見 `cloudflare-worker/README.md`） |

## 2. Quiz（每篇新文必附）

- **檔案**：bundle 根目錄單一 `quiz.json`，同時涵蓋 `zh-tw` 與 `en`，1–5 題 `mc`／`tf`；契約與出題細則見 `.agents/skills/publish-post/references/quiz-guidelines.md`（`SKILL.md` 步驟 5b）。
- **唯一驗證器** `scripts/validate_quiz.py`：schema、1–5 題、雙語題數對齊、雙語非空、單 `$`／未閉合粗體；`--public` 解析建置後 HTML，確認每個 `sectionAnchor` 是該語系頁面真實存在的標題 id。
- **反 Overfit（寧缺勿濫）**：題數依核心觀念密度決定（短文／單一技巧 1–3 題、深度文 3–5 題），不為湊滿 5 題硬出瑣碎題。
  - 該考：讀者真正該帶走的核心觀念、原理直覺、Why／Trade-off、常見實務誤區、可遷移的工程判斷力（一個月後再看仍有價值）。
  - 禁止：特定實驗數字／分數、作者局部冷門舉例、段落編號（「本文第三節…」）、逐字挖空、無關緊要的小參數（預設值、版本號、錯誤碼、快捷鍵）、重複考同一觀念。
- **UX 鐵律**：答錯只用柔和 amber 提示＋解析＋「回到原文段落」（2 秒柔光），**不可出現紅色叉叉**。全對才自動 Mark as Done，隨機播放 confetti／sparkle／bubbles／shimmer 4 種特效之一且不連續重複（`localStorage['dso-celebrate-last']`），尊重 `prefers-reduced-motion` 與 `dso-sound-toggle`。**滑到文末絕不自動標記。**
- **全對結果卡三層**：慶祝標頭（獎牌＋標題垂直置中）→ 分享 CTA → 下一篇預覽卡（縮圖取該篇 `featuredImagePreview`／`featuredImage`）。「下一篇」優先推薦所屬路線依同一排序的下一站（未讀優先），無路線時 fallback 至 `data/clusters.yaml` 同 cluster。

## 3. Mark as Done 與文末分工

- 桌機（≥ 1080px）：文末 `.reaction-bar` 只放已精讀 checkpoint 卡（含「前往學習地圖」連結，`<a>` 與 `<button>` 並排，**不可巢狀**）＋分享列；愛心與瀏覽數交給左側 `.reaction-card`（閱讀工具卡：愛心列與已精讀列同寬同高同圓角，瀏覽人次以細分隔線收在底部作靜態資訊列）。
- < 1080px：另顯示精簡愛心列（`.reaction-mobile-only`）。
- 首頁與列表卡片 `post-card.html` **不顯示任何進度徽章**（個人進度只收斂在文章內頁按鈕與 `/roadmap/`）；地圖節點、結果卡與已精讀按鈕都不再出現「含測驗」「★ Quiz 全對」等冗餘標籤（E2E 會防止復活）。

## 4. 分享按鈕防 AdBlock 鐵律

- 文末分享列與結果卡分享區的 class／`data-*` **一律不含 `share`／`social` 字樣**：使用 `.dso-spread-row`、`.dso-spread-actions`、`.dso-pill-btn`、`.quiz-celebrate-spread`、`data-quiz-action`、`data-end-action`。
- Threads／X 用 `<button>`，點擊時才組 intent URL 並 `window.open(url, '_blank', 'noopener,noreferrer')`；**不可**寫成 intent `<a href>`（uBlock／Brave／AdGuard 的 Social Filter 會隱藏）。複製連結要有狀態回饋。

## 5. 難度與公開學習地圖

- **`difficulty`（必填）**：所有已發布文章雙語 front matter 有相同整數 1–5（評分尺見 `publish-post/references/taxonomy-and-roadmap.md`）；`scripts/validate_roadmaps.py` 把關。
- **`data/roadmaps.yaml` 契約**（`validate_roadmaps.py`）：id 唯一、`group` 為 `frontier`／`fundamentals`、雙語 title／desc 非空、每條 5–10 篇且皆存在且非 draft；`--public` 另驗證中英 `/roadmap/` 每條路線 `id="<track-id>"`、依 (difficulty, date) 排序、路線文章頂部有膠囊。
- **`/roadmap/` 版面**：分「AI Agent 與 LLM 前沿」與「AI 與程式基礎功」兩區；每張路線卡 `id="<track-id>"`（含 `scroll-margin-top`）、顯示 desc 學習目標與進度條；節點依 (`difficulty` ASC, 發布日期 ASC) 排序並顯示低調 `Lv.N`。
- **`NEW` 標記**：節點帶 `data-published`，`learning.js` 只在發布 ≤ 30 天且讀者未標記已精讀時顯示。
- 總覽「已精讀文章 x / 全站篇數」以頁面內嵌的全站文章 key 計算；不在路線上的文章不再列出（無「其他文章」折疊區），底部雙按鈕導流至 `/posts/` 與 `/tags/`。登入提示開 modal，已登入顯示雲端同步狀態。
- **文章頂部路線膠囊**：文章屬於至少一條路線時，`layouts/posts/single.html` 在 `.article-hero-inner` 標題上方顯示「學習路線 · 路線名 · 第 X / Y 站 · Lv.N →」（最多 2 條），連到 `/roadmap/#<track-id>`；< 640px 隱藏「學習路線」字樣、站數換到第二行。
- 新增文章時：登記 cluster，並依 `taxonomy-and-roadmap.md` 決策樹決定加入／新建／不納入路線。

## 6. 選用登入與進度同步（v2）

- **開關**：`config/_default/params.toml [auth]` 的 `authEndpoint`／`apiEndpoint`（皆 `https://api.datasciocean.com`）；兩者留空即隱藏登入 UI。
- **UI**：header 登入鈕／頭像選單（< 820px 移到行動版抽屜，避免 header 溢位）＋`#dso-auth-modal`（Google／GitHub）。`chat.js` 經 `dsoAuth.openLoginModal({ source: 'chat' })` 開同一彈窗。
- **同步流程**：載入時 `GET /auth/me`；登入後每個分頁 session 跑一次 `POST /api/progress/merge`（聯集：`completed`／`quiz_aced` 取 OR、`quiz_best_score`／`quiz_attempts` 取 max），之後 Mark as Done／Quiz 以 `PUT /api/progress`（`keepalive`，只送變更文章）同步。
- **降級**：API 失敗一律靜默退回純本機模式，**絕不影響閱讀**。
- **匿名埋點**：`POST /event` 只收白名單 7 種事件（`quiz_start`、`quiz_complete`、`quiz_perfect`、`quiz_next_click`、`quiz_share_click`、`done_toggle`、`login_cta_click`），不存 IP／UA／Cookie／user id。

### 首次已精讀登入邀請（Aha Moment Nudge）

- 觸發條件全部成立才彈：狀態 `anonymous`（離線、已登入不觸發）＋讀者**親手點擊**「標記已精讀」＋全站已精讀數 0→1＋`localStorage['dso_login_nudge_seen']` 不存在。
- 先寫入 `'1'`（寫不進就不彈），約 350ms 後 `dsoAuth.openLoginModal({ source: 'first_done' })`；彈窗切換祝賀文案＋「先不用，繼續閱讀」按鈕（`[data-auth-variant]` 以 `hidden` 屬性切換，**SVG 必須用 `toggleAttribute`**）。
- 全站只出現一次；Quiz 全對自動標記不觸發。

### 電子報 opt-in（Kit）

- `#dso-auth-modal` 的 `[data-auth-newsletter]` checkbox（`layouts/baseof.html` 帶 `checked`）**每次開啟都重設為已勾選**，開啟當下 Google／GitHub 連結即帶 `&newsletter=1`。
- 讀者可在點選登入前取消勾選（`change` 時同步移除參數，重新勾選恢復）；維持勾選才是 `/auth/<provider>?returnTo=...&newsletter=1`。
- Worker 把旗標簽進 `dso_oauth_state`（`state.provider.returnTo.newsletter.sig`），callback 取得已驗證 Email 且 `KIT_API_KEY`＋`KIT_FORM_ID` 皆設定時，以 `ctx.waitUntil` 呼叫 Kit API v4（`POST /v4/subscribers` → `POST /v4/forms/{id}/subscribers`）；失敗只吞掉，不阻斷登入。
- `users.newsletter_opt_in` 只進不退（之後取消勾選不會退訂；退訂走 Kit 信件連結）。

## 7. SSO 安全與隱私紅線

- HttpOnly＋HMAC 簽章的 `dso_oauth_state`（`Path=/auth/`、10 分鐘）防 CSRF；`returnTo` 只允許站內相對路徑（`//evil.com`、`https://…`、`/\…` 一律變 `/`）。
- HS256 JWT（30 天）放 `dso_session`：`HttpOnly; Secure; SameSite=Lax; Domain=.datasciocean.com`。
- `users` 只存 provider／provider uid／名稱／頭像／服務商已驗證 Email／`newsletter_opt_in`（＋`tier`、時間戳），**不存 token**。Google scope `openid profile email` 且需 `email_verified`；GitHub `user:email`，`/user` 無 Email 時取 `/user/emails` 的 primary＋verified。
- **`/auth/me` 只回 `{ id, provider, name, avatar }`，絕不回傳 Email 或 opt-in 旗標。**
- 既有 D1 需套用 `migrations/0005_user_email_newsletter.sql`（SQLite 無 `ADD COLUMN IF NOT EXISTS`，重跑停在 duplicate column 且不改資料；未套用時 Worker 自動退回舊欄位 upsert）。
- 新增／變更外部服務時同步更新 `content/privacy/index.*.md`。
