/**
 * DataSci Ocean — site-wide AI assistant (v4.1): a stateless pi-agent-core Agent Loop with 8 read-only tools and
 * Weekly Credits.
 *
 *   GET  /api/chat/quota -> { authenticated, tier, percent_remaining, reset_at, limited, enabled }
 *   POST /api/chat       -> text/event-stream
 *        body: { lang: 'zh-tw' | 'en', messages: [{ role, content }], page_context: { page_type, url, lang, slug,
 *                title, active_heading, selected_tag, active_roadmap }, local_done_slugs?: [post keys] (signed-out
 *                readers only), turnstileToken }
 *        (v3 bodies with a top-level `slug` still work: it becomes page_context.slug of a post page.)
 *
 * SSE events sent to the browser:
 *   event: meta     data: { authenticated, tier, percent_remaining, reset_at }   budget once this question started
 *   event: status   data: { tool, label }                             a tool started (soft progress line)
 *   event: delta    data: { t: "<text>" }                             answer chunks
 *   event: sources  data: [{ title, url }]                            site posts the answer actually used
 *   event: done     data: { rounds, percent_remaining, reset_at }     budget after the real cost was charged
 *   event: error    data: { code, percent_remaining? }
 * Neither the API nor the SSE stream ever exposes credits, tokens or dollars: only a 0-100 percentage.
 *
 * Agent loop (src/agent-tools.js, src/system-prompt.js, src/llm-provider.js createProviderStreamFn):
 *   - pi-agent-core runAgentLoop with a per-request tool set; no Durable Objects; history lives in D1 (v4.2).
 *   - at most MAX_TOOL_ROUNDS (10) rounds of tool calls and MAX_CALLS_PER_ROUND (5) parallel calls per round: an
 *     11th round is blocked with a TOOL_BUDGET error result and the loop ends after that turn; an answer is
 *     always sent. Output is capped by LLM_MAX_TOKENS (default 1024) per model call.
 *   - no bash / web_search / web_fetch tool exists; unknown tool names come back as "not found" errors.
 *   - get_reader_progress is bound to the verified session user id (closure), see agent-tools.js.
 *
 * Weekly Credits (D1 table chat_credits, migrations/0007_chat_credits_v41.sql; 1 credit = 0.0001 USD, see
 * src/pricing.js). Weeks are ISO weeks (YYYY-Www, reset Monday 00:00 UTC):
 *   - signed in (valid dso_session): subject 'u:<user id>', WEEKLY_CREDITS_AUTH (500) or, for users.tier = 'pro',
 *     WEEKLY_CREDITS_PRO (3,000). Used up: 429 QUOTA_EXCEEDED.
 *   - anonymous: Cloudflare Turnstile (when TURNSTILE_SECRET_KEY is set), then two layers:
 *       1. subject 'a:<anon id>' from the HMAC-signed HttpOnly dso_anon_id cookie (7 days, src/auth.js), issued on
 *          the first quota call or on the first question that passes Turnstile: WEEKLY_CREDITS_ANON (250) a week
 *          and at most DAILY_REQ_ANON (5) questions a UTC day, so readers behind one IP never share a budget;
 *       2. an IP group 'ipgrp:<sha256(ip | week | salt)>' capped at IP_GROUP_MULTIPLIER (5) x 250 = 1,250 credits a
 *          week, so reopening private windows (new cookies) cannot mint unlimited budget. The raw IP is never
 *          stored. Used up: 429 AUTH_REQUIRED (the drawer then offers sign-in).
 *   - each question first reserves 1 credit (atomic, conditional UPSERT); when the answer is done the real cost of
 *     every model call of the turn (provider usage, else a conservative token estimate) is charged. A question
 *     that never produces an answer (every route down, empty answer) is fully refunded.
 *
 * v4.2 conversations (src/session.js, src/context-manager.js, migrations/0008_chat_sessions_v42.sql):
 *   - body.session_id (optional): a conversation of the same verified owner ('u:<id>' or 'a:<dso_anon_id>'). Its
 *     committed chat_events (after the compaction checkpoint) become the history, through the History Sanitizer;
 *     the browser-sent messages are then ignored except the new question. Unknown, expired or foreign ids silently
 *     start a new session (a fresh server-side id; nothing of the other session is read).
 *   - every model call goes through transformContext = View-time Tool Output Pruning (> 5 model calls old and
 *     > 2,000 tokens -> placeholder; tool_call name + arguments kept).
 *   - at turn start, history + question > CHAT_COMPACT_THRESHOLD (32,000) tokens -> all but the last 2 turns are
 *     summarised once into chat_sessions.compacted_summary / compacted_up_to_seq (SSE status tool 'compact').
 *   - Atomic Turn Commit: only a finished answer (event done) is written, in one D1 batch with committed = 1. An
 *     interrupted turn (client gone -> abort, timeout -> error INTERRUPTED, upstream error) writes nothing.
 *     done carries { session_id, persisted } when it was stored.
 *   - migration 0008 missing: no persistence, the browser's last 4 rounds are the history (v4.1 behaviour).
 * Chat content is stored only there (7 days anonymous / 30 days signed in after the last turn, deletable through
 * /api/chat/sessions) and never logged. Every response of this route is Cache-Control: private, no-store.
 */

import { runAgentLoop } from '@earendil-works/pi-agent-core';
import { isValidPostKey } from './progress.js';
import { readAnonId, issueAnonId } from './auth.js';
import { isConfigured, agentModel, createProviderStreamFn } from './llm-provider.js';
import { createAgentTools, TOOL_LABELS } from './agent-tools.js';
import { buildAgentSystemPrompt, sanitizePageContext } from './system-prompt.js';
import { estimateTokens, usageCredits, roundCredits } from './pricing.js';
import {
  handleSessions, isValidSessionId, loadSession, loadEvents, newSessionId, commitTurn, buildTurnEvents,
  saveCompaction, cleanupExpired, sessionTitle,
} from './session.js';
import {
  sanitizeHistory, turnsToMessages, piAssistantMessage, createTransformContext, planCompaction, summarizeTurns,
  COMPACT_MAX_OUTPUT_TOKENS,
} from './context-manager.js';

export const MAX_QUESTION_CHARS = 600;
export const MAX_HISTORY_ROUNDS = 4;
export const MAX_TOOL_ROUNDS = 10;
export const MAX_CALLS_PER_ROUND = 5;
export const WEEKLY_CREDITS = { anon: 250, free: 500, pro: 3000 };
export const DAILY_REQ_ANON = 5;
export const IP_GROUP_MULTIPLIER = 5;
const MAX_HISTORY_MSG_CHARS = 2400;
const MAX_BODY_BYTES = 48 * 1024;
const MAX_LOCAL_DONE = 400;
const MAX_SOURCES = 6;
const AGENT_TIMEOUT_MS = 90000;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const NO_STORE = 'private, no-store';

function json(body, status, headers, cookies = []) {
  const h = new Headers({ ...headers, 'Content-Type': 'application/json', 'Cache-Control': NO_STORE });
  cookies.forEach((c) => h.append('Set-Cookie', c));
  return new Response(JSON.stringify(body), { status, headers: h });
}

function intVar(value, fallback, max = 1000000) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
}

/** Weekly / daily limits from [vars] (WEEKLY_CREDITS_ANON / _AUTH / _PRO, DAILY_REQ_ANON, CHAT_IP_GROUP_MULTIPLIER). */
export function creditLimits(env) {
  const anon = intVar(env.WEEKLY_CREDITS_ANON, WEEKLY_CREDITS.anon);
  return {
    anon,
    free: intVar(env.WEEKLY_CREDITS_AUTH, WEEKLY_CREDITS.free),
    pro: intVar(env.WEEKLY_CREDITS_PRO, WEEKLY_CREDITS.pro),
    dailyAnon: intVar(env.DAILY_REQ_ANON, DAILY_REQ_ANON, 1000),
    ipGroup: anon * intVar(env.CHAT_IP_GROUP_MULTIPLIER, IP_GROUP_MULTIPLIER, 1000),
  };
}

export function chatEnabled(env) {
  return String(env.CHAT_ENABLED || 'true').toLowerCase() !== 'false' && isConfigured(env);
}

export function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** ISO 8601 week of a date, e.g. '2026-W50' (weeks start Monday, UTC). */
export function isoWeek(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Next Monday 00:00 UTC (ISO string): when the weekly budget resets. */
export function weekResetAt(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + (8 - day));
  return d.toISOString();
}

/** Next 00:00 UTC (ISO string): when the anonymous daily question cap resets. */
export function dayResetAt(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return d.toISOString();
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Salted, weekly-rotating IP group key; the raw IP is never stored. */
export async function ipGroupKey(request, env, week = isoWeek()) {
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Real-IP') || 'unknown';
  const salt = env.CHAT_IP_SALT || env.JWT_SECRET || 'datasciocean';
  return `ipgrp:${(await sha256Hex(`${ip}|${week}|${salt}`)).slice(0, 40)}`;
}

async function userTier(env, user) {
  try {
    const row = await env.DB.prepare('SELECT tier FROM users WHERE id = ?1').bind(user.id).first();
    return row && row.tier === 'pro' ? 'pro' : 'free';
  } catch (_) {
    return 'free'; // users.tier not migrated yet (migrations/0007)
  }
}

/**
 * Who is asking. { authenticated, tier: 'anon' | 'free' | 'pro', subject, limit, ipGroup?, anonId?, cookies: [] }.
 * opts.issue: mint a dso_anon_id for an anonymous reader without one (quota call, or after Turnstile passed).
 * Without a cookie and without issue, the subject is null: a brand-new reader whose own budget is untouched.
 */
export async function identify(request, env, user, { issue = false, now = new Date() } = {}) {
  const limits = creditLimits(env);
  if (user) {
    const tier = await userTier(env, user);
    return { authenticated: true, tier, subject: `u:${user.id}`, limit: tier === 'pro' ? limits.pro : limits.free, cookies: [] };
  }
  const ident = { authenticated: false, tier: 'anon', subject: null, limit: limits.anon, ipGroup: await ipGroupKey(request, env, isoWeek(now)), cookies: [] };
  let anonId = await readAnonId(request, env);
  if (!anonId && issue) {
    const fresh = await issueAnonId(request, env);
    anonId = fresh.id;
    ident.cookies.push(fresh.cookie);
  }
  if (anonId) { ident.anonId = anonId; ident.subject = `a:${anonId}`; }
  return ident;
}

async function readRow(env, subject, period) {
  if (!subject) return { credits_used: 0, requests: 0 };
  const row = await env.DB.prepare('SELECT credits_used, requests FROM chat_credits WHERE subject_key = ?1 AND period = ?2').bind(subject, period).first();
  return row || { credits_used: 0, requests: 0 };
}

/**
 * Budget view for the API: { percent_remaining (0-100), reset_at, limited: null | 'daily' | 'weekly' }.
 * Anonymous readers get the smaller of their own budget and what is left in their IP group.
 */
export async function budgetStatus(env, ident, now = new Date()) {
  const limits = creditLimits(env);
  const week = isoWeek(now);
  const own = await readRow(env, ident.subject, week);
  let left = Math.max(0, ident.limit - own.credits_used);
  let limited = null;
  let resetAt = weekResetAt(now);
  if (!ident.authenticated) {
    const group = await readRow(env, ident.ipGroup, week);
    left = Math.min(left, Math.max(0, limits.ipGroup - group.credits_used));
    const day = await readRow(env, ident.subject, utcDay(now));
    if (left > 0 && day.requests >= limits.dailyAnon) { limited = 'daily'; resetAt = dayResetAt(now); }
  }
  if (left <= 0) limited = 'weekly';
  let percent = ident.limit > 0 ? Math.round((left / ident.limit) * 100) : 0;
  if (left > 0 && percent === 0) percent = 1;
  if (left < ident.limit && percent === 100) percent = 99;
  if (limited) percent = limited === 'daily' ? percent : 0;
  return { percent_remaining: Math.max(0, Math.min(100, percent)), reset_at: resetAt, limited };
}

/** +1 request / +credits on (subject, period) only while `column` stays under `cap`. Returns the row or null. */
async function bump(env, subject, period, cap, column) {
  return env.DB.prepare(
    `INSERT INTO chat_credits (subject_key, period, credits_used, requests, updated_at)
     VALUES (?1, ?2, 1, 1, datetime('now'))
     ON CONFLICT(subject_key, period) DO UPDATE SET
       credits_used = credits_used + 1,
       requests = requests + 1,
       updated_at = datetime('now')
     WHERE chat_credits.${column} < ?3
     RETURNING credits_used, requests`
  ).bind(subject, period, cap).first();
}

async function unbump(env, subject, period, credits = 1) {
  try {
    await env.DB.prepare(
      `UPDATE chat_credits SET credits_used = MAX(credits_used - ?3, 0), requests = MAX(requests - 1, 0), updated_at = datetime('now')
       WHERE subject_key = ?1 AND period = ?2`
    ).bind(subject, period, credits).run();
  } catch (_) { /* best effort */ }
}

/**
 * Atomically reserves 1 credit (and one daily question for anonymous readers) before the model runs.
 * Returns { ok: true, periods } or { ok: false, limited: 'daily' | 'weekly' }. Partial reservations are undone.
 */
export async function reserveCredit(env, ident, now = new Date()) {
  const limits = creditLimits(env);
  const week = isoWeek(now);
  const day = utcDay(now);
  const done = [];
  const undo = async () => { for (const [s, p] of done) await unbump(env, s, p); };
  if (!ident.authenticated) {
    const d = await bump(env, ident.subject, day, limits.dailyAnon, 'requests');
    if (!d || d.requests > limits.dailyAnon) { if (d) done.push([ident.subject, day]); await undo(); return { ok: false, limited: 'daily' }; }
    done.push([ident.subject, day]);
    const g = await bump(env, ident.ipGroup, week, limits.ipGroup, 'credits_used');
    if (!g || g.credits_used > limits.ipGroup) { if (g) done.push([ident.ipGroup, week]); await undo(); return { ok: false, limited: 'weekly' }; }
    done.push([ident.ipGroup, week]);
  }
  const w = await bump(env, ident.subject, week, ident.limit, 'credits_used');
  if (!w || w.credits_used > ident.limit) { if (w) done.push([ident.subject, week]); await undo(); return { ok: false, limited: 'weekly' }; }
  done.push([ident.subject, week]);
  if (w.credits_used === 1 && w.requests === 1) {
    // A new week for this subject: drop rows nobody needs any more (daily rows, past weeks).
    try { await env.DB.prepare(`DELETE FROM chat_credits WHERE updated_at < datetime('now', '-21 days')`).run(); } catch (_) { /* best effort */ }
    try { await env.DB.prepare(`DELETE FROM chat_usage WHERE day < date('now', '-7 days')`).run(); } catch (_) { /* legacy table */ }
  }
  return { ok: true, week, day };
}

/** Charges the rest of a finished answer (`extra` credits beyond the 1 reserved) to the reader and its IP group. */
export async function settleCredits(env, ident, reservation, extra) {
  const n = Math.max(0, Math.floor(extra));
  if (!n) return;
  const stmt = `UPDATE chat_credits SET credits_used = credits_used + ?3, updated_at = datetime('now') WHERE subject_key = ?1 AND period = ?2`;
  try {
    await env.DB.prepare(stmt).bind(ident.subject, reservation.week, n).run();
    if (!ident.authenticated) await env.DB.prepare(stmt).bind(ident.ipGroup, reservation.week, n).run();
  } catch (_) { /* best effort: the answer was already delivered */ }
}

/** Gives back a reservation of a question that produced no answer. */
export async function refundCredit(env, ident, reservation) {
  await unbump(env, ident.subject, reservation.week);
  if (!ident.authenticated) {
    await unbump(env, ident.ipGroup, reservation.week);
    await unbump(env, ident.subject, reservation.day, 0);
  }
}

export async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) return true; // not configured: rely on the credit limits alone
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
    sessionId: isValidSessionId(body.session_id) ? body.session_id : '',
    turnstileToken: typeof body.turnstileToken === 'string' ? body.turnstileToken : '',
  };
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
  return { ...piAssistantMessage(model, [{ type: 'text', text }]), timestamp: Date.now() };
}

/**
 * Opens the conversation for this question. Returns { available: false } when there is no verified owner, no D1
 * or no migration 0008; else { available, id, isNew, ownerKey, title, turns, compactedUpToSeq, compactedSummary,
 * dropped }. A requested id that is unknown, expired or someone else's yields a new session with a fresh id.
 */
export async function openChatSession(env, ownerKey, requestedId) {
  if (!ownerKey || !env || !env.DB) return { available: false };
  try {
    const row = requestedId ? await loadSession(env, ownerKey, requestedId) : null;
    if (!row) {
      await env.DB.prepare('SELECT 1 FROM chat_sessions LIMIT 1').first(); // throws without migration 0008
      return { available: true, id: newSessionId(), isNew: true, ownerKey, title: '', turns: [], compactedUpToSeq: 0, compactedSummary: '', dropped: 0 };
    }
    const rows = await loadEvents(env, row.id, row.compacted_up_to_seq);
    const { turns, dropped } = sanitizeHistory(rows);
    return {
      available: true, id: row.id, isNew: false, ownerKey, title: row.title, turns,
      compactedUpToSeq: Number(row.compacted_up_to_seq) || 0, compactedSummary: row.compacted_summary || '', dropped,
    };
  } catch (_) {
    return { available: false };
  }
}

const COMPACT_LABEL = { 'zh-tw': '整理先前的對話…', en: 'Condensing earlier messages…' };

const FALLBACK = {
  'zh-tw': '我查了好幾輪資料還沒找到足夠的內容，換個更具體的問法再問我一次好嗎？',
  en: 'I looked this up several times without enough to go on. Could you ask again more specifically?',
};

/**
 * Runs one agent turn and streams it. Exported for tests. Returns { readable, done: Promise<{ answer, rounds,
 * sources, credits, calls, usage }> }. `ident` / `reservation` come from identify() / reserveCredit(); without them
 * (unit tests) nothing is charged. streamFn overrides the provider (tests).
 */
export function runAgentStream({ env, ctx, user, body, meta, ident = null, reservation = null, streamFn, now, session = null }) {
  const lang = body.lang;
  const model = agentModel(env);
  const tools = createAgentTools({ env, ctx, verifiedUserId: user ? user.id : null, localDoneSlugs: user ? [] : body.localDone, lang });
  const stream = streamFn || createProviderStreamFn(env, { tier: meta && meta.tier ? meta.tier : (user ? 'free' : 'anon') });
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  let clientGone = false;
  let ctrl = null;
  const send = (ev, data) => writer.write(encoder.encode(sseEvent(ev, data))).catch(() => {
    // The reader went away (tab closed, network lost): stop the turn; it will not be committed.
    clientGone = true;
    if (ctrl && !ctrl.signal.aborted) ctrl.abort();
  });
  const charging = !!(ident && reservation && env && env.DB);
  const sess = session && session.available ? session : null;
  const pruneStats = {};

  const run = (async () => {
    let answer = '';
    let rounds = 0;
    let failed = false;
    let upstreamStatus = 0;
    let creditsFloat = 0;
    let calls = 0;
    const usage = []; // [{ model, input, output, reported }] one per model call
    const sources = [];
    const roundOf = new WeakMap(); // assistant message -> round number
    const callsInRound = new Map();
    let budgetHit = false;
    let toolTurns = 0; // assistant turns that asked for tools (status events stop after the budget)
    let startsInTurn = 0;
    ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), AGENT_TIMEOUT_MS) : null;
    let persisted = false;
    let compacted = false;
    const meter = (msg) => {
      // Real usage when the provider reported it, else a conservative estimate of what was sent / received.
      calls += 1;
      const out = (msg.content || []).map((c) => (c.type === 'text' ? c.text : c.type === 'toolCall' ? `${c.name}${JSON.stringify(c.arguments || {})}` : '')).join('');
      const u = msg.usage || {};
      const one = {
        model: msg.model || model.id,
        input: u.input > 0 ? u.input : (msg.estInputTokens || 0),
        output: u.output > 0 ? u.output : estimateTokens(out),
        reported: u.input > 0 || u.output > 0,
      };
      usage.push(one);
      creditsFloat += usageCredits({ model: one.model, inputTokens: one.input, outputTokens: one.output });
    };
    try {
      await send('meta', meta);
      let completedCount = body.localDone.length;
      if (user) {
        try {
          const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_progress WHERE user_id = ?1 AND completed = 1').bind(user.id).first();
          completedCount = row ? row.n || 0 : 0;
        } catch (_) { completedCount = 0; }
      }
      const question = body.messages[body.messages.length - 1].content;
      const readerState = { signed_in: !!user, completed_count: completedCount, quota_percent: meta && typeof meta.percent_remaining === 'number' ? meta.percent_remaining : undefined };
      const makeSystem = (compactedMemory) => ({
        role: 'system',
        content: buildAgentSystemPrompt({ lang, pageContext: body.pageContext, readerState, compactedMemory }),
        timestamp: 0,
      });
      let memory = sess ? sess.compactedSummary : '';
      let turns = sess ? sess.turns : [];
      if (sess && turns.length) {
        // 32K Auto-Compaction Checkpoint: fold all but the last 2 turns into <compacted_memory>.
        const plan = planCompaction({ env, systemMessage: makeSystem(memory), turns, question, model });
        if (plan) {
          await send('status', { tool: 'compact', label: COMPACT_LABEL[lang] });
          const summaryStream = streamFn || createProviderStreamFn({ ...env, LLM_MAX_TOKENS: String(COMPACT_MAX_OUTPUT_TOKENS) }, { tier: meta && meta.tier ? meta.tier : (user ? 'free' : 'anon') });
          const { summary, message } = await summarizeTurns({ stream: summaryStream, model, lang, turns: plan.summarize, previousSummary: memory, signal: ctrl ? ctrl.signal : undefined });
          if (message && message.stopReason !== 'error') meter(message);
          try {
            await saveCompaction(env, { sessionId: sess.id, ownerKey: sess.ownerKey, upToSeq: plan.upToSeq, summary });
            sess.compactedUpToSeq = plan.upToSeq;
            sess.compactedSummary = summary;
          } catch (_) { /* best effort: still use the summary for this turn */ }
          memory = summary;
          turns = plan.keep;
          compacted = true;
        }
      }
      const historyMessages = sess && !sess.isNew
        ? turnsToMessages(turns, model)
        : body.messages.slice(0, -1).map((m) => (m.role === 'user' ? { role: 'user', content: m.content, timestamp: Date.now() } : piAssistant(model, m.content)));
      const prompts = [makeSystem(memory), ...historyMessages, { role: 'user', content: question, timestamp: Date.now() }];
      const config = {
        model,
        transformContext: createTransformContext(env, pruneStats),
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
      const loopMessages = await runAgentLoop(prompts, { messages: [], tools }, config, async (ev) => {
        if (ev.type === 'message_end' && ev.message && ev.message.role === 'assistant') {
          if (ev.message.stopReason !== 'error') meter(ev.message);
          if (ev.message.content.some((c) => c.type === 'toolCall')) {
            toolTurns += 1;
            startsInTurn = 0;
          }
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
      const generated = (loopMessages || []).slice(prompts.length);
      const interrupted = clientGone || !!(ctrl && ctrl.signal.aborted);

      if (!answer && !failed && !interrupted && budgetHit) {
        // The tool budget ran out before the model wrote anything: still answer, honestly.
        answer = FALLBACK[lang];
        await send('delta', { t: answer });
      }
      if (!answer) {
        if (charging) await refundCredit(env, ident, reservation);
        const code = interrupted ? 'INTERRUPTED' : failed ? (upstreamStatus === 429 ? 'UPSTREAM_BUSY' : 'UPSTREAM_ERROR') : 'EMPTY_ANSWER';
        const after = charging ? await budgetStatus(env, ident, now).catch(() => null) : null;
        await send('error', { code, ...(after ? { percent_remaining: after.percent_remaining } : {}) });
      } else {
        const credits = roundCredits(creditsFloat, 1);
        if (charging) await settleCredits(env, ident, reservation, credits - 1);
        const after = charging ? await budgetStatus(env, ident, now).catch(() => null) : null;
        const picked = pickSources(answer, sources);
        const complete = !failed && !interrupted;
        if (complete && sess) {
          // Atomic Turn Commit: the whole turn in one D1 batch, only now that the answer is complete.
          try {
            persisted = await commitTurn(env, {
              sessionId: sess.id, ownerKey: sess.ownerKey, title: sess.title || sessionTitle(question), lang,
              turnId: newSessionId(), events: buildTurnEvents({ question, generated, answer, sources: picked }),
            });
          } catch (_) { persisted = false; }
          // Lazy TTL Cleanup: a new session started, so purge expired ones (after our own batch, off the hot path).
          if (sess.isNew && ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(cleanupExpired(env));
        }
        if (picked.length) await send('sources', picked);
        if (!complete) await send('error', { code: interrupted ? 'INTERRUPTED' : 'UPSTREAM_ERROR', ...(after ? { percent_remaining: after.percent_remaining } : {}) });
        else {
          await send('done', {
            rounds: Math.min(rounds, MAX_TOOL_ROUNDS),
            ...(after ? { percent_remaining: after.percent_remaining, reset_at: after.reset_at } : {}),
            ...(persisted ? { session_id: sess.id, persisted: true } : {}),
          });
        }
        return { answer, rounds, sources, credits, calls, usage, persisted, sessionId: persisted ? sess.id : null, generated, pruned: pruneStats.maxPruned || 0, compacted };
      }
    } catch (_) {
      if (!answer && charging) await refundCredit(env, ident, reservation);
      else if (answer && charging) await settleCredits(env, ident, reservation, roundCredits(creditsFloat, 1) - 1);
      await send('error', { code: 'UPSTREAM_ERROR' });
    } finally {
      if (timer) clearTimeout(timer);
      try { await writer.close(); } catch (_) { /* reader gone */ }
    }
    return { answer, rounds, sources, credits: answer ? roundCredits(creditsFloat, 1) : 0, calls, usage, persisted, sessionId: null, pruned: pruneStats.maxPruned || 0, compacted };
  })();
  return { readable, done: run };
}

function limitedResponse(ident, status, headers, extraCookies = []) {
  const code = ident.authenticated ? 'QUOTA_EXCEEDED' : 'AUTH_REQUIRED';
  return json({
    error: status.limited === 'daily' ? 'daily question limit reached' : 'weekly quota used up',
    code, limited: status.limited || 'weekly', percent_remaining: status.limited === 'daily' ? status.percent_remaining : 0, reset_at: status.reset_at,
  }, 429, headers, [...ident.cookies, ...extraCookies]);
}

/**
 * Handles /api/chat and /api/chat/quota. `user` comes from getSessionUser (null = signed out).
 * Returns null for paths it does not own.
 */
export async function handleChat(request, env, cors, user, ctx) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path === '/api/chat/sessions' || path.startsWith('/api/chat/sessions/')) return handleSessions(request, env, cors, user);
  if (path !== '/api/chat' && path !== '/api/chat/quota') return null;
  const { headers, originAllowed } = cors;
  if (!originAllowed) return json({ error: 'forbidden origin', code: 'FORBIDDEN' }, 403, headers);

  const authenticated = !!user;
  const enabled = chatEnabled(env);
  const now = new Date();

  if (path === '/api/chat/quota') {
    if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405, headers);
    try {
      const ident = await identify(request, env, user, { issue: enabled, now });
      const st = await budgetStatus(env, ident, now);
      return json({ authenticated, tier: ident.tier, percent_remaining: st.percent_remaining, reset_at: st.reset_at, limited: st.limited, enabled }, 200, headers, ident.cookies);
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

  // 1. Who is asking, and is anything left? (before Turnstile and before any model call)
  let ident;
  try {
    ident = await identify(request, env, user, { issue: false, now });
    const st = await budgetStatus(env, ident, now);
    if (st.limited) return limitedResponse(ident, st, headers);
  } catch (_) {
    return json({ error: 'database error' }, 500, headers);
  }

  // 2. Anonymous: Turnstile, then make sure the reader has its own signed id.
  if (!authenticated) {
    const ok = await verifyTurnstile(env, body.turnstileToken, request.headers.get('CF-Connecting-IP') || '');
    if (!ok) return json({ error: 'turnstile verification failed', code: 'TURNSTILE_FAILED' }, 403, headers);
    if (!ident.subject) {
      try { ident = await identify(request, env, user, { issue: true, now }); } catch (_) { return json({ error: 'database error' }, 500, headers); }
    }
  }

  // 3. Reserve 1 credit atomically (also the anonymous daily question and the IP group).
  let reservation;
  let st;
  try {
    reservation = await reserveCredit(env, ident, now);
    if (!reservation.ok) return limitedResponse(ident, { ...(await budgetStatus(env, ident, now)), limited: reservation.limited }, headers);
    st = await budgetStatus(env, ident, now);
  } catch (_) {
    return json({ error: 'database error' }, 500, headers);
  }

  const meta = { authenticated, tier: ident.tier, percent_remaining: st.percent_remaining, reset_at: st.reset_at };
  // 4. The conversation (v4.2): owner = the same verified subject that pays for the question.
  const session = await openChatSession(env, ident.subject, body.sessionId);
  const { readable, done } = runAgentStream({ env, ctx, user, body, meta, ident, reservation, now, session });
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(done);

  const h = new Headers({
    ...headers,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': NO_STORE,
    'X-Accel-Buffering': 'no',
  });
  ident.cookies.forEach((c) => h.append('Set-Cookie', c));
  return new Response(readable, { status: 200, headers: h });
}
