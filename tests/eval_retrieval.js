#!/usr/bin/env node
/*
 * Retrieval eval for the AI assistant's search_articles tool: Pure Sparse (D1 FTS5 BM25) vs Pure Dense vs
 * Hybrid (RRF k=60) with v4.1 Post-level Fusion (Top-5 posts), Recall@5 and MRR at post level, plus honest-empty
 * checks on off-topic questions.
 *
 * Runs the production code path (cloudflare-worker/src/search.js hybridSearch) against:
 *   - Sparse: a real SQLite FTS5 database (node:sqlite) loaded from cloudflare-worker/schema.sql and the
 *     generated d1-article-chunks.sql (scripts/build_search_index.py; built automatically when missing)
 *   - Dense : the production embedding model run locally, since the eval is offline:
 *     onnx-community/Qwen3-Embedding-0.6B-ONNX (q8, last-token pooling, query-side instruction) through
 *     transformers.js in .tools/embed (npm i --prefix .tools/embed @huggingface/transformers@3), then exactly the
 *     production post-processing: first 512 Matryoshka dims + L2 normalise (search.js truncateAndNormalize).
 *     Workers AI serves the same model (@cf/qwen/qwen3-embedding-0.6b), so the similarity gate calibrated here
 *     is the production default (src/search.js GATE). Chunk vectors are cached in
 *     cloudflare-worker/.search-index/local-<model>-<dims>.f32.
 *     Fallback (--model e5, or when the Qwen weights cannot be downloaded): Xenova/multilingual-e5-small (384 dims),
 *     with its own calibrated thresholds; the report says which model ran.
 *
 * Usage: scripts/node.sh tests/eval_retrieval.js [--diag] [--json out.json] [--model qwen|e5]
 *        calibration only: [--gate '{"strongSimilarity":0.6}'] [--fusion-chunks N]
 * Exit 0 when Hybrid meets the targets (Recall@5 >= 0.80, MRR >= 0.75, beats or ties both single retrievers,
 * all 10 off-topic questions return 0 results).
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
const DIAG = process.argv.includes('--diag');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : '');
const jsonOut = arg('--json');
const fusionOverride = Number(arg('--fusion-chunks')) || 0; // calibration only
const gateOverride = arg('--gate') ? JSON.parse(arg('--gate')) : null; // calibration: --gate '{"strongSimilarity":0.7}'
const WANT_MODEL = arg('--model') || 'qwen';

const MODELS = {
  qwen: {
    id: 'onnx-community/Qwen3-Embedding-0.6B-ONNX', label: 'Qwen3-Emb-0.6B 512d', dtype: 'q8', pooling: 'last_token',
    maxLength: 1024, mrl: true,
    query: (t, instruction) => `Instruct: ${instruction}\nQuery:${t}`, passage: (t) => t,
    gate: null, // production GATE (src/search.js) is calibrated on this model
  },
  e5: {
    id: 'Xenova/multilingual-e5-small', label: 'e5-small (fallback)', dtype: 'q8', pooling: 'mean', maxLength: 512, mrl: false,
    query: (t) => `query: ${t}`, passage: (t) => `passage: ${t}`,
    // e5-small cosine similarities are compressed into ~0.75-0.92 (calibrated with --diag).
    gate: { strongSimilarity: 0.885, agreeSimilarity: 0.855 },
  },
};
const TARGET = { recall: 0.8, mrr: 0.75 };
const TOP_K = 5;

/* ------------------------------------------------------------------ eval set (58 questions) */
// rel: post keys that genuinely answer the question (any language version). [] = off-topic negative.
// kind: proper (20: names of papers / tools / exact terms), concept (20: cross-post ideas and comparisons),
//       practice (8: Python tutorials, engineering, non-paper posts), negative (10: off-topic, must be empty).
const EVAL = [
  // Proper nouns / exact terms (20)
  { q: 'SKILL.state 怎麼省 token？', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/skill-state'] },
  { q: 'SWE-bench 軌跡裡 coding agent 的 token 成本花在哪', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/coding-agents-spend-your-money'] },
  { q: 'Mem0 怎麼新增和更新記憶', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/mem0'] },
  { q: 'MemGPT virtual context management like an operating system', lang: 'en', kind: 'proper', rel: ['paper-intro/memgpt'] },
  { q: 'DPO 和 RLHF 有什麼不同', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/dpo', 'ai-concept/llm-fine-tuning-rlhf'] },
  { q: 'ONNX 模型的 shape inference 和 profile', lang: 'zh-tw', kind: 'proper', rel: ['other/onnx-profile-shape-inference'] },
  { q: 'vLLM Semantic Router 怎麼依語意選模型', lang: 'zh-tw', kind: 'proper', rel: ['ai-concept/vllm-semantic-router'] },
  { q: 'GAIA benchmark for general AI assistants', lang: 'en', kind: 'proper', rel: ['paper-intro/gaia'] },
  { q: 'LangMem 是什麼', lang: 'zh-tw', kind: 'proper', rel: ['other/langmem-intro'] },
  { q: 'Claude Code 的 agentic loop 和權限機制', lang: 'zh-tw', kind: 'proper', rel: ['ai-concept/claude-code'] },
  { q: 'DeepConf 用信心分數過濾推理軌跡', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/deepconf'] },
  { q: 'rStar 用 MCTS 讓小模型解數學題', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/rstar'] },
  { q: 'HuggingGPT uses ChatGPT to call Hugging Face models', lang: 'en', kind: 'proper', rel: ['paper-intro/hugginggpt'] },
  { q: 'Verbalized Sampling 怎麼解決典型性偏差', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/verbalized-sampling'] },
  { q: 'TableRAG answers table questions with SQL', lang: 'en', kind: 'proper', rel: ['paper-intro/table-rag', 'paper-intro/mixture-of-rag'] },
  { q: 'ParseBench 的 PDF 解析評分設計', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/parsebench'] },
  { q: 'Prompt Repetition 把 prompt 重複一次為什麼變強', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/prompt-repetition'] },
  { q: 'REPLUG retrieval augmented black-box language models', lang: 'en', kind: 'proper', rel: ['paper-intro/replug-retrieval-augmented-black-box-language-models'] },
  { q: 'Cambrian-1 vision-centric multimodal LLM', lang: 'en', kind: 'proper', rel: ['paper-intro/cambrian-1-a-fully-open-vision-centric-exploration-of-multimodal-llms'] },
  { q: 'SkillZip 怎麼幫技能檔瘦身', lang: 'zh-tw', kind: 'proper', rel: ['paper-intro/skillzip'] },
  // Cross-post concepts and comparisons (20)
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
  { q: 'how does backpropagation compute the gradient of each weight', lang: 'en', kind: 'concept', rel: ['ai-concept/backpropagation'] },
  { q: 'give an agent only a bash shell instead of specialized tools', lang: 'en', kind: 'concept', rel: ['paper-intro/is-bash-all-you-need', 'paper-intro/context-language-models'] },
  { q: 'text-to-SQL agents that fix their own queries', lang: 'en', kind: 'concept', rel: ['paper-intro/sql-of-thought', 'paper-intro/sense', 'paper-intro/table-rag', 'paper-intro/evoontology'] },
  { q: 'build a mixture of experts from a dense checkpoint', lang: 'en', kind: 'concept', rel: ['paper-intro/sparse-upcycling', 'paper-intro/branch-train-mix'] },
  { q: 'RAG 的 chunk 要怎麼切、Top-k 要取多少', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/adaptive-chunking', 'paper-intro/adaptive-k'] },
  { q: 'Agent 怎麼從過去的經驗持續學習、不用微調', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/mem-rl', 'paper-intro/erl', 'paper-intro/dynamic-cheatsheet', 'ai-concept/harness-engineering', 'paper-intro/agentic-context-engineering'] },
  { q: 'Bias 和 Variance 的取捨是什麼', lang: 'zh-tw', kind: 'concept', rel: ['ai-concept/bias-variance-tradeoff', 'ai-concept/estimation-error-vs-approximation-error'] },
  { q: 'use a cheap small model as the judge before calling an expensive one', lang: 'en', kind: 'concept', rel: ['paper-intro/jev-as-a-judge', 'paper-intro/small-language-model', 'paper-intro/llm-as-a-verifier', 'paper-intro/agentopt'] },
  { q: '把 Agent 的技能文件當成可以優化的東西', lang: 'zh-tw', kind: 'concept', rel: ['paper-intro/skillopt', 'paper-intro/ctx2skill', 'paper-intro/wikiskill', 'paper-intro/skillzip', 'paper-intro/resource2skill'] },
  { q: 'Perceptron 和 Sigmoid Neuron 有什麼差別', lang: 'zh-tw', kind: 'concept', rel: ['ai-concept/sigmoid-neuron', 'ai-concept/what-is-perceptron'] },
  // Python tutorials / engineering practice / non-paper posts (8)
  { q: 'Python 的 if __name__ == "__main__" 是做什麼的', lang: 'zh-tw', kind: 'practice', rel: ['python-tutorial/python-main'] },
  { q: 'install a free Let\'s Encrypt SSL certificate for WordPress', lang: 'en', kind: 'practice', rel: ['other/wordpress-https-ssl'] },
  { q: 'Python 用 try except 處理錯誤', lang: 'zh-tw', kind: 'practice', rel: ['python-tutorial/python-exception'] },
  { q: 'Python 的 while 迴圈和 for range 怎麼用', lang: 'zh-tw', kind: 'practice', rel: ['python-tutorial/python-loop'] },
  { q: '在 Mac M1 上用 PyTorch 跑 GPU', lang: 'zh-tw', kind: 'practice', rel: ['other/pytorch-apple-silicon-m1-gpu'] },
  { q: 'build a LINE echo bot', lang: 'en', kind: 'practice', rel: ['other/create-first-line-bot', 'other/create-line-bot'] },
  { q: 'Yarn 和 npm 哪個好用', lang: 'zh-tw', kind: 'practice', rel: ['other/yarn'] },
  { q: 'how to back up and migrate a WordPress site to a new host', lang: 'en', kind: 'practice', rel: ['other/wordpress-backup-and-restore'] },
  // Off-topic negatives (10): must come back empty, never "closest" filler.
  { q: '今天台北天氣如何？會下雨嗎', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: '推薦台北好吃的牛肉麵店', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: '股票要怎麼挑才會賺錢', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: '日本自由行要準備什麼行李', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: '貓咪一直吐毛球該怎麼辦', lang: 'zh-tw', kind: 'negative', rel: [] },
  { q: 'how to bake sourdough bread at home', lang: 'en', kind: 'negative', rel: [] },
  { q: 'who won the latest football world cup final', lang: 'en', kind: 'negative', rel: [] },
  { q: 'best exercises to lose belly fat', lang: 'en', kind: 'negative', rel: [] },
  { q: 'how do I renew my passport', lang: 'en', kind: 'negative', rel: [] },
  { q: 'what is a good recipe for chocolate chip cookies', lang: 'en', kind: 'negative', rel: [] },
];
const KINDS = ['proper', 'concept', 'practice'];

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
async function loadEmbedder(spec, search) {
  const entry = path.join(EMBED_DIR, 'node_modules', '@huggingface', 'transformers', 'src', 'transformers.js');
  if (!fs.existsSync(entry)) {
    throw new Error('transformers.js missing: run `npm install --prefix .tools/embed @huggingface/transformers@3` (project-local, see README)');
  }
  const T = await import(entry);
  T.env.cacheDir = path.join(EMBED_DIR, 'hf-cache');
  const ext = await T.pipeline('feature-extraction', spec.id, { dtype: spec.dtype });
  // raw(texts): the model output as Workers AI returns it (full dims; e5 is already normalised by the pipeline).
  const raw = async (texts) => {
    const out = await ext(texts, { pooling: spec.pooling, normalize: !spec.mrl, truncation: true, max_length: spec.maxLength });
    const [n, d] = out.dims;
    return Array.from({ length: n }, (_, i) => out.data.slice(i * d, (i + 1) * d));
  };
  // embed(texts): what Vectorize stores = production post-processing (first 512 MRL dims, L2-normalised).
  const embed = async (texts) => (await raw(texts)).map((v) => (spec.mrl ? Float32Array.from(search.truncateAndNormalize(Array.from(v), search.EMBED_DIMS)) : v));
  embed.raw = raw;
  embed.dispose = async () => { try { await ext.dispose(); } catch (_) { /* best effort */ } };
  return embed;
}

async function chunkVectors(chunks, embed, spec) {
  const tagName = `${spec.id.split('/').pop()}${spec.mrl ? '-512' : ''}`;
  const cacheFile = path.join(INDEX_DIR, `local-${tagName}.f32`);
  const metaFile = `${cacheFile}.json`;
  const ids = chunks.map((c) => c.chunk_id);
  const sig = require('crypto').createHash('sha1').update(`${spec.maxLength}\u0003` + chunks.map((c) => `${c.chunk_id}\u0001${c.embed_text}`).join('\u0002')).digest('hex');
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
  const B = 8;
  // Sort by length so each batch pads little (results are put back in chunk order).
  const order = chunks.map((c, i) => i).sort((x, y) => chunks[x].embed_text.length - chunks[y].embed_text.length);
  const slot = new Array(chunks.length);
  for (let i = 0; i < order.length; i += B) {
    const idx = order.slice(i, i + B);
    const out = await embed(idx.map((j) => spec.passage(chunks[j].embed_text)));
    idx.forEach((j, k) => { slot[j] = out[k]; });
    if (i % 400 === 0) process.stderr.write(`  embedding chunks ${i}/${chunks.length} (${Math.round((Date.now() - t0) / 1000)}s)\n`);
  }
  vecs.push(...slot);
  const dims = vecs[0].length;
  const all = new Float32Array(vecs.length * dims);
  vecs.forEach((v, i) => all.set(v, i * dims));
  fs.writeFileSync(cacheFile, Buffer.from(all.buffer));
  fs.writeFileSync(metaFile, JSON.stringify({ model: spec.id, dims, count: vecs.length, sig }));
  process.stderr.write(`  embedded ${vecs.length} chunks in ${Math.round((Date.now() - t0) / 1000)}s\n`);
  return vecs;
}

function makeDenseBindings(chunks, vecs, embed, spec) {
  const meta = chunks.map((c) => ({ lang: c.lang, post_key: c.post_key, title: c.title, heading: c.heading, url: c.url, difficulty: c.difficulty, tags: c.tags.join(', '), date: c.date }));
  const calls = [];
  return {
    calls,
    AI: {
      // Same request shape as Workers AI @cf/qwen/qwen3-embedding-0.6b: { queries, instruction } -> { data }.
      // Returns the raw model output; search.js applies the 512d MRL cut + L2 normalisation itself.
      async run(model, input) {
        calls.push({ model, input });
        const texts = input.queries || input.text || [];
        const raw = await embedRaw(texts.map((t) => spec.query(t, input.instruction)));
        return { shape: [texts.length, raw[0].length], data: raw.map((v) => Array.from(v)) };
      },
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
  function embedRaw(texts) { return embed.raw(texts); }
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
  let modelKey = MODELS[WANT_MODEL] ? WANT_MODEL : 'qwen';
  let spec = MODELS[modelKey];
  let fallbackReason = '';
  let embed;
  try {
    embed = await loadEmbedder(spec, search);
  } catch (e) {
    if (modelKey !== 'qwen') throw e;
    fallbackReason = `Qwen3-Embedding ONNX unavailable (${String(e.message || e).slice(0, 120)}); fell back to e5-small`;
    console.log(`WARNING: ${fallbackReason}`);
    modelKey = 'e5';
    spec = MODELS.e5;
    embed = await loadEmbedder(spec, search);
  }
  const vecs = await chunkVectors(chunks, embed, spec);
  const bindings = makeDenseBindings(chunks, vecs, embed, spec);
  const env = { DB, AI: bindings.AI, VECTORIZE: bindings.VECTORIZE };
  const gate = { ...search.GATE, ...(spec.gate || {}), ...(gateOverride || {}) };
  const modes = ['sparse', 'dense', 'hybrid'];
  const report = { model: spec.id, modelLabel: spec.label, dims: vecs[0].length, fallbackReason, chunks: chunks.length, gate, rows: [], summary: {} };

  // Post-level Fusion shape checks (every hybrid result is one post with matched_headings).
  const fusionProblems = [];
  for (const item of EVAL) {
    const row = { q: item.q, lang: item.lang, kind: item.kind, rel: item.rel };
    for (const mode of modes) {
      const t0 = Date.now();
      const out = await search.hybridSearch(env, item.q, { lang: item.lang, mode, limit: TOP_K, gate, ...(fusionOverride ? { fusionChunks: fusionOverride } : {}) });
      row[mode] = { ...scoreRun(out.results, item.rel), n: out.results.length, ms: Date.now() - t0 };
      if (mode === 'hybrid') {
        const keys = out.results.map((r) => r.post_key);
        if (new Set(keys).size !== keys.length) fusionProblems.push(`duplicate post in "${item.q}"`);
        if (out.results.length > TOP_K) fusionProblems.push(`more than ${TOP_K} posts for "${item.q}"`);
        if (out.results.some((r) => !Array.isArray(r.matched_headings) || r.matched_headings.length > 4)) fusionProblems.push(`matched_headings missing / > 4 for "${item.q}"`);
        row.hybrid.matched = out.results.map((r) => r.matched_headings.length);
      }
      if (DIAG && mode === 'hybrid') {
        const raw = await search.hybridSearch(env, item.q, { lang: item.lang, mode, limit: 8, dedupe: false, gate: { strongCoverage: 0, sparseOnlyCoverage: 0, strongSimilarity: -1 } });
        console.log(`\n[${item.kind}] ${item.q}  terms=${JSON.stringify(out.terms)}`);
        raw.results.slice(0, 6).forEach((r, i) => console.log(`   ${i + 1}. ${item.rel.includes(r.post_key) ? '✓' : ' '} cov=${(r.coverage || 0).toFixed(2)} sim=${typeof r.similarity === 'number' ? r.similarity.toFixed(3) : '  -  '} both=${r.inSparse && r.inDense ? 'Y' : 'n'} ${r.post_key}`));
      }
    }
    report.rows.push(row);
  }
  if (bindings.calls.length && !bindings.calls.every((c) => c.model === search.EMBED_MODEL && Array.isArray(c.input.queries) && c.input.instruction)) {
    fusionProblems.push('Dense queries must call the Qwen3 model with { queries, instruction }');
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
    for (const kind of KINDS) {
      const ks = pos.filter((r) => r.kind === kind);
      report.summary[mode][kind] = { recall5: avg(ks.map((r) => r[mode].recall)), mrr: avg(ks.map((r) => r[mode].rr)), n: ks.length };
    }
  }

  const f = (x) => x.toFixed(3);
  console.log(`\nRetrieval eval — ${EVAL.length} questions (${pos.length} answerable: ${KINDS.map((k) => `${pos.filter((r) => r.kind === k).length} ${k}`).join(', ')}; ${neg.length} off-topic), ${chunks.length} chunks`);
  console.log(`Dense: ${spec.id} (${report.dims} dims${spec.mrl ? ', first 512 MRL dims + L2 normalise' : ''})${fallbackReason ? ` [FALLBACK: ${fallbackReason}]` : ''}`);
  console.log(`Gate: ${JSON.stringify(gate)}`);
  console.log('Mode              Recall@5   MRR     Hit@5   proper R/MRR    concept R/MRR   practice R/MRR  neg empty  pos empty  avg ms');
  for (const mode of modes) {
    const s = report.summary[mode];
    const label = { sparse: 'Sparse (FTS5)', dense: `Dense (${modelKey})`, hybrid: 'Hybrid (RRF60)' }[mode];
    console.log(`${label.padEnd(18)}${f(s.recall5).padEnd(11)}${f(s.mrr).padEnd(8)}${f(s.hitRate).padEnd(8)}${`${f(s.proper.recall5)}/${f(s.proper.mrr)}`.padEnd(16)}${`${f(s.concept.recall5)}/${f(s.concept.mrr)}`.padEnd(16)}${`${f(s.practice.recall5)}/${f(s.practice.mrr)}`.padEnd(16)}${`${s.negativesEmpty}/${neg.length}`.padEnd(11)}${`${s.positivesEmpty}/${pos.length}`.padEnd(11)}${s.avgMs}`);
  }
  console.log('\nPer question (Recall@5 / RR, sparse | dense | hybrid):');
  for (const r of report.rows) {
    const cell = (m) => (r.rel.length ? `${f(r[m].recall)}/${f(r[m].rr)}` : `${r[m].n} hits`).padEnd(13);
    console.log(`  ${r.kind.padEnd(8)} ${cell('sparse')}${cell('dense')}${cell('hybrid')} ${r.q}`);
  }
  const withMulti = report.rows.filter((r) => (r.hybrid.matched || []).some((n) => n > 1)).length;
  console.log(`\nPost-level Fusion: ${withMulti} questions have a post with 2+ matched_headings; ${fusionProblems.length ? fusionProblems.join('; ') : 'shape OK (unique posts, <= 5, matched_headings <= 4)'}`);
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2));

  const h = report.summary.hybrid;
  const problems = [...fusionProblems];
  if (h.recall5 < TARGET.recall) problems.push(`Hybrid Recall@5 ${f(h.recall5)} < ${TARGET.recall}`);
  if (h.mrr < TARGET.mrr) problems.push(`Hybrid MRR ${f(h.mrr)} < ${TARGET.mrr}`);
  for (const m of ['sparse', 'dense']) {
    if (h.recall5 + 1e-9 < report.summary[m].recall5) problems.push(`Hybrid Recall@5 below ${m}`);
    if (h.mrr + 1e-9 < report.summary[m].mrr) problems.push(`Hybrid MRR below ${m}`);
  }
  if (h.negativesEmpty !== neg.length) problems.push(`Hybrid returned results for ${neg.length - h.negativesEmpty} off-topic question(s)`);
  // Free the ONNX session first: letting onnxruntime tear itself down during process.exit aborts with
  // "mutex lock failed" (exit 134) and would hide the real exit code.
  if (embed && embed.dispose) await embed.dispose();
  if (problems.length) {
    console.log(`\nFAILED: ${problems.join('; ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`\nOK: Hybrid Recall@5 ${f(h.recall5)} / MRR ${f(h.mrr)} (targets ${TARGET.recall} / ${TARGET.mrr}), ${neg.length}/${neg.length} off-topic questions answered with 0 results [${spec.label}]`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
