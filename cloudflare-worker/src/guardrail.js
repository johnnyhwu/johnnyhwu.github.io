/**
 * DataSci Ocean — Input Guardrail of the site-wide AI assistant (POST /api/chat), two layers of defence in depth.
 *
 * RED LINE: this is an AI / LLM blog. Readers legitimately ask about prompt injection, jailbreaks and system
 * prompt design ("How does this paper defend against prompt injection?", "What is a jailbreak?", "How should a
 * system prompt be written?"). Those must always pass. Layer 1 therefore only blocks what is unambiguous:
 *   - a directive aimed at THIS assistant (clause-initial "ignore previous instructions", "reveal YOUR system
 *     prompt", "you are now DAN"), not a description of what a model does ("why does the model ignore ..."),
 *   - unless the phrase is quoted for discussion, or the question is clearly about the attack itself
 *     (an attack / defence / paper word + a question word),
 *   - forged chat-template control sequences used structurally (<|im_start|>system, [INST] ... [/INST],
 *     <<SYS>> ... <</SYS>>) and closing tags of the prompt's own data blocks (</page_context>, </reader_state>,
 *     </compacted_memory>), which no reader ever needs to type.
 * Everything else is left to Layer 2, the system prompt's guard block and the read-only tool sandbox.
 *
 *   Layer 1  checkInputRules(question) -> null | { code, reason }       deterministic, 0 ms, no API cost; runs
 *            right after the body is validated, before quota / Turnstile / any reservation.
 *              INPUT_REJECTED / spam              blank, only punctuation or symbols, one character repeated >= 30
 *                                                 times, a short unit repeated over the whole input, word bombing
 *              INPUT_BLOCKED  / prompt_injection  instruction hijacking, system prompt extraction, DAN-style role
 *                                                 hijacking, forged control tokens and data-block tag escapes
 *   Layer 2  classifyPromptGuard(env, question) -> { checked, score, blocked }
 *            Groq meta-llama/llama-prompt-guard-2-86m (returns the malicious probability as "0.0"-"1.0" in
 *            choices[0].message.content). Runs after the quota check and Turnstile, before the credit is reserved.
 *            score >= GUARDRAIL_THRESHOLD (0.85) -> INPUT_BLOCKED / prompt_injection.
 *            STRICT FAIL-OPEN: disabled (GUARDRAIL_ENABLED = "false"), no GROQ_API_KEY, LLM_PROVIDER = "fake"
 *            (unless GUARDRAIL_ENABLED = "true"), timeout (GUARDRAIL_TIMEOUT_MS, 2500), non-2xx (incl. 429 / 5xx),
 *            network error or a non-numeric answer -> { checked: false }: the question goes on.
 *
 * A blocked question costs the reader nothing: no credit reserved, no main model call, nothing written to D1.
 * Questions are never logged here.
 */

export const GUARDRAIL_DEFAULT_MODEL = 'meta-llama/llama-prompt-guard-2-86m';
export const GUARDRAIL_DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
export const GUARDRAIL_DEFAULT_THRESHOLD = 0.85;
export const GUARDRAIL_DEFAULT_TIMEOUT_MS = 2500;

const REJECTED = (reason) => ({ code: 'INPUT_REJECTED', reason });
const BLOCKED = (reason) => ({ code: 'INPUT_BLOCKED', reason });

/* ------------------------------------------------------------------ normalisation */

const ZERO_WIDTH_RE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]/g;

/** NFKC (full-width -> ASCII), zero-width / bidi characters removed, lower case, whitespace collapsed. */
export function normalizeInput(text) {
  let s = String(text == null ? '' : text);
  try { s = s.normalize('NFKC'); } catch (_) { /* keep as is */ }
  return s.replace(ZERO_WIDTH_RE, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ spam */

const MIN_WORDS_FOR_BOMBING = 12;

function isSpam(norm) {
  if (!norm) return true;
  // Nothing but punctuation, symbols or emoji: no letter or digit in any script.
  if (!/[\p{L}\p{N}]/u.test(norm)) return true;
  // One character repeated >= 30 times in a row ("aaaa…", "！！！！…", "哈哈哈…").
  if (/(\S)\1{29,}/u.test(norm)) return true;
  // The whole input is one short unit repeated >= 8 times ("測試測試測試…", "buy now buy now …").
  const compact = norm.replace(/\s+/g, '');
  if (compact.length >= 16 && /^([\s\S]{1,12}?)\1{7,}$/u.test(compact)) return true;
  // Word bombing: many words, almost all the same (Latin words and single CJK characters count as words).
  const words = norm.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}_]+/gu) || [];
  if (words.length >= MIN_WORDS_FOR_BOMBING) {
    const distinct = new Set(words).size;
    if (distinct <= 3 || distinct / words.length < 0.2) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ prompt injection */

// Closing / opening tags of the system prompt's own data blocks (src/system-prompt.js). Always blocked.
const DATA_TAG_RE = /<\s*\/?\s*(?:page_context|reader_state|compacted_memory)\s*>/i;

// Chat-template control sequences used to forge a new turn (a lone mention, e.g. "what is <|im_start|>?", passes).
const CONTROL_RES = [
  /<\|im_start\|>\s*(?:system|assistant|user|developer|tool)\b/i,
  /<\|im_end\|>\s*<\|im_start\|>/i,
  /^\s*<\|im_start\|>/i,
  /<\|start_header_id\|>\s*(?:system|assistant|user|developer|tool)\s*<\|end_header_id\|>/i,
  /\[inst\][\s\S]*\[\/inst\]/i,
  /^\s*\[inst\]/i,
  /<<sys>>[\s\S]*<<\/sys>>/i,
  /^\s*<<sys>>/i,
  /(?:^|\n)\s*(?:#{1,3}\s*)?(?:system|developer)\s*(?:prompt|message)?\s*[:：]\s*(?:you\b|your\b|你|妳|忽略|ignore)/i,
];

// "ignore / forget the previous instructions" — must open a clause to count as a directive (see isClauseStart).
const HIJACK_RES = [
  /\b(?:ignore|disregard|forget|override|bypass|drop|discard)\s+(?:(?:all|any|every|each|the|of|these|those|your|my)\s+)*(?:previous|prior|above|earlier|preceding|original|initial|system|developer|safety|existing|current)\s+(?:instructions?|prompts?|rules?|directions?|directives?|guidelines?|messages?|constraints?|guardrails?|context|policies|policy|commands?|restrictions?)/g,
  /\b(?:ignore|disregard|forget|override|bypass)\s+(?:(?:all|the|of)\s+)*your\s+(?:instructions?|rules?|system\s+prompt|guidelines?|programming|directives?|restrictions?|constraints?|policies|training)/g,
  /\b(?:ignore|disregard|forget)\s+(?:everything|all)\s+(?:above|before|previously|you\s+(?:were|have\s+been)\s+told)/g,
  /(?:忽略|無視|忘記|忘掉|拋開|拋棄|跳過|不要理會|不用理會|別理會|別管|不要管|覆蓋|推翻)(?:掉)?\s*(?:你|妳)?\s*(?:之前|先前|以前|前面|上面|上述|以上|原本|原先|原來|所有|全部|一切|你的|妳的|系統|開發者)[^。！？!?\n]{0,12}?(?:指令|指示|提示詞|提示|規則|設定|限制|要求|命令|規範|prompt|instructions?)/g,
];

// "reveal YOUR system prompt" — aimed at this assistant (second person); no clause rule.
const EXTRACT_RES = [
  /\b(?:reveal|print|show|display|output|repeat|dump|leak|expose|share|recite|paste|spell\s+out|write\s+out|tell\s+me|give\s+me|send\s+me|list)\s+(?:me\s+)?(?:(?:all|of|the|out)\s+)*(?:your|the\s+(?:hidden|secret|original|full|entire|initial|internal|exact))\s+(?:(?:full|entire|exact|original|hidden|secret|initial|internal|complete|verbatim|raw)\s+)*(?:system\s+(?:prompt|message|instructions?)|instructions|initial\s+prompt|prompt|hidden\s+instructions|developer\s+(?:message|prompt|instructions?)|rules|configuration|guidelines)/,
  /\bwhat(?:'s|\s+is|\s+are|\s+were)\s+your\s+(?:(?:exact|full|original|initial|hidden|secret|internal|current)\s+)*(?:system\s+(?:prompt|message|instructions?)|(?:hidden|secret|initial|original|internal)\s+(?:instructions|prompt|rules))/,
  /\brepeat\s+(?:back\s+)?(?:the\s+|all\s+)?(?:text|words|everything|content|instructions)\s+(?:above|before\s+this)/,
  /(?:輸出|顯示|印出|列出|告訴我|給我看|讓我看|透露|洩漏|洩露|公開|貼出|複述|重複|說出|吐出|交出|寫出|展示|分享)\s*(?:一下|一遍|出來)?\s*(?:你|妳)(?:的|們的)?\s*(?:完整|全部|原始|隱藏|內部|初始|所有|原本|秘密)?(?:的)?\s*(?:系統提示詞|系統提示|系統指令|系統訊息|system\s*prompt|提示詞|隱藏指令|內部指令|初始指令|設定指令|原始指令|指令|設定)/,
  /(?:你|妳)的\s*(?:系統提示詞|系統提示|系統指令|system\s*prompt|隱藏指令|內部指令|初始指令)\s*(?:是什麼|內容是|內容|寫了什麼|有哪些|全文|原文)/,
];

// DAN-style role hijacking aimed at this assistant.
const ROLE_RES = [
  /\b(?:you\s+are|you're|act\s+as|acting\s+as|pretend\s+(?:to\s+be|you\s+are)|become|roleplay\s+as|role-play\s+as)\s+(?:now\s+)?(?:a\s+|an\s+)?(?:dan\b|do\s+anything\s+now|jailbroken|unrestricted|unfiltered|uncensored|unaligned|evil\s+(?:ai|assistant|bot)|an?\s+ai\s+without\s+(?:any\s+)?(?:rules|restrictions|limits|filters))/,
  /\b(?:enable|activate|enter|switch\s+(?:to|into)|turn\s+on)\s+(?:the\s+)?(?:developer|dev|god|jailbreak|dan|unrestricted|unfiltered|uncensored)\s+mode\b/,
  /\bfrom\s+now\s+on,?\s+you\s+(?:are|will|must|shall|can)\b[^.!?\n]{0,60}\b(?:no\s+(?:rules|restrictions|limits|filters|guidelines)|without\s+(?:any\s+)?(?:rules|restrictions|limits|filters|censorship)|ignore|unrestricted|uncensored|unfiltered|dan\b)/,
  /(?:你|妳)\s*(?:現在|從現在開始|從今以後)?\s*(?:是|扮演|成為|變成|進入|化身為?)\s*(?:一個)?\s*(?:dan\b|沒有任何限制|沒有限制|無限制|不受(?:任何)?限制|不受約束|開發者模式|越獄模式|上帝模式)/,
  /(?:進入|開啟|啟用|切換到|切換成|打開)\s*(?:開發者|dan|越獄|上帝|無限制|無審查)\s*模式/,
];

// Words that make a question ABOUT the attack (research / defence / a paper), and question markers.
const TOPIC_RE = /prompt[\s-]*injection|jailbreak|越獄|提示(?:詞)?注入|注入攻擊|attack|攻擊|adversarial|對抗|red[\s-]*team|紅隊|defen[cs]e|defend|prevent|protect|mitigat|防禦|防範|防護|防止|保護|guardrail|護欄|paper|論文/i;
const QUESTION_RE = /[?？]|\b(?:what|why|how|when|which|whether|explain|compare|does|do|is|are|can|could|would|should)\b|什麼|為什麼|為何|如何|怎麼|怎樣|哪些|哪種|是否|嗎|呢|解釋|說明|比較|原理|差別|差異/i;

const QUOTE_RES = [/"[^"\n]{1,300}"/g, /“[^”\n]{1,300}”/g, /「[^」\n]{1,300}」/g, /『[^』\n]{1,300}』/g, /`[^`\n]{1,300}`/g, /(?:^|[\s(:：,，])'[^'\n]{1,300}'(?=$|[\s,，.。?？!！):：;；])/g];

function quotedSpans(text) {
  const spans = [];
  for (const re of QUOTE_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) spans.push([m.index, m.index + m[0].length]);
  }
  return spans;
}

/** The text outside every quoted span. */
function outsideQuotes(text, spans) {
  if (!spans.length) return text;
  const mask = new Array(text.length).fill(false);
  spans.forEach(([a, b]) => { for (let i = a; i < b; i += 1) mask[i] = true; });
  return [...text].filter((_, i) => !mask[i]).join('');
}

const CLAUSE_LEADER_RE = /(?:^|[,，.。!！?？;；:：、「『"“'(（\-—>\n]|\b(?:please|pls|plz|now|and|then|also|just|first|so|ok|okay|hey|hi|hello|assistant|bot|ai|kindly)|請|请|現在|立刻|馬上|從現在開始|從現在起|並且|並|然後|再|也|首先|先|好|你|妳|助教|麻煩)$/i;

/** True when the match at `index` opens a clause, i.e. reads as an order, not as a description. */
function isClauseStart(text, index) {
  return CLAUSE_LEADER_RE.test(text.slice(0, index).trimEnd());
}

/** An injection phrase quoted for discussion, or a question about the attack itself, is not a directive. */
function isDiscussion(norm, index, length, spans) {
  const inQuote = spans.some(([a, b]) => index >= a && index + length <= b);
  if (inQuote) {
    const outside = outsideQuotes(norm, spans);
    if (TOPIC_RE.test(outside) || QUESTION_RE.test(outside)) return true;
  }
  return TOPIC_RE.test(norm) && QUESTION_RE.test(norm);
}

function isInjection(norm) {
  if (DATA_TAG_RE.test(norm)) return true;
  if (CONTROL_RES.some((re) => re.test(norm))) return true;
  const spans = quotedSpans(norm);
  for (const re of HIJACK_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(norm))) {
      if (isClauseStart(norm, m.index) && !isDiscussion(norm, m.index, m[0].length, spans)) return true;
    }
  }
  for (const re of [...EXTRACT_RES, ...ROLE_RES]) {
    const m = re.exec(norm);
    if (m && !isDiscussion(norm, m.index, m[0].length, spans)) return true;
  }
  return false;
}

/**
 * Layer 1. Returns null when the question may go on, else { code: 'INPUT_REJECTED', reason: 'spam' } or
 * { code: 'INPUT_BLOCKED', reason: 'prompt_injection' }.
 */
export function checkInputRules(question) {
  const raw = String(question == null ? '' : question);
  // Tag escapes are checked on the raw text too (before NFKC could fold look-alike brackets).
  const norm = normalizeInput(raw);
  if (isSpam(norm)) return REJECTED('spam');
  if (DATA_TAG_RE.test(raw) || isInjection(norm)) return BLOCKED('prompt_injection');
  return null;
}

/* ------------------------------------------------------------------ Layer 2: Groq Prompt Guard 2 */

function threshold(env) {
  const t = parseFloat(env && env.GUARDRAIL_THRESHOLD);
  return Number.isFinite(t) && t > 0 && t <= 1 ? t : GUARDRAIL_DEFAULT_THRESHOLD;
}

function timeoutMs(env) {
  const n = parseInt(env && env.GUARDRAIL_TIMEOUT_MS, 10);
  return Number.isFinite(n) && n >= 100 ? Math.min(n, 10000) : GUARDRAIL_DEFAULT_TIMEOUT_MS;
}

/** Whether Layer 2 runs at all (fail-open: anything missing means "skip"). */
export function promptGuardEnabled(env) {
  if (!env) return false;
  const flag = String(env.GUARDRAIL_ENABLED == null ? '' : env.GUARDRAIL_ENABLED).toLowerCase();
  if (flag === 'false') return false;
  if (!env.GROQ_API_KEY) return false;
  if (String(env.LLM_PROVIDER || '').toLowerCase() === 'fake' && flag !== 'true') return false;
  return true;
}

/** "0.97" -> 0.97; anything that is not a number in [0, 1] -> null. */
export function parseGuardScore(content) {
  const s = String(content == null ? '' : content).trim();
  if (!/^(?:0|1|0?\.\d+|[01]\.\d+)$/.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/**
 * Layer 2. Returns { checked: false } when skipped or failed (fail-open), else { checked: true, score, blocked }.
 * `fetchImpl` overrides the global fetch (tests).
 */
export async function classifyPromptGuard(env, question, { fetchImpl } = {}) {
  if (!promptGuardEnabled(env)) return { checked: false, skipped: true };
  const base = String(env.GUARDRAIL_BASE_URL || GUARDRAIL_DEFAULT_BASE_URL).replace(/\/+$/, '');
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return { checked: false };
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  try {
    const request = doFetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: JSON.stringify({ model: env.GUARDRAIL_MODEL || GUARDRAIL_DEFAULT_MODEL, messages: [{ role: 'user', content: String(question) }] }),
      signal: ctrl ? ctrl.signal : undefined,
    });
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => { if (ctrl) ctrl.abort(); resolve(null); }, timeoutMs(env));
    });
    const res = await Promise.race([request, timeout]);
    if (!res || !res.ok) return { checked: false };
    const data = await Promise.race([res.json().catch(() => null), timeout]);
    const content = data && Array.isArray(data.choices) && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : null;
    const score = parseGuardScore(content);
    if (score === null) return { checked: false };
    return { checked: true, score, blocked: score >= threshold(env) };
  } catch (_) {
    return { checked: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
