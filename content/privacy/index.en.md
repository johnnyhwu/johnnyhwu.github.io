---
title: "Privacy Policy"
date: 2026-12-03
lastmod: 2026-12-09
draft: false
description: "Privacy and Cookie policy for DataSci Ocean, including optional Google / GitHub sign-in and progress sync, the AI assistant, Kit newsletter subscriptions and Google AdSense disclosures."
---

This Privacy Policy explains how **DataSci Ocean** (`https://datasciocean.com`) handles information when you visit this site.

## 1. Information We Collect

DataSci Ocean is a static technical blog. Every post is fully readable without an account, and we never ask for your phone number, postal address or email address (the only exception is the optional sign-in in Section 2, which is entirely your choice). Local browser storage (`localStorage`) is used only to remember your interface preferences such as light/dark theme, sound toggle, and article likes, alongside a cookie-free, PII-free counter for aggregate article views, likes, and anonymous referral parameter (UTM) counts.

By default, your "Mark as done" status, end-of-article quiz results and learning roadmap progress are stored only in your browser's localStorage (`dso-learning-v1`) and are not uploaded; clearing this site's browser data deletes them. They are synced to the cloud only after you choose to sign in (see Section 2). The sign-in invitation shown after your first "Mark as done" appears only once; that it was shown is remembered only in this browser (`dso_login_nudge_seen`) and never uploaded. To improve the learning features, the site also keeps anonymous daily counts of a few interactions (such as starting or finishing a quiz, marking a post as done, or clicking a share or sign-in button). Only the event name, article path and language are recorded, never your IP address, User-Agent, cookies or anything that identifies you.

## 2. Optional Sign-in (Google / GitHub) and Progress Sync

You can choose to sign in with Google or GitHub so your "Mark as done" marks and quiz scores follow you across devices. Signing in is entirely optional; nothing on the site requires it.

- **What we store (the minimum):** the sign-in provider (Google or GitHub), the account identifier that provider gives us, your display name and avatar URL, **the email address verified by that provider**, whether you ticked the newsletter box, and when you last signed in. Google is asked for the basic profile and email (`openid profile email`; only an address Google marks as verified is kept). GitHub is asked for `user:email`, which we use only to read your public email or, failing that, the one address on your account that is both primary and verified. The provider access token is used once during sign-in to read those fields and is never stored.
- **What the email is for:** it identifies your account and, **only if you tick the box**, subscribes you to the newsletter. It is never shown on the site or returned to the browser (the sign-in status API returns only your name and avatar), and it is never sold or shared with advertisers.
- **Newsletter is an explicit opt-in:** the "Also subscribe to the DataSci Ocean newsletter" checkbox in the sign-in dialog is **unticked by default**. Only if you tick it and finish signing in does the site send your email and first name to the newsletter service Kit to subscribe you (see Section 4); otherwise nothing is sent and you get no newsletter. Signing in later without the tick does not cancel an existing subscription; use the one-click unsubscribe link in any email instead. If Kit is unreachable the subscription is simply skipped and your sign-in is unaffected.
- **Learning progress:** once signed in, each post's done status and completion time, best quiz score and question count, whether you aced it, and the number of attempts are stored in this site's Cloudflare D1 database. On your first sign-in, progress already saved on that device is merged with your cloud progress (a union, so nothing from either side is lost).
- **Cookies:** signing in sets one `HttpOnly`, `Secure`, `SameSite=Lax` session cookie (`dso_session`, domain `.datasciocean.com`, valid for 30 days). It only tells the site you are signed in, contains no personal details and is never used for advertising or tracking. During sign-in a second cookie, `dso_oauth_state`, protects against cross-site request forgery (CSRF) and expires within 10 minutes. Signing out clears the session cookie immediately.
- **No chat content:** when you use the AI assistant while signed in, the database only records how much of this week's allowance you used and how many questions you asked, never what was said (see Section 3).
- **Deleting your data:** signing out keeps the progress in your browser. To delete your cloud account, email address and progress, email us (Section 7) with the sign-in method and display name you used, and we will delete the account (including the email) and all of its progress records.
- The sign-in itself is also governed by the [Google Privacy Policy](https://policies.google.com/privacy) or the [GitHub General Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

## 3. AI Assistant

The "Ask AI" button on every page lets you ask about the page you are on, the posts on this site, the learning roadmaps and the knowledge graph. It is optional; not using it changes nothing about reading the site.

- **Conversations are not stored on the server:** your questions and the AI's answers only pass through this site's Cloudflare Worker and are not written to the database or to logs. So that the conversation follows you from page to page, the last 20 messages are kept **in your own browser** only (localStorage `dso-chat-v1`); "New chat" or clearing your browser data deletes them.
- **Page information sent with a question:** the current page's address and title, the section you are reading, and the selected tag or roadmap; when you are not signed in, also the list of posts you marked as done on this device, so the assistant can suggest what to read next. This is used for that answer only and never stored.
- **Only a weekly count:** to prevent abuse, the site keeps only this week's usage (credits converted from model usage) and question count in Cloudflare D1, and the page only shows the percentage left. Signed-in readers are counted by their account id; anonymous visitors by an anonymous cookie used only by the AI assistant, `dso_anon_id` (a random id plus a signature, HttpOnly, sent only to `api.datasciocean.com/api/chat`, expires after 7 days, contains no personal data and is not used for ads or tracking), and the total for one network is capped with an irreversible SHA-256 hash of "IP address + week + secret". **The raw IP address is never stored**, and the hash changes every week. The counters are deleted after 21 days.
- **Human check:** anonymous questions may be checked with [Cloudflare Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/) to keep bots out; it does not set tracking cookies.
- **AI model provider:** to produce an answer, your question, the last few turns of the conversation and the public text of the article (plus the public post excerpts the assistant finds on this site) are sent to the large language model API provider configured by the site (for example the Google Gemini API or another OpenAI-compatible service). If semantic search is enabled, your question is also turned into a vector by Cloudflare Workers AI to search this site's posts (not stored). The assistant has no web access and only uses this site's public content. The provider handles that data under its own terms, and free tiers may use it to improve their services, so **please do not include personal or sensitive information in your questions**.
- AI answers can be wrong; the article itself is the reference.

## 4. Newsletter Subscriptions (Kit)

If you choose to subscribe via the newsletter form and confirm your address (double opt-in), your email address is stored and processed by **Kit** (`kit.com`) under the language list matching the site version you subscribed from (`zh-TW` or `en`). If you tick "Also subscribe to the DataSci Ocean newsletter" in the sign-in dialog, the site sends the email address your sign-in provider has already verified, together with your first name, to Kit right after you sign in (normally without a separate confirmation email, since Google / GitHub already verified the address).

- Your email is used solely to notify you about new articles, videos, or podcast episodes. We never sell or rent your email address.
- Every email includes a one-click unsubscribe link so you can opt out at any time.
- For more details on how Kit processes subscriber data, see the [Kit Privacy Policy](https://kit.com/privacy).

## 5. Cookies & Google AdSense

This site uses **Google AdSense** to serve advertisements. Third-party vendors, including Google, use cookies to serve ads based on a user's prior visits to this site or other websites.

- You may opt out of personalized advertising at any time via [Google Ads Settings](https://adssettings.google.com/).
- You may also opt out of third-party vendor cookies for personalized advertising at [www.aboutads.info](https://www.aboutads.info/choices/).
- For more details on how Google uses information from partner sites, see [Google Privacy & Terms](https://policies.google.com/technologies/partner-sites).

## 6. External Links

Articles on this site link to external resources such as arXiv, GitHub, YouTube, Spotify, and Apple Podcasts. We are not responsible for the privacy practices of those external sites.

## 7. Contact

If you have questions about this Privacy Policy, please contact `l066858998@gmail.com`.
