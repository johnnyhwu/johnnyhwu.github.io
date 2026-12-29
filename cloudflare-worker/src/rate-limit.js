/**
 * Edge rate limit of the public counter writes (POST /hit, /like, /event), on the Workers Rate Limiting binding
 * METRICS_RATE_LIMITER ([[ratelimits]] in wrangler.toml). It runs before any D1 write.
 *
 * - One counter per client and route, so spamming /like never blocks the view count or the events.
 * - The key is a salted SHA-256 of the client address: anonymous visitors have no other identity, and the raw IP is
 *   neither stored nor used as a key. IPv6 is cut to its /64, the block one subscriber gets.
 * - Fail open: no binding (tests, older deploys), no client address or a limiter error lets the request through.
 *   Counters are per Cloudflare location and approximate; this stops floods, it is not exact accounting.
 */
import { json } from './util.js';

const RETRY_AFTER_SECONDS = 60; // = simple.period in wrangler.toml

/** IPv4 as is; IPv6 -> its first four groups ("2001:db8::1" -> "2001:db8:0:0"). */
export function clientNetwork(ip) {
  const addr = String(ip || '').trim().toLowerCase();
  if (!addr.includes(':') || addr.includes('.')) return addr;
  const [head, tail] = addr.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

/** 429 response when this client is over the limit of `route`, else null. */
export async function limitPublicWrite(request, env, route, headers) {
  const limiter = env.METRICS_RATE_LIMITER;
  const network = clientNetwork(request.headers.get('CF-Connecting-IP'));
  if (!limiter || !network) return null;
  try {
    const salt = env.CHAT_IP_SALT || env.JWT_SECRET || 'datasciocean';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${network}|${salt}`));
    const hash = [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const { success } = await limiter.limit({ key: `${route}:${hash}` });
    if (success) return null;
  } catch (_) {
    return null;
  }
  return json({ error: 'rate limited' }, 429, { ...headers, 'Retry-After': String(RETRY_AFTER_SECONDS) });
}
