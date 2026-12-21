# AdSense 重新送審體檢報告（2026-12-21）

起因：`datasciocean.com` 申請 AdSense 被拒，理由是「缺乏價值的內容（Low Value Content）」。Google 不會說明是哪幾頁造成，
以下依 AdSense 政策與建置結果推斷。數據來自本分支修改前後的 `hugo --gc --minify` 輸出。

## 結論

- **文章本身不是空頁**：158 組已發布文章（316 頁）中英齊全，沒有 300 字以下的文章、斷圖或站內斷連結。
- **找到三個明確的技術問題，已修正**：廣告碼載入在 404 與離線頁、sitemap 有 30% 是 `noindex` 頁、56 個分頁可被索引。
- **信任頁不足，已補齊**：原本沒有聯絡頁與使用條款，文章頁也沒有顯示作者。
- **剩下的風險在內容**：英文版有 17 篇少於 800 字，多為早期教學。這部分沒有在本次改寫，見「剩餘風險」。
- 修正可排除已知問題，但不保證通過，審核結果由 Google 決定。

## 修改前後

| 指標 | 修改前 | 修改後 |
|---|---|---|
| Sitemap URL 總數 | 465 | 330 |
| 其中文章頁 | 316（68%） | 316（96%） |
| Sitemap 內的 `noindex` 頁 | 139 | 0 |
| 可被索引的分頁（`/page/N/`） | 56 | 0 |
| 載入廣告碼的 HTML 頁 | 579（所有非轉址頁） | 318（316 篇文章＋中英首頁） |
| 404／離線頁載入廣告碼 | 3 | 0 |
| 空的 `/authors/`、`/series/` 頁 | 4 | 0（移除 taxonomy） |

## URL 分布

| 類型 | HTML 頁數 | 修改前 | 修改後 |
|---|---|---|---|
| 文章 | 316 | 索引、sitemap、廣告 | 不變 |
| 首頁第 1 頁 | 2 | 索引、sitemap、廣告 | 不變（AdSense 需在首頁驗證網站） |
| `/posts/`、`/roadmap/`、`/about/`、`/privacy/` | 8 | 索引、sitemap、廣告 | 索引、sitemap、無廣告 |
| `/contact/`、`/terms/` | 4 | 不存在 | 索引、sitemap、無廣告 |
| `/tags/<tag>/` | 122 | `noindex` 但在 sitemap、有廣告 | `noindex`、不在 sitemap、無廣告 |
| `/tags/`、`/categories/` 與 4 個分類 | 12 | 同上 | 同上 |
| `/authors/`、`/series/` | 4 | 同上（內容為空） | 移除 |
| 分頁 | 112 | 56 頁可索引、全部有廣告 | 全部 `noindex`、無廣告 |
| `/en/offline/` | 1 | `noindex`、在 sitemap、有廣告 | `noindex`、不在 sitemap、無廣告 |
| 404 | 2 | 可索引、有廣告 | `noindex`、無廣告 |

每個語言有 61 個標籤：23 個只有 1 篇、10 個有 2 篇，合計 33 個（54%）少於 3 篇。標籤與分類頁本來就全部是 `noindex`，
因為它們只列出文章連結；本次維持這個規則，沒有把 3 篇以上的標籤改為可索引。

## 文章字數（158 組已發布文章）

計法：中文字數＋英文單字數，不含程式碼區塊、公式、HTML 標籤與圖片。

| 語言 | 最少 | 第 10 百分位 | 中位數 | 最多 | < 300 | < 500 | < 800 | < 1000 |
|---|---|---|---|---|---|---|---|---|
| zh-TW | 720 | 1,216 | 2,262 | 18,740 | 0 | 0 | 4 | 9 |
| en | 467 | 791 | 1,528 | 13,921 | 0 | 1 | 17 | 37 |

最短的 10 組（zh／en）：

| 文章 | zh | en |
|---|---|---|
| `python-tutorial/python-package-and-module` | 767 | 467 |
| `paper-intro/adaptive-k` | 720 | 505 |
| `other/onnx-profile-shape-inference` | 792 | 533 |
| `paper-intro/notes-writing` | 864 | 557 |
| `python-tutorial/python-exception` | 899 | 558 |
| `paper-intro/sql-of-thought` | 758 | 580 |
| `other/wordpress-backup-and-restore` | 977 | 623 |
| `other/yarn` | 983 | 649 |
| `other/wordpress-https-ssl` | 950 | 681 |
| `python-tutorial/small-integer-cache-in-python` | 1,043 | 701 |

- **翻譯完整度**：已發布文章的中英標題數一致，唯一例外是 `small-integer-cache-in-python`（英文多一個 Introduction 標題）。
  英中字數比通常在 0.55 到 0.80；`paper-intro/harness2` 只有 0.38，章節齊全，但英文說明明顯較短。
- **佔位或測試頁**：沒有發現。`paper-intro/openhands-versa` 中文只有 357 字、英文引用 6 張不存在的圖，
  但它是 `draft: true`，不會發布，因此不需要 `noindex`。
- **重複描述**：EHRAgent 中英文共用同一句很短的英文描述，已改寫。

## 已修復

1. **廣告碼**：新增 `layouts/_partials/adsense.html`，採允許清單，只有文章頁與首頁第 1 頁載入。新頁面類型預設沒有廣告。
2. **`noindex` 與 sitemap**：`layouts/_partials/is-thin.html` 是唯一判斷來源，`seo.html`、`adsense.html` 與新的
   `layouts/sitemap.xml` 共用，兩邊不會再不一致。單頁可用 front matter `noindex: true`。
3. **分頁**：第 2 頁起 `noindex`，canonical 指向自己，不再輸出錯誤的 hreflang。
4. **信任頁**：新增中英 `/contact/`、`/terms/`；About 加上網站使命與編輯查核原則；頁尾每頁都有 About／Contact／Privacy／Terms。
5. **隱私權政策**：補上 DoubleClick Cookie、廣告識別碼、GitHub Pages、Google Fonts、jsDelivr、Buy Me a Coffee，
   並把 AI 模型供應商更新為實際使用的 Cloudflare Workers AI、Groq、OpenRouter。
6. **作者資訊**：文章頁顯示作者並連到 About，JSON-LD 的 `author.url` 也改指向 About。
7. **`robots.txt`**：明確允許 `Mediapartners-Google` 與 `Google-Display-Ads-Bot`；移除 `/offline/` 的 `Disallow`，
   否則爬蟲讀不到該頁的 `noindex`。
8. **`ads.txt`**：補上結尾換行。publisher ID 與 `params.toml` 一致（`4670030831550253`）。
9. **`/posts/`**：加上中英標題與描述。

## 剩餘風險

- **較短的舊文**：上表的短文是最可能被視為低價值的內容，建議優先補強英文版，或合併主題相近的 Python 與 WordPress 短文。
  `noindex` 只影響搜尋，不能保證 AdSense 審核時忽略這些頁面。
- **`paper-intro/harness2` 英文版**應補到接近中文版的完整度。
- **作者背景**：About 只寫了可查證的「軟體與 AI 工程師」。補上真實的年資、學歷或代表作品會更有說服力。
- **並行分支**：`pytorch-apple-silicon-m1-gpu`、`llm-fine-tuning-rlhf`、`mem0` 由另一個 worktree 處理，本次只納入統計。

## 重新送審前 checklist

合併前，請作者確認這些公開聲明屬實：

- [ ] About 的「AI 工具的使用」：AI 協助整理、草擬、翻譯與圖解，內容由作者負責。
- [ ] About 的「廣告與贊助不影響選題與評價」，以及其他編輯原則。
- [ ] Terms 的授權、免責與濫用條款符合您的意思（非律師審閱的法律文件）。
- [ ] `hello@datasciocean.com` 可以正常收信。

合併並部署後：

- [ ] 開啟 `/contact/`、`/terms/`、`/en/contact/`、`/en/terms/`，確認不是 404。
- [ ] 開啟 `/ads.txt`、`/robots.txt`、`/sitemap.xml`，確認是新版本。
- [ ] 在 Search Console 重新提交 sitemap，並對首頁、About、Contact 要求建立索引。
- [ ] 在 AdSense 確認申請的網域是 `datasciocean.com`，且 ads.txt 狀態正常。
- [ ] 在 AdSense「隱私權與訊息」啟用 Google 認證的同意訊息（CMP），供歐洲經濟區、英國與瑞士訪客使用。
- [ ] 建議先補強最短的英文文章，等 Google 重新檢索後再送審。
- [ ] 自動廣告啟用後，檢查手機版文章沒有遮住內容或過多廣告。
