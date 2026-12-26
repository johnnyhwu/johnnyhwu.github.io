#!/usr/bin/env node
/*
 * End-to-end check of /tools/agent-cost/ (layouts/_shortcodes/agent-cost.html, assets/js/agent-cost.js).
 *
 * Static (built HTML, both languages): indexable, canonical without a query, hreflang pair, in the sitemap, no
 *   AdSense, no /tools/ list page, links to both source articles and back from the articles' widgets, every
 *   internal link resolves, and the published price / harness tables match the widget modules.
 * Browser, zh-TW + en x 1440 + 390 px (light + dark):
 *   - each calculator shows the totals of the published formulas, recomputed here independently of the widgets
 *   - opening the page leaves the URL alone; changing inputs writes them; the copied link restores every input and
 *     the totals in a fresh browser, for all three calculators (preset, checkboxes and threshold included)
 *   - hostile or out-of-range parameters are clamped or ignored; unrelated parameters survive; the language
 *     switcher keeps the inputs; reset returns to the defaults
 *   - formula blocks are folded, open on click, and render without KaTeX errors
 *   - widget_use: one event per calculator, label agent-cost-<calc>, slug tools/agent-cost; tab clicks and a
 *     restored link do not count
 *   - 0 page errors, 0 horizontal overflow in every tab with every formula open
 *
 * Usage (after a build):  scripts/node.sh tests/check_agent_cost_e2e.js --root public [--shots DIR]
 * Exit 0 = pass, 1 = fail, 2 = Playwright missing (NOT checked).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

let pw = null;
try { pw = require('playwright'); } catch (e) {}
if (!pw) { console.error('SKIPPED: playwright is not installed; the calculator was NOT checked.'); process.exit(2); }

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? path.resolve(process.argv[i + 1]) : fallback; };
const root = arg('--root', path.resolve('public'));
const SHOTS = arg('--shots', '');
const PAGE = '/tools/agent-cost/';
const ARTICLES = ['paper-intro/harness-tax', 'paper-intro/coding-agents-spend-your-money'];
if (!fs.existsSync(path.join(root, PAGE, 'index.html'))) { console.error(`FAIL: ${root}${PAGE}index.html not found; build first.`); process.exit(1); }

const failures = [];
let checks = 0;
function expect(cond, tag, msg) {
  checks++;
  if (!cond) { failures.push(`${tag}: ${msg}`); console.log(`FAIL ${tag}: ${msg}`); }
}

/* ------------------------------------------- the published formulas, written out again */
const PRICES = { // [input, cache read, cache write, output], USD per 1M tokens
  fable5: [10, 1, 12.5, 50], opus55: [4, 0.2, 5, 20], sonnet46: [3, 0.3, 3.75, 15], sol: [4, 0.4, 5, 20], luna: [0.2, 0.02, 0.25, 1.2],
};
const NAMES = { fable5: 'Claude Fable 5', opus55: 'Claude Opus 5.5', sonnet46: 'Claude Sonnet 4.6', sol: 'GPT-5.6 Sol', luna: 'GPT-5.6 Luna' };
const SHELLS = [[2700, 1, 1, 1], [15000, 79 / 40, 2057 / 1984, 0.26], [32000, 52 / 40, 2703 / 1984, 1.15]]; // prefix, turns, output, tool

function taxTotals(q) {
  const [fresh, cr, cw, po] = PRICES[q.model];
  const [Pr, Pw] = q.cache === '1' ? [cr, cw] : [fresh, fresh];
  return SHELLS.map(([p, ft, fo, fh]) => {
    const on = q.behave === '1';
    const n = Math.round(q.turns * (on ? ft : 1));
    const o = q.out * (on ? fo : 1);
    const h = q.tool * (on ? fh : 1) + o;
    return (p * (Pw + (n - 1) * Pr) + h * ((n - 1) * Pw + ((n - 1) * (n - 2) / 2) * Pr) + n * o * po) / 1e6;
  });
}

function snowballTotal(q) {
  const n = Number(q.rounds);
  let c = 0;
  let sum = 0;
  for (let r = 1; r <= n; r++) {
    const w = (r === 1 ? 12000 : Number(q.perRound)) + (q.spikes === '1' && r % 8 === 0 ? 25000 : 0);
    if (q.gc === '1' && r === Math.max(2, Math.round(n * 0.4))) c = Math.min(c, 15000);
    sum += (c * 0.3 + w * 3.75 + 500 * 15) / 1e6;
    c += w + 500;
  }
  return sum;
}

function compactionTotals(q) {
  const [, Pr, Pw, Po] = PRICES[q.model];
  return [64800, 100800, 167000, Infinity].map((limit) => {
    let left = Number(q.turns);
    let c = 32000;
    let k = 0;
    let sum = 0;
    for (let turn = 1; left > 0; turn++) {
      if (turn > 1200) return null;
      sum += (k * Pr + (c - k) * Pw + 2500 * Po) / 1e6;
      k = c;
      left--;
      const cap = q.cap === '1' ? 2000 : Infinity;
      c += 2500 + Math.min(q.tool, cap) + (q.log === '1' && turn % 10 === 0 ? Math.min(20000, cap) : 0);
      if (c > limit && left > 0) {
        sum += (k * Pr + (c - k) * Pw + 6000 * Po) / 1e6;
        c = 36000;
        k = 32000;
        left += Number(q.rework);
      }
    }
    return sum;
  });
}

const money = (text) => { const m = /\d+(\.\d+)?/.exec(text || ''); return m ? m[0] : null; };
const same = (shown, value) => (value === null ? shown === null : shown !== null && Math.abs(Number(shown) - value) <= 0.5 * 10 ** -(shown.split('.')[1] || '').length + 1e-9);

/* -------------------------------------------------------------------- static checks */
async function staticChecks() {
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  const taxSrc = fs.readFileSync(`content/posts/${ARTICLES[0]}/widgets/harness-tax-calculator.js`, 'utf8');
  for (const [id, name] of Object.entries(NAMES)) {
    const [fresh, r, w, o] = PRICES[id];
    expect(taxSrc.includes(`name: '${name}', fresh: ${fresh}, read: ${r}, write: ${w}, out: ${o} }`), 'prices', `${name} differs between this test and the widget`);
  }
  for (const prefix of ['', '/en']) {
    const tag = `static ${prefix || '/'}`;
    const html = read(`${prefix}${PAGE}index.html`);
    const has = (re, msg) => expect(re.test(html), tag, msg);
    has(/<meta name="?robots"? content="index, follow/, 'page should be indexable');
    has(new RegExp(`<link rel="?canonical"? href="?https://datasciocean\\.com${prefix}${PAGE}"?[ >]`), 'canonical should be the page itself, without a query');
    has(/hreflang="?zh-TW/, 'hreflang zh-TW');
    has(/hreflang="?en/, 'hreflang en');
    expect(!/adsbygoogle|google-adsense-account/.test(html), tag, 'AdSense only loads on articles and home page 1');
    expect(!html.includes('data-post-key'), tag, 'the tool page is not a post (no learning state)');
    const map = read(`${prefix || '/zh-tw'}/sitemap.xml`);
    expect(map.includes(`<loc>https://datasciocean.com${prefix}${PAGE}</loc>`), tag, 'page missing from the sitemap');
    expect(!map.includes(`<loc>https://datasciocean.com${prefix}/tools/</loc>`) && !fs.existsSync(path.join(root, prefix, 'tools', 'index.html')), tag, '/tools/ must not become a thin list page');

    const main = /<main[^>]*>([\s\S]*)<\/main>/.exec(html)[1];
    const hrefs = [...main.matchAll(/<a\b[^>]*?\shref=("[^"]*"|[^ >]+)/g)].map((m) => m[1].replace(/"/g, '')).filter((h) => h.startsWith('/'));
    hrefs.forEach((h) => expect(fs.existsSync(path.join(root, h.split(/[?#]/)[0], 'index.html')), tag, `broken link ${h}`));
    ARTICLES.forEach((a) => {
      expect(hrefs.includes(`${prefix}/${a}/`), tag, `no link to ${a}`);
      expect(read(`${prefix}/${a}/index.html`).includes(`${prefix}${PAGE}?calc=`), tag, `${a} does not link to the calculator`);
    });

    const cells = [...main.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<td>([^<]*)/g)].map((c) => c[1].trim()));
    for (const [id, name] of Object.entries(NAMES)) expect(cells.some((c) => c[0] === name && PRICES[id].every((v, i) => Number(c[i + 1]) === v)), tag, `price row for ${name}`);
    ['Pi', 'Codex CLI', 'Claude Code'].forEach((n, i) => expect(cells.some((c) => c[0] === n && Number(c[1].replace(',', '')) === SHELLS[i][0] && Number(c[4]) === SHELLS[i][3]), tag, `harness row for ${n}`));
  }
}

/* ------------------------------------------------------------------- browser checks */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  fs.readFile(p, (err, buf) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(buf);
  });
});

async function open(browser, url, { width, theme }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' });
  await context.addInitScript((t) => {
    localStorage.setItem('dso-theme', t);
    localStorage.setItem('dso-muted', 'true');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { window.__copied = s; return Promise.resolve(); } } });
  }, theme);
  const events = [];
  const errors = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/event')) events.push(Object.fromEntries(u.searchParams));
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'load' });
  await page.locator('[data-calc]:not([hidden]) .widget-stage input').first().waitFor();
  return { context, page, events, errors };
}

const params = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.search)));
const shown = (page) => page.evaluate(() => {
  const s = document.querySelector('[data-calc]:not([hidden])');
  const texts = (sel) => Array.from(s.querySelectorAll(sel)).map((e) => e.textContent);
  return { calc: s.dataset.calc, tax: texts('.htx-bar-head b'), snowball: texts('.cas-kpi.hl b'), compaction: texts('.lrb-head > strong') };
});
const inputs = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-calc]:not([hidden]) :is(input, select, [data-preset], [data-pick])'))
  .map((e) => (e.type === 'checkbox' ? e.checked : e.getAttribute('aria-pressed') || e.value)).join('|'));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const tab = (page, id) => page.locator(`#agent-cost-tab-${id}`).click();

async function checkTotals(page, tag, q) {
  const s = await shown(page);
  const want = q.calc === 'tax' ? taxTotals(q) : q.calc === 'snowball' ? [snowballTotal(q)] : compactionTotals(q);
  const got = s[q.calc].map(money);
  expect(s.calc === q.calc && got.length === want.length && want.every((v, i) => same(got[i], v)), tag, `${q.calc} totals ${JSON.stringify(got)} should match the published formulas ${JSON.stringify(want)} for ${JSON.stringify(q)}`);
}

async function setRange(page, k, value) {
  await page.locator(`[data-calc]:not([hidden]) input[data-k="${k}"]`).evaluate((el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, String(value));
}
const check = (page, k) => page.locator(`[data-calc]:not([hidden]) input[data-k="${k}"]`).click();

const EDITS = {
  tax: async (page) => { await page.locator('[data-preset="long"]').click(); await page.locator('[data-calc="tax"] select').selectOption('sol'); await check(page, 'cache'); await setRange(page, 'turns', 63); },
  snowball: async (page) => { await setRange(page, 'rounds', 52); await setRange(page, 'perRound', 7500); await check(page, 'spikes'); await check(page, 'gc'); },
  compaction: async (page) => { await page.locator('[data-calc="compaction"] select').selectOption('fable5'); await setRange(page, 'turns', 120); await setRange(page, 'rework', 6); await check(page, 'cap'); await page.locator('[data-pick="3"]').click(); },
};

async function scenario(browser, base, lang, width, theme) {
  const tag = `${lang} ${width}px ${theme}`;
  const url = `${base}${lang === 'en' ? '/en' : ''}${PAGE}`;
  const view = { width, theme };
  const { context, page, events, errors } = await open(browser, `${url}?utm_source=test`, view);
  const other = page.locator('a.lang-switch').first();
  const uses = () => events.filter((e) => e.event === 'widget_use');

  expect((await params(page)).utm_source === 'test' && !(await params(page)).calc, tag, 'opening the page must not rewrite the URL');
  const links = [];
  for (const calc of ['tax', 'snowball', 'compaction']) {
    if (calc !== 'tax') { await tab(page, calc); await page.locator(`[data-calc="${calc}"] input`).first().waitFor(); }
    const defaults = await inputs(page);
    const before = uses().length;
    if (calc !== 'tax') {
      await page.waitForFunction((c) => new URLSearchParams(window.location.search).get('calc') === c, calc);
      await checkTotals(page, `${tag} defaults`, await params(page));
    }
    await page.waitForTimeout(100);
    expect(uses().length === before, tag, `showing ${calc} is not a widget_use`);
    await EDITS[calc](page);
    await page.waitForTimeout(350); // past the 200 ms URL debounce
    const q = await params(page);
    expect(q.calc === calc && q.utm_source === 'test', tag, `URL should describe ${calc} and keep other parameters (${JSON.stringify(q)})`);
    await checkTotals(page, tag, q);
    expect(uses().length === before + 1 && uses().slice(-1)[0].label === `agent-cost-${calc}` && uses().slice(-1)[0].slug === 'tools/agent-cost', tag, `one widget_use for ${calc} (${JSON.stringify(uses())})`);
    expect((await other.getAttribute('href')).includes(`calc=${calc}`), tag, 'language switcher keeps the inputs');
    expect(await overflow(page) <= 1, tag, `horizontal overflow in ${calc}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `agent-cost-${lang}-${width}-${calc}.png`), fullPage: calc === 'tax' });
    await page.locator('[data-agent-cost-copy]').click();
    await page.waitForFunction(() => document.querySelector('[data-agent-cost-status]').textContent !== '');
    const copied = await page.evaluate(() => window.__copied);
    expect(copied && copied.startsWith(`${url}?calc=${calc}&`) && !copied.includes('utm_'), tag, `copied link (${copied})`);
    const state = await inputs(page);
    expect(state !== defaults, tag, `${calc} inputs should have changed`);
    links.push({ calc, copied, state, totals: JSON.stringify(await shown(page)) });
  }
  // A preset on its own stays selected in the link.
  await tab(page, 'tax');
  await page.locator('[data-preset="long"]').click();
  await page.waitForTimeout(350);
  links.push({ calc: 'tax', copied: page.url(), state: await inputs(page), totals: JSON.stringify(await shown(page)) });
  expect((await params(page)).preset === 'long', tag, 'preset in the URL');

  for (const l of links) {
    const f = await open(browser, l.copied, view);
    expect(await inputs(f.page) === l.state && JSON.stringify(await shown(f.page)) === l.totals, tag, `${l.copied} should restore the same inputs and totals`);
    expect(f.events.length === 0, tag, 'restoring a link is not a widget_use');
    expect(f.errors.length === 0, tag, `pageerror on a restored link: ${f.errors.join(' | ')}`);
    await f.context.close();
  }

  // Formulas: folded, open on click, rendered.
  const folds = page.locator('.content .details.admonition');
  expect(await folds.count() === 4, tag, `4 formula blocks (found ${await folds.count()})`);
  for (let i = 0; i < await folds.count(); i++) {
    const body = folds.nth(i).locator('.details-content');
    expect(!(await body.isVisible()), tag, `formula block ${i + 1} should start folded`);
    await folds.nth(i).locator('.details-summary').click();
    expect(await body.isVisible(), tag, `formula block ${i + 1} should open on click`);
  }
  expect(await page.locator('.content .katex-display').count() >= 7 && await page.locator('.katex-error').count() === 0, tag, 'formulas should render without KaTeX errors');
  const raw = await page.locator('.content').innerText();
  expect(!/\\frac|\\\(|\$\$|\*\*/.test(raw), tag, 'no raw LaTeX or Markdown left in the text');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with every formula open');
  const clipped = await page.evaluate(() => Array.from(document.querySelectorAll('.content .katex-display, .content table')).filter((e) => {
    if (e.getBoundingClientRect().right <= window.innerWidth + 1) return false;
    for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false;
    return true;
  }).length);
  expect(clipped === 0, tag, `${clipped} formula(s) or table(s) cut off without a scroll container`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `agent-cost-${lang}-${width}-formulas.png`), fullPage: true });

  await page.locator('.agent-cost-reset').click();
  await page.waitForURL(url);
  await page.locator('[data-calc="tax"] input').first().waitFor();
  expect(await page.locator('[data-preset="short"]').getAttribute('aria-pressed') === 'true', tag, 'reset returns to the defaults');
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();

  // Hand-edited links.
  const bad = await open(browser, `${url}?calc=tax&turns=99999&tool=-5&out=1e3&model=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&cache=maybe&preset=%22%5D&behave=1`, view);
  await check(bad.page, 'behave');
  await bad.page.waitForTimeout(350);
  const q = await params(bad.page);
  expect(q.turns === '120' && q.tool === '600' && q.out === '400' && q.model === 'fable5' && q.cache === '1' && q.behave === '0', tag, `bad values are clamped or ignored (${JSON.stringify(q)})`);
  expect(await bad.page.locator('.agent-cost img').count() === 0 && bad.errors.length === 0, tag, 'parameters never become markup');
  await bad.context.close();
  const unknown = await open(browser, `${url}?calc=nope`, view);
  expect((await shown(unknown.page)).calc === 'tax', tag, 'an unknown calculator falls back to the first tab');
  await unknown.context.close();
  console.log(`ok   ${tag}`);
}

(async () => {
  await staticChecks();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try { browser = await pw.chromium.launch({ args: ['--no-sandbox'] }); }
  catch (e) { console.error(`SKIPPED: could not launch Chromium (${e.message.split('\n')[0]}).`); process.exit(2); }
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  await Promise.all([['zh-tw', 1440, 'light'], ['zh-tw', 390, 'dark'], ['en', 1440, 'dark'], ['en', 390, 'light']].map(([lang, width, theme]) =>
    scenario(browser, base, lang, width, theme).catch((e) => expect(false, `${lang} ${width}px`, `unexpected error: ${e.message}`))));
  await browser.close();
  server.close();
  if (failures.length) { console.log(`\nFAILED (${failures.length} of ${checks} checks)`); process.exit(1); }
  console.log(`\nOK: ${checks} calculator checks passed (3 calculators vs published formulas, link restore, folds, widget_use; zh-TW + en, 1440 + 390 px)`);
})();
