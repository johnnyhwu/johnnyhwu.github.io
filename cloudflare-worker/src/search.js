/**
 * DataSci Ocean — Hybrid Retrieval for the site-wide AI assistant's search_articles tool.
 *
 *   Sparse : D1 FTS5 BM25 over article_chunks_fts (migrations/0006_article_chunks_fts.sql). Text is
 *            pre-tokenised by ftsTokens() (CJK bigrams + Latin words), identical to
 *            scripts/build_search_index.py fts_tokens(), so D1's unicode61 tokenizer only splits on spaces.
 *   Dense  : Workers AI embedding (env.AI, default @cf/qwen/qwen3-embedding-0.6b) + Vectorize (env.VECTORIZE).
 *            Qwen3-Embedding is Matryoshka-trained: both sides keep only the first EMBED_DIMS (512) of its 1024
 *            dimensions and L2-normalise them (truncateAndNormalize), exactly like scripts/build_search_index.py,
 *            so the whole site fits the Vectorize free tier. Optional: when either binding is missing or fails,
 *            search degrades to Sparse only, without an error.
 *   Fusion : Reciprocal Rank Fusion, score = sum 1 / (k + rank), k = 60.
 *
 * Honest empty results: a candidate is kept only when the evidence is real, so an off-topic question returns
 * nothing instead of the "least bad" chunks (see GATE). v4.1 Post-level Fusion: the best FUSION_CHUNKS gated chunks
 * are grouped by post; each post keeps its best chunk's snippet plus the deduplicated headings of every other
 * chunk of that post that matched (matched_headings), and the Top-5 posts are returned.
 * tests/eval_retrieval.js measures Recall@5 / MRR of Sparse vs Dense vs Hybrid with this exact code.
 */

export const RRF_K = 60;
export const EMBED_MODEL = '@cf/qwen/qwen3-embedding-0.6b';
export const EMBED_DIMS = 512; // Matryoshka (MRL) prefix of the model's 1024 dims
/** Query-side instruction (Qwen3-Embedding is instruction-aware; documents are embedded without one). */
export const EMBED_INSTRUCTION = 'Given a question from a reader of an AI / machine learning / Python blog, retrieve blog passages that answer it';
export const CANDIDATES = 24; // per retriever, before fusion
export const FUSION_CHUNKS = 20; // gated chunks that feed Post-level Fusion (12 left too few distinct posts: Hybrid recall < Dense)
export const MAX_MATCHED_HEADINGS = 4;
export const SNIPPET_CHARS = 360;

/** First `dims` values of a Matryoshka embedding, L2-normalised (cosine == dot product afterwards). */
export function truncateAndNormalize(vec, dims = EMBED_DIMS) {
  const src = Array.isArray(vec) || ArrayBuffer.isView(vec) ? vec : [];
  const n = Math.min(dims, src.length);
  const out = new Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) { const v = Number(src[i]) || 0; out[i] = v; sum += v * v; }
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < n; i++) out[i] /= norm;
  return out;
}

/**
 * Relevance gate (tuned on tests/eval_retrieval.js; same values in production):
 *   - sparse coverage = share of the query's informative terms found in the chunk (title + heading + tags + body)
 *   - dense similarity = cosine of query vs chunk embedding
 * A fused candidate survives when ANY of:
 *   coverage >= strongCoverage                                 (clear lexical match)
 *   similarity >= strongSimilarity                             (clear semantic match)
 *   in both lists and coverage >= agreeCoverage and similarity >= agreeSimilarity  (two weaker signals agree)
 * A Sparse-only run (no Dense binding) uses sparseOnlyCoverage.
 */
// Calibrated on tests/eval_retrieval.js with the real Qwen3-Embedding-0.6B (512-d MRL + L2), 58 questions:
// off-topic questions peak at cosine 0.506 (0.417 when both lists agree), answerable ones bottom out at 0.618.
// strongSimilarity passes every check from 0.52 to 0.64; 0.58 sits in the middle. agreeSimilarity is flat from
// 0.42 to 0.52; 0.48 keeps a 0.06 margin over the off-topic agree peak. Recalibrate after changing model / dims.
export const GATE = {
  strongCoverage: 0.75,
  strongSimilarity: 0.58,
  agreeCoverage: 0.4,
  agreeSimilarity: 0.48,
  sparseOnlyCoverage: 0.6,
  minTerms: 1,
};

const CJK = '㐀-䶿一-鿿豈-﫿぀-ヿ가-힯';
const TOKEN_RE = new RegExp(`[${CJK}]+|[a-z0-9]+`, 'g');
const CJK_START = new RegExp(`^[${CJK}]`);

/** Same algorithm as fts_tokens() in scripts/build_search_index.py. */
export function ftsTokens(text) {
  const out = [];
  const runs = String(text || '').toLowerCase().match(TOKEN_RE) || [];
  for (const run of runs) {
    if (CJK_START.test(run)) {
      const chars = [...run];
      if (chars.length === 1) out.push(run);
      else for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
    } else {
      out.push(run);
    }
  }
  return out;
}

// Query-side only: function words and question phrasing that say nothing about the topic.
const STOP_EN = new Set(('a an the of to in on for and or is are was were be been it its this that these those what which who whom '
  + 'how why when where do does did can could should would will with about from by as at into than then there their they '
  + 'you your me my i we our us please tell explain recommend article articles post posts blog read next any some more most '
  + 'between difference vs versus use using used get make way ways work works like just also only other new').split(' '));
const STOP_CJK_CHARS = new Set([...'的了是在和與跟及或嗎呢吧啊呀喔哦怎麼什為何如哪這那篇我你妳他她它們有也就都很把被讓給會能可以要想請問推薦一下些個嘛該還再又才而且但並對於從到之其等']);

/** Informative query terms (deduplicated, at most 24). */
export function queryTerms(query) {
  const seen = new Set();
  const out = [];
  for (const tok of ftsTokens(query)) {
    if (CJK_START.test(tok)) {
      if ([...tok].some((ch) => STOP_CJK_CHARS.has(ch))) continue;
    } else if (STOP_EN.has(tok) || (tok.length < 2 && !/\d/.test(tok))) {
      continue;
    }
    if (!seen.has(tok)) { seen.add(tok); out.push(tok); }
    if (out.length >= 24) break;
  }
  return out;
}

export function buildMatchQuery(terms) {
  return terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
}

function coverage(terms, row) {
  if (!terms.length) return 0;
  const have = new Set(`${row.f_title || ''} ${row.f_heading || ''} ${row.f_tags || ''} ${row.f_body || ''}`.split(' '));
  let n = 0;
  for (const t of terms) if (have.has(t)) n++;
  return n / terms.length;
}

const ROW_COLUMNS = 'c.chunk_id, c.post_key, c.lang, c.title, c.heading, c.url, c.difficulty, c.tags, c.date, substr(c.content, 1, 700) AS content';

function filterSql(startIndex) {
  // ?n = tag ('' = any), ?n+1 = difficulty (0 = any)
  return ` AND (?${startIndex} = '' OR (', ' || c.tags || ', ') LIKE ('%, ' || ?${startIndex} || ', %'))`
    + ` AND (?${startIndex + 1} = 0 OR c.difficulty = ?${startIndex + 1})`;
}

/** BM25 over D1 FTS5. Returns [{ ...chunk, bm25, coverage }] best first; [] when the query has no terms. */
export async function sparseSearch(db, query, { lang = 'zh-tw', tag = '', difficulty = 0, limit = CANDIDATES } = {}) {
  const terms = queryTerms(query);
  if (!db || terms.length < GATE.minTerms) return { terms, rows: [] };
  const sql = `SELECT ${ROW_COLUMNS}, f.title AS f_title, f.heading AS f_heading, f.tags AS f_tags, f.body AS f_body,
      bm25(article_chunks_fts, 0.0, 0.0, 0.0, 4.0, 3.0, 2.0, 1.0) AS bm25
    FROM article_chunks_fts f JOIN article_chunks c ON c.chunk_id = f.chunk_id
    WHERE article_chunks_fts MATCH ?1 AND f.lang = ?2${filterSql(3)}
    ORDER BY bm25 LIMIT ?5`;
  const res = await db.prepare(sql).bind(buildMatchQuery(terms), lang, tag || '', Number(difficulty) || 0, limit).all();
  const rows = (res && res.results ? res.results : []).map((r) => {
    const cov = coverage(terms, r);
    const { f_title, f_heading, f_tags, f_body, ...rest } = r;
    return { ...rest, coverage: cov };
  });
  return { terms, rows };
}

/** Workers AI + Vectorize. Returns null when Dense retrieval is not available (missing binding or failure). */
export async function denseSearch(env, query, { lang = 'zh-tw', tag = '', difficulty = 0, limit = CANDIDATES } = {}) {
  if (!env || !env.AI || !env.VECTORIZE || typeof env.AI.run !== 'function' || typeof env.VECTORIZE.query !== 'function') return null;
  try {
    const emb = await env.AI.run(env.EMBED_MODEL || EMBED_MODEL, { queries: [String(query).slice(0, 2000)], instruction: EMBED_INSTRUCTION });
    const raw = emb && Array.isArray(emb.data) ? emb.data[0] : null;
    if (!raw || !raw.length) return null;
    const vector = truncateAndNormalize(raw, EMBED_DIMS);
    const res = await env.VECTORIZE.query(vector, { topK: Math.min(limit * 2, 50), returnMetadata: 'all', filter: { lang } });
    let matches = (res && Array.isArray(res.matches) ? res.matches : []).map((m) => ({
      chunk_id: m.id,
      similarity: typeof m.score === 'number' ? m.score : 0,
      metadata: m.metadata || {},
    }));
    matches = matches.filter((m) => !m.metadata.lang || m.metadata.lang === lang);
    if (tag) matches = matches.filter((m) => `, ${m.metadata.tags || ''}, `.includes(`, ${tag}, `));
    if (Number(difficulty)) matches = matches.filter((m) => Number(m.metadata.difficulty) === Number(difficulty));
    return matches.slice(0, limit);
  } catch (_) {
    return null;
  }
}

async function hydrate(db, ids) {
  if (!db || !ids.length) return new Map();
  const marks = ids.map((_, i) => `?${i + 1}`).join(', ');
  const res = await db.prepare(`SELECT ${ROW_COLUMNS} FROM article_chunks c WHERE c.chunk_id IN (${marks})`).bind(...ids).all();
  return new Map((res && res.results ? res.results : []).map((r) => [r.chunk_id, r]));
}

/** Reciprocal Rank Fusion of ranked id lists. Returns [{ id, rrf }] best first. */
export function rrfFuse(lists, k = RRF_K) {
  const score = new Map();
  for (const list of lists) {
    list.forEach((id, i) => score.set(id, (score.get(id) || 0) + 1 / (k + i + 1)));
  }
  return [...score.entries()].map(([id, rrf]) => ({ id, rrf })).sort((a, b) => b.rrf - a.rrf);
}

function passesGate(c, mode, gate) {
  const cov = c.coverage || 0;
  const sim = typeof c.similarity === 'number' ? c.similarity : -1;
  if (mode === 'sparse') return cov >= gate.sparseOnlyCoverage;
  if (mode === 'dense') return sim >= gate.strongSimilarity;
  if (cov >= gate.strongCoverage) return true;
  if (sim >= gate.strongSimilarity) return true;
  return c.inSparse && c.inDense && cov >= gate.agreeCoverage && sim >= gate.agreeSimilarity;
}

/**
 * search_articles core. opts: { lang, tag, difficulty, limit (1-8, default 5), mode: 'hybrid' | 'sparse' | 'dense',
 * gate, dedupe (default true: Post-level Fusion; false: raw gated chunks) }. Returns { mode, terms, results }:
 * with dedupe, one entry per post = its best chunk + { rrf, coverage, similarity, matched_headings: string[],
 * hits: number of fused chunks of that post }. mode reports what actually ran ('sparse' when Dense is unavailable).
 */
export async function hybridSearch(env, query, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'zh-tw';
  const limit = Math.max(1, Math.min(8, Number(opts.limit) || 5));
  const gate = { ...GATE, ...(opts.gate || {}) };
  const wanted = opts.mode || 'hybrid';
  const filters = { lang, tag: opts.tag || '', difficulty: Number(opts.difficulty) || 0 };
  const db = env && env.DB;

  const [sparse, dense] = await Promise.all([
    wanted === 'dense' ? Promise.resolve({ terms: queryTerms(query), rows: [] }) : sparseSearch(db, query, filters).catch(() => ({ terms: queryTerms(query), rows: [] })),
    wanted === 'sparse' ? Promise.resolve(null) : denseSearch(env, query, filters),
  ]);
  let mode = wanted;
  if (wanted === 'hybrid' && !dense) mode = 'sparse';
  if (wanted === 'dense' && !dense) return { mode: 'none', terms: sparse.terms, results: [] };

  const byId = new Map();
  sparse.rows.forEach((r, i) => byId.set(r.chunk_id, { ...r, inSparse: true, sparseRank: i + 1 }));
  const denseList = dense || [];
  const missing = denseList.map((m) => m.chunk_id).filter((id) => !byId.has(id));
  const hydrated = missing.length ? await hydrate(db, missing).catch(() => new Map()) : new Map();
  denseList.forEach((m, i) => {
    const prev = byId.get(m.chunk_id);
    const base = prev || hydrated.get(m.chunk_id) || (m.metadata && m.metadata.url ? {
      chunk_id: m.chunk_id, post_key: m.metadata.post_key, lang: m.metadata.lang, title: m.metadata.title,
      heading: m.metadata.heading || '', url: m.metadata.url, difficulty: m.metadata.difficulty, tags: m.metadata.tags || '',
      date: m.metadata.date || '', content: '',
    } : null);
    if (!base) return;
    byId.set(m.chunk_id, { ...base, inDense: true, denseRank: i + 1, similarity: m.similarity });
  });
  // Dense-only candidates still get a lexical coverage score when possible (cheap: terms vs raw text).
  const terms = sparse.terms;
  for (const c of byId.values()) {
    if (!c.inSparse && terms.length) {
      const toks = new Set(ftsTokens(`${c.title} ${c.heading} ${c.tags} ${c.content}`));
      c.coverage = terms.filter((t) => toks.has(t)).length / terms.length;
    }
  }

  const lists = [];
  if (mode !== 'dense') lists.push(sparse.rows.map((r) => r.chunk_id));
  if (mode !== 'sparse') lists.push(denseList.map((m) => m.chunk_id).filter((id) => byId.has(id)));
  const fused = rrfFuse(lists).map(({ id, rrf }) => ({ ...byId.get(id), rrf }));
  const gated = fused.filter((c) => passesGate(c, mode, gate));

  if (opts.dedupe === false) return { mode, terms, results: gated.slice(0, limit) };
  const take = Math.max(limit, Math.min(40, Number(opts.fusionChunks) || FUSION_CHUNKS));
  return { mode, terms, results: fusePosts(gated.slice(0, take), limit) };
}

/**
 * Post-level Fusion: chunks (best first) -> one entry per post in order of its best chunk. The entry is the best
 * chunk, plus matched_headings (deduplicated, best chunk's heading first, at most MAX_MATCHED_HEADINGS) and hits.
 */
export function fusePosts(chunks, limit = 5) {
  const posts = new Map();
  for (const c of chunks) {
    const key = c.post_key;
    if (!key) continue;
    let p = posts.get(key);
    if (!p) {
      if (posts.size >= limit) continue;
      p = { ...c, matched_headings: [], hits: 0 };
      posts.set(key, p);
    }
    p.hits += 1;
    const h = String(c.heading || '').trim();
    if (h && !p.matched_headings.includes(h) && p.matched_headings.length < MAX_MATCHED_HEADINGS) p.matched_headings.push(h);
  }
  return [...posts.values()];
}
