/**
 * DataSci Ocean — optional Google / GitHub sign-in (v2)
 *
 * Routes (all handled by handleAuth):
 *   GET  /auth/google            -> 302 to Google consent screen   (?returnTo=/site/relative/path[&newsletter=1])
 *   GET  /auth/google/callback   -> exchange code, upsert user, set session cookie, 302 back to the site
 *   GET  /auth/github            -> 302 to GitHub consent screen   (?returnTo=/site/relative/path[&newsletter=1])
 *   GET  /auth/github/callback   -> same as Google
 *   GET  /auth/me                -> { authenticated, user: { id, provider, name, avatar } | null }
 *   POST /auth/logout            -> clear the session cookie
 *
 * Security model
 *   - CSRF on the OAuth round-trip: a random `state` is kept in a short-lived HttpOnly cookie that is
 *     HMAC-signed together with the provider, returnTo and the newsletter opt-in flag; the callback must
 *     present the same state.
 *   - Open redirect: returnTo must be a site-relative path ("/..." but never "//" or "/\"), else "/".
 *   - Session: HS256 JWT (30 days) in an HttpOnly; Secure; SameSite=Lax cookie, Domain=COOKIE_DOMAIN in
 *     production (shared by datasciocean.com and api.datasciocean.com), host-only on localhost.
 *   - Minimal data: provider, provider user id, display name, avatar URL, the verified email address and the
 *     newsletter opt-in flag. No provider access token. /auth/me never returns the email.
 *   - Newsletter: only when the reader ticked the (unticked by default) opt-in box in the sign-in modal
 *     (?newsletter=1, carried through the signed state cookie) AND a verified email came back AND KIT_API_KEY +
 *     KIT_FORM_ID are set, the callback subscribes the email to the Kit (ConvertKit) form in the background
 *     (ctx.waitUntil). A Kit failure is swallowed: it never blocks or delays the sign-in.
 *   - v4.1 anonymous AI-assistant id: readAnonId / issueAnonId sign a random id into the HttpOnly dso_anon_id
 *     cookie (HMAC with CHAT_ANON_SECRET, else JWT_SECRET; 7 days; host-only, Path=/api/chat) used by
 *     src/chat.js as the anonymous Weekly Credit subject 'a:<id>'. A forged or tampered cookie is ignored.
 *
 * Secrets / vars: JWT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID,
 *   GITHUB_CLIENT_SECRET, KIT_API_KEY (wrangler secret put) and COOKIE_DOMAIN, SITE_ORIGIN, AUTH_ORIGIN,
 *   KIT_FORM_ID ([vars]); optional CHAT_ANON_SECRET.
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
    scope: 'openid profile email',
    clientId: (env) => env.GOOGLE_CLIENT_ID,
    clientSecret: (env) => env.GOOGLE_CLIENT_SECRET,
    extraParams: { prompt: 'select_account', access_type: 'online' },
    // Google only returns email_verified: true for addresses it has verified; anything else is dropped.
    toProfile: (p) => ({
      uid: p && p.sub,
      name: p && (p.name || p.given_name),
      avatar: p && p.picture,
      email: p && p.email && (p.email_verified === true || p.email_verified === 'true') ? p.email : '',
    }),
  },
  github: {
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    profileUrl: 'https://api.github.com/user',
    scope: 'user:email', // public profile + read-only email addresses (to find the primary verified one)
    emailsUrl: 'https://api.github.com/user/emails',
    clientId: (env) => env.GITHUB_CLIENT_ID,
    clientSecret: (env) => env.GITHUB_CLIENT_SECRET,
    extraParams: { allow_signup: 'true' },
    toProfile: (p) => ({ uid: p && p.id, name: p && (p.name || p.login), avatar: p && p.avatar_url, email: p && p.email }),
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

/* ------------------------------------------------- v4.1 anonymous chat id */
// dso_anon_id = "<16 random bytes, base64url>.<HMAC-SHA256(secret, 'anon.' + id), base64url>", HttpOnly; Secure;
// SameSite=Lax; host-only on the API origin (only /api/chat* reads it); 7 days. It only keys the anonymous
// reader's Weekly Credits ('a:<id>'): no IP, no fingerprint, nothing else is attached to it.
export const ANON_COOKIE = 'dso_anon_id';
export const ANON_TTL_SECONDS = 7 * 24 * 60 * 60;
const ANON_ID_RE = /^[A-Za-z0-9_-]{22}$/;

function anonSecret(env) {
  return env.CHAT_ANON_SECRET || env.JWT_SECRET || '';
}

/** The verified anonymous id of the request, or null (missing, malformed or not signed by us). */
export async function readAnonId(request, env) {
  const secret = anonSecret(env);
  if (!secret) return null;
  const raw = parseCookies(request.headers.get('Cookie'))[ANON_COOKIE];
  if (typeof raw !== 'string' || raw.length > 128) return null;
  const dot = raw.indexOf('.');
  if (dot < 0) return null;
  const id = raw.slice(0, dot);
  if (!ANON_ID_RE.test(id)) return null;
  const expected = await hmac(secret, `anon.${id}`);
  return timingSafeEqual(expected, raw.slice(dot + 1)) ? id : null;
}

/** A fresh anonymous id and its Set-Cookie header value. */
export async function issueAnonId(request, env) {
  const id = randomToken(16);
  const url = new URL(request.url);
  const secure = url.protocol === 'https:' || isLocalHost(url.hostname);
  const value = `${id}.${await hmac(anonSecret(env), `anon.${id}`)}`;
  return { id, cookie: serializeCookie(ANON_COOKIE, value, { maxAge: ANON_TTL_SECONDS, path: '/api/chat', domain: '', secure }) };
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

/* Signed payload: state.provider.base64url(returnTo).newsletter ('1' | '0'). */
async function stateCookieValue(secret, state, provider, returnTo, newsletter = false) {
  const payload = `${state}.${provider}.${b64urlEncode(returnTo)}.${newsletter ? '1' : '0'}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

/** Returns { state, provider, returnTo, newsletter } when the cookie is intact and signed by us, else null. */
async function readStateCookie(secret, value) {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 5) return null;
  const [state, provider, rt, nl, sig] = parts;
  if (nl !== '0' && nl !== '1') return null;
  if (!timingSafeEqual(await hmac(secret, `${state}.${provider}.${rt}.${nl}`), sig)) return null;
  try {
    return { state, provider, returnTo: safeReturnTo(b64urlDecode(rt)), newsletter: nl === '1' };
  } catch (_) {
    return null;
  }
}

/** Only an explicit "1" / "true" opts in; anything else (missing, "0", garbage) is false. */
export function parseNewsletterFlag(raw) {
  return raw === '1' || raw === 'true';
}

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}

/** Lower-cased, trimmed address when it looks like a deliverable email, else ''. */
export function cleanEmail(value) {
  const s = String(value == null ? '' : value).trim().toLowerCase();
  if (s.length > 254 || !/^[^\s@<>"',;:()\[\]\\]+@[^\s@<>"',;:()\[\]\\]+\.[a-z]{2,}$/.test(s)) return '';
  return s;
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
  let email = cleanEmail(profile.email);
  // GitHub's /user only shows a *public* email; otherwise ask /user/emails for the primary, verified one.
  if (!email && cfg.emailsUrl) email = await fetchGithubPrimaryEmail(cfg.emailsUrl, token.access_token);
  return {
    uid: cleanText(profile.uid, 128),
    name: cleanText(profile.name, 80),
    avatar: cleanAvatar(profile.avatar),
    email,
  };
}

async function fetchGithubPrimaryEmail(emailsUrl, accessToken) {
  try {
    const res = await fetch(emailsUrl, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'datasciocean-sso' },
    });
    if (!res.ok) return '';
    const list = await res.json().catch(() => null);
    if (!Array.isArray(list)) return '';
    const hit = list.find((e) => e && e.primary === true && e.verified === true);
    return hit ? cleanEmail(hit.email) : '';
  } catch (_) {
    return ''; // the email is optional: sign-in still succeeds without it
  }
}

/*
 * email: refreshed on every sign-in when the provider returned one (an empty answer keeps the stored address).
 * newsletter_opt_in: only ever goes up (0 -> 1). Unticking the box on a later sign-in does not unsubscribe;
 * readers unsubscribe through the link in every Kit email.
 */
async function upsertUser(env, provider, profile, newsletter) {
  const bind = [crypto.randomUUID(), provider, profile.uid, profile.name, profile.avatar];
  try {
    const row = await env.DB.prepare(
      `INSERT INTO users (id, provider, provider_uid, display_name, avatar_url, email, newsletter_opt_in, created_at, last_login_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, datetime('now'), datetime('now'))
       ON CONFLICT(provider, provider_uid) DO UPDATE SET
         display_name = excluded.display_name,
         avatar_url = excluded.avatar_url,
         email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE users.email END,
         newsletter_opt_in = MAX(users.newsletter_opt_in, excluded.newsletter_opt_in),
         last_login_at = datetime('now')
       RETURNING id`
    )
      .bind(...bind, profile.email || '', newsletter ? 1 : 0)
      .first();
    return row && row.id;
  } catch (err) {
    // Worker deployed before migrations/0005 ran: keep signing readers in with the v2 columns only.
    if (!/no such column|has no column named/i.test(String(err && err.message))) throw err;
    const row = await env.DB.prepare(
      `INSERT INTO users (id, provider, provider_uid, display_name, avatar_url, created_at, last_login_at)
       VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'), datetime('now'))
       ON CONFLICT(provider, provider_uid) DO UPDATE SET
         display_name = excluded.display_name,
         avatar_url = excluded.avatar_url,
         last_login_at = datetime('now')
       RETURNING id`
    )
      .bind(...bind)
      .first();
    return row && row.id;
  }
}

/* ------------------------------------------------------- Kit (ConvertKit) */
export const KIT_API_BASE = 'https://api.kit.com/v4';

/**
 * Kit API v4: (1) POST /v4/subscribers upserts the subscriber, (2) POST /v4/forms/{form_id}/subscribers adds
 * them to the opt-in form (the form's automations / tags apply). Auth header: X-Kit-Api-Key (a v4 API key,
 * not a v3 api_key / api_secret). Resolves true on success; never throws.
 */
export async function subscribeToKit(env, { email, name }) {
  const apiKey = (env.KIT_API_KEY || '').trim();
  const formId = String(env.KIT_FORM_ID || '').trim();
  if (!apiKey || !/^\d+$/.test(formId) || !email) return false;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kit-Api-Key': apiKey };
  try {
    const first = cleanText(name, 80).split(/\s+/)[0] || undefined;
    const sub = await fetch(`${KIT_API_BASE}/subscribers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email_address: email, first_name: first, state: 'active' }),
    });
    if (!sub.ok) return false;
    const form = await fetch(`${KIT_API_BASE}/forms/${formId}/subscribers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email_address: email, referrer: siteOrigin(env) }),
    });
    return form.ok;
  } catch (_) {
    return false;
  }
}

/** Run a background job without holding the response; failures are swallowed. */
function runInBackground(ctx, promise) {
  const safe = Promise.resolve(promise).catch(() => false);
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(safe);
  return safe;
}

/**
 * Handles every /auth/* route. `cors` = { headers, originAllowed } from the main Worker.
 * Returns null for paths it does not own.
 */
export async function handleAuth(request, env, cors, ctx) {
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
      await stateCookieValue(env.JWT_SECRET, state, provider, returnTo, parseNewsletterFlag(url.searchParams.get('newsletter'))),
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
  let profile = null;
  try {
    profile = await exchangeCode(cfg, env, provider, code, callbackUrl(env, url, provider));
    if (profile) userId = await upsertUser(env, provider, profile, saved.newsletter);
  } catch (_) {
    userId = null;
  }
  if (!userId) return redirect(back, [clearState]); // fail soft: the site keeps working in local-only mode

  // Explicit opt-in only, and only with a verified email: subscribe in the background, never block sign-in.
  if (saved.newsletter && profile.email && env.KIT_API_KEY && env.KIT_FORM_ID) {
    runInBackground(ctx, subscribeToKit(env, { email: profile.email, name: profile.name }));
  }

  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJwt({ sub: userId, prv: provider, iat: now, exp: now + SESSION_TTL_SECONDS }, env.JWT_SECRET);
  return redirect(back, [
    clearState,
    serializeCookie(SESSION_COOKIE, jwt, cookieOpts(env, url, { maxAge: SESSION_TTL_SECONDS })),
  ]);
}
