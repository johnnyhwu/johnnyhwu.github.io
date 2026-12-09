/**
 * DataSci Ocean — internal accounting for the AI assistant's Weekly Credits (v4.1).
 *
 *   1 credit = 0.0001 USD  (1,000 credits = 0.10 USD)
 *
 * Every model is priced at the market rate of its paid equivalent (USD per 1M tokens), even when the route we
 * call is a free tier: credits measure "how much assistant" a reader used, so one free provider going away never
 * changes what a question costs. Weekly budgets live in src/chat.js (anonymous 250 / signed in 500 / pro 3,000).
 * Readers never see credits or dollars; the API only returns percent_remaining.
 *
 * MODEL_PRICING is keyed by a normalised model id (see normaliseModelId): provider prefixes ("@cf/qwen/",
 * "openai/", "groq/") and ":free" suffixes are dropped, so "@cf/qwen/qwen3.8-27b" and "qwen/qwen3.8-27b:free"
 * share a price. The table is reviewed with scripts/sync_model_pricing.py (OpenRouter public model list) and
 * edited by hand; unknown models fall back to `default`.
 */

export const USD_PER_CREDIT = 0.0001;

/** USD per 1M tokens (paid-equivalent market rate). Update with scripts/sync_model_pricing.py --diff. */
export const MODEL_PRICING = {
  'qwen3.8-27b': { input: 0.10, output: 0.40 },
  'glm-4.7-flash': { input: 0.07, output: 0.40 },
  'gpt-oss-120b': { input: 0.10, output: 0.50 },
  'nemotron-3-ultra': { input: 0.60, output: 1.80 },
  'nemotron-3.5-lightning': { input: 0.05, output: 0.20 },
  'gemma-4-31b-it': { input: 0.10, output: 0.30 },
  'fake-agent-1': { input: 0.10, output: 0.40 },
  default: { input: 0.10, output: 0.40 },
};

/** "@cf/qwen/Qwen3.8-27B:free" -> "qwen3.8-27b". */
export function normaliseModelId(model) {
  let id = String(model || '').trim().toLowerCase();
  id = id.replace(/:(free|beta|extended|thinking)$/, '');
  const slash = id.lastIndexOf('/');
  if (slash >= 0) id = id.slice(slash + 1);
  return id;
}

/** Price of a model: exact normalised key, then the longest key contained in the id, then `default`. */
export function modelPrice(model, table = MODEL_PRICING) {
  const id = normaliseModelId(model);
  if (table[id]) return table[id];
  let best = null;
  for (const key of Object.keys(table)) {
    if (key !== 'default' && id.includes(key) && (!best || key.length > best.length)) best = key;
  }
  return best ? table[best] : table.default;
}

const CJK_RE = /[㐀-鿿豈-﫿぀-ヿ가-힯　-〿＀-￯]/g;

/**
 * Conservative token estimate for text we did not get a usage report for: about one token per CJK character
 * and one per 4 other characters (rounded up). Errs high, which only ever charges a little more.
 */
export function estimateTokens(text) {
  const s = typeof text === 'string' ? text : JSON.stringify(text == null ? '' : text);
  if (!s) return 0;
  const cjk = (s.match(CJK_RE) || []).length;
  return cjk + Math.ceil((s.length - cjk) / 4);
}

/** Unrounded credits of one model call (sum these over a turn, then round once with computeCredits). */
export function usageCredits({ model, inputTokens = 0, outputTokens = 0 } = {}) {
  const p = modelPrice(model);
  const usd = ((Math.max(0, Number(inputTokens) || 0) * p.input) + (Math.max(0, Number(outputTokens) || 0) * p.output)) / 1e6;
  return usd / USD_PER_CREDIT;
}

/** Whole credits for an unrounded total: rounded up, at least `minimum` (1 for a successful answer). */
export function roundCredits(total, minimum = 1) {
  return Math.max(minimum, Math.ceil((Number(total) || 0) - 1e-9));
}

/**
 * Credits for one model call (or a whole turn's summed tokens). At least 1 credit for a successful answer.
 * computeCredits({ model, inputTokens, outputTokens }) -> integer
 */
export function computeCredits({ model, inputTokens = 0, outputTokens = 0, minimum = 1 } = {}) {
  return roundCredits(usageCredits({ model, inputTokens, outputTokens }), minimum);
}
