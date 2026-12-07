#!/usr/bin/env node
/*
 * End-to-end browser check for the interactive-learning layer (assets/js/learning.js):
 * end-of-article quiz, Mark as Done, confetti, and the /roadmap/ page.
 *
 * Matrix: zh-TW + en  x  1440px + 390px  x  light + dark, on paper-intro/mem0, plus a
 * reduced-motion run and an all-correct pass over every other post that has a quiz.json.
 * It asserts:
 *   - scrolling to the end of a post never marks it done
 *   - a wrong answer shows the soft amber "review" state (never a red cross), and
 *     "Back to the section" scrolls to the anchored heading and glows it for ~2s
 *   - a perfect score plays confetti (skipped under prefers-reduced-motion), auto-marks
 *     the post done (both buttons, with the Quiz Aced star), and offers share + next post
 *   - Mark as Done toggles by hand, and /roadmap/ reflects progress (counts, nodes, CTA)
 *   - anonymous events go to POST /event (intercepted here; nothing reaches production)
 *   - v2 sign-in: with the API unreachable the sign-in UI hides itself and the roadmap CTA only shows a
 *     soft notice (local-only mode); with a mocked api.datasciocean.com (the Worker's real progress.js merge
 *     logic) the header login opens #dso-auth-modal, the Google / GitHub links carry a site-relative
 *     returnTo, the round-trip signs in, POST /api/progress/merge unions local + cloud progress into
 *     localStorage, Mark as Done / quiz results PUT /api/progress, the roadmap shows the synced state,
 *     and sign-out returns to anonymous
 *   - 0 pageerror and 0 horizontal overflow everywhere
 *
 * Usage (after a build):  scripts/node.sh tests/check_learning_e2e.js --root public
 * Exit 0 = pass, 1 = fail, 2 = Playwright missing (NOT checked).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function loadPlaywright() {
  const tries = ['playwright'];
  try { tries.push(path.join(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(), 'playwright')); } catch (e) {}
  tries.push('/opt/node22/lib/node_modules/playwright');
  for (const t of tries) { try { return require(t); } catch (e) {} }
  return null;
}

const args = process.argv.slice(2);
const rootIdx = args.indexOf('--root');
const root = path.resolve(rootIdx >= 0 ? args[rootIdx + 1] : '.tools/public');
const pw = loadPlaywright();
if (!pw) { console.error('SKIPPED: playwright is not installed; learning features NOT checked.'); process.exit(2); }
if (!fs.existsSync(path.join(root, 'roadmap', 'index.html'))) { console.error(`FAIL: ${root}/roadmap/index.html not found; build first.`); process.exit(1); }

const MAIN_POST = 'paper-intro/mem0';
const CLUSTER_NEXT = 'ai-concept/context-engineering'; // first post of mem0's first cluster (agent-memory)
const QUIZ_POSTS = fs.readdirSync(path.join('content', 'posts'))
  .flatMap((sec) => {
    const dir = path.join('content', 'posts', sec);
    if (!fs.statSync(dir).isDirectory()) return [];
    return fs.readdirSync(dir).filter((s) => fs.existsSync(path.join(dir, s, 'quiz.json'))).map((s) => `${sec}/${s}`);
  });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (p.endsWith(path.sep) || (fs.existsSync(p) && fs.statSync(p).isDirectory())) p = path.join(p, 'index.html');
  fs.readFile(p, (err, buf) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(buf);
  });
});

const failures = [];
let checks = 0;
function expect(cond, tag, msg) {
  checks++;
  if (!cond) { failures.push(`${tag}: ${msg}`); console.log(`FAIL ${tag}: ${msg}`); }
  return !!cond;
}

/* One isolated browser context per scenario: fresh localStorage, theme preset, external hosts blocked,
   and the metrics Worker stubbed so /event beacons are recorded instead of hitting production. */
const API_ORIGIN = 'https://api.datasciocean.com';

async function newScenario(browser, base, { width, theme, reducedMotion, sso }) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    colorScheme: theme,
    reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
  });
  await context.addInitScript((t) => {
    try { localStorage.setItem('dso-theme', t); localStorage.setItem('dso-muted', 'true'); } catch (e) {}
  }, theme);
  const events = [];
  const errors = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const u = route.request().url();
    if (/workers\.dev\//.test(u)) {
      if (/\/event\?/.test(u)) events.push(new URL(u).searchParams.get('event'));
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true,"hits":0,"likes":0}' });
    }
    if (sso && u.startsWith(API_ORIGIN + '/')) return sso.handle(route, base);
    return route.abort(); // includes api.datasciocean.com when no mock: the site must fall back to local-only
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, events, errors };
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function store(page, key) {
  return page.evaluate((k) => {
    try { const s = JSON.parse(localStorage.getItem('dso-learning-v1') || '{}'); return (s.posts || {})[k] || null; } catch (e) { return null; }
  }, key);
}

async function doneState(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-done-btn]')).map((b) => ({
    pressed: b.getAttribute('aria-pressed'),
    label: (b.querySelector('[data-done-label]') || {}).textContent,
    star: !(b.querySelector('[data-done-star]') || { hidden: true }).hidden,
  })));
}

/* Answer every question; `wrong` lists question indexes to answer incorrectly. */
async function answerQuiz(page, wrong = []) {
  const n = await page.locator('[data-quiz-q]').count();
  for (let i = 0; i < n; i++) {
    const q = page.locator('[data-quiz-q]').nth(i);
    const ans = parseInt(await q.getAttribute('data-answer'), 10);
    const opts = await q.locator('.quiz-opt').count();
    const pick = wrong.includes(i) ? (ans + 1) % opts : ans;
    await q.locator('.quiz-opt').nth(pick).click();
  }
  return n;
}

async function mainScenario(browser, base, lang, width, theme) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} ${width}px ${theme}`;
  const { context, page, events, errors } = await newScenario(browser, base, { width, theme });
  await page.goto(`${base}${prefix}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.waitForTimeout(700);

  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === theme, tag, `theme is not ${theme}`);
  const nq = await page.locator('[data-quiz-q]').count();
  expect(nq >= 3 && nq <= 5, tag, `quiz should render 3-5 questions, found ${nq}`);
  expect(await page.locator('.article-quiz .katex').count() > 0, tag, 'inline KaTeX inside the quiz did not render');
  expect(await page.locator('.article-quiz .katex-error').count() === 0, tag, 'KaTeX error inside the quiz');
  const sideVisible = await page.locator('.done-btn-side').isVisible();
  expect(sideVisible === (width >= 1080), tag, `sidebar Mark-as-Done visibility should be ${width >= 1080} (was ${sideVisible})`);

  // 1. Reading to the very end must NOT mark the post done.
  for (let y = 0; y < 40; y++) {
    await page.mouse.wheel(0, 1600);
    await page.waitForTimeout(25);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(600);
  const afterScroll = await store(page, MAIN_POST);
  expect(!(afterScroll && afterScroll.done), tag, 'scrolling to the end marked the post as done');
  expect((await doneState(page)).every((b) => b.pressed === 'false'), tag, 'Mark-as-Done buttons pressed after scrolling');

  // 2. One wrong answer: soft amber review state + explanation + jump back to the section.
  await page.locator('#dso-quiz').scrollIntoViewIfNeeded();
  expect(await page.locator('[data-quiz-submit]').isDisabled(), tag, 'submit should be disabled before every question is answered');
  await answerQuiz(page, [0]);
  await page.locator('[data-quiz-submit]').click();
  await page.waitForTimeout(500);
  const q0 = page.locator('[data-quiz-q]').nth(0);
  expect(await q0.evaluate((el) => el.classList.contains('is-review')), tag, 'wrong answer should get the is-review state');
  expect(await page.locator('[data-quiz-q].is-correct').count() === nq - 1, tag, 'other answers should be marked correct');
  expect(await q0.locator('[data-quiz-feedback]').isVisible(), tag, 'explanation not shown for the wrong answer');
  const tone = await q0.evaluate((el) => {
    const probe = document.createElement('span');
    el.appendChild(probe);
    probe.style.color = 'var(--amber)';
    const amber = getComputedStyle(probe).color;
    probe.style.color = 'var(--rose)';
    const rose = getComputedStyle(probe).color;
    probe.remove();
    const title = getComputedStyle(el.querySelector('[data-quiz-feedback-title]')).color;
    return { amber, rose, title, border: getComputedStyle(el).borderTopColor };
  });
  expect(tone.title === tone.amber, tag, `review title should use the amber tone (got ${tone.title}, amber ${tone.amber})`);
  expect(tone.title !== tone.rose && tone.border !== tone.rose, tag, 'review state must not use the red/rose tone');
  expect(await page.locator('.quiz-q.is-correct [data-quiz-jump]').first().isHidden(), tag, 'jump button should only show on review answers');
  expect(!((await store(page, MAIN_POST)) || {}).done, tag, 'an imperfect quiz must not mark the post done');

  const anchor = await q0.getAttribute('data-anchor');
  await q0.locator('[data-quiz-jump]').click();
  await page.waitForTimeout(1300);
  const jump = await page.evaluate((id) => {
    const h = document.getElementById(id);
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return { top: r.top, vh: window.innerHeight, glow: h.classList.contains('dso-anchor-glow') };
  }, anchor);
  expect(jump && jump.top >= 0 && jump.top < jump.vh * 0.5, tag, `"back to section" did not bring #${anchor} into view (${JSON.stringify(jump)})`);
  expect(jump && jump.glow, tag, `#${anchor} should glow after the jump`);
  expect(await page.locator('.quiz-back-pill.visible').count() === 1, tag, '"back to quiz" pill should appear after the jump');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow after jumping back to the section');
  await page.waitForTimeout(1000);
  expect(!(await page.evaluate((id) => document.getElementById(id).classList.contains('dso-anchor-glow'), anchor)), tag, 'glow should clear after ~2s');
  await page.locator('.quiz-back-pill').click();
  await page.waitForTimeout(800);

  // 3. Retry with all answers right: confetti + auto Mark as Done + share + next post.
  await page.locator('[data-quiz-retry]').click();
  await page.waitForTimeout(500);
  expect(await page.locator('[data-quiz-q].is-review, [data-quiz-q].is-correct').count() === 0, tag, 'retry should reset the graded state');
  await answerQuiz(page, []);
  await page.locator('[data-quiz-submit]').click();
  await page.waitForTimeout(250);
  const confetti = await page.evaluate(() => document.documentElement.getAttribute('data-dso-confetti'));
  expect(confetti === 'playing' || confetti === 'done', tag, `confetti should play on a perfect score (state ${confetti})`);
  expect(await overflow(page) <= 1, tag, 'horizontal overflow while confetti plays');
  await page.waitForTimeout(2200);
  expect(await page.locator('canvas.dso-confetti').count() === 0, tag, 'confetti canvas should be removed afterwards');
  const s = await store(page, MAIN_POST);
  expect(s && s.done && s.quiz && s.quiz.perfect, tag, `perfect quiz should store done + perfect (${JSON.stringify(s)})`);
  const btns = await doneState(page);
  expect(btns.length === 2 && btns.every((b) => b.pressed === 'true' && b.star), tag, `both Mark-as-Done buttons should show Completed + star (${JSON.stringify(btns)})`);
  expect(await page.locator('[data-quiz-perfect]').isVisible(), tag, 'perfect-score panel not shown');
  const threadsHref = await page.locator('[data-quiz-share="threads"]').getAttribute('href');
  expect(/threads\.net\/intent\/post\?text=/.test(threadsHref || ''), tag, 'Threads share link not prepared');
  const xHref = await page.locator('[data-quiz-share="x"]').getAttribute('href');
  expect(/twitter\.com\/intent\/tweet\?text=.*&url=/.test(xHref || ''), tag, 'X share link not prepared');
  const nextHref = await page.locator('[data-quiz-next-link]').getAttribute('href');
  expect(await page.locator('[data-quiz-next]').isVisible() && nextHref && !nextHref.includes('/mem0/'), tag, `next-post recommendation missing or points to itself (${nextHref})`);
  expect(await overflow(page) <= 1, tag, 'horizontal overflow on the graded quiz');

  // 4. Manual toggle off and on again, from the end-of-article bar.
  const bar = page.locator('.done-btn-bar');
  await bar.scrollIntoViewIfNeeded();
  await bar.click();
  await page.waitForTimeout(150);
  expect(!((await store(page, MAIN_POST)) || {}).done && (await bar.getAttribute('aria-pressed')) === 'false', tag, 'manual toggle off failed');
  if (width >= 1080) expect((await page.locator('.done-btn-side').getAttribute('aria-pressed')) === 'false', tag, 'sidebar button out of sync after toggling the bar');
  await bar.click();
  await page.waitForTimeout(150);
  expect(((await store(page, MAIN_POST)) || {}).done && (await bar.getAttribute('aria-pressed')) === 'true', tag, 'manual toggle on failed');

  await roadmapScenario(page, base, prefix, tag);

  for (const ev of ['quiz_start', 'quiz_complete', 'quiz_perfect', 'done_toggle', 'login_cta_click']) {
    expect(events.includes(ev), tag, `event ${ev} was not sent to POST /event`);
  }
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
  console.log(`ok   ${tag}`);
}

async function roadmapScenario(page, base, prefix, tag) {
  const rtag = `${tag} /roadmap/`;
  await page.goto(`${base}${prefix}/roadmap/`, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  const r = await page.evaluate((key) => {
    const q = (s) => document.querySelector(s);
    const track = q('[data-rm-track="agent-memory"]');
    const node = track && track.querySelector(`.rm-node[data-post-key="${key}"]`);
    const cta = track && track.querySelector('[data-rm-continue]');
    return {
      hydrated: !!q('[data-roadmap].is-hydrated'),
      done: parseInt((q('[data-rm-done-count]') || {}).textContent || '0', 10),
      aced: parseInt((q('[data-rm-aced-count]') || {}).textContent || '0', 10),
      total: parseInt((q('[data-roadmap]') || {}).getAttribute('data-total') || '0', 10),
      tracks: document.querySelectorAll('[data-rm-track]').length,
      nodeDone: !!(node && node.classList.contains('is-done')),
      nodeAced: !!(node && node.classList.contains('is-aced')),
      trackCount: track ? track.querySelector('[data-rm-track-count]').textContent.trim() : '',
      ctaHref: cta ? cta.getAttribute('href') : null,
      nextNode: track ? (track.querySelector('.rm-node.is-next') || {}).dataset?.postKey : null,
      allKeys: new Set(Array.from(document.querySelectorAll('.rm-node[data-post-key]')).map((n) => n.dataset.postKey)).size,
    };
  }, MAIN_POST);
  expect(r.hydrated, rtag, 'roadmap was not hydrated by learning.js');
  expect(r.tracks === 8, rtag, `expected 8 topic tracks, found ${r.tracks}`);
  expect(r.done === 1 && r.aced === 1, rtag, `overview should show 1 done / 1 aced (got ${r.done} / ${r.aced})`);
  expect(r.total > 50 && r.allKeys === r.total, rtag, `tracks + "other posts" should cover every post (${r.allKeys} of ${r.total})`);
  expect(r.nodeDone && r.nodeAced, rtag, 'mem0 node is not shown as done + aced');
  expect(/^1 \/ \d+$/.test(r.trackCount), rtag, `agent-memory track count should be 1 / N (got "${r.trackCount}")`);
  expect(r.nextNode === CLUSTER_NEXT && r.ctaHref && r.ctaHref.includes(`/${CLUSTER_NEXT}/`), rtag, `"continue" should point to ${CLUSTER_NEXT} (got ${r.ctaHref}, next ${r.nextNode})`);
  expect(await overflow(page) <= 1, rtag, 'horizontal overflow');

  // API unreachable (aborted in this scenario): sign-in UI hidden, CTA shows a soft local-only notice.
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-dso-auth')) === 'offline', rtag, 'unreachable API should switch to local-only (offline) mode');
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('[data-auth-slot]')).every((el) => el.hidden)), rtag, 'header / drawer sign-in should hide itself when the API is unreachable');
  await page.locator('[data-login-cta="roadmap"]').click();
  await page.waitForTimeout(200);
  expect(await page.locator('[data-rm-sync-toast]').isVisible(), rtag, 'login CTA should show the "sign-in unavailable" notice when the API is down');
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), rtag, 'sign-in modal must not open when the API is down');
  await page.locator('[data-rm-others] summary').click();
  await page.waitForTimeout(200);
  expect(await overflow(page) <= 1, rtag, 'horizontal overflow with "other posts" expanded');

  // Un-marking on the post page must flow back to the roadmap.
  await page.goto(`${base}${prefix}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.locator('.done-btn-bar').click();
  await page.goto(`${base}${prefix}/roadmap/`, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => parseInt(document.querySelector('[data-rm-done-count]').textContent, 10));
  expect(after === 0, rtag, `done count should drop to 0 after un-marking (got ${after})`);
}

/* Mock of the v2 Worker on api.datasciocean.com. Uses the Worker's own progress.js merge helpers so the
   browser sees exactly the union the real POST /api/progress/merge would return. */
function createSsoMock(progressLib, remotePosts) {
  const remote = new Map();
  Object.entries(remotePosts).forEach(([k, v]) => remote.set(k, progressLib.normalizeEntry(v)));
  const mock = {
    authed: false,
    calls: [],
    remote,
    user: { id: 'u-test-1', provider: 'google', name: 'Ada Lovelace', avatar: '' },
    async handle(route, base) {
      const req = route.request();
      const u = new URL(req.url());
      const method = req.method();
      const origin = req.headers()['origin'] || base;
      const cors = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        Vary: 'Origin',
      };
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      let body = null;
      try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch (e) { body = req.postData(); }
      mock.calls.push({ method, path: u.pathname, query: u.search, body, origin: req.headers()['origin'] || '' });
      const json = (data, status = 200) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const sso = u.pathname.match(/^\/auth\/(google|github)$/);
      if (sso) {
        // Stand-in for the provider round-trip: the real Worker checks state, sets the cookie, then 302s back.
        mock.authed = true;
        mock.user.provider = sso[1];
        mock.lastReturnTo = u.searchParams.get('returnTo');
        return route.fulfill({ status: 302, headers: { Location: base + mock.lastReturnTo } });
      }
      if (u.pathname === '/auth/me') return json({ authenticated: mock.authed, user: mock.authed ? mock.user : null });
      if (u.pathname === '/auth/logout') { mock.authed = false; return json({ ok: true }); }
      if (!mock.authed) return json({ error: 'not signed in' }, 401);
      const wire = () => {
        const posts = {};
        [...remote.keys()].sort().forEach((k) => { posts[k] = progressLib.toWire(remote.get(k)); });
        return posts;
      };
      if (u.pathname === '/api/progress/merge' && method === 'POST') {
        Object.entries((body && body.posts) || {}).forEach(([k, v]) => {
          if (!progressLib.isValidPostKey(k)) return;
          const e = progressLib.normalizeEntry(v);
          if (e) remote.set(k, progressLib.mergeEntry(e, remote.get(k) || null));
        });
        const posts = wire();
        return json({ posts, count: Object.keys(posts).length, merged: true });
      }
      if (u.pathname === '/api/progress' && method === 'PUT') {
        Object.entries((body && body.posts) || {}).forEach(([k, v]) => {
          const e = progressLib.normalizeEntry(v);
          const prev = remote.get(k);
          if (e) remote.set(k, prev ? { ...e, best: Math.max(e.best, prev.best), aced: e.aced || prev.aced } : e);
        });
        return json({ ok: true, saved: Object.keys((body && body.posts) || {}).length });
      }
      if (u.pathname === '/api/progress' && method === 'GET') return json({ posts: wire() });
      return json({ error: 'not found' }, 404);
    },
  };
  return mock;
}

async function ssoScenario(browser, base, progressLib, lang, width, theme) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} ${width}px ${theme} SSO`;
  const REMOTE_ONLY = CLUSTER_NEXT;
  const sso = createSsoMock(progressLib, {
    // Progress made on "another device", already in D1.
    [REMOTE_ONLY]: { done: true, doneAt: '2026-11-01T08:00:00.000Z', quiz: { best: 3, total: 3, perfect: true, attempts: 1 } },
    [MAIN_POST]: { done: false, doneAt: null, quiz: { best: 1, total: 4, perfect: false, attempts: 1 } },
  });
  const { context, page, errors } = await newScenario(browser, base, { width, theme, sso });
  // >= 820px: header button + avatar dropdown; < 820px: the same controls at the top of the mobile drawer.
  const narrow = width < 820;
  const slotSel = narrow ? '.auth-slot-drawer' : '.header-actions > .auth-slot';
  const openDrawer = async () => {
    if (!narrow) return;
    if (!(await page.locator('#dso-mobile-drawer').evaluate((el) => el.classList.contains('open')))) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('#dso-mobile-menu-btn').click();
      await page.waitForTimeout(150);
    }
  };
  const postUrl = `${base}${prefix}/${MAIN_POST}/`;
  await page.goto(postUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'anonymous', null, { timeout: 5000 }).catch(() => {});
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-dso-auth')) === 'anonymous', tag, 'reader should start anonymous');
  const loginBtn = page.locator(narrow ? '[data-auth-open="drawer"]' : '[data-auth-open="header"]');
  if (narrow) expect(await page.locator('.header-actions > .auth-slot').isHidden(), tag, 'small screens keep the v1 header buttons only');
  await openDrawer();
  expect(await loginBtn.isVisible(), tag, `${narrow ? 'drawer' : 'header'} sign-in button should be visible`);
  expect(await page.locator(`${slotSel} [data-auth-user]`).isHidden(), tag, 'account box hidden while anonymous');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the sign-in button in the header');

  // Anonymous Mark as Done stays local: no PUT.
  await page.locator('.done-btn-bar').scrollIntoViewIfNeeded();
  await page.locator('.done-btn-bar').click();
  await page.waitForTimeout(900);
  expect(((await store(page, MAIN_POST)) || {}).done, tag, 'anonymous Mark as Done saved locally');
  expect(!sso.calls.some((c) => c.path.startsWith('/api/')), tag, 'anonymous readers must not call /api/progress');

  // Header button opens the modal with Google / GitHub links carrying a site-relative returnTo.
  await openDrawer();
  await loginBtn.click();
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.getElementById('dso-auth-modal').open), tag, 'sign-in modal did not open');
  const rt = encodeURIComponent(`${prefix}/${MAIN_POST}/`);
  const hrefs = await page.locator('#dso-auth-modal [data-auth-provider]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs.length === 2 && hrefs[0] === `${API_ORIGIN}/auth/google?returnTo=${rt}` && hrefs[1] === `${API_ORIGIN}/auth/github?returnTo=${rt}`, tag, `provider links (${hrefs.join(' , ')})`);
  const box = await page.locator('#dso-auth-modal').boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= width + 1, tag, `modal fits the viewport (${JSON.stringify(box)})`);
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the modal open');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 'Escape should close the modal');

  // Sign in with Google (mocked round-trip) -> back on the same post -> merge.
  await openDrawer();
  await loginBtn.click();
  await page.waitForTimeout(150);
  await Promise.all([
    page.waitForURL(postUrl, { timeout: 8000 }),
    page.locator('#dso-auth-modal [data-auth-provider="google"]').click(),
  ]);
  expect(sso.lastReturnTo === `${prefix}/${MAIN_POST}/`, tag, `returnTo sent to the Worker (${sso.lastReturnTo})`);
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-sync') === 'synced', null, { timeout: 8000 }).catch(() => {});
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-dso-auth')) === 'signed-in', tag, 'should be signed in after the round-trip');
  const merges = sso.calls.filter((c) => c.path === '/api/progress/merge');
  expect(merges.length === 1, tag, `exactly one merge right after sign-in (got ${merges.length})`);
  expect(merges[0] && merges[0].body.posts[MAIN_POST] && merges[0].body.posts[MAIN_POST].done === true, tag, 'merge sent the local progress');
  expect(merges[0] && merges[0].origin === base, tag, `merge sent the page Origin (${merges[0] && merges[0].origin})`);
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('dso-learning-v1') || '{}').posts || {});
  expect(local[REMOTE_ONLY] && local[REMOTE_ONLY].done && local[REMOTE_ONLY].quiz && local[REMOTE_ONLY].quiz.perfect, tag, `cloud-only progress merged into localStorage (${JSON.stringify(local[REMOTE_ONLY])})`);
  expect(local[MAIN_POST] && local[MAIN_POST].done, tag, 'local progress survives the merge (done = local || remote)');
  expect(sso.remote.get(MAIN_POST).completed === true, tag, 'local progress uploaded to the cloud');
  await openDrawer();
  expect(await page.locator(`${slotSel} [data-auth-user]`).isVisible() && await loginBtn.isHidden(), tag, 'sign-in button should switch to the account box');
  expect((await page.locator(`${slotSel} [data-auth-avatar-initial]`).textContent()).trim() === 'A', tag, 'avatar initial fallback');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow when signed in');

  if (!narrow) {
    await page.locator('[data-auth-avatar]').click();
    await page.waitForTimeout(150);
    expect(await page.locator('[data-auth-menu]').isVisible(), tag, 'avatar menu should open');
  }
  expect((await page.locator(`${slotSel} [data-auth-name]`).textContent()).includes('Ada Lovelace'), tag, 'account box shows the display name');
  expect(await page.locator(`${slotSel} [data-auth-sync-status]`).getAttribute('data-state') === 'synced', tag, 'account box shows the synced status');
  expect(((await page.locator(`${slotSel} a[href$="/roadmap/"]`).getAttribute('href')) || '').includes(`${prefix}/roadmap/`), tag, 'account box links to the learning roadmap');
  const menuBox = await page.locator(narrow ? `${slotSel} [data-auth-user]` : '[data-auth-menu]').boundingBox();
  expect(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= width + 1, tag, `account box fits the viewport (${JSON.stringify(menuBox)})`);
  if (!narrow) await page.keyboard.press('Escape');

  // Later changes PUT /api/progress (only the changed post).
  const bar = page.locator('.done-btn-bar');
  await bar.scrollIntoViewIfNeeded();
  await bar.click(); // un-mark
  await page.waitForTimeout(1100);
  let puts = sso.calls.filter((c) => c.method === 'PUT' && c.path === '/api/progress');
  expect(puts.length >= 1 && Object.keys(puts[puts.length - 1].body.posts).join() === MAIN_POST && puts[puts.length - 1].body.posts[MAIN_POST].done === false, tag, `un-mark should PUT just this post (${JSON.stringify(puts.map((p) => p.body))})`);
  await bar.click(); // mark again
  await page.waitForTimeout(1100);
  puts = sso.calls.filter((c) => c.method === 'PUT' && c.path === '/api/progress');
  expect(puts.length >= 2 && puts[puts.length - 1].body.posts[MAIN_POST].done === true, tag, 'mark should PUT done: true');

  await page.locator('#dso-quiz').scrollIntoViewIfNeeded();
  await answerQuiz(page, []);
  await page.locator('[data-quiz-submit]').click();
  await page.waitForTimeout(1300);
  puts = sso.calls.filter((c) => c.method === 'PUT' && c.path === '/api/progress');
  const lastQuiz = puts.length ? puts[puts.length - 1].body.posts[MAIN_POST] : null;
  expect(lastQuiz && lastQuiz.quiz && lastQuiz.quiz.perfect === true, tag, `quiz result should PUT the perfect score (${JSON.stringify(lastQuiz)})`);
  expect(sso.remote.get(MAIN_POST).aced === true, tag, 'cloud copy marks the quiz aced');

  // Roadmap: synced state, no second merge within the same tab session.
  await page.goto(`${base}${prefix}/roadmap/`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'signed-in', null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(200);
  const rm = await page.evaluate(() => ({
    done: parseInt(document.querySelector('[data-rm-done-count]').textContent, 10),
    aced: parseInt(document.querySelector('[data-rm-aced-count]').textContent, 10),
    synced: document.querySelector('[data-rm-sync]').classList.contains('is-synced'),
    text: document.querySelector('[data-rm-sync-text]').textContent,
  }));
  expect(rm.done === 2 && rm.aced === 2, tag, `roadmap counts local + cloud progress (done ${rm.done}, aced ${rm.aced})`);
  expect(rm.synced && rm.text.includes('Ada Lovelace'), tag, `roadmap shows the synced state (${rm.text})`);
  expect(await page.locator('[data-login-cta="roadmap"]').isHidden() && await page.locator('[data-rm-sync-status]').isVisible(), tag, 'roadmap CTA replaced by the sync status');
  expect(sso.calls.filter((c) => c.path === '/api/progress/merge').length === 1, tag, 'no extra merge on later pages of the same session');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow on the signed-in roadmap');

  // Sign out.
  if (narrow) await openDrawer();
  else await page.locator('[data-auth-avatar]').click();
  await page.locator(`${slotSel} [data-auth-logout]`).click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'anonymous', null, { timeout: 5000 }).catch(() => {});
  expect(sso.calls.some((c) => c.method === 'POST' && c.path === '/auth/logout'), tag, 'logout should POST /auth/logout');
  await openDrawer();
  expect(await loginBtn.isVisible() && await page.locator(`${slotSel} [data-auth-user]`).isHidden(), tag, 'account box returns to the sign-in button');
  expect(!(await page.locator('[data-rm-sync]').evaluate((el) => el.classList.contains('is-synced'))) && await page.locator('[data-login-cta="roadmap"]').isVisible(), tag, 'roadmap returns to the sign-in prompt');
  expect(((await store(page, MAIN_POST)) || {}).done, tag, 'local progress is kept after sign-out');
  await page.locator('[data-login-cta="roadmap"]').click();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.getElementById('dso-auth-modal').open), tag, 'roadmap CTA opens the sign-in modal');
  const putsBefore = sso.calls.filter((c) => c.method === 'PUT').length;
  await page.keyboard.press('Escape');
  await page.goto(postUrl, { waitUntil: 'load' });
  await page.waitForTimeout(400);
  await page.locator('.done-btn-bar').click();
  await page.waitForTimeout(900);
  expect(sso.calls.filter((c) => c.method === 'PUT').length === putsBefore, tag, 'no PUT after sign-out');

  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
  console.log(`ok   ${tag}`);
}

async function reducedMotionScenario(browser, base) {
  const tag = 'zh-tw 1440px light reduced-motion';
  const { context, page, errors } = await newScenario(browser, base, { width: 1440, theme: 'light', reducedMotion: true });
  await page.goto(`${base}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  await page.locator('#dso-quiz').scrollIntoViewIfNeeded();
  await answerQuiz(page, []);
  await page.locator('[data-quiz-submit]').click();
  await page.waitForTimeout(300);
  const confetti = await page.evaluate(() => document.documentElement.getAttribute('data-dso-confetti'));
  expect(confetti === 'skipped' && (await page.locator('canvas.dso-confetti').count()) === 0, tag, `confetti must be skipped under prefers-reduced-motion (state ${confetti})`);
  expect(((await store(page, MAIN_POST)) || {}).done, tag, 'perfect quiz should still auto-mark done');
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
  console.log(`ok   ${tag}`);
}

async function otherPostsScenario(browser, base) {
  for (const post of QUIZ_POSTS.filter((p) => p !== MAIN_POST)) {
    const expected = JSON.parse(fs.readFileSync(path.join('content', 'posts', post, 'quiz.json'), 'utf8')).questions.length;
    for (const [lang, prefix] of [['zh-tw', ''], ['en', '/en']]) {
      for (const width of [1440, 390]) {
        const tag = `${post} ${lang} ${width}px`;
        const { context, page, errors } = await newScenario(browser, base, { width, theme: width === 390 ? 'dark' : 'light' });
        await page.goto(`${base}${prefix}/${post}/`, { waitUntil: 'load' });
        await page.waitForTimeout(600);
        const n = await page.locator('[data-quiz-q]').count();
        expect(n === expected, tag, `quiz renders ${n} questions, quiz.json has ${expected}`);
        expect(await page.locator('.article-quiz .katex-error').count() === 0, tag, 'KaTeX error inside the quiz');
        for (let i = 0; i < n; i++) {
          const a = await page.locator('[data-quiz-q]').nth(i).getAttribute('data-anchor');
          expect(await page.evaluate((id) => !!document.getElementById(id), a), tag, `Q${i + 1} anchor #${a} missing from the page`);
        }
        await page.locator('#dso-quiz').scrollIntoViewIfNeeded();
        await answerQuiz(page, []);
        await page.locator('[data-quiz-submit]').click();
        await page.waitForTimeout(400);
        expect(((await store(page, post)) || {}).done, tag, 'perfect score did not mark the post done');
        expect(await overflow(page) <= 1, tag, 'horizontal overflow');
        expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
        await context.close();
        console.log(`ok   ${tag}`);
      }
    }
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try { browser = await pw.chromium.launch({ args: ['--no-sandbox'] }); }
  catch (e) { console.error('SKIPPED: could not launch Chromium (' + e.message.split('\n')[0] + ').'); server.close(); process.exit(2); }

  try {
    for (const lang of ['zh-tw', 'en']) {
      for (const width of [1440, 390]) {
        for (const theme of ['light', 'dark']) {
          await mainScenario(browser, base, lang, width, theme);
        }
      }
    }
    const progressLib = await import(path.join(__dirname, '..', 'cloudflare-worker', 'src', 'progress.js'));
    for (const [lang, width, theme] of [['zh-tw', 1440, 'light'], ['en', 390, 'dark'], ['zh-tw', 390, 'light'], ['en', 1440, 'dark']]) {
      await ssoScenario(browser, base, progressLib, lang, width, theme);
    }
    await reducedMotionScenario(browser, base);
    await otherPostsScenario(browser, base);
  } catch (e) {
    failures.push(`unexpected error: ${e.stack || e.message}`);
  }
  await browser.close();
  server.close();
  if (failures.length) {
    console.log(`\nFAILED (${failures.length} of ${checks} checks):\n` + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
  console.log(`\nOK: ${checks} learning checks passed (${QUIZ_POSTS.length} quiz posts; zh-TW + en, 1440px + 390px, light + dark, reduced motion, /roadmap/, SSO sync)`);
})();
