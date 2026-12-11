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
 * Weekly Credits (src/credits.js; D1 table chat_credits, migrations/0007_chat_credits_v41.sql; 1 credit = 0.0001 USD,
 * see src/pricing.js). Weeks are ISO weeks (YYYY-Www, reset Monday 00:00 UTC):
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
 * Input Guardrail (src/guardrail.js): Layer 1 rules right after the body is validated (before quota, Turnstile and
 * any reservation), Layer 2 Groq Prompt Guard 2 after the quota check and Turnstile, before the credit is reserved.
 * A blocked question gets 400 { code: 'INPUT_BLOCKED' | 'INPUT_REJECTED', reason }: no credit, no main model
 * call, nothing written to D1. Layer 2 fails open (disabled, no key, timeout, non-2xx, non-numeric answer).
 * Chat content is stored only there (7 days anonymous / 30 days signed in after the last turn, deletable through
 * /api/chat/sessions) and never logged. Every response of this route is Cache-Control: private, no-store.
 */

import { runAgentLoop } from '@earendil-works/pi-agent-core';
import { isValidPostKey } from './progress.js';
import { isConfigured, agentModel, createProviderStreamFn } from './llm-provider.js';
import { createAgentTools, TOOL_LABELS, MAX_LOCAL_DONE } from './agent-tools.js';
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
import { identify, budgetStatus, reserveCredit, settleCredits, refundCredit } from './credits.js';
import { NO_STORE, privateJson as json, readBodyText } from './util.js';
import { checkInputRules, classifyPromptGuard } from './guardrail.js';

// Weekly Credits live in src/credits.js; re-exported so existing importers of chat.js keep working.
export {
  WEEKLY_CREDITS, DAILY_REQ_ANON, IP_GROUP_MULTIPLIER, creditLimits, utcDay, isoWeek, weekResetAt, dayResetAt,
  ipGroupKey, identify, budgetStatus, reserveCredit, settleCredits, refundCredit,
} from './credits.js';

export const MAX_QUESTION_CHARS = 600;
export const MAX_HISTORY_ROUNDS = 4;
export const MAX_TOOL_ROUNDS = 10;
export const MAX_CALLS_PER_ROUND = 5;
const MAX_HISTORY_MSG_CHARS = 2400;
const MAX_BODY_CHARS = 48 * 1024;
const MAX_BODY_BYTES = MAX_BODY_CHARS * 3; // UTF-8 worst case per UTF-16 unit: every accepted body still fits
const MAX_SOURCES = 6;
const AGENT_TIMEOUT_MS = 90000;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function chatEnabled(env) {
  return String(env.CHAT_ENABLED || 'true').toLowerCase() !== 'false' && isConfigured(env);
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
  const tier = meta && meta.tier ? meta.tier : (user ? 'free' : 'anon');
  const stream = streamFn || createProviderStreamFn(env, { tier });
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
  const percentOf = (after) => (after ? { percent_remaining: after.percent_remaining } : {});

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
          const summaryStream = streamFn || createProviderStreamFn({ ...env, LLM_MAX_TOKENS: String(COMPACT_MAX_OUTPUT_TOKENS) }, { tier });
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
        await send('error', { code, ...percentOf(after) });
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
        if (!complete) await send('error', { code: interrupted ? 'INTERRUPTED' : 'UPSTREAM_ERROR', ...percentOf(after) });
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

function guardrailResponse(verdict, headers, cookies = []) {
  return json({ error: 'input not accepted', code: verdict.code, reason: verdict.reason }, 400, headers, cookies);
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
  const read = await readBodyText(request, MAX_BODY_BYTES);
  if (read.tooLarge || read.text.length > MAX_BODY_CHARS) return json({ error: 'payload too large', code: 'BAD_REQUEST' }, 413, headers);
  const body = parseChatBody(read.text);
  if (body.error) return json({ error: body.error, code: body.code }, body.status, headers);

  // 0. Input Guardrail, Layer 1: deterministic rules (spam, unambiguous injection), no I/O at all.
  const question = body.messages[body.messages.length - 1].content;
  const ruled = checkInputRules(question);
  if (ruled) return guardrailResponse(ruled, headers);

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

  // 2b. Input Guardrail, Layer 2: Groq Prompt Guard 2 (fail-open), still before anything is reserved or stored.
  const guard = await classifyPromptGuard(env, question);
  if (guard.checked && guard.blocked) return guardrailResponse({ code: 'INPUT_BLOCKED', reason: 'prompt_injection' }, headers, ident.cookies);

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
