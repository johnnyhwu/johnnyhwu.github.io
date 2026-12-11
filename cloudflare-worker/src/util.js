/**
 * Tiny helpers shared by the Worker modules (metrics-worker.js, src/auth.js, src/progress.js, src/chat.js,
 * src/session.js, src/context-manager.js, src/credits.js). No I/O, no state.
 */

/** Cache-Control of every /api/chat* response (chat answers, quota, conversations). */
export const NO_STORE = 'private, no-store';

/**
 * JSON response carrying the caller's headers (the CORS set built in metrics-worker.js) as they are,
 * plus one Set-Cookie line per entry of `cookies`.
 */
export function json(body, status, headers, cookies = []) {
  const h = new Headers(headers);
  cookies.forEach((c) => h.append('Set-Cookie', c));
  return new Response(JSON.stringify(body), { status, headers: h });
}

/** json() for the assistant routes: Content-Type application/json and Cache-Control: private, no-store. */
export function privateJson(body, status, headers, cookies = []) {
  return json(body, status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': NO_STORE }, cookies);
}

/** Integer from a [vars] string: `fallback` unless it parses to a number >= min; capped at max. */
export function intVar(value, fallback, min = 0, max = 1000000) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= min ? Math.min(n, max) : fallback;
}
