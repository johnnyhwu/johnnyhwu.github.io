/**
 * DataSci Ocean — Lightweight Hit, Heart & UTM Attribution Counter (Cloudflare Workers + D1)
 * Free tier: 100,000 D1 row writes/day, 5,000,000 reads/day. Zero cookies, zero PII.
 *
 * Routes:
 *   GET  /metrics?slug=<slug>           -> Read current { slug, hits, likes } without incrementing
 *   GET  /utm-summary?days=28           -> Read aggregated UTM referral counts (1..365 days)
 *   POST /hit?slug=<slug>[&utm_*=...]   -> Atomically increment hits by 1 (+ utm_hits when utm_source present)
 *   POST /like?slug=<slug>&delta=<1-16> -> Atomically increment likes by delta (default 1, max 16)
 *   POST /event?event=<name>[&slug=&lang=&label=&value=]
 *                                       -> Count one anonymous learning event (whitelisted names only) in the
 *                                          daily `events` aggregate; no IP / User-Agent / cookie is stored
 *   GET  /event-summary?days=28         -> Read aggregated learning events (by_event, by_slug) for analytics
 */

const MAX_LIKE_DELTA = 16;

const EVENT_WHITELIST = new Set([
  'quiz_start',
  'quiz_complete',
  'quiz_perfect',
  'quiz_next_click',
  'quiz_share_click',
  'done_toggle',
  'login_cta_click',
]);

function sanitizeToken(value, maxLen) {
  return (value || '').trim().toLowerCase().replace(/[^a-z0-9._/-]/g, '').slice(0, maxLen);
}

function sanitizeUtm(value, maxLen = 64) {
  return (value || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, maxLen);
}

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

    if (request.method === 'GET' && url.pathname.endsWith('/utm-summary')) {
      const parsedDays = parseInt(url.searchParams.get('days') || '28', 10);
      const days = Number.isFinite(parsedDays) ? Math.min(365, Math.max(1, parsedDays)) : 28;
      const sinceExpr = `-${days} days`;
      try {
        const [totalRow, bySource, byCampaign, bySlug] = await Promise.all([
          env.DB.prepare(
            `SELECT COALESCE(SUM(hits), 0) AS total_hits
             FROM utm_hits
             WHERE day >= date('now', ?1)`
          ).bind(sinceExpr).first(),
          env.DB.prepare(
            `SELECT utm_source, utm_medium, SUM(hits) AS hits
             FROM utm_hits
             WHERE day >= date('now', ?1)
             GROUP BY utm_source, utm_medium
             ORDER BY hits DESC
             LIMIT 50`
          ).bind(sinceExpr).all(),
          env.DB.prepare(
            `SELECT utm_source, utm_medium, utm_campaign, SUM(hits) AS hits
             FROM utm_hits
             WHERE day >= date('now', ?1)
             GROUP BY utm_source, utm_medium, utm_campaign
             ORDER BY hits DESC
             LIMIT 50`
          ).bind(sinceExpr).all(),
          env.DB.prepare(
            `SELECT slug, utm_source, SUM(hits) AS hits
             FROM utm_hits
             WHERE day >= date('now', ?1)
             GROUP BY slug, utm_source
             ORDER BY hits DESC
             LIMIT 50`
          ).bind(sinceExpr).all(),
        ]);

        return new Response(
          JSON.stringify({
            window_days: days,
            generated_at: new Date().toISOString(),
            total_utm_hits: totalRow?.total_hits ?? 0,
            by_source: bySource?.results ?? [],
            by_campaign: byCampaign?.results ?? [],
            by_slug: bySlug?.results ?? [],
          }),
          { status: 200, headers }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ error: 'database error' }),
          { status: 500, headers }
        );
      }
    }

    if (request.method === 'POST' && url.pathname.endsWith('/event')) {
      const event = sanitizeToken(url.searchParams.get('event'), 32);
      if (!EVENT_WHITELIST.has(event)) {
        return new Response(JSON.stringify({ error: 'unknown event' }), { status: 400, headers });
      }
      const eventSlug = (url.searchParams.get('slug') || '').replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 140);
      const rawLang = sanitizeToken(url.searchParams.get('lang'), 8);
      const lang = rawLang === 'en' || rawLang === 'zh-tw' ? rawLang : '';
      const label = sanitizeToken(url.searchParams.get('label'), 32);
      const parsedValue = parseInt(url.searchParams.get('value') || '0', 10);
      const value = Number.isFinite(parsedValue) ? Math.min(1000, Math.max(-1000, parsedValue)) : 0;
      try {
        await env.DB.prepare(
          `INSERT INTO events (day, event, slug, lang, label, count, value_sum, updated_at)
           VALUES (date('now'), ?1, ?2, ?3, ?4, 1, ?5, datetime('now'))
           ON CONFLICT(day, event, slug, lang, label) DO UPDATE SET
             count = count + 1,
             value_sum = value_sum + ?5,
             updated_at = datetime('now')`
        )
          .bind(event, eventSlug, lang, label, value)
          .run();
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
      } catch (err) {
        return new Response(JSON.stringify({ error: 'database error' }), { status: 500, headers });
      }
    }

    if (request.method === 'GET' && url.pathname.endsWith('/event-summary')) {
      const parsedDays = parseInt(url.searchParams.get('days') || '28', 10);
      const days = Number.isFinite(parsedDays) ? Math.min(365, Math.max(1, parsedDays)) : 28;
      const sinceExpr = `-${days} days`;
      try {
        const [byEvent, bySlug] = await Promise.all([
          env.DB.prepare(
            `SELECT event, lang, label, SUM(count) AS count, SUM(value_sum) AS value_sum
             FROM events
             WHERE day >= date('now', ?1)
             GROUP BY event, lang, label
             ORDER BY count DESC
             LIMIT 100`
          ).bind(sinceExpr).all(),
          env.DB.prepare(
            `SELECT slug, event, SUM(count) AS count
             FROM events
             WHERE day >= date('now', ?1) AND slug != ''
             GROUP BY slug, event
             ORDER BY count DESC
             LIMIT 100`
          ).bind(sinceExpr).all(),
        ]);
        return new Response(
          JSON.stringify({
            window_days: days,
            generated_at: new Date().toISOString(),
            by_event: byEvent?.results ?? [],
            by_slug: bySlug?.results ?? [],
          }),
          { status: 200, headers }
        );
      } catch (err) {
        return new Response(JSON.stringify({ error: 'database error' }), { status: 500, headers });
      }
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

        const utmSource = sanitizeUtm(url.searchParams.get('utm_source'), 48);
        if (utmSource) {
          const utmMedium = sanitizeUtm(url.searchParams.get('utm_medium'), 48);
          const utmCampaign = sanitizeUtm(url.searchParams.get('utm_campaign'), 80);
          const utmContent = sanitizeUtm(url.searchParams.get('utm_content'), 64);
          try {
            await env.DB.prepare(
              `INSERT INTO utm_hits (day, slug, utm_source, utm_medium, utm_campaign, utm_content, hits, updated_at)
               VALUES (date('now'), ?1, ?2, ?3, ?4, ?5, 1, datetime('now'))
               ON CONFLICT(day, slug, utm_source, utm_medium, utm_campaign, utm_content) DO UPDATE SET
                 hits = hits + 1,
                 updated_at = datetime('now')`
            )
              .bind(slug, utmSource, utmMedium, utmCampaign, utmContent)
              .run();
          } catch (_) {
            // Keep /hit resilient even if utm_hits migration has not run yet
          }
        }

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
