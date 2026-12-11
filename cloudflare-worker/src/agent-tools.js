/**
 * DataSci Ocean — the AI assistant's 8 read-only tools (pi-agent-core AgentTool shape). v4.1.
 *
 *   search_articles({ query, lang?, tag?, difficulty? })  Hybrid Dense (Vectorize, Qwen3 512d) + Sparse (D1 FTS5),
 *                                                         RRF k=60, Post-level Fusion: Top-5 posts, each with its
 *                                                         best snippet + matched_headings + tags / Lv / date
 *   get_article_outline({ slug, lang? })                  H2 / H3 outline with per-section size (~300 tokens)
 *   fetch_article({ slug, lang?, section_heading?, offset_chars? })
 *                                                         two-stage, never explodes the context:
 *                                                           no section, <= 8,000 chars -> the whole post
 *                                                           no section, >  8,000 chars -> first 3,500 chars + outline
 *                                                           section_heading -> that section, pages of 10,000 chars
 *                                                         (offset_chars / next_offset_chars). Image shortcodes become
 *                                                         ![alt](url) + caption, so figures stay describable.
 *   grep_article({ slug, query, lang?, max_matches? })    in-memory, case-insensitive phrase / keyword match over the
 *                                                         post's lines (plain String.includes: no user regex, no
 *                                                         ReDoS), +-2 lines of context, <= ~1,500 tokens
 *   (all article tools read public SITE_ORIGIN/<en/>section/slug/index.md through the Cache API, 1 h)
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
import { estimateTokens } from './pricing.js';

export const TOOL_NAMES = ['search_articles', 'get_article_outline', 'fetch_article', 'grep_article', 'explore_knowledge_graph', 'list_roadmaps', 'get_roadmap', 'get_reader_progress'];
export const FULL_ARTICLE_CHARS = 8000;   // fetch_article without a section: whole post up to this size
export const LONG_ARTICLE_HEAD_CHARS = 3500; // ...otherwise its first 3,500 chars + the outline
export const SECTION_PAGE_CHARS = 10000;  // fetch_article(section_heading): one page of a section
export const SEARCH_LIMIT = 5;
export const GREP_DEFAULT_MATCHES = 6;
export const GREP_MAX_MATCHES = 10;
const GREP_CONTEXT_LINES = 2;
const GREP_MAX_LINE_CHARS = 280;
const GREP_MAX_OUTPUT_CHARS = 5200; // ~1,500 tokens of CJK-heavy text
const CACHE_SECONDS = 3600;
export const MAX_LOCAL_DONE = 400; // signed-out readers' local_done_slugs kept (also caps parseChatBody)

/** Human-readable status labels for the SSE `status` event (zh-TW / en). */
export const TOOL_LABELS = {
  search_articles: { 'zh-tw': '正在檢索站內文章…', en: 'Searching the blog…' },
  get_article_outline: { 'zh-tw': '正在查看文章大綱…', en: 'Checking the article outline…' },
  fetch_article: { 'zh-tw': '正在閱讀文章內容…', en: 'Reading the article…' },
  grep_article: { 'zh-tw': '正在文章中搜尋關鍵字…', en: 'Searching inside the article…' },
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

/* ---------------------------------------------------------------- article Markdown helpers */

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`));
  return m ? m[1] : '';
}

/** Site URL of an image referenced from a post bundle ("figure2.png" -> "/paper-intro/table-rag/figure2.png"). */
function resolveAsset(src, postUrl) {
  const s = String(src || '').trim();
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.startsWith('/')) return s;
  return `${postUrl}${s.replace(/^\.\//, '')}`;
}

/**
 * Hugo's index.md output is the post's raw Markdown. Make it model-friendly without losing figures:
 *   {{< image src alt caption >}} -> ![alt](site url) + "*caption*" line; relative ![alt](x.png) -> site url;
 *   other shortcode tags (admonition, fold, widget...) are dropped but their inner text stays; HTML comments go.
 */
export function normalizeArticleMarkdown(md, postUrl = '/') {
  let s = String(md || '').replace(/\r\n?/g, '\n');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/\{\{<\s*image\b([\s\S]*?)>\}\}/g, (_, inner) => {
    const tag = ` ${inner} `;
    const alt = attr(tag, 'alt').replace(/[[\]]/g, '');
    const url = resolveAsset(attr(tag, 'src'), postUrl);
    const caption = attr(tag, 'caption');
    return `![${alt}](${url})${caption ? `\n*${caption}*` : ''}`;
  });
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)([^)]*)\)/g, (_, alt, src, rest) => `![${alt}](${resolveAsset(src, postUrl)}${rest})`);
  s = s.replace(/\{\{[<%]\s*\/?\s*[\w-]+[\s\S]*?[>%]\}\}/g, '');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/** H2 / H3 headings outside fenced code: [{ level, heading, line, start, end }] (end = start of next heading). */
export function parseHeadings(markdown) {
  const lines = String(markdown || '').split('\n');
  const out = [];
  let inFence = false;
  let pos = 0;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = !inFence && line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/);
    if (m) out.push({ level: m[1].length, heading: m[2].replace(/\{#[^}]*\}/g, '').trim(), line: i + 1, start: pos });
    pos += line.length + 1;
  });
  out.forEach((h, i) => { h.end = i + 1 < out.length ? out[i + 1].start : pos; });
  return out;
}

/** Compact outline [{ level, heading, chars, est_tokens }] (sizes include the heading's own sub-sections for H2). */
export function articleOutline(markdown) {
  const heads = parseHeadings(markdown);
  return heads.map((h, i) => {
    let end = h.end;
    if (h.level === 2) {
      let j = i + 1;
      while (j < heads.length && heads[j].level > 2) j++;
      end = j < heads.length ? heads[j].start : markdown.length;
    }
    const text = markdown.slice(h.start, end);
    return { level: h.level, heading: h.heading, chars: text.length, est_tokens: estimateTokens(text) };
  });
}

/** First real paragraph (not a heading / image / list / table / quote), at most `max` chars. */
export function articleSummary(markdown, max = 280) {
  const para = String(markdown || '').split(/\n\s*\n/).map((p) => p.trim())
    .find((p) => p.length > 30 && !/^(#|!\[|\*[^*]|\||>|```|-\s|\d+\.\s)/.test(p));
  if (!para) return '';
  const flat = para.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').replace(/\s+/g, ' ');
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** Matching section text, or null. Exact heading (case / space-insensitive) wins over the first substring match. */
export function extractSection(markdown, heading) {
  const norm = (x) => String(x || '').toLowerCase().replace(/[*`_]/g, '').replace(/\s+/g, ' ').trim();
  const want = norm(heading);
  if (!want) return null;
  const lines = String(markdown || '').split('\n');
  const heads = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) inFence = !inFence;
    const m = !inFence && lines[i].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (m) heads.push({ i, level: m[1].length, text: norm(m[2].replace(/\{#[^}]*\}/g, '')) });
  }
  const hit = heads.find((h) => h.text === want) || heads.find((h) => h.text.includes(want)) || heads.find((h) => h.text.length >= 2 && want.includes(h.text) && h.level >= 2);
  if (!hit) return null;
  const next = heads.find((h) => h.i > hit.i && h.level <= hit.level);
  return lines.slice(hit.i, next ? next.i : lines.length).join('\n');
}

/** Case-insensitive keyword lines of a document. No regex is built from the query (no ReDoS). */
export function grepMarkdown(markdown, query, maxMatches = GREP_DEFAULT_MATCHES) {
  const q = String(query || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!q) return { terms: [], matches: [], total: 0 };
  const terms = [...new Set(q.split(' ').filter(Boolean))].slice(0, 6);
  const lines = String(markdown || '').split('\n');
  const lower = lines.map((l) => l.toLowerCase());
  const heads = parseHeadings(markdown);
  const headingAt = (lineNo) => { let h = ''; for (const x of heads) { if (x.line <= lineNo) h = x.heading; else break; } return h; };
  const scored = [];
  lower.forEach((l, i) => {
    if (!l.trim()) return;
    const phrase = terms.length > 1 && l.includes(q);
    const n = terms.filter((t) => l.includes(t)).length;
    if (!n) return;
    scored.push({ i, score: (phrase ? 100 : 0) + n * 10 - (/^#{1,6}\s/.test(lines[i]) ? 1 : 0) });
  });
  const total = scored.length;
  // Best lines first (phrase, then most keywords), then keep reading order; skip lines already shown as context.
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const picked = [];
  const covered = new Set();
  for (const s of scored) {
    if (picked.length >= Math.max(1, Math.min(GREP_MAX_MATCHES, maxMatches))) break;
    if (covered.has(s.i)) continue;
    picked.push(s.i);
    for (let k = s.i - GREP_CONTEXT_LINES; k <= s.i + GREP_CONTEXT_LINES; k++) covered.add(k);
  }
  picked.sort((a, b) => a - b);
  let budget = GREP_MAX_OUTPUT_CHARS;
  const matches = [];
  for (const i of picked) {
    const from = Math.max(0, i - GREP_CONTEXT_LINES);
    const to = Math.min(lines.length - 1, i + GREP_CONTEXT_LINES);
    const snippet = lines.slice(from, to + 1).map((l) => (l.length > GREP_MAX_LINE_CHARS ? `${l.slice(0, GREP_MAX_LINE_CHARS)}…` : l)).join('\n').trim();
    if (snippet.length > budget) break;
    budget -= snippet.length;
    matches.push({ heading: headingAt(i + 1), line: i + 1, snippet });
  }
  return { terms, matches, total };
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
  const articles = new Map();

  /** { slug, url, title, body } of a public post (normalised Markdown, memoised per request) or { error }. */
  async function loadArticle(rawSlug, rawLang) {
    const slug = String(rawSlug || '').replace(/^\/+|\/+$/g, '').replace(/^en\//, '');
    if (!isValidPostKey(slug)) return { error: 'invalid slug, expected "<section>/<slug>"' };
    const l = pickLang(rawLang);
    const k = `${l}:${slug}`;
    if (articles.has(k)) return articles.get(k);
    const text = await fetchPublic(`${siteOrigin(env)}/${l === 'en' ? 'en/' : ''}${slug}/index.md`, ctx);
    let out;
    if (!text || !text.trim()) out = { error: 'post not found', slug };
    else {
      const url = `/${l === 'en' ? 'en/' : ''}${slug}/`;
      const title = ((text.match(/^#\s+(.+)$/m) || [])[1] || slug).trim();
      const body = normalizeArticleMarkdown(text.replace(/^#\s+.+\n?/, ''), url);
      out = { slug, url, title, body };
    }
    articles.set(k, out);
    return out;
  }
  const localDone = [...new Set((Array.isArray(localDoneSlugs) ? localDoneSlugs : [])
    .filter((s) => typeof s === 'string' && isValidPostKey(s)))].slice(0, MAX_LOCAL_DONE);

  const tools = [
    {
      name: 'search_articles',
      label: TOOL_LABELS.search_articles[readerLang],
      description: 'Search this blog\'s published posts (hybrid keyword + semantic). Use for concepts, papers, named methods or anything that may be covered across posts. Returns the Top-5 posts; each has its best matching snippet, the other headings of that post that matched (matched_headings), tags, Lv and date. An empty list means the blog does not cover it.',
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
          lang: pickLang(params.lang), tag: clean(params.tag, 60), difficulty: params.difficulty, limit: SEARCH_LIMIT, gate,
        });
        const results = out.results.map((r) => ({
          slug: r.post_key,
          title: r.title,
          url: r.url,
          lv: r.difficulty,
          tags: String(r.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 6),
          date: r.date || undefined,
          heading: r.heading || undefined,
          matched_headings: (r.matched_headings || []).filter((h) => h !== r.heading),
          snippet: clean(r.content, 360),
        }));
        return result({ mode: out.mode, count: results.length, results }, results.map((r) => ({ title: r.title, url: r.url })));
      },
    },
    {
      name: 'get_article_outline',
      label: TOOL_LABELS.get_article_outline[readerLang],
      description: 'Table of contents of one post: its H2 / H3 headings with the size of each section, plus total length and a one-line summary. Cheap (~300 tokens): call it before reading a long post, then fetch_article with section_heading.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Post key "<section>/<slug>", e.g. "paper-intro/mem0".', maxLength: 140 },
          lang: { type: 'string', enum: ['zh-tw', 'en'] },
        },
        required: ['slug'],
      },
      async execute(_id, params) {
        const a = await loadArticle(params.slug, params.lang);
        if (a.error) return result(a);
        return result({
          slug: a.slug, title: a.title, url: a.url, total_chars: a.body.length, est_tokens: estimateTokens(a.body),
          summary: articleSummary(a.body), outline: articleOutline(a.body),
        }, [{ title: a.title, url: a.url }]);
      },
    },
    {
      name: 'fetch_article',
      label: TOOL_LABELS.fetch_article[readerLang],
      description: `Read one post of this blog (Markdown; figures appear as ![alt text](url) plus their caption). Without section_heading: posts up to ${FULL_ARTICLE_CHARS} chars come back whole; longer posts return their first ${LONG_ARTICLE_HEAD_CHARS} chars plus the outline, then ask again with section_heading. With section_heading: that section, ${SECTION_PAGE_CHARS} chars per page (continue with offset_chars = next_offset_chars).`,
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Post key "<section>/<slug>", e.g. "paper-intro/mem0".', maxLength: 140 },
          lang: { type: 'string', enum: ['zh-tw', 'en'] },
          section_heading: { type: 'string', description: 'Optional heading text (from get_article_outline); only that section is returned.', maxLength: 120 },
          offset_chars: { type: 'integer', minimum: 0, description: 'Optional start offset inside the section, from a previous next_offset_chars.' },
        },
        required: ['slug'],
      },
      async execute(_id, params) {
        const a = await loadArticle(params.slug, params.lang);
        if (a.error) return result(a);
        const src = [{ title: a.title, url: a.url }];
        const total = a.body.length;
        if (params.section_heading) {
          const wanted = clean(params.section_heading, 120);
          const section = extractSection(a.body, wanted);
          if (!section) {
            return result({ error: 'section not found', slug: a.slug, section_heading: wanted, headings: articleOutline(a.body).map((h) => h.heading) }, src);
          }
          const offset = Math.max(0, Math.min(section.length, Math.floor(Number(params.offset_chars) || 0)));
          const end = Math.min(section.length, offset + SECTION_PAGE_CHARS);
          const truncated = end < section.length;
          return result({
            slug: a.slug, url: a.url, title: a.title, section: wanted, section_chars: section.length, offset_chars: offset,
            truncated, ...(truncated ? { next_offset_chars: end } : {}), content: section.slice(offset, end),
          }, src);
        }
        if (total <= FULL_ARTICLE_CHARS) {
          return result({ slug: a.slug, url: a.url, title: a.title, total_chars: total, truncated: false, content: a.body }, src);
        }
        return result({
          slug: a.slug, url: a.url, title: a.title, total_chars: total, truncated: true, partial: 'head',
          content: a.body.slice(0, LONG_ARTICLE_HEAD_CHARS),
          outline: articleOutline(a.body).map((h) => ({ level: h.level, heading: h.heading, chars: h.chars })),
          hint: 'article is long; call fetch_article with section_heading or use grep_article',
        }, src);
      },
    },
    {
      name: 'grep_article',
      label: TOOL_LABELS.grep_article[readerLang],
      description: 'Find where one post mentions something: case-insensitive phrase / keyword match over its lines, with 2 lines of context and the heading of each hit. Best for exact terms, numbers, names or "where does it say X". Plain text only (no regex).',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'Post key "<section>/<slug>".', maxLength: 140 },
          query: { type: 'string', description: 'Phrase or space-separated keywords, e.g. "NOOP" or "update phase".', maxLength: 120 },
          lang: { type: 'string', enum: ['zh-tw', 'en'] },
          max_matches: { type: 'integer', minimum: 1, maximum: GREP_MAX_MATCHES, description: `How many hits to return (default ${GREP_DEFAULT_MATCHES}).` },
        },
        required: ['slug', 'query'],
      },
      async execute(_id, params) {
        const query = clean(params.query, 120);
        if (!query) return result({ error: 'empty query' });
        const a = await loadArticle(params.slug, params.lang);
        if (a.error) return result(a);
        const max = Math.max(1, Math.min(GREP_MAX_MATCHES, Math.floor(Number(params.max_matches) || GREP_DEFAULT_MATCHES)));
        const g = grepMarkdown(a.body, query, max);
        return result({ slug: a.slug, url: a.url, title: a.title, query, total_hits: g.total, count: g.matches.length, matches: g.matches }, [{ title: a.title, url: a.url }]);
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
