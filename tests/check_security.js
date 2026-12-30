#!/usr/bin/env node
/*
 * Security regression suite (Backlog #8 audit). Runs offline: D1 is an in-memory node:sqlite database loaded from
 * cloudflare-worker/schema.sql, outbound fetch is stubbed and recorded, the chat Markdown renderer is evaluated in a
 * vm sandbox.
 *
 * Worker
 *   - JWT: alg none / HS512 / missing alg, tampered signature, expired, missing sub -> rejected
 *   - returnTo open redirect matrix (//, /\, control characters, schemes, encoded slashes) and the real 302 Location
 *   - session cookie attributes (HttpOnly; Secure; SameSite=Lax; Domain) and the OAuth state cookie (HttpOnly, /auth/)
 *   - CORS: look-alike origins never get Access-Control-Allow-Credentials; ACAO is never '*'; every mutating route
 *     refuses a foreign Origin (403) and the JSON routes refuse a non-JSON Content-Type (415)
 *   - request bodies: Content-Length over the limit is refused before reading, chunked bodies are cut off while
 *     streaming, /api/progress, /api/chat and /like answer 413 / ignore oversized bodies; per-user progress row cap
 *   - /event never reads a body and stores no IP, User-Agent, user id or unsanitised text
 *   - avatar / name re-validated when read back from D1 (javascript: / data: never reach /auth/me)
 *   - FTS5 MATCH injection (quotes, *, NEAR, OR, -, column:, SQL) never reaches the query syntax
 *   - agent tools: fetch_article never fetches outside SITE_ORIGIN/<section>/<slug>/index.md (.., %2e%2e, @, ?, #);
 *     get_reader_progress ignores model-supplied user ids
 *   - /api/chat/sessions: another owner's id -> 404, malformed %-escape -> 404 (no uncaught exception)
 *   - X-Content-Type-Options: nosniff on every Worker answer; unexpected exceptions -> generic 500 JSON
 * Frontend
 *   - chat.js renderMarkdown: only allow-listed tags / attributes, href only http(s) or site-relative, NUL
 *     placeholder forgery cannot break out of an attribute
 * Templates, CI and secrets (static)
 *   - every safeJS is fed by jsonify; safeHTML / safeURL only where reviewed
 *   - hugo.yaml: least-privilege job permissions, Hugo .deb checksum verified
 *   - every workflow: actions pinned to a full commit SHA, persist-credentials: false, no pull_request_target;
 *     only hugo.yaml may hold a write permission
 *   - no API key / token / private key pattern in tracked files
 *   - with --root public: every <script type="application/(ld+)json"> block parses and holds no raw '<'
 *
 * Usage: scripts/node.sh tests/check_security.js [--root public]      Exit 0 = pass, 1 = fail.
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { execFileSync } = require('child_process');

const origEmitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String((w && w.message) || w).includes('SQLite')) return;
  return origEmitWarning.call(process, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const WORKER_DIR = path.join(ROOT, 'cloudflare-worker');
const SCHEMA = fs.readFileSync(path.join(WORKER_DIR, 'schema.sql'), 'utf8');
const argRoot = (() => { const i = process.argv.indexOf('--root'); return i > 0 ? path.resolve(process.argv[i + 1]) : null; })();

/* ------------------------------------------------------------------ D1 mock */
function createD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  class Stmt {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...params) { return new Stmt(this.sql, params); }
    async first() { const r = db.prepare(this.sql).get(...this.params); return r === undefined ? null : { ...r }; }
    async all() { return { results: db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })), success: true }; }
    async run() { const r = db.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: r.changes } }; }
  }
  return {
    raw: db,
    prepare: (sql) => new Stmt(sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

/* ------------------------------------------------------------ harness */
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
const makeEnv = (o = {}) => ({
  DB: createD1(), ALLOWED_ORIGIN: SITE, SITE_ORIGIN: SITE, AUTH_ORIGIN: API, COOKIE_DOMAIN: '.datasciocean.com',
  JWT_SECRET: SECRET, GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs', GITHUB_CLIENT_ID: 'h', GITHUB_CLIENT_SECRET: 'hs',
  LLM_PROVIDER: 'fake', ...o,
});
const makeCtx = () => ({ waitUntil() {}, passThroughOnException() {} });

const outbound = [];
globalThis.fetch = async (input) => {
  const url = String(input && input.url ? input.url : input);
  outbound.push(url);
  return new Response('not found', { status: 404 });
};

const b64u = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

(async () => {
  const worker = (await import(path.join(WORKER_DIR, 'metrics-worker.js'))).default;
  const auth = await import(path.join(WORKER_DIR, 'src', 'auth.js'));
  const util = await import(path.join(WORKER_DIR, 'src', 'util.js'));
  const progress = await import(path.join(WORKER_DIR, 'src', 'progress.js'));
  const search = await import(path.join(WORKER_DIR, 'src', 'search.js'));
  const agentTools = await import(path.join(WORKER_DIR, 'src', 'agent-tools.js'));

  async function call(env, method, p, { origin = SITE, cookie, body, contentType, headers: extra = {} } = {}) {
    const headers = { ...extra };
    if (origin) headers.Origin = origin;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined && contentType !== null) headers['Content-Type'] = contentType || 'application/json';
    const init = { method, headers, redirect: 'manual' };
    if (body !== undefined) {
      init.body = typeof body === 'string' || body instanceof ReadableStream ? body : JSON.stringify(body);
      if (body instanceof ReadableStream) init.duplex = 'half';
    }
    const res = await worker.fetch(new Request(API + p, init), env, makeCtx());
    const text = res.status === 204 || res.status === 302 ? '' : await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    return { res, data, status: res.status };
  }

  async function signIn(env, avatar = 'https://lh3.googleusercontent.com/a/x', name = 'Reader') {
    const id = `user-${Math.random().toString(36).slice(2)}`;
    env.DB.raw.prepare(`INSERT INTO users (id, provider, provider_uid, display_name, avatar_url, created_at, last_login_at)
      VALUES (?, 'google', ?, ?, ?, datetime('now'), datetime('now'))`).run(id, id, name, avatar);
    const now = Math.floor(Date.now() / 1000);
    return { id, cookie: `${auth.SESSION_COOKIE}=${await auth.signJwt({ sub: id, iat: now, exp: now + 3600 }, SECRET)}` };
  }

  /* 1. JWT ------------------------------------------------------------------ */
  {
    const tag = 'jwt';
    const now = Math.floor(Date.now() / 1000);
    const good = await auth.signJwt({ sub: 'u1', iat: now, exp: now + 60 }, SECRET);
    expect((await auth.verifyJwt(good, SECRET)) !== null, tag, 'a valid HS256 token verifies');
    const [h, p, s] = good.split('.');
    const forge = (header) => `${b64u(JSON.stringify(header))}.${p}.${s}`;
    expect((await auth.verifyJwt(`${b64u('{"alg":"none","typ":"JWT"}')}.${p}.`, SECRET)) === null, tag, 'alg none (empty signature) rejected');
    expect((await auth.verifyJwt(forge({ alg: 'none', typ: 'JWT' }), SECRET)) === null, tag, 'alg none (copied signature) rejected');
    expect((await auth.verifyJwt(forge({ alg: 'HS512', typ: 'JWT' }), SECRET)) === null, tag, 'alg HS512 rejected');
    expect((await auth.verifyJwt(forge({ typ: 'JWT' }), SECRET)) === null, tag, 'missing alg rejected');
    expect((await auth.verifyJwt(`${h}.${b64u(JSON.stringify({ sub: 'admin', exp: now + 60 }))}.${s}`, SECRET)) === null, tag, 'swapped payload rejected');
    expect((await auth.verifyJwt(`${h}.${p}.${s.slice(0, -2)}AA`, SECRET)) === null, tag, 'tampered signature rejected');
    expect((await auth.verifyJwt(good, 'other-secret')) === null, tag, 'other secret rejected');
    expect((await auth.verifyJwt(await auth.signJwt({ sub: 'u1', exp: now - 1 }, SECRET), SECRET)) === null, tag, 'expired rejected');
    expect((await auth.verifyJwt(await auth.signJwt({ exp: now + 60 }, SECRET), SECRET)) === null, tag, 'missing sub rejected');
    expect((await auth.verifyJwt(await auth.signJwt({ sub: 'u1' }, SECRET), SECRET)) === null, tag, 'missing exp rejected');
    expect((await auth.verifyJwt(`${good}.x`, SECRET)) === null && (await auth.verifyJwt('', SECRET)) === null, tag, 'malformed rejected');
    const env = makeEnv();
    const r = await call(env, 'GET', '/auth/me', { cookie: `${auth.SESSION_COOKIE}=${b64u('{"alg":"none"}')}.${b64u(JSON.stringify({ sub: 'x', exp: now + 60 }))}.` });
    expect(r.status === 200 && r.data.authenticated === false, tag, '/auth/me ignores an alg:none cookie');
  }

  /* 2. returnTo open redirect -------------------------------------------- */
  {
    const tag = 'returnTo';
    const bad = ['//evil.com', '/\\evil.com', '/\\/evil.com', '\\\\evil.com', 'https://evil.com', 'http://evil.com/', 'javascript:alert(1)',
      'data:text/html,x', '/\tevil', '/\n/evil.com', '/\r\n/evil.com', '/\u0000x', ' /x', 'evil.com', '', '/'.repeat(1) + 'x'.repeat(600), '/a\\b'];
    bad.forEach((v) => expect(auth.isSafeReturnTo(v) === false, tag, `rejects ${JSON.stringify(v)}`));
    ['/', '/paper-intro/mem0/', '/en/roadmap/?track=llm#step-2', '/%2F%2Fevil.com', '/@evil.com', '/tags/'].forEach((v) =>
      expect(auth.isSafeReturnTo(v) === true, tag, `accepts site path ${JSON.stringify(v)}`));
    const env = makeEnv();
    for (const rt of ['//evil.com/x', '/\\evil.com', 'https://evil.com', '/%2F%2Fevil.com', '/@evil.com']) {
      const step1 = await call(env, 'GET', `/auth/google?returnTo=${encodeURIComponent(rt)}`, { origin: null });
      const state = new URL(step1.res.headers.get('Location')).searchParams.get('state');
      const stateCookie = step1.res.headers.getSetCookie().find((c) => c.startsWith(`${auth.STATE_COOKIE}=`));
      expect(/HttpOnly/.test(stateCookie) && /Path=\/auth\//.test(stateCookie) && /SameSite=Lax/.test(stateCookie) && /Secure/.test(stateCookie), tag, 'state cookie HttpOnly; Secure; SameSite=Lax; Path=/auth/');
      // Reader cancels at the provider -> redirect back without a code: Location must stay on the site.
      const back = await call(env, 'GET', `/auth/google/callback?state=${state}&error=access_denied`, { origin: null, cookie: stateCookie.split(';')[0] });
      const loc = back.res.headers.get('Location') || '';
      expect(back.status === 302 && new URL(loc).origin === SITE && loc.startsWith(`${SITE}/`), tag, `302 stays on ${SITE} for ${rt} (${loc})`);
    }
    const forged = await call(env, 'GET', '/auth/google/callback?state=abc&code=x', { origin: null, cookie: `${auth.STATE_COOKIE}=abc.google.${b64u('//evil.com')}.0.sig` });
    expect(forged.status === 400 && !forged.res.headers.get('Location'), tag, 'forged state cookie -> 400, no redirect');
    expect(!JSON.stringify(forged.data).match(/stack|Error:|at \w+ \(/), tag, 'state error leaks no stack');
  }

  /* 3. Session cookie attributes + avatar re-validation -------------------- */
  {
    const tag = 'cookie+avatar';
    const c = auth.serializeCookie(auth.SESSION_COOKIE, 'v', { maxAge: 10, domain: '.datasciocean.com' });
    expect(/HttpOnly/.test(c) && /Secure/.test(c) && /SameSite=Lax/.test(c) && /Domain=\.datasciocean\.com/.test(c), tag, `session cookie attributes (${c})`);
    ['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', 'http://x.com/a.png', 'https://x.com/"onerror="x', '//x.com/a', ' https://x.com/a b']
      .forEach((v) => expect(auth.cleanAvatar(v) === '', tag, `cleanAvatar rejects ${JSON.stringify(v)}`));
    expect(auth.cleanAvatar('https://avatars.githubusercontent.com/u/1?v=4') === 'https://avatars.githubusercontent.com/u/1?v=4', tag, 'cleanAvatar keeps https');
    const env = makeEnv();
    const u = await signIn(env, 'javascript:alert(document.cookie)', '<img src=x onerror=alert(1)>');
    const me = await call(env, 'GET', '/auth/me', { cookie: u.cookie });
    expect(me.data.authenticated && me.data.user.avatar === '' && !/[<>]/.test(me.data.user.name), tag, `/auth/me re-validates stored avatar / name (${JSON.stringify(me.data.user)})`);
    expect(!('email' in me.data.user), tag, '/auth/me has no email');
  }

  /* 4. CORS / CSRF ---------------------------------------------------------- */
  {
    const tag = 'cors';
    const env = makeEnv();
    const u = await signIn(env);
    for (const o of ['https://datasciocean.com.evil.com', 'https://evil-datasciocean.com', 'http://datasciocean.com', 'null', 'https://datasciocean.co', 'https://api.datasciocean.com.evil.io']) {
      const r = await call(env, 'GET', '/auth/me', { origin: o, cookie: u.cookie });
      expect(r.res.headers.get('Access-Control-Allow-Credentials') !== 'true' && r.res.headers.get('Access-Control-Allow-Origin') !== o, tag, `no credentialed CORS for ${o}`);
      const put = await call(env, 'PUT', '/api/progress', { origin: o, cookie: u.cookie, body: { posts: { 'a/b': { done: true } } } });
      expect(put.status === 403, tag, `PUT /api/progress from ${o} -> 403 (${put.status})`);
    }
    const ok = await call(env, 'GET', '/auth/me', { cookie: u.cookie });
    expect(ok.res.headers.get('Access-Control-Allow-Origin') === SITE && ok.res.headers.get('Access-Control-Allow-Credentials') === 'true', tag, 'site origin gets credentialed CORS');
    for (const o of [SITE, 'https://evil.com', '']) {
      const r = await call(env, 'GET', '/metrics?slug=a/b', { origin: o || null });
      expect(r.res.headers.get('Access-Control-Allow-Origin') !== '*', tag, `ACAO is never * (origin ${o || 'none'})`);
    }
    const evil = 'https://evil.com';
    const mut = [
      ['POST', '/hit?slug=a/b'], ['POST', '/like?slug=a/b'], ['POST', '/event?event=quiz_start'], ['POST', '/auth/logout'],
      ['PUT', '/api/progress'], ['POST', '/api/progress/merge'], ['POST', '/api/chat'], ['DELETE', '/api/chat/sessions'], ['DELETE', '/api/chat/sessions/abcdefgh-1234'],
    ];
    for (const [m, p] of mut) {
      const r = await call(env, m, p, { origin: evil, cookie: u.cookie, body: m === 'DELETE' ? undefined : {} });
      expect(r.status === 403, tag, `${m} ${p} from a foreign Origin -> 403 (${r.status})`);
    }
    // Credentialed mutating routes also refuse a missing Origin (non-browser / stripped header).
    for (const [m, p] of [['POST', '/auth/logout'], ['PUT', '/api/progress'], ['POST', '/api/progress/merge'], ['POST', '/api/chat'], ['DELETE', '/api/chat/sessions']]) {
      const r = await call(env, m, p, { origin: null, cookie: u.cookie, body: m === 'DELETE' ? undefined : {} });
      expect(r.status === 403, tag, `${m} ${p} without Origin -> 403 (${r.status})`);
    }
    // Simple-request CSRF (text/plain / form bodies need no preflight): JSON routes refuse them.
    for (const [m, p] of [['PUT', '/api/progress'], ['POST', '/api/progress/merge'], ['POST', '/api/chat']]) {
      for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
        const r = await call(env, m, p, { cookie: u.cookie, body: '{"posts":{}}', contentType: ct });
        expect(r.status === 415, tag, `${m} ${p} with ${ct} -> 415 (${r.status})`);
      }
    }
  }

  /* 5. Body size / DoS ------------------------------------------------------ */
  {
    const tag = 'body';
    let touched = false;
    const fake = { headers: new Headers({ 'Content-Length': String(50 * 1024 * 1024) }), body: { getReader() { touched = true; throw new Error('read'); } } };
    const r0 = await util.readBodyText(fake, 1024);
    expect(r0.tooLarge === true && !touched, tag, 'Content-Length over the limit -> refused before reading');
    let pulls = 0;
    const endless = () => new ReadableStream({ pull(c) { pulls++; c.enqueue(new Uint8Array(64 * 1024)); } });
    const r1 = await util.readBodyText(new Request(API, { method: 'POST', body: endless(), duplex: 'half' }), 256 * 1024);
    expect(r1.tooLarge === true && pulls < 10, tag, `unsized endless body cut off while streaming (${pulls} chunks)`);
    const r2 = await util.readBodyText(new Request(API, { method: 'POST', body: '{"a":"資料"}' }), 1024);
    expect(r2.text === '{"a":"資料"}', tag, 'small UTF-8 body read intact');

    const env = makeEnv();
    const u = await signIn(env);
    let r = await call(env, 'PUT', '/api/progress', { cookie: u.cookie, body: endless() });
    expect(r.status === 413, tag, `PUT /api/progress endless chunked body -> 413 (${r.status})`);
    r = await call(env, 'POST', '/api/chat', { body: endless() });
    expect(r.status === 413, tag, `POST /api/chat endless chunked body -> 413 (${r.status})`);
    r = await call(env, 'POST', '/api/chat', { body: JSON.stringify({ lang: 'en', messages: [{ role: 'user', content: 'x' }], pad: 'y'.repeat(50 * 1024) }) });
    expect(r.status === 413, tag, `POST /api/chat 50 KB -> 413 (${r.status})`);
    r = await call(env, 'POST', '/like?slug=a/b', { body: endless() });
    expect(r.status === 200 && r.data.likes === 1, tag, `/like ignores an endless JSON body (delta 1) (${r.status} ${JSON.stringify(r.data)})`);
    // /event takes everything from the query string: a body is never read, stored or echoed.
    const readBefore = pulls;
    r = await call(env, 'POST', '/event?event=newsletter_submit&label=post&slug=a/b', { body: endless() });
    expect(r.status === 200 && pulls - readBefore <= 2, tag, `/event never consumes a body (${r.status}, ${pulls - readBefore} chunks)`);
    r = await call(env, 'POST', "/event?event=widget_use&label=x'%3BDROP%20TABLE%20events%3B--&slug=%3Cscript%3E", { headers: { 'CF-Connecting-IP': '203.0.113.9', 'User-Agent': 'UA-probe' }, cookie: u.cookie });
    const evDump = JSON.stringify(env.DB.raw.prepare('SELECT * FROM events').all());
    expect(r.status === 200 && !/203\.0\.113\.9|UA-probe|[<>']/.test(evDump) && !evDump.includes(u.id), tag, `events rows hold no IP, User-Agent, user id or markup (${evDump})`);
    // Contract kept: a CJK history near the old character limit (more bytes than chars) is still accepted.
    const cjk = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '注'.repeat(2400) }));
    r = await call(env, 'POST', '/api/chat', { body: { lang: 'zh-tw', messages: [...cjk, { role: 'user', content: '什麼是注意力機制？' }] } });
    expect(r.status !== 413, tag, `CJK history (~58 KB UTF-8, < 48K chars) is not 413 (${r.status})`);

    // Per-user row cap: made-up post keys cannot grow D1 without bound.
    const many = (from, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`junk/k${from + i}`, { done: true }]));
    for (let i = 0; i < progress.MAX_ROWS_PER_USER; i += progress.MAX_ENTRIES) {
      r = await call(env, 'PUT', '/api/progress', { cookie: u.cookie, body: { posts: many(i, progress.MAX_ENTRIES) } });
    }
    expect(r.status === 200, tag, `fills up to MAX_ROWS_PER_USER (${r.status})`);
    r = await call(env, 'PUT', '/api/progress', { cookie: u.cookie, body: { posts: many(progress.MAX_ROWS_PER_USER, 1) } });
    expect(r.status === 413, tag, `one more new key -> 413 (${r.status})`);
    r = await call(env, 'POST', '/api/progress/merge', { cookie: u.cookie, body: { posts: many(progress.MAX_ROWS_PER_USER, 1) } });
    expect(r.status === 413, tag, `merge with a new key over the cap -> 413 (${r.status})`);
    r = await call(env, 'PUT', '/api/progress', { cookie: u.cookie, body: { posts: { 'junk/k0': { done: false } } } });
    expect(r.status === 200, tag, `updating an existing key still works at the cap (${r.status})`);
  }

  /* 6. FTS5 MATCH injection ----------------------------------------------- */
  {
    const tag = 'fts5';
    const env = makeEnv();
    env.DB.raw.prepare(`INSERT INTO article_chunks (chunk_id, post_key, lang, title, heading, url, difficulty, tags, date, content)
      VALUES ('c1', 'paper-intro/mem0', 'zh-tw', 'Mem0', 'intro', '/paper-intro/mem0/', 2, 'LLM', '2026-01-01', 'memory layer')`).run();
    env.DB.raw.prepare('INSERT INTO article_chunks_fts (chunk_id, post_key, lang, title, heading, tags, body) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('c1', 'paper-intro/mem0', 'zh-tw', 'mem0', 'intro', 'llm', 'memory layer');
    const nasty = ['"', '""', 'mem0"', '*', 'mem*', 'NEAR(memory layer, 2)', 'memory OR layer', 'memory AND NOT layer', '-memory', 'title:mem0',
      '{title body}:memory', '^memory', "'); DROP TABLE users; --", 'memory) OR (1=1', 'a"b"c', '\u0000memory', '記憶"*:'];
    for (const q of nasty) {
      const terms = search.queryTerms(q);
      const match = search.buildMatchQuery(terms);
      expect(terms.every((t) => /^[a-z0-9]+$/.test(t) || /^[^\x00-\x7f]+$/.test(t)), tag, `terms of ${JSON.stringify(q)} are plain tokens (${JSON.stringify(terms)})`);
      expect(!match || /^"[^"]+"( OR "[^"]+")*$/.test(match), tag, `MATCH of ${JSON.stringify(q)} is only quoted terms (${match})`);
      let threw = null;
      try { await search.sparseSearch(env.DB, q, { lang: 'zh-tw' }); } catch (e) { threw = e; }
      expect(!threw, tag, `sparseSearch(${JSON.stringify(q)}) does not throw (${threw && threw.message})`);
    }
    expect(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'users'").get().n === 1, tag, 'users table still there');
  }

  /* 7. Agent tools: SSRF / path traversal, progress isolation -------------- */
  {
    const tag = 'agent-tools';
    const env = makeEnv();
    const a = await signIn(env);
    const b = await signIn(env);
    env.DB.raw.prepare("INSERT INTO user_progress (user_id, post_key, completed, updated_at) VALUES (?, 'paper-intro/secret-b', 1, datetime('now'))").run(b.id);
    env.DB.raw.prepare("INSERT INTO user_progress (user_id, post_key, completed, updated_at) VALUES (?, 'paper-intro/mine-a', 1, datetime('now'))").run(a.id);
    const tools = agentTools.createAgentTools({ env, ctx: makeCtx(), verifiedUserId: a.id, lang: 'zh-tw' });
    const run = async (name, args) => {
      const t = tools.find((x) => x.name === name);
      const prepared = t.prepareArguments ? t.prepareArguments(args) : args;
      return JSON.parse((await t.execute('x', prepared)).content[0].text);
    };
    outbound.length = 0;
    const slugs = ['../../auth/me', '..%2f..%2fauth/me', '%2e%2e/%2e%2e/api', 'paper-intro/../../x', 'a@evil.com/x', 'paper-intro/x?y=1', 'paper-intro/x#y',
      '//evil.com/x', 'https://evil.com/a', 'paper-intro\\..\\x', 'paper-intro/x/y/z/w', 'paper-intro/%00', ' paper-intro/x', 'paper-intro/x;y', 'paper-intro/ok'];
    for (const s of slugs) await run('fetch_article', { slug: s });
    const safe = /^https:\/\/datasciocean\.com\/(en\/)?[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*){0,2}\/index\.md$/;
    expect(outbound.length >= 1 && outbound.every((u) => safe.test(u) && !u.includes('..')), tag, `fetch_article only fetches SITE_ORIGIN/<key>/index.md (${JSON.stringify(outbound)})`);
    const p = await run('get_reader_progress', { user_id: b.id, sql: 'SELECT * FROM users' });
    expect(p.completed.includes('paper-intro/mine-a') && !p.completed.includes('paper-intro/secret-b'), tag, `get_reader_progress ignores a model-supplied user id (${JSON.stringify(p.completed)})`);
  }

  /* 8. Sessions IDOR + malformed ids + headers + global catch -------------- */
  {
    const tag = 'sessions+headers';
    const env = makeEnv();
    const a = await signIn(env);
    const b = await signIn(env);
    env.DB.raw.prepare(`INSERT INTO chat_sessions (id, owner_key, title, lang, created_at, updated_at, expires_at)
      VALUES ('sess-bbbbbbbb', ?, 'b secret', 'en', datetime('now'), datetime('now'), datetime('now', '+1 day'))`).run(`u:${b.id}`);
    let r = await call(env, 'GET', '/api/chat/sessions/sess-bbbbbbbb', { cookie: a.cookie });
    expect(r.status === 404, tag, `another owner's session -> 404 (${r.status})`);
    r = await call(env, 'DELETE', '/api/chat/sessions/sess-bbbbbbbb', { cookie: a.cookie });
    expect(r.status === 404 && env.DB.raw.prepare("SELECT COUNT(*) AS n FROM chat_sessions WHERE id = 'sess-bbbbbbbb'").get().n === 1, tag, 'cannot delete another owner\'s session');
    r = await call(env, 'GET', '/api/chat/sessions', { cookie: a.cookie });
    expect(r.status === 200 && r.data.sessions.length === 0, tag, 'list shows none of b\'s sessions');
    r = await call(env, 'GET', '/api/chat/sessions/%E0%A4%A', { cookie: a.cookie });
    expect(r.status === 404 && r.data && r.data.code === 'NOT_FOUND', tag, `malformed %-escape -> 404 JSON (${r.status})`);
    r = await call(env, 'DELETE', '/api/chat/sessions/%ZZ', { cookie: a.cookie });
    expect(r.status === 404, tag, `malformed %-escape on DELETE -> 404 (${r.status})`);

    for (const [m, p, o] of [['GET', '/metrics?slug=a/b'], ['GET', '/auth/me'], ['GET', '/api/progress', { cookie: a.cookie }], ['GET', '/api/chat/quota'],
      ['GET', '/api/chat/sessions'], ['GET', '/nope'], ['OPTIONS', '/api/chat']]) {
      r = await call(env, m, p, o || {});
      expect(r.res.headers.get('X-Content-Type-Options') === 'nosniff', tag, `${m} ${p} has nosniff`);
    }
    r = await call(env, 'GET', '/api/chat/quota');
    expect(/private/.test(r.res.headers.get('Cache-Control')) && /no-store/.test(r.res.headers.get('Cache-Control')), tag, 'quota is private, no-store');
    r = await call(env, 'GET', '/auth/me', { cookie: a.cookie });
    expect(/no-store/.test(r.res.headers.get('Cache-Control')), tag, '/auth/me is no-store');

    const boom = makeEnv();
    Object.defineProperty(boom, 'CHAT_ENABLED', { get() { throw new Error('secret internals /path/x.js:1'); } });
    r = await call(boom, 'GET', '/api/chat/quota');
    expect(r.status === 500 && r.data && r.data.error === 'internal error' && !/internals/.test(JSON.stringify(r.data)), tag, `unexpected exception -> generic 500 JSON (${r.status} ${JSON.stringify(r.data)})`);
    expect(r.res.headers.get('X-Content-Type-Options') === 'nosniff', tag, '500 fallback has nosniff');
  }

  /* 9. chat.js Markdown renderer (frontend XSS) ---------------------------- */
  {
    const tag = 'chat-markdown';
    const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'chat.js'), 'utf8');
    const start = src.indexOf('const ESC = {');
    const end = src.indexOf('function hasMath');
    expect(start > 0 && end > start, tag, 'renderer block located in chat.js');
    const sandbox = { location: { origin: SITE }, window: {} };
    vm.createContext(sandbox);
    const { renderMarkdown } = vm.runInContext(`${src.slice(start, end)}; ({ renderMarkdown, safeHref })`, sandbox);
    const TAGS = new Set(['p', 'a', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'hr', 'br', 'div', 'span']);
    const ATTRS = new Set(['href', 'target', 'rel', 'class']);
    const audit = (html) => {
      const problems = [];
      const tagRe = /<\/?([a-zA-Z][\w-]*)([^>]*)>/g;
      let m;
      while ((m = tagRe.exec(html))) {
        if (!TAGS.has(m[1].toLowerCase())) problems.push(`tag ${m[1]}`);
        const attrRe = /([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;
        let a;
        while ((a = attrRe.exec(m[2]))) {
          const name = a[1].toLowerCase();
          if (!ATTRS.has(name)) problems.push(`attr ${a[1]}`);
          if (name === 'href') {
            const v = (a[2] || '').replace(/^["']|["']$/g, '').replace(/&amp;/g, '&');
            if (!/^(https?:\/\/|\/(?![/\\]))/i.test(v)) problems.push(`href ${v}`);
          }
        }
      }
      return problems;
    };
    const payloads = [
      '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '[x](JaVaScRiPt:alert(1))', '[x](data:text/html,<b>)',
      '[x](//evil.com)', '[x](/\\evil.com)', '[x](vbscript:msgbox)', '[x](https://e.com"onmouseover="alert(1))', "[x](https://e.com'onmouseover='alert(1))",
      '[<img src=x onerror=1>](https://ok.com)', '```\n</code></pre><script>1</script>\n```', '`<b onclick=1>`', '$$\\href{javascript:alert(1)}{x}$$',
      '> <iframe src=javascript:1>', '- [a](/ok) <svg onload=1>', '**<u>x</u>**', '&lt;script&gt;', '[x](/ok&quot; onclick=&quot;1)',
      '```\ncode\n```\n[x](/a\u00000\u0000)', '\\(x\\) [y](/b\u00000\u0000z)', '[x](https://ok.com/\u0000)',
    ];
    for (const p of payloads) {
      const html = renderMarkdown(p);
      const probs = audit(html);
      expect(!probs.length, tag, `${JSON.stringify(p)} -> clean HTML (${probs.join(', ')} | ${html})`);
    }
    const okLink = renderMarkdown('[Mem0](/paper-intro/mem0/) and [arXiv](https://arxiv.org/abs/1)');
    expect(/href="\/paper-intro\/mem0\/"/.test(okLink) && /href="https:\/\/arxiv.org\/abs\/1" target="_blank" rel="noopener noreferrer nofollow"/.test(okLink), tag, `legit links kept, external gets noopener (${okLink})`);
  }

  /* 10. Templates, CI, secrets (static) ----------------------------------- */
  {
    const tag = 'static';
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
    const SAFE_HTML_OK = new Set(['layouts/_markup/render-passthrough.html' /* constant comment markers */, 'layouts/_partials/toc.html' /* Hugo TOC + ToMath output */,
      'layouts/_partials/companion-media.html', 'layouts/_shortcodes/diagram.html', 'layouts/_markup/render-codeblock-mermaid.html',
      'layouts/sitemap.xml' /* constant XML declaration and formatted dates only */]);
    const SAFE_URL_OK = new Set(['layouts/_markup/render-image.html']);
    for (const f of walk(path.join(ROOT, 'layouts'))) {
      const rel = path.relative(ROOT, f).split(path.sep).join('/');
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/\bsafeJS\b/.test(line)) expect(/jsonify\s*\|\s*safeJS/.test(line), tag, `${rel}:${i + 1} safeJS only after jsonify`);
        if (/\bsafeHTML\b/.test(line)) expect(SAFE_HTML_OK.has(rel), tag, `${rel}:${i + 1} safeHTML outside the reviewed list`);
        if (/\bsafeURL\b/.test(line)) expect(SAFE_URL_OK.has(rel), tag, `${rel}:${i + 1} safeURL outside the reviewed list`);
        if (/\bsafe(HTMLAttr|CSS|Attr)\b/.test(line)) expect(false, tag, `${rel}:${i + 1} unreviewed ${line.trim()}`);
      });
    }
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'hugo.yaml'), 'utf8');
    const top = wf.slice(0, wf.indexOf('\njobs:'));
    expect(!/pages:\s*write|id-token:\s*write|contents:\s*write/.test(top), tag, 'workflow-level token is read-only');
    const jobs = wf.slice(wf.indexOf('\njobs:'));
    const jobBlocks = jobs.split(/\n  (?=[a-z][\w-]*:\n)/).slice(1);
    jobBlocks.forEach((jb) => expect(/\n    permissions:\n/.test(jb), tag, `job ${jb.split(':')[0]} declares its own permissions`));
    expect((jobBlocks.find((j) => j.startsWith('deploy:')) || '').includes('pages: write'), tag, 'only deploy writes to Pages');
    jobBlocks.filter((j) => !j.startsWith('deploy:')).forEach((j) => expect(!/pages:\s*write|id-token:\s*write/.test(j), tag, `${j.split(':')[0]} holds no write token`));
    const WF_DIR = path.join(ROOT, '.github', 'workflows');
    for (const name of fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f))) {
      const text = fs.readFileSync(path.join(WF_DIR, name), 'utf8');
      const uses = text.split('\n').filter((l) => /^\s*(- )?uses:/.test(l));
      uses.forEach((l) => expect(/uses: (\.\/\S+|[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+(\.\d+)*)$/.test(l), tag, `${name}: action pinned to a full commit SHA with a version comment (${l.trim()})`));
      const checkouts = uses.filter((l) => l.includes('actions/checkout@')).length;
      expect(checkouts > 0 && (text.match(/persist-credentials: false/g) || []).length === checkouts, tag, `${name}: every checkout has persist-credentials: false`);
      expect(!/pull_request_target/.test(text), tag, `${name}: PR code never runs with a privileged token`);
      if (name !== 'hugo.yaml') expect(!/:\s*write\b/.test(text), tag, `${name}: read-only token`);
    }
    expect(/sha256sum --check/.test(wf) && /checksums\.txt/.test(wf), tag, 'Hugo .deb verified against the release SHA-256 list');

    const files = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8' }).split('\n')
      .filter((f) => f && !/^(content|static\/lib|AI-Research)\//.test(f) && !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|mp3|mp4)$/i.test(f));
    const SECRET_RES = [/AKIA[0-9A-Z]{16}/, /\bsk-[A-Za-z0-9]{32,}/, /\bgsk_[A-Za-z0-9]{20,}/, /\bghp_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{20,}/,
      /AIza[0-9A-Za-z_-]{35}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bsk-or-v1-[a-f0-9]{20,}/, /GOCSPX-[A-Za-z0-9_-]{10,}/, /xox[baprs]-[A-Za-z0-9-]{10,}/];
    const hits = [];
    for (const f of files) {
      if (f === 'tests/check_security.js') continue;
      let text;
      try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (_) { continue; }
      SECRET_RES.forEach((re) => { if (re.test(text)) hits.push(`${f} ~ ${re.source.slice(0, 16)}`); });
    }
    expect(!hits.length, tag, `no hard-coded secrets in tracked files (${hits.join('; ')})`);
    expect(!files.some((f) => /(^|\/)(\.env(?!\.example$)(\..*)?|\.dev\.vars|client_secrets[^/]*\.json|token\.json|[^/]*\.pem)$/.test(f) || /(^|\/)secrets\//.test(f)), tag, 'no .env / secrets/ / key files tracked');
  }

  /* 11. Built site: inline JSON blocks (optional) -------------------------- */
  if (argRoot) {
    const tag = 'public';
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
    let blocks = 0;
    const bad = [];
    for (const f of walk(argRoot).filter((x) => x.endsWith('.html'))) {
      const html = fs.readFileSync(f, 'utf8');
      const re = /<script[^>]*type=["']?application\/(?:ld\+)?json["']?[^>]*>([\s\S]*?)<\/script>/gi;
      let m;
      while ((m = re.exec(html))) {
        blocks++;
        let ok = true;
        try { JSON.parse(m[1]); } catch (_) { ok = false; }
        if (!ok || m[1].includes('<')) bad.push(path.relative(argRoot, f));
      }
    }
    expect(blocks > 0, tag, `found inline JSON blocks (${blocks})`);
    expect(!bad.length, tag, `every inline JSON block parses and has no raw '<' (${[...new Set(bad)].slice(0, 5).join(', ')})`);
  }

  if (failures.length) {
    console.log(`\nFAILED (${failures.length} of ${checks} checks):\n` + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
  console.log(`OK: ${checks} security checks passed (JWT, returnTo, cookies, CORS/CSRF, body limits, FTS5, agent tools, sessions IDOR, headers, chat Markdown XSS, templates, CI, secrets${argRoot ? ', built JSON blocks' : ''})`);
})().catch((e) => {
  console.error('unexpected error:', e && e.stack ? e.stack : e);
  process.exit(1);
});
