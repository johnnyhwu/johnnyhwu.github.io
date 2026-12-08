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
 */

import { getSystemMessageText, getCurrentTools } from '@earendil-works/pi-ai';
import { createAssistantWriter, contentToText, toolCallId } from './assistant-stream.js';
import { createFakeStreamFn, FAKE_MODEL } from './fake-llm.js';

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
  if (p === 'fake') return 'fake';
  return p === 'gemini' ? 'gemini' : 'openai-compatible';
}

/** True when the Worker has enough configuration to call a model. The Fake LLM needs nothing. */
export function isConfigured(env) {
  if (env && providerName(env) === 'fake') return true;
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

/* ============================================================== v4: tool-calling streamFn for pi-agent-core */

/** pi-ai Model descriptor for the configured provider. */
export function agentModel(env) {
  const name = providerName(env);
  if (name === 'fake') return FAKE_MODEL;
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

/** OpenAI-compatible chat/completions body with tools. */
export function buildOpenAIToolRequest(env, messages) {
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
    model: String(env.LLM_MODEL || '').trim(),
    stream: true,
    temperature: numberVar(env.LLM_TEMPERATURE, 0.4, 0, 1.5),
    max_tokens: Math.round(numberVar(env.LLM_MAX_TOKENS, 900, 64, 4096)),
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
    generationConfig: { temperature: numberVar(env.LLM_TEMPERATURE, 0.4, 0, 1.5), maxOutputTokens: Math.round(numberVar(env.LLM_MAX_TOKENS, 900, 64, 4096)) },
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
    throw new LLMError('upstream unreachable', 502);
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

/**
 * pi-agent-core streamFn for the configured provider. Errors become a pi-ai `error` event (stopReason 'error'),
 * which ends the agent loop; err.status is kept on the message as `upstreamStatus` for the quota refund logic.
 */
export function createProviderStreamFn(env) {
  const name = providerName(env);
  if (name === 'fake') return createFakeStreamFn({ delayMs: Math.min(200, parseInt(env.FAKE_LLM_DELAY_MS, 10) || 0) });
  return function providerStream(model, context, options = {}) {
    const w = createAssistantWriter(model);
    (async () => {
      const messages = context.messages || [];
      if (name === 'gemini') {
        const base = String(env.LLM_BASE_URL || GEMINI_DEFAULT_BASE).replace(/\/+$/, '');
        const res = await openUpstream(`${base}/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.LLM_API_KEY },
          body: JSON.stringify(buildGeminiToolRequest(env, messages)),
        }, options.signal);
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
      } else {
        const base = String(env.LLM_BASE_URL || '').replace(/\/+$/, '');
        const res = await openUpstream(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LLM_API_KEY}`, Accept: 'text/event-stream' },
          body: JSON.stringify(buildOpenAIToolRequest(env, messages)),
        }, options.signal);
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
        if (length) { w.done('length'); return; }
      }
      w.done();
    })().catch((err) => {
      w.message.upstreamStatus = err && err.status ? err.status : 0;
      w.fail(err && err.message ? err.message : 'upstream error');
    });
    return w.stream;
  };
}
