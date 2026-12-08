#!/usr/bin/env node
/*
 * End-to-end browser check for the /tags/ knowledge graph (layouts/tags/taxonomy.html + assets/js/tag-graph.js).
 *
 * Matrix: zh-TW (/tags/) + en (/en/tags/)  x  1440px + 390px  x  light + dark. It asserts:
 *   - 0 pageerror, 0 horizontal overflow, the embedded graph JSON parses (posts / nodes / edges / groups)
 *   - anti-hairball: by default only core tags (>= 2 posts) are drawn; every node keeps at most its Top-3
 *     links (+1 fallback link for a node that would otherwise be isolated) and the 78-post hub keeps <= 3;
 *     no two node labels overlap, in both the core and the "show niche tags" layouts
 *   - desktop: canvas ~65% + explorer panel ~35% side by side; clicking a node lights it and its 1-hop
 *     neighbours (others dimmed) and the panel lists exactly that tag's posts (href set == embedded data,
 *     each with Lv.N and a date) plus clickable related tags; a related tag re-targets the panel; Escape clears
 *   - group filter pills dim every node outside the group; "Show niche tags" reveals all tags
 *   - search always covers 1-post tags: SWE-bench and ONNX are found, picking one turns niche tags on
 *     and opens its post
 *   - zoom in / reset change and restore the viewport transform
 *   - mobile (< 900px): tag list tab by default (graph hidden), a chip opens its posts inline under its
 *     group, the "Topic graph" tab shows the canvas
 *   - theme toggle restyles the graph live (data-tg-theme follows data-theme, node colours change)
 *   - /categories/ keeps the plain pill list (no graph)
 *
 * Usage (after a build):  scripts/node.sh tests/check_tags_graph_e2e.js --root public [--shots DIR]
 * Exit 0 = pass, 1 = fail, 2 = Playwright missing (NOT checked).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function loadPlaywright() {
  const tries = ['playwright', path.resolve('.tools/node_modules/playwright')];
  try { tries.push(path.join(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(), 'playwright')); } catch (e) {}
  for (const t of tries) { try { return require(t); } catch (e) {} }
  return null;
}

const args = process.argv.slice(2);
const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const root = path.resolve(argOf('--root') || '.tools/public');
const shotsDir = argOf('--shots');
const pw = loadPlaywright();
if (!pw) { console.error('SKIPPED: playwright is not installed; tag graph NOT checked.'); process.exit(2); }
if (!fs.existsSync(path.join(root, 'tags', 'index.html'))) { console.error(`FAIL: ${root}/tags/index.html not found; build first.`); process.exit(1); }
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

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

async function newPage(browser, { width, theme }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
  await context.addInitScript((t) => { try { localStorage.setItem('dso-theme', t); localStorage.setItem('dso-muted', 'true'); } catch (e) {} }, theme);
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const graphData = (page) => page.evaluate(() => JSON.parse(document.querySelector('[data-tg-data]').textContent));

/* Rendered graph stats: visible nodes, per-node degree of drawn edges, and overlapping label pairs. */
function graphStats(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[data-tg-node]')).filter((g) => g.getAttribute('display') !== 'none');
    const deg = {};
    document.querySelectorAll('.tg-edge').forEach((e) => {
      deg[e.dataset.s] = (deg[e.dataset.s] || 0) + 1; deg[e.dataset.t] = (deg[e.dataset.t] || 0) + 1;
    });
    const boxes = nodes.map((g) => ({ id: g.dataset.tgNode, r: g.querySelector('.tg-node-label').getBoundingClientRect(), d: g.querySelector('.tg-node-dot').getBoundingClientRect() }));
    const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (hit(a.r, b.r) || hit(a.r, b.d) || hit(a.d, b.r) || hit(a.d, b.d)) overlaps.push(`${a.id}~${b.id}`);
    }
    return { ids: nodes.map((g) => g.dataset.tgNode), deg, overlaps };
  });
}

async function panelPosts(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-tg-panel] .tg-post')).map((a) => ({
    href: a.getAttribute('href'),
    lv: /^Lv\.[1-5]$/.test((a.querySelector('.tg-lv') || {}).textContent || ''),
    date: !!(a.querySelector('time') || {}).textContent,
  })));
}

async function shot(page, name) {
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
}

async function desktopScenario(browser, base, lang, theme) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} 1440px ${theme}`;
  const { context, page, errors } = await newPage(browser, { width: 1440, theme });
  await page.goto(`${base}${prefix}/tags/`, { waitUntil: 'load' });
  await page.waitForSelector('[data-tg-booted]', { timeout: 5000 });
  const D = await graphData(page);
  const byId = Object.fromEntries(D.nodes.map((n) => [n.id, n]));
  expect(D.posts.length > 100 && D.nodes.length >= 40 && D.edges.length > 0 && D.groups.length === 7, tag, `graph JSON looks incomplete (${D.posts.length} posts, ${D.nodes.length} nodes, ${D.edges.length} edges, ${D.groups.length} groups)`);
  expect(D.nodes.every((n) => n.n === n.p.length && n.p.every((i) => D.posts[i])), tag, 'node post indexes do not match counts');
  expect(D.posts.every((p) => p.lv >= 1 && p.lv <= 5 && /^\d{4}-\d{2}-\d{2}$/.test(p.d) && p.u.startsWith(prefix + '/')), tag, 'post entries need Lv 1-5, a date and a language-prefixed url');
  for (const t of ['swe-bench', 'onnx']) expect(byId[t] && byId[t].n === 1, tag, `expected niche tag ${t} with 1 post in the data`);

  // Layout: desktop two-column, list hidden.
  const lay = await page.evaluate(() => {
    const s = document.querySelector('[data-tg-stage]').getBoundingClientRect();
    const p = document.querySelector('[data-tg-panel]').getBoundingClientRect();
    const main = document.querySelector('.tg-main').getBoundingClientRect();
    return { stageW: s.width / main.width, side: p.left >= s.right - 1 && Math.abs(p.top - s.top) < 2, listHidden: getComputedStyle(document.querySelector('[data-tg-list]')).display === 'none' };
  });
  expect(lay.stageW > 0.6 && lay.stageW < 0.7 && lay.side, tag, `canvas ~65% with the panel to its right (${JSON.stringify(lay)})`);
  expect(lay.listHidden, tag, 'grouped tag list should be hidden on desktop');

  // Core view: only >= 2 posts, Top-3 links, no label overlap.
  let st = await graphStats(page);
  const core = D.nodes.filter((n) => n.n >= 2).map((n) => n.id).sort();
  expect(JSON.stringify(st.ids.slice().sort()) === JSON.stringify(core), tag, `default view should show exactly the ${core.length} core tags (saw ${st.ids.length})`);
  const hub = D.nodes[0];
  expect((st.deg[hub.id] || 0) <= 3, tag, `hub ${hub.name} should keep <= 3 links (has ${st.deg[hub.id]})`);
  const over = Object.entries(st.deg).filter(([, d]) => d > 4);
  expect(over.length === 0, tag, `nodes with more than Top-3 (+1 fallback) links: ${JSON.stringify(over)}`);
  expect(st.overlaps.length === 0, tag, `overlapping labels in the core view: ${st.overlaps.slice(0, 6).join(', ')}`);
  await shot(page, `${lang}-desktop-${theme}-overview`);

  // Click a node -> 1-hop focus + panel with exactly its posts.
  const target = 'agent-memory';
  await page.locator(`[data-tg-node="${target}"] .tg-node-dot`).click();
  await page.waitForTimeout(150);
  const focus = await page.evaluate((id) => {
    const nb = new Set([id]);
    document.querySelectorAll('.tg-edge').forEach((e) => { if (e.dataset.s === id) nb.add(e.dataset.t); if (e.dataset.t === id) nb.add(e.dataset.s); });
    const vis = Array.from(document.querySelectorAll('[data-tg-node]')).filter((g) => g.getAttribute('display') !== 'none');
    return {
      litOk: vis.every((g) => nb.has(g.dataset.tgNode) === g.classList.contains('is-lit') && nb.has(g.dataset.tgNode) !== g.classList.contains('is-dim')),
      selected: !!document.querySelector(`[data-tg-node="${id}"].is-selected`),
      title: (document.querySelector('[data-tg-detail-title]') || {}).textContent,
      rel: document.querySelectorAll('[data-tg-panel] [data-tg-goto]').length,
    };
  }, target);
  expect(focus.selected && focus.litOk, tag, 'clicking a node should light it and its 1-hop neighbours and dim the rest');
  expect(focus.title === byId[target].name, tag, `panel title should be ${byId[target].name} (was ${focus.title})`);
  expect(focus.rel > 0, tag, 'panel should list related tags');
  let posts = await panelPosts(page);
  const want = byId[target].p.map((i) => D.posts[i].u).sort();
  expect(JSON.stringify(posts.map((p) => p.href).sort()) === JSON.stringify(want), tag, `panel should list the ${want.length} posts of ${target} (got ${posts.length})`);
  expect(posts.every((p) => p.lv && p.date), tag, 'each panel post needs Lv.N and a date');
  await shot(page, `${lang}-desktop-${theme}-focus`);

  // Related tag re-targets; Escape clears.
  const relId = await page.locator('[data-tg-panel] [data-tg-goto]').first().getAttribute('data-tg-goto');
  await page.locator('[data-tg-panel] [data-tg-goto]').first().click();
  expect(await page.locator('[data-tg-detail-title]').textContent() === byId[relId].name, tag, 'a related tag should open that tag in the panel');
  await page.keyboard.press('Escape');
  expect(await page.locator('[data-tg-detail-title]').count() === 0 && await page.locator('.tg-node.is-selected').count() === 0, tag, 'Escape should clear the selection');

  // Group filter.
  await page.locator('.tg-gpill[data-tg-group="rag"]').click();
  const grp = await page.evaluate((nodes) => {
    const g = Object.fromEntries(nodes.map((n) => [n.id, n.g]));
    const vis = Array.from(document.querySelectorAll('[data-tg-node]')).filter((e) => e.getAttribute('display') !== 'none');
    return { ok: vis.every((e) => (g[e.dataset.tgNode] === 'rag') !== e.classList.contains('is-dim')), pressed: document.querySelector('.tg-gpill[data-tg-group="rag"]').getAttribute('aria-pressed') };
  }, D.nodes);
  expect(grp.ok && grp.pressed === 'true', tag, 'group filter should dim every node outside the RAG group');
  await shot(page, `${lang}-desktop-${theme}-group`);
  await page.locator('.tg-gpill[data-tg-group="all"]').click();
  expect(await page.locator('.tg-node.is-dim').count() === 0, tag, '"All" should clear the group filter');

  // Show niche tags.
  await page.locator('.tg-switch').click();
  await page.waitForTimeout(800);
  st = await graphStats(page);
  expect(st.ids.length === D.nodes.length, tag, `"show niche tags" should show all ${D.nodes.length} tags (saw ${st.ids.length})`);
  expect(st.overlaps.length === 0, tag, `overlapping labels with niche tags on: ${st.overlaps.slice(0, 6).join(', ')}`);
  expect(Object.values(st.deg).every((d) => d <= 4) && (st.deg[hub.id] || 0) <= 3, tag, 'Top-3 link cap must hold with niche tags on');
  await shot(page, `${lang}-desktop-${theme}-showall`);
  await page.locator('.tg-switch').click();
  await page.waitForTimeout(700);
  expect((await graphStats(page)).ids.length === core.length, tag, 'turning niche tags off should return to the core view');

  // Search covers 1-post tags.
  for (const [q, id] of [['SWE-bench', 'swe-bench'], ['onnx', 'onnx']]) {
    await page.fill('[data-tg-search]', q);
    const opt = page.locator(`[data-tg-suggest] [data-tg-opt="${id}"]`);
    expect(await opt.count() === 1, tag, `search "${q}" should suggest ${id}`);
    if (q === 'SWE-bench') await shot(page, `${lang}-desktop-${theme}-search`);
    await opt.click();
    await page.waitForTimeout(250);
    const r = await page.evaluate((nid) => ({
      title: (document.querySelector('[data-tg-detail-title]') || {}).textContent,
      shown: document.querySelector(`[data-tg-node="${nid}"]`).getAttribute('display') !== 'none',
      sw: document.querySelector('[data-tg-showall]').checked,
      href: (document.querySelector('[data-tg-panel] .tg-post') || {}).getAttribute && document.querySelector('[data-tg-panel] .tg-post').getAttribute('href'),
    }), id);
    expect(r.title === byId[id].name && r.shown && r.sw, tag, `picking ${id} should open it and turn niche tags on (${JSON.stringify(r)})`);
    expect(r.href === D.posts[byId[id].p[0]].u, tag, `${id} panel should link its post`);
  }
  await page.keyboard.press('Escape');

  // Zoom controls.
  const tf0 = await page.locator('.tg-viewport').getAttribute('transform');
  await page.locator('[data-tg-zoom="in"]').click();
  const tf1 = await page.locator('.tg-viewport').getAttribute('transform');
  await page.locator('[data-tg-zoom="reset"]').click();
  const tf2 = await page.locator('.tg-viewport').getAttribute('transform');
  expect(tf1 !== tf0 && tf2 !== tf1, tag, 'zoom in should change the view and reset should refit it');

  // Live theme switch.
  const before = await page.evaluate(() => getComputedStyle(document.querySelector('.tg-node-dot')).fill);
  await page.locator('#dso-theme-toggle').click();
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => ({ fill: getComputedStyle(document.querySelector('.tg-node-dot')).fill, th: document.querySelector('[data-tag-graph]').getAttribute('data-tg-theme'), doc: document.documentElement.getAttribute('data-theme') }));
  expect(after.fill !== before && after.th === after.doc && after.doc !== theme, tag, `theme toggle should restyle the graph live (${JSON.stringify({ before, ...after })})`);

  expect(await overflow(page) <= 0, tag, 'horizontal overflow');
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
}

async function mobileScenario(browser, base, lang, theme) {
  const prefix = lang === 'en' ? '/en' : '';
  const tag = `${lang} 390px ${theme}`;
  const { context, page, errors } = await newPage(browser, { width: 390, theme });
  await page.goto(`${base}${prefix}/tags/`, { waitUntil: 'load' });
  await page.waitForSelector('[data-tg-booted]', { timeout: 5000 });
  const D = await graphData(page);
  const byId = Object.fromEntries(D.nodes.map((n) => [n.id, n]));
  const vis = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }, sel);

  expect(await vis('[data-tg-tabs]') && await vis('[data-tg-list]') && !(await vis('[data-tg-stage]')), tag, 'mobile should default to the tag list tab (graph hidden)');
  expect(await page.locator('[data-tg-chip]').count() === D.nodes.length, tag, 'mobile list should include every tag (niche ones too)');
  expect(await overflow(page) <= 0, tag, 'horizontal overflow (list)');
  await shot(page, `${lang}-mobile-${theme}-list`);

  // Search filters the list and suggests niche tags.
  await page.fill('[data-tg-search]', 'swe');
  expect(await page.locator('[data-tg-suggest] [data-tg-opt="swe-bench"]').count() === 1, tag, 'mobile search should suggest SWE-bench');
  const shownChips = await page.locator('[data-tg-chip]:visible').count();
  expect(shownChips >= 1 && shownChips < D.nodes.length, tag, `search should filter the tag list (${shownChips} visible)`);
  await page.fill('[data-tg-search]', '');
  await page.keyboard.press('Escape');

  // Chip opens posts inline under its group.
  const target = 'retrieval-augmented-generation';
  await page.locator(`[data-tg-chip="${target}"]`).click();
  await page.waitForTimeout(150);
  const inl = await page.evaluate((id) => {
    const p = document.querySelector('[data-tg-panel]');
    const sec = p.closest('[data-tg-list-group]');
    return { inGroup: sec && sec.getAttribute('data-tg-list-group'), hidden: p.hidden, expanded: document.querySelector(`[data-tg-chip="${id}"]`).getAttribute('aria-expanded') };
  }, target);
  expect(inl.inGroup === byId[target].g && !inl.hidden && inl.expanded === 'true', tag, `chip should open its posts inline under its group (${JSON.stringify(inl)})`);
  expect((await panelPosts(page)).length === byId[target].n, tag, 'inline panel should list all posts of the tag');
  await page.locator(`[data-tg-chip="${target}"]`).scrollIntoViewIfNeeded();
  await shot(page, `${lang}-mobile-${theme}-list-open`);
  expect(await overflow(page) <= 0, tag, 'horizontal overflow (inline panel)');

  // Graph tab.
  await page.locator('[data-tg-tab="graph"]').click();
  await page.waitForTimeout(250);
  expect(await vis('[data-tg-stage]') && !(await vis('[data-tg-list]')), tag, 'graph tab should show the canvas and hide the list');
  expect(await page.locator('[data-tg-tab="graph"]').getAttribute('aria-selected') === 'true', tag, 'graph tab should be selected');
  await page.keyboard.press('Escape');
  await page.locator('[data-tg-node="large-language-model"] .tg-node-dot').click();
  await page.waitForTimeout(200);
  expect(await page.locator('[data-tg-detail-title]').textContent().catch(() => '') === byId['large-language-model'].name, tag, 'tapping a node on the mobile graph should open it below');
  await page.locator('.tg-tabs').scrollIntoViewIfNeeded();
  await shot(page, `${lang}-mobile-${theme}-graph`);
  expect(await overflow(page) <= 0, tag, 'horizontal overflow (graph)');
  expect(errors.length === 0, tag, `pageerror: ${errors.join(' | ')}`);
  await context.close();
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await pw.chromium.launch();
  try {
    for (const lang of ['zh', 'en']) {
      for (const theme of ['light', 'dark']) {
        await desktopScenario(browser, base, lang, theme);
        await mobileScenario(browser, base, lang, theme);
      }
    }
    // /categories/ keeps its plain pill list.
    const { context, page, errors } = await newPage(browser, { width: 1440, theme: 'light' });
    for (const p of ['/categories/', '/en/categories/']) {
      await page.goto(`${base}${p}`, { waitUntil: 'load' });
      expect(await page.locator('[data-tag-graph]').count() === 0 && await page.locator('.term-grid .term-pill').count() >= 4, p, '/categories/ should keep the pill list');
    }
    expect(errors.length === 0, 'categories', `pageerror: ${errors.join(' | ')}`);
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.log(`\n${failures.length} of ${checks} checks FAILED`); process.exit(1); }
  console.log(`OK: ${checks} tag graph checks passed (zh/en x 1440/390 x light/dark)`);
})().catch((e) => { console.error(e); process.exit(1); });
