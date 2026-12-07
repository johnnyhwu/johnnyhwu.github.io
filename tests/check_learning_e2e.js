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
async function newScenario(browser, base, { width, theme, reducedMotion }) {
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
    return route.abort();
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

  await page.locator('[data-login-cta="google"]').click();
  await page.waitForTimeout(200);
  expect(await page.locator('[data-rm-sync-toast]').isVisible(), rtag, 'login CTA should show the "coming in v2" notice');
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
  console.log(`\nOK: ${checks} learning checks passed (${QUIZ_POSTS.length} quiz posts; zh-TW + en, 1440px + 390px, light + dark, reduced motion, /roadmap/)`);
})();
