/**
 * DataSci Ocean — cross-device learning progress (v2), signed-in readers only.
 *
 *   GET  /api/progress        -> { posts, count }                full progress table of the session user
 *   PUT  /api/progress        -> { ok, saved }                    upsert the given posts (Mark as Done / quiz)
 *   POST /api/progress/merge  -> { posts, count, merged: true }   union-merge localStorage with D1 and return the result
 *
 * The wire format mirrors localStorage['dso-learning-v1'].posts so the browser can use it as-is:
 *   { '<section>/<slug>': { done, doneAt, quiz: { best, total, perfect, attempts } | null } }
 *
 * Merge rule (per post): completed = local || remote, quiz_best_score = max, quiz_aced = local || remote,
 * quiz_attempts = max, quiz_total = whichever is known, completed_at = the earliest known completion.
 */

import { json, readBodyText } from './util.js';

export const MAX_ENTRIES = 500;
// Rows one account may hold in user_progress (the site has far fewer posts): stops a signed-in client from
// growing D1 without bound with made-up post keys, 500 at a time.
export const MAX_ROWS_PER_USER = 2000;
const MAX_BODY_CHARS = 256 * 1024;
// UTF-8 needs at most 3 bytes per UTF-16 code unit, so every body under MAX_BODY_CHARS still fits.
const MAX_BODY_BYTES = MAX_BODY_CHARS * 3;
const MAX_SCORE = 100;
const POST_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*){0,2}$/;

export function isValidPostKey(key) {
  return typeof key === 'string' && key.length <= 140 && POST_KEY_RE.test(key) && !key.includes('..');
}

function clampInt(v, max) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
}

function cleanIso(v) {
  if (typeof v !== 'string' || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Normalised entry in the row-like internal shape, or null if `raw` is not an object. */
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const q = raw.quiz && typeof raw.quiz === 'object' ? raw.quiz : null;
  const total = q ? clampInt(q.total, MAX_SCORE) : 0;
  const best = q ? Math.min(clampInt(q.best, MAX_SCORE), total || MAX_SCORE) : 0;
  const completed = !!raw.done;
  return {
    completed,
    completedAt: completed ? cleanIso(raw.doneAt) : null,
    best,
    total,
    aced: !!(q && (q.perfect || (total > 0 && best === total))),
    attempts: q ? clampInt(q.attempts, 10000) : 0,
  };
}

function earliest(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

/** Union merge of two normalised entries (either may be null). */
export function mergeEntry(local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  const completed = local.completed || remote.completed;
  return {
    completed,
    completedAt: completed
      ? earliest(local.completed ? local.completedAt : null, remote.completed ? remote.completedAt : null)
      : null,
    best: Math.max(local.best, remote.best),
    total: Math.max(local.total, remote.total),
    aced: local.aced || remote.aced,
    attempts: Math.max(local.attempts, remote.attempts),
  };
}

function rowToEntry(row) {
  return {
    completed: !!row.completed,
    completedAt: row.completed_at || null,
    best: row.quiz_best_score || 0,
    total: row.quiz_total || 0,
    aced: !!row.quiz_aced,
    attempts: row.quiz_attempts || 0,
  };
}

/** Internal entry -> the localStorage wire shape. */
export function toWire(e) {
  const hasQuiz = e.total > 0 || e.best > 0 || e.attempts > 0 || e.aced;
  return {
    done: !!e.completed,
    doneAt: e.completedAt || null,
    quiz: hasQuiz ? { best: e.best, total: e.total, perfect: !!e.aced, attempts: e.attempts } : null,
  };
}

function sameEntry(a, b) {
  return !!a && !!b && a.completed === b.completed && (a.completedAt || null) === (b.completedAt || null) &&
    a.best === b.best && a.total === b.total && a.aced === b.aced && a.attempts === b.attempts;
}

async function readAll(env, userId) {
  const res = await env.DB.prepare(
    `SELECT post_key, completed, completed_at, quiz_best_score, quiz_total, quiz_aced, quiz_attempts
     FROM user_progress WHERE user_id = ?1`
  ).bind(userId).all();
  const map = new Map();
  ((res && res.results) || []).forEach((row) => map.set(row.post_key, rowToEntry(row)));
  return map;
}

function wireMap(map) {
  const posts = {};
  [...map.keys()].sort().forEach((k) => { posts[k] = toWire(map.get(k)); });
  return posts;
}

async function runBatched(env, statements) {
  for (let i = 0; i < statements.length; i += 50) {
    await env.DB.batch(statements.slice(i, i + 50));
  }
}

// PUT: the browser's latest state for these posts. `completed` follows the reader (so "not done" can be
// synced), quiz results only ever improve.
const PUT_SQL = `INSERT INTO user_progress
    (user_id, post_key, completed, completed_at, quiz_best_score, quiz_total, quiz_aced, quiz_attempts, updated_at)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'))
  ON CONFLICT(user_id, post_key) DO UPDATE SET
    completed = excluded.completed,
    completed_at = CASE WHEN excluded.completed = 0 THEN NULL
                        ELSE COALESCE(completed_at, excluded.completed_at) END,
    quiz_best_score = MAX(quiz_best_score, excluded.quiz_best_score),
    quiz_total = MAX(quiz_total, excluded.quiz_total),
    quiz_aced = MAX(quiz_aced, excluded.quiz_aced),
    quiz_attempts = MAX(quiz_attempts, excluded.quiz_attempts),
    updated_at = datetime('now')`;

// MERGE: the Worker already computed the union, so the row is written as-is.
const SET_SQL = `INSERT INTO user_progress
    (user_id, post_key, completed, completed_at, quiz_best_score, quiz_total, quiz_aced, quiz_attempts, updated_at)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'))
  ON CONFLICT(user_id, post_key) DO UPDATE SET
    completed = excluded.completed,
    completed_at = excluded.completed_at,
    quiz_best_score = excluded.quiz_best_score,
    quiz_total = excluded.quiz_total,
    quiz_aced = excluded.quiz_aced,
    quiz_attempts = excluded.quiz_attempts,
    updated_at = datetime('now')`;

function bindEntry(env, sql, userId, key, e) {
  return env.DB.prepare(sql).bind(
    userId, key, e.completed ? 1 : 0, e.completed ? e.completedAt : null,
    e.best, e.total, e.aced ? 1 : 0, e.attempts
  );
}

/** Parses { posts: {...} } from the request body into Map<key, entry>; returns { error } on bad input. */
async function readPosts(request) {
  const type = request.headers.get('Content-Type') || '';
  if (!type.includes('application/json')) return { error: 'expected application/json', status: 415 };
  const read = await readBodyText(request, MAX_BODY_BYTES);
  if (read.tooLarge || read.text.length > MAX_BODY_CHARS) return { error: 'payload too large', status: 413 };
  const text = read.text;
  let body;
  try { body = JSON.parse(text); } catch (_) { return { error: 'invalid json', status: 400 }; }
  const posts = body && typeof body.posts === 'object' && body.posts !== null && !Array.isArray(body.posts) ? body.posts : null;
  if (!posts) return { error: 'missing posts', status: 400 };
  const keys = Object.keys(posts);
  if (keys.length > MAX_ENTRIES) return { error: 'too many entries', status: 413 };
  const map = new Map();
  keys.forEach((k) => {
    if (!isValidPostKey(k)) return;
    const e = normalizeEntry(posts[k]);
    if (e) map.set(k, e);
  });
  return { map };
}

/** True when writing `incoming` would leave the account with more than MAX_ROWS_PER_USER rows. */
function exceedsRowCap(existing, incoming) {
  let rows = existing.size;
  for (const k of incoming.keys()) if (!existing.has(k)) rows += 1;
  return rows > MAX_ROWS_PER_USER;
}

/**
 * Handles /api/progress and /api/progress/merge. `user` comes from getSessionUser (null = signed out).
 * Returns null for paths it does not own.
 */
export async function handleProgress(request, env, cors, user) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path !== '/api/progress' && path !== '/api/progress/merge') return null;
  const { headers, originAllowed } = cors;

  if (!originAllowed) return json({ error: 'forbidden origin' }, 403, headers);
  if (!user) return json({ error: 'not signed in' }, 401, headers);

  try {
    if (path === '/api/progress' && request.method === 'GET') {
      const posts = wireMap(await readAll(env, user.id));
      return json({ posts, count: Object.keys(posts).length }, 200, headers);
    }

    if (path === '/api/progress' && request.method === 'PUT') {
      const parsed = await readPosts(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, headers);
      if (exceedsRowCap(await readAll(env, user.id), parsed.map)) return json({ error: 'too many entries' }, 413, headers);
      await runBatched(env, [...parsed.map].map(([k, e]) => bindEntry(env, PUT_SQL, user.id, k, e)));
      return json({ ok: true, saved: parsed.map.size }, 200, headers);
    }

    if (path === '/api/progress/merge' && request.method === 'POST') {
      const parsed = await readPosts(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, headers);
      const remote = await readAll(env, user.id);
      if (exceedsRowCap(remote, parsed.map)) return json({ error: 'too many entries' }, 413, headers);
      const merged = new Map(remote);
      const writes = [];
      parsed.map.forEach((local, k) => {
        const next = mergeEntry(local, remote.get(k) || null);
        merged.set(k, next);
        if (!sameEntry(next, remote.get(k))) writes.push(bindEntry(env, SET_SQL, user.id, k, next));
      });
      await runBatched(env, writes);
      const posts = wireMap(merged);
      return json({ posts, count: Object.keys(posts).length, merged: true, written: writes.length }, 200, headers);
    }
  } catch (_) {
    return json({ error: 'database error' }, 500, headers);
  }

  return json({ error: 'method not allowed' }, 405, headers);
}
