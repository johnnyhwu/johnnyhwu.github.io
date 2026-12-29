/**
 * DataSci Ocean — Lightweight Hit, Heart & UTM Attribution Counter (Cloudflare Workers + D1)
 * Free tier: 100,000 D1 row writes/day, 5,000,000 reads/day. Zero cookies, zero PII.
 *
 * Routes:
 *   GET  /metrics?slug=<slug>           -> Read current { slug, hits, likes } without incrementing
 *   (/metrics, /hit and /like normalize slug to the language-neutral key: "en/paper-intro/x" -> "paper-intro/x")
 *   GET  /utm-summary?days=28           -> Read aggregated UTM referral counts (1..365 days)
 *   POST /hit?slug=<slug>[&utm_*=...]   -> Atomically increment hits by 1 (+ utm_hits when utm_source present)
 *   POST /like?slug=<slug>&delta=<1-16> -> Atomically increment likes by delta (default 1, max 16)
 *   POST /event?event=<name>[&slug=&lang=&label=&value=]
 *                                       -> Count one anonymous event (whitelisted names, and labels where they are
 *                                          fixed) in the daily `events` aggregate; no IP / User-Agent / cookie is stored
 *   GET  /event-summary?days=28         -> Read aggregated events (totals, by_event, by_slug) for analytics
 *
 * v2 (optional sign-in + progress sync, see src/auth.js and src/progress.js):
 *   GET  /auth/google | /auth/github [?returnTo=/path]   -> OAuth consent redirect (state cookie = CSRF guard)
 *   GET  /auth/google/callback | /auth/github/callback   -> session JWT cookie, 302 back to the site
 *   GET  /auth/me                                        -> { authenticated, user }
 *   POST /auth/logout                                    -> clear the session cookie
 *   GET | PUT /api/progress, POST /api/progress/merge    -> signed-in progress table (D1 user_progress)
 *
 * v3 (article AI assistant, see src/chat.js and src/llm-provider.js):
 *   GET  /api/chat/quota                                 -> budget of the reader (v4.1 shape, see below)
 *   POST /api/chat                                       -> SSE answer grounded in the post (Turnstile; v3 stored no
 *                                                           chat content — v4.2 stores conversations, see below)
 *
 * v4 (site-wide assistant, see src/chat.js, src/agent-tools.js, src/search.js, src/system-prompt.js):
 *   POST /api/chat takes { lang, messages, page_context, local_done_slugs? } and runs a read-only pi-agent-core
 *   loop (6 tools, max 3 tool rounds); SSE adds `status` (tool progress) and `sources` events. Search uses the
 *   D1 FTS5 table article_chunks_fts (migration 0006) + optional Workers AI / Vectorize (RRF hybrid).
 *
 * v4.1 (src/chat.js, src/credits.js, src/pricing.js, src/llm-provider.js): 8 read-only tools (get_article_outline, two-stage
 *   fetch_article, grep_article added; search_articles returns Top-5 posts), 10 tool rounds x 5 parallel calls,
 *   Weekly Credits in D1 chat_credits (migration 0007; anonymous dso_anon_id cookie + IP group cap), quota answers
 *   { authenticated, tier, percent_remaining, reset_at, limited, enabled } only, and LLM_ROUTES_JSON failover routing.
 *
 * v4.2 (src/session.js, src/context-manager.js): server-side conversations in D1 chat_sessions / chat_events
 *   (migration 0008; append-only, one atomic batch per finished turn, owner-bound, 7 / 30-day TTL):
 *   GET | DELETE /api/chat/sessions, GET | DELETE /api/chat/sessions/:id; POST /api/chat takes session_id.
 *   Tool-output pruning and 32K auto-compaction keep the model context small. Without 0008 it degrades to v4.1.
 *
 * CORS: Origin must be in ALLOWED_ORIGIN (comma-separated; www. variant of the apex is implied) or
 * http://localhost:<port> / http://127.0.0.1:<port>; credentialed responses echo that exact origin.
 * Exception: POST /hit, POST /like and POST /event accept only the production origins (ALLOWED_ORIGIN + www. variant); localhost,
 * 127.0.0.1 and requests without an Origin get 403 so local previews / tests never write the public statistics.
 * The same three routes are rate limited per client and route (429 + Retry-After, src/rate-limit.js); reads never are.
 */

import { handleAuth, getSessionUser } from './src/auth.js';
import { handleProgress } from './src/progress.js';
import { handleChat } from './src/chat.js';
import { limitPublicWrite } from './src/rate-limit.js';
import { json, readBodyText, SECURITY_HEADERS } from './src/util.js';

const MAX_LIKE_DELTA = 16;
const MAX_LIKE_BODY_BYTES = 1024;

const EVENT_WHITELIST = new Set([
  'quiz_start',
  'quiz_complete',
  'quiz_perfect',
  'quiz_next_click',
  'quiz_share_click',
  'done_toggle',
  'login_cta_click',
  'newsletter_submit',
  'widget_use',
  'related_click',
  'sponsor_click',
  'return_visit',
]);

/**
 * Events whose label is a closed set: anything else is refused, so a label can neither carry free text (an email, an
 * exact date) nor multiply rows. widget_use is not listed: its label is the widget name. Keep in sync with
 * assets/js/metrics.js, assets/js/site.js and the data-dso-label attributes in layouts/.
 */
const EVENT_LABELS = {
  newsletter_submit: new Set(['home', 'post', 'home-native', 'post-native']),
  related_click: new Set(['cluster', 'tags']),
  sponsor_click: new Set(['post']),
  return_visit: new Set(['d1', 'd2-7', 'd8-28', 'd29-up']),
};

function sanitizeToken(value, maxLen) {
  return (value || '').trim().toLowerCase().replace(/[^a-z0-9._/-]/g, '').slice(0, maxLen);
}

function sanitizeUtm(value, maxLen = 64) {
  return (value || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, maxLen);
}

/**
 * Canonical metrics key shared by both languages of a post: the zh-TW page (/paper-intro/mem0/) and the
 * en page (/en/paper-intro/mem0/) count into the same D1 row "paper-intro/mem0". Strips unsafe characters,
 * leading / trailing slashes and any number of leading "en/" prefixes (case-insensitive).
 * Kept in sync with layouts/baseof.html ($metricsSlug) and migrations/0004_unify_zh_en_metrics.sql.
 */
export function canonicalMetricsSlug(raw) {
  let slug = String(raw || '').replace(/[^a-zA-Z0-9/_-]/g, '');
  slug = slug.replace(/^\/+/, '');
  while (/^en\//i.test(slug)) slug = slug.slice(3).replace(/^\/+/, '');
  return slug.replace(/\/+$/, '').slice(0, 140);
}

/** ?days= of the summary routes: 1..365, default 28. */
function windowDays(url) {
  const parsed = parseInt(url.searchParams.get('days') || '28', 10);
  return Number.isFinite(parsed) ? Math.min(365, Math.max(1, parsed)) : 28;
}

const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/** Production site origins only: ALLOWED_ORIGIN entries plus the implied www. variant of an apex (no localhost). */
export function isProductionOrigin(origin, allowedOrigin) {
  if (!origin) return false;
  const list = String(allowedOrigin || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  for (const allowed of list) {
    if (origin === allowed) return true;
    const apex = allowed.match(/^https:\/\/([^/:]+)$/);
    if (apex && !apex[1].startsWith('www.') && origin === `https://www.${apex[1]}`) return true;
  }
  return false;
}

export function isAllowedOrigin(origin, allowedOrigin) {
  if (!origin) return false;
  return isProductionOrigin(origin, allowedOrigin) || LOCAL_ORIGIN_RE.test(origin);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (_) {
      // Last line of defence: an unexpected exception never becomes a Cloudflare error page or leaks a stack.
      return json({ error: 'internal error' }, 500, {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS,
      });
    }
  },
};

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const allowedOrigin = env.ALLOWED_ORIGIN || 'https://datasciocean.com';
  const origin = request.headers.get('Origin') || '';
  const originAllowed = isAllowedOrigin(origin, allowedOrigin);
  const corsOrigin = originAllowed ? origin : allowedOrigin.split(',')[0].trim();

  const headers = {
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    ...SECURITY_HEADERS,
  };
  if (originAllowed) headers['Access-Control-Allow-Credentials'] = 'true';

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if ((request.method === 'POST' || request.method === 'PUT' || request.method === 'DELETE') && origin && !originAllowed) {
    return json({ error: 'forbidden origin' }, 403, headers);
  }

  const cors = { headers, originAllowed };
  if (url.pathname.startsWith('/auth/')) {
    return handleAuth(request, env, cors, ctx);
  }
  if (url.pathname.startsWith('/api/')) {
    let user = null;
    try {
      user = await getSessionUser(request, env);
    } catch (err) {
      return json({ error: 'database error' }, 500, headers);
    }
    const res = url.pathname.startsWith('/api/chat')
      ? await handleChat(request, env, cors, user, ctx)
      : await handleProgress(request, env, cors, user);
    return res || json({ error: 'not found' }, 404, headers);
  }

  if (request.method === 'GET' && url.pathname.endsWith('/utm-summary')) {
    const days = windowDays(url);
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

      return json({
        window_days: days,
        generated_at: new Date().toISOString(),
        total_utm_hits: totalRow?.total_hits ?? 0,
        by_source: bySource?.results ?? [],
        by_campaign: byCampaign?.results ?? [],
        by_slug: bySlug?.results ?? [],
      }, 200, headers);
    } catch (err) {
      return json({ error: 'database error' }, 500, headers);
    }
  }

  // Public statistics are written only by the production site: local previews (localhost / 127.0.0.1), test
  // browsers and non-browser clients (no Origin) are refused so they never inflate D1 hits / likes / events.
  // GET /metrics stays open to localhost for read-only inspection during development.
  const publicWrite = request.method === 'POST' && url.pathname.match(/\/(hit|like|event)$/);
  if (publicWrite) {
    if (!isProductionOrigin(origin, allowedOrigin)) return json({ error: 'forbidden origin' }, 403, headers);
    const limited = await limitPublicWrite(request, env, publicWrite[1], headers);
    if (limited) return limited;
  }

  if (request.method === 'POST' && url.pathname.endsWith('/event')) {
    const event = sanitizeToken(url.searchParams.get('event'), 32);
    if (!EVENT_WHITELIST.has(event)) {
      return json({ error: 'unknown event' }, 400, headers);
    }
    const eventSlug = (url.searchParams.get('slug') || '').replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 140);
    const rawLang = sanitizeToken(url.searchParams.get('lang'), 8);
    const lang = rawLang === 'en' || rawLang === 'zh-tw' ? rawLang : '';
    const label = sanitizeToken(url.searchParams.get('label'), 32);
    if (EVENT_LABELS[event] && !EVENT_LABELS[event].has(label)) {
      return json({ error: 'unknown label' }, 400, headers);
    }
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
      return json({ ok: true }, 200, headers);
    } catch (err) {
      return json({ error: 'database error' }, 500, headers);
    }
  }

  if (request.method === 'GET' && url.pathname.endsWith('/event-summary')) {
    const days = windowDays(url);
    const sinceExpr = `-${days} days`;
    try {
      // totals is bounded by the event whitelist, so it stays exact even when the detail lists hit their LIMIT.
      const [totals, byEvent, bySlug] = await Promise.all([
        env.DB.prepare(
          `SELECT event, SUM(count) AS count, SUM(value_sum) AS value_sum
           FROM events
           WHERE day >= date('now', ?1)
           GROUP BY event
           ORDER BY count DESC`
        ).bind(sinceExpr).all(),
        env.DB.prepare(
          `SELECT event, lang, label, SUM(count) AS count, SUM(value_sum) AS value_sum
           FROM events
           WHERE day >= date('now', ?1)
           GROUP BY event, lang, label
           ORDER BY count DESC
           LIMIT 500`
        ).bind(sinceExpr).all(),
        env.DB.prepare(
          `SELECT slug, event, SUM(count) AS count
           FROM events
           WHERE day >= date('now', ?1) AND slug != ''
           GROUP BY slug, event
           ORDER BY count DESC
           LIMIT 500`
        ).bind(sinceExpr).all(),
      ]);
      return json({
        window_days: days,
        generated_at: new Date().toISOString(),
        totals: totals?.results ?? [],
        by_event: byEvent?.results ?? [],
        by_slug: bySlug?.results ?? [],
      }, 200, headers);
    } catch (err) {
      return json({ error: 'database error' }, 500, headers);
    }
  }

  // /hit, /like and /metrics all use the language-neutral canonical slug (also used for utm_hits rows).
  const slug = canonicalMetricsSlug(url.searchParams.get('slug'));
  if (!slug) {
    return json({ error: 'missing slug' }, 400, headers);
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

      return json({ slug, hits: row?.hits ?? 1, likes: row?.likes ?? 0 }, 200, headers);
    }

    if (request.method === 'POST' && url.pathname.endsWith('/like')) {
      let rawDelta = url.searchParams.get('delta');
      if (rawDelta === null && request.headers.get('Content-Type')?.includes('application/json')) {
        try {
          const read = await readBodyText(request, MAX_LIKE_BODY_BYTES);
          const body = read.tooLarge ? null : JSON.parse(read.text);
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

      return json({ slug, hits: row?.hits ?? 0, likes: row?.likes ?? delta }, 200, headers);
    }

    if (request.method === 'GET') {
      const row = await env.DB.prepare('SELECT hits, likes FROM metrics WHERE slug = ?1')
        .bind(slug)
        .first();

      return json({ slug, hits: row?.hits ?? 0, likes: row?.likes ?? 0 }, 200, headers);
    }

    return json({ error: 'method not allowed' }, 405, headers);
  } catch (err) {
    return json({ error: 'database error' }, 500, headers);
  }
}
