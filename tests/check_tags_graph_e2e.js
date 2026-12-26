#!/usr/bin/env node
/*
 * End-to-end browser check for the /tags/ knowledge graph (layouts/tags/taxonomy.html + assets/js/tag-graph.js).
 *
 * Matrix: zh-TW (/tags/) + en (/en/tags/)  x  1440px + 390px  x  light + dark. It asserts:
 *   - 0 pageerror, 0 horizontal overflow, the embedded graph JSON parses (posts / nodes / edges / groups)
 *   - anti-hairball: by default only core tags (>= 2 posts) are drawn; every node keeps at most its Top-3
 *     links (+1 fallback link for a node that would otherwise be isolated) and the 78-post hub keeps <= 3;
 *     no two node labels overlap, in both the core and the "show niche tags" layouts
 *   - desktop full-bleed canvas: the stage spans 100% of the viewport width with no box (no radius /
 *     shadow / side borders) while the toolbar stays aligned with the hero column; the fitted graph uses
 *     the wide canvas (>= 75% of its width) without clipping any node
 *   - drawer: hidden (closed, aria-hidden, invisible) until a node is picked; clicking a node lights it
 *     and its 1-hop neighbours (others dimmed) and slides in the drawer with exactly that tag's posts
 *     (href set == embedded data, each with Lv.N and a date), related tags and a close button; a related
 *     tag re-targets it; x, Escape and a click on empty canvas each close it again
 *   - the open drawer never covers the zoom controls, and a node picked at the far right is panned out
 *     from under the drawer
 *   - group filter pills dim every node outside the group; "Show niche tags" reveals all tags
 *   - search always covers 1-post tags: ONNX plus one other 1-post tag picked from the data (no hard-coded
 *     name, so a niche tag gaining a second post, as SWE-bench did, cannot break the check) are found;
 *     picking one turns niche tags on and opens its post
 *   - drag-to-pan, zoom in / out / reset change and restore the viewport transform
 *   - mobile (< 900px): tag list tab by default (graph hidden), a chip opens its posts inline under its
 *     group, the "Topic graph" tab shows an edge-to-edge canvas; a tapped node opens a compact post card
 *     under it with a close button
 *   - theme toggle restyles the graph live (data-tg-theme follows data-theme, node colours change)
 *   - /categories/ keeps the plain pill list (no graph)
 *
 * Usage (after a build):  scripts/node.sh tests/check_tags_graph_e2e.js --root public [--shots DIR]
 *   --shots writes e.g. desktop-zh-default-light.png, desktop-zh-selected-dark.png, mobile-zh-graph-light.png,
 *   mobile-zh-selected-dark.png (desktop 1440x900, mobile 390x844).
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
  const context = await browser.newContext({ viewport: { width, height: width < 900 ? 844 : 900 }, colorScheme: theme });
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
/* Desktop shots frame the toolbar + the whole canvas under the sticky header. */
async function frameCanvas(page) {
  await page.evaluate(() => {
    const head = document.querySelector('.site-header');
    const tb = document.querySelector('[data-tg-toolbar]').getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + tb.top - (head ? head.getBoundingClientRect().height : 0) - 12, behavior: 'instant' });
  });
  await page.waitForTimeout(400);
}

const rectOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }, sel);
const intersects = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
function drawerState(page) {
  return page.evaluate(() => {
    const p = document.querySelector('[data-tg-panel]');
    const cs = getComputedStyle(p);
    return {
      open: p.classList.contains('is-open'),
      aria: p.getAttribute('aria-hidden'),
      visible: cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.5,
      drawerClass: document.querySelector('[data-tag-graph]').classList.contains('tg-drawer-open'),
      selected: document.querySelectorAll('.tg-node.is-selected').length,
    };
  });
}
const waitDrawer = (page) => page.waitForTimeout(450);
// 1-post tags exercised by the search checks: ONNX (stable) plus the first other 1-post tag by id.
// Picked from the embedded data so a niche tag that later gains a second post does not fail the suite.
const nicheTags = (D) => {
  const ones = D.nodes.filter((n) => n.n === 1).sort((a, b) => a.id.localeCompare(b.id));
  const onnx = ones.find((n) => n.id === 'onnx');
  const other = ones.find((n) => n.id !== 'onnx');
  return [onnx, other].filter(Boolean);
};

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
  const niche = nicheTags(D);
  expect(niche.length === 2 && niche[0].id === 'onnx', tag, `expected ONNX plus one other 1-post tag in the data (got ${niche.map((n) => n.id).join(', ')})`);

  // Layout: full-bleed borderless canvas, toolbar aligned with the hero column, list hidden, drawer closed.
  const lay = await page.evaluate(() => {
    const st = document.querySelector('[data-tg-stage]');
    const s = st.getBoundingClientRect();
    const cs = getComputedStyle(st);
    const tb = document.querySelector('[data-tg-toolbar]').getBoundingClientRect();
    const hero = document.querySelector('.tg-hero .roadmap-hero-inner');
    const hcs = getComputedStyle(hero), hr = hero.getBoundingClientRect();
    const v = document.querySelector('.tg-viewport').getBoundingClientRect();
    return {
      vw: document.documentElement.clientWidth, left: s.left, width: s.width, height: s.height,
      radius: parseFloat(cs.borderTopLeftRadius) || 0, shadow: cs.boxShadow, sideBorder: (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0),
      tbLeft: tb.left, tbRight: tb.right, heroLeft: hr.left + parseFloat(hcs.paddingLeft), heroRight: hr.right - parseFloat(hcs.paddingRight),
      graph: { left: v.left - s.left, right: v.right - s.left, top: v.top - s.top, bottom: v.bottom - s.top, width: v.width },
      listHidden: getComputedStyle(document.querySelector('[data-tg-list]')).display === 'none',
    };
  });
  expect(Math.abs(lay.left) < 1 && Math.abs(lay.width - lay.vw) < 1, tag, `canvas should span the full viewport width (${lay.left}+${lay.width} of ${lay.vw})`);
  expect(lay.radius === 0 && (lay.shadow === 'none' || !lay.shadow) && lay.sideBorder === 0, tag, `canvas should have no box frame (radius ${lay.radius}, shadow ${lay.shadow}, side borders ${lay.sideBorder})`);
  expect(lay.height >= 639 && lay.height <= 841, tag, `canvas height should be clamp(640px, 100vh - 280px, 840px) (got ${lay.height})`);
  expect(Math.abs(lay.tbLeft - lay.heroLeft) < 2 && Math.abs(lay.tbRight - lay.heroRight) < 2, tag, `toolbar should align with the hero column (${JSON.stringify(lay)})`);
  expect(lay.graph.width >= lay.width * 0.75, tag, `fitted graph should spread over the wide canvas (${Math.round(lay.graph.width)} of ${lay.width}px)`);
  expect(lay.graph.left >= 0 && lay.graph.right <= lay.width && lay.graph.top >= 0 && lay.graph.bottom <= lay.height, tag, `fitted graph should not be clipped (${JSON.stringify(lay.graph)})`);
  expect(lay.listHidden, tag, 'grouped tag list should be hidden on desktop');
  const pillRows = await page.evaluate(() => new Set(Array.from(document.querySelectorAll('.tg-gpill')).map((b) => Math.round(b.getBoundingClientRect().top))).size);
  expect(pillRows === 1, tag, `group filter pills should fit on one row at 1440px (${pillRows} rows)`);
  let dw = await drawerState(page);
  expect(!dw.open && dw.aria === 'true' && !dw.visible && !dw.drawerClass, tag, `drawer should be hidden until a tag is picked (${JSON.stringify(dw)})`);
  const zoom0 = await rectOf(page, '[data-tg-zoombar]');

  // Core view: only >= 2 posts, Top-3 links, no label overlap.
  let st = await graphStats(page);
  const core = D.nodes.filter((n) => n.n >= 2).map((n) => n.id).sort();
  expect(JSON.stringify(st.ids.slice().sort()) === JSON.stringify(core), tag, `default view should show exactly the ${core.length} core tags (saw ${st.ids.length})`);
  const hub = D.nodes[0];
  expect((st.deg[hub.id] || 0) <= 3, tag, `hub ${hub.name} should keep <= 3 links (has ${st.deg[hub.id]})`);
  const over = Object.entries(st.deg).filter(([, d]) => d > 4);
  expect(over.length === 0, tag, `nodes with more than Top-3 (+1 fallback) links: ${JSON.stringify(over)}`);
  expect(st.overlaps.length === 0, tag, `overlapping labels in the core view: ${st.overlaps.slice(0, 6).join(', ')}`);
  await frameCanvas(page);
  await shot(page, `desktop-${lang}-default-${theme}`);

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
  await waitDrawer(page);
  dw = await drawerState(page);
  expect(dw.open && dw.aria === 'false' && dw.visible && dw.drawerClass, tag, `clicking a node should slide the drawer in (${JSON.stringify(dw)})`);
  expect(await page.locator('[data-tg-panel] .tg-close').count() === 1, tag, 'drawer needs a close (x) button');
  let drawer = await rectOf(page, '[data-tg-panel]');
  let stageR = await rectOf(page, '[data-tg-stage]');
  expect(drawer.right <= stageR.right && drawer.left > stageR.left + stageR.width * 0.55 && drawer.top >= stageR.top && drawer.bottom <= stageR.bottom, tag, `drawer should float on the right inside the canvas (${JSON.stringify(drawer)})`);
  expect(!intersects(await rectOf(page, '[data-tg-zoombar]'), drawer), tag, 'open drawer must not cover the zoom controls');
  expect(!intersects(await rectOf(page, `[data-tg-node="${target}"] .tg-node-dot`), drawer), tag, 'selected node must not sit under the drawer');
  await frameCanvas(page);
  await shot(page, `desktop-${lang}-selected-${theme}`);
  expect(await overflow(page) <= 0, tag, 'horizontal overflow (drawer open)');

  // x closes the drawer and the zoom controls glide back.
  await page.locator('[data-tg-panel] .tg-close').click();
  await waitDrawer(page);
  dw = await drawerState(page);
  expect(!dw.open && !dw.visible && dw.aria === 'true' && dw.selected === 0, tag, `x should close the drawer and clear the selection (${JSON.stringify(dw)})`);
  const zoom1 = await rectOf(page, '[data-tg-zoombar]');
  expect(Math.abs(zoom1.left - zoom0.left) < 1, tag, 'zoom controls should return to the corner when the drawer closes');

  // A node at the far right is panned out from under the drawer.
  const rightmost = await page.evaluate(() => {
    const vis = Array.from(document.querySelectorAll('[data-tg-node]')).filter((g) => g.getAttribute('display') !== 'none');
    vis.sort((a, b) => b.querySelector('.tg-node-dot').getBoundingClientRect().right - a.querySelector('.tg-node-dot').getBoundingClientRect().right);
    return vis[0].dataset.tgNode;
  });
  await page.locator(`[data-tg-node="${rightmost}"] .tg-node-dot`).click();
  await page.waitForTimeout(700);
  drawer = await rectOf(page, '[data-tg-panel]');
  const rDot = await rectOf(page, `[data-tg-node="${rightmost}"] .tg-node-dot`);
  stageR = await rectOf(page, '[data-tg-stage]');
  expect(!intersects(rDot, drawer) && rDot.left > stageR.left, tag, `rightmost node ${rightmost} should glide out from under the drawer (${JSON.stringify({ rDot, drawer })})`);

  // A click on empty canvas closes the drawer.
  const blank = await page.evaluate(() => {
    const s = document.querySelector('[data-tg-stage]').getBoundingClientRect();
    for (let y = s.top + 20; y < s.bottom - 20; y += 17) for (let x = s.left + 20; x < s.left + s.width * 0.5; x += 23) {
      const e = document.elementFromPoint(x, y);
      if (e && e.matches('[data-tg-svg]')) return { x, y };
    }
    return null;
  });
  expect(!!blank, tag, 'could not find an empty spot on the canvas');
  if (blank) {
    await page.mouse.click(blank.x, blank.y);
    await waitDrawer(page);
    dw = await drawerState(page);
    expect(!dw.open && dw.selected === 0, tag, `a click on empty canvas should close the drawer (${JSON.stringify(dw)})`);
  }
  await page.locator(`[data-tg-node="${target}"] .tg-node-dot`).click();
  await page.waitForTimeout(150);

  // Related tag re-targets; Escape clears.
  const relId = await page.locator('[data-tg-panel] [data-tg-goto]').first().getAttribute('data-tg-goto');
  await page.locator('[data-tg-panel] [data-tg-goto]').first().click();
  expect(await page.locator('[data-tg-detail-title]').textContent() === byId[relId].name, tag, 'a related tag should open that tag in the panel');
  await page.keyboard.press('Escape');
  await waitDrawer(page);
  dw = await drawerState(page);
  expect(!dw.open && !dw.visible && dw.selected === 0, tag, `Escape should clear the selection and close the drawer (${JSON.stringify(dw)})`);

  // Group filter.
  await page.locator('.tg-gpill[data-tg-group="rag"]').click();
  const grp = await page.evaluate((nodes) => {
    const g = Object.fromEntries(nodes.map((n) => [n.id, n.g]));
    const vis = Array.from(document.querySelectorAll('[data-tg-node]')).filter((e) => e.getAttribute('display') !== 'none');
    return { ok: vis.every((e) => (g[e.dataset.tgNode] === 'rag') !== e.classList.contains('is-dim')), pressed: document.querySelector('.tg-gpill[data-tg-group="rag"]').getAttribute('aria-pressed') };
  }, D.nodes);
  expect(grp.ok && grp.pressed === 'true', tag, 'group filter should dim every node outside the RAG group');
  await shot(page, `desktop-${lang}-group-${theme}`);
  await page.locator('.tg-gpill[data-tg-group="all"]').click();
  expect(await page.locator('.tg-node.is-dim').count() === 0, tag, '"All" should clear the group filter');

  // Show niche tags.
  await page.locator('.tg-switch').click();
  await page.waitForTimeout(800);
  st = await graphStats(page);
  expect(st.ids.length === D.nodes.length, tag, `"show niche tags" should show all ${D.nodes.length} tags (saw ${st.ids.length})`);
  expect(st.overlaps.length === 0, tag, `overlapping labels with niche tags on: ${st.overlaps.slice(0, 6).join(', ')}`);
  expect(Object.values(st.deg).every((d) => d <= 4) && (st.deg[hub.id] || 0) <= 3, tag, 'Top-3 link cap must hold with niche tags on');
  await shot(page, `desktop-${lang}-showall-${theme}`);
  await page.locator('.tg-switch').click();
  await page.waitForTimeout(700);
  expect((await graphStats(page)).ids.length === core.length, tag, 'turning niche tags off should return to the core view');

  // Search covers 1-post tags.
  for (const [q, id] of niche.map((n) => [n.name, n.id])) {
    await page.fill('[data-tg-search]', q);
    const opt = page.locator(`[data-tg-suggest] [data-tg-opt="${id}"]`);
    expect(await opt.count() === 1, tag, `search "${q}" should suggest ${id}`);
    if (id === niche[0].id) await shot(page, `desktop-${lang}-search-${theme}`);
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
    await waitDrawer(page);
    dw = await drawerState(page);
    expect(dw.open && dw.visible, tag, `picking ${id} from search should slide the drawer in`);
    expect(!intersects(await rectOf(page, `[data-tg-node="${id}"] .tg-node-dot`), await rectOf(page, '[data-tg-panel]')), tag, `${id} should be panned clear of the drawer`);
  }
  await page.keyboard.press('Escape');
  await waitDrawer(page);

  // Pan + zoom controls.
  const tfOf = () => page.locator('.tg-viewport').getAttribute('transform');
  await page.locator('[data-tg-zoom="reset"]').click();
  await page.waitForTimeout(650);
  const tf0 = await tfOf();
  const sr = await rectOf(page, '[data-tg-stage]');
  const pan = await page.evaluate(() => {
    const s = document.querySelector('[data-tg-stage]').getBoundingClientRect();
    for (let y = s.top + 20; y < s.bottom - 20; y += 17) for (let x = s.left + 20; x < s.right - 80; x += 23) {
      const e = document.elementFromPoint(x, y);
      if (e && e.matches('[data-tg-svg]')) return { x, y };
    }
    return null;
  });
  if (pan) {
    await page.mouse.move(pan.x, pan.y);
    await page.mouse.down();
    await page.mouse.move(pan.x + 60, pan.y + 30, { steps: 6 });
    await page.mouse.up();
  }
  const tfPan = await tfOf();
  expect(!!pan && tfPan !== tf0 && (await drawerState(page)).selected === 0, tag, 'dragging the canvas should pan it (and not select anything)');
  await page.locator('[data-tg-zoom="in"]').click();
  const tf1 = await tfOf();
  await page.locator('[data-tg-zoom="out"]').click();
  const tfOut = await tfOf();
  await page.locator('[data-tg-zoom="reset"]').click();
  await page.waitForTimeout(650);
  const tf2 = await tfOf();
  expect(tf1 !== tfPan && tfOut !== tf1 && tf2 === tf0, tag, `zoom in / out should change the view and reset should refit it (${tf0} -> ${tf2})`);
  expect(sr.width > 0, tag, 'canvas rect');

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
  await shot(page, `mobile-${lang}-list-${theme}`);

  // Search filters the list and suggests niche tags.
  const mNiche = nicheTags(D)[1];
  await page.fill('[data-tg-search]', mNiche.name.toLowerCase());
  expect(await page.locator(`[data-tg-suggest] [data-tg-opt="${mNiche.id}"]`).count() === 1, tag, `mobile search should suggest the 1-post tag ${mNiche.name}`);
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
  await shot(page, `mobile-${lang}-list-open-${theme}`);
  expect(await overflow(page) <= 0, tag, 'horizontal overflow (inline panel)');

  // Graph tab.
  await page.locator(`[data-tg-chip="${target}"]`).click();
  await page.locator('[data-tg-tab="graph"]').click();
  await page.waitForTimeout(250);
  expect(await vis('[data-tg-stage]') && !(await vis('[data-tg-list]')), tag, 'graph tab should show the canvas and hide the list');
  const ms = await page.evaluate(() => { const r = document.querySelector('[data-tg-stage]').getBoundingClientRect(); return { left: r.left, width: r.width, vw: document.documentElement.clientWidth }; });
  expect(Math.abs(ms.left) < 1 && Math.abs(ms.width - ms.vw) < 1, tag, `mobile canvas should run edge to edge (${JSON.stringify(ms)})`);
  expect(await page.locator('[data-tg-panel]').evaluate((p) => p.hidden) === true, tag, 'no post card under the graph until a node is tapped');
  await page.evaluate(() => {
    const head = document.querySelector('.site-header');
    const t = document.querySelector('.tg-tabs').getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + t.top - (head ? head.getBoundingClientRect().height : 0) - 8, behavior: 'instant' });
  });
  await page.waitForTimeout(400);
  await shot(page, `mobile-${lang}-graph-${theme}`);
  expect(await page.locator('[data-tg-tab="graph"]').getAttribute('aria-selected') === 'true', tag, 'graph tab should be selected');
  await page.keyboard.press('Escape');
  await page.locator('[data-tg-node="large-language-model"] .tg-node-dot').click();
  await page.waitForTimeout(200);
  expect(await page.locator('[data-tg-detail-title]').textContent().catch(() => '') === byId['large-language-model'].name, tag, 'tapping a node on the mobile graph should open it below');
  const card = await page.evaluate(() => {
    const p = document.querySelector('[data-tg-panel]'), s = document.querySelector('[data-tg-stage]').getBoundingClientRect(), r = p.getBoundingClientRect();
    return { below: r.top >= s.bottom - 1, inside: r.left >= 0 && r.right <= document.documentElement.clientWidth, close: !!p.querySelector('.tg-close'), visible: !p.hidden && r.height > 0 };
  });
  expect(card.below && card.inside && card.close && card.visible, tag, `tapped node should open a compact card under the canvas with a close button (${JSON.stringify(card)})`);
  await page.evaluate(() => {
    const head = document.querySelector('.site-header');
    const s = document.querySelector('[data-tg-stage]').getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + s.top - (head ? head.getBoundingClientRect().height : 0), behavior: 'instant' });
  });
  await page.waitForTimeout(400);
  await shot(page, `mobile-${lang}-selected-${theme}`);
  expect(await overflow(page) <= 0, tag, 'horizontal overflow (graph)');
  await page.locator('[data-tg-panel] .tg-close').click();
  await page.waitForTimeout(150);
  expect(await page.locator('[data-tg-panel]').evaluate((p) => p.hidden) && await page.locator('.tg-node.is-selected').count() === 0, tag, 'close button should dismiss the mobile card');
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
