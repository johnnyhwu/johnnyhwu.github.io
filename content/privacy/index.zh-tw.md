---
title: "隱私權政策"
date: 2026-12-03
lastmod: 2026-12-21
draft: false
description: "DataSci Ocean 的隱私權與 Cookie 使用說明，包含選用的 Google / GitHub 登入與學習進度同步、AI 助教、電子報訂閱（Kit）、第三方廣告（Google AdSense）與網站分析政策。"
---

本隱私權政策說明 **DataSci Ocean**（`https://datasciocean.com`）如何處理您造訪本站時的相關資訊。

## 1. 資訊收集與使用

本站為靜態技術部落格，所有文章不需登入即可完整閱讀，也不會要求您提交電話、地址或 Email 等個人資訊（唯一的例外是第 2 節「選用登入」，完全由您自行決定是否使用）。當您瀏覽文章時，系統僅會在本機瀏覽器儲存介面偏好（如深淺色主題、音效開關與文章愛心點擊狀態），並透過無 Cookie、無個人識別資訊（PII）的輕量計數端點統計文章瀏覽數、愛心數，以及匿名來源參數（UTM）彙整計數。

「標記已精讀」、文末隨堂測驗成績與學習地圖進度預設只保存在您本機瀏覽器的 localStorage（`dso-learning-v1`），不會上傳到伺服器；清除瀏覽器網站資料即可刪除。只有在您主動登入後，這些進度才會同步到雲端（見第 2 節）。第一次標記已精讀時出現的登入邀請只會顯示一次，是否已顯示只記在本機的 `dso_login_nudge_seen`，不會上傳。為了改善學習功能，本站會匿名彙整少數互動事件的「每日次數」（例如開始測驗、完成測驗、標記已精讀、點擊分享或登入按鈕），只記錄事件名稱、文章路徑與語系，不記錄 IP、User-Agent、Cookie 或任何可識別個人的資訊。

**網站託管與靜態資源**：本站由 GitHub Pages 託管，字型由 Google Fonts 提供，部分含流程圖的文章會從 jsDelivr 載入繪圖程式。您的瀏覽器連線到這些服務時，它們會收到 IP 位址、User-Agent 等一般連線資訊，並依 [GitHub](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)、[Google](https://policies.google.com/privacy) 與 [jsDelivr](https://www.jsdelivr.com/terms/privacy-policy-jsdelivr-net) 的隱私權政策處理。統計、登入與 AI 助教的後端則由 [Cloudflare](https://www.cloudflare.com/privacypolicy/) Workers 與 D1 資料庫提供。

## 2. 選用登入（Google / GitHub）與學習進度同步

您可以選擇以 Google 或 GitHub 帳號登入，讓「已精讀」與測驗成績跨裝置保存。登入完全選用，不登入不影響任何閱讀功能。

- **我們保存的欄位（最小化）**：登入服務商名稱（Google 或 GitHub）、該服務商提供的帳號識別碼、顯示名稱與頭像網址、**經服務商驗證的 Email 地址**、是否勾選訂閱電子報，以及登入時間。Google 請求基本個人資料與 Email（`openid profile email`，只保存 Google 標示為已驗證的地址）；GitHub 請求 `user:email` 權限，只讀取您公開的 Email，或帳號中「主要且已驗證」的那一個地址。登入取得的服務商存取權杖只在登入當下用來讀取上述欄位，不會被保存。
- **Email 的用途**：Email 只用來辨識同一位讀者的帳號，以及在您**保持勾選**電子報核取方塊時加入電子報；我們不會在網頁上顯示或回傳您的 Email（登入狀態 API 只回傳名稱與頭像），也不會出售或分享給廣告商。
- **電子報訂閱可自由取消勾選**：登入視窗中的「同時訂閱 DataSci Ocean 電子報」核取方塊**預設已勾選，您在點選 Google／GitHub 登入前可隨時取消勾選**。只有在核取方塊維持勾選狀態下完成登入，本站才會把您的 Email 與名字（first name）傳送給電子報服務 Kit 加入訂閱（見第 4 節）；取消勾選就不會傳送、也不會寄任何電子報給您。之後登入時沒有勾選，不會自動取消已存在的訂閱；退訂請使用每封電子報底部的「一鍵退訂」連結。電子報服務暫時無法連線時，訂閱會略過，不會影響登入。
- **學習進度**：登入後，每篇文章的「是否已精讀、完成時間、測驗最佳分數／題數、是否全對、作答次數」會保存在本站的 Cloudflare D1 資料庫。首次登入時，這台裝置上原有的進度會與雲端進度自動合併（取聯集，不會遺失任何一邊的紀錄）。
- **Cookie**：登入後本站會設定一個 `HttpOnly`、`Secure`、`SameSite=Lax` 的工作階段 Cookie（`dso_session`，網域 `.datasciocean.com`，效期 30 天），只用來辨識您已登入，不含個人資料、也不用於廣告或追蹤；登入流程中另有一個 10 分鐘內失效的 `dso_oauth_state` Cookie 用來防範跨站請求偽造（CSRF）。登出會立即清除工作階段 Cookie。
- **AI 助教對話**：登入後使用 AI 助教時，對話會綁定您的帳號保存於 Cloudflare D1，最後一次對話後 30 天自動刪除，也可隨時在介面上一鍵刪除（見第 3 節）。
- **刪除資料**：登出後本機進度仍保留在您的瀏覽器；如需刪除雲端帳號、Email 與進度，請來信（見第 7 節）告知您使用的登入方式與顯示名稱，我們會刪除對應的帳號（含 Email）與所有進度紀錄。
- 登入過程亦受 [Google 隱私權政策](https://policies.google.com/privacy) 或 [GitHub 隱私權聲明](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) 規範。

## 3. AI 助教

每一頁右下角的「問 AI」可以針對目前這頁、站內文章、學習路線與知識圖譜提問。這是選用功能，不使用不影響任何閱讀功能。

- **對話保存於 Cloudflare D1（連續對話與跨裝置記憶）**：為了讓 AI 記得同一段對話前面問過什麼、查過哪些文章，並讓您之後在「歷史紀錄」回到先前的對話，本站會把每一段對話保存於本站的 Cloudflare D1 資料庫，內容包含：您的提問、AI 的回答與引用的站內連結、AI 為了回答所呼叫的站內工具名稱、參數與工具讀到的**公開文章內容**，以及對話標題（您的第一個問題）與時間。對話只在 AI **完整回答後**才會寫入；回答中斷（關閉分頁、斷線、服務商錯誤）的那一題不會被保存。對話過長時，系統會另外保存一份由 AI 產生的較早內容摘要，原始紀錄不會被改寫。
  - **歸屬與存取**：登入讀者的對話綁定帳號識別碼；未登入訪客的對話綁定下方說明的匿名 Cookie `dso_anon_id`。每一次讀取或刪除都會比對這個已驗證的身分，其他人即使知道對話代碼也無法讀取或刪除您的對話。未登入時的對話不會在登入後自動併入帳號。
  - **保存期限**：未登入訪客的對話在**最後一次對話後 7 天**、登入讀者在**最後一次對話後 30 天**自動刪除（過期的對話不會再被讀取，並會在之後清理時從資料庫移除）。
  - **一鍵刪除**：您可以隨時在 AI 助教的「歷史紀錄」中刪除單一對話，或按「全部刪除」刪除您所有的對話，刪除會立即從資料庫移除該對話的全部內容。
  - **不用於訓練、不寫入日誌**：保存的對話只用來延續您自己的對話，本站不會用它訓練任何模型、不會寫入伺服器日誌，也不會提供給廣告商。
  - 瀏覽器端另外會在 localStorage（`dso-chat-v1`）保留最近 20 則訊息與目前的對話代碼，讓您換頁後延續對話；按「開新對話」或清除瀏覽器資料即可移除這份本機副本（伺服器上的對話請用上方的刪除功能）。
- **送出的頁面資訊**：提問時會一併送出目前頁面的網址、標題、正在閱讀的章節標題、選取的標籤或學習路線；未登入時也會送出您在本機標記為已精讀的文章清單，讓 AI 推薦下一篇。這些資訊本身不會被另外儲存；只有 AI 為了回答實際使用到的部分（例如它讀取的章節，或查詢您進度時取得的已精讀清單）會成為上方保存對話的一部分。
- **額度計數**：為了防止濫用，本站在 Cloudflare D1 記錄每週已使用的額度（依模型用量換算的點數）與提問次數，畫面上只顯示剩餘百分比。登入讀者以帳號識別碼計數；未登入訪客以一個只用於 AI 助教的匿名 Cookie `dso_anon_id`（隨機代碼＋簽章，HttpOnly，只送往 `api.datasciocean.com/api/chat`，7 天後失效，不含任何個人資訊、不用於廣告或追蹤）計數並辨識您的匿名對話，並另以「IP 位址＋當週週次＋密鑰」經 SHA-256 雜湊後的不可逆代碼限制同一網路的總用量，**不保存原始 IP**，雜湊代碼每週更換。計數紀錄於 21 天後自動刪除。
- **人機驗證**：未登入訪客提問時，本站可能使用 [Cloudflare Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/) 確認不是自動化程式，此驗證不會設定追蹤用 Cookie。
- **AI 模型服務商**：為了產生回答，您的提問、這段對話先前的內容（或其摘要）與這篇文章的公開內容（以及 AI 在站內檢索到的公開文章段落）會傳送給本站設定的大型語言模型 API 服務商（目前為 Cloudflare Workers AI、Groq 與 OpenRouter；OpenRouter 會再轉送給實際執行模型的供應商）。若啟用語意搜尋，提問文字也會送到 Cloudflare Workers AI 轉成向量以搜尋站內文章（不保存）。為了防止濫用，提問文字（只有提問本身）也會先送到 Groq 的 Prompt Guard 安全分類模型，判斷是否為惡意指令注入（不保存）。AI 助教沒有聯網搜尋能力，只會使用本站公開內容。這些服務商依其各自的條款處理資料，免費方案可能用於改善其服務，因此**請勿在提問中輸入任何個人或敏感資訊**。
- AI 回答可能有錯誤，請以文章原文為準。

## 4. 電子報訂閱（Kit）

當您主動在網站填寫電子報訂閱表單並完成信箱確認（Double Opt-in）後，本站會透過第三方電子報服務 **Kit**（`kit.com`）保存您的電子郵件地址，並依您訂閱時的網站語系區分中文或英文通知。若您在登入視窗保持勾選「同時訂閱 DataSci Ocean 電子報」，本站會在登入完成後，直接把登入服務商已驗證的 Email 與名字傳送給 Kit 加入訂閱（因信箱已由 Google／GitHub 驗證，此途徑原則上不另寄確認信）。

- 您的電子郵件僅用於發送新文章、動畫影片或 Podcast 上線通知，絕不出售或提供給無關第三方。
- 每封電子報底部皆附有「一鍵退訂（Unsubscribe）」連結，您隨時可以取消訂閱。
- 相關資料處理亦受 [Kit 隱私權政策](https://kit.com/privacy) 規範。

## 5. Cookie 與 Google AdSense 廣告

本站使用 **Google AdSense** 放送廣告，廣告程式碼只會在文章頁與首頁載入。Google 等第三方廣告供應商會使用 Cookie，依據您先前造訪本站或其他網站的紀錄放送廣告。

- Google 使用廣告 Cookie（包含 **DoubleClick** Cookie，來自 `doubleclick.net` 等網域），讓 Google 與其合作夥伴能依據您造訪本站及其他網站的紀錄，向您放送廣告。
- 第三方供應商也可能使用網站信標（web beacon）、IP 位址或其他識別碼，用來放送廣告、限制重複顯示次數、衡量成效與防止詐欺。
- 本站不會把您的登入資料、Email、學習進度或 AI 助教對話提供給廣告供應商。

- 您可以前往 [Google 廣告設定](https://adssettings.google.com/) 隨時停用個人化廣告。
- 您也可以透過 [www.aboutads.info](https://www.aboutads.info/choices/) 停用第三方供應商針對個人化廣告使用的 Cookie；歐洲讀者可使用 [www.youronlinechoices.eu](https://www.youronlinechoices.eu/)。
- 您也可以在瀏覽器設定中封鎖或刪除 Cookie，不影響閱讀文章。
- 如欲進一步了解 Google 如何使用來自合作網站的資料，請參閱 [Google 隱私權與條款](https://policies.google.com/technologies/partner-sites)。

## 6. 外部連結

本站文章包含指向論文（如 arXiv）、GitHub、YouTube、Spotify、Apple Podcasts 等外部網站的連結。這些外部網站皆有各自的隱私權政策，本站不對其內容或隱私實務負責。

文末的贊助按鈕會連到 **Buy Me a Coffee**（`buymeacoffee.com`）。贊助與付款都在該網站完成，本站不會取得您的信用卡資料；相關資料依 [Buy Me a Coffee 隱私權政策](https://www.buymeacoffee.com/privacy-policy) 處理。

## 7. 聯絡方式

若您對本隱私權政策有任何疑問，歡迎透過電子郵件聯絡作者：[hello@datasciocean.com](mailto:hello@datasciocean.com)，或參考[聯絡我們](/contact/)。

## 8. 政策更新

本站的服務有變動時會更新本政策，並公布在本頁。網站使用規範請見[使用條款](/terms/)。
