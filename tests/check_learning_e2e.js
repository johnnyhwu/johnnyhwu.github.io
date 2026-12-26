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
 *   - a perfect score plays one of 4 celebrations (confetti / sparkle / bubbles / shimmer, never the same
 *     twice in a row, skipped under prefers-reduced-motion), auto-marks the post done (both buttons), and
 *     shows the result card: celebration header, spread buttons, and a next-post preview whose cover comes
 *     from the next post; the retired redundant badges (eyebrow, done badge, "has quiz" chips, Quiz Aced
 *     star) must not come back on the result card, the done buttons, post cards or roadmap nodes; home / list
 *     post cards carry no "✓ Done" chip at all (progress lives on the post page and /roadmap/ only)
 *   - spread buttons (quiz card + article ending) carry no "share" class / data names and no intent <a href>
 *     (ad-block social filters hide those); copy writes the text + URL, Threads / X call window.open with the
 *     right intent URL
 *   - the article ending: >= 1080px leaves heart / views to the sticky sidebar, < 1080px shows them in the footer
 *   - Mark as Done toggles by hand, and /roadmap/ reflects progress (counts, nodes, CTA)
 *   - learning tracks (data/roadmaps.yaml): /roadmap/ shows 11 tracks in two groups (frontier 8, fundamentals 3),
 *     each card with id="<track-id>", a description, Lv.1-Lv.5 tags and nodes sorted by (difficulty, date); a
 *     post published <= 30 days ago shows NEW until the reader marks it done (clock pinned with page.clock);
 *     the retired "other posts" list is gone and a closing banner links to all posts and the topic graph;
 *     a post on a track shows the hero track pill linking to /roadmap/#<track-id>, and its perfect-score
 *     "next" card recommends the track's next stop
 *   - anonymous events go to POST /event (intercepted here; nothing reaches production)
 *   - v2 sign-in: with the API unreachable the sign-in UI hides itself and the roadmap CTA only shows a
 *     soft notice (local-only mode); with a mocked api.datasciocean.com (the Worker's real progress.js merge
 *     logic) the header login opens #dso-auth-modal, the Google / GitHub links carry a site-relative
 *     returnTo, the round-trip signs in, POST /api/progress/merge unions local + cloud progress into
 *     localStorage, Mark as Done / quiz results PUT /api/progress, the roadmap shows the synced state,
 *     and sign-out returns to anonymous
 *   - auth.js split (Phase 1): auth.js loads before learning.js and exposes window.dsoAuth (getState /
 *     openLoginModal / startOAuth / logout / setSyncStatus) + the 'dso:auth-change' event; an anonymous
 *     reader's first Mark as Done (site-wide 0 -> 1) opens the "first_done" congratulation variant of
 *     #dso-auth-modal once (localStorage['dso_login_nudge_seen']), with a newsletter opt-in box that is ticked on
 *     every open (provider links carry &newsletter=1 right away) and a "not now" button; unticking the box
 *     removes &newsletter=1 and re-ticking restores it; a second done post, a
 *     re-mark, or a signed-in reader never sees it again. --shots DIR saves the nudge screenshots.
 *   - v3 AI assistant: the "Ask AI" button never overlaps back-to-top / the TOC button; with the API down the
 *     drawer opens with a soft offline notice; with a mocked api.datasciocean.com (quota + SSE) the drawer
 *     (400px side panel on desktop, full-width bottom sheet on mobile) shows the free-trial weekly % bar, a quick
 *     question chip streams a Markdown + KaTeX answer (HTML and javascript: links neutralised), follow-ups
 *     send the history, 429 AUTH_REQUIRED shows the Google / GitHub card that opens #dso-auth-modal, and a
 *     used-up quota shows the card straight away
 *   - quizNext path (other/what-is-computer-architecture): next card after any score with quiz_next_click (value 0 / 1),
 *     missed questions in the local-only review list (saved, shown on return, shrinks, cleared), amber only,
 *     not done unless perfect; posts without quizNext keep the old completion block
 *   - 0 pageerror and 0 horizontal overflow everywhere
 *
 * Usage (after a build):  scripts/node.sh tests/check_learning_e2e.js --root public [--shots DIR]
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
const shotsIdx = args.indexOf('--shots');
const SHOTS_DIR = shotsIdx >= 0 ? path.resolve(args[shotsIdx + 1]) : '';
const pw = loadPlaywright();
if (!pw) { console.error('SKIPPED: playwright is not installed; learning features NOT checked.'); process.exit(2); }
if (!fs.existsSync(path.join(root, 'roadmap', 'index.html'))) { console.error(`FAIL: ${root}/roadmap/index.html not found; build first.`); process.exit(1); }

const MAIN_POST = 'paper-intro/mem0';
// mem0 sits on the agent-context-memory track; sorted by (difficulty, date) that track starts with
// langmem-intro, and the stop right after mem0 is memgpt.
const TRACK_ID = 'agent-context-memory';
const TRACK_FIRST = 'other/langmem-intro';
const TRACK_NEXT = 'paper-intro/memgpt';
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

async function newScenario(browser, base, { width, height, theme, reducedMotion, sso }) {
  const context = await browser.newContext({
    viewport: { width, height: height || 900 },
    colorScheme: theme,
    reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
  });
  await context.addInitScript((t) => {
    try { localStorage.setItem('dso-theme', t); localStorage.setItem('dso-muted', 'true'); } catch (e) {}
  }, theme);
  const events = [];
  const errors = [];
  const counterWrites = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const u = route.request().url();
    if (/workers\.dev\//.test(u)) {
      if (/\/(hit|like|metrics)\?/.test(u)) counterWrites.push(`${route.request().method()} ${new URL(u).pathname}`);
      if (/\/event\?/.test(u)) events.push(new URL(u).searchParams.get('event'));
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true,"hits":0,"likes":0}' });
    }
    if (sso && u.startsWith(API_ORIGIN + '/')) return sso.handle(route, base);
    return route.abort(); // includes api.datasciocean.com when no mock: the site must fall back to local-only
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, events, errors, counterWrites };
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
    star: !!b.querySelector('[data-done-star], .done-star'),
  })));
}

/* Record window.open / clipboard writes instead of opening tabs (spread buttons). */
async function stubSpread(page) {
  await page.evaluate(() => {
    window.__dsoOpened = [];
    window.__dsoCopied = [];
    window.open = (u, target, features) => { window.__dsoOpened.push([u, target, features]); return null; };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (txt) => { window.__dsoCopied.push(txt); return Promise.resolve(); } } });
  });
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
  const { context, page, events, errors, counterWrites } = await newScenario(browser, base, { width, theme });
  await page.goto(`${base}${prefix}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.waitForTimeout(700);

  // Local preview + automated browser: hits / hearts stay in localStorage and never reach the metrics Worker.
  const heart = page.locator('[data-heart-btn]').first();
  if (await heart.count() && await heart.isVisible()) {
    await heart.click();
    await page.waitForTimeout(800); // past the 600 ms like-flush debounce
  }
  expect(counterWrites.length === 0, tag, `no /hit, /like or /metrics request from 127.0.0.1 / webdriver (${counterWrites.join(', ')})`);

  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === theme, tag, `theme is not ${theme}`);
  await chatOfflineCheck(page, tag);
  const pill = await page.evaluate(() => {
    const a = document.querySelector('.article-hero-inner .article-track-bar .article-track-pill');
    const h1 = document.querySelector('.article-hero-inner .article-title');
    if (!a || !h1) return null;
    const r = a.getBoundingClientRect();
    return { href: a.getAttribute('href'), text: a.textContent.replace(/\s+/g, ' ').trim(), beforeTitle: !!(a.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING), fits: r.right <= window.innerWidth + 1, h: r.height, h1Size: parseFloat(getComputedStyle(h1).fontSize) };
  });
  expect(pill && pill.href === `${lang === 'en' ? '/en' : ''}/roadmap/#${TRACK_ID}`, tag, `hero track pill should link to the roadmap anchor (${JSON.stringify(pill)})`);
  expect(pill && pill.beforeTitle && pill.fits && /Lv\.3/.test(pill.text) && (lang === 'en' ? /Stop 3 of 10/ : /第 3 \/ 10 站/).test(pill.text), tag, `hero track pill should read "<track> · stop 3 / 10 · Lv.3" above the title and fit the viewport (${JSON.stringify(pill)})`);
  expect(pill && pill.h < pill.h1Size * 2.6, tag, `hero track pill should stay compact (height ${pill && pill.h}px)`);
  const nq = await page.locator('[data-quiz-q]').count();
  expect(nq >= 1 && nq <= 5, tag, `quiz should render 1-5 questions, found ${nq}`);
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
  expect(btns.length === 2 && btns.every((b) => b.pressed === 'true' && b.label === (lang === 'en' ? 'Completed' : '已精讀') && !b.star), tag, `both Mark-as-Done buttons should show Completed without the retired Quiz Aced star (${JSON.stringify(btns)})`);
  expect(await page.locator('[data-quiz-perfect]').isVisible(), tag, 'perfect-score panel not shown');
  await stubSpread(page);
  const quizUrl = await page.locator('#dso-quiz').getAttribute('data-url'); // the canonical permalink
  const pageUrl = `${base}${prefix}/${MAIN_POST}/`;
  for (const act of ['copy', 'threads', 'x']) {
    const btn = page.locator(`[data-quiz-action="${act}"]`);
    expect(await btn.isVisible() && (await btn.evaluate((b) => b.tagName)) === 'BUTTON', tag, `quiz "${act}" spread button should be a visible <button>`);
    await btn.click();
  }
  await page.waitForTimeout(80);
  const qs = await page.evaluate(() => ({ opened: window.__dsoOpened, copied: window.__dsoCopied, copiedState: document.querySelector('[data-quiz-action="copy"]').classList.contains('is-copied') }));
  expect(qs.copied.length === 1 && qs.copied[0].endsWith(' ' + quizUrl) && qs.copiedState, tag, `quiz copy should write "<score text> <url>" and show the copied state (${JSON.stringify(qs.copied)})`);
  expect(qs.opened.length === 2 && qs.opened.every((o) => o[1] === '_blank' && /noopener/.test(o[2] || '')), tag, `quiz Threads / X should window.open(_blank, noopener) (${JSON.stringify(qs.opened)})`);
  expect(qs.opened[0] && /^https:\/\/www\.threads\.net\/intent\/post\?text=.+/.test(qs.opened[0][0]) && decodeURIComponent(qs.opened[0][0]).endsWith(' ' + quizUrl), tag, `quiz Threads intent URL (${qs.opened[0] && qs.opened[0][0]})`);
  expect(qs.opened[1] && /^https:\/\/twitter\.com\/intent\/tweet\?text=.+&url=/.test(qs.opened[1][0]) && decodeURIComponent(qs.opened[1][0].split('&url=')[1]) === quizUrl, tag, `quiz X intent URL (${qs.opened[1] && qs.opened[1][0]})`);
  const nextHref = await page.locator('[data-quiz-next-link]').getAttribute('href');
  expect(await page.locator('[data-quiz-next]').isVisible() && nextHref && !nextHref.includes('/mem0/'), tag, `next-post recommendation missing or points to itself (${nextHref})`);
  expect(nextHref && nextHref.endsWith(`/${TRACK_NEXT}/`), tag, `perfect-score "next" should be the learning track's next stop ${TRACK_NEXT} (got ${nextHref})`);
  expect(await overflow(page) <= 1, tag, 'horizontal overflow on the graded quiz');
  const fx = await page.evaluate(() => document.documentElement.getAttribute('data-dso-celebration'));
  expect(['confetti', 'sparkle', 'bubbles', 'shimmer'].includes(fx), tag, `perfect score should pick one of the 4 celebrations (got ${fx})`);
  const card = await page.evaluate(() => {
    const q = (sel) => document.querySelector(sel);
    return {
      title: (q('[data-quiz-next-title]') || {}).textContent || '',
      retired: document.querySelectorAll('.quiz-result-eyebrow-row, .quiz-result-eyebrow, [data-quiz-eyebrow], .quiz-done-badge, [data-quiz-done-badge], .quiz-next-chip, [data-quiz-next-chip]').length,
      medal: (() => { const m = q('.quiz-medal'), t = q('.quiz-result-text'); if (!m || !t) return null; const a = m.getBoundingClientRect(), b = t.getBoundingClientRect(); return Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)); })(),
      thumb: !!q('[data-quiz-next-thumb] img'),
      min: (q('[data-quiz-next-min]') || {}).textContent || '',
    };
  });
  expect(card.title.length > 0 && card.retired === 0, tag, `perfect card should show the next-post title and none of the retired eyebrow / done badge / "has quiz" chip (${JSON.stringify(card)})`);
  expect(card.medal !== null && card.medal <= 4, tag, `medal and title block should be vertically centred (offset ${card.medal}px)`);
  expect(card.thumb, tag, 'next-post preview should show the sibling post cover');
  expect(/^(約 )?[1-9]\d* (分鐘閱讀|min read)$/.test(card.min.trim()), tag, `next-post preview should show a reading time of at least 1 minute (got "${card.min}")`);
  const thumbSrc = await page.locator('[data-quiz-next-thumb] img').getAttribute('src').catch(() => '');
  expect(!thumbSrc || !thumbSrc.includes('/mem0/'), tag, `next-post thumbnail must come from the next post, not this one (${thumbSrc})`);

  // Ending: desktop leaves heart / views to the sticky sidebar; mobile shows them in the footer like row.
  const likeRowVisible = await page.locator('.reaction-bar .reaction-like').isVisible();
  expect(likeRowVisible === (width < 1080), tag, `footer like row (heart + views) visibility should be ${width < 1080} (was ${likeRowVisible})`);
  expect(await page.locator('.reaction-bar .dso-spread-row').isVisible(), tag, 'footer spread row should always show');
  const leaks = await page.evaluate(() => Array.from(document.querySelectorAll('.article-quiz *, .reaction-bar *'))
    .filter((el) => /share|social/i.test(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '')
      || Array.from(el.attributes).some((a) => a.name.startsWith('data-') && /share|social/i.test(a.name))
      || /\/intent\//.test(el.getAttribute('href') || ''))
    .map((el) => el.outerHTML.slice(0, 80)));
  expect(leaks.length === 0, tag, `ad-block bait in the quiz card / article ending: ${JSON.stringify(leaks)}`);
  await page.evaluate(() => { window.__dsoOpened.length = 0; window.__dsoCopied.length = 0; });
  for (const act of ['copy', 'threads', 'x']) {
    const btn = page.locator(`.reaction-bar [data-end-action="${act}"]`);
    expect(await btn.isVisible() && (await btn.evaluate((b) => b.tagName)) === 'BUTTON', tag, `footer "${act}" spread button should be a visible <button>`);
    await btn.click();
  }
  await page.waitForTimeout(80);
  const fs2 = await page.evaluate(() => ({ opened: window.__dsoOpened, copied: window.__dsoCopied, copiedState: document.querySelector('.reaction-bar [data-end-action="copy"]').classList.contains('is-copied') }));
  const canon = await page.evaluate(() => document.querySelector('[data-end-spread]').getAttribute('data-end-url'));
  expect(fs2.copied.length === 1 && fs2.copied[0] === pageUrl && fs2.copiedState, tag, `footer copy should write the page URL and show the copied state (${JSON.stringify(fs2.copied)})`);
  expect(/^https?:\/\/[^/]+\/(en\/)?paper-intro\/mem0\/$/.test(canon || '') && (lang === 'en') === /\/en\//.test(canon), tag, `footer spread URL should be the post permalink (${canon})`);
  expect(fs2.opened.length === 2 && fs2.opened.every((o) => o[1] === '_blank' && /noopener/.test(o[2] || '')), tag, `footer Threads / X should window.open(_blank, noopener) (${JSON.stringify(fs2.opened)})`);
  expect(fs2.opened[0] && /^https:\/\/www\.threads\.net\/intent\/post\?text=.+/.test(fs2.opened[0][0]) && decodeURIComponent(fs2.opened[0][0]).endsWith(' ' + canon), tag, `footer Threads intent URL (${fs2.opened[0] && fs2.opened[0][0]})`);
  expect(fs2.opened[1] && /^https:\/\/twitter\.com\/intent\/tweet\?text=.+&url=/.test(fs2.opened[1][0]) && decodeURIComponent(fs2.opened[1][0].split('&url=')[1]) === canon, tag, `footer X intent URL (${fs2.opened[1] && fs2.opened[1][0]})`);
  const rm = await page.evaluate(() => {
    const a = document.querySelector('.done-checkpoint .done-roadmap-link');
    return a ? { href: a.getAttribute('href'), nested: !!a.closest('button') } : null;
  });
  expect(rm && /\/roadmap\/$/.test(rm.href) && (lang === 'en') === rm.href.startsWith('/en/') && !rm.nested, tag, `checkpoint "View roadmap" link missing, nested in the button, or wrong language (${JSON.stringify(rm)})`);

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
  const r = await page.evaluate(([key, trackId]) => {
    const q = (s) => document.querySelector(s);
    const track = q(`[data-rm-track="${trackId}"]`);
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
      allKeys: (JSON.parse((q('[data-rm-all-keys]') || {}).textContent || '[]') || []).length,
      groups: Array.from(document.querySelectorAll('[data-rm-group]')).map((g) => [g.dataset.rmGroup, g.querySelectorAll('[data-rm-track]').length, (g.querySelector('.rm-group-desc') || {}).textContent || '']),
      cards: Array.from(document.querySelectorAll('[data-rm-track]')).map((t) => {
        const nodes = Array.from(t.querySelectorAll('.rm-node'));
        const sorted = nodes.every((n, i) => {
          if (!i) return true;
          const a = nodes[i - 1];
          const da = +a.dataset.difficulty, db = +n.dataset.difficulty;
          return da < db || (da === db && a.dataset.published <= n.dataset.published);
        });
        return {
          id: t.id, track: t.dataset.rmTrack, desc: ((t.querySelector('.rm-track-desc') || {}).textContent || '').trim().length,
          n: nodes.length, sorted,
          lv: nodes.every((n) => (n.querySelector('.rm-lv') || {}).textContent === `Lv.${n.dataset.difficulty}` && /^[1-5]$/.test(n.dataset.difficulty)),
          dates: nodes.every((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.dataset.published || '')),
          scrollMargin: parseFloat(getComputedStyle(t).scrollMarginTop) || 0,
        };
      }),
      others: document.querySelectorAll('[data-rm-others], .rm-others, details.rm-others').length,
      explore: Array.from(document.querySelectorAll('[data-rm-explore] a')).map((a) => a.getAttribute('href')),
      exploreText: ((q('[data-rm-explore] .rm-explore-text') || {}).textContent || '').trim().length,
    };
  }, [MAIN_POST, TRACK_ID]);
  expect(r.hydrated, rtag, 'roadmap was not hydrated by learning.js');
  expect(r.tracks === 11, rtag, `expected 11 learning tracks, found ${r.tracks}`);
  expect(JSON.stringify(r.groups.map((g) => [g[0], g[1]])) === JSON.stringify([['frontier', 8], ['fundamentals', 3]]) && r.groups.every((g) => g[2].trim().length > 0), rtag, `tracks should sit in two described groups, frontier 8 + fundamentals 3 (${JSON.stringify(r.groups)})`);
  const badCards = r.cards.filter((c) => c.id !== c.track || !c.desc || c.n < 5 || c.n > 10 || !c.sorted || !c.lv || !c.dates || c.scrollMargin < 40);
  expect(badCards.length === 0, rtag, `every track card needs id=<track-id>, a description, 5-10 nodes sorted by (difficulty, date), Lv tags, data-published and a scroll-margin-top (${JSON.stringify(badCards)})`);
  expect(r.others === 0, rtag, 'the retired "other posts" list must not come back');
  const pfx = prefix || '';
  expect(r.explore.length === 2 && r.explore[0] === `${pfx}/posts/` && r.explore[1] === `${pfx}/tags/` && r.exploreText > 10, rtag, `closing banner should link to all posts and the topic graph (${JSON.stringify(r.explore)})`);
  expect(r.done === 1 && r.aced === 1, rtag, `overview should show 1 done / 1 aced (got ${r.done} / ${r.aced})`);
  expect(r.total > 50 && r.allKeys === r.total, rtag, `overall progress should count every published post (${r.allKeys} of ${r.total})`);
  expect(r.nodeDone && r.nodeAced, rtag, 'mem0 node is not shown as done + aced');
  expect(/^1 \/ \d+$/.test(r.trackCount), rtag, `${TRACK_ID} track count should be 1 / N (got "${r.trackCount}")`);
  expect(r.nextNode === TRACK_FIRST && r.ctaHref && r.ctaHref.includes(`/${TRACK_FIRST}/`), rtag, `"continue" should point to ${TRACK_FIRST} (got ${r.ctaHref}, next ${r.nextNode})`);
  expect(await overflow(page) <= 1, rtag, 'horizontal overflow');

  // API unreachable (aborted in this scenario): sign-in UI hidden, CTA shows a soft local-only notice.
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-dso-auth')) === 'offline', rtag, 'unreachable API should switch to local-only (offline) mode');
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('[data-auth-slot]')).every((el) => el.hidden)), rtag, 'header / drawer sign-in should hide itself when the API is unreachable');
  await page.locator('[data-login-cta="roadmap"]').click();
  await page.waitForTimeout(200);
  expect(await page.locator('[data-rm-sync-toast]').isVisible(), rtag, 'login CTA should show the "sign-in unavailable" notice when the API is down');
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), rtag, 'sign-in modal must not open when the API is down');

  // Un-marking on the post page must flow back to the roadmap.
  await page.goto(`${base}${prefix}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.locator('.done-btn-bar').click();
  await page.goto(`${base}${prefix}/roadmap/`, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => parseInt(document.querySelector('[data-rm-done-count]').textContent, 10));
  expect(after === 0, rtag, `done count should drop to 0 after un-marking (got ${after})`);
  expect(await page.locator('.rm-node-quiz').count() === 0, rtag, 'roadmap nodes must not show the retired "has quiz" tag');

  // Post cards (home): no progress chips at all ("has quiz" and "✓ Done" are both retired), even for a done post.
  const htag = `${tag} home cards`;
  await page.goto(`${base}${prefix}/`, { waitUntil: 'load' });
  const firstKey = await page.locator('.post-card[data-post-key]').first().getAttribute('data-post-key');
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem('dso-learning-v1') || '{}');
    s.v = 1;
    s.posts = s.posts || {};
    s.posts[k] = { done: true, doneAt: Date.now(), quiz: { best: 3, total: 3, perfect: true, attempts: 1 } };
    localStorage.setItem('dso-learning-v1', JSON.stringify(s));
  }, firstKey);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(200);
  const chips = await page.locator('.post-card-chip, .chip-done, .chip-quiz, [data-card-done]').count();
  expect(chips === 0, htag, `home post cards must not show done / quiz chips (found ${chips})`);
  expect(await overflow(page) <= 1, htag, 'horizontal overflow');
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem('dso-learning-v1') || '{}');
    if (s.posts) delete s.posts[k];
    localStorage.setItem('dso-learning-v1', JSON.stringify(s));
  }, firstKey);
}

/* NEW tag on /roadmap/: shown while a post is <= 30 days old and unread, hidden once marked done or older.
   The clock is pinned so the check does not depend on today's date. */
async function newTagScenario(browser, base, lang) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} /roadmap/ NEW`;
  const { context, page, errors } = await newScenario(browser, base, { width: 1440, theme: 'light' });
  const pub = await (async () => {
    await page.goto(`${base}${prefix}/roadmap/`, { waitUntil: 'load' });
    return page.locator(`[data-rm-track="${TRACK_ID}"] .rm-node[data-post-key="${TRACK_NEXT}"]`).getAttribute('data-published');
  })();
  const day = 24 * 3600 * 1000;
  const t0 = Date.parse(`${pub}T00:00:00`);
  const nodeNew = (k) => page.locator(`[data-rm-track="${TRACK_ID}"] .rm-node[data-post-key="${k}"] [data-rm-new]`);
  const visibleNew = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-rm-new]')).filter((el) => !el.hidden).map((el) => el.closest('.rm-node').dataset.published));

  await page.clock.setFixedTime(new Date(t0 + 5 * day));
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(200);
  expect(await nodeNew(TRACK_NEXT).isVisible(), tag, `${TRACK_NEXT} (published ${pub}) should show NEW 5 days later`);
  const fresh = await visibleNew();
  expect(fresh.length > 0 && fresh.every((d) => { const age = t0 + 5 * day - Date.parse(`${d}T00:00:00`); return age <= 30 * day && age >= -30 * day; }), tag, `NEW only on posts <= 30 days old (${JSON.stringify(fresh)})`);

  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem('dso-learning-v1') || '{}');
    s.v = 1;
    s.posts = s.posts || {};
    s.posts[k] = { done: true, doneAt: new Date().toISOString() };
    localStorage.setItem('dso-learning-v1', JSON.stringify(s));
  }, TRACK_NEXT);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(200);
  expect(await nodeNew(TRACK_NEXT).isHidden(), tag, 'NEW should hide as soon as the reader marks the post done');

  await page.evaluate(() => localStorage.removeItem('dso-learning-v1'));
  await page.clock.setFixedTime(new Date(t0 + 31 * day));
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(200);
  expect(await nodeNew(TRACK_NEXT).isHidden(), tag, 'NEW should hide once the post is more than 30 days old');
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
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
        mock.lastNewsletter = u.searchParams.get('newsletter');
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
  const REMOTE_ONLY = TRACK_FIRST;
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

  // Anonymous Mark as Done stays local: no PUT. It is this reader's first done post -> the one-time nudge.
  await page.locator('.done-btn-bar').scrollIntoViewIfNeeded();
  await page.locator('.done-btn-bar').click();
  await page.waitForTimeout(900);
  expect(((await store(page, MAIN_POST)) || {}).done, tag, 'anonymous Mark as Done saved locally');
  expect(!sso.calls.some((c) => c.path.startsWith('/api/')), tag, 'anonymous readers must not call /api/progress');
  expect(await page.evaluate(() => document.getElementById('dso-auth-modal').open && document.getElementById('dso-auth-modal').getAttribute('data-source') === 'first_done'), tag, 'first anonymous done opens the first_done nudge');
  await page.locator('#dso-auth-modal [data-auth-dismiss]').click();
  await page.waitForTimeout(150);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, '"not now" closes the nudge');

  // Header button opens the modal with Google / GitHub links carrying a site-relative returnTo.
  await openDrawer();
  await loginBtn.click();
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.getElementById('dso-auth-modal').open), tag, 'sign-in modal did not open');
  const rt = encodeURIComponent(`${prefix}/${MAIN_POST}/`);
  const hrefs = await page.locator('#dso-auth-modal [data-auth-provider]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs.length === 2 && hrefs[0] === `${API_ORIGIN}/auth/google?returnTo=${rt}&newsletter=1` && hrefs[1] === `${API_ORIGIN}/auth/github?returnTo=${rt}&newsletter=1`, tag, `provider links (${hrefs.join(' , ')})`);
  expect(await page.evaluate(() => document.getElementById('dso-auth-modal').getAttribute('data-variant')) === 'default', tag, 'header login uses the default copy');
  expect(await page.locator('#dso-auth-modal [data-auth-dismiss]').isHidden() && await page.locator('#dso-auth-modal .auth-modal-title [data-auth-variant="first_done"]').isHidden(), tag, 'default copy hides the nudge title / "not now" button');
  expect(await page.locator('#dso-auth-modal [data-auth-newsletter]').isChecked(), tag, 'newsletter box ticked by default');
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
  // The box is re-ticked on every open; untick it so this round-trip covers the no-newsletter path.
  expect(await page.locator('#dso-auth-modal [data-auth-newsletter]').isChecked(), tag, 'newsletter box re-ticked on reopen');
  await page.locator('#dso-auth-modal [data-auth-newsletter]').uncheck();
  await Promise.all([
    page.waitForURL(postUrl, { timeout: 8000 }),
    page.locator('#dso-auth-modal [data-auth-provider="google"]').click(),
  ]);
  expect(sso.lastReturnTo === `${prefix}/${MAIN_POST}/`, tag, `returnTo sent to the Worker (${sso.lastReturnTo})`);
  expect(sso.lastNewsletter === null, tag, `unticked box sends no newsletter param (${sso.lastNewsletter})`);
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
  await page.locator('.done-btn-bar').click();
  await page.waitForTimeout(700);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 'the nudge never comes back after it was shown once');

  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
  console.log(`ok   ${tag}`);
}

/* ------------------------------------------------------------------ Phase 1: auth.js + first-done nudge */
const NUDGE_KEY = 'dso_login_nudge_seen';
const SECOND_POST = TRACK_NEXT;

async function modalState(page) {
  return page.evaluate(() => {
    const m = document.getElementById('dso-auth-modal');
    const vis = (sel) => { const el = m.querySelector(sel); return !!el && !el.hidden && el.getClientRects().length > 0; };
    const box = m.querySelector('[data-auth-newsletter]');
    return {
      open: m.open,
      source: m.getAttribute('data-source'),
      variant: m.getAttribute('data-variant'),
      nudgeTitle: vis('.auth-modal-title [data-auth-variant="first_done"]'),
      nudgeIcon: vis('.auth-modal-icon [data-auth-variant="first_done"]'),
      defaultIcon: vis('.auth-modal-icon [data-auth-variant="default"]'),
      defaultTitle: vis('.auth-modal-title [data-auth-variant="default"]'),
      dismiss: vis('[data-auth-dismiss]'),
      optInVisible: !!box && box.getClientRects().length > 0,
      optInChecked: !!box && box.checked,
      hrefs: Array.from(m.querySelectorAll('[data-auth-provider]')).map((a) => a.getAttribute('href')),
      title: m.querySelector('.auth-modal-title').innerText.trim(),
    };
  });
}

async function nudgeScenario(browser, base, progressLib, lang, width, theme, shot) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} ${width}px ${theme} first-done nudge`;
  const sso = createSsoMock(progressLib, {});
  const { context, page, errors, events } = await newScenario(browser, base, { width, height: width < 820 ? 844 : 900, theme, sso });
  await page.addInitScript(() => {
    window.__authEvents = [];
    window.addEventListener('dso:auth-change', (e) => window.__authEvents.push(e.detail));
  });
  const postUrl = `${base}${prefix}/${MAIN_POST}/`;
  await page.goto(postUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'anonymous', null, { timeout: 5000 }).catch(() => {});

  // auth.js is its own file, loaded before learning.js, with the documented API.
  const scripts = await page.evaluate(() => Array.from(document.querySelectorAll('script[src]')).map((s) => s.getAttribute('src')));
  const iAuth = scripts.findIndex((s) => /\/js\/auth(\.min)?\.[0-9a-f]+\.js$/.test(s));
  const iLearn = scripts.findIndex((s) => /\/js\/learning(\.min)?\.[0-9a-f]+\.js$/.test(s));
  expect(iAuth >= 0 && iLearn > iAuth, tag, `auth.js loads before learning.js (${scripts.join(' , ')})`);
  const api = await page.evaluate(() => ['getState', 'openLoginModal', 'startOAuth', 'logout', 'setSyncStatus'].filter((k) => typeof (window.dsoAuth || {})[k] !== 'function'));
  expect(api.length === 0, tag, `window.dsoAuth API complete (missing: ${api.join(',')})`);
  const st = await page.evaluate(() => window.dsoAuth.getState());
  expect(st.state === 'anonymous' && st.user === null, tag, `getState() anonymous (${JSON.stringify(st)})`);
  const evs = await page.evaluate(() => window.__authEvents.map((d) => `${d.previousState}->${d.state}`));
  expect(evs.includes('unknown->anonymous'), tag, `dso:auth-change fired after /auth/me (${evs.join(',')})`);
  expect(await page.evaluate((k) => localStorage.getItem(k), NUDGE_KEY) === null, tag, 'nudge flag absent on a fresh browser');

  // First done (0 -> 1): the congratulation variant opens ~350ms later, once.
  const bar = page.locator('.done-btn-bar');
  await bar.scrollIntoViewIfNeeded();
  await bar.click();
  expect(await page.evaluate((k) => localStorage.getItem(k), NUDGE_KEY) === '1', tag, 'nudge flag written right away');
  await page.waitForTimeout(120);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 'nudge waits ~350ms before opening');
  await page.waitForTimeout(600);
  let m = await modalState(page);
  expect(m.open && m.source === 'first_done' && m.variant === 'first_done', tag, `first_done nudge opened (${JSON.stringify({ open: m.open, source: m.source })})`);
  expect(m.nudgeTitle && !m.defaultTitle && m.dismiss && m.nudgeIcon && !m.defaultIcon, tag, `nudge shows the congratulation copy, badge and a "not now" button (${JSON.stringify({ icon: m.nudgeIcon, defIcon: m.defaultIcon })})`);
  expect(m.title.includes(lang === 'en' ? 'first deep read' : '第一篇精讀'), tag, `nudge title (${m.title})`);
  expect(m.optInVisible && m.optInChecked, tag, 'newsletter opt-in shown and ticked by default');
  const rt = encodeURIComponent(`${prefix}/${MAIN_POST}/`);
  expect(m.hrefs[0] === `${API_ORIGIN}/auth/google?returnTo=${rt}&newsletter=1` && m.hrefs[1] === `${API_ORIGIN}/auth/github?returnTo=${rt}&newsletter=1`, tag, `default-ticked links carry &newsletter=1 on open (${m.hrefs.join(' , ')})`);
  const box = await page.locator('#dso-auth-modal').boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= (width < 820 ? 844 : 900) + 1, tag, `nudge fits the viewport (${JSON.stringify(box)})`);
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the nudge open');
  expect(events.includes('login_cta_click'), tag, 'nudge open is counted as login_cta_click');
  if (shot) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: shot });
  }

  // Unticking the box removes &newsletter=1; re-ticking restores it.
  await page.locator('#dso-auth-modal [data-auth-newsletter]').uncheck();
  m = await modalState(page);
  expect(!m.optInChecked && m.hrefs.every((h) => !/newsletter/.test(h)), tag, `unticking removes the newsletter param (${m.hrefs.join(' , ')})`);
  await page.locator('#dso-auth-modal [data-auth-newsletter]').check();
  m = await modalState(page);
  expect(m.optInChecked && m.hrefs.every((h) => h.endsWith('&newsletter=1')), tag, `re-ticking restores &newsletter=1 (${m.hrefs.join(' , ')})`);
  // Leave it unticked: the next open must re-tick it regardless.
  await page.locator('#dso-auth-modal [data-auth-newsletter]').uncheck();

  // "Not now" closes it; un-mark + re-mark (0 -> 1 again) never re-opens it.
  await page.locator('#dso-auth-modal [data-auth-dismiss]').click();
  await page.waitForTimeout(150);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, '"not now" closes the nudge');
  await bar.click();
  await page.waitForTimeout(150);
  await bar.click();
  await page.waitForTimeout(700);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 're-marking the same post does not nudge again');

  // Second post: no nudge.
  await page.goto(`${base}${prefix}/${SECOND_POST}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'anonymous', null, { timeout: 5000 }).catch(() => {});
  await page.locator('.done-btn-bar').scrollIntoViewIfNeeded();
  await page.locator('.done-btn-bar').click();
  await page.waitForTimeout(800);
  expect(((await store(page, SECOND_POST)) || {}).done, tag, 'second post marked done');
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 'second done post: no nudge');

  // Header / drawer login: default copy, box ticked again (even after it was unticked); left ticked it sends newsletter=1 through the round-trip.
  await page.evaluate(() => window.dsoAuth.openLoginModal({ source: 'header' }));
  await page.waitForTimeout(150);
  m = await modalState(page);
  expect(m.open && m.variant === 'default' && m.defaultTitle && !m.nudgeTitle && !m.dismiss && m.defaultIcon && !m.nudgeIcon && m.optInChecked, tag, 'openLoginModal({ source: "header" }) shows the default copy, ticked');
  expect(m.hrefs.every((h) => h.endsWith('&newsletter=1')), tag, `reopened links carry &newsletter=1 (${m.hrefs.join(' , ')})`);
  const secondUrl = `${base}${prefix}/${SECOND_POST}/`;
  await Promise.all([
    page.waitForURL(secondUrl, { timeout: 8000 }),
    page.locator('#dso-auth-modal [data-auth-provider="github"]').click(),
  ]);
  expect(sso.lastNewsletter === '1' && sso.lastReturnTo === `${prefix}/${SECOND_POST}/`, tag, `ticked box sends newsletter=1 (${sso.lastNewsletter}, ${sso.lastReturnTo})`);
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-sync') === 'synced', null, { timeout: 8000 }).catch(() => {});
  const signed = await page.evaluate(() => window.dsoAuth.getState());
  expect(signed.state === 'signed-in' && signed.user && signed.user.name === 'Ada Lovelace' && !('email' in signed.user), tag, `signed in via dsoAuth.getState() (${JSON.stringify(signed)})`);
  expect(sso.calls.filter((c) => c.path === '/api/progress/merge').length === 1 && sso.remote.has(MAIN_POST) && sso.remote.has(SECOND_POST), tag, 'merge still uploads the local progress after the split');
  // setSyncStatus drives the account UI.
  await page.evaluate(() => window.dsoAuth.setSyncStatus('error'));
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-dso-sync')) === 'error', tag, 'setSyncStatus("error") is reflected on <html data-dso-sync>');
  await page.evaluate(() => window.dsoAuth.setSyncStatus('synced', '2026-12-08T10:00:00Z'));
  expect(await page.evaluate(() => window.dsoAuth.getState().lastSyncedAt) === '2026-12-08T10:00:00.000Z', tag, 'setSyncStatus("synced", time) stores the time');
  // dsoAuth.logout() returns to anonymous.
  await page.evaluate(() => window.dsoAuth.logout());
  await page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'anonymous', null, { timeout: 5000 }).catch(() => {});
  expect(sso.calls.some((c) => c.method === 'POST' && c.path === '/auth/logout') && (await page.evaluate(() => window.dsoAuth.getState().state)) === 'anonymous', tag, 'dsoAuth.logout() signs out');

  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();

  // A reader who is already signed in (fresh browser, no nudge flag) never sees the nudge.
  const sso2 = createSsoMock(progressLib, {});
  sso2.authed = true;
  const s2 = await newScenario(browser, base, { width, theme, sso: sso2 });
  await s2.page.goto(postUrl, { waitUntil: 'load' });
  await s2.page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'signed-in', null, { timeout: 5000 }).catch(() => {});
  await s2.page.locator('.done-btn-bar').scrollIntoViewIfNeeded();
  await s2.page.locator('.done-btn-bar').click();
  await s2.page.waitForTimeout(900);
  expect(!(await s2.page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 'signed-in reader: no nudge');
  expect(await s2.page.evaluate((k) => localStorage.getItem(k), NUDGE_KEY) === null, tag, 'signed-in reader: nudge flag untouched');
  expect(sso2.calls.some((c) => c.method === 'PUT' && c.path === '/api/progress'), tag, 'signed-in done still PUTs /api/progress');
  expect(s2.errors.length === 0, tag, `pageerror: ${s2.errors.join(' | ')}`);
  await s2.context.close();

  // API unreachable (offline): no nudge either, and the flag is not burnt.
  const s3 = await newScenario(browser, base, { width, theme });
  await s3.page.goto(postUrl, { waitUntil: 'load' });
  await s3.page.waitForFunction(() => document.documentElement.getAttribute('data-dso-auth') === 'offline', null, { timeout: 8000 }).catch(() => {});
  await s3.page.locator('.done-btn-bar').scrollIntoViewIfNeeded();
  await s3.page.locator('.done-btn-bar').click();
  await s3.page.waitForTimeout(800);
  expect(!(await s3.page.evaluate(() => document.getElementById('dso-auth-modal').open)) && (await s3.page.evaluate((k) => localStorage.getItem(k), NUDGE_KEY)) === null, tag, 'offline: no nudge, flag kept for later');
  expect(s3.errors.length === 0, tag, `pageerror: ${s3.errors.join(' | ')}`);
  await s3.context.close();
  console.log(`ok   ${tag}${shot ? ` (screenshot ${shot})` : ''}`);
}

/* ------------------------------------------------------------------ v3 AI assistant */
function rectsOverlap(a, b) {
  return a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/* Floating buttons that are currently shown (visible class / not faded out). */
async function fabRects(page) {
  return page.evaluate(() => {
    const out = {};
    for (const [k, sel] of [['chat', '#dso-chat-fab'], ['top', '#dso-back-to-top'], ['toc', '#dso-toc-fab']]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.5) continue;
      const r = el.getBoundingClientRect();
      out[k] = { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    return out;
  });
}

async function chatOfflineCheck(page, tag) {
  const ctag = `${tag} chat-offline`;
  expect(await page.locator('#dso-chat-fab').isVisible(), ctag, '"Ask AI" button should be visible on a post');
  await page.locator('#dso-chat-fab').click();
  await page.waitForFunction(() => document.getElementById('dso-chat').getAttribute('data-state') === 'offline', null, { timeout: 9000 }).catch(() => {});
  expect(await page.locator('#dso-chat').getAttribute('data-state') === 'offline', ctag, 'unreachable API should put the drawer in the offline state');
  expect(await page.locator('#dso-chat [data-chat-notice]').isVisible(), ctag, 'offline notice should be shown');
  expect(await page.locator('#dso-chat [data-chat-input]').isDisabled(), ctag, 'input disabled while offline');
  expect(await overflow(page) <= 1, ctag, 'horizontal overflow with the drawer open');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  expect(!(await page.locator('#dso-chat').evaluate((el) => el.classList.contains('is-open'))), ctag, 'Escape should close the drawer');
}

/* Mock of the v4.1 Worker on api.datasciocean.com: anonymous reader, weekly budget as percent_remaining + SSE answers. */
function createChatMock(startUsed = 0) {
  const mock = {
    used: startUsed,
    limit: 2,
    forceAuthRequired: false,
    posts: [],
    percent() { return Math.max(0, Math.round((100 * (mock.limit - mock.used)) / mock.limit)); },
    async handle(route, base) {
      const req = route.request();
      const u = new URL(req.url());
      const origin = req.headers()['origin'] || base;
      const cors = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        Vary: 'Origin',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (data, status = 200) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      if (u.pathname === '/auth/me') return json({ authenticated: false, user: null });
      if (u.pathname === '/api/chat/quota') {
        return json({ authenticated: false, tier: 'anon', percent_remaining: mock.percent(), reset_at: '2026-12-14T00:00:00.000Z', limited: mock.used >= mock.limit ? 'weekly' : null, enabled: true });
      }
      if (u.pathname === '/api/chat' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        mock.posts.push(body);
        if (mock.forceAuthRequired || mock.used >= mock.limit) return json({ error: 'weekly budget used up', code: 'AUTH_REQUIRED', percent_remaining: 0, reset_at: '2026-12-14T00:00:00.000Z', limited: 'weekly' }, 429);
        mock.used += 1;
        const chunks = [
          '**直覺**：Mem0 把對話濃縮成事實，',
          '例如 \\(f(x) = x^2\\)。\n\n- 第一點\n- 第二點\n\n',
          '<img src=x onerror="window.__dsoXss=1"> [壞連結](javascript:alert(1)) ',
          '延伸閱讀：[Context Engineering](https://datasciocean.com/ai-concept/context-engineering/)',
        ];
        const sse = [`event: meta\ndata: ${JSON.stringify({ authenticated: false, tier: 'anon', percent_remaining: mock.percent() })}\n\n`]
          .concat(chunks.map((t) => `event: delta\ndata: ${JSON.stringify({ t })}\n\n`))
          .concat(['event: done\ndata: {}\n\n'])
          .join('');
        return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream; charset=utf-8' }, body: sse });
      }
      return json({ error: 'not found' }, 404);
    },
  };
  return mock;
}

async function chatScenario(browser, base, lang, width, theme) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} ${width}px ${theme} AI chat`;
  const mock = createChatMock(0);
  const { context, page, errors } = await newScenario(browser, base, { width, theme, sso: mock });
  await page.goto(`${base}${prefix}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.waitForTimeout(400);

  // Floating buttons: all shown after scrolling, never overlapping.
  await page.evaluate(() => window.scrollTo(0, 1800));
  await page.waitForTimeout(500);
  const fabs = await fabRects(page);
  expect(!!fabs.chat && !!fabs.top, tag, `chat + back-to-top buttons should both be shown (${JSON.stringify(fabs)})`);
  if (width < 1080) expect(!!fabs.toc, tag, 'TOC button shown below 1080px');
  expect(!rectsOverlap(fabs.chat, fabs.top) && !rectsOverlap(fabs.chat, fabs.toc), tag, `"Ask AI" overlaps another floating button (${JSON.stringify(fabs)})`);
  expect(fabs.chat && fabs.chat.x >= 0 && fabs.chat.x + fabs.chat.width <= width, tag, 'chat button inside the viewport');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the chat button');

  // Open: side drawer (desktop) or bottom sheet (mobile), free-trial budget 100% (percent only, no counts).
  await page.locator('#dso-chat-fab').click();
  await page.waitForFunction(() => document.getElementById('dso-chat').getAttribute('data-state') === 'ready', null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(350);
  const box = await page.locator('#dso-chat').boundingBox();
  if (width >= 768) {
    expect(box && Math.round(box.width) === 400 && Math.abs(box.x + box.width - width) <= 1 && box.y <= 1 && box.height >= 899, tag, `desktop drawer should be a 400px right panel (${JSON.stringify(box)})`);
  } else {
    expect(box && box.x <= 0.5 && Math.abs(box.width - width) <= 1 && Math.abs(box.y + box.height - 900) <= 1, tag, `mobile drawer should be a full-width bottom sheet (${JSON.stringify(box)})`);
    expect(await page.locator('.chat-backdrop').isVisible(), tag, 'bottom sheet backdrop');
  }
  expect(await page.locator('#dso-chat-fab').evaluate((el) => getComputedStyle(el).opacity === '0'), tag, 'chat button hides while the drawer is open');
  const quota1 = (await page.locator('#dso-chat [data-chat-quota]').textContent()).trim();
  expect(quota1.includes('100%') && !/\d+\/\d+/.test(quota1) && (await page.locator('#dso-chat [data-chat-quota]').getAttribute('data-state')) === 'anon', tag, `free-trial quota label (${quota1})`);
  expect(await page.locator('#dso-chat [data-chat-chip]').count() === 3, tag, '3 quick-question chips');
  expect(await page.locator('#dso-chat [data-chat-login]').isHidden(), tag, 'no login card while the trial lasts');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the drawer open');

  // Quick question -> streamed Markdown answer with KaTeX, sanitised.
  const chip = page.locator('#dso-chat [data-chat-chip]').first();
  const chipText = (await chip.textContent()).trim();
  await chip.click();
  await page.waitForFunction(() => {
    const b = document.querySelectorAll('#dso-chat .chat-msg.is-assistant .chat-bubble');
    const last = b[b.length - 1];
    return last && !last.classList.contains('is-streaming') && last.querySelector('a');
  }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => !!document.querySelector('#dso-chat .chat-bubble .katex'), null, { timeout: 6000 }).catch(() => {});
  const ans = await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('#dso-chat .chat-msg.is-assistant .chat-bubble')).pop();
    return {
      strong: !!b.querySelector('strong'),
      items: b.querySelectorAll('li').length,
      katex: !!b.querySelector('.katex'),
      img: !!b.querySelector('img'),
      links: Array.from(b.querySelectorAll('a')).map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })),
      text: b.textContent,
      xss: window.__dsoXss === 1,
      userBubble: (Array.from(document.querySelectorAll('#dso-chat .chat-msg.is-user .chat-bubble')).pop() || {}).textContent,
    };
  });
  expect(ans.userBubble === chipText, tag, 'the chip question is shown as the reader bubble');
  expect(ans.strong && ans.items === 2, tag, `Markdown bold + list rendered (${JSON.stringify(ans)})`);
  expect(ans.katex, tag, 'inline \\( \\) math rendered with KaTeX');
  expect(!ans.img && !ans.xss && ans.text.includes('<img'), tag, 'raw HTML from the model is shown as text, never executed');
  expect(ans.links.length === 1 && ans.links[0].href === 'https://datasciocean.com/ai-concept/context-engineering/', tag, `only the safe link survives (${JSON.stringify(ans.links)})`);
  expect(ans.text.includes('壞連結') && !ans.links.some((l) => /javascript/i.test(l.href || '')), tag, 'javascript: link neutralised to plain text');
  const post1 = mock.posts[0] || {};
  expect(post1.slug === MAIN_POST && post1.lang === lang && post1.messages.length === 1 && post1.messages[0].content === chipText, tag, `POST /api/chat body (${JSON.stringify(post1).slice(0, 200)})`);
  expect(Array.isArray(post1.related) && post1.related.length >= 1 && post1.related.every((r) => r.url.startsWith(`${prefix}/`)), tag, 'same-cluster related posts sent with the question');
  expect((await page.locator('#dso-chat [data-chat-quota]').textContent()).includes('50%'), tag, 'quota label updated from the SSE meta event (50%)');
  expect(await page.locator('#dso-chat [data-chat-suggest]').isHidden(), tag, 'chips hide after the first question');

  // 600-character limit: the textarea stops typing at 600, and the script refuses anything longer.
  const inputEl = page.locator('#dso-chat [data-chat-input]');
  await inputEl.fill('x'.repeat(650));
  expect((await inputEl.inputValue()).length === 600 && (await page.locator('#dso-chat [data-chat-count]').textContent()).trim() === '600/600', tag, 'textarea capped at 600 characters');
  await inputEl.evaluate((el) => { el.value = 'x'.repeat(601); el.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(await page.locator('#dso-chat [data-chat-send]').isDisabled(), tag, 'send disabled over 600 characters');

  // Follow-up typed by hand: history is sent; the server answers 429 AUTH_REQUIRED -> login card.
  mock.forceAuthRequired = true;
  await inputEl.fill(lang === 'en' ? 'And how does it delete memories?' : '那它怎麼刪除記憶？');
  await inputEl.press('Enter');
  await page.waitForFunction(() => !document.querySelector('#dso-chat [data-chat-login]').hidden, null, { timeout: 6000 }).catch(() => {});
  const post2 = mock.posts[1] || {};
  expect(post2.messages && post2.messages.length === 3 && post2.messages[1].role === 'assistant', tag, `follow-up sends the previous round (${post2.messages && post2.messages.length})`);
  expect(await page.locator('#dso-chat [data-chat-login]').isVisible(), tag, 'AUTH_REQUIRED shows the sign-in card');
  expect(await page.locator('#dso-chat .chat-msg.is-error').count() === 1, tag, 'soft notice bubble for AUTH_REQUIRED');
  expect(await inputEl.isDisabled(), tag, 'input disabled once the trial is used up');
  expect((await page.locator('#dso-chat [data-chat-quota]').textContent()).includes('0%'), tag, 'quota label shows 0%');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the sign-in card');
  const card = await page.locator('#dso-chat [data-chat-login]').boundingBox();
  expect(card && card.x >= 0 && card.x + card.width <= width + 1, tag, `sign-in card fits (${JSON.stringify(card)})`);

  // The card opens the shared #dso-auth-modal with a site-relative returnTo.
  await page.locator('#dso-chat [data-chat-login-open="github"]').click();
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.getElementById('dso-auth-modal').open), tag, 'sign-in card should open #dso-auth-modal');
  const gh = await page.locator('#dso-auth-modal [data-auth-provider="github"]').getAttribute('href');
  expect(gh === `${API_ORIGIN}/auth/github?returnTo=${encodeURIComponent(`${prefix}/${MAIN_POST}/`)}&newsletter=1`, tag, `modal GitHub link (default-ticked newsletter) (${gh})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  expect(!(await page.evaluate(() => document.getElementById('dso-auth-modal').open)), tag, 'Escape closes the modal first');
  expect(await page.locator('#dso-chat').evaluate((el) => el.classList.contains('is-open')), tag, 'drawer stays open behind the modal');

  // Close button.
  await page.locator('#dso-chat .chat-close').click();
  await page.waitForTimeout(350);
  expect(!(await page.locator('#dso-chat').evaluate((el) => el.classList.contains('is-open'))) && await page.locator('#dso-chat-fab').isVisible(), tag, 'close button closes the drawer and brings the button back');

  // Reload with the trial already used: the card shows as soon as the drawer opens.
  mock.used = 2;
  mock.forceAuthRequired = false;
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.locator('#dso-chat-fab').click();
  await page.waitForFunction(() => !document.querySelector('#dso-chat [data-chat-login]').hidden, null, { timeout: 6000 }).catch(() => {});
  expect(await page.locator('#dso-chat [data-chat-login]').isVisible(), tag, 'used-up trial shows the sign-in card right away');
  expect(await page.locator('#dso-chat [data-chat-chip]').first().isDisabled(), tag, 'chips disabled when no question is left');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow (used-up state)');

  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
  console.log(`ok   ${tag}`);
}

/* The four celebrations: each draws, cleans its canvas up, and two in a row are never the same. */
async function celebrationScenario(browser, base) {
  const tag = 'zh-tw 1440px light celebrations';
  const { context, page, errors } = await newScenario(browser, base, { width: 1440, theme: 'light' });
  await page.goto(`${base}/${MAIN_POST}/`, { waitUntil: 'load' });
  await page.waitForTimeout(400);
  const names = ['confetti', 'sparkle', 'bubbles', 'shimmer'];
  for (const n of names) {
    const got = await page.evaluate((x) => window.DSOCelebrate(x), n);
    expect(got === n && (await page.locator(`canvas.dso-confetti[data-effect="${n}"]`).count()) === 1, tag, `forced celebration ${n} did not start`);
    await page.waitForTimeout(2300);
    expect((await page.locator('canvas.dso-confetti').count()) === 0, tag, `${n} canvas should be removed after ~2s`);
  }
  const picks = [];
  for (let i = 0; i < 12; i++) picks.push(await page.evaluate(() => window.DSOCelebrate()));
  expect(picks.every((p) => names.includes(p)), tag, `random picks outside the 4 effects (${picks.join(',')})`);
  expect(picks.every((p, i) => i === 0 || p !== picks[i - 1]), tag, `the same celebration played twice in a row (${picks.join(',')})`);
  await page.waitForTimeout(2300);
  expect((await page.locator('canvas.dso-confetti').count()) === 0, tag, 'canvases left behind after random picks');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow during celebrations');
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
  console.log(`ok   ${tag}`);
}

/* A post with a hand-picked path (front matter quizNext): the next card also follows an imperfect score, missed
   questions are kept in a local-only review list, and the learning-system rules stay as they are. */
const PATH_POST = 'other/what-is-computer-architecture';
const PATH_NEXT = ['other/what-is-parallel-programming', 'other/onnx-profile-shape-inference', 'ai-concept/vllm-agentic-serving'];
async function quizPathScenario(browser, base, lang, width, theme) {
  const tag = `${PATH_POST} ${lang} ${width}px ${theme} path`;
  const prefix = lang === 'en' ? '/en' : '';
  const url = `${base}${prefix}/${PATH_POST}/`;
  const { context, page, errors } = await newScenario(browser, base, { width, theme });
  const clicks = [];
  page.on('request', (r) => { if (/\/event\?/.test(r.url()) && r.url().includes('quiz_next_click')) clicks.push(Object.fromEntries(new URL(r.url()).searchParams)); });
  const review = () => page.evaluate((k) => (JSON.parse(localStorage.getItem('dso-quiz-review-v1') || '{"posts":{}}').posts[k] || []), PATH_POST);
  const submit = async (wrong) => {
    await answerQuiz(page, wrong);
    await page.locator('[data-quiz-submit]').click();
    await page.waitForSelector('#dso-quiz.is-graded');
    await page.waitForTimeout(400);
  };
  const nextHref = () => page.locator('[data-quiz-next-link]').getAttribute('href');
  const returnBox = page.locator('[data-quiz-later="return"]');
  const resultBox = page.locator('[data-quiz-later="result"]');

  await page.goto(url, { waitUntil: 'load' });
  expect(await returnBox.isHidden() && await page.locator('[data-quiz-next]').isHidden(), tag, 'first visit shows no reminder and no next card');
  const ids = await page.evaluate(() => Array.from(document.querySelectorAll('[data-quiz-q]')).map((q) => q.dataset.qid));

  // Imperfect: amber list + next card, not done, no celebration.
  await submit([0, 2]);
  expect(await resultBox.isVisible() && await resultBox.locator('li').count() === 2 && /2/.test(await resultBox.locator('[data-quiz-later-title]').textContent()), tag, 'the two missed questions are listed');
  expect(JSON.stringify(await review()) === JSON.stringify([ids[0], ids[2]]), tag, `missed question ids are stored locally (${JSON.stringify(await review())})`);
  expect(await page.locator('[data-quiz-next]').isVisible() && await nextHref() === `${prefix}/${PATH_NEXT[0]}/`, tag, `next card after an imperfect score (${await nextHref()})`);
  const label = await page.locator('[data-quiz-next-label]').textContent();
  expect((lang === 'en' ? /computer architecture to AI systems/ : /從電腦架構到 AI 系統/).test(label), tag, `card names the path (${label})`);
  expect(await page.locator('[data-quiz-next-thumb] img').count() === 1, tag, 'next card shows a cover');
  const calm = await page.evaluate(() => {
    const color = (v) => { const p = document.createElement('i'); p.style.color = `var(${v})`; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const box = document.querySelector('[data-quiz-later="result"]');
    return { amber: getComputedStyle(box.querySelector('[data-quiz-later-title]')).color === color('--amber'), rose: getComputedStyle(box).borderTopColor === color('--rose'), cross: /[✕✗❌×]/.test(document.querySelector('#dso-quiz').textContent), confetti: document.documentElement.hasAttribute('data-dso-confetti') };
  });
  expect(calm.amber && !calm.rose && !calm.cross && !calm.confetti, tag, `soft amber, no red, no cross, no celebration (${JSON.stringify(calm)})`);
  expect(!((await store(page, PATH_POST)) || {}).done && await page.locator('[data-quiz-perfect]').isHidden(), tag, 'an imperfect score does not mark the post done');
  expect(!JSON.stringify(await store(page, PATH_POST)).includes(ids[0]), tag, 'the review list stays out of the synced progress store');
  expect(await overflow(page) <= 1, tag, 'horizontal overflow with the review list');
  if (SHOTS_DIR) await page.locator('[data-quiz-result]').screenshot({ path: path.join(SHOTS_DIR, `quiz-path-review-${lang}-${width}-${theme}.png`) });
  const anchor = await page.locator('[data-quiz-q]').nth(0).getAttribute('data-anchor');
  await resultBox.locator('a').first().click();
  await page.waitForTimeout(900);
  expect(await page.evaluate((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight / 2; }, anchor), tag, 'a listed question jumps to its section');

  // The click is counted and really opens the next post.
  await Promise.all([page.waitForURL((u) => u.pathname.includes(PATH_NEXT[0])), page.locator('[data-quiz-next-link]').click()]);
  expect(clicks.length === 1 && clicks[0].slug === PATH_POST && clicks[0].value === '0' && PATH_NEXT[0].startsWith(clicks[0].label), tag, `quiz_next_click after an imperfect score (${JSON.stringify(clicks)})`);

  // Coming back: reminder, then a better attempt shrinks the list, then a perfect one empties it.
  await page.goto(url, { waitUntil: 'load' });
  expect(await returnBox.isVisible() && await returnBox.locator('li').count() === 2, tag, 'the reminder is back on the next visit');
  if (SHOTS_DIR) await page.locator('#dso-quiz').screenshot({ path: path.join(SHOTS_DIR, `quiz-path-return-${lang}-${width}-${theme}.png`) });
  await submit([2]);
  expect(JSON.stringify(await review()) === JSON.stringify([ids[2]]) && await returnBox.isHidden(), tag, 'a corrected question leaves the list');
  await page.locator('[data-quiz-retry]').click();
  await page.evaluate(([k, next]) => window.DSOLearning.setDone(next, true) || k, [PATH_POST, PATH_NEXT[0]]);
  await submit([]);
  expect((await review()).length === 0 && await resultBox.isHidden(), tag, 'a perfect score empties the list');
  expect(((await store(page, PATH_POST)) || {}).done && await page.locator('[data-quiz-perfect]').isVisible(), tag, 'a perfect score still marks the post done');
  expect(await nextHref() === `${prefix}/${PATH_NEXT[1]}/`, tag, `the path skips posts already done (${await nextHref()})`);
  expect(await overflow(page) <= 1, tag, 'horizontal overflow on the perfect card');
  if (SHOTS_DIR) await page.locator('[data-quiz-result]').screenshot({ path: path.join(SHOTS_DIR, `quiz-path-perfect-${lang}-${width}-${theme}.png`) });
  await Promise.all([page.waitForURL((u) => u.pathname.includes(PATH_NEXT[1])), page.locator('[data-quiz-next-link]').click()]);
  expect(clicks.length === 2 && clicks[1].value === '1', tag, `quiz_next_click after a perfect score (${JSON.stringify(clicks)})`);

  // The list can be cleared by hand, and stale ids are ignored.
  await page.evaluate(([k, id]) => localStorage.setItem('dso-quiz-review-v1', JSON.stringify({ v: 1, posts: { [k]: [id, 'gone'] } })), [PATH_POST, ids[1]]);
  await page.goto(url, { waitUntil: 'load' });
  expect(await returnBox.locator('li').count() === 1, tag, 'ids of removed questions are ignored');
  await page.locator('[data-quiz-later-clear]').click();
  expect((await review()).length === 0 && await returnBox.isHidden(), tag, 'the list can be cleared');

  // Other posts keep the old completion block.
  await page.goto(`${base}${prefix}/${MAIN_POST}/`, { waitUntil: 'load' });
  await submit([0]);
  expect(await page.locator('[data-quiz-later]').count() === 0 && await page.locator('[data-quiz-next]').isHidden(), tag, 'posts without quizNext are unchanged');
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

/* Every other quiz post x 2 languages x 2 widths (~600 pages). Each page still gets its own isolated context,
   but they run in a small pool and wait on real signals (submit enabled, .is-graded) instead of fixed sleeps:
   run serially with sleeps this alone took ~8 minutes. */
const OTHER_POSTS_CONCURRENCY = 6;
async function otherPostCheck(browser, base, post, expected, lang, prefix, width) {
  const tag = `${post} ${lang} ${width}px`;
  const { context, page, errors } = await newScenario(browser, base, { width, theme: width === 390 ? 'dark' : 'light' });
  try {
    await page.goto(`${base}${prefix}/${post}/`, { waitUntil: 'load' });
    const n = await page.locator('[data-quiz-q]').count();
    expect(n === expected, tag, `quiz renders ${n} questions, quiz.json has ${expected}`);
    expect(await page.locator('.article-quiz .katex-error').count() === 0, tag, 'KaTeX error inside the quiz');
    const anchors = await page.evaluate(() => Array.from(document.querySelectorAll('[data-quiz-q]'))
      .map((q) => [q.getAttribute('data-anchor'), !!document.getElementById(q.getAttribute('data-anchor'))]));
    anchors.forEach(([a, ok], i) => expect(ok, tag, `Q${i + 1} anchor #${a} missing from the page`));
    await page.locator('#dso-quiz').scrollIntoViewIfNeeded();
    await answerQuiz(page, []);
    await page.locator('[data-quiz-submit]:not([disabled])').click({ timeout: 5000 });
    await page.waitForSelector('#dso-quiz.is-graded', { timeout: 5000 });
    await page.waitForFunction((k) => {
      try { return !!((JSON.parse(localStorage.getItem('dso-learning-v1') || '{}').posts || {})[k] || {}).done; } catch (e) { return false; }
    }, post, { timeout: 3000 }).catch(() => {});
    expect(((await store(page, post)) || {}).done, tag, 'perfect score did not mark the post done');
    expect(await overflow(page) <= 1, tag, 'horizontal overflow');
    expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
    console.log(`ok   ${tag}`);
  } catch (e) {
    expect(false, tag, `unexpected error: ${e.message.split('\n')[0]}`);
  } finally {
    await context.close();
  }
}

async function otherPostsScenario(browser, base) {
  const jobs = [];
  for (const post of QUIZ_POSTS.filter((p) => p !== MAIN_POST)) {
    const expected = JSON.parse(fs.readFileSync(path.join('content', 'posts', post, 'quiz.json'), 'utf8')).questions.length;
    for (const [lang, prefix] of [['zh-tw', ''], ['en', '/en']]) {
      for (const width of [1440, 390]) jobs.push([post, expected, lang, prefix, width]);
    }
  }
  await runPool(jobs.map((job) => () => otherPostCheck(browser, base, ...job)), OTHER_POSTS_CONCURRENCY);
}

/* Run async tasks with at most `size` in flight; a task that throws is recorded, the rest keep going. */
async function runPool(tasks, size) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, tasks.length) }, async () => {
    while (next < tasks.length) {
      const i = next++;
      try { await tasks[i](); } catch (e) { failures.push(`unexpected error: ${e.stack || e.message}`); }
    }
  }));
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try { browser = await pw.chromium.launch({ args: ['--no-sandbox'] }); }
  catch (e) { console.error('SKIPPED: could not launch Chromium (' + e.message.split('\n')[0] + ').'); server.close(); process.exit(2); }

  try {
    // Every scenario owns an isolated browser context, so independent ones run side by side.
    const mains = [];
    for (const lang of ['zh-tw', 'en']) {
      for (const width of [1440, 390]) {
        for (const theme of ['light', 'dark']) mains.push(() => mainScenario(browser, base, lang, width, theme));
      }
      mains.push(() => newTagScenario(browser, base, lang).then(() => console.log(`ok   ${lang} /roadmap/ NEW`)));
    }
    await runPool(mains, 4);
    const progressLib = await import(path.join(__dirname, '..', 'cloudflare-worker', 'src', 'progress.js'));
    await runPool([['zh-tw', 1440, 'light'], ['en', 390, 'dark'], ['zh-tw', 390, 'light'], ['en', 1440, 'dark']]
      .map(([lang, width, theme]) => () => ssoScenario(browser, base, progressLib, lang, width, theme)), 4);
    if (SHOTS_DIR) fs.mkdirSync(SHOTS_DIR, { recursive: true });
    const shotPath = (name) => (SHOTS_DIR ? path.join(SHOTS_DIR, name) : '');
    await runPool([
      ['zh-tw', 1440, 'light', 'desktop-zh-first-done-light.png'],
      ['zh-tw', 1440, 'dark', 'desktop-zh-first-done-dark.png'],
      ['en', 1440, 'light', 'desktop-en-first-done-light.png'],
      ['zh-tw', 390, 'light', 'mobile-zh-first-done-light.png'],
      ['en', 390, 'dark', 'mobile-en-first-done-dark.png'],
    ].map(([lang, width, theme, shot]) => () => nudgeScenario(browser, base, progressLib, lang, width, theme, shotPath(shot))), 4);
    await runPool([['zh-tw', 1440, 'light'], ['en', 1440, 'dark'], ['zh-tw', 390, 'dark'], ['en', 390, 'light']]
      .map(([lang, width, theme]) => () => chatScenario(browser, base, lang, width, theme)), 4);
    await runPool([['zh-tw', 1440, 'light'], ['en', 390, 'light'], ['zh-tw', 390, 'dark'], ['en', 1440, 'dark']]
      .map(([lang, width, theme]) => () => quizPathScenario(browser, base, lang, width, theme)), 4);
    await celebrationScenario(browser, base);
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
  console.log(`\nOK: ${checks} learning checks passed (${QUIZ_POSTS.length} quiz posts; zh-TW + en, 1440px + 390px, light + dark, reduced motion, /roadmap/, SSO sync, first-done nudge, AI assistant)`);
})();
