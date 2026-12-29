---
title: "Privacy Policy"
date: 2026-12-03
lastmod: 2026-12-26
draft: false
description: "Privacy and Cookie policy for DataSci Ocean, including optional Google / GitHub sign-in and progress sync, the AI assistant, Kit newsletter subscriptions and Google AdSense disclosures."
---

This Privacy Policy explains how **DataSci Ocean** (`https://datasciocean.com`) handles information when you visit this site.

## 1. Information We Collect

DataSci Ocean is a static technical blog. Every post is fully readable without an account, and we never ask for your phone number, postal address or email address (the only exception is the optional sign-in in Section 2, which is entirely your choice). Local browser storage (`localStorage`) is used only to remember your interface preferences such as light/dark theme, sound toggle, and article likes, alongside a cookie-free, PII-free counter for aggregate article views, likes, and anonymous referral parameter (UTM) counts.

By default, your "Mark as done" status, end-of-article quiz results and learning roadmap progress are stored only in your browser's localStorage (`dso-learning-v1`) and are not uploaded; clearing this site's browser data deletes them. They are synced to the cloud only after you choose to sign in (see Section 2). On some posts, the quiz remembers which questions you missed so it can remind you to review them; those question ids stay in this browser (`dso-quiz-review-v1`) and are never uploaded, even when you sign in. The sign-in invitation shown after your first "Mark as done" appears only once; that it was shown is remembered only in this browser (`dso_login_nudge_seen`) and never uploaded. To improve the site, we also keep anonymous daily counts of a few interactions (such as starting or finishing a quiz, marking a post as done, clicking a share or sign-in button, submitting the newsletter form, using an interactive widget, or clicking a related post or the sponsor button). Only the event name, article path, language and a short category label (such as the button position, widget name or quiz score) are recorded, never your IP address, User-Agent, cookies, email address or anything that identifies you. To prevent abuse, Cloudflare briefly counts how many views, likes and events are sent per minute under an irreversible hash of the IP address; neither the IP address nor the hash is stored in our database.

To learn whether readers come back, your browser remembers the date of your last visit in localStorage (`dso_last_visit`). The date itself is never uploaded; when you return on a later day, only a rough interval is sent (1 day, 2–7 days, 8–28 days, or 29 days and more). If you prefer not to be counted in any of these statistics (including views and likes), open [`/en/?dso_metrics=off`](/en/?dso_metrics=off). The setting is stored only in that browser (`dso_metrics_off`); open `/en/?dso_metrics=on` to undo it.

**Hosting and static assets:** this site is hosted on GitHub Pages, fonts come from Google Fonts, and some articles with flowcharts load a drawing library from jsDelivr. When your browser connects to these services they receive ordinary connection data such as your IP address and User-Agent, handled under the privacy policies of [GitHub](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement), [Google](https://policies.google.com/privacy) and [jsDelivr](https://www.jsdelivr.com/terms/privacy-policy-jsdelivr-net). The backend for counters, sign-in and the AI assistant runs on [Cloudflare](https://www.cloudflare.com/privacypolicy/) Workers with a D1 database.

## 2. Optional Sign-in (Google / GitHub) and Progress Sync

You can choose to sign in with Google or GitHub so your "Mark as done" marks and quiz scores follow you across devices. Signing in is entirely optional; nothing on the site requires it.

- **What we store (the minimum):** the sign-in provider (Google or GitHub), the account identifier that provider gives us, your display name and avatar URL, **the email address verified by that provider**, whether you ticked the newsletter box, and when you last signed in. Google is asked for the basic profile and email (`openid profile email`; only an address Google marks as verified is kept). GitHub is asked for `user:email`, which we use only to read your public email or, failing that, the one address on your account that is both primary and verified. The provider access token is used once during sign-in to read those fields and is never stored.
- **What the email is for:** it identifies your account and, **only if the box stays ticked**, subscribes you to the newsletter. It is never shown on the site or returned to the browser (the sign-in status API returns only your name and avatar), and it is never sold or shared with advertisers.
- **You can untick the newsletter box:** the "Also subscribe to the DataSci Ocean newsletter" checkbox in the sign-in dialog is **pre-checked by default and can be unticked before signing in**. Only if it is still ticked when you finish signing in does the site send your email and first name to the newsletter service Kit to subscribe you (see Section 4); if you untick it, nothing is sent and you get no newsletter. Signing in later without the tick does not cancel an existing subscription; use the one-click unsubscribe link in any email instead. If Kit is unreachable the subscription is simply skipped and your sign-in is unaffected.
- **Learning progress:** once signed in, each post's done status and completion time, best quiz score and question count, whether you aced it, and the number of attempts are stored in this site's Cloudflare D1 database. On your first sign-in, progress already saved on that device is merged with your cloud progress (a union, so nothing from either side is lost).
- **Cookies:** signing in sets one `HttpOnly`, `Secure`, `SameSite=Lax` session cookie (`dso_session`, domain `.datasciocean.com`, valid for 30 days). It only tells the site you are signed in, contains no personal details and is never used for advertising or tracking. During sign-in a second cookie, `dso_oauth_state`, protects against cross-site request forgery (CSRF) and expires within 10 minutes. Signing out clears the session cookie immediately.
- **AI assistant conversations:** when you use the AI assistant while signed in, your conversations are stored in Cloudflare D1 under your account, deleted automatically 30 days after your last message, and you can delete them at any time with one click (see Section 3).
- **Deleting your data:** signing out keeps the progress in your browser. To delete your cloud account, email address and progress, email us (Section 7) with the sign-in method and display name you used, and we will delete the account (including the email) and all of its progress records.
- The sign-in itself is also governed by the [Google Privacy Policy](https://policies.google.com/privacy) or the [GitHub General Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

## 3. AI Assistant

The "Ask AI" button on every page lets you ask about the page you are on, the posts on this site, the learning roadmaps and the knowledge graph. It is optional; not using it changes nothing about reading the site.

- **Conversations are stored in Cloudflare D1 (continuous conversations and cross-device memory):** so that the assistant remembers what you already asked and which posts it read, and so that you can return to earlier conversations under "History", each conversation is stored in this site's Cloudflare D1 database: your questions, the AI's answers and the site links it cited, the names and arguments of the site tools the assistant called and the **public post text** those tools read, plus a title (your first question) and timestamps. A turn is written only **after the answer finished**; a question whose answer was interrupted (tab closed, connection lost, provider error) is not stored. When a conversation gets long, an AI-written summary of its earlier part is stored as well; the original records are never rewritten.
  - **Ownership and access:** signed-in readers' conversations belong to their account id; anonymous visitors' conversations belong to the anonymous cookie `dso_anon_id` described below. Every read and every delete checks that verified identity, so knowing a conversation id is not enough to read or delete someone else's conversation. Conversations started while signed out are not merged into your account when you sign in.
  - **Retention:** conversations of anonymous visitors are deleted **7 days after the last message**, those of signed-in readers **30 days after the last message** (expired conversations are never served again and are purged from the database by a later cleanup).
  - **One-click deletion:** under "History" in the assistant you can delete a single conversation, or use "Delete all" to delete every conversation of yours; deletion removes all of that conversation's content from the database immediately.
  - **Not used for training, not logged:** stored conversations are only used to continue your own conversation. They are never used to train any model, written to server logs, or shared with advertisers.
  - Your browser also keeps the last 20 messages and the current conversation id in localStorage (`dso-chat-v1`) so the conversation follows you from page to page; "New chat" or clearing your browser data removes that local copy (use the delete buttons above for the server copy).
- **Page information sent with a question:** the current page's address and title, the section you are reading, and the selected tag or roadmap; when you are not signed in, also the list of posts you marked as done on this device, so the assistant can suggest what to read next. This information itself is not stored; only what the assistant actually used for an answer becomes part of the stored conversation above (for example the section it read, or the list of finished posts when it looked up your progress).
- **Weekly usage count:** to prevent abuse, the site also keeps this week's usage (credits converted from model usage) and question count in Cloudflare D1, and the page only shows the percentage left. Signed-in readers are counted by their account id; anonymous visitors by an anonymous cookie used only by the AI assistant, `dso_anon_id` (a random id plus a signature, HttpOnly, sent only to `api.datasciocean.com/api/chat`, expires after 7 days, contains no personal data and is not used for ads or tracking; it also identifies your anonymous conversations), and the total for one network is capped with an irreversible SHA-256 hash of "IP address + week + secret". **The raw IP address is never stored**, and the hash changes every week. The counters are deleted after 21 days.
- **Human check:** anonymous questions may be checked with [Cloudflare Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/) to keep bots out; it does not set tracking cookies.
- **AI model provider:** to produce an answer, your question, the earlier part of this conversation (or its summary) and the public text of the article (plus the public post excerpts the assistant finds on this site) are sent to the large language model API provider configured by the site (currently Cloudflare Workers AI, Groq and OpenRouter; OpenRouter passes the request on to the provider that runs the model). If semantic search is enabled, your question is also turned into a vector by Cloudflare Workers AI to search this site's posts (not stored). To prevent abuse, the question itself (and nothing else) is also checked first by Groq's Prompt Guard safety classifier for prompt-injection attempts (not stored). The assistant has no web access and only uses this site's public content. The provider handles that data under its own terms, and free tiers may use it to improve their services, so **please do not include personal or sensitive information in your questions**.
- AI answers can be wrong; the article itself is the reference.

## 4. Newsletter Subscriptions (Kit)

If you choose to subscribe via the newsletter form and confirm your address (double opt-in), your email address is stored and processed by **Kit** (`kit.com`) under the language list matching the site version you subscribed from (`zh-TW` or `en`). If you leave "Also subscribe to the DataSci Ocean newsletter" ticked in the sign-in dialog, the site sends the email address your sign-in provider has already verified, together with your first name, to Kit right after you sign in (normally without a separate confirmation email, since Google / GitHub already verified the address).

- Your email is used solely to notify you about new articles, videos, or podcast episodes. We never sell or rent your email address.
- Every email includes a one-click unsubscribe link so you can opt out at any time.
- For more details on how Kit processes subscriber data, see the [Kit Privacy Policy](https://kit.com/privacy).

## 5. Cookies & Google AdSense

This site uses **Google AdSense** to serve advertisements. The ad code loads only on article pages and the home page. Third-party vendors, including Google, use cookies to serve ads based on a user's prior visits to this site or other websites.

- Google's use of advertising cookies (including the **DoubleClick** cookie, set from domains such as `doubleclick.net`) enables it and its partners to serve ads to you based on your visits to this site and other sites on the Internet.
- Third-party vendors may also use web beacons, IP addresses or other identifiers to deliver ads, limit how often you see them, measure performance and prevent fraud.
- We never give advertising vendors your sign-in details, email address, learning progress or AI assistant conversations.

- You may opt out of personalized advertising at any time via [Google Ads Settings](https://adssettings.google.com/).
- You may also opt out of third-party vendor cookies for personalized advertising at [www.aboutads.info](https://www.aboutads.info/choices/). Readers in Europe can use [www.youronlinechoices.eu](https://www.youronlinechoices.eu/).
- You can also block or delete cookies in your browser settings; articles stay readable.
- For more details on how Google uses information from partner sites, see [Google Privacy & Terms](https://policies.google.com/technologies/partner-sites).

## 6. External Links

Articles on this site link to external resources such as arXiv, GitHub, YouTube, Spotify, and Apple Podcasts. We are not responsible for the privacy practices of those external sites.

The support button at the end of articles links to **Buy Me a Coffee** (`buymeacoffee.com`). Any payment happens on that site and we never receive your card details; the data is handled under the [Buy Me a Coffee Privacy Policy](https://www.buymeacoffee.com/privacy-policy).

## 7. Contact

If you have questions about this Privacy Policy, please contact [hello@datasciocean.com](mailto:hello@datasciocean.com) or see the [Contact](/en/contact/) page.

## 8. Changes to This Policy

We update this policy when the services on this site change and publish the current version on this page. The rules for using the site are in the [Terms of Use](/en/terms/).
