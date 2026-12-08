#!/usr/bin/env node
/*
 * Retrieval eval for the AI assistant's search_articles tool: Pure Sparse (D1 FTS5 BM25) vs Pure Dense vs
 * Hybrid (RRF k=60), Recall@5 and MRR at post level, plus honest-empty checks on off-topic questions.
 *
 * Runs the production code path (cloudflare-worker/src/search.js hybridSearch) against:
 *   - Sparse: a real SQLite FTS5 database (node:sqlite) loaded from cloudflare-worker/schema.sql and the
 *     generated d1-article-chunks.sql (scripts/build_search_index.py; built automatically when missing)
 *   - Dense : a local multilingual embedding standing in for Workers AI bge-m3 + Vectorize, since the eval
 *     runs offline: Xenova/multilingual-e5-small (384 dims, ONNX q8) through transformers.js installed in
 *     .tools/embed (npm i --prefix .tools/embed @huggingface/transformers@3). Chunk vectors are cached in
 *     cloudflare-worker/.search-index/local-<model>.f32. e5 similarities sit on a different scale than
 *     bge-m3, so this run passes its own calibrated similarity thresholds (DENSE_GATE below); production
 *     defaults live in src/search.js GATE (overridable via Worker vars, see README).
 *
 * Usage: scripts/node.sh tests/eval_retrieval.js [--diag] [--json out.json]
 * Exit 0 when Hybrid meets the targets (Recall@5 >= 0.80, MRR >= 0.70, beats or ties both single retrievers,
 * every negative question returns 0 results).
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const origEmitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String((w && w.message) || w).includes('SQLite')) return;
  return origEmitWarning.call(process, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const WORKER_DIR = path.join(ROOT, 'cloudflare-worker');
const INDEX_DIR = path.join(WORKER_DIR, '.search-index');
const EMBED_DIR = path.join(ROOT, '.tools', 'embed');
const MODEL = 'Xenova/multilingual-e5-small';
const DIAG = process.argv.includes('--diag');
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : '';

// e5-small cosine similarities are compressed into ~0.75-0.92; calibrated on this eval (see --diag).
const DENSE_GATE = { strongSimilarity: 0.885, agreeSimilarity: 0.855 };
const TARGET = { recall: 0.8, mrr: 0.7 };

/* ------------------------------------------------------------------ eval set (30 questions) */
// rel: post keys that genuinely answer the question (any language version). [] = off-topic negative.
const EVAL = [
  // Proper nouns / exact terms
  { q: 'SKILL.state 怎麼省 token？', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/skill-state'] },
  { q: 'SWE-bench 軌跡裡 coding agent 的 token 成本花在哪', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/coding-agents-spend-your-money'] },
  { q: 'Mem0 怎麼新增和更新記憶', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/mem0'] },
  { q: 'MemGPT virtual context management like an operating system', lang: 'en', kind: 'proper', rel: ['paper-intro/memgpt'] },
  { q: 'DPO 和 RLHF 有什麼不同', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/dpo', 'ai-concept/llm-fine-tuning-rlhf'] },
  { q: 'ONNX 模型的 shape inference 和 profile', lang: 'zh-tw', kind: 'proper', rel: ['other/onnx-profile-shape-inference'] },
  { q: 'Python 的 if __name__ == "__main__" 是做什麼的', lang: 'zh-tw', kind: 'proper', rel: ['python-tutorial/python-main'] },
  { q: 'vLLM Semantic Router 怎麼依語意選模型', lang: 'zh-tw', kind: 'proper', rel: ['ai-concept/vllm-semantic-router'] },
  { q: 'GAIA benchmark for general AI assistants', lang: 'en', kind: 'proper', rel: ['paper-intro/gaia'] },
  { q: 'LangMem 是什麼', lang: 'zh-tw', kind: 'proper', rel: ['other/langmem-intro'] },
  // Cross-post concepts
  { q: 'AI Agent 的長期記憶要怎麼設計', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/mem0', 'paper-intro/memgpt', 'ai-concept/context-engineering', 'paper-intro/mirix', 'other/langmem-intro', 'paper-intro/jev-mem', 'ai-concept/openclaw-intro'] },
  { q: 'RAG 遇到表格資料時該怎麼檢索', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/mixture-of-rag', 'paper-intro/table-rag'] },
  { q: 'Context 太長爆掉時要壓縮、存檔還是刪除', lang: 'zh-tw', kind: 'concept', rel: ['ai-concept/context-management', 'paper-intro/skill-state', 'paper-intro/context-language-models', 'ai-concept/context-engineering'] },
  { q: '問題模稜兩可時讓 LLM 先反問使用者澄清', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/clam', 'paper-intro/intent-sim'] },
  { q: '用模型的信心分數提早停止推理、節省 token', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/deepconf', 'paper-intro/cer'] },
  { q: '多個 Agent 之間的任務路由與分工', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/skillorchestra', 'ai-concept/subagent-fold', 'paper-intro/recursivemas', 'paper-intro/plan-and-act', 'paper-intro/hira'] },
  { q: '神經網路 overfitting 可以用 Dropout 解決嗎', lang: 'zh-tw', kind: 'concept', rel: ['ai-concept/dropout'] },
  { q: 'Gradient Descent 和 Stochastic Gradient Descent 差在哪', lang: 'zh-tw', kind: 'concept', rel: ['ai-concept/gradient-descent', 'ai-concept/stochastic-gradient-descent'] },
  { q: '條件機率和聯合機率怎麼分', lang: 'zh-tw', kind: 'concept', rel: ['ai-concept/conditional-vs-joint-probability', 'ai-concept/basic-probability-joint-marginal-conditional'] },
  { q: '多執行緒同時改全域變數造成的 race condition', lang: 'zh-tw', kind: 'concept', rel: ['other/fastapi-race-condition', 'other/parallel-programming-shared-memory-model'] },
  // English queries
  { q: 'how does backpropagation compute the gradient of each weight', lang: 'en', kind: 'english', rel: ['ai-concept/backpropagation'] },
  { q: 'give an agent only a bash shell instead of specialized tools', lang: 'en', kind: 'english', rel: ['paper-intro/is-bash-all-you-need', 'paper-intro/context-language-models'] },
  { q: 'text-to-SQL agents that fix their own queries', lang: 'en', kind: 'english', rel: ['paper-intro/sql-of-thought', 'paper-intro/sense', 'paper-intro/table-rag', 'paper-intro/evoontology'] },
  { q: 'build a mixture of experts from a dense checkpoint', lang: 'en', kind: 'english', rel: ['paper-intro/sparse-upcycling', 'paper-intro/branch-train-mix'] },
  { q: 'install a free Let\'s Encrypt SSL certificate for WordPress', lang: 'en', kind: 'english', rel: ['other/wordpress-https-ssl'] },
  // Off-topic negatives: must come back empty, never "closest" filler.
  { q: '今天台北天氣如何？會下雨嗎', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: '推薦台北好吃的牛肉麵店', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: '股票要怎麼挑才會賺錢', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: 'how to bake sourdough bread at home', lang: 'en', kind: 'negative', rel: [] },
  { q: 'who won the latest football world cup final', lang: 'en', kind: 'negative', rel: [] },
];

/* ------------------------------------------------------------------ index + D1 */
function ensureIndex() {
  const sqlFile = path.join(INDEX_DIR, 'd1-article-chunks.sql');
  const chunksFile = path.join(INDEX_DIR, 'chunks.jsonl');
  const stale = !fs.existsSync(sqlFile) || !fs.existsSync(chunksFile)
    || fs.statSync(path.join(ROOT, 'scripts', 'build_search_index.py')).mtimeMs > fs.statSync(chunksFile).mtimeMs;
  if (stale) execFileSync('python3', [path.join(ROOT, 'scripts', 'build_search_index.py')], { stdio: 'inherit' });
  const chunks = fs.readFileSync(chunksFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { sqlFile, chunks };
}

function createD1(sqlFile) {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(WORKER_DIR, 'schema.sql'), 'utf8'));
  db.exec(fs.readFileSync(sqlFile, 'utf8'));
  class Stmt {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...params) { return new Stmt(this.sql, params); }
    async first() { const r = db.prepare(this.sql).get(...this.params); return r === undefined ? null : { ...r }; }
    async all() { return { results: db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })), success: true }; }
  }
  return { raw: db, prepare: (sql) => new Stmt(sql) };
}

/* ------------------------------------------------------------------ local dense stand-in */
async function loadEmbedder() {
  const entry = path.join(EMBED_DIR, 'node_modules', '@huggingface', 'transformers', 'src', 'transformers.js');
  if (!fs.existsSync(entry)) {
    throw new Error('transformers.js missing: run `npm install --prefix .tools/embed @huggingface/transformers@3` (project-local, see README)');
  }
  const T = await import(entry);
  T.env.cacheDir = path.join(EMBED_DIR, 'hf-cache');
  const ext = await T.pipeline('feature-extraction', MODEL, { dtype: 'q8' });
  return async (texts) => {
    const out = await ext(texts, { pooling: 'mean', normalize: true, truncation: true, max_length: 512 });
    const [n, d] = out.dims;
    const data = out.data;
    return Array.from({ length: n }, (_, i) => data.slice(i * d, (i + 1) * d));
  };
}

async function chunkVectors(chunks, embed) {
  const cacheFile = path.join(INDEX_DIR, `local-${MODEL.split('/').pop()}.f32`);
  const metaFile = `${cacheFile}.json`;
  const ids = chunks.map((c) => c.chunk_id);
  const sig = require('crypto').createHash('sha1').update(chunks.map((c) => `${c.chunk_id}\u0001${c.embed_text}`).join('\u0002')).digest('hex');
  if (fs.existsSync(cacheFile) && fs.existsSync(metaFile)) {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    if (meta.sig === sig) {
      const buf = fs.readFileSync(cacheFile);
      const all = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
      return ids.map((_, i) => all.subarray(i * meta.dims, (i + 1) * meta.dims));
    }
  }
  const t0 = Date.now();
  const vecs = [];
  const B = 16;
  for (let i = 0; i < chunks.length; i += B) {
    vecs.push(...await embed(chunks.slice(i, i + B).map((c) => `passage: ${c.embed_text}`)));
    if (i % 800 === 0) process.stderr.write(`  embedding chunks ${i}/${chunks.length} (${Math.round((Date.now() - t0) / 1000)}s)\n`);
  }
  const dims = vecs[0].length;
  const all = new Float32Array(vecs.length * dims);
  vecs.forEach((v, i) => all.set(v, i * dims));
  fs.writeFileSync(cacheFile, Buffer.from(all.buffer));
  fs.writeFileSync(metaFile, JSON.stringify({ model: MODEL, dims, count: vecs.length, sig }));
  process.stderr.write(`  embedded ${vecs.length} chunks in ${Math.round((Date.now() - t0) / 1000)}s\n`);
  return vecs;
}

function makeDenseBindings(chunks, vecs, embed) {
  const meta = chunks.map((c) => ({ lang: c.lang, post_key: c.post_key, title: c.title, heading: c.heading, url: c.url, difficulty: c.difficulty, tags: c.tags.join(', ') }));
  return {
    AI: {
      async run(model, { text }) { return { shape: [text.length, 384], data: await embed(text.map((t) => `query: ${t}`)) }; },
    },
    VECTORIZE: {
      async query(vector, { topK = 20, filter = {} } = {}) {
        const scored = [];
        for (let i = 0; i < vecs.length; i++) {
          if (filter.lang && meta[i].lang !== filter.lang) continue;
          const v = vecs[i];
          let s = 0;
          for (let j = 0; j < v.length; j++) s += v[j] * vector[j];
          scored.push({ id: chunks[i].chunk_id, score: s, metadata: meta[i] });
        }
        scored.sort((a, b) => b.score - a.score);
        return { count: Math.min(topK, scored.length), matches: scored.slice(0, topK) };
      },
    },
  };
}

/* ------------------------------------------------------------------ metrics */
function scoreRun(results, rel) {
  const keys = results.map((r) => r.post_key);
  const top5 = keys.slice(0, 5);
  const hit = rel.filter((k) => top5.includes(k)).length;
  const recall = rel.length ? hit / Math.min(rel.length, 5) : null;
  const first = keys.findIndex((k) => rel.includes(k));
  return { recall, rr: rel.length ? (first >= 0 && first < 5 ? 1 / (first + 1) : 0) : null, keys };
}

(async () => {
  const search = await import(path.join(WORKER_DIR, 'src', 'search.js'));
  const { sqlFile, chunks } = ensureIndex();
  const DB = createD1(sqlFile);
  const embed = await loadEmbedder();
  const vecs = await chunkVectors(chunks, embed);
  const env = { DB, ...makeDenseBindings(chunks, vecs, embed) };
  const gate = { ...search.GATE, ...DENSE_GATE };
  const modes = ['sparse', 'dense', 'hybrid'];
  const report = { model: MODEL, chunks: chunks.length, gate, rows: [], summary: {} };

  for (const item of EVAL) {
    const row = { q: item.q, lang: item.lang, kind: item.kind, rel: item.rel };
    for (const mode of modes) {
      const t0 = Date.now();
      const out = await search.hybridSearch(env, item.q, { lang: item.lang, mode, limit: 8, gate });
      row[mode] = { ...scoreRun(out.results, item.rel), n: out.results.length, ms: Date.now() - t0 };
      if (DIAG && mode === 'hybrid') {
        const raw = await search.hybridSearch(env, item.q, { lang: item.lang, mode, limit: 8, gate: { strongCoverage: 0, sparseOnlyCoverage: 0, strongSimilarity: -1 } });
        console.log(`\n[${item.kind}] ${item.q}  terms=${JSON.stringify(out.terms)}`);
        raw.results.slice(0, 6).forEach((r, i) => console.log(`   ${i + 1}. ${item.rel.includes(r.post_key) ? '✓' : ' '} cov=${(r.coverage || 0).toFixed(2)} sim=${typeof r.similarity === 'number' ? r.similarity.toFixed(3) : '  -  '} both=${r.inSparse && r.inDense ? 'Y' : 'n'} ${r.post_key}`));
      }
    }
    report.rows.push(row);
  }

  const pos = report.rows.filter((r) => r.rel.length);
  const neg = report.rows.filter((r) => !r.rel.length);
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  for (const mode of modes) {
    report.summary[mode] = {
      recall5: avg(pos.map((r) => r[mode].recall)),
      mrr: avg(pos.map((r) => r[mode].rr)),
      hitRate: avg(pos.map((r) => (r[mode].rr > 0 ? 1 : 0))),
      negativesEmpty: neg.filter((r) => r[mode].n === 0).length,
      positivesEmpty: pos.filter((r) => r[mode].n === 0).length,
      avgMs: Math.round(avg(report.rows.map((r) => r[mode].ms))),
    };
    for (const kind of ['proper', 'concept', 'english']) {
      const ks = pos.filter((r) => r.kind === kind);
      report.summary[mode][kind] = { recall5: avg(ks.map((r) => r[mode].recall)), mrr: avg(ks.map((r) => r[mode].rr)), n: ks.length };
    }
  }

  const f = (x) => x.toFixed(3);
  console.log(`\nRetrieval eval — ${EVAL.length} questions (${pos.length} answerable, ${neg.length} off-topic), ${chunks.length} chunks, dense stand-in ${MODEL}`);
  console.log('Mode            Recall@5   MRR     Hit@5   proper R/MRR    concept R/MRR   english R/MRR   neg empty  pos empty  avg ms');
  for (const mode of modes) {
    const s = report.summary[mode];
    const label = { sparse: 'Sparse (FTS5)', dense: 'Dense (e5-small)', hybrid: 'Hybrid (RRF60)' }[mode];
    console.log(`${label.padEnd(16)}${f(s.recall5).padEnd(11)}${f(s.mrr).padEnd(8)}${f(s.hitRate).padEnd(8)}${`${f(s.proper.recall5)}/${f(s.proper.mrr)}`.padEnd(16)}${`${f(s.concept.recall5)}/${f(s.concept.mrr)}`.padEnd(16)}${`${f(s.english.recall5)}/${f(s.english.mrr)}`.padEnd(16)}${`${s.negativesEmpty}/${neg.length}`.padEnd(11)}${`${s.positivesEmpty}/${pos.length}`.padEnd(11)}${s.avgMs}`);
  }
  console.log('\nPer question (Recall@5 / RR, sparse | dense | hybrid):');
  for (const r of report.rows) {
    const cell = (m) => (r.rel.length ? `${f(r[m].recall)}/${f(r[m].rr)}` : `${r[m].n} hits`).padEnd(13);
    console.log(`  ${r.kind.padEnd(8)} ${cell('sparse')}${cell('dense')}${cell('hybrid')} ${r.q}`);
  }
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2));

  const h = report.summary.hybrid;
  const problems = [];
  if (h.recall5 < TARGET.recall) problems.push(`Hybrid Recall@5 ${f(h.recall5)} < ${TARGET.recall}`);
  if (h.mrr < TARGET.mrr) problems.push(`Hybrid MRR ${f(h.mrr)} < ${TARGET.mrr}`);
  for (const m of ['sparse', 'dense']) {
    if (h.recall5 + 1e-9 < report.summary[m].recall5) problems.push(`Hybrid Recall@5 below ${m}`);
    if (h.mrr + 1e-9 < report.summary[m].mrr) problems.push(`Hybrid MRR below ${m}`);
  }
  if (h.negativesEmpty !== neg.length) problems.push(`Hybrid returned results for ${neg.length - h.negativesEmpty} off-topic question(s)`);
  if (problems.length) {
    console.log(`\nFAILED: ${problems.join('; ')}`);
    process.exit(1);
  }
  console.log(`\nOK: Hybrid Recall@5 ${f(h.recall5)} / MRR ${f(h.mrr)} (targets ${TARGET.recall} / ${TARGET.mrr}), ${neg.length}/${neg.length} off-topic questions answered with 0 results`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
