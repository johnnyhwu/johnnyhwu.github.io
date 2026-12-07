#!/usr/bin/env node
/*
 * Unit tests for Backlog #4: the zh-TW and en versions of a post share one view / heart counter.
 *
 * 1. canonicalMetricsSlug() in cloudflare-worker/metrics-worker.js strips "en/" prefixes (and slashes).
 * 2. /hit, /like and /metrics with "en/<section>/<slug>" and "<section>/<slug>" read and write the same D1 row
 *    (UTM attribution rows too).
 * 3. cloudflare-worker/migrations/0004_unify_zh_en_metrics.sql folds legacy "en/..." rows into the canonical row:
 *    zh + en both present (summed), only en present (moved), only zh present (untouched), utm_hits, unrelated rows
 *    untouched, and a second run is a no-op (idempotent).
 *
 * D1 is mocked with an in-memory node:sqlite database that loads cloudflare-worker/schema.sql (same as
 * check_worker_v2.js). Nothing leaves this machine.
 *
 * Usage: scripts/node.sh tests/check_metrics_unify.js      Exit 0 = pass, 1 = fail.
 */
const path = require('path');
const fs = require('fs');

const origEmitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String((w && w.message) || w).includes('SQLite')) return;
  return origEmitWarning.call(process, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const SCHEMA = fs.readFileSync(path.join(ROOT, 'cloudflare-worker', 'schema.sql'), 'utf8');
const MIGRATION = fs.readFileSync(
  path.join(ROOT, 'cloudflare-worker', 'migrations', '0004_unify_zh_en_metrics.sql'),
  'utf8'
);

function createD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  class Stmt {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...params) { return new Stmt(this.sql, params); }
    async first() { const r = db.prepare(this.sql).get(...this.params); return r === undefined ? null : { ...r }; }
    async all() { return { results: db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })), success: true }; }
    async run() { db.prepare(this.sql).run(...this.params); return { success: true }; }
  }
  return { raw: db, prepare: (sql) => new Stmt(sql) };
}

const failures = [];
let checks = 0;
function expect(cond, tag, msg) {
  checks++;
  if (!cond) { failures.push(`${tag}: ${msg}`); console.log(`FAIL ${tag}: ${msg}`); }
  return !!cond;
}

const SITE = 'https://datasciocean.com';

async function main() {
  const mod = await import(path.join(ROOT, 'cloudflare-worker', 'metrics-worker.js'));
  const worker = mod.default;
  const { canonicalMetricsSlug } = mod;

  /* ------------------------------------------------ 1. canonicalMetricsSlug */
  const cases = [
    ['paper-intro/mem0', 'paper-intro/mem0'],
    ['en/paper-intro/mem0', 'paper-intro/mem0'],
    ['/en/paper-intro/mem0/', 'paper-intro/mem0'],
    ['EN/paper-intro/mem0', 'paper-intro/mem0'],
    ['en/en/paper-intro/mem0', 'paper-intro/mem0'],
    ['en//paper-intro/mem0', 'paper-intro/mem0'],
    ['english/foo', 'english/foo'],
    ['paper-intro/en/foo', 'paper-intro/en/foo'],
    ['en', 'en'],
    ['en/', ''],
    ['', ''],
    [null, ''],
    ['en/paper-intro/mem0?<script>', 'paper-intro/mem0script'],
  ];
  for (const [input, want] of cases) {
    const got = canonicalMetricsSlug(input);
    expect(got === want, 'canonical', `${JSON.stringify(input)} -> ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }

  /* ------------------------------------------- 2. Worker routes share a row */
  const env = { DB: createD1(), ALLOWED_ORIGIN: SITE };
  const call = async (method, pathAndQuery) => {
    const req = new Request('https://datasciocean-metrics.example.workers.dev' + pathAndQuery, {
      method,
      headers: { Origin: SITE },
    });
    const res = await worker.fetch(req, env, { waitUntil() {} });
    return { status: res.status, body: await res.json() };
  };

  let r = await call('POST', '/hit?slug=paper-intro/mem0');
  expect(r.status === 200 && r.body.hits === 1 && r.body.slug === 'paper-intro/mem0', 'route', `zh /hit ${JSON.stringify(r)}`);
  r = await call('POST', '/hit?slug=en/paper-intro/mem0&utm_source=threads&utm_medium=social');
  expect(r.status === 200 && r.body.hits === 2 && r.body.slug === 'paper-intro/mem0', 'route', `en /hit shares row ${JSON.stringify(r)}`);
  r = await call('POST', '/like?slug=en%2Fpaper-intro%2Fmem0&delta=3');
  expect(r.status === 200 && r.body.likes === 3 && r.body.hits === 2, 'route', `en /like shares row ${JSON.stringify(r)}`);
  r = await call('POST', '/like?slug=paper-intro/mem0&delta=2');
  expect(r.body.likes === 5, 'route', `zh /like adds to shared row ${JSON.stringify(r)}`);
  r = await call('GET', '/metrics?slug=en/paper-intro/mem0');
  expect(r.body.hits === 2 && r.body.likes === 5 && r.body.slug === 'paper-intro/mem0', 'route', `en /metrics ${JSON.stringify(r)}`);
  r = await call('GET', '/metrics?slug=paper-intro/mem0');
  expect(r.body.hits === 2 && r.body.likes === 5, 'route', `zh /metrics ${JSON.stringify(r)}`);
  const rows = env.DB.raw.prepare('SELECT slug FROM metrics').all().map((x) => x.slug);
  expect(rows.length === 1 && rows[0] === 'paper-intro/mem0', 'route', `exactly one canonical metrics row, got ${JSON.stringify(rows)}`);
  const utmRows = env.DB.raw.prepare('SELECT slug FROM utm_hits').all().map((x) => x.slug);
  expect(utmRows.length === 1 && utmRows[0] === 'paper-intro/mem0', 'route', `utm_hits uses canonical slug, got ${JSON.stringify(utmRows)}`);
  r = await call('POST', '/hit?slug=en/');
  expect(r.status === 400, 'route', `"en/" alone is a missing slug, got ${r.status}`);

  /* ------------------------------------------------- 3. migration 0004 */
  const db = createD1().raw;
  db.exec(`
    INSERT INTO metrics (slug, hits, likes, updated_at) VALUES
      ('paper-intro/mem0',      100, 7, '2026-01-01 00:00:00'),  -- zh + en both present
      ('en/paper-intro/mem0',    40, 3, '2026-02-01 00:00:00'),
      ('en/other/fastapi-race', 307, 9, '2026-03-01 00:00:00'),  -- only en present
      ('ai-concept/dropout',     55, 4, '2026-04-01 00:00:00'),  -- only zh present
      ('paper-intro/dpo',        10, 1, '2026-05-01 00:00:00'),  -- zh + legacy nested en/en/ + en
      ('en/paper-intro/dpo',      5, 2, '2026-01-01 00:00:00'),
      ('en/en/paper-intro/dpo',   1, 1, '2026-01-01 00:00:00'),
      ('en/',                     9, 9, '2026-01-01 00:00:00');  -- no canonical target: left alone
    INSERT INTO utm_hits (day, slug, utm_source, utm_medium, utm_campaign, utm_content, hits) VALUES
      ('2026-12-01', 'paper-intro/mem0',    'threads', 'social', '', '', 4),
      ('2026-12-01', 'en/paper-intro/mem0', 'threads', 'social', '', '', 6),
      ('2026-12-01', 'en/paper-intro/mem0', 'youtube', 'video',  '', '', 2),
      ('2026-12-02', 'en/paper-intro/mem0', 'threads', 'social', '', '', 1);
  `);
  const before = db.prepare('SELECT SUM(hits) AS h, SUM(likes) AS l FROM metrics').get();
  const utmBefore = db.prepare('SELECT SUM(hits) AS h FROM utm_hits').get();

  const snapshot = () => Object.fromEntries(
    db.prepare('SELECT slug, hits, likes, updated_at FROM metrics ORDER BY slug').all()
      .map((x) => [x.slug, { hits: x.hits, likes: x.likes, updated_at: x.updated_at }])
  );
  const utmSnapshot = () => db.prepare('SELECT day, slug, utm_source, hits FROM utm_hits ORDER BY day, slug, utm_source')
    .all().map((x) => `${x.day}|${x.slug}|${x.utm_source}|${x.hits}`);

  db.exec(MIGRATION);
  const after = snapshot();
  const get = (s) => after[s] || {};
  expect(get('paper-intro/mem0').hits === 140 && get('paper-intro/mem0').likes === 10, 'migrate',
    `zh+en summed: ${JSON.stringify(get('paper-intro/mem0'))}`);
  expect(get('paper-intro/mem0').updated_at === '2026-02-01 00:00:00', 'migrate', 'updated_at keeps the later timestamp');
  expect(get('other/fastapi-race').hits === 307 && get('other/fastapi-race').likes === 9, 'migrate',
    `en-only moved to canonical: ${JSON.stringify(get('other/fastapi-race'))}`);
  expect(get('ai-concept/dropout').hits === 55 && get('ai-concept/dropout').likes === 4
    && get('ai-concept/dropout').updated_at === '2026-04-01 00:00:00', 'migrate', 'zh-only row untouched');
  expect(get('paper-intro/dpo').hits === 16 && get('paper-intro/dpo').likes === 4, 'migrate',
    `nested en/en/ folded too: ${JSON.stringify(get('paper-intro/dpo'))}`);
  expect(get('en/').hits === 9, 'migrate', 'row without a canonical target is left alone');
  const leftover = Object.keys(after).filter((s) => /^en\//i.test(s) && s !== 'en/');
  expect(leftover.length === 0, 'migrate', `no en/ rows left: ${JSON.stringify(leftover)}`);
  const afterSum = db.prepare('SELECT SUM(hits) AS h, SUM(likes) AS l FROM metrics').get();
  expect(afterSum.h === before.h && afterSum.l === before.l, 'migrate',
    `totals preserved: hits ${before.h} -> ${afterSum.h}, likes ${before.l} -> ${afterSum.l}`);

  const utmAfter = utmSnapshot();
  const wantUtm = [
    '2026-12-01|paper-intro/mem0|threads|10',
    '2026-12-01|paper-intro/mem0|youtube|2',
    '2026-12-02|paper-intro/mem0|threads|1',
  ];
  expect(JSON.stringify(utmAfter) === JSON.stringify(wantUtm), 'migrate', `utm_hits folded: ${JSON.stringify(utmAfter)}`);
  expect(db.prepare('SELECT SUM(hits) AS h FROM utm_hits').get().h === utmBefore.h, 'migrate', 'utm_hits total preserved');

  db.exec(MIGRATION);
  expect(JSON.stringify(snapshot()) === JSON.stringify(after), 'idempotent', 'second run leaves metrics unchanged');
  expect(JSON.stringify(utmSnapshot()) === JSON.stringify(utmAfter), 'idempotent', 'second run leaves utm_hits unchanged');

  // Empty / already-canonical database: the migration is a no-op and does not fail.
  const empty = createD1().raw;
  empty.exec(MIGRATION);
  expect(empty.prepare('SELECT COUNT(*) AS n FROM metrics').get().n === 0, 'migrate', 'empty DB stays empty');

  console.log(`${checks - failures.length}/${checks} checks passed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
