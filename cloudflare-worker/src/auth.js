/**
 * DataSci Ocean — optional Google / GitHub sign-in (v2)
 *
 * Routes (all handled by handleAuth):
 *   GET  /auth/google            -> 302 to Google consent screen   (?returnTo=/site/relative/path)
 *   GET  /auth/google/callback   -> exchange code, upsert user, set session cookie, 302 back to the site
 *   GET  /auth/github            -> 302 to GitHub consent screen   (?returnTo=/site/relative/path)
 *   GET  /auth/github/callback   -> same as Google
 *   GET  /auth/me                -> { authenticated, user: { id, provider, name, avatar } | null }
 *   POST /auth/logout            -> clear the session cookie
 *
 * Security model
 *   - CSRF on the OAuth round-trip: a random `state` is kept in a short-lived HttpOnly cookie that is
 *     HMAC-signed together with the provider and returnTo; the callback must present the same state.
 *   - Open redirect: returnTo must be a site-relative path ("/..." but never "//" or "/\"), else "/".
 *   - Session: HS256 JWT (30 days) in an HttpOnly; Secure; SameSite=Lax cookie, Domain=COOKIE_DOMAIN in
 *     production (shared by datasciocean.com and api.datasciocean.com), host-only on localhost.
 *   - Minimal data: only provider, provider user id, display name and avatar URL are stored.
 *     No email address, no provider access token.
 *
 * Secrets / vars: JWT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID,
 *   GITHUB_CLIENT_SECRET (wrangler secret put) and COOKIE_DOMAIN, SITE_ORIGIN, AUTH_ORIGIN ([vars]).
 */

export const SESSION_COOKIE = 'dso_session';
export const STATE_COOKIE = 'dso_oauth_state';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const STATE_TTL_SECONDS = 10 * 60;

const PROVIDERS = {
  google: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    profileUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid profile',
    clientId: (env) => env.GOOGLE_CLIENT_ID,
    clientSecret: (env) => env.GOOGLE_CLIENT_SECRET,
    extraParams: { prompt: 'select_account', access_type: 'online' },
    toProfile: (p) => ({ uid: p && p.sub, name: p && (p.name || p.given_name), avatar: p && p.picture }),
  },
  github: {
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    profileUrl: 'https://api.github.com/user',
    scope: '', // no scope = read-only public profile
    clientId: (env) => env.GITHUB_CLIENT_ID,
    clientSecret: (env) => env.GITHUB_CLIENT_SECRET,
    extraParams: { allow_signup: 'true' },
    toProfile: (p) => ({ uid: p && p.id, name: p && (p.name || p.login), avatar: p && p.avatar_url }),
  },
};

/* ---------------------------------------------------------------- encoding */
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlFromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesFromB64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const b64urlEncode = (s) => b64urlFromBytes(enc.encode(s));
const b64urlDecode = (s) => dec.decode(bytesFromB64url(s));

function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return b64urlFromBytes(buf);
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64urlFromBytes(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

/* --------------------------------------------------------------------- JWT */
export async function signJwt(payload, secret) {
  const head = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64urlEncode(JSON.stringify(payload));
  return `${head}.${body}.${await hmac(secret, `${head}.${body}`)}`;
}

/** Returns the payload, or null when the token is malformed, tampered with, not HS256 or expired. */
export async function verifyJwt(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!token || !secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(b64urlDecode(parts[0]));
    if (!header || header.alg !== 'HS256') return null;
    const expected = await hmac(secret, `${parts[0]}.${parts[1]}`);
    if (!timingSafeEqual(expected, parts[2])) return null;
    const payload = JSON.parse(b64urlDecode(parts[1]));
    if (!payload || typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

/* ----------------------------------------------------------------- cookies */
export function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    if (k && !(k in out)) out[k] = part.slice(i + 1).trim();
  });
  return out;
}

function isLocalHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/** Domain=.datasciocean.com in production so the site and api subdomain share the session; host-only on localhost. */
function cookieDomain(env, url) {
  const raw = (env.COOKIE_DOMAIN || '').trim();
  if (!raw || isLocalHost(url.hostname)) return '';
  const bare = raw.replace(/^\./, '').toLowerCase();
  const host = url.hostname.toLowerCase();
  return host === bare || host.endsWith(`.${bare}`) ? `.${bare}` : '';
}

export function serializeCookie(name, value, { maxAge, path = '/', domain = '', secure = true } = {}) {
  const parts = [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  if (domain) parts.push(`Domain=${domain}`);
  if (typeof maxAge === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  return parts.join('; ');
}

function cookieOpts(env, url, extra) {
  // Browsers accept Secure cookies on http://localhost, but wrangler dev may run on plain http elsewhere.
  const secure = url.protocol === 'https:' || isLocalHost(url.hostname);
  return { domain: cookieDomain(env, url), secure, ...extra };
}

/* ---------------------------------------------------------- open redirect */
export function isSafeReturnTo(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) return false;
  if (raw[0] !== '/' || raw.startsWith('//') || raw.startsWith('/\\')) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return false;
  try {
    return new URL(raw, 'https://site.invalid').origin === 'https://site.invalid';
  } catch (_) {
    return false;
  }
}

export function safeReturnTo(raw) {
  return isSafeReturnTo(raw) ? raw : '/';
}

export function siteOrigin(env) {
  const configured = (env.SITE_ORIGIN || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  const first = (env.ALLOWED_ORIGIN || 'https://datasciocean.com').split(',')[0].trim();
  return (first || 'https://datasciocean.com').replace(/\/$/, '');
}

/* ----------------------------------------------------------------- session */
/** Verified JWT payload for the request's session cookie, or null. */
export async function getSession(request, env) {
  if (!env.JWT_SECRET) return null;
  const token = parseCookies(request.headers.get('Cookie'))[SESSION_COOKIE];
  return verifyJwt(token, env.JWT_SECRET);
}

async function loadUser(env, id) {
  return env.DB.prepare('SELECT id, provider, display_name, avatar_url FROM users WHERE id = ?1').bind(id).first();
}

/** Session payload whose user still exists in D1, or null. Used by /auth/me and /api/progress*. */
export async function getSessionUser(request, env) {
  const session = await getSession(request, env);
  if (!session) return null;
  const row = await loadUser(env, session.sub);
  return row ? { id: row.id, provider: row.provider, name: row.display_name || '', avatar: row.avatar_url || '' } : null;
}

/* ------------------------------------------------------------- OAuth flow */
function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

function redirect(location, cookies = []) {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  cookies.forEach((c) => h.append('Set-Cookie', c));
  return new Response(null, { status: 302, headers: h });
}

function callbackUrl(env, url, provider) {
  const base = ((env.AUTH_ORIGIN || '').trim() || url.origin).replace(/\/$/, '');
  return `${base}/auth/${provider}/callback`;
}

async function stateCookieValue(secret, state, provider, returnTo) {
  const payload = `${state}.${provider}.${b64urlEncode(returnTo)}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

/** Returns { state, provider, returnTo } when the cookie is intact and signed by us, else null. */
async function readStateCookie(secret, value) {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const [state, provider, rt, sig] = parts;
  if (!timingSafeEqual(await hmac(secret, `${state}.${provider}.${rt}`), sig)) return null;
  try {
    return { state, provider, returnTo: safeReturnTo(b64urlDecode(rt)) };
  } catch (_) {
    return null;
  }
}

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}

function cleanAvatar(value) {
  const s = String(value || '').trim();
  return /^https:\/\/[^\s"'<>]+$/.test(s) && s.length <= 512 ? s : '';
}

async function exchangeCode(cfg, env, provider, code, redirectUri) {
  const form = new URLSearchParams({
    client_id: cfg.clientId(env),
    client_secret: cfg.clientSecret(env),
    code,
    redirect_uri: redirectUri,
  });
  if (provider === 'google') form.set('grant_type', 'authorization_code');
  const tokenRes = await fetch(cfg.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form.toString(),
  });
  if (!tokenRes.ok) return null;
  const token = await tokenRes.json().catch(() => null);
  if (!token || !token.access_token) return null;
  const profileRes = await fetch(cfg.profileUrl, {
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      Accept: provider === 'github' ? 'application/vnd.github+json' : 'application/json',
      'User-Agent': 'datasciocean-sso',
    },
  });
  if (!profileRes.ok) return null;
  const profile = cfg.toProfile(await profileRes.json().catch(() => null));
  if (!profile || profile.uid === undefined || profile.uid === null || String(profile.uid) === '') return null;
  return {
    uid: cleanText(profile.uid, 128),
    name: cleanText(profile.name, 80),
    avatar: cleanAvatar(profile.avatar),
  };
}

async function upsertUser(env, provider, profile) {
  const row = await env.DB.prepare(
    `INSERT INTO users (id, provider, provider_uid, display_name, avatar_url, created_at, last_login_at)
     VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'), datetime('now'))
     ON CONFLICT(provider, provider_uid) DO UPDATE SET
       display_name = excluded.display_name,
       avatar_url = excluded.avatar_url,
       last_login_at = datetime('now')
     RETURNING id`
  )
    .bind(crypto.randomUUID(), provider, profile.uid, profile.name, profile.avatar)
    .first();
  return row && row.id;
}

/**
 * Handles every /auth/* route. `cors` = { headers, originAllowed } from the main Worker.
 * Returns null for paths it does not own.
 */
export async function handleAuth(request, env, cors) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const { headers, originAllowed } = cors;

  if (path === '/auth/me' && request.method === 'GET') {
    try {
      const user = await getSessionUser(request, env);
      return json({ authenticated: !!user, user: user || null }, 200, headers);
    } catch (_) {
      return json({ error: 'database error' }, 500, headers);
    }
  }

  if (path === '/auth/logout') {
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405, headers);
    if (!originAllowed) return json({ error: 'forbidden origin' }, 403, headers);
    const h = new Headers(headers);
    h.append('Set-Cookie', serializeCookie(SESSION_COOKIE, '', cookieOpts(env, url, { maxAge: 0 })));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
  }

  const m = path.match(/^\/auth\/(google|github)(\/callback)?$/);
  if (!m) return path.startsWith('/auth/') ? json({ error: 'not found' }, 404, headers) : null;
  if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405, headers);

  const provider = m[1];
  const cfg = PROVIDERS[provider];
  if (!env.JWT_SECRET || !cfg.clientId(env) || !cfg.clientSecret(env)) {
    return json({ error: 'sign-in is not configured' }, 503, headers);
  }

  // Step 1: send the reader to the provider's consent screen.
  if (!m[2]) {
    const returnTo = safeReturnTo(url.searchParams.get('returnTo'));
    const state = randomToken(24);
    const auth = new URL(cfg.authorizeUrl);
    auth.searchParams.set('client_id', cfg.clientId(env));
    auth.searchParams.set('redirect_uri', callbackUrl(env, url, provider));
    auth.searchParams.set('response_type', 'code');
    if (cfg.scope) auth.searchParams.set('scope', cfg.scope);
    auth.searchParams.set('state', state);
    Object.entries(cfg.extraParams).forEach(([k, v]) => auth.searchParams.set(k, v));
    const cookie = serializeCookie(
      STATE_COOKIE,
      await stateCookieValue(env.JWT_SECRET, state, provider, returnTo),
      cookieOpts(env, url, { maxAge: STATE_TTL_SECONDS, path: '/auth/', domain: '' })
    );
    return redirect(auth.toString(), [cookie]);
  }

  // Step 2: provider redirected back. Validate state before touching the code.
  const clearState = serializeCookie(STATE_COOKIE, '', cookieOpts(env, url, { maxAge: 0, path: '/auth/', domain: '' }));
  const saved = await readStateCookie(env.JWT_SECRET, parseCookies(request.headers.get('Cookie'))[STATE_COOKIE]);
  const queryState = url.searchParams.get('state') || '';
  if (!saved || saved.provider !== provider || !timingSafeEqual(saved.state, queryState)) {
    const h = new Headers(headers);
    h.append('Set-Cookie', clearState);
    return new Response(JSON.stringify({ error: 'invalid oauth state' }), { status: 400, headers: h });
  }

  const back = siteOrigin(env) + saved.returnTo;
  const code = url.searchParams.get('code');
  if (url.searchParams.get('error') || !code) return redirect(back, [clearState]); // reader cancelled

  let userId = null;
  try {
    const profile = await exchangeCode(cfg, env, provider, code, callbackUrl(env, url, provider));
    if (profile) userId = await upsertUser(env, provider, profile);
  } catch (_) {
    userId = null;
  }
  if (!userId) return redirect(back, [clearState]); // fail soft: the site keeps working in local-only mode

  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJwt({ sub: userId, prv: provider, iat: now, exp: now + SESSION_TTL_SECONDS }, env.JWT_SECRET);
  return redirect(back, [
    clearState,
    serializeCookie(SESSION_COOKIE, jwt, cookieOpts(env, url, { maxAge: SESSION_TTL_SECONDS })),
  ]);
}
