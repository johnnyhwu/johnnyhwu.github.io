/**
 * DataSci Ocean — Lightweight Hit & Heart Counter (Cloudflare Workers + KV)
 * Free tier: 100,000 requests/day. Zero cookies, zero PII.
 *
 * Bind a KV namespace named `METRICS` in your Cloudflare Worker settings,
 * deploy this script, then set `[metrics] endpoint = "https://<your-worker>.workers.dev"`
 * in config/_default/params.toml.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const allowedOrigin = env.ALLOWED_ORIGIN || 'https://datasciocean.com';
    const origin = request.headers.get('Origin') || '';
    const corsOrigin = origin === allowedOrigin || origin.startsWith('http://localhost:') ? origin : allowedOrigin;

    const headers = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const slug = (url.searchParams.get('slug') || '').replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 140);
    if (!slug) {
      return new Response(JSON.stringify({ error: 'missing slug' }), { status: 400, headers });
    }

    const hitKey = `hits:${slug}`;
    const likeKey = `likes:${slug}`;

    const [rawHits, rawLikes] = await Promise.all([env.METRICS.get(hitKey), env.METRICS.get(likeKey)]);
    let hits = parseInt(rawHits || '0', 10) || 0;
    let likes = parseInt(rawLikes || '0', 10) || 0;

    if (request.method === 'POST' && url.pathname.endsWith('/hit')) {
      hits += 1;
      await env.METRICS.put(hitKey, String(hits));
    } else if (request.method === 'POST' && url.pathname.endsWith('/like')) {
      likes += 1;
      await env.METRICS.put(likeKey, String(likes));
    }

    return new Response(JSON.stringify({ slug, hits, likes }), { status: 200, headers });
  }
};
