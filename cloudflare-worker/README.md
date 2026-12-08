# DataSci Ocean Worker (Cloudflare Workers + D1)

One Worker, three jobs:

1. **v1 metrics** (cookie-free, PII-free): hit / heart counters, UTM attribution and anonymous learning events.
2. **v2 optional sign-in + progress sync**: Google / GitHub SSO and cross-device "Mark as done" / quiz progress.
3. **v3 article AI assistant**: an LLM proxy that answers questions about the current post, with a Turnstile-guarded
   anonymous free trial, a larger daily quota for signed-in readers, and no stored chat content.

```
cloudflare-worker/
├── metrics-worker.js   # entry: CORS + v1 routes, dispatches /auth/* and /api/*
├── src/auth.js         # OAuth (state cookie, returnTo guard, newsletter flag), verified email, Kit opt-in, JWT session, /auth/me, /auth/logout
├── src/progress.js     # GET / PUT /api/progress, POST /api/progress/merge (union merge)
├── src/chat.js         # GET /api/chat/quota, POST /api/chat (quota, Turnstile, article context, SSE)
├── src/llm-provider.js # streamCompletion(): openai-compatible + gemini SSE adapters
├── schema.sql          # idempotent (CREATE ... IF NOT EXISTS), safe to re-run
├── migrations/0003_chat_usage_v3.sql  # one-off: re-key the v2 placeholder chat_usage table
├── migrations/0004_unify_zh_en_metrics.sql  # one-off: fold legacy "en/..." metrics / utm_hits rows into the shared key
├── migrations/0005_user_email_newsletter.sql  # one-off: users.email + users.newsletter_opt_in
├── wrangler.toml
└── package.json        # only marks the folder as ES modules (no dependencies)
```

Unit tests (D1 mocked with an in-memory `node:sqlite` that loads `schema.sql`; OAuth, LLM and Turnstile stubbed):
`bash scripts/node.sh tests/check_worker_v2.js`, `bash scripts/node.sh tests/check_worker_v3.js` and
`bash scripts/node.sh tests/check_metrics_unify.js` (shared zh-TW / en slug + migration 0004).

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
- **Six read-only tools**: `search_articles`, `fetch_article` (the post's `index.md`, optional section, max 12 000
  characters), `explore_knowledge_graph` (`/api-data/graph.json`), `list_roadmaps`, `get_roadmap`
  (`/api-data/roadmaps.json`), `get_reader_progress`. There is no shell, web or write tool: the model is told it has
  no internet access and answers that it cannot look things up.
- **Budget**: at most 3 tool rounds and 4 calls per round (`beforeToolCall` blocks the rest, `finishTurn` ends the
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
which keeps the Dense index under the Vectorize free tier (5M stored dimensions with 1024-d `bge-m3`).

- **Sparse** (always on): D1 table `article_chunks` + FTS5 `article_chunks_fts` (migration `0006`, also in
  `schema.sql`). Text is pre-tokenized (CJK bigrams + Latin words) so the `unicode61` tokenizer works for Chinese.
- **Dense** (optional): Workers AI `@cf/baai/bge-m3` + Vectorize. Without the `AI` / `VECTORIZE` bindings
  `hybridSearch` quietly stays sparse-only.
- **Hybrid**: Reciprocal Rank Fusion (k = 60), then a relevance gate so off-topic questions return nothing
  (coverage of query terms for Sparse, cosine similarity for Dense). The similarity thresholds can be tuned with
  `SEARCH_STRONG_SIMILARITY` (default `0.6`) and `SEARCH_AGREE_SIMILARITY` (default `0.45`) in `[vars]`.
- **Eval**: `bash scripts/node.sh tests/eval_retrieval.js` (30 zh / en questions, Recall@5 and MRR for Sparse vs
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
$W vectorize create datasciocean-articles --dimensions 1024 --metric cosine --config cloudflare-worker/wrangler.toml
$W vectorize create-metadata-index datasciocean-articles --property-name lang --type string --config cloudflare-worker/wrangler.toml
CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… python3 scripts/build_search_index.py --embed workers-ai
$W vectorize insert datasciocean-articles --file cloudflare-worker/.search-index/vectorize.ndjson --config cloudflare-worker/wrangler.toml
# 3. bundle check, then deploy
(cd cloudflare-worker && npm ci && npx wrangler deploy --dry-run)
$W deploy --config cloudflare-worker/wrangler.toml
```

The site keeps working before any of this: without `article_chunks` the search tool returns nothing and the assistant
answers from the page, graph and roadmaps; without the Worker the drawer shows its soft offline notice.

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

`[vars]` in `wrangler.toml`: `ALLOWED_ORIGIN`, `SITE_ORIGIN` (where callbacks redirect back to and where `index.md` is read from), `AUTH_ORIGIN` (base of the OAuth `redirect_uri`), `COOKIE_DOMAIN`, `KIT_FORM_ID`, `DAILY_QUOTA_ANON`, `DAILY_QUOTA_AUTH`, `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL` (optional `CHAT_ENABLED`, `LLM_MAX_TOKENS`, `LLM_TEMPERATURE`, `SEARCH_STRONG_SIMILARITY`, `SEARCH_AGREE_SIMILARITY`).

Until the schema, secrets and deploy are in place the site degrades gracefully: `/auth/*` answers `503` or is unreachable, `auth.js` hides the sign-in UI, `learning.js` keeps progress in localStorage only, `chat.js` shows a soft "assistant unavailable / coming soon" notice in the drawer, and every v1 route keeps working.

## Deleting a reader's data

```bash
$W d1 execute datasciocean-metrics-db --remote --config cloudflare-worker/wrangler.toml \
  --command "DELETE FROM users WHERE provider = '<google|github>' AND provider_uid = '<id>'"
```

`user_progress` rows are removed by `ON DELETE CASCADE` (D1 enforces foreign keys); the row's `email` goes with it. If the
reader had opted in, also delete the subscriber in Kit (Subscribers → search the email → Delete / Unsubscribe). `chat_usage` only holds daily counters (`u:<id>` / hashed IP) and purges itself after 7 days; to drop a reader's counters right away:
`--command "DELETE FROM chat_usage WHERE subject_key = 'u:<users.id>'"`.
