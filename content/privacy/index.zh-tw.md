---
title: "隱私權政策"
date: 2026-12-03
lastmod: 2026-12-07
draft: false
description: "DataSci Ocean 的隱私權與 Cookie 使用說明，包含選用的 Google / GitHub 登入與學習進度同步、電子報訂閱（Kit）、第三方廣告（Google AdSense）與網站分析政策。"
---

本隱私權政策說明 **DataSci Ocean**（`https://datasciocean.com`）如何處理您造訪本站時的相關資訊。

## 1. 資訊收集與使用

本站為靜態技術部落格，所有文章不需登入即可完整閱讀，也不會要求您提交電話、地址或 Email 等個人資訊（唯一的例外是第 2 節「選用登入」，完全由您自行決定是否使用）。當您瀏覽文章時，系統僅會在本機瀏覽器儲存介面偏好（如深淺色主題、音效開關與文章愛心點擊狀態），並透過無 Cookie、無個人識別資訊（PII）的輕量計數端點統計文章瀏覽數、愛心數，以及匿名來源參數（UTM）彙整計數。

「標記已精讀」、文末隨堂測驗成績與學習地圖進度預設只保存在您本機瀏覽器的 localStorage（`dso-learning-v1`），不會上傳到伺服器；清除瀏覽器網站資料即可刪除。只有在您主動登入後，這些進度才會同步到雲端（見第 2 節）。為了改善學習功能，本站會匿名彙整少數互動事件的「每日次數」（例如開始測驗、完成測驗、標記已精讀、點擊分享或登入按鈕），只記錄事件名稱、文章路徑與語系，不記錄 IP、User-Agent、Cookie 或任何可識別個人的資訊。

## 2. 選用登入（Google / GitHub）與學習進度同步

您可以選擇以 Google 或 GitHub 帳號登入，讓「已精讀」與測驗成績跨裝置保存。登入完全選用，不登入不影響任何閱讀功能。

- **我們保存的欄位（最小化）**：登入服務商名稱（Google 或 GitHub）、該服務商提供的帳號識別碼、顯示名稱與頭像網址，以及登入時間。**不保存您的 Email 地址**，Google 只請求基本個人資料（`openid profile`），GitHub 不請求任何額外權限；登入取得的服務商存取權杖只在登入當下用來讀取上述欄位，不會被保存。
- **學習進度**：登入後，每篇文章的「是否已精讀、完成時間、測驗最佳分數／題數、是否全對、作答次數」會保存在本站的 Cloudflare D1 資料庫。首次登入時，這台裝置上原有的進度會與雲端進度自動合併（取聯集，不會遺失任何一邊的紀錄）。
- **Cookie**：登入後本站會設定一個 `HttpOnly`、`Secure`、`SameSite=Lax` 的工作階段 Cookie（`dso_session`，網域 `.datasciocean.com`，效期 30 天），只用來辨識您已登入，不含個人資料、也不用於廣告或追蹤；登入流程中另有一個 10 分鐘內失效的 `dso_oauth_state` Cookie 用來防範跨站請求偽造（CSRF）。登出會立即清除工作階段 Cookie。
- **不保存聊天內容**：資料庫中為未來 AI 學習助理預留的用量表只會記錄每日請求次數與字數統計，不保存任何對話內容。
- **刪除資料**：登出後本機進度仍保留在您的瀏覽器；如需刪除雲端帳號與進度，請來信（見第 6 節）告知您使用的登入方式與顯示名稱，我們會刪除對應的帳號與所有進度紀錄。
- 登入過程亦受 [Google 隱私權政策](https://policies.google.com/privacy) 或 [GitHub 隱私權聲明](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) 規範。

## 3. 電子報訂閱（Kit）

當您主動在網站填寫電子報訂閱表單並完成信箱確認（Double Opt-in）後，本站會透過第三方電子報服務 **Kit**（`kit.com`）保存您的電子郵件地址，並依您訂閱時的網站語系區分中文或英文通知。

- 您的電子郵件僅用於發送新文章、動畫影片或 Podcast 上線通知，絕不出售或提供給無關第三方。
- 每封電子報底部皆附有「一鍵退訂（Unsubscribe）」連結，您隨時可以取消訂閱。
- 相關資料處理亦受 [Kit 隱私權政策](https://kit.com/privacy) 規範。

## 4. Cookie 與 Google AdSense 廣告

本站使用 **Google AdSense** 顯示廣告。Google 等第三方廣告供應商會使用 Cookie，依據您先前造訪本站或其他網站的紀錄放送個人化廣告。

- 您可以前往 [Google 廣告設定](https://adssettings.google.com/) 隨時停用個人化廣告。
- 您也可以透過 [www.aboutads.info](https://www.aboutads.info/choices/) 停用第三方供應商針對個人化廣告使用的 Cookie。
- 如欲進一步了解 Google 如何使用來自合作網站的資料，請參閱 [Google 隱私權與條款](https://policies.google.com/technologies/partner-sites)。

## 5. 外部連結

本站文章包含指向論文（如 arXiv）、GitHub、YouTube、Spotify、Apple Podcasts 等外部網站的連結。這些外部網站皆有各自的隱私權政策，本站不對其內容或隱私實務負責。

## 6. 聯絡方式

若您對本隱私權政策有任何疑問，歡迎透過電子郵件聯絡作者：`l066858998@gmail.com`。
