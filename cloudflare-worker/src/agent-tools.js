/**
 * DataSci Ocean — the AI assistant's 6 read-only tools (pi-agent-core AgentTool shape).
 *
 *   search_articles({ query, lang?, tag?, difficulty? })  Hybrid Dense (Vectorize) + Sparse (D1 FTS5), RRF k=60
 *   fetch_article({ slug, lang?, section_heading? })      public SITE_ORIGIN/<en/>section/slug/index.md (Cache API 1 h)
 *   explore_knowledge_graph({ tag?, group? })              /api-data/graph.json (Cache API 1 h)
 *   list_roadmaps()                                       /api-data/roadmaps.json, compact table of contents (< 1 KB)
 *   get_roadmap({ roadmap_id })                           one track, sorted by (difficulty ASC, date ASC), Lv.1-5
 *   get_reader_progress()                                 the signed-in reader's own progress — zero-parameter schema
 *
 * Built per request by createAgentTools({ env, ctx, verifiedUserId, localDoneSlugs, lang }).
 *
 * Cross-reader isolation (4 lines of defence):
 *   1. get_reader_progress has an empty schema and prepareArguments() drops whatever the model sends, so no
 *      user id, slug or SQL can ever reach it from the model.
 *   2. verifiedUserId only comes from a dso_session JWT the Worker verified (getSessionUser); it is captured in
 *      this closure and bound to the fixed, parameterised `WHERE user_id = ?1`. Signed out: D1 is never
 *      touched, only the local_done_slugs the reader's own browser sent.
 *   3. No generic SQL / shell / web tool exists; users.email is never selected.
 *   4. Personal data never enters the shared Cache API; chat responses are Cache-Control: private, no-store.
 *
 * Every tool returns { content: [{ type: 'text', text: <compact JSON> }], details: { sources: [{ title, url }] } }.
 * Site URLs are site-relative (/paper-intro/mem0/, /en/...).
 */

import { isValidPostKey } from './progress.js';
import { siteOrigin } from './auth.js';
import { hybridSearch, GATE } from './search.js';

export const TOOL_NAMES = ['search_articles', 'fetch_article', 'explore_knowledge_graph', 'list_roadmaps', 'get_roadmap', 'get_reader_progress'];
export const MAX_FETCH_CHARS = 12000;
const CACHE_SECONDS = 3600;
const MAX_LOCAL_DONE = 400;

/** Human-readable status labels for the SSE `status` event (zh-TW / en). */
export const TOOL_LABELS = {
  search_articles: { 'zh-tw': '正在檢索站內文章…', en: 'Searching the blog…' },
  fetch_article: { 'zh-tw': '正在閱讀文章內容…', en: 'Reading the article…' },
  explore_knowledge_graph: { 'zh-tw': '正在探索知識圖譜…', en: 'Exploring the knowledge graph…' },
  list_roadmaps: { 'zh-tw': '正在查看學習路線…', en: 'Checking the learning roadmaps…' },
  get_roadmap: { 'zh-tw': '正在讀取學習路線…', en: 'Opening the learning roadmap…' },
  get_reader_progress: { 'zh-tw': '正在查看你的閱讀進度…', en: 'Checking your reading progress…' },
};

function result(data, sources = []) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], details: { sources: sources.filter((s) => s && s.url && s.title) } };
}

function clean(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cacheStore() {
  return typeof caches !== 'undefined' && caches && caches.default ? caches.default : null;
}

/** GET a public site file through the Cache API (1 h). Returns the body text or null. Never used for personal data. */
export async function fetchPublic(url, ctx) {
  const cache = cacheStore();
  const key = new Request(url, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return await hit.text();
    } catch (_) { /* miss */ }
  }
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json, text/plain, text/markdown' }, cf: { cacheTtl: CACHE_SECONDS } });
  } catch (_) {
    return null;
  }
  if (!res || !res.ok) return null;
  const text = await res.text();
  if (cache && text) {
    const put = cache.put(key, new Response(text, {
      headers: { 'Content-Type': res.headers.get('Content-Type') || 'text/plain; charset=utf-8', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` },
    })).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(put);
  }
  return text;
}

export function siteDataUrl(env, lang, name) {
  return `${siteOrigin(env)}/${lang === 'en' ? 'en/' : ''}api-data/${name}`;
}

async function loadJson(env, ctx, lang, name, memo) {
  const k = `${lang}:${name}`;
  if (memo.has(k)) return memo.get(k);
  const text = await fetchPublic(siteDataUrl(env, lang, name), ctx);
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
  memo.set(k, data);
  return data;
}

/** Section of a Markdown document under the heading that best matches `heading` (case-insensitive substring). */
export function extractSection(markdown, heading) {
  const want = String(heading || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!want) return null;
  const lines = markdown.split('\n');
  let start = -1;
  let level = 0;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) inFence = !inFence;
    const m = !inFence && lines[i].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) continue;
    if (start < 0) {
      if (m[2].toLowerCase().replace(/\s+/g, ' ').includes(want)) { start = i; level = m[1].length; }
    } else if (m[1].length <= level) {
      return lines.slice(start, i).join('\n');
    }
  }
  return start >= 0 ? lines.slice(start).join('\n') : null;
}

function postSource(p) {
  return p ? { title: p.t, url: p.u } : null;
}

/**
 * Builds the request's tools. verifiedUserId: id from a verified dso_session (or null). localDoneSlugs: post keys
 * the signed-out reader's browser reports as done (validated here). lang: reader language ('zh-tw' | 'en').
 */
export function createAgentTools({ env, ctx, verifiedUserId = null, localDoneSlugs = [], lang = 'zh-tw' }) {
  const memo = new Map();
  const readerLang = lang === 'en' ? 'en' : 'zh-tw';
  const pickLang = (v) => (v === 'en' ? 'en' : v === 'zh-tw' ? 'zh-tw' : readerLang);
  const gate = {
    ...GATE,
    ...(Number.isFinite(parseFloat(env.SEARCH_STRONG_SIMILARITY)) ? { strongSimilarity: parseFloat(env.SEARCH_STRONG_SIMILARITY) } : {}),
    ...(Number.isFinite(parseFloat(env.SEARCH_AGREE_SIMILARITY)) ? { agreeSimilarity: parseFloat(env.SEARCH_AGREE_SIMILARITY) } : {}),
  };
  const boundUserId = verifiedUserId ? String(verifiedUserId) : null; // closure-bound, never from the model
  const localDone = [...new Set((Array.isArray(localDoneSlugs) ? localDoneSlugs : [])
    .filter((s) => typeof s === 'string' && isValidPostKey(s)))].slice(0, MAX_LOCAL_DONE);

  const tools = [
    {
      name: 'search_articles',
      label: TOOL_LABELS.search_articles[readerLang],
      description: 'Search this blog\'s published posts (hybrid keyword + semantic). Use for concepts, papers, named methods or anything that may be covered across posts. Returns up to 6 relevant chunks; an empty list means the blog does not cover it.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to look for, in the reader\'s words (keywords or a short question).', maxLength: 200 },
          lang: { type: 'string', enum: ['zh-tw', 'en'], description: 'Language of the posts to search (default: the reader\'s language).' },
          tag: { type: 'string', description: 'Optional exact tag filter, e.g. "Agent Memory".', maxLength: 60 },
          difficulty: { type: 'integer', minimum: 1, maximum: 5, description: 'Optional difficulty level filter (1-5).' },
        },
        required: ['query'],
      },
      async execute(_id, params) {
        const query = clean(params.query, 200);
        if (!query) return result({ error: 'empty query' });
        const out = await hybridSearch(env, query, {
          lang: pickLang(params.lang), tag: clean(params.tag, 60), difficulty: params.difficulty, limit: 6, gate,
        });
        const results = out.results.map((r) => ({
          title: r.title,
          heading: r.heading || undefined,
          url: r.url,
          slug: r.post_key,
          lv: r.difficulty,
          snippet: clean(r.content, 320),
        }));
        return result({ mode: out.mode, count: results.length, results }, results.map((r) => ({ title: r.title, url: r.url })));
      },
    },
    {
      name: 'fetch_article',
      label: TOOL_LABELS.fetch_article[readerLang],
      description: 'Read one post of this blog (plain Markdown). Use when the reader asks about "this post" / a specific post, or to quote details. Optionally only the section under a heading.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Post key "<section>/<slug>", e.g. "paper-intro/mem0".', maxLength: 140 },
          lang: { type: 'string', enum: ['zh-tw', 'en'] },
          section_heading: { type: 'string', description: 'Optional heading text; only that section is returned.', maxLength: 120 },
        },
        required: ['slug'],
      },
      async execute(_id, params) {
        const slug = String(params.slug || '').replace(/^\/+|\/+$/g, '').replace(/^en\//, '');
        if (!isValidPostKey(slug)) return result({ error: 'invalid slug, expected "<section>/<slug>"' });
        const l = pickLang(params.lang);
        const text = await fetchPublic(`${siteOrigin(env)}/${l === 'en' ? 'en/' : ''}${slug}/index.md`, ctx);
        if (!text || !text.trim()) return result({ error: 'post not found', slug });
        const title = (text.match(/^#\s+(.+)$/m) || [])[1] || slug;
        const url = `/${l === 'en' ? 'en/' : ''}${slug}/`;
        let content = text;
        let section = null;
        if (params.section_heading) {
          section = extractSection(text, params.section_heading);
          if (section) content = section;
        }
        const truncated = content.length > MAX_FETCH_CHARS;
        return result({
          slug, url, title: title.trim(), section: section ? clean(params.section_heading, 120) : undefined,
          truncated, content: content.slice(0, MAX_FETCH_CHARS),
        }, [{ title: title.trim(), url }]);
      },
    },
    {
      name: 'explore_knowledge_graph',
      label: TOOL_LABELS.explore_knowledge_graph[readerLang],
      description: 'Explore the blog\'s tag knowledge graph (/tags/). No arguments: topic groups and their core tags. With tag: its strongest related tags and its posts. With group: the tags of that group.',
      parameters: {
        type: 'object',
        properties: {
          tag: { type: 'string', description: 'Tag name or id, e.g. "Agent Memory".', maxLength: 60 },
          group: { type: 'string', description: 'Group id, e.g. "memory", "agent".', maxLength: 40 },
        },
      },
      async execute(_id, params) {
        const g = await loadJson(env, ctx, readerLang, 'graph.json', memo);
        if (!g || !Array.isArray(g.nodes)) return result({ error: 'knowledge graph unavailable' });
        const tagsUrl = readerLang === 'en' ? '/en/tags/' : '/tags/';
        const byId = new Map(g.nodes.map((n) => [n.id, n]));
        const want = clean(params.tag, 60).toLowerCase();
        if (want) {
          const node = g.nodes.find((n) => n.id === want || n.name.toLowerCase() === want)
            || g.nodes.find((n) => n.name.toLowerCase().includes(want) || n.id.includes(want.replace(/\s+/g, '-')));
          if (!node) return result({ error: 'tag not found', tag: params.tag, hint: 'call explore_knowledge_graph without arguments to list tags' });
          const related = g.edges
            .filter((e) => e.s === node.id || e.t === node.id)
            .sort((a, b) => b.w - a.w || b.c - a.c)
            .slice(0, 6)
            .map((e) => { const o = byId.get(e.s === node.id ? e.t : e.s); return o ? { tag: o.name, shared_posts: e.c, posts: o.n } : null; })
            .filter(Boolean);
          const posts = (node.p || []).slice(0, 10).map((i) => g.posts[i]).filter(Boolean).map((p) => ({ title: p.t, url: p.u, slug: p.k, lv: p.lv }));
          return result({ tag: node.name, group: node.g, posts_total: node.n, tag_page: node.url, related, posts },
            [{ title: node.name, url: node.url }, ...posts.slice(0, 4)]);
        }
        const group = clean(params.group, 40).toLowerCase();
        const groups = (g.groups || []).map((gr) => ({
          id: gr.id,
          title: gr.title,
          tags: g.nodes.filter((n) => n.g === gr.id && (group ? true : n.n >= 2)).slice(0, group ? 40 : 6).map((n) => `${n.name} (${n.n})`),
        })).filter((gr) => gr.tags.length && (!group || gr.id === group));
        if (group && !groups.length) return result({ error: 'group not found', groups: (g.groups || []).map((x) => x.id) });
        return result({ graph: tagsUrl, tags_total: g.nodes.length, groups }, [{ title: readerLang === 'en' ? 'Tag knowledge graph' : '標籤知識圖譜', url: tagsUrl }]);
      },
    },
    {
      name: 'list_roadmaps',
      label: TOOL_LABELS.list_roadmaps[readerLang],
      description: 'List the blog\'s curated learning roadmaps (id, title, number of posts). Use get_roadmap for one track\'s ordered posts.',
      parameters: { type: 'object', properties: {} },
      prepareArguments: () => ({}),
      async execute() {
        const r = await loadJson(env, ctx, readerLang, 'roadmaps.json', memo);
        if (!r || !Array.isArray(r.tracks)) return result({ error: 'roadmaps unavailable' });
        return result({ url: r.url, tracks: r.tracks.map((t) => ({ id: t.id, title: t.title, n: t.posts.length })) },
          [{ title: readerLang === 'en' ? 'Learning roadmap' : '學習地圖', url: r.url }]);
      },
    },
    {
      name: 'get_roadmap',
      label: TOOL_LABELS.get_roadmap[readerLang],
      description: 'One learning roadmap with its posts in reading order (difficulty Lv.1-5, then publish date).',
      parameters: {
        type: 'object',
        properties: { roadmap_id: { type: 'string', description: 'Roadmap id from list_roadmaps, e.g. "agent-context-memory".', maxLength: 60 } },
        required: ['roadmap_id'],
      },
      async execute(_id, params) {
        const r = await loadJson(env, ctx, readerLang, 'roadmaps.json', memo);
        if (!r || !Array.isArray(r.tracks)) return result({ error: 'roadmaps unavailable' });
        const id = clean(params.roadmap_id, 60);
        const t = r.tracks.find((x) => x.id === id);
        if (!t) return result({ error: 'roadmap not found', ids: r.tracks.map((x) => x.id) });
        const posts = t.posts.map((p, i) => ({ step: i + 1, slug: p.k, title: p.t, url: p.u, lv: p.lv }));
        return result({ id: t.id, title: t.title, desc: t.desc, url: t.url, posts }, [{ title: t.title, url: t.url }]);
      },
    },
    {
      name: 'get_reader_progress',
      label: TOOL_LABELS.get_reader_progress[readerLang],
      description: 'The current reader\'s own reading progress (posts marked done, perfect quizzes). Takes no arguments: identity comes from the reader\'s verified session.',
      parameters: { type: 'object', properties: {} },
      // Defence 1: whatever the model sends (user_id, slug, SQL...) is discarded before execution.
      prepareArguments: () => ({}),
      async execute() {
        if (!boundUserId) {
          // Signed out: never touch D1; only what this reader's browser reported.
          return result({ signed_in: false, source: 'this browser', completed: localDone, count: localDone.length });
        }
        // Defence 2 + 3: fixed parameterised query, bound to the verified id; no email, no other user.
        const res = await env.DB.prepare(
          `SELECT post_key, completed, quiz_aced, quiz_best_score, quiz_total
           FROM user_progress WHERE user_id = ?1 ORDER BY updated_at DESC LIMIT 300`
        ).bind(boundUserId).all();
        const rows = res && Array.isArray(res.results) ? res.results : [];
        const completed = rows.filter((x) => x.completed).map((x) => x.post_key);
        const aced = rows.filter((x) => x.quiz_aced).map((x) => x.post_key);
        return result({ signed_in: true, source: 'account', completed, quiz_aced: aced, count: completed.length });
      },
    },
  ];
  return tools;
}
