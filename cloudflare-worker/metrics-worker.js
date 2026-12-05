/**
 * DataSci Ocean — Lightweight Hit & Heart Counter (Cloudflare Workers + D1)
 * Free tier: 100,000 D1 row writes/day, 5,000,000 reads/day. Zero cookies, zero PII.
 *
 * Routes:
 *   GET  /metrics?slug=<slug>           -> Read current { slug, hits, likes } without incrementing
 *   POST /hit?slug=<slug>               -> Atomically increment hits by 1
 *   POST /like?slug=<slug>&delta=<1-16> -> Atomically increment likes by delta (default 1, max 16)
 */

const MAX_LIKE_DELTA = 16;

function isAllowedOrigin(origin, allowedOrigin) {
  if (!origin) return false;
  if (origin === allowedOrigin) return true;
  if (allowedOrigin === 'https://datasciocean.com' && origin === 'https://www.datasciocean.com') {
    return true;
  }
  return origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const allowedOrigin = env.ALLOWED_ORIGIN || 'https://datasciocean.com';
    const origin = request.headers.get('Origin') || '';
    const originAllowed = isAllowedOrigin(origin, allowedOrigin);
    const corsOrigin = originAllowed ? origin : allowedOrigin;

    const headers = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method === 'POST' && origin && !originAllowed) {
      return new Response(JSON.stringify({ error: 'forbidden origin' }), { status: 403, headers });
    }

    const slug = (url.searchParams.get('slug') || '').replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 140);
    if (!slug) {
      return new Response(JSON.stringify({ error: 'missing slug' }), { status: 400, headers });
    }

    try {
      if (request.method === 'POST' && url.pathname.endsWith('/hit')) {
        const row = await env.DB.prepare(
          `INSERT INTO metrics (slug, hits, likes, updated_at)
           VALUES (?1, 1, 0, datetime('now'))
           ON CONFLICT(slug) DO UPDATE SET
             hits = hits + 1,
             updated_at = datetime('now')
           RETURNING hits, likes`
        )
          .bind(slug)
          .first();

        return new Response(
          JSON.stringify({ slug, hits: row?.hits ?? 1, likes: row?.likes ?? 0 }),
          { status: 200, headers }
        );
      }

      if (request.method === 'POST' && url.pathname.endsWith('/like')) {
        let rawDelta = url.searchParams.get('delta');
        if (rawDelta === null && request.headers.get('Content-Type')?.includes('application/json')) {
          try {
            const body = await request.json();
            if (body && body.delta !== undefined) rawDelta = String(body.delta);
          } catch (_) {
            // ignore malformed JSON body and fall back to default delta = 1
          }
        }
        const parsed = parseInt(rawDelta || '1', 10);
        const delta = Number.isFinite(parsed)
          ? Math.min(MAX_LIKE_DELTA, Math.max(1, parsed))
          : 1;

        const row = await env.DB.prepare(
          `INSERT INTO metrics (slug, hits, likes, updated_at)
           VALUES (?1, 0, ?2, datetime('now'))
           ON CONFLICT(slug) DO UPDATE SET
             likes = likes + ?2,
             updated_at = datetime('now')
           RETURNING hits, likes`
        )
          .bind(slug, delta)
          .first();

        return new Response(
          JSON.stringify({ slug, hits: row?.hits ?? 0, likes: row?.likes ?? delta }),
          { status: 200, headers }
        );
      }

      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT hits, likes FROM metrics WHERE slug = ?1')
          .bind(slug)
          .first();

        return new Response(
          JSON.stringify({ slug, hits: row?.hits ?? 0, likes: row?.likes ?? 0 }),
          { status: 200, headers }
        );
      }

      return new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405, headers });
    } catch (err) {
      return new Response(
        JSON.stringify({ error: 'database error' }),
        { status: 500, headers }
      );
    }
  },
};
