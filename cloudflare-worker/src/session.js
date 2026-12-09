/**
 * DataSci Ocean — AI assistant conversations in D1 (v4.2, migrations/0008_chat_sessions_v42.sql).
 *
 *   GET    /api/chat/sessions       -> { available, sessions: [{ id, title, updated_at }] }   (latest 20, unexpired)
 *   GET    /api/chat/sessions/:id   -> { id, title, updated_at, messages: [{ role, content, sources? }] }
 *   DELETE /api/chat/sessions/:id   -> { ok: true }
 *   DELETE /api/chat/sessions       -> { ok: true, deleted: n }   ("delete all my conversations")
 *
 * Ownership: owner_key is 'u:<id>' from the verified dso_session JWT, else 'a:<id>' from the HMAC-signed
 * dso_anon_id cookie (never issued here). Every query is WHERE id = ? AND owner_key = ?, so another reader's
 * session id answers exactly like a missing one: 404. Without any verified identity the list is empty.
 *
 * Atomic Turn Commit (commitTurn): the whole turn — user, every tool_call / tool_result, assistant — is written in
 * one env.DB.batch (a single D1 transaction) with committed = 1, only after the answer finished. seq is assigned
 * inside SQL (MAX(seq) + 1 per statement) so two tabs answering at once cannot collide, and the event inserts only
 * run while the session belongs to the same owner.
 *
 * Lazy TTL Cleanup (cleanupExpired): when a new session starts, src/chat.js runs it in ctx.waitUntil. expires_at
 * slides on every committed turn: anonymous +7 days, signed in +30 days. Expired sessions are never served.
 *
 * Graceful degradation: if migration 0008 is not applied, every function here throws or reports unavailable and
 * src/chat.js falls back to the browser-sent history (v4.1 behaviour).
 */
import { readAnonId } from './auth.js';
import { estimateTokens } from './pricing.js';

export const SESSION_TTL_DAYS = { anon: 7, auth: 30 };
export const MAX_SESSIONS_LISTED = 20;
export const MAX_EVENTS_LOADED = 600;
export const MAX_DISPLAY_MESSAGES = 100;
const MAX_TITLE_CHARS = 60;
const MAX_TOOL_TEXT_CHARS = 24000;
const SESSION_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const NO_STORE = 'private, no-store';

export function isValidSessionId(id) {
  return typeof id === 'string' && SESSION_ID_RE.test(id);
}

export function newSessionId() {
  return crypto.randomUUID();
}

/** 'u:<user id>' | 'a:<anon id>' | null. */
export function ownerKeyOf(user, anonId) {
  if (user && user.id) return `u:${user.id}`;
  if (anonId) return `a:${anonId}`;
  return null;
}

export function ttlDays(ownerKey) {
  return String(ownerKey || '').startsWith('u:') ? SESSION_TTL_DAYS.auth : SESSION_TTL_DAYS.anon;
}

export function sessionTitle(question) {
  const t = String(question || '').replace(/\s+/g, ' ').trim();
  const chars = [...t];
  return chars.length > MAX_TITLE_CHARS ? `${chars.slice(0, MAX_TITLE_CHARS - 1).join('')}…` : t;
}

/** The session row if it exists, belongs to ownerKey and has not expired; else null. Throws if 0008 is missing. */
export async function loadSession(env, ownerKey, id) {
  if (!ownerKey || !isValidSessionId(id)) return null;
  return env.DB.prepare(
    `SELECT id, owner_key, title, lang, compacted_up_to_seq, compacted_summary, updated_at
     FROM chat_sessions WHERE id = ?1 AND owner_key = ?2 AND expires_at > datetime('now')`
  ).bind(id, ownerKey).first();
}

/** Committed events after the compaction checkpoint, in seq order (the latest MAX_EVENTS_LOADED). */
export async function loadEvents(env, id, afterSeq = 0) {
  const res = await env.DB.prepare(
    `SELECT seq, turn_id, role, payload_json, est_tokens FROM (
       SELECT seq, turn_id, role, payload_json, est_tokens FROM chat_events
       WHERE session_id = ?1 AND committed = 1 AND seq > ?2 ORDER BY seq DESC LIMIT ?3
     ) ORDER BY seq ASC`
  ).bind(id, Number(afterSeq) || 0, MAX_EVENTS_LOADED).all();
  return (res && res.results) || [];
}

export async function listSessions(env, ownerKey) {
  if (!ownerKey) return [];
  const res = await env.DB.prepare(
    `SELECT id, title, updated_at FROM chat_sessions
     WHERE owner_key = ?1 AND expires_at > datetime('now')
     ORDER BY updated_at DESC, created_at DESC LIMIT ?2`
  ).bind(ownerKey, MAX_SESSIONS_LISTED).all();
  return ((res && res.results) || []).map((r) => ({ id: r.id, title: r.title, updated_at: r.updated_at }));
}

/** User questions and final answers only (no tool traffic), oldest first. */
export async function sessionMessages(env, id) {
  const res = await env.DB.prepare(
    `SELECT role, payload_json FROM (
       SELECT seq, role, payload_json FROM chat_events
       WHERE session_id = ?1 AND committed = 1 AND role IN ('user', 'assistant') ORDER BY seq DESC LIMIT ?2
     ) ORDER BY seq ASC`
  ).bind(id, MAX_DISPLAY_MESSAGES).all();
  const out = [];
  for (const r of (res && res.results) || []) {
    let p = null;
    try { p = JSON.parse(r.payload_json); } catch (_) { p = null; }
    if (!p || typeof p.text !== 'string') continue;
    const m = { role: r.role, content: p.text };
    if (r.role === 'assistant' && Array.isArray(p.sources) && p.sources.length) m.sources = p.sources.slice(0, 6);
    out.push(m);
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

export async function deleteSession(env, ownerKey, id) {
  if (!ownerKey || !isValidSessionId(id)) return false;
  const own = await env.DB.prepare('SELECT id FROM chat_sessions WHERE id = ?1 AND owner_key = ?2').bind(id, ownerKey).first();
  if (!own) return false;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM chat_events WHERE session_id = ?1 AND EXISTS (SELECT 1 FROM chat_sessions WHERE id = ?1 AND owner_key = ?2)').bind(id, ownerKey),
    env.DB.prepare('DELETE FROM chat_sessions WHERE id = ?1 AND owner_key = ?2').bind(id, ownerKey),
  ]);
  return true;
}

export async function deleteAllSessions(env, ownerKey) {
  if (!ownerKey) return 0;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM chat_sessions WHERE owner_key = ?1').bind(ownerKey).first();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM chat_events WHERE session_id IN (SELECT id FROM chat_sessions WHERE owner_key = ?1)').bind(ownerKey),
    env.DB.prepare('DELETE FROM chat_sessions WHERE owner_key = ?1').bind(ownerKey),
  ]);
  return row ? Number(row.n) || 0 : 0;
}

/** Deletes every expired session and its events. Best effort; returns the number of sessions removed. */
export async function cleanupExpired(env) {
  try {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM chat_sessions WHERE expires_at <= datetime('now')`).first();
    const n = row ? Number(row.n) || 0 : 0;
    if (!n) return 0;
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM chat_events WHERE session_id IN (SELECT id FROM chat_sessions WHERE expires_at <= datetime('now'))`),
      env.DB.prepare(`DELETE FROM chat_sessions WHERE expires_at <= datetime('now')`),
    ]);
    return n;
  } catch (_) {
    return 0;
  }
}

function toolText(msg) {
  const text = (Array.isArray(msg.content) ? msg.content : [])
    .map((c) => (c && c.type === 'text' ? c.text : ''))
    .join('');
  return text.length > MAX_TOOL_TEXT_CHARS ? `${text.slice(0, MAX_TOOL_TEXT_CHARS)}\n[truncated]` : text;
}

/**
 * Events of one finished turn from the messages the agent loop produced in it (assistant / toolResult, in order).
 * The final answer is `answer` (what the reader saw); assistant text that came with tool calls is not repeated.
 */
export function buildTurnEvents({ question, generated, answer, sources }) {
  const events = [{ role: 'user', payload: { text: question } }];
  for (const m of generated || []) {
    if (!m) continue;
    if (m.role === 'assistant' && Array.isArray(m.content)) {
      const calls = m.content.filter((c) => c.type === 'toolCall').map((c) => ({ id: c.id, name: c.name, arguments: c.arguments || {} }));
      if (calls.length) events.push({ role: 'tool_call', payload: { calls } });
    } else if (m.role === 'toolResult') {
      events.push({ role: 'tool_result', payload: { tool_call_id: m.toolCallId, name: m.toolName, text: toolText(m), is_error: !!m.isError } });
    }
  }
  events.push({ role: 'assistant', payload: { text: answer, sources: Array.isArray(sources) ? sources : [] } });
  return events.map((e) => {
    const payload_json = JSON.stringify(e.payload);
    return { role: e.role, payload_json, est_tokens: estimateTokens(e.role === 'tool_call' ? payload_json : e.payload.text || '') };
  });
}

/**
 * Writes one finished turn atomically (one D1 batch = one transaction). Creates the session row when needed and
 * slides expires_at. Returns true when written. Throws on DB errors (the caller degrades to "not persisted").
 */
export async function commitTurn(env, { sessionId, ownerKey, title, lang, turnId, events }) {
  const ttl = `+${ttlDays(ownerKey)} days`;
  const stmts = [
    env.DB.prepare(
      `INSERT INTO chat_sessions (id, owner_key, title, lang, created_at, updated_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, datetime('now'), datetime('now'), datetime('now', ?5))
       ON CONFLICT(id) DO UPDATE SET updated_at = datetime('now'), expires_at = datetime('now', ?5)
       WHERE chat_sessions.owner_key = excluded.owner_key`
    ).bind(sessionId, ownerKey, title || '', lang === 'en' ? 'en' : 'zh-tw', ttl),
  ];
  for (const e of events) {
    stmts.push(env.DB.prepare(
      `INSERT INTO chat_events (session_id, seq, turn_id, role, payload_json, est_tokens, committed, created_at)
       SELECT ?1, COALESCE((SELECT MAX(seq) FROM chat_events WHERE session_id = ?1), 0) + 1, ?2, ?3, ?4, ?5, 1, datetime('now')
       WHERE EXISTS (SELECT 1 FROM chat_sessions WHERE id = ?1 AND owner_key = ?6)`
    ).bind(sessionId, turnId, e.role, e.payload_json, e.est_tokens || 0, ownerKey));
  }
  const results = await env.DB.batch(stmts);
  const written = results.slice(1).reduce((n, r) => n + ((r && r.meta && Number(r.meta.changes)) || 0), 0);
  return written === events.length;
}

/** Stores the compaction checkpoint (never touches chat_events). */
export async function saveCompaction(env, { sessionId, ownerKey, upToSeq, summary }) {
  await env.DB.prepare(
    `UPDATE chat_sessions SET compacted_up_to_seq = ?3, compacted_summary = ?4
     WHERE id = ?1 AND owner_key = ?2 AND compacted_up_to_seq < ?3`
  ).bind(sessionId, ownerKey, Number(upToSeq) || 0, String(summary || '')).run();
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': NO_STORE } });
}

/**
 * Handles /api/chat/sessions[/<id>]. Returns null for other paths. `user` = verified session user or null.
 */
export async function handleSessions(request, env, cors, user) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const m = path.match(/^\/api\/chat\/sessions(?:\/([^/]+))?$/);
  if (!m) return null;
  const { headers, originAllowed } = cors;
  if (!originAllowed) return json({ error: 'forbidden origin', code: 'FORBIDDEN' }, 403, headers);
  const id = m[1] ? decodeURIComponent(m[1]) : '';
  if (m[1] && !isValidSessionId(id)) return json({ error: 'not found', code: 'NOT_FOUND' }, 404, headers);
  let ownerKey = null;
  try {
    ownerKey = ownerKeyOf(user, user ? null : await readAnonId(request, env));
  } catch (_) {
    ownerKey = null;
  }
  const method = request.method;
  try {
    if (!id && method === 'GET') {
      try {
        return json({ available: true, sessions: await listSessions(env, ownerKey) }, 200, headers);
      } catch (_) {
        return json({ available: false, sessions: [] }, 200, headers); // migration 0008 not applied
      }
    }
    if (!id && method === 'DELETE') {
      return json({ ok: true, deleted: await deleteAllSessions(env, ownerKey) }, 200, headers);
    }
    if (id && method === 'GET') {
      const row = await loadSession(env, ownerKey, id);
      if (!row) return json({ error: 'not found', code: 'NOT_FOUND' }, 404, headers);
      return json({ id: row.id, title: row.title, updated_at: row.updated_at, messages: await sessionMessages(env, row.id) }, 200, headers);
    }
    if (id && method === 'DELETE') {
      const ok = await deleteSession(env, ownerKey, id);
      if (!ok) return json({ error: 'not found', code: 'NOT_FOUND' }, 404, headers);
      return json({ ok: true }, 200, headers);
    }
    return json({ error: 'method not allowed' }, 405, headers);
  } catch (_) {
    return json({ error: 'sessions unavailable', code: 'SESSIONS_UNAVAILABLE' }, 503, headers);
  }
}
