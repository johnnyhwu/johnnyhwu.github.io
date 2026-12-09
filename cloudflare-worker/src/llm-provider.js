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
 *
 * v4 (site-wide agent): createProviderStreamFn(env) returns a pi-agent-core `streamFn` that speaks the same two
 * wire formats WITH tool calling (OpenAI `tools` / `tool_calls`, Gemini `functionDeclarations` / `functionCall`)
 * and emits pi-ai AssistantMessageEvents; "fake" returns the deterministic Fake LLM (src/fake-llm.js).
 *
 * v4.1 routing (backward compatible: without LLM_ROUTES_JSON the single LLM_PROVIDER / LLM_BASE_URL / LLM_MODEL /
 * LLM_API_KEY route behaves exactly as before):
 *   - LLM_ROUTES_JSON: ordered JSON array of routes
 *       [{ "name": "workers-ai", "provider": "openai-compatible", "base_url": "https://.../ai/v1",
 *          "model": "@cf/qwen/qwen3.8-27b", "api_key_env": "CF_AI_TOKEN", "max_input_tokens": 24000 },
 *        { "name": "groq", "provider": "openai-compatible", "base_url": "https://api.groq.com/openai/v1",
 *          "model": "qwen/qwen3.8-27b", "api_key_env": "GROQ_API_KEY", "max_input_tokens": 6500 }, ...]
 *     api_key_env names the Worker secret holding that route's key (default LLM_API_KEY); a route whose key is
 *     missing is ignored. Each model call estimates its input tokens (system prompt + transcript + tool schemas);
 *     a route whose max_input_tokens is lower is skipped (e.g. Groq's free 8K TPM), and an upstream 408 / 429 / 5xx /
 *     timeout before any output fails over to the next route. Only when every route fails does the call error
 *     (the chat route then refunds the question).
 *   - Cloudflare AI Gateway: when a route's base_url is an AI Gateway URL (gateway.ai.cloudflare.com) or
 *     LLM_GATEWAY_HEADERS = "true", requests carry x-dso-tier (anon | free | pro) and x-dso-est-tokens for Gateway
 *     dynamic-routing rules, plus cf-aig-authorization when the AI_GATEWAY_TOKEN secret is set.
 *   - LLM_MAX_TOKENS defaults to 1024 output tokens.
 * The assistant message of every call records the route that answered (message.model / message.route) and its
 * input-token estimate (message.estInputTokens), which src/chat.js uses for Weekly Credit accounting.
 */

import { getSystemMessageText, getCurrentTools } from '@earendil-works/pi-ai';
import { createAssistantWriter, contentToText, toolCallId } from './assistant-stream.js';
import { createFakeStreamFn, FAKE_MODEL } from './fake-llm.js';
import { estimateTokens } from './pricing.js';

export const GEMINI_DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_MAX_TOKENS = 1024;
const UPSTREAM_TIMEOUT_MS = 25000;
/** Upstream statuses that move on to the next route (0 = unreachable / timeout). */
export const FAILOVER_STATUSES = new Set([0, 408, 429, 500, 502, 503, 504]);

export class LLMError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
  }
}

export function providerName(env) {
  const p = String((env && env.LLM_PROVIDER) || 'openai-compatible').trim().toLowerCase();
  if (p === 'fake') return 'fake';
  return p === 'gemini' ? 'gemini' : 'openai-compatible';
}

function routeProvider(p) {
  const v = String(p || 'openai-compatible').trim().toLowerCase();
  return v === 'gemini' ? 'gemini' : v === 'fake' ? 'fake' : 'openai-compatible';
}

/**
 * Usable routes of LLM_ROUTES_JSON ([] when unset or invalid). Each: { name, provider, baseUrl, model, apiKey,
 * maxInputTokens }. Routes without a model, without a base URL (openai-compatible) or whose key secret is missing
 * are dropped.
 */
export function parseRoutes(env) {
  const raw = env && env.LLM_ROUTES_JSON;
  if (!raw) return [];
  let list;
  try { list = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (_) { return []; }
  if (!Array.isArray(list)) return [];
  return list.slice(0, 8).map((r, i) => {
    if (!r || typeof r !== 'object') return null;
    const provider = routeProvider(r.provider);
    const model = String(r.model || '').trim();
    const baseUrl = String(r.base_url || (provider === 'gemini' ? GEMINI_DEFAULT_BASE : '')).trim().replace(/\/+$/, '');
    const apiKey = provider === 'fake' ? '' : String(env[String(r.api_key_env || 'LLM_API_KEY')] || '');
    const max = Number(r.max_input_tokens);
    if (provider !== 'fake' && (!model || !apiKey || (provider === 'openai-compatible' && !baseUrl))) return null;
    return { name: String(r.name || `route-${i + 1}`).slice(0, 40), provider, baseUrl, model: model || FAKE_MODEL.id, apiKey, maxInputTokens: Number.isFinite(max) && max > 0 ? max : 0 };
  }).filter(Boolean);
}

/** The routes a call may use: LLM_ROUTES_JSON when it has usable routes, else the single legacy route. */
export function resolveRoutes(env) {
  const routes = parseRoutes(env);
  if (routes.length) return routes;
  const provider = providerName(env);
  return [{
    name: provider, provider, model: String((env && env.LLM_MODEL) || '').trim(), apiKey: (env && env.LLM_API_KEY) || '',
    baseUrl: String((env && env.LLM_BASE_URL) || (provider === 'gemini' ? GEMINI_DEFAULT_BASE : '')).replace(/\/+$/, ''), maxInputTokens: 0,
  }];
}

/** True when the Worker has enough configuration to call a model. The Fake LLM needs nothing. */
export function isConfigured(env) {
  if (env && providerName(env) === 'fake') return true;
  if (parseRoutes(env).length) return true;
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
  const maxTokens = Math.round(numberVar(env.LLM_MAX_TOKENS, DEFAULT_MAX_TOKENS, 64, 4096));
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

/* ============================================================== v4: tool-calling streamFn for pi-agent-core */

/** pi-ai Model descriptor for the configured provider (the first route when LLM_ROUTES_JSON is set). */
export function agentModel(env) {
  const name = providerName(env);
  const routes = parseRoutes(env);
  if (!routes.length && name === 'fake') return FAKE_MODEL;
  if (routes.length) {
    const r = routes[0];
    if (r.provider === 'fake' && routes.length === 1) return FAKE_MODEL;
    return { id: r.model, name: r.model, api: r.provider === 'gemini' ? 'google-generative-ai' : 'openai-completions', provider: 'router', baseUrl: r.baseUrl, reasoning: false, input: ['text'] };
  }
  const id = String(env.LLM_MODEL || '').trim();
  return {
    id, name: id, api: name === 'gemini' ? 'google-generative-ai' : 'openai-completions', provider: name,
    baseUrl: String(env.LLM_BASE_URL || (name === 'gemini' ? GEMINI_DEFAULT_BASE : '')), reasoning: false, input: ['text'],
  };
}

const GEMINI_SCHEMA_KEYS = new Set(['type', 'description', 'enum', 'properties', 'required', 'items', 'minimum', 'maximum', 'nullable', 'format']);
/** Gemini accepts an OpenAPI subset: drop keys it rejects (maxLength, additionalProperties, ...). */
export function geminiSchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!GEMINI_SCHEMA_KEYS.has(k)) continue;
    if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v || {}).map(([pk, pv]) => [pk, geminiSchema(pv)]));
    else if (k === 'items') out.items = geminiSchema(v);
    else out[k] = v;
  }
  if (out.type === 'object' && out.properties && !Object.keys(out.properties).length) delete out.properties;
  return out;
}

function splitTranscript(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => getSystemMessageText(m)).filter(Boolean).join('\n\n');
  const tools = getCurrentTools(messages);
  return { system, tools, turns: messages.filter((m) => m.role !== 'system') };
}

/**
 * Input tokens of one model call, estimated like the request we are about to send: system prompt, every turn
 * (text, tool-call arguments, tool results) and the tool schemas. Used for conditional routing and as the
 * credit fallback when a provider reports no usage.
 */
export function estimateContextTokens(messages) {
  const { system, tools, turns } = splitTranscript(messages || []);
  let text = system;
  for (const m of turns) {
    text += `\n${contentToText(m.content)}`;
    if (m.role === 'assistant' && Array.isArray(m.content)) {
      for (const c of m.content) if (c.type === 'toolCall') text += `\n${c.name} ${JSON.stringify(c.arguments || {})}`;
    }
  }
  for (const t of tools) text += `\n${t.name} ${t.description || ''} ${JSON.stringify(t.parameters || {})}`;
  return estimateTokens(text) + turns.length * 4;
}

const maxTokensOf = (env) => Math.round(numberVar(env.LLM_MAX_TOKENS, DEFAULT_MAX_TOKENS, 64, 4096));

/** OpenAI-compatible chat/completions body with tools. route.model overrides LLM_MODEL. */
export function buildOpenAIToolRequest(env, messages, route = {}) {
  const { system, tools, turns } = splitTranscript(messages);
  const msgs = [{ role: 'system', content: system }];
  for (const m of turns) {
    if (m.role === 'user') msgs.push({ role: 'user', content: contentToText(m.content) });
    else if (m.role === 'assistant') {
      const calls = m.content.filter((c) => c.type === 'toolCall');
      const text = contentToText(m.content);
      msgs.push({
        role: 'assistant',
        content: text || null,
        ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments || {}) } })) } : {}),
      });
    } else if (m.role === 'toolResult') {
      msgs.push({ role: 'tool', tool_call_id: m.toolCallId, content: contentToText(m.content) });
    }
  }
  return {
    model: String(route.model || env.LLM_MODEL || '').trim(),
    stream: true,
    stream_options: { include_usage: true },
    temperature: numberVar(env.LLM_TEMPERATURE, 0.4, 0, 1.5),
    max_tokens: maxTokensOf(env),
    messages: msgs,
    ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })), tool_choice: 'auto' } : {}),
  };
}

/** Gemini streamGenerateContent body with function declarations. */
export function buildGeminiToolRequest(env, messages) {
  const { system, tools, turns } = splitTranscript(messages);
  const contents = [];
  const push = (role, part) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(part);
    else contents.push({ role, parts: [part] });
  };
  for (const m of turns) {
    if (m.role === 'user') push('user', { text: contentToText(m.content) });
    else if (m.role === 'assistant') {
      for (const c of m.content) {
        if (c.type === 'text' && c.text) push('model', { text: c.text });
        if (c.type === 'toolCall') push('model', { functionCall: { name: c.name, args: c.arguments || {} }, ...(c.thoughtSignature ? { thoughtSignature: c.thoughtSignature } : {}) });
      }
    } else if (m.role === 'toolResult') {
      const text = contentToText(m.content);
      let response;
      try { response = { result: JSON.parse(text) }; } catch (_) { response = { result: text }; }
      if (m.isError) response = { error: text };
      push('user', { functionResponse: { name: m.toolName, response } });
    }
  }
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature: numberVar(env.LLM_TEMPERATURE, 0.4, 0, 1.5), maxOutputTokens: maxTokensOf(env) },
    ...(tools.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }] } : {}),
  };
}

async function openUpstream(url, init, signal) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS) : null;
  if (signal && ctrl) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    const res = await fetch(url, { ...init, signal: ctrl ? ctrl.signal : undefined });
    if (!res.ok || !res.body) {
      try { await res.body?.cancel(); } catch (_) { /* ignore */ }
      throw new LLMError(`upstream status ${res.status}`, res.status || 502);
    }
    return res;
  } catch (err) {
    if (err instanceof LLMError) throw err;
    throw new LLMError('upstream unreachable', 0);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function pumpSse(body, onData) {
  const parser = createSseParser();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { value, done } = await reader.read();
      const events = done ? parser.feed(decoder.decode()).concat(parser.flush()) : parser.feed(decoder.decode(value, { stream: true }));
      for (const ev of events) if (onData(ev) === 'stop') return;
      if (done) return;
    }
  } finally {
    try { reader.releaseLock(); } catch (_) { /* released */ }
  }
}

/** True when requests of this route should carry the AI Gateway routing headers. */
export function usesGateway(env, route) {
  return /(^|\.)gateway\.ai\.cloudflare\.com/i.test(String(route.baseUrl || '').replace(/^https?:\/\//, ''))
    || String(env.LLM_GATEWAY_HEADERS || '').toLowerCase() === 'true';
}

/** Extra headers for one call: AI Gateway routing hints (tier + estimated input tokens) and its auth token. */
export function routeHeaders(env, route, { tier = 'anon', estInputTokens = 0 } = {}) {
  if (!usesGateway(env, route)) return {};
  const h = { 'x-dso-tier': ['anon', 'free', 'pro'].includes(tier) ? tier : 'anon', 'x-dso-est-tokens': String(Math.max(0, Math.round(estInputTokens))) };
  if (env.AI_GATEWAY_TOKEN) h['cf-aig-authorization'] = `Bearer ${env.AI_GATEWAY_TOKEN}`;
  return h;
}

/** Streams one route's answer into the writer. Returns 'length' when the output hit max tokens. */
async function streamRoute(env, route, messages, w, { signal, tier, estInputTokens }) {
  const extra = routeHeaders(env, route, { tier, estInputTokens });
  if (route.provider === 'gemini') {
    const res = await openUpstream(`${route.baseUrl}/models/${encodeURIComponent(route.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': route.apiKey, ...extra },
      body: JSON.stringify(buildGeminiToolRequest(env, messages)),
    }, signal);
    w.message.model = route.model;
    w.message.route = route.name;
    await pumpSse(res.body, (data) => {
      let obj;
      try { obj = JSON.parse(data); } catch (_) { return null; }
      if (obj && obj.error) throw new LLMError(String(obj.error.message || 'upstream error'));
      const cand = obj && Array.isArray(obj.candidates) ? obj.candidates[0] : null;
      const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      for (const p of parts) {
        if (p.functionCall && p.functionCall.name) {
          w.toolCall({ id: toolCallId('gem'), name: p.functionCall.name, arguments: p.functionCall.args || {} });
        } else if (typeof p.text === 'string' && !p.thought) {
          w.text(p.text);
        }
      }
      if (obj.usageMetadata) w.usage(obj.usageMetadata.promptTokenCount, obj.usageMetadata.candidatesTokenCount);
      return null;
    });
    return '';
  }
  const res = await openUpstream(`${route.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${route.apiKey}`, Accept: 'text/event-stream', ...extra },
    body: JSON.stringify(buildOpenAIToolRequest(env, messages, route)),
  }, signal);
  w.message.model = route.model;
  w.message.route = route.name;
  const pending = new Map(); // index -> { id, name, args }
  let length = false;
  await pumpSse(res.body, (data) => {
    if (data.trim() === '[DONE]') return 'stop';
    let obj;
    try { obj = JSON.parse(data); } catch (_) { return null; }
    if (obj && obj.error) throw new LLMError(String(obj.error.message || 'upstream error'));
    const choice = obj && Array.isArray(obj.choices) ? obj.choices[0] : null;
    const delta = choice && choice.delta ? choice.delta : {};
    if (typeof delta.content === 'string') w.text(delta.content);
    for (const tc of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const i = typeof tc.index === 'number' ? tc.index : pending.size;
      const cur = pending.get(i) || { id: '', name: '', args: '' };
      if (tc.id) cur.id = tc.id;
      if (tc.function && tc.function.name) cur.name += tc.function.name;
      if (tc.function && typeof tc.function.arguments === 'string') cur.args += tc.function.arguments;
      pending.set(i, cur);
    }
    if (choice && choice.finish_reason === 'length') length = true;
    if (obj.usage) w.usage(obj.usage.prompt_tokens, obj.usage.completion_tokens);
    return null;
  });
  for (const [, c] of [...pending.entries()].sort((a, b) => a[0] - b[0])) {
    let args = {};
    try { args = c.args ? JSON.parse(c.args) : {}; } catch (_) { args = {}; }
    if (c.name) w.toolCall({ id: c.id || toolCallId('oai'), name: c.name, arguments: args });
  }
  return length ? 'length' : '';
}

/**
 * pi-agent-core streamFn for the configured provider(s). opts.tier ('anon' | 'free' | 'pro') feeds the AI Gateway
 * headers. Errors become a pi-ai `error` event (stopReason 'error'), which ends the agent loop; err.status is kept
 * on the message as `upstreamStatus` for the quota refund logic. opts.onRoute(event) observes routing decisions
 * ({ type: 'skip' | 'failover' | 'use', route, status?, estInputTokens }) for tests and logs.
 */
export function createProviderStreamFn(env, opts = {}) {
  const name = providerName(env);
  const routes = resolveRoutes(env);
  const onlyFake = (routes.length === 1 && routes[0].provider === 'fake') || (!parseRoutes(env).length && name === 'fake');
  if (onlyFake) return createFakeStreamFn({ delayMs: Math.min(200, parseInt(env.FAKE_LLM_DELAY_MS, 10) || 0) });
  const fake = createFakeStreamFn({ delayMs: 0 });
  const note = typeof opts.onRoute === 'function' ? opts.onRoute : () => {};
  return function providerStream(model, context, options = {}) {
    const w = createAssistantWriter(model);
    const messages = context.messages || [];
    const estInputTokens = estimateContextTokens(messages);
    w.message.estInputTokens = estInputTokens;
    (async () => {
      const eligible = routes.filter((r) => {
        const ok = !r.maxInputTokens || estInputTokens <= r.maxInputTokens;
        if (!ok) note({ type: 'skip', route: r.name, estInputTokens });
        return ok;
      });
      if (!eligible.length) throw new LLMError('context too large for every route', 413);
      let lastErr = null;
      for (let i = 0; i < eligible.length; i++) {
        const route = eligible[i];
        if (route.provider === 'fake') {
          // A "fake" route (tests / local dev only) relays the Fake LLM's events into this writer.
          note({ type: 'use', route: route.name, estInputTokens });
          const inner = fake(model, context, options);
          for await (const ev of inner) {
            if (ev.type === 'text_delta') w.text(ev.delta);
            else if (ev.type === 'toolcall_end') w.toolCall(ev.toolCall);
            else if (ev.type === 'done') { w.message.model = FAKE_MODEL.id; w.message.route = route.name; w.usage(ev.message.usage.input, ev.message.usage.output); }
            else if (ev.type === 'error') throw new LLMError(ev.error && ev.error.errorMessage, 502);
          }
          w.done();
          return;
        }
        try {
          const reason = await streamRoute(env, route, messages, w, { signal: options.signal, tier: opts.tier, estInputTokens });
          note({ type: 'use', route: route.name, estInputTokens });
          w.done(reason || undefined);
          return;
        } catch (err) {
          lastErr = err;
          const status = err && typeof err.status === 'number' ? err.status : -1;
          const untouched = !w.message.content.length;
          if (untouched && FAILOVER_STATUSES.has(status) && i + 1 < eligible.length && !(options.signal && options.signal.aborted)) {
            note({ type: 'failover', route: route.name, status, estInputTokens });
            continue;
          }
          throw err;
        }
      }
      throw lastErr || new LLMError('no route', 503);
    })().catch((err) => {
      w.message.upstreamStatus = err && err.status ? err.status : 0;
      w.fail(err && err.message ? err.message : 'upstream error');
    });
    return w.stream;
  };
}
