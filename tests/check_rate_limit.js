#!/usr/bin/env node
/*
 * Edge rate limit of the public counter writes (cloudflare-worker/src/rate-limit.js). Offline: real Worker code, D1 =
 * in-memory node:sqlite with schema.sql, limiter = a stand-in with the binding's contract (limit({ key }) -> { success }).
 *
 *   - /hit, /like, /event: requests up to the limit pass, the next one gets 429 + Retry-After + CORS + JSON, and D1 is
 *     not touched
 *   - reading is unaffected while limited: GET /metrics and the summaries answer 200 and never consume the limiter
 *   - one counter per route and per client; IPv6 addresses of one /64 share it
 *   - the limiter key holds no raw IP; a refused origin (403) never consumes the limiter
 *   - fail open: no binding, a limiter that throws, no client address
 *   - wrangler.toml declares the binding with a valid period
 *
 * Usage: scripts/node.sh tests/check_rate_limit.js      Exit 0 = pass, 1 = fail.
 */
const path = require('path');
const fs = require('fs');

const origEmitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String((w && w.message) || w).includes('SQLite')) return;
  return origEmitWarning.call(process, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

const WORKER_DIR = path.resolve(__dirname, '..', 'cloudflare-worker');
const SITE = 'https://datasciocean.com';
const API = 'https://api.datasciocean.com';
const TOML = fs.readFileSync(path.join(WORKER_DIR, 'wrangler.toml'), 'utf8');

function createD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(WORKER_DIR, 'schema.sql'), 'utf8'));
  class Stmt {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...params) { return new Stmt(this.sql, params); }
    async first() { const r = db.prepare(this.sql).get(...this.params); return r === undefined ? null : { ...r }; }
    async all() { return { results: db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) }; }
    async run() { db.prepare(this.sql).run(...this.params); return { success: true }; }
  }
  return { raw: db, prepare: (sql) => new Stmt(sql) };
}

function createLimiter(max) {
  const counts = new Map();
  return {
    counts,
    async limit({ key }) {
      const n = counts.get(key) || 0;
      if (n >= max) return { success: false };
      counts.set(key, n + 1);
      return { success: true };
    },
  };
}

let checks = 0;
const failures = [];
function expect(cond, msg) {
  checks++;
  if (!cond) { failures.push(msg); console.log(`FAIL ${msg}`); }
}

async function main() {
  const { default: worker } = await import(path.join(WORKER_DIR, 'metrics-worker.js'));
  const { clientNetwork } = await import(path.join(WORKER_DIR, 'src', 'rate-limit.js'));

  const block = (TOML.match(/\[\[ratelimits\]\][\s\S]*?(?=\n\s*\n|\n\[)/) || [''])[0];
  const limit = Number((block.match(/limit = (\d+)/) || [])[1]);
  expect(/^name = "METRICS_RATE_LIMITER"$/m.test(block), 'wrangler.toml declares METRICS_RATE_LIMITER');
  expect(/^namespace_id = "\d+"$/m.test(block), 'namespace_id is a string holding an integer');
  expect(limit >= 30 && limit <= 69, `limit ${limit}: room for readers, one client below 100k D1 writes / day`);
  expect(/period = (10|60)\b/.test(block), 'period is 10 or 60');

  const env = { DB: createD1(), ALLOWED_ORIGIN: SITE, METRICS_RATE_LIMITER: createLimiter(limit) };
  const call = (method, route, { ip = '203.0.113.7', origin = SITE, e = env } = {}) => worker.fetch(
    new Request(API + route, { method, headers: { ...(origin && { Origin: origin }), ...(ip && { 'CF-Connecting-IP': ip }) } }),
    e, { waitUntil() {} });
  const one = (sql) => Object.values(env.DB.raw.prepare(sql).get())[0];

  const writes = [
    ['/hit?slug=paper-intro/mem0', 'SELECT hits FROM metrics'],
    ['/like?slug=paper-intro/mem0&delta=1', 'SELECT likes FROM metrics'],
    ['/event?event=quiz_start&slug=paper-intro/mem0&lang=en', 'SELECT SUM(count) FROM events'],
  ];
  for (const [route, sql] of writes) {
    const name = route.split('?')[0];
    let ok = 0;
    for (let i = 0; i < limit; i++) ok += (await call('POST', route)).status === 200;
    expect(ok === limit, `${name}: first ${limit} pass (${ok})`);
    for (let i = 0; i < 5; i++) {
      const res = await call('POST', route);
      const body = await res.json();
      expect(res.status === 429 && body.error === 'rate limited', `${name}: over the limit -> 429 (${res.status})`);
      expect(res.headers.get('Retry-After') === '60', `${name}: Retry-After`);
      expect(res.headers.get('Access-Control-Allow-Origin') === SITE && res.headers.get('X-Content-Type-Options') === 'nosniff',
        `${name}: the 429 keeps CORS and security headers`);
    }
    expect(one(sql) === limit, `${name}: refused requests write nothing (${one(sql)})`);
  }

  const used = JSON.stringify([...env.METRICS_RATE_LIMITER.counts]);
  for (const route of ['/metrics?slug=paper-intro/mem0', '/event-summary?days=7', '/utm-summary?days=7']) {
    expect((await call('GET', route)).status === 200, `GET ${route} works while the client is limited`);
  }
  const read = await (await call('GET', '/metrics?slug=paper-intro/mem0')).json();
  expect(read.hits === limit && read.likes === limit, 'limited readers still see the totals');
  expect((await call('POST', writes[0][0], { origin: 'https://evil.example' })).status === 403, 'foreign origin -> 403');
  expect((await call('POST', writes[0][0], { origin: '' })).status === 403, 'no origin -> 403');
  expect(JSON.stringify([...env.METRICS_RATE_LIMITER.counts]) === used, 'reads and refused origins do not consume the limiter');
  expect(!/203\.0\.113|\b113\b/.test(used) && env.METRICS_RATE_LIMITER.counts.size === 3, 'one hashed key per route, no raw IP');

  expect((await call('POST', writes[0][0], { ip: '203.0.113.8' })).status === 200, 'another client is not affected');
  for (let i = 0; i < limit; i++) await call('POST', writes[0][0], { ip: `2001:db8:1:2::${(i + 1).toString(16)}` });
  expect((await call('POST', writes[0][0], { ip: '2001:db8:1:2:ffff::1' })).status === 429, 'one IPv6 /64 shares a counter');
  expect((await call('POST', writes[0][0], { ip: '2001:db8:1:3::1' })).status === 200, 'the next /64 has its own');
  for (const [ip, want] of [['1.2.3.4', '1.2.3.4'], ['2001:db8::1', '2001:db8:0:0'], ['2001:0DB8:0001:0002:3:4:5:6', '2001:db8:1:2'],
    ['::1', '0:0:0:0'], ['::ffff:1.2.3.4', '::ffff:1.2.3.4'], [null, '']]) {
    expect(clientNetwork(ip) === want, `clientNetwork(${ip}) = ${clientNetwork(ip)}, want ${want}`);
  }

  const base = { DB: env.DB, ALLOWED_ORIGIN: SITE };
  expect((await call('POST', writes[0][0], { e: base })).status === 200, 'no binding -> fail open');
  const broken = { ...base, METRICS_RATE_LIMITER: { limit: async () => { throw new Error('down'); } } };
  expect((await call('POST', writes[0][0], { e: broken })).status === 200, 'limiter error -> fail open');
  const deny = { ...base, METRICS_RATE_LIMITER: { limit: async () => ({ success: false }) } };
  expect((await call('POST', writes[0][0], { ip: '', e: deny })).status === 200, 'no client address -> fail open');

  console.log(failures.length ? `FAILED: ${failures.length} of ${checks} checks` : `OK: ${checks} rate limit checks passed (limit ${limit} / 60 s)`);
  process.exit(failures.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
