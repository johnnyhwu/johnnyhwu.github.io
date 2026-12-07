# DataSci Ocean Worker (Cloudflare Workers + D1)

One Worker, two jobs:

1. **v1 metrics** (cookie-free, PII-free): hit / heart counters, UTM attribution and anonymous learning events.
2. **v2 optional sign-in + progress sync**: Google / GitHub SSO and cross-device "Mark as done" / quiz progress.

```
cloudflare-worker/
├── metrics-worker.js   # entry: CORS + v1 routes, dispatches /auth/* and /api/*
├── src/auth.js         # OAuth (state cookie, returnTo guard), HS256 JWT session cookie, /auth/me, /auth/logout
├── src/progress.js     # GET / PUT /api/progress, POST /api/progress/merge (union merge)
├── schema.sql          # idempotent (CREATE ... IF NOT EXISTS), safe to re-run
├── wrangler.toml
└── package.json        # only marks the folder as ES modules (no dependencies)
```

Unit tests (D1 mocked with an in-memory `node:sqlite` that loads `schema.sql`; providers stubbed):
`bash scripts/node.sh tests/check_worker_v2.js`.

## v1 endpoints (unchanged)

- `GET /metrics?slug=<slug>`: read current `{ slug, hits, likes }` without incrementing.
- `GET /utm-summary?days=28`: aggregated UTM referral breakdown (`by_source`, `by_campaign`, `by_slug`) over the last `days` (`1..365`, default `28`). Used read-only by the root `analytics` skill.
- `POST /hit?slug=<slug>[&utm_source=...&utm_medium=...&utm_campaign=...&utm_content=...]`: atomically increment `hits` by 1; when `utm_source` is present, also upsert the daily aggregate in `utm_hits`.
- `POST /like?slug=<slug>&delta=<1-16>`: atomically increment `likes` by `delta` (clamped to `1..16`).
- `POST /event?event=<name>[&slug=<slug>&lang=zh-tw|en&label=<token>&value=<int>]`: count one anonymous learning interaction into the daily `events` aggregate (`count` + `value_sum`). Only whitelisted names are accepted (`quiz_start`, `quiz_complete`, `quiz_perfect`, `quiz_next_click`, `quiz_share_click`, `done_toggle`, `login_cta_click`); anything else returns `400`. No IP, User-Agent, cookie or user id is stored.
- `GET /event-summary?days=28`: aggregated learning events (`by_event`, `by_slug`), read-only for the root `analytics` skill.

## v2 endpoints (sign-in + progress)

| Route | Notes |
|---|---|
| `GET /auth/google`, `GET /auth/github` `?returnTo=/path` | 302 to the consent screen. Sets `dso_oauth_state` (HttpOnly, `Path=/auth/`, 10 min), an HMAC-signed `state.provider.returnTo`. `returnTo` must be a site-relative path; anything else (`//evil.com`, `https://…`, `/\…`) becomes `/`. |
| `GET /auth/google/callback`, `GET /auth/github/callback` | Rejects with `400` unless the `state` query matches the signed cookie for the same provider. Exchanges the code, upserts `users`, sets `dso_session` and 302s to `SITE_ORIGIN + returnTo`. Cancel / provider error: 302 back without a session. |
| `GET /auth/me` | `{ authenticated, user: { id, provider, name, avatar } \| null }`, always `200`. |
| `POST /auth/logout` | Clears `dso_session`. Requires an allowed `Origin`. |
| `GET /api/progress` | Full progress table of the signed-in reader, in the `localStorage['dso-learning-v1'].posts` shape. |
| `PUT /api/progress` | `{ posts: { key: entry } }`, upserts the given posts: `done` follows the reader, quiz best / aced / attempts never decrease. |
| `POST /api/progress/merge` | `{ posts }` from localStorage; per post `completed = local \|\| remote`, `quiz_best_score = max`, `quiz_aced = local \|\| remote`, `quiz_attempts = max`; writes the union and returns the whole table. |

- Session: HS256 JWT (`sub` = random user id, 30 days) in `dso_session`: `HttpOnly; Secure; SameSite=Lax; Path=/; Domain=.datasciocean.com` (`COOKIE_DOMAIN`), host-only on `localhost`.
- `/api/*` and `/auth/logout` need an allowed `Origin` and the session cookie; bodies must be `application/json` (forces a CORS preflight), max 500 posts / 256 KB.
- CORS: `ALLOWED_ORIGIN` (comma-separated; the `www.` variant of an apex origin is implied) plus `http://localhost:<port>` / `http://127.0.0.1:<port>`. Allowed origins are echoed with `Access-Control-Allow-Credentials: true`; any other origin gets the site origin without credentials, and its `POST` / `PUT` get `403`.
- Data minimisation: `users` keeps provider, provider user id, display name, avatar URL and timestamps. No email, no provider token. `chat_usage` (reserved for v3) stores daily counters only, never chat content.

## Going live (user approval required for every step below)

Run from the repo root with the repo-local Node (never install globally):

```bash
export PATH="$PWD/.tools/node/node-v22.23.5-darwin-arm64/bin:$PATH"
W="npx --cache .tools/npm-cache wrangler"
```

1. **Apply the schema** (adds `users`, `user_progress`, `chat_usage`; existing tables untouched):
   ```bash
   $W d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/schema.sql --config cloudflare-worker/wrangler.toml
   ```
2. **Custom domain `api.datasciocean.com`**: `wrangler.toml` declares `routes = [{ pattern = "api.datasciocean.com", custom_domain = true }]`. The first deploy creates the DNS record and certificate (the `datasciocean.com` zone must be on the same Cloudflare account). `workers_dev = true` keeps `https://datasciocean-metrics.datasciocean.workers.dev` alive for the v1 metrics calls.
3. **OAuth apps**
   - Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application)
     - Authorized JavaScript origin: `https://api.datasciocean.com`
     - Authorized redirect URI: `https://api.datasciocean.com/auth/google/callback`
     - Consent screen scopes: `openid`, `profile` only (no email).
   - GitHub → Settings → Developer settings → OAuth Apps → New
     - Homepage URL: `https://datasciocean.com`
     - Authorization callback URL: `https://api.datasciocean.com/auth/github/callback`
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
5. **Deploy**:
   ```bash
   $W deploy --config cloudflare-worker/wrangler.toml
   ```

`[vars]` in `wrangler.toml`: `ALLOWED_ORIGIN`, `SITE_ORIGIN` (where callbacks redirect back to), `AUTH_ORIGIN` (base of the OAuth `redirect_uri`), `COOKIE_DOMAIN`.

Until the schema, secrets and deploy are in place the site degrades gracefully: `/auth/*` answers `503` or is unreachable, `learning.js` hides the sign-in UI and keeps progress in localStorage only, and every v1 route keeps working.

## Deleting a reader's data

```bash
$W d1 execute datasciocean-metrics-db --remote --config cloudflare-worker/wrangler.toml \
  --command "DELETE FROM users WHERE provider = '<google|github>' AND provider_uid = '<id>'"
```

`user_progress` and `chat_usage` rows are removed by `ON DELETE CASCADE` (D1 enforces foreign keys).
