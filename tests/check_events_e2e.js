#!/usr/bin/env node
/*
 * End-to-end check of the anonymous conversion events (assets/js/metrics.js) and the author opt-out.
 *
 * The built site is served as https://datasciocean.com inside the browser (request interception, navigator.webdriver
 * hidden), and every metrics request is answered by the REAL Worker (cloudflare-worker/metrics-worker.js) on an
 * in-memory node:sqlite D1. So an event only counts here if the front end and the Worker agree on name, label and
 * Origin. Nothing leaves this machine; Kit is mocked.
 *
 * zh-TW + en x 1440 + 390 px:
 *   - newsletter_submit: accepted -> 1, refused by Kit -> 0, network failure -> "-native"; the email is never sent
 *   - widget_use: plain text -> 0, first control (form input and clickable SVG mark) -> 1, later ones -> still 1
 *     (also on /tools/agent-cost/, slug tools/agent-cost)
 *   - related_click (left + middle click; cluster + tags variants) and sponsor_click
 *   - return_visit: first visit 0, same day 0, 1 / 5 / 20 / 90 days -> d1 / d2-7 / d8-28 / d29-up, once a day
 *   - ?dso_metrics=off: parameter leaves the URL, flag persists across pages, no event / hit / like is written
 *     while reading still works; ?dso_metrics=on restores counting without a false return_visit
 *   - metrics API down or localStorage blocked: no page error, links and newsletter still work
 *
 * Usage (after a build, and npm ci in cloudflare-worker/):  scripts/node.sh tests/check_events_e2e.js --root public
 * Exit 0 = pass, 1 = fail, 2 = Playwright missing (NOT checked).
 */
const fs = require('fs');
const path = require('path');

const origEmitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String((w && w.message) || w).includes('SQLite')) return;
  return origEmitWarning.call(process, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

let pw = null;
try { pw = require('playwright'); } catch (e) {}
if (!pw) { console.error('SKIPPED: playwright is not installed; events NOT checked.'); process.exit(2); }

const rootIdx = process.argv.indexOf('--root');
const root = path.resolve(rootIdx > 0 ? process.argv[rootIdx + 1] : 'public');
const WORKER_DIR = path.join(__dirname, '..', 'cloudflare-worker');
const SCHEMA = fs.readFileSync(path.join(WORKER_DIR, 'schema.sql'), 'utf8');
const SITE = 'https://datasciocean.com';
const POST = 'paper-intro/coding-agents-spend-your-money'; // two widgets (one with clickable SVG marks) + a cluster
const EMAIL = 'reader@example.com';
if (!fs.existsSync(path.join(root, POST, 'index.html'))) { console.error(`FAIL: ${root}/${POST}/index.html not found; build first.`); process.exit(1); }

/* A post outside every cluster renders the tag-based related list. */
const TAG_POST = fs.readdirSync(path.join('content', 'posts')).flatMap((sec) => {
  const dir = path.join(root, sec);
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((s) => `${sec}/${s}`) : [];
}).find((k) => {
  const f = path.join(root, k, 'index.html');
  return fs.existsSync(f) && /data-dso-label="?tags/.test(fs.readFileSync(f, 'utf8'));
});

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const failures = [];
let checks = 0;
function expect(cond, tag, msg) {
  checks++;
  if (!cond) { failures.push(`${tag}: ${msg}`); console.log(`FAIL ${tag}: ${msg}`); }
}

function createDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const stmt = (sql, p = []) => ({
    bind: (...params) => stmt(sql, params),
    first: async () => db.prepare(sql).get(...p) || null,
    all: async () => ({ results: db.prepare(sql).all(...p) }),
    run: async () => { db.prepare(sql).run(...p); return { success: true }; },
  });
  return { raw: db, prepare: (sql) => stmt(sql) };
}

async function scenario(browser, worker, { width, lang, noStorage = false }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  await context.clock.setFixedTime(NOON);
  await context.addInitScript((blocked) => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    if (blocked) Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
  }, noStorage);
  const s = { context, lang, prefix: lang === 'en' ? '/en' : '', kit: 'ok', apiDown: false, requests: [], errors: [] };
  const env = { DB: createDb(), ALLOWED_ORIGIN: SITE };
  s.rows = () => env.DB.raw.prepare('SELECT event, slug, lang, label, count FROM events').all().map((r) => ({ ...r }));
  s.counters = () => ({ ...env.DB.raw.prepare('SELECT COALESCE(SUM(hits),0) AS hits, COALESCE(SUM(likes),0) AS likes FROM metrics').get() });
  s.count = (event, label) => s.rows().filter((r) => r.event === event && (label === undefined || r.label === label)).reduce((n, r) => n + r.count, 0);

  await context.route(/^https?:\/\//, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin === SITE) {
      let f = path.join(root, decodeURIComponent(u.pathname));
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    }
    if (u.hostname.endsWith('.workers.dev')) {
      s.requests.push({ method: req.method(), url: req.url(), body: req.postData() });
      if (s.apiDown) return route.abort();
      const headers = await req.allHeaders();
      const res = await worker.fetch(new Request(req.url(), { method: req.method(), headers: { Origin: headers.origin || '' } }), env, {});
      s.requests[s.requests.length - 1].status = res.status;
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
    }
    if (u.hostname === 'app.kit.com') {
      if (s.kit === 'down') return req.isNavigationRequest() ? route.fulfill({ status: 200, contentType: 'text/html', body: 'kit' }) : route.abort();
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify({ status: s.kit === 'ok' ? 'success' : 'failed' }) });
    }
    return route.abort();
  });
  s.page = await context.newPage();
  s.page.setDefaultTimeout(8000);
  s.page.on('pageerror', (e) => s.errors.push(e.message));
  s.open = async (p) => { await s.page.goto(SITE + s.prefix + p, { waitUntil: 'load' }); await s.page.waitForTimeout(150); };
  return s;
}

/* Wait for an expected count, then a little longer so a duplicate would also show up. */
async function settle(s, want) {
  const end = Date.now() + 4000;
  while (Date.now() < end && !want()) await s.page.waitForTimeout(40);
  await s.page.waitForTimeout(150);
}

/* Browser clock pinned to noon: a run that crosses midnight must not turn into a return visit. */
const NOON = new Date(new Date().setHours(12, 0, 0, 0));
const today = () => { const n = NOON; return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 86400000); };
const stage = (s, name) => s.page.locator(`.widget-stage[data-widget="${name}"]`);

async function subscribe(s) {
  await s.page.locator('[data-newsletter-form] input[type="email"]').fill(EMAIL);
  await s.page.locator('[data-newsletter-btn]').click();
}

/* Follow a link without leaving the page: the event must fire on the click itself. */
const holdNavigation = (page) => page.evaluate(() => document.addEventListener('click', (e) => { if (e.target.closest('a')) e.preventDefault(); }));

async function eventsScenario(browser, worker, lang, width) {
  const tag = `${lang} ${width}px`;
  const s = await scenario(browser, worker, { width, lang });
  const { page } = s;

  // First visit: a day is remembered, nothing is reported.
  await s.open(`/${POST}/`);
  await settle(s, () => s.counters().hits === 1);
  expect(s.counters().hits === 1, tag, `an ordinary reader still counts one hit (${JSON.stringify(s.counters())})`);
  expect(s.rows().length === 0, tag, `first visit sends no event (${JSON.stringify(s.rows())})`);
  expect(await page.evaluate(() => localStorage.getItem('dso_last_visit')) === String(today()), tag, 'first visit stores only the calendar day');

  // widget_use
  const snow = stage(s, 'context-snowball');
  await snow.locator('button, input').first().waitFor();
  await snow.evaluate((el) => { const p = document.createElement('p'); p.id = 'plain'; p.textContent = 'plain text'; el.prepend(p); });
  await page.locator('#plain').click();
  await page.waitForTimeout(200);
  expect(s.count('widget_use') === 0, tag, 'a click on plain text inside a widget is not a use');
  await snow.locator('input[type="range"]').first().focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await snow.locator('input[type="checkbox"]').first().click();
  await settle(s, () => s.count('widget_use') >= 1);
  expect(s.count('widget_use', 'context-snowball') === 1, tag, `one widget_use per widget and page view (${JSON.stringify(s.rows())})`);
  await stage(s, 'prediction-scorecard').locator('.cap-hit').first().click();
  await settle(s, () => s.count('widget_use', 'prediction-scorecard') >= 1);
  expect(s.count('widget_use', 'prediction-scorecard') === 1, tag, 'a clickable SVG mark counts as a use');

  // newsletter_submit
  s.kit = 'reject';
  await subscribe(s);
  await page.locator('.newsletter-status.is-error').waitFor();
  expect(s.count('newsletter_submit') === 0, tag, 'a sign-up Kit refused is not counted');
  s.kit = 'ok';
  await subscribe(s);
  await page.locator('.newsletter-status.is-success').waitFor();
  await settle(s, () => s.count('newsletter_submit') >= 1);
  expect(s.count('newsletter_submit', 'post') === 1, tag, 'an accepted sign-up counts once, label post');

  // related_click + sponsor_click
  await holdNavigation(page);
  const rel = page.locator('.cluster-related a').first();
  await rel.click();
  await settle(s, () => s.count('related_click') >= 1);
  expect(s.count('related_click', 'cluster') === 1, tag, 'related_click on a left click');
  await rel.click({ button: 'middle' });
  await settle(s, () => s.count('related_click') >= 2);
  expect(s.count('related_click', 'cluster') === 2, tag, 'related_click on a middle click');
  await page.bringToFront();
  await page.locator('.sponsor-card a').click();
  await settle(s, () => s.count('sponsor_click') >= 1);
  expect(s.count('sponsor_click', 'post') === 1, tag, 'sponsor_click');
  await page.locator('.post-nav-link').first().click();
  await page.waitForTimeout(150);
  expect(s.count('related_click') === 2, tag, 'previous / next links are not related_click');
  expect(s.rows().every((r) => r.slug === POST && r.lang === lang), tag, `events carry the shared post key and the language (${JSON.stringify(s.rows())})`);

  // The standalone calculator is not a post: it names itself.
  await s.open('/tools/agent-cost/');
  await stage(s, 'agent-cost-tax').locator('input[type="checkbox"]').first().click();
  await settle(s, () => s.count('widget_use', 'agent-cost-tax') >= 1);
  expect(s.rows().some((r) => r.label === 'agent-cost-tax' && r.slug === 'tools/agent-cost' && r.lang === lang && r.count === 1), tag, 'widget_use from /tools/agent-cost/ reaches the Worker with its slug');

  // The click must survive a real navigation (fetch keepalive).
  await s.open(`/${POST}/`);
  await Promise.all([page.waitForURL((u) => !u.pathname.includes(POST)), page.locator('.cluster-related a').first().click()]);
  await settle(s, () => s.count('related_click') >= 3);
  expect(s.count('related_click') === 3, tag, 'related_click survives leaving the page');

  if (TAG_POST) {
    await s.open(`/${TAG_POST}/`);
    const tagLink = page.locator('[data-dso-label="tags"]').first();
    if (await tagLink.count()) {
      await holdNavigation(page);
      await tagLink.click();
      await settle(s, () => s.count('related_click', 'tags') >= 1);
      expect(s.count('related_click', 'tags') === 1, tag, 'related_click from the tag-based list');
    }
  }

  // Home page card, then the native fallback when Kit cannot be reached by fetch.
  await s.open('/');
  await subscribe(s);
  await settle(s, () => s.count('newsletter_submit', 'home') >= 1);
  expect(s.count('newsletter_submit', 'home') === 1, tag, 'home newsletter card, label home');
  s.kit = 'down';
  await Promise.all([page.waitForURL(/app\.kit\.com/), subscribe(s)]);
  await settle(s, () => s.count('newsletter_submit', 'home-native') >= 1);
  expect(s.count('newsletter_submit', 'home-native') === 1, tag, 'native fallback has its own label');

  // return_visit
  expect(s.count('return_visit') === 0, tag, 'more page views on the same day are not a return visit');
  for (const [days, label] of [[1, 'd1'], [5, 'd2-7'], [20, 'd8-28'], [90, 'd29-up']]) {
    await s.open('/about/');
    await page.evaluate((d) => localStorage.setItem('dso_last_visit', String(d)), today() - days);
    await s.open('/about/');
    await settle(s, () => s.count('return_visit', label) >= 1);
    await s.open('/about/');
    expect(s.count('return_visit', label) === 1, tag, `${days} day(s) -> ${label}, once that day`);
  }
  await page.evaluate((d) => localStorage.setItem('dso_last_visit', String(d)), today() + 3);
  await s.open('/about/');
  expect(s.count('return_visit') === 4, tag, 'a clock that moved back is not a return visit');

  // Privacy: the wire carries whitelisted parameters only.
  const evs = s.requests.filter((r) => /\/event\?/.test(r.url));
  expect(evs.every((r) => r.status === 200), tag, `the Worker accepts every event the site sends (${JSON.stringify(evs.filter((r) => r.status !== 200))})`);
  expect(evs.every((r) => !r.body && [...new URL(r.url).searchParams.keys()].every((k) => ['event', 'lang', 'slug', 'label', 'value'].includes(k))), tag, 'events have no body and no extra parameter');
  expect(!s.requests.some((r) => /example\.com|reader/i.test(decodeURIComponent(r.url))), tag, 'the email never reaches the metrics API');
  expect(s.errors.length === 0, tag, `pageerror: ${s.errors.join(' | ')}`);
  await s.context.close();
  console.log(`ok   ${tag} events`);
}

async function optOutScenario(browser, worker, lang, width) {
  const tag = `${lang} ${width}px opt-out`;
  const s = await scenario(browser, worker, { width, lang });
  const { page } = s;
  const writes = () => s.requests.filter((r) => r.method === 'POST');

  await s.open('/about/');
  await page.evaluate((d) => localStorage.setItem('dso_last_visit', String(d)), today() - 5);
  await s.open(`/${POST}/?dso_metrics=off&utm_source=test#top`);
  expect(page.url() === `${SITE}${s.prefix}/${POST}/?utm_source=test#top`, tag, `the switch leaves the URL (${page.url()})`);
  const text = await page.locator('[data-dso-metrics-notice]').textContent();
  expect((lang === 'en' ? /excluded/ : /已排除/).test(text), tag, `confirmation shown (${text})`);
  const state = await page.evaluate(() => [localStorage.getItem('dso_metrics_off'), localStorage.getItem('dso_last_visit'), window.dsoMetrics.isOff()]);
  expect(JSON.stringify(state) === '["1",null,true]', tag, `flag stored, visit day dropped (${JSON.stringify(state)})`);

  await s.open(`/${POST}/`); // the flag persists without the parameter
  expect(await page.locator('[data-dso-metrics-notice]').count() === 0, tag, 'no notice on later pages');
  await stage(s, 'context-snowball').locator('input[type="checkbox"]').first().click();
  await subscribe(s);
  await page.locator('.newsletter-status.is-success').waitFor();
  await holdNavigation(page);
  await page.locator('.cluster-related a').first().click();
  await page.locator('.sponsor-card a').click();
  await page.locator('.done-btn-bar').click(); // an older event, through learning.js
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('[data-heart-btn]')).find((x) => x.getClientRects().length); b.click(); });
  await page.waitForTimeout(900); // past the 600 ms like debounce
  await s.open('/');
  expect(writes().length === 0 && s.rows().length === 0, tag, `no event, hit or like is written (${JSON.stringify(writes().map((r) => r.url))})`);
  expect(JSON.stringify(s.counters()) === '{"hits":0,"likes":0}', tag, 'public counters untouched');
  expect(s.requests.some((r) => r.method === 'GET' && /\/metrics\?/.test(r.url)), tag, 'totals are still read');

  await s.open(`/${POST}/?dso_metrics=on`);
  await settle(s, () => s.counters().hits === 1);
  expect(await page.evaluate(() => localStorage.getItem('dso_metrics_off')) === null && !page.url().includes('dso_metrics'), tag, 'switched back on');
  await holdNavigation(page);
  await page.locator('.sponsor-card a').click();
  await settle(s, () => s.count('sponsor_click') >= 1);
  expect(s.count('sponsor_click') === 1 && s.counters().hits === 1, tag, 'events and hits count again');
  expect(s.count('return_visit') === 0, tag, 'switching back on is not a return visit');
  await s.open('/about/?dso_metrics=maybe');
  expect(await page.evaluate(() => window.dsoMetrics.isOff()) === false && page.url().endsWith('?dso_metrics=maybe'), tag, 'unknown values are ignored');
  expect(s.errors.length === 0, tag, `pageerror: ${s.errors.join(' | ')}`);
  await s.context.close();
  console.log(`ok   ${tag}`);
}

async function degradeScenario(browser, worker, lang, noStorage) {
  const tag = `${lang} ${noStorage ? 'localStorage blocked' : 'metrics API down'}`;
  const s = await scenario(browser, worker, { width: 1440, lang, noStorage });
  s.apiDown = !noStorage;
  await s.open(`/${POST}/`);
  await stage(s, 'context-snowball').locator('input[type="checkbox"]').first().click();
  await subscribe(s);
  await s.page.locator('.newsletter-status.is-success').waitFor();
  if (noStorage) {
    await s.open(`/${POST}/?dso_metrics=off`);
    expect(await s.page.evaluate(() => window.dsoMetrics.isOff()), tag, 'the switch still applies to the current page');
    expect(s.count('return_visit') === 0, tag, 'no return_visit without storage');
  }
  await Promise.all([s.page.waitForURL((u) => !u.pathname.includes(POST)), s.page.locator('.cluster-related a').first().click()]);
  expect(s.errors.length === 0, tag, `pageerror: ${s.errors.join(' | ')}`);
  await s.context.close();
  console.log(`ok   ${tag}`);
}

(async () => {
  const worker = (await import(path.join(WORKER_DIR, 'metrics-worker.js'))).default;
  let browser;
  try { browser = await pw.chromium.launch({ args: ['--no-sandbox'] }); }
  catch (e) { console.error(`SKIPPED: could not launch Chromium (${e.message.split('\n')[0]}).`); process.exit(2); }
  const jobs = [];
  for (const lang of ['zh-tw', 'en']) {
    for (const width of [1440, 390]) {
      jobs.push([`${lang} ${width}px`, () => eventsScenario(browser, worker, lang, width)]);
      jobs.push([`${lang} ${width}px opt-out`, () => optOutScenario(browser, worker, lang, width)]);
    }
    for (const blocked of [false, true]) jobs.push([`${lang} degrade`, () => degradeScenario(browser, worker, lang, blocked)]);
  }
  const next = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      try { await job[1](); } catch (e) { expect(false, job[0], `unexpected error: ${e.message}`); }
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close();
  if (failures.length) {
    console.log(`\nFAILED (${failures.length} of ${checks} checks)`);
    process.exit(1);
  }
  console.log(`\nOK: ${checks} event checks passed (5 conversion events, author opt-out, graceful degradation; zh-TW + en, 1440 + 390 px, real Worker)`);
  process.exit(0);
})();
