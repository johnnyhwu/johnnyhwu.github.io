/**
 * Weekly Credits of the site-wide AI assistant (D1 table chat_credits, migrations/0007_chat_credits_v41.sql;
 * 1 credit = 0.0001 USD, see src/pricing.js). Used by src/chat.js; the policy is documented there.
 *
 *   identify()      who is asking: 'u:<user id>' (signed in) or 'a:<dso_anon_id>' + the weekly IP group (anonymous)
 *   budgetStatus()  { percent_remaining, reset_at, limited } — never credits, tokens or dollars
 *   reserveCredit() atomic 1-credit reservation before the model runs (+ the anonymous daily question, IP group)
 *   settleCredits() charges the real cost of a finished answer; refundCredit() gives a failed one back
 *
 * Weeks are ISO weeks (YYYY-Www, reset Monday 00:00 UTC); anonymous daily caps reset 00:00 UTC.
 * The raw IP is never stored: only a salted, weekly-rotating hash (ipGroupKey).
 */

import { readAnonId, issueAnonId } from './auth.js';
import { intVar } from './util.js';

export const WEEKLY_CREDITS = { anon: 250, free: 500, pro: 3000 };
export const DAILY_REQ_ANON = 5;
export const IP_GROUP_MULTIPLIER = 5;

/** Weekly / daily limits from [vars] (WEEKLY_CREDITS_ANON / _AUTH / _PRO, DAILY_REQ_ANON, CHAT_IP_GROUP_MULTIPLIER). */
export function creditLimits(env) {
  const anon = intVar(env.WEEKLY_CREDITS_ANON, WEEKLY_CREDITS.anon);
  return {
    anon,
    free: intVar(env.WEEKLY_CREDITS_AUTH, WEEKLY_CREDITS.free),
    pro: intVar(env.WEEKLY_CREDITS_PRO, WEEKLY_CREDITS.pro),
    dailyAnon: intVar(env.DAILY_REQ_ANON, DAILY_REQ_ANON, 0, 1000),
    ipGroup: anon * intVar(env.CHAT_IP_GROUP_MULTIPLIER, IP_GROUP_MULTIPLIER, 0, 1000),
  };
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
