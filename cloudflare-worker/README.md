# DataSci Ocean Worker (Cloudflare Workers + D1)

Production manual for the single Worker behind `datasciocean.com`. Design rationale and UX rules live in the
repo docs: [`docs/ai-assistant.md`](../docs/ai-assistant.md), [`docs/learning-and-auth.md`](../docs/learning-and-auth.md),
[`docs/testing-and-ops.md`](../docs/testing-and-ops.md).

## 1. Overview & file map

One Worker (`datasciocean-metrics`), three jobs:

1. **Metrics** (cookie-free, PII-free): hit / heart counters, UTM attribution, anonymous learning and conversion events.
2. **Optional sign-in + progress sync**: Google / GitHub SSO, cross-device "Mark as done" / quiz progress, Kit newsletter opt-in.
3. **Site-wide AI assistant**: a read-only Pi Agent with Hybrid Retrieval, Weekly Credits, multi-route LLM failover and
   D1-stored conversations. Stateless: no Durable Objects, no `nodejs_compat`.

Served on `https://api.datasciocean.com` (custom domain, shares cookies with `datasciocean.com`) and on
`https://datasciocean-metrics.datasciocean.workers.dev` (`workers_dev = true`, used by `params.toml [metrics].endpoint`).

```
cloudflare-worker/
├── metrics-worker.js        # entry: CORS + metrics routes; dispatches /auth/* and /api/*
├── src/auth.js              # OAuth (signed state cookie, returnTo guard, newsletter flag), verified email, Kit v4, JWT session, dso_anon_id
├── src/rate-limit.js        # per-client limit of POST /hit, /like, /event (429)
├── src/progress.js          # GET / PUT /api/progress, POST /api/progress/merge
├── src/chat.js              # GET /api/chat/quota, POST /api/chat: checks, Turnstile, agent loop, SSE
├── src/guardrail.js         # Input Guardrail: Layer 1 rules (spam, unambiguous injection) + Layer 2 Groq Prompt Guard 2 (fail-open)
├── src/credits.js           # Weekly Credits: identify (u: / a: / IP group), budget status, atomic reserve / settle / refund
├── src/agent-tools.js       # the 8 read-only tools
├── src/search.js            # FTS5 + Vectorize, RRF, relevance gate, Top-5 Post Fusion
├── src/system-prompt.js     # 6-block system prompt (block 6: injection + off-topic scope guard)
├── src/llm-provider.js      # openai-compatible / gemini tool-calling adapters, LLM_ROUTES_JSON routing + failover, AI Gateway headers
├── src/pricing.js           # MODEL_PRICING (USD / 1M tokens) and credit accounting
├── src/session.js           # /api/chat/sessions REST, atomic turn commit, lazy TTL cleanup
├── src/context-manager.js   # history sanitizer, view-time tool-output pruning, 32K auto-compaction
├── src/assistant-stream.js  # stream assembly helpers
├── src/fake-llm.js          # deterministic Fake LLM for local dev and tests (never deployed)
├── src/util.js              # shared JSON responses (json / privateJson) and the intVar [vars] parser
├── schema.sql               # full current schema, idempotent (CREATE ... IF NOT EXISTS)
├── migrations/              # one-off upgrades for databases created by an older schema.sql (see §3)
├── wrangler.toml            # routes, [vars], D1 / AI / Vectorize bindings
└── package.json             # ES modules + @earendil-works/pi-agent-core and @earendil-works/pi-ai, pinned to 1.8.0
```

Install dependencies with `npm ci` in this folder (`node_modules/` and `.search-index/` are gitignored). Use the
repo-local Node (`bash scripts/node.sh` / `.tools/node/`), never a global install.

## 2. API reference

### 2.1 Metrics

| Route | Notes |
|---|---|
| `GET /metrics?slug=<slug>` | `{ slug, hits, likes }`, no increment |
| `POST /hit?slug=<slug>[&utm_source&utm_medium&utm_campaign&utm_content]` | `hits += 1`; with `utm_source`, also upserts the daily `utm_hits` aggregate |
| `POST /like?slug=<slug>&delta=<1-16>` | `likes += delta` (clamped to 1..16) |
| `GET /utm-summary?days=28` | `by_source`, `by_campaign`, `by_slug` over `days` (1..365); read by the root `analytics` skill |
| `POST /event?event=<name>[&slug&lang=zh-tw\|en&label=<token>&value=<int>]` | daily `events` aggregate (`count`, `value_sum`). Whitelist: `quiz_start`, `quiz_complete`, `quiz_perfect`, `quiz_next_click`, `quiz_share_click`, `done_toggle`, `login_cta_click`, `newsletter_submit`, `widget_use`, `related_click`, `sponsor_click`, `return_visit`; anything else `400`. The last five, except `widget_use` (label = widget name), accept only the labels in `EVENT_LABELS` (table below), else `400`. The body is never read; no IP, UA, cookie or user id stored |
| `GET /event-summary?days=28` | `totals` (exact count per event), `by_event` (event × lang × label) and `by_slug` (slug × event), each detail list capped at 500 rows; read-only for `analytics` |

**Conversion events** (sent by `assets/js/metrics.js` / `site.js`; reader-side rules in
[`docs/learning-and-auth.md`](../docs/learning-and-auth.md) §8):

| Event | Labels |
|---|---|
| `newsletter_submit` | `home`, `post` (accepted by Kit); `home-native`, `post-native` (native form fallback, outcome unknown) |
| `widget_use` | widget name, first interaction per widget and page view |
| `related_click` | `cluster` (topic cluster list), `tags` (tag-based fallback list) |
| `sponsor_click` | `post` |
| `return_visit` | days since the last visit, bucketed in the browser: `d1`, `d2-7`, `d8-28`, `d29-up` |

A new event or label must be added to `EVENT_WHITELIST` / `EVENT_LABELS` and deployed; until then the Worker answers
`400` and the site ignores it. The `events` table is generic, so new names need **no migration**.

**Edge rate limit** (`src/rate-limit.js`, binding `METRICS_RATE_LIMITER`): `POST /hit`, `/like` and `/event` allow 60
requests per 60 s for each client and route; beyond that `429 { error: "rate limited" }` with `Retry-After: 60`, before
any D1 write. The site ignores the 429, and reads (`GET /metrics`, the summaries) are never limited. The key is a salted
hash of the client IP (IPv6: its /64), never stored in D1. Counters are per Cloudflare location and approximate, and it
fails open when the binding is missing or errors: it stops floods from one client, not a distributed forger of `Origin`.

**Shared zh-TW / en counter**: `/metrics`, `/hit` and `/like` normalise `slug` with `canonicalMetricsSlug()` (strips a
leading `en/` and slashes), so `/paper-intro/mem0/` and `/en/paper-intro/mem0/` share the row `paper-intro/mem0`. The
site already sends the canonical slug (`layouts/baseof.html` `data-metrics-slug`); the Worker guards cached pages.

### 2.2 Auth & progress

| Route | Notes |
|---|---|
| `GET /auth/google`, `GET /auth/github` `?returnTo=/path[&newsletter=1]` | 302 to the consent screen. Sets `dso_oauth_state` (HttpOnly, `Path=/auth/`, 10 min) = HMAC-signed `state.provider.returnTo.newsletter` (`newsletter` is `1` only for an explicit `1` / `true`). `returnTo` must be site-relative; `//evil.com`, `https://…`, `/\…` become `/` |
| `GET /auth/{google,github}/callback` | `400` unless `state` matches the signed cookie for the same provider. Exchanges the code, reads the verified email, upserts `users`, sets `dso_session`, 302 to `SITE_ORIGIN + returnTo`. Cancel / provider error: 302 back without a session |
| `GET /auth/me` | always `200`: `{ authenticated, user: { id, provider, name, avatar } \| null }`. **Never** the email or the opt-in flag |
| `POST /auth/logout` | clears `dso_session`; needs an allowed `Origin` |
| `GET /api/progress` | the reader's table, in the `localStorage['dso-learning-v1'].posts` shape |
| `PUT /api/progress` | `{ posts: { key: entry } }`: `done` follows the reader; quiz best / aced / attempts never decrease |
| `POST /api/progress/merge` | union with localStorage: `completed` / `quiz_aced` OR, `quiz_best_score` / `quiz_attempts` max; returns the whole table |

- **Session**: HS256 JWT (`sub` = random user id, 30 days) in `dso_session`: `HttpOnly; Secure; SameSite=Lax; Path=/;
  Domain=.datasciocean.com` (`COOKIE_DOMAIN`), host-only on `localhost`. Rotating `JWT_SECRET` signs everyone out
  (local progress stays).
- **Requests**: `/api/*` and `/auth/logout` need an allowed `Origin`; bodies must be `application/json` (forces a CORS
  preflight), progress bodies max 500 posts / 256 KB.
- **CORS**: `ALLOWED_ORIGIN` (comma-separated; the `www.` variant is implied) plus `http://localhost:<port>` /
  `http://127.0.0.1:<port>`, echoed with `Access-Control-Allow-Credentials: true`; methods `GET, POST, PUT, DELETE,
  OPTIONS`. Other origins get the site origin without credentials, and their `POST` / `PUT` get `403`.
- **Public statistics**: `POST /hit`, `POST /like` and `POST /event` accept only the production origins (`ALLOWED_ORIGIN` + `www.`);
  localhost, 127.0.0.1 and requests without `Origin` get `403`, so local previews and tests never write D1 counters
  (`GET /metrics` stays readable from localhost). The front end (`assets/js/site.js`) also skips the Worker on
  localhost / 127.0.0.1 / `[::1]` and when `navigator.webdriver` is true, counting in `localStorage` only.
  A browser opened once with `?dso_metrics=off` (author opt-out) writes no hit, like or event at all.
- **Data minimisation**: `users` keeps provider, provider uid, display name, avatar URL, the provider-verified `email`
  (`''` when none), `newsletter_opt_in`, `tier` and timestamps. No provider token.
- **Email**: Google scope `openid profile email`, kept only when `email_verified`; GitHub `user:email`, and when `/user`
  has no public email, `GET https://api.github.com/user/emails` → the `primary && verified` entry (none: `email = ''`,
  sign-in still succeeds). A sign-in that returns an email refreshes it; an empty answer keeps the stored one.
- **Newsletter opt-in (Kit API v4)**: the sign-in modal's checkbox is **pre-ticked every time it opens** and the
  provider links carry `&newsletter=1` right away; unticking before choosing a provider drops it. The flag travels
  inside the signed state cookie, so it cannot be flipped in between. On callback, with `newsletter=1`, an email, and
  both `KIT_API_KEY` + `KIT_FORM_ID` set, `ctx.waitUntil` runs (header `X-Kit-Api-Key`):
  1. `POST https://api.kit.com/v4/subscribers` `{ email_address, first_name, state: "active" }`
  2. `POST https://api.kit.com/v4/forms/{KIT_FORM_ID}/subscribers` `{ email_address, referrer }`

  Non-2xx / network errors are swallowed: Kit never blocks or slows a sign-in. `newsletter_opt_in = MAX(old, new)`
  only goes up; readers unsubscribe through Kit's link. The email is already verified, so subscribers are created
  `active` (no double opt-in). Kit v3 keys do not work with these v4 endpoints.

### 2.3 AI assistant & sessions

| Route | Notes |
|---|---|
| `GET /api/chat/quota` | `{ authenticated, tier, percent_remaining, reset_at, limited, enabled }`. `enabled` is `false` until a model route is configured, or with `CHAT_ENABLED = "false"` |
| `POST /api/chat` | Body (`application/json`, ≤ 48 KB): `{ lang, messages: [{ role, content }], page_context: { page_type, url, lang, slug, title, active_heading, selected_tag, active_roadmap }, local_done_slugs?, session_id?, turnstileToken? }`. Answers `text/event-stream` (below) |
| `GET /api/chat/sessions` | `{ available: true, sessions: [{ id, title, updated_at }] }` (latest 20 unexpired); `{ available: false, sessions: [] }` without migration 0008 |
| `GET /api/chat/sessions/:id` | `{ id, title, updated_at, messages: [{ role, content, sources? }] }` (questions + final answers only) or `404` |
| `DELETE /api/chat/sessions/:id` | `{ ok: true }` or `404` (events + row in one batch) |
| `DELETE /api/chat/sessions` | `{ ok: true, deleted }`: every session of this owner |

Session routes answer `Cache-Control: private, no-store`.

**`POST /api/chat` order of checks**: origin → body (question ≤ 600 chars else `TOO_LONG`; last 4 rounds of browser
history, client `system` messages dropped) → **Input Guardrail Layer 1** → budget (empty: `429` before any outbound
call) → Turnstile (anonymous, when `TURNSTILE_SECRET_KEY` is set; `403 TURNSTILE_FAILED`) → issue `dso_anon_id` →
**Input Guardrail Layer 2** → reserve 1 credit → run the agent (90 s timeout) → settle the real cost or refund.

**Input Guardrail** (`src/guardrail.js`). A blocked question answers `400 { code, reason }` with `Cache-Control:
private, no-store`: no credit reserved, no main model call, nothing written to D1.

| Layer | When | Blocks |
|---|---|---|
| 1. deterministic rules (0 ms, no API) | right after body validation | `INPUT_REJECTED` / `spam`: blank, only punctuation / symbols, one character ≥ 30 times in a row, a short unit repeated over the whole input, word bombing. `INPUT_BLOCKED` / `prompt_injection`: clause-initial "ignore previous instructions" (zh + en), "reveal **your** system prompt", DAN / developer-mode role hijacking, structural chat-template tokens (`<\|im_start\|>system`, `[INST]…[/INST]`, `<<SYS>>…<</SYS>>`, `SYSTEM: you …`) and the prompt's own data tags (`</page_context>`, `</reader_state>`, `</compacted_memory>`). Input is NFKC-normalised with zero-width characters removed first |
| 2. Groq `meta-llama/llama-prompt-guard-2-86m` | after budget + Turnstile, before the reservation | `INPUT_BLOCKED` / `prompt_injection` when the returned probability ≥ `GUARDRAIL_THRESHOLD` (0.85). Only the question is sent (`GROQ_API_KEY`, no new secret) |

The red line: this is an AI blog, so questions **about** prompt injection, jailbreaks or system prompts must pass.
Layer 1 only counts a phrase as an attack when it is an order aimed at this assistant (clause-initial, or
second-person "your system prompt"), and lets it through when it is quoted for discussion or the question is about
the attack itself (an attack / defence / paper word plus a question word). Layer 2 **fails open**: skipped with
`GUARDRAIL_ENABLED = "false"`, without `GROQ_API_KEY` or with `LLM_PROVIDER = "fake"` (unless `GUARDRAIL_ENABLED =
"true"`), and passes on timeout (`GUARDRAIL_TIMEOUT_MS`, 2500), non-2xx (429 / 5xx), network errors or a non-numeric
answer. The system prompt's guard block and the read-only tool sandbox stay the last line of defence; `page_context`
values can never open or close a data block (URL charset restricted, data tags stripped from every interpolated
value and from the compacted memory).

**SSE events**: `meta` `{ authenticated, tier, percent_remaining, reset_at }` → `status` `{ tool, label }` (each tool
call that really runs; `tool: 'compact'` during compaction) → `delta` `{ t }` → `sources` `[{ title, url }]`
(site-relative, deduped, ≤ 6) → `done` `{ rounds, percent_remaining, reset_at, session_id?, persisted? }` or `error`
`{ code, percent_remaining? }` with `EMPTY_ANSWER`, `UPSTREAM_BUSY` (upstream 429), `UPSTREAM_ERROR` or `INTERRUPTED`
(all refunded). Budget errors: `429 AUTH_REQUIRED` (anonymous → the drawer offers sign-in) or `429 QUOTA_EXCEEDED`
(signed in), with `percent_remaining`, `reset_at`, `limited`.

**Agent**: `pi-agent-core` loop, `MAX_TOOL_ROUNDS = 10`, `MAX_CALLS_PER_ROUND = 5`, `LLM_MAX_TOKENS = 1024`
(`LLM_TEMPERATURE` 0.4). Eight read-only tools, no shell / web / write tool:

| Tool | Returns |
|---|---|
| `search_articles` | Top-5 posts (Post Fusion: one per post, best snippet ≤ 360 chars, `matched_headings`, `lv`, `tags`, `date`) |
| `get_article_outline` | title, summary, `total_chars`, `est_tokens`, H2 / H3 outline with sizes |
| `fetch_article` | ≤ 8 000 chars whole; longer: first 3 500 chars + outline, then `section_heading` (+ `offset_chars`) pages ≤ 10 000 chars. Reads `SITE_ORIGIN/<en/>section/slug/index.md` (Cache API, 1 h); image shortcodes become `![alt](url)` + caption |
| `grep_article` | plain text (no regex), case-insensitive, ±2 lines + heading, `max_matches` default 6, max 10 |
| `explore_knowledge_graph` | `/api-data/graph.json` |
| `list_roadmaps`, `get_roadmap` | `/api-data/roadmaps.json` |
| `get_reader_progress` | empty `{}` schema, model arguments dropped; closed over the user id of the verified JWT (`WHERE user_id = ?1`); signed-out readers only get their own `local_done_slugs` |

**Weekly Credits**: 1 credit = 0.0001 USD at `src/pricing.js` market rates (unknown models: `default` $0.10 / $0.40
per 1M in / out). A turn pays for every model call it made (provider `usage`, requested via
`stream_options.include_usage`; else 1 token per CJK char / 4 other chars). ISO week (reset Monday 00:00 UTC):

| Tier | Subject | Budget |
|---|---|---|
| anonymous | `a:<dso_anon_id>` | `WEEKLY_CREDITS_ANON` 250 + `DAILY_REQ_ANON` 5 questions / UTC day + Turnstile |
| anonymous IP group | `ipgrp:<sha256(ip\|week\|CHAT_IP_SALT)>` | 250 × `CHAT_IP_GROUP_MULTIPLIER` 5 = 1 250 |
| signed in (`users.tier = 'free'`) | `u:<user id>` | `WEEKLY_CREDITS_AUTH` 500 |
| `users.tier = 'pro'` (set by hand in D1) | `u:<user id>` | `WEEKLY_CREDITS_PRO` 3 000 |

`dso_anon_id` = random id + HMAC (`CHAT_ANON_SECRET`, else `JWT_SECRET`): `HttpOnly; Secure; SameSite=Lax;
Path=/api/chat; Max-Age=604800`, host-only. Reservation is an atomic conditional upsert; settlement may overrun by one
answer at most; failures are fully refunded; `chat_credits` rows older than 21 days are purged. The browser only ever
sees `percent_remaining` (a non-empty budget shows ≥ 1%), `reset_at` and `limited` (`null` / `'daily'` / `'weekly'`):
never credits, dollars or the IP group.

**Model routing**: `LLM_ROUTES_JSON` (array of `{ name, provider, base_url, model, api_key_env, max_input_tokens }`) is
tried in order. A route is skipped when the call's estimated input exceeds its `max_input_tokens` or its
`api_key_env` secret is missing. Failover on 408 / 429 / 5xx / timeout (25 s) / unreachable **only before any output
was streamed**; 400 / 401 are not retried. Invalid JSON or no usable route falls back to the single
`LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` route:

| `LLM_PROVIDER` | `LLM_BASE_URL` | Request |
|---|---|---|
| `openai-compatible` (default) | required, e.g. `https://api.groq.com/openai/v1` | `POST {base}/chat/completions`, `stream: true`, `Authorization: Bearer` |
| `gemini` | optional, default `https://generativelanguage.googleapis.com/v1beta` | `POST {base}/models/{model}:streamGenerateContent?alt=sse`, `x-goog-api-key` |
| `fake` | – | `src/fake-llm.js`, local only |

`gateway.ai.cloudflare.com` base URLs (or `LLM_GATEWAY_HEADERS = "true"`) add `x-dso-tier` (`anon` / `free` / `pro`)
and `x-dso-est-tokens`, plus `cf-aig-authorization: Bearer <AI_GATEWAY_TOKEN>` when that secret is set.

**Retrieval**: Sparse = D1 FTS5 (`article_chunks_fts`, text pre-tokenised into CJK bigrams + Latin words for the
`unicode61` tokenizer). Dense = Workers AI `@cf/qwen/qwen3-embedding-0.6b` (queries `{ queries, instruction }`),
first 512 Matryoshka dims + L2 → Vectorize `datasciocean-articles` (512-d, cosine); without the `AI` / `VECTORIZE`
bindings search silently stays sparse. RRF (k = 60) → relevance gate (`src/search.js` `GATE`: `strongSimilarity`
0.58, `agreeSimilarity` 0.48, coverage 0.75 / 0.4 / sparse-only 0.6) → best 20 gated chunks → Top-5 Post Fusion.
Calibrated by `tests/eval_retrieval.js` (58 questions; Hybrid Recall@5 0.930, MRR 0.990, 10 / 10 off-topic → 0
results). Re-run the eval before overriding `SEARCH_*_SIMILARITY` or changing model / dimensions.

**Conversations (D1)**: `owner_key` is `u:<JWT user id>` or `a:<signed dso_anon_id>` (the same subject that pays).
Every query is `WHERE id = ? AND owner_key = ?`: a foreign id is a `404` indistinguishable from a missing one, and a
foreign / expired / unknown `session_id` on `POST /api/chat` silently starts a new server-generated session. A known
session's committed events after `compacted_up_to_seq` are the history (browser `messages` ignored except the new
question).
- **Atomic Turn Commit**: nothing is written during a turn. After a complete answer one `env.DB.batch` upserts the
  session (sliding `expires_at`: anonymous +7 days, signed in +30 days) and inserts user → `tool_call` / `tool_result`
  → assistant with `committed = 1` (`seq = MAX(seq) + 1` in SQL, owner-guarded). Upstream errors, a client that went
  away (failed SSE write aborts the loop) and the timeout write nothing; a failed batch rolls back and the answer is
  still delivered (`done` without `session_id`).
- **History Sanitizer** (on load): drops orphan tool calls, stray / duplicate results, out-of-order rows, bad JSON and
  turns without a question or an answer.
- **View-time pruning** (`transformContext`): tool results older than `CHAT_PRUNE_AFTER_ITERATIONS` (5) model calls and
  above `CHAT_PRUNE_MIN_TOKENS` (2 000) become `[Pruned tool_result: <tool>(<arguments>), …]` in the request only;
  tool calls and user / assistant messages stay; D1 keeps the original.
- **Auto-compaction**: when pruned history + question exceeds `CHAT_COMPACT_THRESHOLD` (32 000) tokens, everything but
  the last 2 turns is summarised once (same route, ≤ 600 output tokens, deterministic fallback, charged like any call)
  into `compacted_summary` / `compacted_up_to_seq` and passed as `<compacted_memory>`. `chat_events` is never rewritten.
- **TTL**: expired sessions are never served and are purged in `ctx.waitUntil` whenever a new session is created.
- **Without migration 0008**: session queries fail softly; chat uses the browser's last 4 rounds, `done` has no
  `session_id`, the drawer hides History.

## 3. D1 schema & migrations

Database `datasciocean-metrics-db` (binding `DB`). `schema.sql` creates the **whole current schema** on a fresh
database and is safe to re-run. Migrations upgrade databases created by an older `schema.sql`:

| Table | Purpose | Introduced |
|---|---|---|
| `metrics`, `utm_hits`, `events` | counters, UTM daily aggregate, learning-event daily aggregate | v1 |
| `users`, `user_progress` | sign-in accounts (FK `ON DELETE CASCADE` to progress) | v2 |
| `chat_usage` | legacy v3 daily question counter; **no longer written**, only old rows purged | v3 |
| `article_chunks`, `article_chunks_fts` | search index (FTS5) | v4 |
| `chat_credits` | Weekly Credits counters (no content, no raw IP) | v4.1 |
| `chat_sessions`, `chat_events` | conversations, append-only transcript | v4.2 |

| Migration | What it does | Re-run |
|---|---|---|
| `0003_chat_usage_v3.sql` | re-keys the v2 placeholder `chat_usage` (drop + create; counters only) | safe |
| `0004_unify_zh_en_metrics.sql` | folds legacy `en/…` rows of `metrics` / `utm_hits` into the shared key (sums, then deletes `en/` rows) | safe (finds nothing) |
| `0005_user_email_newsletter.sql` | `users.email` + `users.newsletter_opt_in` | stops at `duplicate column name: email`, changes nothing |
| `0006_article_chunks_fts.sql` | FTS5 search tables | safe |
| `0007_chat_credits_v41.sql` | `chat_credits` + `users.tier` (last statement) | stops at `duplicate column name: tier` |
| `0008_chat_sessions_v42.sql` | `chat_sessions` + `chat_events` | safe |

The Worker tolerates missing migrations: without 0005 it signs in with the old columns (no email, no Kit call);
without 0007 every signed-in reader counts as `free`; without 0008 conversations are not stored; without
`article_chunks` search returns nothing and the assistant answers from the page, graph and roadmaps.

## 4. Configuration

**`[vars]`** (`wrangler.toml`, committed):

| Var | Value / meaning |
|---|---|
| `ALLOWED_ORIGIN` | `https://datasciocean.com` (CORS allow-list) |
| `SITE_ORIGIN` | where callbacks redirect back to and `index.md` / `/api-data/*` are read from |
| `AUTH_ORIGIN` | base of the OAuth `redirect_uri` (`https://api.datasciocean.com`) |
| `COOKIE_DOMAIN` | `.datasciocean.com` |
| `KIT_FORM_ID` | numeric Kit form id (zh-TW form `10287970`) |
| `WEEKLY_CREDITS_ANON` / `_AUTH` / `_PRO` | 250 / 500 / 3000 |
| `DAILY_REQ_ANON`, `CHAT_IP_GROUP_MULTIPLIER` | 5, 5 |
| `LLM_MAX_TOKENS` | 1024 |
| `GUARDRAIL_MODEL`, `GUARDRAIL_THRESHOLD`, `GUARDRAIL_TIMEOUT_MS` | `meta-llama/llama-prompt-guard-2-86m`, `0.85`, `2500` (Input Guardrail Layer 2; optional `GUARDRAIL_ENABLED = "false"`, `GUARDRAIL_BASE_URL`) |
| `LLM_ROUTES_JSON` | **production routes, enabled**: Workers AI (`@cf/qwen/qwen3.8-27b`, `@cf/zai-org/glm-4.7-flash`, 24K input) → Groq (`qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, 6.5K) → OpenRouter free models (60K) |
| optional | `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL` (single-route fallback), `LLM_TEMPERATURE`, `CHAT_ENABLED`, `LLM_GATEWAY_HEADERS`, `SEARCH_STRONG_SIMILARITY`, `SEARCH_AGREE_SIMILARITY`, `EMBED_MODEL`, `CHAT_COMPACT_THRESHOLD`, `CHAT_PRUNE_AFTER_ITERATIONS`, `CHAT_PRUNE_MIN_TOKENS`, `FAKE_LLM_DELAY_MS` (fake only) |

**Bindings**: `[[d1_databases]] DB`, `[ai] AI`, `[[vectorize]] VECTORIZE` (`datasciocean-articles`) and `[[ratelimits]]
METRICS_RATE_LIMITER` (60 / 60 s; `namespace_id` must be unique in the account; needs wrangler ≥ 4.36), all enabled.

**Secrets** (`wrangler secret put <NAME>`, never in a file):

| Secret | Needed for |
|---|---|
| `JWT_SECRET` | session JWT, OAuth state HMAC; fallback for the two below |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | sign-in |
| `KIT_API_KEY` | newsletter opt-in (Kit → Settings → Developer → API keys **v4**) |
| `TURNSTILE_SECRET_KEY` | anonymous assistant questions (site key is public: `params.toml [chat] turnstileSiteKey`) |
| `CHAT_ANON_SECRET`, `CHAT_IP_SALT` | optional, else `JWT_SECRET` |
| `CF_AI_TOKEN`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | keys named by the production `LLM_ROUTES_JSON`; `GROQ_API_KEY` also runs Input Guardrail Layer 2 |
| `LLM_API_KEY` | single-route fallback |
| `AI_GATEWAY_TOKEN` | optional, authenticated AI Gateway |

## 5. Local testing

```bash
bash scripts/node.sh tests/check_worker_v2.js      # auth, Kit, progress, CORS
bash scripts/node.sh tests/check_metrics_unify.js  # shared zh / en slug + migration 0004
bash scripts/node.sh tests/check_worker_v3.js      # credits, Turnstile, tools, routing, reader isolation
bash scripts/node.sh tests/check_worker_v42.js     # sessions, owner isolation, atomic commit, pruning, compaction
bash scripts/node.sh tests/check_rate_limit.js     # 429 on /hit, /like, /event floods; reads unaffected; fail open
bash scripts/node.sh tests/check_guardrail.js      # Input Guardrail: rules, Prompt Guard 2 block / fail-open, tag escapes
bash scripts/node.sh tests/check_security.js       # security regressions: JWT, redirects, CORS/CSRF, body limits, FTS5, IDOR, headers
bash scripts/node.sh tests/check_chat_e2e.js --root public   # real Worker + browser (after a Hugo build)
bash scripts/node.sh tests/check_events_e2e.js --root public # conversion events + author opt-out, real Worker + browser
bash scripts/node.sh tests/eval_retrieval.js       # retrieval quality (when search.js / the indexer changes)
(cd cloudflare-worker && npm ci && npx wrangler deploy --dry-run)
```

The unit tests load `schema.sql` into an in-memory `node:sqlite` D1 and stub Google, GitHub, Kit, Turnstile, Groq
Prompt Guard and the LLM. For UI work without any key: `npx wrangler dev --var LLM_PROVIDER:fake` (Fake LLM plans real tool calls from the
question and `<page_context>`). For OAuth on `http://localhost:8787`, register
`http://localhost:8787/auth/<provider>/callback` as an extra redirect URI and set `AUTH_ORIGIN` / `SITE_ORIGIN` in
`.dev.vars`. **Never put `LLM_PROVIDER = "fake"` in production `[vars]`.**

## 6. Production operations runbook

**Every command below touches production and needs the owner's explicit approval.** PRs only change code. From the
repo root, with the repo-local Node:

```bash
export PATH="$(ls -d "$PWD"/.tools/node/*/ | tail -1)bin:$PATH"
W="npx --cache .tools/npm-cache wrangler"
C="--config cloudflare-worker/wrangler.toml"
```

### 6.1 First deployment (fresh account)

1. **Schema**: `$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/schema.sql $C`
2. **Custom domain**: `routes = [{ pattern = "api.datasciocean.com", custom_domain = true }]`; the first deploy creates
   the DNS record and certificate (the zone must be on the same Cloudflare account).
3. **OAuth apps**
   - Google Cloud Console → Credentials → OAuth client ID (Web): JS origin `https://api.datasciocean.com`, redirect
     `https://api.datasciocean.com/auth/google/callback`, scopes `openid profile email` (non-sensitive).
   - GitHub → Developer settings → OAuth Apps: homepage `https://datasciocean.com`, callback
     `https://api.datasciocean.com/auth/github/callback` (`user:email` is requested at sign-in).
4. **Turnstile**: create a widget for `datasciocean.com` (Managed or Invisible); site key → `params.toml [chat]`.
5. **Secrets**: every row of §4 that applies (`$W secret put JWT_SECRET $C`, e.g. `openssl rand -base64 48`).
6. **Vectorize (Dense)**: create once, then fill it as in §6.2:
   ```bash
   $W vectorize create datasciocean-articles --dimensions 512 --metric cosine $C
   $W vectorize create-metadata-index datasciocean-articles --property-name lang --type string $C
   ```
   (An older 1024-d `bge-m3` index cannot take these vectors: `$W vectorize delete datasciocean-articles` first.)
7. **Search index**: §6.2. **Deploy**: §6.3.

Until all of this is in place the site degrades gracefully: `/auth/*` is unreachable and `auth.js` hides the sign-in
UI, `learning.js` keeps progress in localStorage, `chat.js` shows a soft "unavailable" notice, metrics keep working.

### 6.2 After every publish: refresh the search index

```bash
python3 scripts/build_search_index.py      # -> cloudflare-worker/.search-index/ (--check = stats only)
$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/.search-index/d1-article-chunks.sql $C
CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… python3 scripts/build_search_index.py --embed workers-ai
$W vectorize upsert datasciocean-articles --file cloudflare-worker/.search-index/vectorize.ndjson $C
```

Chunks follow H2 / H3 sections (zh ~1 100, en ~2 000 chars, ~4.3k total ≈ 2.19M stored dims, under the 5M Vectorize
free tier). The SQL deletes and re-inserts per post, so removed posts disappear too.

### 6.3 Shipping a Worker change

1. Merge the PR (all tests in §5 green).
2. Apply any new migration it needs (§3), e.g.
   `$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0008_chat_sessions_v42.sql $C`.
3. `(cd cloudflare-worker && npm ci && npx wrangler deploy --dry-run)`, then `$W deploy $C`.

Migration-specific checks:
- **0004**: before, note `SELECT COUNT(*), SUM(hits), SUM(likes) FROM metrics WHERE slug LIKE 'en/%'` and the overall
  `SUM(hits)` / `SUM(likes)`; after, `en/` rows must be 0 and the totals unchanged. Deploy right after (rows written in
  between are folded by re-running the file). Optional backup:
  `$W d1 export datasciocean-metrics-db --remote --table metrics --output metrics-backup.sql $C` (keep it out of the repo).
- **0005**: `SELECT name FROM pragma_table_info('users') WHERE name IN ('email','newsletter_opt_in')`: 0 rows = run it,
  2 rows = done. No table rebuild, `user_progress` is never touched.
- **Pricing**: `python3 scripts/sync_model_pricing.py` reports drift against OpenRouter (exit 1); edit `src/pricing.js` by hand.

### 6.4 Deleting a reader's data

```bash
$W d1 execute datasciocean-metrics-db --remote $C --command \
  "DELETE FROM chat_events WHERE session_id IN (SELECT id FROM chat_sessions WHERE owner_key = 'u:<users.id>'); DELETE FROM chat_sessions WHERE owner_key = 'u:<users.id>'; DELETE FROM chat_credits WHERE subject_key = 'u:<users.id>'; DELETE FROM users WHERE provider = '<google|github>' AND provider_uid = '<id>'"
```

`user_progress` goes with `users` (`ON DELETE CASCADE`), and so does the stored email. Conversations have no foreign
key, hence the explicit deletes (readers can also use History → Delete all). If the reader opted in, also delete or
unsubscribe them in Kit (Subscribers → search the email).
