/**
 * DataSci Ocean — LLM provider adapter for the article AI assistant (v3).
 *
 *   streamCompletion({ systemPrompt, messages, env }) -> AsyncGenerator<string>   (text deltas)
 *
 * Two wire formats, picked by env.LLM_PROVIDER:
 *   - "openai-compatible" (default): POST {LLM_BASE_URL}/chat/completions, stream: true
 *       Works with any OpenAI-style endpoint (Groq, OpenRouter, Cloudflare Workers AI /v1, Mistral, ...).
 *       SSE: `data: {"choices":[{"delta":{"content":"..."}}]}` ... `data: [DONE]`
 *   - "gemini": POST {LLM_BASE_URL}/models/{LLM_MODEL}:streamGenerateContent?alt=sse
 *       LLM_BASE_URL defaults to https://generativelanguage.googleapis.com/v1beta.
 *       SSE: `data: {"candidates":[{"content":{"parts":[{"text":"..."}]}}]}`
 *
 * env: LLM_PROVIDER, LLM_BASE_URL, LLM_MODEL, LLM_API_KEY (secret), optional LLM_MAX_TOKENS, LLM_TEMPERATURE.
 *
 * The connection is opened (and its HTTP status checked) before the generator is returned, so a bad key or
 * an upstream outage throws LLMError up front and the caller can refund the reader's quota.
 */

export const GEMINI_DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const UPSTREAM_TIMEOUT_MS = 25000;

export class LLMError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
  }
}

export function providerName(env) {
  const p = String((env && env.LLM_PROVIDER) || 'openai-compatible').trim().toLowerCase();
  return p === 'gemini' ? 'gemini' : 'openai-compatible';
}

/** True when the Worker has enough configuration to call a model. */
export function isConfigured(env) {
  if (!env || !env.LLM_API_KEY || !env.LLM_MODEL) return false;
  return providerName(env) === 'gemini' || !!env.LLM_BASE_URL;
}

function numberVar(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Incremental Server-Sent Events parser. feed(text) returns the `data:` payloads of every event completed
 * so far (multi-line data joined with "\n"); flush() returns the trailing event, if any.
 */
export function createSseParser() {
  let buffer = '';
  let data = [];
  function takeLine(line) {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (line === '') {
      if (!data.length) return null;
      const out = data.join('\n');
      data = [];
      return out;
    }
    if (line.startsWith(':')) return null; // comment / keep-alive
    const i = line.indexOf(':');
    const field = i < 0 ? line : line.slice(0, i);
    let value = i < 0 ? '' : line.slice(i + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') data.push(value);
    return null;
  }
  return {
    feed(chunk) {
      buffer += chunk;
      const events = [];
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const ev = takeLine(line);
        if (ev !== null) events.push(ev);
      }
      return events;
    },
    flush() {
      const events = [];
      if (buffer) { const ev = takeLine(buffer); buffer = ''; if (ev !== null) events.push(ev); }
      const ev = takeLine('');
      if (ev !== null) events.push(ev);
      return events;
    },
  };
}

/** Text delta of one OpenAI-compatible stream event; { done: true } on [DONE]. */
export function parseOpenAIEvent(data) {
  if (data.trim() === '[DONE]') return { done: true, text: '' };
  let obj;
  try { obj = JSON.parse(data); } catch (_) { return { text: '' }; }
  if (obj && obj.error) throw new LLMError(String(obj.error.message || 'upstream error'));
  const choice = obj && Array.isArray(obj.choices) ? obj.choices[0] : null;
  const text = choice && choice.delta && typeof choice.delta.content === 'string' ? choice.delta.content : '';
  return { text, done: false };
}

/** Text delta of one Gemini streamGenerateContent (alt=sse) event. */
export function parseGeminiEvent(data) {
  let obj;
  try { obj = JSON.parse(data); } catch (_) { return { text: '' }; }
  if (obj && obj.error) throw new LLMError(String(obj.error.message || 'upstream error'));
  const cand = obj && Array.isArray(obj.candidates) ? obj.candidates[0] : null;
  const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
  // Skip "thought" parts some Gemini models emit; only the visible answer goes to the reader.
  const text = parts.filter((p) => p && typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
  return { text, done: false };
}

function buildRequest({ systemPrompt, messages, env }) {
  const maxTokens = Math.round(numberVar(env.LLM_MAX_TOKENS, 900, 64, 4096));
  const temperature = numberVar(env.LLM_TEMPERATURE, 0.4, 0, 1.5);
  const model = String(env.LLM_MODEL || '').trim();
  if (providerName(env) === 'gemini') {
    const base = String(env.LLM_BASE_URL || GEMINI_DEFAULT_BASE).replace(/\/+$/, '');
    return {
      url: `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.LLM_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        }),
      },
      parse: parseGeminiEvent,
    };
  }
  const base = String(env.LLM_BASE_URL || '').replace(/\/+$/, '');
  return {
    url: `${base}/chat/completions`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LLM_API_KEY}`, Accept: 'text/event-stream' },
      body: JSON.stringify({
        model,
        stream: true,
        temperature,
        max_tokens: maxTokens,
        messages: [{ role: 'system', content: systemPrompt }, ...messages.map((m) => ({ role: m.role, content: m.content }))],
      }),
    },
    parse: parseOpenAIEvent,
  };
}

async function* readDeltas(body, parse) {
  const parser = createSseParser();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { value, done } = await reader.read();
      const events = done ? parser.feed(decoder.decode()).concat(parser.flush()) : parser.feed(decoder.decode(value, { stream: true }));
      for (const ev of events) {
        const r = parse(ev);
        if (r.text) yield r.text;
        if (r.done) return;
      }
      if (done) return;
    }
  } finally {
    try { reader.releaseLock(); } catch (_) { /* already released */ }
  }
}

/**
 * Opens the upstream stream and returns an async generator of text deltas.
 * Throws LLMError when the provider is not configured, unreachable or answers with a non-2xx status.
 */
export async function streamCompletion({ systemPrompt, messages, env }) {
  if (!isConfigured(env)) throw new LLMError('llm not configured', 503);
  const { url, init, parse } = buildRequest({ systemPrompt, messages, env });
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(url, { ...init, signal: ctrl ? ctrl.signal : undefined });
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw new LLMError('upstream unreachable', 502);
  }
  if (timer) clearTimeout(timer);
  if (!res.ok || !res.body) {
    try { await res.body?.cancel(); } catch (_) { /* ignore */ }
    throw new LLMError(`upstream status ${res.status}`, res.status || 502);
  }
  return readDeltas(res.body, parse);
}
