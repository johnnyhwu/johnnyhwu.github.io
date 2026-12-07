#!/usr/bin/env node
/*
 * Unit tests for the Cloudflare Worker (cloudflare-worker/metrics-worker.js + src/auth.js + src/progress.js).
 *
 * D1 is mocked with an in-memory node:sqlite database that loads cloudflare-worker/schema.sql, so every SQL
 * statement the Worker sends really runs (upserts, RETURNING, date('now'), batch). Google / GitHub are
 * stubbed by replacing globalThis.fetch; nothing leaves this machine.
 *
 * Covers: legacy routes unchanged (/metrics /hit /like /event /event-summary /utm-summary + CORS), credentialed
 * CORS whitelist, HS256 JWT sign/verify, OAuth state cookie (CSRF), returnTo open-redirect guard, session
 * cookie attributes, /auth/me, /auth/logout, and GET / PUT /api/progress + POST /api/progress/merge union merge.
 *
 * Usage: scripts/node.sh tests/check_worker_v2.js      Exit 0 = pass, 1 = fail.
 */
const path = require('path');
const fs = require('fs');

// node:sqlite prints an ExperimentalWarning on Node 22; keep the test output clean.
const origEmitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String((w && w.message) || w).includes('SQLite')) return;
  return origEmitWarning.call(process, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const SCHEMA = fs.readFileSync(path.join(ROOT, 'cloudflare-worker', 'schema.sql'), 'utf8');

/* ------------------------------------------------------------------ D1 mock */
function createD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  class Stmt {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...params) { return new Stmt(this.sql, params); }
    async first() { const r = db.prepare(this.sql).get(...this.params); return r === undefined ? null : { ...r }; }
    async all() { return { results: db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })), success: true }; }
    async run() { db.prepare(this.sql).run(...this.params); return { success: true }; }
  }
  return {
    raw: db,
    prepare: (sql) => new Stmt(sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

/* ------------------------------------------------------------ test harness */
const failures = [];
let checks = 0;
function expect(cond, tag, msg) {
  checks++;
  if (!cond) { failures.push(`${tag}: ${msg}`); console.log(`FAIL ${tag}: ${msg}`); }
  return !!cond;
}

const SITE = 'https://datasciocean.com';
const API = 'https://api.datasciocean.com';
const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

function makeEnv(overrides = {}) {
  return {
    DB: createD1(),
    ALLOWED_ORIGIN: SITE,
    SITE_ORIGIN: SITE,
    AUTH_ORIGIN: API,
    COOKIE_DOMAIN: '.datasciocean.com',
    JWT_SECRET: SECRET,
    GOOGLE_CLIENT_ID: 'g-client',
    GOOGLE_CLIENT_SECRET: 'g-secret',
    GITHUB_CLIENT_ID: 'gh-client',
    GITHUB_CLIENT_SECRET: 'gh-secret',
    ...overrides,
  };
}

function setCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') return res.headers.getSetCookie();
  const v = res.headers.get('Set-Cookie');
  return v ? [v] : [];
}

function cookieNamed(res, name) {
  return setCookies(res).find((c) => c.startsWith(`${name}=`)) || null;
}

function cookieValue(setCookie) {
  return setCookie ? setCookie.split(';')[0].split('=').slice(1).join('=') : '';
}

/* Provider stubs: record every outbound call, answer like Google / GitHub would. */
const outbound = [];
let providerMode = 'ok';
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  outbound.push({ url, init });
  const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (providerMode === 'token-fail' && /token/.test(url)) return jsonRes({ error: 'bad_verification_code' }, 400);
  if (url === 'https://oauth2.googleapis.com/token') return jsonRes({ access_token: 'g-access', id_token: 'x', token_type: 'Bearer' });
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
    return jsonRes({ sub: '1098765', name: 'Ada <Lovelace>', picture: 'https://lh3.googleusercontent.com/a/ada', email: 'ada@example.com' });
  }
  if (url === 'https://github.com/login/oauth/access_token') return jsonRes({ access_token: 'gh-access', token_type: 'bearer' });
  if (url === 'https://api.github.com/user') return jsonRes({ id: 4242, login: 'octo', name: null, avatar_url: 'https://avatars.githubusercontent.com/u/4242', email: 'octo@example.com' });
  throw new Error(`unexpected outbound fetch ${url}`);
};

(async () => {
  const worker = (await import(path.join(ROOT, 'cloudflare-worker', 'metrics-worker.js'))).default;
  const auth = await import(path.join(ROOT, 'cloudflare-worker', 'src', 'auth.js'));
  const progress = await import(path.join(ROOT, 'cloudflare-worker', 'src', 'progress.js'));

  async function call(env, method, pathAndQuery, { origin = SITE, cookie, body, base = API, contentType } = {}) {
    const headers = {};
    if (origin) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = contentType || 'application/json';
    const req = new Request(base + pathAndQuery, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const res = await worker.fetch(req, env);
    let data = null;
    const text = res.status === 204 || res.status === 302 ? '' : await res.text();
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    return { res, data, status: res.status };
  }

  /* 1. Schema ------------------------------------------------------------- */
  {
    const tag = 'schema';
    const env = makeEnv();
    const tables = env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    for (const t of ['metrics', 'utm_hits', 'events', 'users', 'user_progress', 'chat_usage']) {
      expect(tables.includes(t), tag, `table ${t} missing`);
    }
    const userCols = env.DB.raw.prepare('PRAGMA table_info(users)').all().map((r) => r.name);
    expect(!userCols.some((c) => /mail|token|ip|agent/i.test(c)), tag, `users must not store email / token / ip (${userCols.join(',')})`);
    const chatCols = env.DB.raw.prepare('PRAGMA table_info(chat_usage)').all().map((r) => r.name);
    expect(!chatCols.some((c) => /content|message|prompt|text/i.test(c)), tag, `chat_usage must not store chat content (${chatCols.join(',')})`);
    // Re-running the schema on a live DB (wrangler d1 execute) must be a no-op.
    let rerunOk = true;
    try { env.DB.raw.exec(SCHEMA); } catch (e) { rerunOk = false; }
    expect(rerunOk, tag, 'schema.sql is not idempotent');
  }

  /* 2. Legacy routes are unchanged ---------------------------------------- */
  {
    const tag = 'legacy';
    const env = makeEnv();
    const pre = await call(env, 'OPTIONS', '/hit?slug=a');
    expect(pre.status === 204 && pre.res.headers.get('Access-Control-Allow-Origin') === SITE, tag, 'OPTIONS preflight');
    expect(/PUT/.test(pre.res.headers.get('Access-Control-Allow-Methods')), tag, 'preflight must allow PUT for /api/progress');

    let r = await call(env, 'POST', '/hit?slug=paper-intro/mem0');
    expect(r.status === 200 && r.data.hits === 1 && r.data.likes === 0 && r.data.slug === 'paper-intro/mem0', tag, `first hit ${JSON.stringify(r.data)}`);
    r = await call(env, 'POST', '/hit?slug=paper-intro/mem0&utm_source=Threads&utm_medium=social&utm_campaign=v2');
    expect(r.data.hits === 2, tag, 'second hit increments');
    r = await call(env, 'POST', '/like?slug=paper-intro/mem0&delta=3');
    expect(r.data.likes === 3 && r.data.hits === 2, tag, `like delta 3 ${JSON.stringify(r.data)}`);
    r = await call(env, 'POST', '/like?slug=paper-intro/mem0&delta=999');
    expect(r.data.likes === 19, tag, `like delta clamps to 16 (${r.data.likes})`);
    r = await call(env, 'POST', '/like?slug=paper-intro/mem0', { body: { delta: 2 } });
    expect(r.data.likes === 21, tag, `like JSON body delta (${r.data.likes})`);
    r = await call(env, 'GET', '/metrics?slug=paper-intro/mem0');
    expect(r.status === 200 && r.data.hits === 2 && r.data.likes === 21, tag, `GET /metrics ${JSON.stringify(r.data)}`);
    r = await call(env, 'GET', '/metrics?slug=never-seen');
    expect(r.data.hits === 0 && r.data.likes === 0, tag, 'unknown slug reads zero');
    r = await call(env, 'GET', '/metrics');
    expect(r.status === 400 && r.data.error === 'missing slug', tag, 'missing slug -> 400');
    r = await call(env, 'GET', '/utm-summary?days=7');
    expect(r.status === 200 && r.data.window_days === 7 && r.data.total_utm_hits === 1 && r.data.by_source[0].utm_source === 'threads', tag, `utm-summary ${JSON.stringify(r.data)}`);
    r = await call(env, 'POST', '/event?event=quiz_start&slug=paper-intro/mem0&lang=en');
    expect(r.status === 200 && r.data.ok, tag, 'whitelisted event accepted');
    r = await call(env, 'POST', '/event?event=quiz_complete&slug=paper-intro/mem0&lang=en&value=4&label=4/5');
    r = await call(env, 'POST', '/event?event=steal_cookies');
    expect(r.status === 400, tag, 'unknown event -> 400');
    r = await call(env, 'GET', '/event-summary?days=28');
    expect(r.status === 200 && r.data.by_event.length === 2 && r.data.by_slug.length === 2, tag, `event-summary ${JSON.stringify(r.data)}`);
    r = await call(env, 'POST', '/hit?slug=x', { origin: 'https://evil.example' });
    expect(r.status === 403, tag, 'POST from a foreign origin -> 403');
    r = await call(env, 'GET', '/metrics?slug=x', { origin: null });
    expect(r.status === 200 && r.res.headers.get('Access-Control-Allow-Origin') === SITE && !r.res.headers.get('Access-Control-Allow-Credentials'), tag, 'no-origin GET falls back to the site origin without credentials');
    r = await call(env, 'GET', '/metrics?slug=x', { origin: 'https://evil.example' });
    expect(r.res.headers.get('Access-Control-Allow-Origin') === SITE && !r.res.headers.get('Access-Control-Allow-Credentials'), tag, 'foreign origin is never echoed / credentialed');
  }

  /* 3. CORS whitelist ------------------------------------------------------ */
  {
    const tag = 'cors';
    const { isAllowedOrigin } = await import(path.join(ROOT, 'cloudflare-worker', 'metrics-worker.js'));
    const ok = ['https://datasciocean.com', 'https://www.datasciocean.com', 'http://localhost:1313', 'http://127.0.0.1:8787', 'http://localhost'];
    const bad = ['https://datasciocean.com.evil.com', 'https://evil-datasciocean.com', 'http://datasciocean.com', 'http://localhost.evil.com',
      'http://localhost:1313.evil.com', 'https://localhost:1313', 'null', ''];
    ok.forEach((o) => expect(isAllowedOrigin(o, SITE), tag, `${o} should be allowed`));
    bad.forEach((o) => expect(!isAllowedOrigin(o, SITE), tag, `${o} should be rejected`));
    expect(isAllowedOrigin('https://preview.example.dev', `${SITE}, https://preview.example.dev`), tag, 'comma-separated ALLOWED_ORIGIN list');
    const env = makeEnv();
    const r = await call(env, 'GET', '/auth/me', { origin: 'http://localhost:1313' });
    expect(r.res.headers.get('Access-Control-Allow-Origin') === 'http://localhost:1313' && r.res.headers.get('Access-Control-Allow-Credentials') === 'true', tag, 'localhost gets a credentialed, echoed origin');
    const w = await call(env, 'GET', '/auth/me', { origin: 'https://www.datasciocean.com' });
    expect(w.res.headers.get('Access-Control-Allow-Origin') === 'https://www.datasciocean.com' && w.res.headers.get('Access-Control-Allow-Credentials') === 'true', tag, 'www origin gets credentials');
    expect(w.res.headers.get('Vary') === 'Origin', tag, 'Vary: Origin');
  }

  /* 4. JWT ----------------------------------------------------------------- */
  {
    const tag = 'jwt';
    const now = Math.floor(Date.now() / 1000);
    const token = await auth.signJwt({ sub: 'u1', prv: 'google', iat: now, exp: now + 60 }, SECRET);
    const parts = token.split('.');
    expect(parts.length === 3, tag, 'three segments');
    expect(JSON.parse(Buffer.from(parts[0], 'base64url').toString()).alg === 'HS256', tag, 'HS256 header');
    const ok = await auth.verifyJwt(token, SECRET);
    expect(ok && ok.sub === 'u1', tag, 'valid token verifies');
    expect((await auth.verifyJwt(token, 'other-secret')) === null, tag, 'wrong secret rejected');
    const forged = Buffer.from(JSON.stringify({ sub: 'admin', exp: now + 60 })).toString('base64url');
    expect((await auth.verifyJwt(`${parts[0]}.${forged}.${parts[2]}`, SECRET)) === null, tag, 'tampered payload rejected');
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    expect((await auth.verifyJwt(`${none}.${parts[1]}.`, SECRET)) === null, tag, 'alg=none rejected');
    const expired = await auth.signJwt({ sub: 'u1', iat: now - 100, exp: now - 1 }, SECRET);
    expect((await auth.verifyJwt(expired, SECRET)) === null, tag, 'expired token rejected');
    expect((await auth.verifyJwt('garbage', SECRET)) === null && (await auth.verifyJwt('', SECRET)) === null, tag, 'garbage rejected');
  }

  /* 5. returnTo open-redirect guard --------------------------------------- */
  {
    const tag = 'returnTo';
    const good = ['/', '/en/roadmap/', '/paper-intro/mem0/?utm_source=x#quiz', '/%E4%B8%AD%E6%96%87/'];
    const bad = ['//evil.com', '//evil.com/', '/\\evil.com', '/\\/evil.com', 'https://evil.com', 'http:evil.com', 'javascript:alert(1)',
      'evil.com', '', '/\tevil', '/\r\nSet-Cookie:x=1', '/a\\b', ' /x', '/' + 'a'.repeat(600)];
    good.forEach((p) => expect(auth.isSafeReturnTo(p), tag, `${JSON.stringify(p)} should be allowed`));
    bad.forEach((p) => expect(!auth.isSafeReturnTo(p), tag, `${JSON.stringify(p)} should be rejected`));
    expect(auth.isSafeReturnTo(null) === false && auth.isSafeReturnTo(undefined) === false, tag, 'null / undefined rejected');
  }

  /* 6. OAuth round-trip: state cookie (CSRF), redirects, session cookie ---- */
  const env = makeEnv();
  let sessionCookie = '';
  let googleUserId = '';
  {
    const tag = 'oauth-google';
    let r = await call(env, 'GET', '/auth/google?returnTo=' + encodeURIComponent('/en/roadmap/?from=header#top'), { origin: null });
    expect(r.status === 302, tag, `start should 302 (${r.status})`);
    const loc = new URL(r.res.headers.get('Location'));
    expect(loc.origin + loc.pathname === 'https://accounts.google.com/o/oauth2/v2/auth', tag, `redirects to Google (${loc})`);
    expect(loc.searchParams.get('client_id') === 'g-client' && loc.searchParams.get('response_type') === 'code', tag, 'client_id + response_type');
    expect(loc.searchParams.get('redirect_uri') === `${API}/auth/google/callback`, tag, `redirect_uri (${loc.searchParams.get('redirect_uri')})`);
    expect(loc.searchParams.get('scope') === 'openid profile', tag, 'minimal Google scope (no email)');
    const state = loc.searchParams.get('state');
    expect(state && state.length >= 32, tag, 'random state');
    const stateSet = cookieNamed(r.res, auth.STATE_COOKIE);
    expect(stateSet && /HttpOnly/.test(stateSet) && /SameSite=Lax/.test(stateSet) && /Secure/.test(stateSet) && /Path=\/auth\//.test(stateSet) && /Max-Age=600/.test(stateSet), tag, `state cookie attributes (${stateSet})`);
    expect(stateSet && !/Domain=/.test(stateSet), tag, 'state cookie stays host-only');
    const stateCookie = `${auth.STATE_COOKIE}=${cookieValue(stateSet)}`;

    // Each start produces a fresh state.
    const r2 = await call(env, 'GET', '/auth/google', { origin: null });
    expect(new URL(r2.res.headers.get('Location')).searchParams.get('state') !== state, tag, 'state is not reused');

    // CSRF: no cookie / wrong state / tampered cookie / wrong provider -> 400, no session.
    r = await call(env, 'GET', `/auth/google/callback?code=c1&state=${state}`, { origin: null });
    expect(r.status === 400 && !cookieNamed(r.res, auth.SESSION_COOKIE), tag, `callback without state cookie -> 400 (${r.status})`);
    r = await call(env, 'GET', `/auth/google/callback?code=c1&state=${state}x`, { origin: null, cookie: stateCookie });
    expect(r.status === 400 && !cookieNamed(r.res, auth.SESSION_COOKIE), tag, 'mismatched state -> 400');
    const [s0, p0, , sig0] = cookieValue(stateSet).split('.');
    const tampered = `${auth.STATE_COOKIE}=${s0}.${p0}.${Buffer.from('//evil.com').toString('base64url')}.${sig0}`;
    r = await call(env, 'GET', `/auth/google/callback?code=c1&state=${state}`, { origin: null, cookie: tampered });
    expect(r.status === 400, tag, 'state cookie with a swapped returnTo -> 400 (HMAC)');
    r = await call(env, 'GET', `/auth/github/callback?code=c1&state=${state}`, { origin: null, cookie: stateCookie });
    expect(r.status === 400, tag, 'Google state replayed on the GitHub callback -> 400');
    expect(outbound.length === 0, tag, 'no provider call before the state check passes');

    // Reader cancelled on the consent screen: back to the page, no session.
    r = await call(env, 'GET', `/auth/google/callback?error=access_denied&state=${state}`, { origin: null, cookie: stateCookie });
    expect(r.status === 302 && r.res.headers.get('Location') === `${SITE}/en/roadmap/?from=header#top` && !cookieNamed(r.res, auth.SESSION_COOKIE), tag, 'cancel returns to returnTo without a session');

    // Provider failure: fail soft.
    providerMode = 'token-fail';
    r = await call(env, 'GET', `/auth/google/callback?code=bad&state=${state}`, { origin: null, cookie: stateCookie });
    expect(r.status === 302 && !cookieNamed(r.res, auth.SESSION_COOKIE), tag, 'token exchange failure -> back to the site, no session');
    providerMode = 'ok';
    outbound.length = 0;

    // Happy path.
    r = await call(env, 'GET', `/auth/google/callback?code=good-code&state=${state}`, { origin: null, cookie: stateCookie });
    expect(r.status === 302 && r.res.headers.get('Location') === `${SITE}/en/roadmap/?from=header#top`, tag, `success redirects to returnTo (${r.res.headers.get('Location')})`);
    const tokenCall = outbound.find((c) => c.url === 'https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(tokenCall ? tokenCall.init.body : '');
    expect(form.get('code') === 'good-code' && form.get('client_secret') === 'g-secret' && form.get('grant_type') === 'authorization_code' && form.get('redirect_uri') === `${API}/auth/google/callback`, tag, 'token exchange body');
    const sess = cookieNamed(r.res, auth.SESSION_COOKIE);
    expect(sess && /HttpOnly/.test(sess) && /Secure/.test(sess) && /SameSite=Lax/.test(sess) && /Domain=\.datasciocean\.com/.test(sess) && /Path=\//.test(sess) && /Max-Age=2592000/.test(sess), tag, `session cookie attributes (${sess})`);
    const clearState = cookieNamed(r.res, auth.STATE_COOKIE);
    expect(clearState && /Max-Age=0/.test(clearState), tag, 'state cookie is cleared after use');
    const payload = await auth.verifyJwt(cookieValue(sess), SECRET);
    const now = Math.floor(Date.now() / 1000);
    expect(payload && Math.abs(payload.exp - now - 30 * 24 * 3600) < 5 && payload.prv === 'google', tag, `JWT 30-day expiry (${JSON.stringify(payload)})`);
    sessionCookie = `${auth.SESSION_COOKIE}=${cookieValue(sess)}`;
    googleUserId = payload && payload.sub;

    const row = env.DB.raw.prepare('SELECT * FROM users WHERE id = ?').get(googleUserId);
    expect(row && row.provider === 'google' && row.provider_uid === '1098765' && row.display_name === 'Ada Lovelace' && !JSON.stringify(row).includes('example.com'), tag, `stored user row is minimal and sanitised (${JSON.stringify(row)})`);

    // Unsafe returnTo collapses to "/".
    r = await call(env, 'GET', '/auth/google?returnTo=' + encodeURIComponent('//evil.com/x'), { origin: null });
    const st2 = new URL(r.res.headers.get('Location')).searchParams.get('state');
    const ck2 = `${auth.STATE_COOKIE}=${cookieValue(cookieNamed(r.res, auth.STATE_COOKIE))}`;
    r = await call(env, 'GET', `/auth/google/callback?code=again&state=${st2}`, { origin: null, cookie: ck2 });
    expect(r.res.headers.get('Location') === `${SITE}/`, tag, `open redirect blocked (${r.res.headers.get('Location')})`);
    const again = await auth.verifyJwt(cookieValue(cookieNamed(r.res, auth.SESSION_COOKIE)), SECRET);
    expect(again && again.sub === googleUserId, tag, 'second Google login reuses the same user id');
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM users').get().n === 1, tag, 'no duplicate users');
  }
  {
    const tag = 'oauth-github';
    let r = await call(env, 'GET', '/auth/github?returnTo=%2Fpaper-intro%2Fmem0%2F', { origin: null });
    const loc = new URL(r.res.headers.get('Location'));
    expect(loc.origin + loc.pathname === 'https://github.com/login/oauth/authorize' && !loc.searchParams.has('scope'), tag, `GitHub consent URL without scopes (${loc})`);
    const ck = `${auth.STATE_COOKIE}=${cookieValue(cookieNamed(r.res, auth.STATE_COOKIE))}`;
    r = await call(env, 'GET', `/auth/github/callback?code=gh&state=${loc.searchParams.get('state')}`, { origin: null, cookie: ck });
    expect(r.status === 302 && r.res.headers.get('Location') === `${SITE}/paper-intro/mem0/`, tag, 'GitHub callback redirect');
    const ua = outbound.find((c) => c.url === 'https://api.github.com/user');
    expect(ua && ua.init.headers['User-Agent'], tag, 'GitHub API call sends a User-Agent');
    const p = await auth.verifyJwt(cookieValue(cookieNamed(r.res, auth.SESSION_COOKIE)), SECRET);
    const row = p && env.DB.raw.prepare('SELECT * FROM users WHERE id = ?').get(p.sub);
    expect(row && row.provider === 'github' && row.provider_uid === '4242' && row.display_name === 'octo' && p.sub !== googleUserId, tag, `GitHub user row (${JSON.stringify(row)})`);
  }
  {
    const tag = 'oauth-env';
    const local = makeEnv();
    let r = await call(local, 'GET', '/auth/google', { origin: null, base: 'http://localhost:8787' });
    const loc = new URL(r.res.headers.get('Location'));
    const ck = `${auth.STATE_COOKIE}=${cookieValue(cookieNamed(r.res, auth.STATE_COOKIE))}`;
    r = await call(local, 'GET', `/auth/google/callback?code=x&state=${loc.searchParams.get('state')}`, { origin: null, cookie: ck, base: 'http://localhost:8787' });
    const sess = cookieNamed(r.res, auth.SESSION_COOKIE);
    expect(sess && !/Domain=/.test(sess), tag, `localhost session cookie omits Domain (${sess})`);
    const bare = makeEnv({ JWT_SECRET: '', GOOGLE_CLIENT_SECRET: '' });
    r = await call(bare, 'GET', '/auth/google', { origin: null });
    expect(r.status === 503, tag, 'unconfigured secrets -> 503, no redirect');
    r = await call(bare, 'GET', '/auth/me');
    expect(r.status === 200 && r.data.authenticated === false, tag, '/auth/me still answers when sign-in is not configured');
    r = await call(env, 'POST', '/auth/google');
    expect(r.status === 405, tag, 'POST /auth/google -> 405');
    r = await call(env, 'GET', '/auth/unknown');
    expect(r.status === 404, tag, 'unknown /auth route -> 404');
  }

  /* 7. /auth/me + /auth/logout -------------------------------------------- */
  {
    const tag = 'me';
    let r = await call(env, 'GET', '/auth/me');
    expect(r.status === 200 && r.data.authenticated === false && r.data.user === null, tag, 'anonymous /auth/me');
    r = await call(env, 'GET', '/auth/me', { cookie: sessionCookie });
    expect(r.status === 200 && r.data.authenticated && r.data.user.id === googleUserId && r.data.user.provider === 'google' && r.data.user.name === 'Ada Lovelace' && /^https:/.test(r.data.user.avatar), tag, `signed-in /auth/me (${JSON.stringify(r.data)})`);
    expect(!('email' in (r.data.user || {})), tag, '/auth/me exposes no email');
    r = await call(env, 'GET', '/auth/me', { cookie: sessionCookie.slice(0, -3) + 'AAA' });
    expect(r.data.authenticated === false, tag, 'tampered session cookie is anonymous');
    const ghost = await auth.signJwt({ sub: 'deleted-user', iat: 1, exp: Math.floor(Date.now() / 1000) + 60 }, SECRET);
    r = await call(env, 'GET', '/auth/me', { cookie: `${auth.SESSION_COOKIE}=${ghost}` });
    expect(r.data.authenticated === false, tag, 'valid JWT for a deleted user is anonymous');

    r = await call(env, 'POST', '/auth/logout', { origin: null, cookie: sessionCookie });
    expect(r.status === 403, tag, 'logout without Origin -> 403');
    r = await call(env, 'POST', '/auth/logout', { origin: 'https://evil.example', cookie: sessionCookie });
    expect(r.status === 403, tag, 'logout from a foreign origin -> 403');
    r = await call(env, 'GET', '/auth/logout', { cookie: sessionCookie });
    expect(r.status === 405, tag, 'GET /auth/logout -> 405');
    r = await call(env, 'POST', '/auth/logout', { cookie: sessionCookie });
    const cleared = cookieNamed(r.res, auth.SESSION_COOKIE);
    expect(r.status === 200 && cleared && /Max-Age=0/.test(cleared) && /Domain=\.datasciocean\.com/.test(cleared), tag, `logout clears the cookie on the shared domain (${cleared})`);
    expect(r.res.headers.get('Access-Control-Allow-Credentials') === 'true', tag, 'logout response is credentialed');
  }

  /* 8. Progress API -------------------------------------------------------- */
  {
    const tag = 'progress';
    let r = await call(env, 'GET', '/api/progress');
    expect(r.status === 401, tag, 'anonymous GET -> 401');
    r = await call(env, 'GET', '/api/progress', { cookie: sessionCookie, origin: null });
    expect(r.status === 403, tag, 'GET without Origin -> 403 (credentialed API is browser-only)');
    r = await call(env, 'PUT', '/api/progress', { cookie: sessionCookie, origin: 'https://evil.example', body: { posts: {} } });
    expect(r.status === 403, tag, 'PUT from a foreign origin -> 403');
    r = await call(env, 'GET', '/api/progress', { cookie: sessionCookie });
    expect(r.status === 200 && r.data.count === 0, tag, 'empty table for a new user');

    // Remote (another device) already has some progress.
    r = await call(env, 'PUT', '/api/progress', {
      cookie: sessionCookie,
      body: {
        posts: {
          'paper-intro/mem0': { done: true, doneAt: '2026-11-01T10:00:00.000Z', quiz: { best: 2, total: 4, perfect: false, attempts: 1 } },
          'ai-concept/context-engineering': { done: false, doneAt: null, quiz: { best: 3, total: 3, perfect: true, attempts: 2 } },
          'paper-intro/remote-only': { done: true, doneAt: '2026-10-01T00:00:00.000Z', quiz: null },
        },
      },
    });
    expect(r.status === 200 && r.data.saved === 3, tag, `PUT saves 3 (${JSON.stringify(r.data)})`);

    r = await call(env, 'PUT', '/api/progress', { cookie: sessionCookie, body: 'not json' });
    expect(r.status === 400, tag, 'invalid JSON -> 400');
    r = await call(env, 'PUT', '/api/progress', { cookie: sessionCookie, body: '{"posts":{}}', contentType: 'text/plain' });
    expect(r.status === 415, tag, 'non-JSON content type -> 415 (forces a CORS preflight)');
    const tooMany = {};
    for (let i = 0; i < progress.MAX_ENTRIES + 1; i++) tooMany[`other/p${i}`] = { done: true };
    r = await call(env, 'PUT', '/api/progress', { cookie: sessionCookie, body: { posts: tooMany } });
    expect(r.status === 413, tag, 'more than MAX_ENTRIES -> 413');

    // This browser's localStorage, merged on sign-in.
    r = await call(env, 'POST', '/api/progress/merge', {
      cookie: sessionCookie,
      body: {
        posts: {
          'paper-intro/mem0': { done: false, doneAt: '2026-12-01T00:00:00.000Z', quiz: { best: 3, total: 4, perfect: false, attempts: 3, at: 'x' } },
          'ai-concept/context-engineering': { done: true, doneAt: '2026-12-02T00:00:00.000Z', quiz: { best: 1, total: 3, perfect: false, attempts: 1 } },
          'other/local-only': { done: true, doneAt: '2026-12-03T00:00:00.000Z', quiz: { best: 5, total: 5, perfect: true, attempts: 1 } },
          '../../etc/passwd': { done: true },
          'bad key with spaces': { done: true },
          'paper-intro/broken': 'not an object',
        },
      },
    });
    const m = r.data && r.data.posts;
    expect(r.status === 200 && r.data.merged === true, tag, `merge status (${r.status})`);
    expect(m && Object.keys(m).length === 4 && r.data.count === 4, tag, `merge returns the full union table (${m && Object.keys(m).join(',')})`);
    const mem0 = m && m['paper-intro/mem0'];
    expect(mem0 && mem0.done === true && mem0.doneAt === '2026-11-01T10:00:00.000Z', tag, `completed = local || remote (${JSON.stringify(mem0)})`);
    expect(mem0 && mem0.quiz.best === 3 && mem0.quiz.total === 4 && mem0.quiz.perfect === false && mem0.quiz.attempts === 3, tag, 'quiz_best_score = max, attempts = max');
    const ce = m && m['ai-concept/context-engineering'];
    expect(ce && ce.done === true && ce.quiz.best === 3 && ce.quiz.perfect === true, tag, `quiz_aced = local || remote, best = max (${JSON.stringify(ce)})`);
    expect(m && m['paper-intro/remote-only'] && m['paper-intro/remote-only'].done === true && m['paper-intro/remote-only'].quiz === null, tag, 'remote-only post is returned');
    expect(m && m['other/local-only'] && m['other/local-only'].quiz.perfect === true, tag, 'local-only post is stored');
    expect(m && !Object.keys(m).some((k) => /passwd|spaces|broken/.test(k)), tag, 'invalid keys / entries are dropped');

    // The merge is persisted and idempotent.
    r = await call(env, 'GET', '/api/progress', { cookie: sessionCookie });
    expect(JSON.stringify(r.data.posts) === JSON.stringify(m), tag, 'GET after merge returns the merged table');
    r = await call(env, 'POST', '/api/progress/merge', { cookie: sessionCookie, body: { posts: m } });
    expect(r.data.written === 0 && JSON.stringify(r.data.posts) === JSON.stringify(m), tag, 'merging the same state twice writes nothing');

    // Later Mark-as-Done toggle off + a worse quiz retry: done follows the reader, best score never drops.
    r = await call(env, 'PUT', '/api/progress', {
      cookie: sessionCookie,
      body: { posts: { 'paper-intro/mem0': { done: false, doneAt: '2026-12-05T00:00:00.000Z', quiz: { best: 1, total: 4, perfect: false, attempts: 4 } } } },
    });
    r = await call(env, 'GET', '/api/progress', { cookie: sessionCookie });
    const after = r.data.posts['paper-intro/mem0'];
    expect(after.done === false && after.doneAt === null && after.quiz.best === 3 && after.quiz.attempts === 4, tag, `PUT toggles done but keeps the best score (${JSON.stringify(after)})`);

    // Users are isolated from each other.
    const other = await auth.signJwt({ sub: env.DB.raw.prepare("SELECT id FROM users WHERE provider='github'").get().id, iat: 1, exp: Math.floor(Date.now() / 1000) + 60 }, SECRET);
    r = await call(env, 'GET', '/api/progress', { cookie: `${auth.SESSION_COOKIE}=${other}` });
    expect(r.status === 200 && r.data.count === 0, tag, 'another user sees none of this progress');
    r = await call(env, 'DELETE', '/api/progress', { cookie: sessionCookie });
    expect(r.status === 405, tag, 'DELETE -> 405');
    r = await call(env, 'GET', '/api/unknown', { cookie: sessionCookie });
    expect(r.status === 404, tag, 'unknown /api route -> 404');

    // Pure merge helper.
    const a = progress.normalizeEntry({ done: true, doneAt: '2026-12-01T00:00:00Z', quiz: { best: 99, total: 3, perfect: false } });
    expect(a.best === 3 && a.aced === true, tag, 'best is clamped to total and a full score counts as aced');
  }

  if (failures.length) {
    console.log(`\nFAILED (${failures.length} of ${checks} checks):\n` + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
  console.log(`OK: ${checks} Worker v2 checks passed (legacy routes, CORS, JWT, OAuth state + returnTo, /auth/me, logout, progress merge)`);
})().catch((e) => {
  console.error('unexpected error:', e && e.stack ? e.stack : e);
  process.exit(1);
});
