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

/** Headers every Worker response carries (merged into the CORS set in metrics-worker.js). */
export const SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff' };

/**
 * Reads the request body as text without ever buffering more than `maxBytes` bytes (UTF-8).
 * A Content-Length above the limit is refused before a single byte is read; a chunked / unsized body is
 * streamed and cancelled as soon as it crosses the limit. Returns { text } or { tooLarge: true }.
 */
export async function readBodyText(request, maxBytes) {
  const declared = Number((request.headers && request.headers.get('Content-Length')) || '');
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  if (!request.body || typeof request.body.getReader !== 'function') {
    const text = await request.text();
    return new TextEncoder().encode(text).length > maxBytes ? { tooLarge: true } : { text };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch (_) { /* already closed */ }
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return { text: new TextDecoder().decode(buf) };
}

/** Integer from a [vars] string: `fallback` unless it parses to a number >= min; capped at max. */
export function intVar(value, fallback, min = 0, max = 1000000) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= min ? Math.min(n, max) : fallback;
}
