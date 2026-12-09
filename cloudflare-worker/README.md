# DataSci Ocean Worker (Cloudflare Workers + D1)

One Worker, three jobs:

1. **v1 metrics** (cookie-free, PII-free): hit / heart counters, UTM attribution and anonymous learning events.
2. **v2 optional sign-in + progress sync**: Google / GitHub SSO and cross-device "Mark as done" / quiz progress.
3. **v3 article AI assistant**: an LLM proxy that answers questions about the current post, with a Turnstile-guarded
   anonymous free trial, a larger daily quota for signed-in readers, and no stored chat content.
   (v4 / v4.1 grew it into the site-wide Pi Agent with Weekly Credits; **v4.2 stores conversations in D1**, see
   [v4.2](#v42-d1-conversations-pruning-and-auto-compaction).)

```
cloudflare-worker/
├── metrics-worker.js   # entry: CORS + v1 routes, dispatches /auth/* and /api/*
├── src/auth.js         # OAuth (state cookie, returnTo guard, newsletter flag), verified email, Kit opt-in, JWT session, /auth/me, /auth/logout
├── src/progress.js     # GET / PUT /api/progress, POST /api/progress/merge (union merge)
├── src/chat.js         # GET /api/chat/quota, POST /api/chat (quota, Turnstile, article context, SSE)
├── src/llm-provider.js # streamCompletion(): openai-compatible + gemini SSE adapters
├── src/session.js      # v4.2: /api/chat/sessions REST, atomic turn commit, TTL cleanup (D1 chat_sessions / chat_events)
├── src/context-manager.js # v4.2: history sanitizer, view-time tool-output pruning, 32K auto-compaction
├── schema.sql          # idempotent (CREATE ... IF NOT EXISTS), safe to re-run
├── migrations/0003_chat_usage_v3.sql  # one-off: re-key the v2 placeholder chat_usage table
├── migrations/0004_unify_zh_en_metrics.sql  # one-off: fold legacy "en/..." metrics / utm_hits rows into the shared key
├── migrations/0005_user_email_newsletter.sql  # one-off: users.email + users.newsletter_opt_in
├── migrations/0006_article_chunks_fts.sql    # v4: FTS5 search index tables
├── migrations/0007_chat_credits_v41.sql      # v4.1: chat_credits + users.tier
├── migrations/0008_chat_sessions_v42.sql     # v4.2: chat_sessions + append-only chat_events (idempotent)
├── wrangler.toml
└── package.json        # only marks the folder as ES modules (no dependencies)
```

Unit tests (D1 mocked with an in-memory `node:sqlite` that loads `schema.sql`; OAuth, LLM and Turnstile stubbed):
`bash scripts/node.sh tests/check_worker_v2.js`, `bash scripts/node.sh tests/check_worker_v3.js` and
`bash scripts/node.sh tests/check_metrics_unify.js` (shared zh-TW / en slug + migration 0004) and
`bash scripts/node.sh tests/check_worker_v42.js` (v4.2 sessions, isolation, atomic commit, pruning, compaction).

## v1 endpoints (unchanged)

- `GET /metrics?slug=<slug>`: read current `{ slug, hits, likes }` without incrementing.
- `GET /utm-summary?days=28`: aggregated UTM referral breakdown (`by_source`, `by_campaign`, `by_slug`) over the last `days` (`1..365`, default `28`). Used read-only by the root `analytics` skill.
- `POST /hit?slug=<slug>[&utm_source=...&utm_medium=...&utm_campaign=...&utm_content=...]`: atomically increment `hits` by 1; when `utm_source` is present, also upsert the daily aggregate in `utm_hits`.
- `POST /like?slug=<slug>&delta=<1-16>`: atomically increment `likes` by `delta` (clamped to `1..16`).
- **Shared zh-TW / en counter**: `/metrics`, `/hit` and `/like` normalize `slug` with `canonicalMetricsSlug()` (strips
  leading `en/` prefixes and slashes), so `/paper-intro/mem0/` and `/en/paper-intro/mem0/` read and write the same row
  `paper-intro/mem0` (the `utm_hits` row of a `/hit` too). The site already sends the canonical slug
  (`layouts/baseof.html` `data-metrics-slug`); the Worker-side normalization guards old cached pages and other callers.
- `POST /event?event=<name>[&slug=<slug>&lang=zh-tw|en&label=<token>&value=<int>]`: count one anonymous learning interaction into the daily `events` aggregate (`count` + `value_sum`). Only whitelisted names are accepted (`quiz_start`, `quiz_complete`, `quiz_perfect`, `quiz_next_click`, `quiz_share_click`, `done_toggle`, `login_cta_click`); anything else returns `400`. No IP, User-Agent, cookie or user id is stored.
- `GET /event-summary?days=28`: aggregated learning events (`by_event`, `by_slug`), read-only for the root `analytics` skill.

## v2 endpoints (sign-in + progress)

| Route | Notes |
|---|---|
| `GET /auth/google`, `GET /auth/github` `?returnTo=/path[&newsletter=1]` | 302 to the consent screen. Sets `dso_oauth_state` (HttpOnly, `Path=/auth/`, 10 min), an HMAC-signed `state.provider.returnTo.newsletter` (`newsletter` is `1` only for an explicit `newsletter=1` / `true`, else `0`). `returnTo` must be a site-relative path; anything else (`//evil.com`, `https://…`, `/\…`) becomes `/`. |
| `GET /auth/google/callback`, `GET /auth/github/callback` | Rejects with `400` unless the `state` query matches the signed cookie for the same provider. Exchanges the code, reads the verified email, upserts `users`, sets `dso_session` and 302s to `SITE_ORIGIN + returnTo`. If the signed state says `newsletter=1`, an email was found and `KIT_API_KEY` + `KIT_FORM_ID` are set, subscribes the email to Kit in the background (`ctx.waitUntil`; see below). Cancel / provider error: 302 back without a session. |
| `GET /auth/me` | `{ authenticated, user: { id, provider, name, avatar } \| null }`, always `200`. |
| `POST /auth/logout` | Clears `dso_session`. Requires an allowed `Origin`. |
| `GET /api/progress` | Full progress table of the signed-in reader, in the `localStorage['dso-learning-v1'].posts` shape. |
| `PUT /api/progress` | `{ posts: { key: entry } }`, upserts the given posts: `done` follows the reader, quiz best / aced / attempts never decrease. |
| `POST /api/progress/merge` | `{ posts }` from localStorage; per post `completed = local \|\| remote`, `quiz_best_score = max`, `quiz_aced = local \|\| remote`, `quiz_attempts = max`; writes the union and returns the whole table. |

- Session: HS256 JWT (`sub` = random user id, 30 days) in `dso_session`: `HttpOnly; Secure; SameSite=Lax; Path=/; Domain=.datasciocean.com` (`COOKIE_DOMAIN`), host-only on `localhost`.
- `/api/*` and `/auth/logout` need an allowed `Origin` and the session cookie; bodies must be `application/json` (forces a CORS preflight), max 500 posts / 256 KB.
- CORS: `ALLOWED_ORIGIN` (comma-separated; the `www.` variant of an apex origin is implied) plus `http://localhost:<port>` / `http://127.0.0.1:<port>`. Allowed origins are echoed with `Access-Control-Allow-Credentials: true`; any other origin gets the site origin without credentials, and its `POST` / `PUT` get `403`.
- Data minimisation: `users` keeps provider, provider user id, display name, avatar URL, the provider-verified `email` (`''` when none) and `newsletter_opt_in`, plus timestamps. No provider token. `/auth/me` never returns the email or the opt-in flag.

### Email + newsletter opt-in (v2.1)

- **Scopes**: Google `openid profile email` (the email is kept only when `email_verified` is true); GitHub `user:email`.
  GitHub's `/user` returns the email only when the reader made it public; otherwise the Worker calls
  `GET https://api.github.com/user/emails` and keeps the entry with `primary && verified`. No such entry: `email = ''`,
  sign-in still succeeds.
- **Upsert**: `email` is refreshed on every sign-in that returns one (an empty answer keeps the stored address);
  `newsletter_opt_in = MAX(old, new)`: it only goes up. Unticking the box later never unsubscribes anyone; readers
  unsubscribe through Kit's link in every email.
- **Opt-in UI**: the sign-in modal's newsletter checkbox is unticked every time it opens; only a ticked box adds
  `&newsletter=1` to `/auth/<provider>?returnTo=…`. The flag travels inside the HMAC-signed `dso_oauth_state`
  cookie, so it cannot be flipped between the consent screen and the callback.
- **Kit API v4** (used here; key from Kit → Settings → Developer → API keys **v4**, header `X-Kit-Api-Key`):
  1. `POST https://api.kit.com/v4/subscribers` `{ email_address, first_name, state: "active" }`: creates or updates the subscriber.
  2. `POST https://api.kit.com/v4/forms/{KIT_FORM_ID}/subscribers` `{ email_address, referrer }`: adds them to the form
     (the form's tags / sequences / automations apply).
  Both run inside `ctx.waitUntil()` after the redirect response is built. Any non-2xx answer or network error is
  swallowed (the job resolves `false`): Kit can never block or slow down a sign-in. The address is already verified
  by Google / GitHub, so the subscriber is created `active` and no double opt-in email is intended; check once with a
  test account on the live form before launch (form-level incentive emails depend on the Kit form settings).
- **Kit API v3** (legacy, not implemented): `POST https://api.convertkit.com/v3/forms/{form_id}/subscribe` with
  `{ api_key, email, first_name }` would subscribe in one call and send the form's double opt-in email. Only switch to
  it if a v4 key is unavailable; v3 keys are not accepted by the v4 endpoints and vice versa.
- **Config**: `KIT_API_KEY` is a secret (`wrangler secret put KIT_API_KEY`), `KIT_FORM_ID` a numeric `[vars]`
  entry (the id in the form's URL, e.g. `https://app.kit.com/forms/designers/8123456/edit`). Either missing: no Kit call.

## v3 endpoints (article AI assistant)

> Quota and SSE budget fields below are the v3 / v4 design; **v4.1 replaced them with Weekly Credits** (see
> [v4.1](#v41-weekly-credits-8-tools-qwen3-retrieval-routing)). The `chat_usage` table is no longer written.

| Route | Notes |
|---|---|
| `GET /api/chat/quota` | `{ authenticated, limit, used, remaining, enabled }` for today (UTC). `enabled` is `false` until `LLM_MODEL` + `LLM_API_KEY` are set (or when `CHAT_ENABLED = "false"`). |
| `POST /api/chat` | Body `{ slug: '<section>/<slug>', lang: 'zh-tw' \| 'en', messages: [{ role, content }], related: [{ title, url }], turnstileToken }`, `application/json`, max 32 KB. Answers `text/event-stream`: `event: meta` `{ limit, used, remaining, authenticated }`, then `event: delta` `{ t }` chunks, then `event: done` (or `event: error` `{ code }`). |

- **Quota (plan A)**, one D1 row per subject per UTC day in `chat_usage` (`subject_key`, `day`, `requests`):
  - signed in (valid `dso_session`): `u:<user id>`, `DAILY_QUOTA_AUTH` (default `10`), then `429 { code: 'QUOTA_EXCEEDED' }`;
  - anonymous: `ip:<sha256(ip | day | CHAT_IP_SALT)>` (the raw IP is never stored), `DAILY_QUOTA_ANON` (default `2`), then `429 { code: 'AUTH_REQUIRED', remaining: 0, limit }`; the page then shows the sign-in card.
  - The quota is taken atomically (`INSERT ... ON CONFLICT DO UPDATE ... WHERE requests < limit RETURNING`). A question that never reaches the model (provider down, empty answer) is refunded. Rows older than 7 days are purged.
- **Turnstile**: when `TURNSTILE_SECRET_KEY` is set, anonymous questions need a valid token (`403 { code: 'TURNSTILE_FAILED' }`). Signed-in readers skip it. Without the secret only the IP quota applies.
- **Order of checks**: origin, body (`TOO_LONG` over 600 characters), quota (exhausted readers get `429` before any outbound call), Turnstile, article (`404 ARTICLE_NOT_FOUND`), take quota, call the model (`502` / `503 UPSTREAM_ERROR`, refunded).
- **Context**: `SITE_ORIGIN/<en/>section/slug/index.md` (the Hugo `MarkDown` output), cached for 1 hour with the Cache API and cut at 16 000 characters; the same-cluster posts sent by the page (site-relative URLs only, max 8) become the only links the model may suggest. At most the last 4 rounds of history are forwarded; client `system` messages are dropped.
- **Privacy**: questions and answers are never written to D1 or logged.

### LLM provider (free tiers)

`src/llm-provider.js` exposes `streamCompletion({ systemPrompt, messages, env })` and switches on `LLM_PROVIDER`:

| `LLM_PROVIDER` | `LLM_BASE_URL` | Request |
|---|---|---|
| `gemini` | optional, default `https://generativelanguage.googleapis.com/v1beta` | `POST {base}/models/{LLM_MODEL}:streamGenerateContent?alt=sse`, key in `x-goog-api-key` |
| `openai-compatible` (default) | required, e.g. `https://api.groq.com/openai/v1`, `https://openrouter.ai/api/v1`, `https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1` | `POST {base}/chat/completions` with `stream: true`, `Authorization: Bearer` |

`LLM_MODEL` is any model the chosen free tier offers. Optional tuning vars: `LLM_MAX_TOKENS` (default `900`), `LLM_TEMPERATURE` (default `0.4`). Check the provider's free-tier data-use terms (some use prompts to improve their models); the privacy page tells readers not to type personal data.

## v4: site-wide AI assistant (Pi Agent + Hybrid Retrieval)

v4 keeps the v3 routes, quota, Turnstile and refund rules, and turns the answer into a small read-only agent loop
(`@earendil-works/pi-agent-core` + `pi-ai` 1.8.0, `npm ci` in `cloudflare-worker/`). It is still a stateless Worker:
no Durable Objects, no `nodejs_compat`, and nothing about the conversation is stored server-side.

| Route | Notes |
|---|---|
| `POST /api/chat` | Body `{ lang, messages: [{ role, content }], page_context: { page_type, url, lang, slug, title, active_heading, selected_tag, active_roadmap }, local_done_slugs?, turnstileToken }` (max 48 KB; the v3 `{ slug, related }` body still works and becomes a `post` page_context). SSE: `meta` `{ limit, used, remaining, authenticated }` → `status` `{ tool, label }` (once per tool call that really runs) → `delta` `{ t }` → `sources` `[{ title, url }]` (site-relative, deduped, max 6) → `done` `{ rounds }`, or `error` `{ code }` (`EMPTY_ANSWER`, `UPSTREAM_BUSY`, `UPSTREAM_ERROR`; the question is refunded). |

- **Files**: `src/chat.js` (routes, quota, agent loop, SSE), `src/agent-tools.js` (the 6 tools), `src/search.js`
  (FTS5 + Vectorize + RRF), `src/system-prompt.js` (6 blocks: role, honesty, page context, reader state, tools,
  guard), `src/llm-provider.js` (`createProviderStreamFn`: gemini / openai-compatible tool calling), `src/fake-llm.js`,
  `src/assistant-stream.js`.
- **Read-only tools** (v4.1: eight, see below): `search_articles`, `fetch_article` (the post's `index.md`, optional section), `explore_knowledge_graph` (`/api-data/graph.json`), `list_roadmaps`, `get_roadmap`
  (`/api-data/roadmaps.json`), `get_reader_progress`. There is no shell, web or write tool: the model is told it has
  no internet access and answers that it cannot look things up.
- **Budget** (v4.1: 10 rounds × 5 calls): at most 3 tool rounds and 4 calls per round (`beforeToolCall` blocks the rest, `finishTurn` ends the
  loop); if the budget runs out before any text, a fixed fallback answer is sent.
- **Isolation between readers** (`tests/check_worker_v3.js` checks each one):
  1. `get_reader_progress` has an empty `{}` schema and drops whatever arguments the model sends;
  2. it is created per request, closed over the user id from the verified `dso_session` JWT, never from the body;
  3. its single SQL query binds that id (`WHERE user_id = ?1`);
  4. signed-out readers only get back the `local_done_slugs` their own browser sent.
- **Fake LLM** (`LLM_PROVIDER = "fake"`, local only): a deterministic model that plans real tool calls from the
  question and `<page_context>`, then streams an answer built from the tool results. Used by the tests and for UI
  work without an API key: `wrangler dev --var LLM_PROVIDER:fake` (optional `FAKE_LLM_DELAY_MS`, max 200). Never
  deploy with it.

### Search index (Sparse FTS5 + optional Dense Vectorize)

```bash
bash scripts/hugo.sh --gc --minify -d public          # not needed by the indexer, which reads content/ directly
python3 scripts/build_search_index.py                 # -> cloudflare-worker/.search-index/ (gitignored)
python3 scripts/build_search_index.py --check         # stats only
```

Output: `chunks.jsonl`, `d1-article-chunks.sql` (delete + insert per post, removes deleted posts), `vectorize-texts.jsonl`,
`manifest.json`. Chunks follow the H2 / H3 sections (zh about 1 100, en about 2 000 characters), about 4.3k in total,
which keeps the Dense index under the Vectorize free tier (about 2.19M stored dimensions at 512-d, limit 5M).

- **Sparse** (always on): D1 table `article_chunks` + FTS5 `article_chunks_fts` (migration `0006`, also in
  `schema.sql`). Text is pre-tokenized (CJK bigrams + Latin words) so the `unicode61` tokenizer works for Chinese.
- **Dense** (optional): Workers AI `@cf/qwen/qwen3-embedding-0.6b` (v4.1; was `bge-m3`), first 512 MRL dimensions + L2 normalisation, + Vectorize. Without the `AI` / `VECTORIZE` bindings
  `hybridSearch` quietly stays sparse-only.
- **Hybrid**: Reciprocal Rank Fusion (k = 60), then a relevance gate so off-topic questions return nothing
  (coverage of query terms for Sparse, cosine similarity for Dense). The similarity thresholds can be tuned with
  `SEARCH_STRONG_SIMILARITY` (default `0.6`) and `SEARCH_AGREE_SIMILARITY` (default `0.45`) in `[vars]`.
- **Eval** (v4.1: 58 questions on Qwen3, see below): `bash scripts/node.sh tests/eval_retrieval.js` (30 zh / en questions, Recall@5 and MRR for Sparse vs
  Dense vs Hybrid, negatives must return nothing; `--diag` per question). Locally Dense uses
  `Xenova/multilingual-e5-small` (transformers.js in `.tools/embed`) as a stand-in for `bge-m3`, with its own
  gate. **Recalibrate `SEARCH_*_SIMILARITY` on real `bge-m3` scores before relying on Dense in production.**

### Going live with v4 (user approval required)

```bash
# 1. FTS5 tables + data (the SQL file is regenerated after every publish)
$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0006_article_chunks_fts.sql --config cloudflare-worker/wrangler.toml
python3 scripts/build_search_index.py
$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/.search-index/d1-article-chunks.sql --config cloudflare-worker/wrangler.toml
# 2. optional Dense half: create the index, embed with Workers AI, insert, then uncomment [ai] + [[vectorize]] in wrangler.toml
$W vectorize create datasciocean-articles --dimensions 512 --metric cosine --config cloudflare-worker/wrangler.toml
$W vectorize create-metadata-index datasciocean-articles --property-name lang --type string --config cloudflare-worker/wrangler.toml
CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… python3 scripts/build_search_index.py --embed workers-ai
$W vectorize insert datasciocean-articles --file cloudflare-worker/.search-index/vectorize.ndjson --config cloudflare-worker/wrangler.toml
# 3. bundle check, then deploy
(cd cloudflare-worker && npm ci && npx wrangler deploy --dry-run)
$W deploy --config cloudflare-worker/wrangler.toml
```

The site keeps working before any of this: without `article_chunks` the search tool returns nothing and the assistant
answers from the page, graph and roadmaps; without the Worker the drawer shows its soft offline notice.

## v4.1: Weekly Credits, 8 tools, Qwen3 retrieval, routing

v4.1 keeps every v4 route and the stateless design (no Durable Objects). (Conversations are stored from v4.2 on,
see below.)

### Weekly Credits (replaces the daily question quota)

- **Unit**: 1 credit = 0.0001 USD of model usage at the paid-equivalent market rate in `src/pricing.js`
  (`MODEL_PRICING`, USD per 1M input / output tokens, normalised model ids; unknown models use `default`
  $0.10 / $0.40). A turn is charged the sum of every model call in it: the provider's reported `usage` when present
  (`stream_options.include_usage` is requested), else an estimate (1 token per CJK character, 1 per 4 other
  characters). Review the table with `python3 scripts/sync_model_pricing.py` (OpenRouter public list, report only).
- **Budgets per ISO week** (`YYYY-Www`, reset Monday 00:00 UTC), `[vars]`:

  | Tier | Subject | Budget | Extra |
  |---|---|---|---|
  | anonymous | `a:<dso_anon_id>` | `WEEKLY_CREDITS_ANON` = 250 | `DAILY_REQ_ANON` = 5 questions per UTC day, Turnstile |
  | anonymous IP group | `ipgrp:<sha256(ip \| week \| CHAT_IP_SALT)>` | 250 × `CHAT_IP_GROUP_MULTIPLIER` (5) = 1 250 | caps cookie clearing / many browsers behind one IP |
  | signed in (`users.tier = 'free'`) | `u:<user id>` | `WEEKLY_CREDITS_AUTH` = 500 | |
  | `users.tier = 'pro'` | `u:<user id>` | `WEEKLY_CREDITS_PRO` = 3 000 | set by hand in D1 for now |

- **`dso_anon_id`**: random id + HMAC (`CHAT_ANON_SECRET`, else `JWT_SECRET`), `HttpOnly; Secure; SameSite=Lax;
  Path=/api/chat; Max-Age=604800`, host-only (`api.datasciocean.com`). Issued on the first answered question; a
  forged or missing cookie falls back to a fresh id, and the IP group still bounds the total.
- **Accounting** (`chat_credits`: `subject_key`, `period`, `credits_used`, `requests`, `updated_at`): 1 credit is
  reserved atomically before the model runs (conditional upsert, `429` if the budget is gone), the real cost is
  settled when the answer ends (it may run past the budget by one answer, never more), and failures (no answer,
  provider down) are fully refunded. Rows older than 21 days are purged.
- **What the browser sees**: only `percent_remaining` (0–100, a non-empty budget shows at least 1%), `reset_at` and
  `limited` (`null` / `'daily'` / `'weekly'`) — never credits, dollars or the IP group. `GET /api/chat/quota` →
  `{ authenticated, tier, percent_remaining, reset_at, limited, enabled }`; SSE `meta` / `done` / `error` carry
  `percent_remaining`; `429` is `AUTH_REQUIRED` (anonymous) or `QUOTA_EXCEEDED` (signed in) with the same fields.
- **Order of checks** in `POST /api/chat`: origin, body, budget (no outbound call when it is empty), Turnstile,
  issue `dso_anon_id`, reserve, run, settle / refund.

### Agent: 8 read-only tools, 10 rounds

`MAX_TOOL_ROUNDS = 10`, `MAX_CALLS_PER_ROUND = 5`, `LLM_MAX_TOKENS = 1024`; the system prompt asks for 1–3 rounds on
ordinary questions and to converge from round 8, and says the model cannot see image pixels (only alt text and
captions).

| Tool | Returns |
|---|---|
| `search_articles` | Top-5 posts (Post Fusion: each post once, its best snippet ≤ 360 chars, other `matched_headings`, `lv`, `tags`, `date`) |
| `get_article_outline` | title, summary, `total_chars`, `est_tokens`, H2 / H3 outline with sizes |
| `fetch_article` | posts ≤ 8 000 chars whole; longer posts: first 3 500 chars + outline + hint; `section_heading` (+ `offset_chars`) pages a section 10 000 chars at a time (`next_offset_chars`). Image shortcodes become `![alt](site url)` + caption |
| `grep_article` | plain-text (no regex), case-insensitive hits with ±2 lines and their heading, `max_matches` ≤ 10 |
| `explore_knowledge_graph`, `list_roadmaps`, `get_roadmap`, `get_reader_progress` | unchanged from v4 (isolation rules unchanged) |

### Retrieval: Qwen3-Embedding 512-d

`@cf/qwen/qwen3-embedding-0.6b` for both sides: documents as `{ documents: [...] }` (≤ 32 per call), queries as
`{ queries: [q], instruction }`; both truncated to the first 512 dimensions (Matryoshka) and L2-normalised, so the
Vectorize index is `--dimensions 512 --metric cosine` (about 2.19M stored dimensions for 4 274 chunks).
Recalibrated gate (`src/search.js` `GATE`, overridable in `[vars]`): `strongSimilarity` **0.58**
(`SEARCH_STRONG_SIMILARITY`), `agreeSimilarity` **0.48** (`SEARCH_AGREE_SIMILARITY`); coverage thresholds unchanged
(0.75 / 0.4 / sparse-only 0.6). Post-level Fusion now reads the best 20 gated chunks (`FUSION_CHUNKS`; 12 left too
few distinct posts and Hybrid fell below Dense).

| Mode (58 questions, local Qwen3-Embedding-0.6B 512d) | Recall@5 | MRR | Hit@5 | off-topic → 0 results |
|---|---|---|---|---|
| Sparse (FTS5) | 0.804 | 0.908 | 0.938 | 9 / 10 |
| Dense | 0.909 | 0.969 | 1.000 | 10 / 10 |
| **Hybrid (RRF 60)** | **0.930** | **0.990** | **1.000** | **10 / 10** |

Off-topic questions peak at cosine 0.506 (0.417 when both lists agree) and answerable ones bottom out at 0.618;
every check passes for `strongSimilarity` 0.52–0.64 and any `agreeSimilarity` in 0.42–0.52, so the defaults sit in
the middle. Sparse-only (no Vectorize binding) lets one off-topic question through at coverage 0.60; raising
`sparseOnlyCoverage` to 0.62 blocks it but drops Sparse Recall@5 to 0.760, so it stays at 0.6 for now.
Calibrate again with `--gate '{"strongSimilarity":0.6}'` / `--fusion-chunks N` (chunk vectors are cached, a run
takes about 8 s).
`tests/eval_retrieval.js` (58 questions: 20 proper nouns, 20 concepts, 8 practice, 10 off-topic) runs the real
`onnx-community/Qwen3-Embedding-0.6B-ONNX` (q8, last-token pooling, same instruction, 512-d MRL + L2) locally;
targets Recall@5 ≥ 0.80, MRR ≥ 0.75, 10 / 10 off-topic questions return nothing. `--model e5` keeps the old stand-in.

### Model routing (`LLM_ROUTES_JSON`, optional)

A JSON array tried in order, e.g.
`[{"name":"groq","provider":"openai-compatible","base_url":"https://api.groq.com/openai/v1","model":"openai/gpt-oss-120b","api_key_env":"GROQ_API_KEY","max_input_tokens":6500},{"name":"gateway","provider":"openai-compatible","base_url":"https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat","model":"workers-ai/@cf/qwen/qwen3.8-27b","api_key_env":"LLM_API_KEY"}]`.

- A route is skipped when the estimated input of that call exceeds its `max_input_tokens` (the agent's own prompt is
  about 2.2K tokens; long fetched sections push later rounds past Groq's free-tier limit).
- A route whose `api_key_env` secret is missing is ignored; invalid JSON falls back to the single
  `LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL` route.
- Failover to the next route on 408 / 429 / 5xx / unreachable, **only before any output was streamed**; 401 / 400 are
  not retried. All routes down → `UPSTREAM_ERROR`, fully refunded.
- **AI Gateway**: URLs on `gateway.ai.cloudflare.com` (or `LLM_GATEWAY_HEADERS = "true"`) get `x-dso-tier`
  (`anon` / `free` / `pro`) and `x-dso-est-tokens`, plus `cf-aig-authorization: Bearer <AI_GATEWAY_TOKEN>` when that
  secret is set, so Gateway rules / logs can tell tiers apart.

### Going live with v4.1 (user approval required for every step)

```bash
# 1. D1: chat_credits + users.tier (re-running stops at the ALTER with "duplicate column name: tier" and changes nothing)
$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0007_chat_credits_v41.sql --config cloudflare-worker/wrangler.toml
# 2. secrets (optional ones fall back as noted)
$W secret put CHAT_ANON_SECRET --config cloudflare-worker/wrangler.toml   # optional, else JWT_SECRET
$W secret put CHAT_IP_SALT --config cloudflare-worker/wrangler.toml       # optional, else JWT_SECRET
$W secret put AI_GATEWAY_TOKEN --config cloudflare-worker/wrangler.toml   # only for an authenticated AI Gateway
$W secret put GROQ_API_KEY --config cloudflare-worker/wrangler.toml       # only if a route names it
# 3. Dense (optional): a 512-d index. If a 1024-d bge-m3 index was created earlier it cannot take these vectors:
#    `$W vectorize delete datasciocean-articles` first, then create it again at 512 dimensions
$W vectorize create datasciocean-articles --dimensions 512 --metric cosine --config cloudflare-worker/wrangler.toml
$W vectorize create-metadata-index datasciocean-articles --property-name lang --type string --config cloudflare-worker/wrangler.toml
CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… python3 scripts/build_search_index.py --embed workers-ai
$W vectorize insert datasciocean-articles --file cloudflare-worker/.search-index/vectorize.ndjson --config cloudflare-worker/wrangler.toml
# 4. bundle check, then deploy (the Worker tolerates a D1 without users.tier: everyone signed in counts as free)
(cd cloudflare-worker && npm ci && npx wrangler deploy --dry-run)
$W deploy --config cloudflare-worker/wrangler.toml
```

## v4.2: D1 conversations, pruning and auto-compaction

Still no Durable Objects: each request loads its conversation from D1, runs the same pi-agent-core loop and appends
the finished turn. Files: `src/session.js` (REST + commit + cleanup), `src/context-manager.js` (sanitizer, pruning,
compaction), wired in `src/chat.js`; schema `migrations/0008_chat_sessions_v42.sql` (also in `schema.sql`).

- **Tables**: `chat_sessions` (`id`, `owner_key`, `title`, `lang`, `compacted_up_to_seq`, `compacted_summary`,
  `created_at`, `updated_at`, `expires_at`) and append-only `chat_events` (`session_id`, `seq`, `turn_id`, `role` =
  `user` / `tool_call` / `tool_result` / `assistant`, `payload_json`, `est_tokens`, `committed`, `created_at`;
  PK `(session_id, seq)`).
- **Owner**: `u:<user id>` from the verified `dso_session` JWT, else `a:<dso_anon_id>` from the signed cookie (the
  same subject that pays the Weekly Credits). Every query is `WHERE id = ? AND owner_key = ?`: another reader's id
  answers `404` exactly like a missing one, and posting it as `session_id` silently starts a fresh session.
- **REST** (`Cache-Control: private, no-store`; CORS now allows `DELETE`):

  | Route | Answer |
  |---|---|
  | `GET /api/chat/sessions` | `{ available: true, sessions: [{ id, title, updated_at }] }` (latest 20 unexpired); `{ available: false, sessions: [] }` without migration 0008 |
  | `GET /api/chat/sessions/:id` | `{ id, title, updated_at, messages: [{ role, content, sources? }] }` (user questions + final answers only; no tool traffic) or `404` |
  | `DELETE /api/chat/sessions/:id` | `{ ok: true }` or `404` (events + session row in one batch) |
  | `DELETE /api/chat/sessions` | `{ ok: true, deleted }`: every session of this owner |

- **`POST /api/chat`** takes an optional `session_id`. Known (same owner, not expired): its committed events after
  `compacted_up_to_seq` become the history (browser-sent `messages` are ignored except the new question).
  Unknown / expired / foreign / missing: a new server-generated id, and the browser's last 4 rounds are the history
  as in v4.1. `done` gains `{ session_id, persisted: true }` once the turn is stored.
- **Atomic Turn Commit**: nothing is written while the turn runs. After a complete answer, one `env.DB.batch`
  upserts the session (sliding `expires_at`) and inserts user → every `tool_call` / `tool_result` → assistant with
  `committed = 1`; `seq` is `MAX(seq) + 1` inside each statement and inserts are guarded by the owner. Upstream
  errors, the client going away (a failed SSE write aborts the loop) and the 90 s timeout (`error` `INTERRUPTED`)
  write nothing; a failing batch rolls back and the answer is still delivered (`done` without `session_id`).
- **History Sanitizer** (on load): a turn must read user → (tool_call → one result per call id)* → assistant. Orphan
  tool calls, stray / duplicate results, out-of-order rows, bad JSON and turns without a question or an answer are
  dropped, so providers never see an unmatched tool call.
- **View-time Tool Output Pruning** (`transformContext`, before every model call): a tool result produced more than
  `CHAT_PRUNE_AFTER_ITERATIONS` (5) model calls ago and above `CHAT_PRUNE_MIN_TOKENS` (2 000) is replaced, in the
  request only, by `[Pruned tool_result: <tool>(<arguments>), ~N tokens, K model calls ago. Call <tool> again ...]`.
  Tool calls (name + arguments) and all user / assistant messages stay, so "what did you just do?" still works; D1
  keeps the full output.
- **32K Auto-Compaction**: at turn start, if the pruned history + question is estimated above
  `CHAT_COMPACT_THRESHOLD` (32 000) tokens, every turn but the last 2 is summarised once (same route,
  `LLM_MAX_TOKENS` 600; a deterministic summary if the model fails; SSE `status` `{ tool: 'compact' }`), stored in
  `compacted_summary` / `compacted_up_to_seq` and given to the model as `<compacted_memory>` in the system prompt.
  `chat_events` is never rewritten; the display API still shows every message. The summary call is charged like any
  other model call.
- **TTL**: `expires_at` = last committed turn + 7 days (anonymous) / + 30 days (signed in); expired sessions are
  never served and are purged (events + rows) in `ctx.waitUntil` whenever a new session is created.
- **Without migration 0008** every session query fails softly: chat works as in v4.1, `done` has no `session_id`,
  the drawer hides its History button.

### Going live with v4.2 (user approval required for every step)

```bash
# 1. D1 (idempotent, safe to re-run; apply BEFORE or AFTER the deploy: the Worker degrades without it)
$W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0008_chat_sessions_v42.sql --config cloudflare-worker/wrangler.toml
# 2. bundle check, then deploy
(cd cloudflare-worker && npm ci && npx wrangler deploy --dry-run)
$W deploy --config cloudflare-worker/wrangler.toml
```

## Going live (user approval required for every step below)

Run from the repo root with the repo-local Node (never install globally):

```bash
export PATH="$PWD/.tools/node/node-v22.23.5-darwin-arm64/bin:$PATH"
W="npx --cache .tools/npm-cache wrangler"
```

1. **Apply the schema** (adds `users`, `user_progress`, `chat_usage`; existing tables untouched). A fresh database
   gets the `users.email` / `newsletter_opt_in` columns straight from `schema.sql`:
   ```bash
   $W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/schema.sql --config cloudflare-worker/wrangler.toml
   ```
   If the v2 schema was already applied, the old placeholder `chat_usage` (keyed by `user_id`, never written) must be
   re-keyed once before v3 goes live (it only holds daily counters, nothing is lost):
   ```bash
   $W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0003_chat_usage_v3.sql --config cloudflare-worker/wrangler.toml
   ```
   **Shared zh-TW / en counters (migration 0004)**: fold the legacy `en/<section>/<slug>` rows of `metrics` and
   `utm_hits` into the language-neutral row (hits / likes summed; the canonical row is created if missing; the `en/`
   rows are deleted). Safe to re-run: a second run finds no `en/` rows. Deploy the Worker (step 5) right after, so
   no new `en/` rows appear in between (rows written in that window are folded by simply re-running the file).
   ```bash
   # before: note the totals and the en/ rows
   $W d1 execute datasciocean-metrics-db --remote --config cloudflare-worker/wrangler.toml \
     --command "SELECT COUNT(*) AS en_rows, SUM(hits) AS en_hits, SUM(likes) AS en_likes FROM metrics WHERE slug LIKE 'en/%'"
   $W d1 execute datasciocean-metrics-db --remote --config cloudflare-worker/wrangler.toml \
     --command "SELECT SUM(hits) AS hits, SUM(likes) AS likes FROM metrics"
   # migrate
   $W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0004_unify_zh_en_metrics.sql --config cloudflare-worker/wrangler.toml
   # after: en_rows must be 0 and SUM(hits) / SUM(likes) must equal the "before" totals
   ```
   **Email + newsletter columns (migration 0005)**: a database whose `users` table came from the earlier v2 schema
   needs the two new columns once. Check first (0 rows = run it, 2 rows = already done):
   ```bash
   $W d1 execute datasciocean-metrics-db --remote --config cloudflare-worker/wrangler.toml \
     --command "SELECT name FROM pragma_table_info('users') WHERE name IN ('email','newsletter_opt_in')"
   $W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/migrations/0005_user_email_newsletter.sql --config cloudflare-worker/wrangler.toml
   ```
   SQLite has no `ADD COLUMN IF NOT EXISTS`: a second run stops at `duplicate column name: email` and changes nothing.
   No table rebuild, so `user_progress` (ON DELETE CASCADE) is never touched. Until 0005 runs, a Worker that already
   has this code keeps signing readers in with the old columns (no email stored, no Kit call).

   Optionally take a backup first: `$W d1 export datasciocean-metrics-db --remote --table metrics --output metrics-backup.sql --config cloudflare-worker/wrangler.toml` (keep the file out of the repo).
2. **Custom domain `api.datasciocean.com`**: `wrangler.toml` declares `routes = [{ pattern = "api.datasciocean.com", custom_domain = true }]`. The first deploy creates the DNS record and certificate (the `datasciocean.com` zone must be on the same Cloudflare account). `workers_dev = true` keeps `https://datasciocean-metrics.datasciocean.workers.dev` alive for the v1 metrics calls.
3. **OAuth apps**
   - Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application)
     - Authorized JavaScript origin: `https://api.datasciocean.com`
     - Authorized redirect URI: `https://api.datasciocean.com/auth/google/callback`
     - Consent screen scopes: `openid`, `profile`, `email` (non-sensitive scopes, no verification review needed).
   - GitHub → Settings → Developer settings → OAuth Apps → New
     - Homepage URL: `https://datasciocean.com`
     - Authorization callback URL: `https://api.datasciocean.com/auth/github/callback`
     - The Worker requests the `user:email` scope at sign-in time (OAuth Apps need no extra setting).
   - For local testing (`wrangler dev` on `http://localhost:8787`), register `http://localhost:8787/auth/<provider>/callback` as an extra redirect URI and set `AUTH_ORIGIN` / `SITE_ORIGIN` in `.dev.vars`.
4. **Secrets** (prompted interactively, never written to a file in this repo):
   ```bash
   $W secret put JWT_SECRET           --config cloudflare-worker/wrangler.toml   # e.g. openssl rand -base64 48
   $W secret put GOOGLE_CLIENT_ID     --config cloudflare-worker/wrangler.toml
   $W secret put GOOGLE_CLIENT_SECRET --config cloudflare-worker/wrangler.toml
   $W secret put GITHUB_CLIENT_ID     --config cloudflare-worker/wrangler.toml
   $W secret put GITHUB_CLIENT_SECRET --config cloudflare-worker/wrangler.toml
   ```
   Rotating `JWT_SECRET` signs everyone out (their local progress stays).

   Newsletter opt-in (Kit API v4; optional, without it the opt-in is only recorded in `users.newsletter_opt_in`):
   ```bash
   $W secret put KIT_API_KEY          --config cloudflare-worker/wrangler.toml   # Kit -> Settings -> Developer -> v4 API key
   ```
   and set `KIT_FORM_ID = "<numeric form id>"` under `[vars]`.

   v3 AI assistant:
   ```bash
   $W secret put LLM_API_KEY          --config cloudflare-worker/wrangler.toml   # key of the free-tier LLM provider
   $W secret put TURNSTILE_SECRET_KEY --config cloudflare-worker/wrangler.toml   # Cloudflare dashboard -> Turnstile -> widget
   $W secret put CHAT_IP_SALT         --config cloudflare-worker/wrangler.toml   # optional, e.g. openssl rand -base64 32 (falls back to JWT_SECRET)
   ```
   Then set `LLM_PROVIDER`, `LLM_MODEL` (and `LLM_BASE_URL` for openai-compatible) under `[vars]`, and adjust
   `DAILY_QUOTA_ANON` / `DAILY_QUOTA_AUTH` if needed. Create the Turnstile widget for `datasciocean.com` (mode
   "Managed" or "Invisible") and put its **site key** (public) in `config/_default/params.toml` `[chat] turnstileSiteKey`.
5. **Deploy**:
   ```bash
   $W deploy --config cloudflare-worker/wrangler.toml
   ```

`[vars]` in `wrangler.toml`: `ALLOWED_ORIGIN`, `SITE_ORIGIN` (where callbacks redirect back to and where `index.md` is read from), `AUTH_ORIGIN` (base of the OAuth `redirect_uri`), `COOKIE_DOMAIN`, `KIT_FORM_ID`, `WEEKLY_CREDITS_ANON`, `WEEKLY_CREDITS_AUTH`, `WEEKLY_CREDITS_PRO`, `DAILY_REQ_ANON`, `CHAT_IP_GROUP_MULTIPLIER`, `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL` (optional `CHAT_ENABLED`, `LLM_MAX_TOKENS`, `LLM_TEMPERATURE`, `LLM_ROUTES_JSON`, `LLM_GATEWAY_HEADERS`, `SEARCH_STRONG_SIMILARITY`, `SEARCH_AGREE_SIMILARITY`).

Until the schema, secrets and deploy are in place the site degrades gracefully: `/auth/*` answers `503` or is unreachable, `auth.js` hides the sign-in UI, `learning.js` keeps progress in localStorage only, `chat.js` shows a soft "assistant unavailable / coming soon" notice in the drawer, and every v1 route keeps working.

## Deleting a reader's data

```bash
$W d1 execute datasciocean-metrics-db --remote --config cloudflare-worker/wrangler.toml \
  --command "DELETE FROM users WHERE provider = '<google|github>' AND provider_uid = '<id>'"
```

`user_progress` rows are removed by `ON DELETE CASCADE` (D1 enforces foreign keys); the row's `email` goes with it. If the
reader had opted in, also delete the subscriber in Kit (Subscribers → search the email → Delete / Unsubscribe). `chat_usage` only holds daily counters (`u:<id>` / hashed IP) and purges itself after 7 days; to drop a reader's counters right away:
`--command "DELETE FROM chat_usage WHERE subject_key = 'u:<users.id>'"`.

v4.2 conversations are not linked by a foreign key; delete them with the reader (readers can also do it themselves
under History → Delete all):
`--command "DELETE FROM chat_events WHERE session_id IN (SELECT id FROM chat_sessions WHERE owner_key = 'u:<users.id>'); DELETE FROM chat_sessions WHERE owner_key = 'u:<users.id>'"`.
