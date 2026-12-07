# DataSci Ocean Metrics Worker (Cloudflare Workers + D1)

Lightweight, cookie-free, PII-free hit & heart counter for `https://datasciocean.com`.

## Endpoints

- `GET /metrics?slug=<slug>` — Read current `{ slug, hits, likes }` without incrementing.
- `GET /utm-summary?days=28` — Read aggregated UTM referral breakdown (`by_source`, `by_campaign`, `by_slug`) over the last `days` (`1..365`, default `28`). Used read-only by the root `analytics` skill.
- `POST /hit?slug=<slug>[&utm_source=...&utm_medium=...&utm_campaign=...&utm_content=...]` — Atomically increment `hits` by 1; when `utm_source` is present, also upsert daily aggregate in `utm_hits`.
- `POST /like?slug=<slug>&delta=<1-16>` — Atomically increment `likes` by `delta` (clamped to `1..16`).
- `POST /event?event=<name>[&slug=<slug>&lang=zh-tw|en&label=<token>&value=<int>]` — Count one anonymous learning interaction into the daily `events` aggregate (`count` + `value_sum`). Only whitelisted names are accepted (`quiz_start`, `quiz_complete`, `quiz_perfect`, `quiz_next_click`, `quiz_share_click`, `done_toggle`, `login_cta_click`); anything else returns `400`. Sent by `assets/js/learning.js`; no IP, User-Agent, cookie or user id is stored.
- `GET /event-summary?days=28` — Read aggregated learning events (`by_event`, `by_slug`) over the last `days` (`1..365`). Read-only, for the root `analytics` skill.

The `events` table is new in `schema.sql` (`CREATE TABLE IF NOT EXISTS`, safe to re-run). Until it is applied to remote D1 and the Worker is redeployed, `POST /event` from the site simply fails silently and the existing routes keep working.

## Redeploy

Run from the repo root using the repo-local Node toolchain (never install globally):

```bash
export PATH="$PWD/.tools/node/node-v22.23.5-darwin-arm64/bin:$PATH"
npx --cache .tools/npm-cache wrangler deploy --config cloudflare-worker/wrangler.toml
```

Apply schema changes to remote D1:

```bash
npx --cache .tools/npm-cache wrangler d1 execute datasciocean-metrics-db --remote --file=cloudflare-worker/schema.sql --config cloudflare-worker/wrangler.toml
```
