# DataSci Ocean Metrics Worker (Cloudflare Workers + D1)

Lightweight, cookie-free, PII-free hit & heart counter for `https://datasciocean.com`.

## Endpoints

- `GET /metrics?slug=<slug>` — Read current `{ slug, hits, likes }` without incrementing.
- `POST /hit?slug=<slug>` — Atomically increment `hits` by 1.
- `POST /like?slug=<slug>&delta=<1-16>` — Atomically increment `likes` by `delta` (clamped to `1..16`).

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
