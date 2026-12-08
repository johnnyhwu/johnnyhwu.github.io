/**
 * DataSci Ocean — site-wide AI assistant (v4): a stateless pi-agent-core Agent Loop with 6 read-only tools.
 *
 *   GET  /api/chat/quota -> { authenticated, limit, used, remaining, enabled }
 *   POST /api/chat       -> text/event-stream
 *        body: { lang: 'zh-tw' | 'en', messages: [{ role, content }], page_context: { page_type, url, lang, slug,
 *                title, active_heading, selected_tag, active_roadmap }, local_done_slugs?: [post keys] (signed-out
 *                readers only), turnstileToken }
 *        (v3 bodies with a top-level `slug` still work: it becomes page_context.slug of a post page.)
 *
 * SSE events sent to the browser:
 *   event: meta     data: { limit, used, remaining, authenticated }   quota after this question
 *   event: status   data: { tool, label }                             a tool started (soft progress line)
 *   event: delta    data: { t: "<text>" }                             answer chunks
 *   event: sources  data: [{ title, url }]                            site posts the answer actually used
 *   event: done     data: { rounds }
 *   event: error    data: { code, remaining? }
 *
 * Agent loop (src/agent-tools.js, src/system-prompt.js, src/llm-provider.js createProviderStreamFn):
 *   - pi-agent-core runAgentLoop with a per-request tool set; no Durable Objects, nothing kept between requests.
 *   - at most MAX_TOOL_ROUNDS (3) rounds of tool calls (and MAX_CALLS_PER_ROUND per round): a 4th round is
 *     blocked with a TOOL_BUDGET error result and the loop ends after that turn; an answer is always sent.
 *   - no bash / web_search / web_fetch tool exists; unknown tool names come back as "not found" errors.
 *   - get_reader_progress is bound to the verified session user id (closure), see agent-tools.js.
 *
 * Abuse control and quota (per UTC day, D1 table chat_usage; daily counters only) — unchanged from v3:
 *   - signed in (valid dso_session): subject 'u:<user id>', limit DAILY_QUOTA_AUTH (default 10)
 *   - anonymous: Cloudflare Turnstile token checked when TURNSTILE_SECRET_KEY is set,
 *     subject 'ip:<sha256(ip | day | salt)>' (the raw IP is never stored), limit DAILY_QUOTA_ANON (default 2)
 *     -> when used up: 429 { code: 'AUTH_REQUIRED', remaining: 0, limit }
 *   - signed in and used up: 429 { code: 'QUOTA_EXCEEDED', remaining: 0, limit }
 *   - a question that never produces an answer (model down, empty answer) is refunded.
 *
 * Chat content is never stored or logged. Every response of this route is Cache-Control: private, no-store.
 */

import { runAgentLoop } from '@earendil-works/pi-agent-core';
import { isValidPostKey } from './progress.js';
import { siteOrigin } from './auth.js';
import { isConfigured, agentModel, createProviderStreamFn } from './llm-provider.js';
import { createAgentTools, TOOL_LABELS } from './agent-tools.js';
import { buildAgentSystemPrompt, sanitizePageContext } from './system-prompt.js';

export const MAX_QUESTION_CHARS = 600;
export const MAX_HISTORY_ROUNDS = 4;
export const MAX_TOOL_ROUNDS = 3;
export const MAX_CALLS_PER_ROUND = 4;
export const MAX_ARTICLE_CHARS = 16000;
const MAX_HISTORY_MSG_CHARS = 2400;
const MAX_BODY_BYTES = 48 * 1024;
const MAX_LOCAL_DONE = 400;
const MAX_SOURCES = 6;
const AGENT_TIMEOUT_MS = 45000;
const ARTICLE_CACHE_SECONDS = 3600;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const NO_STORE = 'private, no-store';

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': NO_STORE } });
}

function intVar(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 1000) : fallback;
}

export function quotaLimit(env, authenticated) {
  return authenticated ? intVar(env.DAILY_QUOTA_AUTH, 10) : intVar(env.DAILY_QUOTA_ANON, 2);
}

export function chatEnabled(env) {
  return String(env.CHAT_ENABLED || 'true').toLowerCase() !== 'false' && isConfigured(env);
}

export function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Quota subject: the user id when signed in, else a salted daily hash of the client IP. */
export async function subjectKey(request, env, user, day = utcDay()) {
  if (user) return `u:${user.id}`;
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Real-IP') || 'unknown';
  const salt = env.CHAT_IP_SALT || env.JWT_SECRET || 'datasciocean';
  return `ip:${(await sha256Hex(`${ip}|${day}|${salt}`)).slice(0, 40)}`;
}

async function readUsed(env, subject) {
  const row = await env.DB.prepare(
    `SELECT requests FROM chat_usage WHERE subject_key = ?1 AND day = date('now')`
  ).bind(subject).first();
  return row ? row.requests || 0 : 0;
}

/** Atomically takes one question from today's quota. Returns the new count, or null when none is left. */
async function consume(env, subject, limit) {
  const row = await env.DB.prepare(
    `INSERT INTO chat_usage (subject_key, day, requests, updated_at)
     VALUES (?1, date('now'), 1, datetime('now'))
     ON CONFLICT(subject_key, day) DO UPDATE SET
       requests = requests + 1,
       updated_at = datetime('now')
     WHERE chat_usage.requests < ?2
     RETURNING requests`
  ).bind(subject, limit).first();
  if (!row) return null;
  if (row.requests > limit) return null; // limit 0 and a fresh row
  if (row.requests === 1) {
    try { await env.DB.prepare(`DELETE FROM chat_usage WHERE day < date('now', '-7 days')`).run(); } catch (_) { /* best effort */ }
  }
  return row.requests;
}

async function refund(env, subject) {
  try {
    await env.DB.prepare(
      `UPDATE chat_usage SET requests = MAX(requests - 1, 0), updated_at = datetime('now')
       WHERE subject_key = ?1 AND day = date('now')`
    ).bind(subject).run();
  } catch (_) { /* best effort */ }
}

export async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) return true; // not configured: rely on the IP quota alone
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  if (ip) form.set('remoteip', ip);
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return !!(data && data.success === true);
  } catch (_) {
    return false;
  }
}

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

/**
 * Validates the request body. Returns { lang, messages, pageContext, localDone, turnstileToken }
 * or { error, status, code }.
 */
export function parseChatBody(text) {
  let body;
  try { body = JSON.parse(text); } catch (_) { return { error: 'invalid json', status: 400, code: 'BAD_REQUEST' }; }
  if (!body || typeof body !== 'object') return { error: 'invalid body', status: 400, code: 'BAD_REQUEST' };
  const pcIn = body.page_context && typeof body.page_context === 'object' ? { ...body.page_context } : {};
  const rawLang = body.lang || pcIn.lang;
  const lang = rawLang === 'en' ? 'en' : rawLang === 'zh-tw' ? 'zh-tw' : '';
  if (!lang) return { error: 'invalid lang', status: 400, code: 'BAD_REQUEST' };
  if (typeof body.slug === 'string' && !pcIn.slug) {
    // v3 article-only body
    const slug = body.slug.replace(/^\/+|\/+$/g, '');
    if (!isValidPostKey(slug)) return { error: 'invalid slug', status: 400, code: 'BAD_REQUEST' };
    pcIn.slug = slug;
    pcIn.page_type = 'post';
  }
  if (pcIn.slug && !isValidPostKey(String(pcIn.slug))) return { error: 'invalid slug', status: 400, code: 'BAD_REQUEST' };
  const pageContext = sanitizePageContext(pcIn, lang);
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const msgs = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content }));
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== 'user') return { error: 'missing question', status: 400, code: 'BAD_REQUEST' };
  const question = cleanText(last.content, 10000);
  if (!question) return { error: 'empty question', status: 400, code: 'BAD_REQUEST' };
  if ([...question].length > MAX_QUESTION_CHARS) return { error: 'question too long', status: 400, code: 'TOO_LONG' };
  const history = msgs.slice(0, -1).slice(-MAX_HISTORY_ROUNDS * 2)
    .map((m) => ({ role: m.role, content: cleanText(m.content, MAX_HISTORY_MSG_CHARS) }))
    .filter((m) => m.content);
  while (history.length && history[0].role !== 'user') history.shift();
  const localDone = (Array.isArray(body.local_done_slugs) ? body.local_done_slugs : [])
    .filter((s) => typeof s === 'string' && isValidPostKey(s)).slice(0, MAX_LOCAL_DONE);
  return {
    lang,
    pageContext,
    messages: [...history, { role: 'user', content: question }],
    localDone,
    turnstileToken: typeof body.turnstileToken === 'string' ? body.turnstileToken : '',
  };
}

export function articleUrl(env, slug, lang) {
  return `${siteOrigin(env)}/${lang === 'en' ? 'en/' : ''}${slug}/index.md`;
}

/** Plain-text Markdown of the post (Cache API, 1 hour), truncated; null when it does not exist. */
export async function loadArticle(env, slug, lang, ctx) {
  const url = articleUrl(env, slug, lang);
  const cache = typeof caches !== 'undefined' && caches && caches.default ? caches.default : null;
  const key = new Request(url, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return (await hit.text()).slice(0, MAX_ARTICLE_CHARS);
    } catch (_) { /* cache miss */ }
  }
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'text/plain, text/markdown' }, cf: { cacheTtl: ARTICLE_CACHE_SECONDS } });
  } catch (_) {
    return null;
  }
  if (!res.ok) return null;
  const text = (await res.text()).slice(0, MAX_ARTICLE_CHARS);
  if (!text.trim()) return null;
  if (cache) {
    const put = cache.put(key, new Response(text, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': `public, max-age=${ARTICLE_CACHE_SECONDS}` },
    })).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(put);
  }
  return text;
}

function sseEvent(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

const SITE_URL_RE = /^\/(?![/\\])[A-Za-z0-9._~%/#-]*$/;

/** Sources the answer used: links it cites first; when it cites none, what the tools read (top 3). */
export function pickSources(answer, toolSources) {
  const seen = new Set();
  const uniq = toolSources.filter((s) => s && typeof s.url === 'string' && SITE_URL_RE.test(s.url) && !s.url.includes('..') && !seen.has(s.url) && seen.add(s.url));
  const cited = uniq.filter((s) => answer.includes(`](${s.url})`) || answer.includes(`](${s.url.replace(/#.*$/, '')})`));
  return (cited.length ? cited : uniq.slice(0, 3)).slice(0, MAX_SOURCES).map((s) => ({ title: cleanText(s.title, 160), url: s.url }));
}

function piAssistant(model, text) {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: model.api, provider: model.provider, model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: 'stop',
    timestamp: Date.now(),
  };
}

const FALLBACK = {
  'zh-tw': '我查了好幾輪資料還沒找到足夠的內容，換個更具體的問法再問我一次好嗎？',
  en: 'I looked this up several times without enough to go on. Could you ask again more specifically?',
};

/**
 * Runs one agent turn and streams it. Exported for tests. Returns { readable, done: Promise }.
 * hooks.streamFn overrides the provider (tests).
 */
export function runAgentStream({ env, ctx, user, body, meta, subject, streamFn }) {
  const lang = body.lang;
  const model = agentModel(env);
  const tools = createAgentTools({ env, ctx, verifiedUserId: user ? user.id : null, localDoneSlugs: user ? [] : body.localDone, lang });
  const stream = streamFn || createProviderStreamFn(env);
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send = (ev, data) => writer.write(encoder.encode(sseEvent(ev, data))).catch(() => {});

  const run = (async () => {
    let answer = '';
    let rounds = 0;
    let failed = false;
    let upstreamStatus = 0;
    const sources = [];
    const roundOf = new WeakMap(); // assistant message -> round number
    const callsInRound = new Map();
    let budgetHit = false;
    let toolTurns = 0; // assistant turns that asked for tools (status events stop after the budget)
    let startsInTurn = 0;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), AGENT_TIMEOUT_MS) : null;
    try {
      await send('meta', meta);
      let completedCount = body.localDone.length;
      if (user) {
        try {
          const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_progress WHERE user_id = ?1 AND completed = 1').bind(user.id).first();
          completedCount = row ? row.n || 0 : 0;
        } catch (_) { completedCount = 0; }
      }
      const systemPrompt = buildAgentSystemPrompt({
        lang,
        pageContext: body.pageContext,
        readerState: { signed_in: !!user, completed_count: completedCount, quota_remaining: meta.remaining },
      });
      const prompts = [
        { role: 'system', content: systemPrompt, timestamp: 0 },
        ...body.messages.map((m) => (m.role === 'user'
          ? { role: 'user', content: m.content, timestamp: Date.now() }
          : piAssistant(model, m.content))),
      ];
      const config = {
        model,
        convertToLlm: (msgs) => msgs.filter((m) => m.role === 'system' || m.role === 'user' || m.role === 'assistant' || m.role === 'toolResult'),
        toolExecution: 'parallel',
        beforeToolCall: async ({ assistantMessage }) => {
          if (!roundOf.has(assistantMessage)) {
            rounds += 1;
            roundOf.set(assistantMessage, rounds);
          }
          const r = roundOf.get(assistantMessage);
          const n = (callsInRound.get(r) || 0) + 1;
          callsInRound.set(r, n);
          if (r > MAX_TOOL_ROUNDS) {
            budgetHit = true;
            return { block: true, reason: `TOOL_BUDGET: at most ${MAX_TOOL_ROUNDS} rounds of tool calls; answer now with what you have.` };
          }
          if (n > MAX_CALLS_PER_ROUND) return { block: true, reason: `TOOL_BUDGET: at most ${MAX_CALLS_PER_ROUND} tool calls per round.` };
          return undefined;
        },
        finishTurn: async () => (budgetHit ? { action: 'end' } : undefined),
      };
      await runAgentLoop(prompts, { messages: [], tools }, config, async (ev) => {
        if (ev.type === 'message_end' && ev.message && ev.message.role === 'assistant' && ev.message.content.some((c) => c.type === 'toolCall')) {
          toolTurns += 1;
          startsInTurn = 0;
        }
        if (ev.type === 'tool_execution_start') {
          // Announce only calls that will really run (within the round and per-round budgets).
          startsInTurn += 1;
          const label = TOOL_LABELS[ev.toolName] ? TOOL_LABELS[ev.toolName][lang] : (lang === 'en' ? 'Working…' : '處理中…');
          if (toolTurns <= MAX_TOOL_ROUNDS && startsInTurn <= MAX_CALLS_PER_ROUND) await send('status', { tool: ev.toolName, label });
        } else if (ev.type === 'tool_execution_end') {
          const d = ev.result && ev.result.details;
          if (!ev.isError && d && Array.isArray(d.sources)) sources.push(...d.sources);
        } else if (ev.type === 'message_update' && ev.assistantMessageEvent && ev.assistantMessageEvent.type === 'text_delta') {
          const t = ev.assistantMessageEvent.delta;
          if (t) { answer += t; await send('delta', { t }); }
        } else if (ev.type === 'message_end' && ev.message && ev.message.role === 'assistant' && ev.message.stopReason === 'error') {
          failed = true;
          upstreamStatus = ev.message.upstreamStatus || 0;
        }
      }, ctrl ? ctrl.signal : undefined, stream);

      if (!answer && !failed && budgetHit) {
        // The tool budget ran out before the model wrote anything: still answer, honestly.
        answer = FALLBACK[lang];
        await send('delta', { t: answer });
      }
      if (!answer) {
        await refund(env, subject);
        const code = failed ? (upstreamStatus === 429 ? 'UPSTREAM_BUSY' : 'UPSTREAM_ERROR') : 'EMPTY_ANSWER';
        await send('error', { code, remaining: meta.remaining + 1 });
      } else {
        const picked = pickSources(answer, sources);
        if (picked.length) await send('sources', picked);
        if (failed) await send('error', { code: 'UPSTREAM_ERROR' });
        else await send('done', { rounds: Math.min(rounds, MAX_TOOL_ROUNDS) });
      }
    } catch (_) {
      if (!answer) await refund(env, subject);
      await send('error', { code: 'UPSTREAM_ERROR', ...(answer ? {} : { remaining: meta.remaining + 1 }) });
    } finally {
      if (timer) clearTimeout(timer);
      try { await writer.close(); } catch (_) { /* reader gone */ }
    }
    return { answer, rounds, sources };
  })();
  return { readable, done: run };
}

/**
 * Handles /api/chat and /api/chat/quota. `user` comes from getSessionUser (null = signed out).
 * Returns null for paths it does not own.
 */
export async function handleChat(request, env, cors, user, ctx) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path !== '/api/chat' && path !== '/api/chat/quota') return null;
  const { headers, originAllowed } = cors;
  if (!originAllowed) return json({ error: 'forbidden origin', code: 'FORBIDDEN' }, 403, headers);

  const authenticated = !!user;
  const limit = quotaLimit(env, authenticated);
  const enabled = chatEnabled(env);

  if (path === '/api/chat/quota') {
    if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405, headers);
    try {
      const used = Math.min(limit, await readUsed(env, await subjectKey(request, env, user)));
      return json({ authenticated, limit, used, remaining: Math.max(0, limit - used), enabled }, 200, headers);
    } catch (_) {
      return json({ error: 'database error' }, 500, headers);
    }
  }

  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405, headers);
  if (!enabled) return json({ error: 'assistant is not configured', code: 'CHAT_DISABLED' }, 503, headers);
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) {
    return json({ error: 'expected application/json', code: 'BAD_REQUEST' }, 415, headers);
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: 'payload too large', code: 'BAD_REQUEST' }, 413, headers);
  const body = parseChatBody(text);
  if (body.error) return json({ error: body.error, code: body.code }, body.status, headers);

  let subject;
  try {
    subject = await subjectKey(request, env, user);
    const used = await readUsed(env, subject);
    if (used >= limit) {
      return json({ error: 'daily quota used up', code: authenticated ? 'QUOTA_EXCEEDED' : 'AUTH_REQUIRED', remaining: 0, limit }, 429, headers);
    }
  } catch (_) {
    return json({ error: 'database error' }, 500, headers);
  }

  if (!authenticated) {
    const ok = await verifyTurnstile(env, body.turnstileToken, request.headers.get('CF-Connecting-IP') || '');
    if (!ok) return json({ error: 'turnstile verification failed', code: 'TURNSTILE_FAILED' }, 403, headers);
  }

  let used;
  try {
    used = await consume(env, subject, limit);
  } catch (_) {
    return json({ error: 'database error' }, 500, headers);
  }
  if (used === null) {
    return json({ error: 'daily quota used up', code: authenticated ? 'QUOTA_EXCEEDED' : 'AUTH_REQUIRED', remaining: 0, limit }, 429, headers);
  }

  const meta = { authenticated, limit, used, remaining: Math.max(0, limit - used) };
  const { readable, done } = runAgentStream({ env, ctx, user, body, meta, subject });
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(done);

  return new Response(readable, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': NO_STORE,
      'X-Accel-Buffering': 'no',
    },
  });
}
