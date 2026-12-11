/*
 * DataSci Ocean — /tags/ interactive knowledge graph.
 *
 * Data: the static JSON that layouts/tags/taxonomy.html embeds at build time
 *   (posts, nodes with post indexes, co-occurrence edges with a smoothed Jaccard weight).
 * Anti-hairball rules:
 *   - only the visible node set is laid out; each node keeps at most its Top-3 strongest links
 *     (greedy by weight, so the 78-post "Large Language Model" hub cannot turn into a starburst);
 *   - the force layout is run synchronously and deterministically (seeded) before the first paint,
 *     with label-aware rectangle collision, so nothing jitters and no label overlaps another;
 *   - core nodes (>= 2 posts) by default; "Show niche tags" warm-starts a second layout from the
 *     first one and animates the move; search always covers every tag.
 * Desktop (>= 900px): a full-bleed canvas; the explorer is a floating glass drawer that slides in from
 *   the right only while a tag is selected (x / Esc / a click on empty canvas closes it). The zoom
 *   controls shift left with the drawer and a selected node is panned out from under it.
 * Mobile: grouped tag list by default, graph on a tab with a compact post card under the canvas.
 * Colours come from CSS variables, so the light / dark theme switch needs no repaint.
 */
(function () {
  'use strict';

  var root = document.querySelector('[data-tag-graph]');
  if (!root) return;
  var D;
  try { D = JSON.parse(root.querySelector('[data-tg-data]').textContent); } catch (e) { return; }
  if (!D || !D.nodes || !D.nodes.length) return;

  var I = D.i18n || {};
  var SVGNS = 'http://www.w3.org/2000/svg';
  var MAX_LINKS = 3;
  var CORE_MIN = 2;

  var svg = root.querySelector('[data-tg-svg]');
  var stage = root.querySelector('[data-tg-stage]');
  var panel = root.querySelector('[data-tg-panel]');
  var panelHome = panel.parentNode;
  var searchInput = root.querySelector('[data-tg-search]');
  var suggest = root.querySelector('[data-tg-suggest]');
  var showAllBox = root.querySelector('[data-tg-showall]');
  var listEl = root.querySelector('[data-tg-list]');
  var mq = window.matchMedia('(max-width: 899.98px)');

  /* ---------- helpers ---------- */
  function fmt(s, o) { return String(s || '').replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function postsN(n) { return n === 1 && I.postsOne ? I.postsOne : fmt(I.posts, { n: n }); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function seeded(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fmtDate(d) {
    if (D.lang !== 'en') return d;
    try {
      var p = d.split('-');
      return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
    } catch (e) { return d; }
  }

  /* ---------- model ---------- */
  var byId = {};
  D.nodes.forEach(function (n) { byId[n.id] = n; });
  var groupTitle = {};
  (D.groups || []).forEach(function (g) { groupTitle[g.id] = g.title; });
  var adj = {};
  D.nodes.forEach(function (n) { adj[n.id] = []; });
  D.edges.forEach(function (e) {
    if (!byId[e.s] || !byId[e.t]) return;
    adj[e.s].push({ id: e.t, w: e.w, c: e.c });
    adj[e.t].push({ id: e.s, w: e.w, c: e.c });
  });
  Object.keys(adj).forEach(function (k) { adj[k].sort(function (a, b) { return b.w - a.w || b.c - a.c; }); });

  var state = {
    showAll: false,
    group: 'all',
    selected: null,
    hover: null,
    query: '',
    view: 'list',
    t: { k: 1, x: 0, y: 0 },
    userMoved: false,
  };

  function isVisible(n) { return state.showAll || n.n >= CORE_MIN; }
  function visibleNodes() { return D.nodes.filter(isVisible); }

  /* Greedy Top-K: strongest edges first, each node accepts at most MAX_LINKS; a node left with no
     link but with candidates gets its single best one, so no topic floats away unexplained. */
  function pruneEdges(vis) {
    var on = {};
    vis.forEach(function (n) { on[n.id] = true; });
    var cand = D.edges.filter(function (e) { return on[e.s] && on[e.t]; })
      .sort(function (a, b) { return b.w - a.w || b.c - a.c || (a.s + a.t < b.s + b.t ? -1 : 1); });
    var deg = {};
    var kept = [];
    cand.forEach(function (e) {
      if ((deg[e.s] || 0) < MAX_LINKS && (deg[e.t] || 0) < MAX_LINKS) {
        kept.push(e); deg[e.s] = (deg[e.s] || 0) + 1; deg[e.t] = (deg[e.t] || 0) + 1;
      }
    });
    vis.forEach(function (n) {
      if (deg[n.id]) return;
      for (var i = 0; i < cand.length; i++) {
        var e = cand[i];
        if (e.s === n.id || e.t === n.id) { kept.push(e); deg[e.s] = (deg[e.s] || 0) + 1; deg[e.t] = (deg[e.t] || 0) + 1; break; }
      }
    });
    return kept;
  }

  /* ---------- geometry ---------- */
  function radius(n) { return 5 + 2.9 * Math.sqrt(n.n); }
  function fontSize(n) { return 11.5 + Math.min(3.5, 0.95 * Math.log2(n.n)); }
  function wrapLabel(name) {
    if (name.length <= 15) return [name];
    var best = null;
    for (var i = 1; i < name.length - 1; i++) {
      if (name[i] !== ' ') continue;
      var a = name.slice(0, i), b = name.slice(i + 1);
      var score = Math.max(a.length, b.length);
      if (!best || score < best.score) best = { score: score, lines: [a, b] };
    }
    return best ? best.lines : [name];
  }
  var measureCtx = document.createElement('canvas').getContext('2d');
  function textWidth(s, fs, weight) {
    measureCtx.font = weight + ' ' + fs + 'px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "PingFang TC", "Segoe UI", sans-serif';
    return measureCtx.measureText(s).width * 1.06;
  }
  var geo = {};
  function buildGeo() { D.nodes.forEach(function (n) {
    var fs = fontSize(n);
    var weight = n.n >= 5 ? 700 : 600;
    var lines = wrapLabel(n.name);
    var lw = Math.max.apply(null, lines.map(function (l) { return textWidth(l, fs, weight); }));
    var r = radius(n);
    var lh = fs * 1.18;
    geo[n.id] = {
      r: r, fs: fs, weight: weight, lines: lines, lh: lh,
      w: Math.max(2 * r, lw) + 14,              // collision box width (label + breathing room)
      top: r + 6,                               // box extends this far above the centre
      bottom: r + 10 + lh * lines.length + 6,    // ...and this far below (label under the dot)
    };
  }); }

  /* Group anchors: the LLM family sits in the middle (it touches everything), the rest on a ring
     ordered so neighbouring groups are the ones that share most posts. */
  var ANCHORS = {
    llm: [0, 0],
    agent: [-400, -150],
    memory: [10, -240],
    rag: [420, -140],
    eval: [420, 180],
    foundations: [-40, 270],
    other: [-440, 200],
  };
  /* Horizontal stretch for wide canvases: the full-bleed desktop stage is much wider than tall, so the
     group anchors spread out and the x-centring pull relaxes (1 = the compact phone layout). */
  var stretch = 1;
  function anchor(n) { var a = ANCHORS[n.g] || ANCHORS.other; return [a[0] * stretch, a[1]]; }

  function layout(vis, edges, init, startAlpha) {
    var rnd = seeded(20251208);
    var P = vis.map(function (n) {
      var a = anchor(n), g = geo[n.id], p = init && init[n.id];
      return { id: n.id, n: n, g: g, x: p ? p.x : a[0] + (rnd() - 0.5) * 160 * stretch, y: p ? p.y : a[1] + (rnd() - 0.5) * 120, a: a, fixedInit: !!p };
    });
    var idx = {};
    P.forEach(function (p, i) { idx[p.id] = i; });
    // place brand-new nodes next to their strongest already-placed neighbour
    if (init) {
      P.forEach(function (p) {
        if (p.fixedInit) return;
        var best = (adj[p.id] || []).find(function (x) { return idx[x.id] != null && P[idx[x.id]].fixedInit; });
        if (best) { var q = P[idx[best.id]]; var ang = rnd() * Math.PI * 2; p.x = q.x + Math.cos(ang) * 90; p.y = q.y + Math.sin(ang) * 70; }
      });
    }
    var E = edges.map(function (e) { return { a: P[idx[e.s]], b: P[idx[e.t]], w: e.w }; });
    var N = P.length;
    var iters = 420;
    var a0 = startAlpha || 1;

    function collide(strength) {
      var moved = 0;
      for (var i = 0; i < N; i++) {
        var p = P[i];
        for (var j = i + 1; j < N; j++) {
          var q = P[j];
          var pcx = p.x, pcy = p.y + (p.g.bottom - p.g.top) / 2;
          var qcx = q.x, qcy = q.y + (q.g.bottom - q.g.top) / 2;
          var ox = (p.g.w + q.g.w) / 2 - Math.abs(pcx - qcx);
          var oy = (p.g.top + p.g.bottom + q.g.top + q.g.bottom) / 2 - Math.abs(pcy - qcy);
          if (ox > 0 && oy > 0) {
            moved++;
            if (ox < oy) {
              var sx = (pcx < qcx ? -1 : 1) * ox * 0.5 * strength;
              p.x += sx; q.x -= sx;
            } else {
              var sy = (pcy < qcy ? -1 : 1) * oy * 0.5 * strength;
              p.y += sy; q.y -= sy;
            }
          }
        }
      }
      return moved;
    }

    for (var it = 0; it < iters; it++) {
      var alpha = Math.max(0.02, a0 * (1 - it / iters));
      var dx, dy, d2, d, f, i, j, p, q;
      for (i = 0; i < N; i++) { P[i].fx = 0; P[i].fy = 0; }
      for (i = 0; i < N; i++) {
        p = P[i];
        for (j = i + 1; j < N; j++) {
          q = P[j];
          dx = p.x - q.x; dy = p.y - q.y; d2 = dx * dx + dy * dy;
          if (d2 < 1) { dx = (rnd() - 0.5); dy = (rnd() - 0.5); d2 = 1; }
          f = 5200 / d2;
          d = Math.sqrt(d2);
          p.fx += dx / d * f; p.fy += dy / d * f; q.fx -= dx / d * f; q.fy -= dy / d * f;
        }
      }
      E.forEach(function (e) {
        var ddx = e.b.x - e.a.x, ddy = e.b.y - e.a.y;
        var dd = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
        var L = 62 + e.a.g.r + e.b.g.r + 60 * (1 - Math.min(1, e.w * 2));
        var ff = (dd - L) * 0.05 * (0.5 + Math.min(1, e.w * 2));
        e.a.fx += ddx / dd * ff; e.a.fy += ddy / dd * ff; e.b.fx -= ddx / dd * ff; e.b.fy -= ddy / dd * ff;
      });
      for (i = 0; i < N; i++) {
        p = P[i];
        var gk = p.n.g === 'other' ? 0.02 : 0.035;
        p.fx += (p.a[0] - p.x) * gk; p.fy += (p.a[1] - p.y) * gk;
        p.fx += -p.x * 0.0025 / (stretch * stretch); p.fy += -p.y * 0.008;
        var step = Math.sqrt(p.fx * p.fx + p.fy * p.fy);
        var cap = 26 * alpha + 1;
        var s = step > cap ? cap / step : 1;
        p.x += p.fx * s * alpha; p.y += p.fy * s * alpha;
      }
      if (it > iters * 0.35) collide(0.7);
    }
    for (var k = 0; k < 400; k++) { if (!collide(1)) break; }
    var out = {};
    P.forEach(function (p) { out[p.id] = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }; });
    return out;
  }

  var layouts = {};
  function currentLayout() {
    var key = state.showAll ? 'all' : 'core';
    if (!layouts[key]) {
      var vis = visibleNodes();
      var edges = pruneEdges(vis);
      var pos = key === 'all' ? layout(vis, edges, (layouts.core || getCore()).pos, 0.55) : layout(vis, edges, null, 1);
      layouts[key] = { vis: vis, edges: edges, pos: pos };
    }
    return layouts[key];
  }
  function getCore() {
    var was = state.showAll;
    state.showAll = false;
    var l = currentLayout();
    state.showAll = was;
    return l;
  }

  /* ---------- SVG rendering ---------- */
  var vp = el('g', { class: 'tg-viewport' });
  var gEdges = el('g', { class: 'tg-edges' });
  var gNodes = el('g', { class: 'tg-nodes' });
  vp.appendChild(gEdges); vp.appendChild(gNodes);
  svg.appendChild(vp);
  var nodeEls = {};
  var edgeEls = [];
  var shownPos = {};
  var litEdges = {};

  function makeNode(n) {
    var g = geo[n.id];
    var ge = el('g', {
      class: 'tg-node' + (n.n < CORE_MIN ? ' is-niche' : ''),
      'data-tg-node': n.id,
      'data-g': n.g,
      tabindex: '0',
      role: 'button',
      'aria-label': n.n === 1 ? n.name + ' · ' + postsN(1) : fmt(I.nodeLabel, { name: n.name, n: n.n }),
    });
    ge.appendChild(el('circle', { class: 'tg-node-ring', r: g.r + 5 }));
    ge.appendChild(el('circle', { class: 'tg-node-dot', r: g.r }));
    var t = el('text', { class: 'tg-node-label', 'text-anchor': 'middle', style: 'font-size:' + g.fs.toFixed(1) + 'px;font-weight:' + g.weight });
    g.lines.forEach(function (line, i) {
      var ts = el('tspan', { x: 0, y: (g.r + 9 + g.fs * 0.92 + i * g.lh).toFixed(1) });
      ts.textContent = line;
      t.appendChild(ts);
    });
    ge.appendChild(t);
    gNodes.appendChild(ge);
    nodeEls[n.id] = ge;
    return ge;
  }

  function placeNode(id, p) {
    nodeEls[id].setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ')');
  }

  var anim = null;
  function render(animate) {
    var L = currentLayout();
    var on = {};
    L.vis.forEach(function (n) { on[n.id] = true; if (!nodeEls[n.id]) makeNode(n); });
    // edges
    gEdges.textContent = '';
    edgeEls = L.edges.map(function (e) {
      var ln = el('line', { class: 'tg-edge', 'data-s': e.s, 'data-t': e.t });
      ln.style.strokeWidth = (1 + Math.min(1, e.w * 2.2) * 2.6).toFixed(2) + 'px';
      gEdges.appendChild(ln);
      return { el: ln, s: e.s, t: e.t };
    });
    Object.keys(nodeEls).forEach(function (id) {
      var ge = nodeEls[id];
      if (on[id]) { ge.removeAttribute('display'); ge.setAttribute('tabindex', '0'); }
      else { ge.setAttribute('display', 'none'); ge.setAttribute('tabindex', '-1'); }
    });
    var from = {};
    L.vis.forEach(function (n) { from[n.id] = shownPos[n.id] || L.pos[n.id]; });
    if (anim) cancelAnimationFrame(anim);
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduce) { L.vis.forEach(function (n) { shownPos[n.id] = L.pos[n.id]; }); draw(L); return; }
    var t0 = performance.now(), dur = 520;
    L.vis.forEach(function (n) { if (!shownPos[n.id]) nodeEls[n.id].classList.add('is-entering'); });
    function frame(now) {
      var k = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      L.vis.forEach(function (n) {
        var a = from[n.id], b = L.pos[n.id];
        shownPos[n.id] = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
      });
      draw(L);
      if (k < 1) anim = requestAnimationFrame(frame);
      else { anim = null; L.vis.forEach(function (n) { nodeEls[n.id].classList.remove('is-entering'); }); }
    }
    anim = requestAnimationFrame(frame);
  }

  function draw(L) {
    L.vis.forEach(function (n) { placeNode(n.id, shownPos[n.id]); });
    edgeEls.forEach(function (e) {
      var a = shownPos[e.s], b = shownPos[e.t];
      e.el.setAttribute('x1', a.x.toFixed(1)); e.el.setAttribute('y1', a.y.toFixed(1));
      e.el.setAttribute('x2', b.x.toFixed(1)); e.el.setAttribute('y2', b.y.toFixed(1));
    });
    applyClasses();
  }

  /* ---------- highlight / dimming ---------- */
  function neighbours(id) {
    var L = currentLayout(), set = {};
    L.edges.forEach(function (e) { if (e.s === id) set[e.t] = true; if (e.t === id) set[e.s] = true; });
    return set;
  }
  function matches(n, q) { return q && n.name.toLowerCase().indexOf(q) >= 0; }

  function applyClasses() {
    var focus = state.hover || state.selected;
    var q = state.query.trim().toLowerCase();
    var nb = focus ? neighbours(focus) : {};
    var groupOn = state.group !== 'all';
    svg.classList.toggle('has-focus', !!focus);
    svg.classList.toggle('has-filter', !focus && (groupOn || !!q));
    if (focus && byId[focus]) svg.style.setProperty('--tg-focus', 'var(--tg-c-' + byId[focus].g + ')');
    Object.keys(nodeEls).forEach(function (id) {
      var ge = nodeEls[id], n = byId[id];
      var lit = focus ? (id === focus || !!nb[id]) : true;
      var pass = (!groupOn || n.g === state.group) && (!q || matches(n, q));
      ge.classList.toggle('is-focus', id === focus);
      ge.classList.toggle('is-selected', id === state.selected);
      ge.classList.toggle('is-lit', !!focus && lit);
      ge.classList.toggle('is-dim', focus ? !lit : !pass);
      ge.classList.toggle('is-match', !focus && !!q && matches(n, q));
    });
    edgeEls.forEach(function (e) {
      var lit = !!focus && (e.s === focus || e.t === focus);
      var pass = !focus && (!groupOn || (byId[e.s].g === state.group && byId[e.t].g === state.group)) && !q;
      e.el.classList.toggle('is-lit', lit);
      e.el.classList.toggle('is-dim', focus ? !lit : (groupOn || !!q) && !pass);
    });
  }

  /* ---------- pan & zoom ---------- */
  function applyTransform() {
    vp.setAttribute('transform', 'translate(' + state.t.x.toFixed(1) + ',' + state.t.y.toFixed(1) + ') scale(' + state.t.k.toFixed(4) + ')');
  }
  function bounds() {
    var L = currentLayout(), b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    L.vis.forEach(function (n) {
      var p = L.pos[n.id], g = geo[n.id];
      b.x0 = Math.min(b.x0, p.x - g.w / 2); b.x1 = Math.max(b.x1, p.x + g.w / 2);
      b.y0 = Math.min(b.y0, p.y - g.top); b.y1 = Math.max(b.y1, p.y + g.bottom);
    });
    return b;
  }
  /* Width of the canvas not covered by the open drawer (desktop only). */
  function drawerOpen() { return !mq.matches && panel.classList.contains('is-open'); }
  function freeWidth() {
    var W = stage.clientWidth;
    if (!drawerOpen()) return W;
    // offsetLeft ignores the slide-in transform, so this is right even mid-animation.
    return Math.max(W * 0.4, Math.min(W, panel.offsetLeft - stage.offsetLeft - 12));
  }
  function computeFit() {
    var W = freeWidth(), H = stage.clientHeight;
    if (!W || !H) return null;
    var b = bounds(), padX = W < 600 ? 14 : 56, padY = W < 600 ? 14 : 30;
    var k = Math.min((W - padX * 2) / (b.x1 - b.x0), (H - padY * 2 - 26) / (b.y1 - b.y0));
    k = Math.max(0.3, Math.min(1.5, k));
    var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    if (W < 600 && k < 0.62) {
      // Phones: a fully fitted graph is unreadably small; keep labels legible around the hub and let the reader pan.
      k = 0.62;
      var hub = currentLayout().pos[D.nodes[0].id];
      if (hub) cx = hub.x;
    }
    return { k: k, x: W / 2 - cx * k, y: (H - 26) / 2 - cy * k };
  }
  function fit() {
    var t = computeFit();
    if (!t) return;
    state.t = t;
    state.userMoved = false;
    applyTransform();
  }
  var tweenRaf = null;
  function tweenTo(to, dur) {
    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { state.t = to; applyTransform(); return; }
    var from = { k: state.t.k, x: state.t.x, y: state.t.y }, t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, (now - t0) / (dur || 520)), e = 1 - Math.pow(1 - k, 3);
      state.t = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      applyTransform();
      tweenRaf = k < 1 ? requestAnimationFrame(step) : null;
    })(t0);
  }
  function zoomAt(f, cx, cy) {
    if (tweenRaf) { cancelAnimationFrame(tweenRaf); tweenRaf = null; }
    var k = Math.max(0.3, Math.min(3.2, state.t.k * f));
    f = k / state.t.k;
    state.t = { k: k, x: cx - (cx - state.t.x) * f, y: cy - (cy - state.t.y) * f };
    state.userMoved = true;
    applyTransform();
  }
  /* Keep a node (and its label) inside the visible part of the canvas: on desktop that is the area
     left of the open drawer, so a node clicked near the right edge glides out from under it. */
  function ensureInView(id) {
    var p = currentLayout().pos[id], g = geo[id];
    if (!p || !g) return;
    var W = freeWidth(), H = stage.clientHeight, k = state.t.k;
    var mx = Math.max(56, g.w / 2 * k + 24), top = 48, bottom = Math.max(72, g.bottom * k + 40);
    var sx = p.x * k + state.t.x, sy = p.y * k + state.t.y;
    var dx = 0, dy = 0;
    if (sx < mx) dx = mx - sx; else if (sx > W - mx) dx = W - mx - sx;
    if (sy < top) dy = top - sy; else if (sy > H - bottom) dy = H - bottom - sy;
    if (mx * 2 > W) dx = W / 2 - sx;
    if (!dx && !dy) return;
    tweenTo({ k: k, x: state.t.x + dx, y: state.t.y + dy }, 420);
  }

  svg.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return; // plain wheel keeps scrolling the page
    e.preventDefault();
    var r = svg.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.0035), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  root.querySelectorAll('[data-tg-zoom]').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = b.getAttribute('data-tg-zoom');
      if (m === 'reset') { fitAnimated(); return; }
      zoomAt(m === 'in' ? 1.25 : 0.8, freeWidth() / 2, stage.clientHeight / 2);
    });
  });

  var pointers = {};
  var drag = null;
  function nodeFrom(target) {
    var g = target && target.closest ? target.closest('[data-tg-node]') : null;
    return g ? g.getAttribute('data-tg-node') : null;
  }
  svg.addEventListener('pointerdown', function (e) {
    if (e.button && e.button !== 0) return;
    if (tweenRaf) { cancelAnimationFrame(tweenRaf); tweenRaf = null; }
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { svg.setPointerCapture(e.pointerId); } catch (err) {}
    var ids = Object.keys(pointers);
    if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      drag = { pinch: Math.hypot(a.x - b.x, a.y - b.y), moved: true };
    } else {
      drag = { x: e.clientX, y: e.clientY, tx: state.t.x, ty: state.t.y, moved: false, node: nodeFrom(e.target) };
    }
  });
  svg.addEventListener('pointermove', function (e) {
    if (!pointers[e.pointerId] || !drag) return;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(pointers);
    if (ids.length === 2 && drag.pinch) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      var r = svg.getBoundingClientRect();
      zoomAt(d / drag.pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      drag.pinch = d;
      return;
    }
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; svg.classList.add('is-panning'); }
    if (drag.moved) {
      state.t.x = drag.tx + dx; state.t.y = drag.ty + dy; state.userMoved = true;
      applyTransform();
    }
  });
  function endPointer(e) {
    if (!pointers[e.pointerId]) return;
    delete pointers[e.pointerId];
    if (Object.keys(pointers).length) return;
    svg.classList.remove('is-panning');
    if (drag && !drag.moved && e.type === 'pointerup') {
      var id = drag.node;
      if (id) select(id === state.selected ? null : id, { from: 'graph' });
      else if (state.selected) select(null);
    }
    drag = null;
  }
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);

  svg.addEventListener('pointerover', function (e) {
    if (e.pointerType !== 'mouse' || drag) return;
    var id = nodeFrom(e.target);
    if (id && id !== state.hover) { state.hover = id; applyClasses(); }
  });
  svg.addEventListener('pointerout', function (e) {
    if (e.pointerType !== 'mouse') return;
    var to = nodeFrom(e.relatedTarget);
    if (state.hover && to !== state.hover) { state.hover = to; applyClasses(); }
  });
  svg.addEventListener('focusin', function (e) { var id = nodeFrom(e.target); if (id) { state.hover = id; applyClasses(); } });
  svg.addEventListener('focusout', function () { state.hover = null; applyClasses(); });
  svg.addEventListener('keydown', function (e) {
    var id = nodeFrom(e.target);
    if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(id === state.selected ? null : id, { from: 'graph' }); }
  });

  /* ---------- explorer panel ---------- */
  function dot(g) { return '<span class="tg-dot" data-g="' + esc(g) + '" aria-hidden="true"></span>'; }
  function tagChip(n, extra) {
    return '<button type="button" class="tg-rel" data-tg-goto="' + esc(n.id) + '" data-g="' + esc(n.g) + '">' + dot(n.g) +
      '<span>' + esc(n.name) + '</span><span class="tg-rel-n">' + n.n + '</span>' + (extra || '') + '</button>';
  }

  function renderDetail(n) {
    var rel = (adj[n.id] || []).slice(0, 8).map(function (x) { return byId[x.id]; });
    var posts = n.p.map(function (i) { return D.posts[i]; });
    return '<div class="tg-panel-head">' + dot(n.g) + '<h2 class="tg-panel-title" data-tg-detail-title>' + esc(n.name) + '</h2>' +
      '<button type="button" class="tg-close" data-tg-clear aria-label="' + esc(I.close) + '" title="' + esc(I.close) + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<p class="tg-panel-meta"><span>' + esc(postsN(n.n)) + '</span><span aria-hidden="true">·</span><span>' + esc(groupTitle[n.g] || '') + '</span>' +
      '<span aria-hidden="true">·</span><a href="' + esc(n.url) + '">' + esc(I.tagPage) + ' →</a></p>' +
      (rel.length ? '<h3 class="tg-sub">' + esc(I.related) + '</h3><div class="tg-rels">' + rel.map(function (r) { return tagChip(r); }).join('') + '</div>' : '') +
      '<h3 class="tg-sub">' + esc(I.postsHead) + '</h3><ol class="tg-posts">' +
      posts.map(function (p) {
        return '<li><a class="tg-post" href="' + esc(p.u) + '"><span class="tg-post-title">' + esc(p.t) + '</span>' +
          '<span class="tg-post-meta"><span class="tg-lv">Lv.' + esc(p.lv) + '</span><time datetime="' + esc(p.d) + '">' + esc(fmtDate(p.d)) + '</time></span>' +
          (p.s ? '<span class="tg-post-desc">' + esc(p.s) + '</span>' : '') + '</a></li>';
      }).join('') + '</ol>' +
      '<p class="tg-panel-tip">' + esc(I.tip) + '</p>';
  }

  /* The drawer only exists while a tag is selected. On close its last content stays in place so it
     can slide out; it is inert and aria-hidden meanwhile. */
  function renderPanel() {
    var n = state.selected && byId[state.selected];
    if (n) { panel.innerHTML = renderDetail(n); panel.scrollTop = 0; }
    panel.classList.toggle('is-open', !!n);
    panel.setAttribute('aria-hidden', n ? 'false' : 'true');
    if ('inert' in panel) panel.inert = !n;
    root.classList.toggle('tg-drawer-open', !!n);
    placePanel();
  }

  /* Mobile list view: the panel opens right under the group that holds the selected tag. */
  function placePanel() {
    var mobileList = mq.matches && state.view === 'list';
    if (mobileList && state.selected) {
      var sec = listEl.querySelector('[data-tg-list-group="' + byId[state.selected].g + '"]');
      if (sec && panel.parentNode !== sec) sec.appendChild(panel);
    } else if (panel.parentNode !== panelHome) {
      panelHome.appendChild(panel);
    }
    panel.hidden = mq.matches && !state.selected;
    listEl.querySelectorAll('[data-tg-chip]').forEach(function (c) {
      var on = c.getAttribute('data-tg-chip') === state.selected;
      c.classList.toggle('is-active', on);
      c.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
  }

  var toastTimer = null;
  function toast(msg) {
    var t = root.querySelector('.tg-toast');
    if (!t) { t = document.createElement('p'); t.className = 'tg-toast'; t.setAttribute('role', 'status'); stage.appendChild(t); }
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-on'); }, 2200);
  }

  function select(id, opts) {
    opts = opts || {};
    if (id && !byId[id]) id = null;
    if (id && !isVisible(byId[id])) { setShowAll(true); toast(I.hiddenHint); }
    if (id && state.group !== 'all' && byId[id].g !== state.group) setGroup('all', true);
    var wasOpen = !!state.selected;
    state.selected = id;
    state.hover = null;
    // Site-wide AI assistant (chat.js) reads the selected tag as page_context.selected_tag.
    try { window.dispatchEvent(new CustomEvent('dso:tag-select', { detail: { id: id || '', name: id ? byId[id].name : '' } })); } catch (e) { /* old browsers */ }
    applyClasses();
    renderPanel();
    if (!id && wasOpen && document.activeElement && panel.contains(document.activeElement)) {
      var ne = opts.focusBack && nodeEls[opts.focusBack];
      if (ne) ne.focus({ preventScroll: true }); else document.activeElement.blur();
    }
    if (id && !(mq.matches && state.view === 'list')) ensureInView(id);
    if (id && mq.matches && state.view === 'graph' && opts.from === 'graph') {
      requestAnimationFrame(function () {
        var r = panel.getBoundingClientRect();
        if (r.bottom > window.innerHeight) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
    if (id && mq.matches && state.view === 'list' && opts.from !== 'chip-same') {
      var chip = listEl.querySelector('[data-tg-chip="' + id + '"]');
      if (chip && opts.scroll !== false) chip.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  panel.addEventListener('click', function (e) {
    var go = e.target.closest('[data-tg-goto]');
    if (go) { select(go.getAttribute('data-tg-goto')); return; }
    // Keyboard activation (detail 0) returns focus to the node; a mouse click just closes.
    if (e.target.closest('[data-tg-clear]')) select(null, { focusBack: e.detail === 0 ? state.selected : null });
  });

  /* ---------- toolbar: groups, niche toggle, search ---------- */
  function setGroup(g, silent) {
    state.group = g;
    root.querySelectorAll('[data-tg-group]').forEach(function (b) {
      var on = b.getAttribute('data-tg-group') === g;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    filterList();
    if (silent) return;
    if (state.selected && g !== 'all' && byId[state.selected].g !== g) { select(null); return; }
    applyClasses();
  }
  root.querySelectorAll('[data-tg-group]').forEach(function (b) {
    b.addEventListener('click', function () {
      var g = b.getAttribute('data-tg-group');
      setGroup(g === state.group && g !== 'all' ? 'all' : g);
    });
  });

  function setShowAll(on) {
    if (state.showAll === on) return;
    state.showAll = on;
    showAllBox.checked = on;
    root.classList.toggle('tg-show-all', on);
    render(true);
    if (!state.userMoved) fitAnimated();
  }
  function fitAnimated() {
    var to = computeFit();
    if (!to) return;
    state.userMoved = false;
    tweenTo(to, 520);
  }
  showAllBox.addEventListener('change', function () {
    setShowAll(showAllBox.checked);
    if (!showAllBox.checked && state.selected && !isVisible(byId[state.selected])) select(null);
  });

  function filterList() {
    var q = state.query.trim().toLowerCase();
    listEl.querySelectorAll('[data-tg-list-group]').forEach(function (sec) {
      var g = sec.getAttribute('data-tg-list-group');
      var any = false;
      sec.querySelectorAll('[data-tg-chip]').forEach(function (c) {
        var ok = !q || matches(byId[c.getAttribute('data-tg-chip')], q);
        c.hidden = !ok;
        if (ok) any = true;
      });
      sec.hidden = (state.group !== 'all' && g !== state.group) || !any;
    });
  }

  var sugIdx = -1;
  var sugItems = [];
  function searchTags(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    var hits = D.nodes.filter(function (n) { return matches(n, q); });
    hits.sort(function (a, b) {
      var pa = a.name.toLowerCase().indexOf(q) === 0 ? 0 : 1, pb = b.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      return pa - pb || b.n - a.n || (a.name < b.name ? -1 : 1);
    });
    return hits.slice(0, 8);
  }
  function openSuggest() {
    sugItems = searchTags(state.query);
    sugIdx = -1;
    if (!state.query.trim()) { closeSuggest(); return; }
    suggest.innerHTML = sugItems.length ? sugItems.map(function (n, i) {
      return '<li role="option" id="tg-opt-' + i + '" class="tg-opt" data-tg-opt="' + esc(n.id) + '" aria-selected="false">' + dot(n.g) +
        '<span class="tg-opt-name">' + esc(n.name) + '</span>' + (n.n < CORE_MIN ? '<span class="tg-niche">' + esc(I.niche) + '</span>' : '') +
        '<span class="tg-opt-n">' + esc(postsN(n.n)) + '</span></li>';
    }).join('') : '<li class="tg-opt-empty" role="presentation">' + esc(I.searchEmpty) + '</li>';
    suggest.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
  }
  function closeSuggest() {
    suggest.hidden = true;
    searchInput.setAttribute('aria-expanded', 'false');
    searchInput.removeAttribute('aria-activedescendant');
  }
  function markOpt() {
    suggest.querySelectorAll('[data-tg-opt]').forEach(function (o, i) {
      o.setAttribute('aria-selected', i === sugIdx ? 'true' : 'false');
      o.classList.toggle('is-active', i === sugIdx);
    });
    if (sugIdx >= 0) searchInput.setAttribute('aria-activedescendant', 'tg-opt-' + sugIdx);
  }
  function pick(id) {
    closeSuggest();
    state.query = '';
    searchInput.value = '';
    filterList();
    select(id);
  }
  searchInput.addEventListener('input', function () {
    state.query = searchInput.value;
    filterList();
    applyClasses();
    openSuggest();
  });
  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' && sugItems.length) { e.preventDefault(); sugIdx = (sugIdx + 1) % sugItems.length; markOpt(); }
    else if (e.key === 'ArrowUp' && sugItems.length) { e.preventDefault(); sugIdx = (sugIdx - 1 + sugItems.length) % sugItems.length; markOpt(); }
    else if (e.key === 'Enter' && sugItems.length) { e.preventDefault(); pick(sugItems[Math.max(0, sugIdx)].id); }
  });
  searchInput.addEventListener('focus', function () { if (state.query.trim()) openSuggest(); });
  suggest.addEventListener('mousedown', function (e) { e.preventDefault(); });
  suggest.addEventListener('click', function (e) {
    var o = e.target.closest('[data-tg-opt]');
    if (o) pick(o.getAttribute('data-tg-opt'));
  });
  document.addEventListener('click', function (e) {
    if (!suggest.hidden && !e.target.closest('.tg-search')) closeSuggest();
  });

  /* Mobile list chips open the tag inline instead of leaving the page. */
  listEl.addEventListener('click', function (e) {
    var c = e.target.closest('[data-tg-chip]');
    if (!c || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    var id = c.getAttribute('data-tg-chip');
    select(id === state.selected ? null : id, { from: 'chip-same', scroll: false });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    if (!suggest.hidden) { closeSuggest(); return; }
    if (state.query) { state.query = ''; searchInput.value = ''; filterList(); applyClasses(); return; }
    if (state.selected) select(null, { focusBack: state.selected });
  });

  /* ---------- view switching (mobile tabs) & responsiveness ---------- */
  function setView(v) {
    state.view = v;
    root.setAttribute('data-tg-view', v);
    root.querySelectorAll('[data-tg-tab]').forEach(function (t) {
      t.setAttribute('aria-selected', t.getAttribute('data-tg-tab') === v ? 'true' : 'false');
    });
    placePanel();
    if (v === 'graph' || !mq.matches) requestAnimationFrame(function () { if (!state.userMoved) fit(); });
  }
  root.querySelectorAll('[data-tg-tab]').forEach(function (t) {
    t.addEventListener('click', function () { setView(t.getAttribute('data-tg-tab')); });
  });
  function onMq() { placePanel(); if (!state.userMoved) requestAnimationFrame(fit); }
  if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  if (window.ResizeObserver) {
    var lastW = 0, lastH = 0;
    new ResizeObserver(function () {
      var W = stage.clientWidth, H = stage.clientHeight;
      if (W === lastW && H === lastH) return;
      lastW = W; lastH = H;
      if (!state.userMoved) fit();
    }).observe(stage);
  }

  /* Colours are CSS variables, so a theme switch restyles the SVG instantly; this only mirrors the
     theme on the graph for styling hooks / tests. The observer sees every data-theme change (the header toggle
     fires dso:themechange right after setting it), so no extra event listener is needed. */
  function syncTheme() { root.setAttribute('data-tg-theme', document.documentElement.getAttribute('data-theme') || 'light'); }
  new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------- boot ---------- */
  function boot() {
    syncTheme();
    buildGeo();
    root.classList.add('tg-ready');
    if (!mq.matches) {
      var W = stage.clientWidth, H = stage.clientHeight;
      if (W && H) stretch = Math.max(1, Math.min(1.7, ((W - 112) / (H - 86)) / 1.5));
    }
    setView('list');
    render(false);
    fit();
    renderPanel();
    root.setAttribute('data-tg-booted', 'true');
  }
  var booted = false;
  function once() { if (!booted) { booted = true; boot(); } }
  // Measure labels with the real web font when it is available, without ever waiting long for it.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(once, once);
    setTimeout(once, 700);
  } else once();
})();
