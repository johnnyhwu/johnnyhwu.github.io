/**
 * DataSci Ocean — AI assistant context engineering (v4.2).
 *
 * 1. History Sanitizer (sanitizeHistory): committed chat_events rows -> well-formed turns. A turn must read
 *    user -> (tool_call -> one tool_result per call id)* -> assistant. Anything else (orphan tool_call, stray or
 *    duplicate tool_result, wrong role order, unparsable payload, turn without a question or an answer) is dropped,
 *    so a provider never sees a tool call without its result (the classic "400 Bad Request").
 *
 * 2. View-time Tool Output Pruning (pruneToolOutputs, wired into pi-agent-core's transformContext): before every
 *    model call, a tool_result produced more than PRUNE_AFTER_ITERATIONS (5) model calls ago and larger than
 *    PRUNE_MIN_TOKENS (2,000) is replaced, in the copy sent to the model only, by a one-line placeholder. The
 *    matching tool_call (tool name + arguments) and every user / assistant message stay intact, so "what did you
 *    just do?" is still answerable, but old article bodies are not re-sent. Stored events are never changed.
 *
 * 3. 32K Auto-Compaction Checkpoint (planCompaction / summarizeTurns): when the history view (after pruning) plus the
 *    new question is estimated above CHAT_COMPACT_THRESHOLD (default 32,000 tokens), every turn except the most
 *    recent KEEP_RECENT_TURNS (2) is summarised once (same LLM route, <= 600 output tokens; deterministic fallback
 *    when the model fails) into <compacted_memory>. src/chat.js stores it in chat_sessions.compacted_summary /
 *    compacted_up_to_seq; chat_events stays append-only.
 */
import { estimateTokens } from './pricing.js';
import { estimateContextTokens } from './llm-provider.js';
import { contentToText } from './assistant-stream.js';

export const PRUNE_AFTER_ITERATIONS = 5;
export const PRUNE_MIN_TOKENS = 2000;
export const COMPACT_THRESHOLD = 32000;
export const KEEP_RECENT_TURNS = 2;
export const COMPACT_MAX_OUTPUT_TOKENS = 600;
export const MAX_SUMMARY_CHARS = 4000;
export const COMPACTION_MARKER = '<compaction_request>';
const MAX_TRANSCRIPT_CHARS = 24000;

function intVar(value, fallback, min, max) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= min ? Math.min(n, max) : fallback;
}

/** Thresholds, overridable from [vars] for tests: CHAT_COMPACT_THRESHOLD, CHAT_PRUNE_AFTER_ITERATIONS, CHAT_PRUNE_MIN_TOKENS. */
export function contextLimits(env = {}) {
  return {
    compactThreshold: intVar(env.CHAT_COMPACT_THRESHOLD, COMPACT_THRESHOLD, 200, 1000000),
    pruneAfter: intVar(env.CHAT_PRUNE_AFTER_ITERATIONS, PRUNE_AFTER_ITERATIONS, 1, 100),
    pruneMinTokens: intVar(env.CHAT_PRUNE_MIN_TOKENS, PRUNE_MIN_TOKENS, 1, 1000000),
  };
}

function parsePayload(row) {
  if (row && row.payload && typeof row.payload === 'object') return row.payload;
  try {
    const p = JSON.parse(row.payload_json);
    return p && typeof p === 'object' ? p : null;
  } catch (_) {
    return null;
  }
}

/**
 * rows: [{ seq, turn_id, role, payload_json }] in seq order (committed = 1 only).
 * Returns { turns: [{ turnId, firstSeq, lastSeq, user, steps: [{ calls, results }], assistant }], dropped }.
 * dropped counts rows that were left out.
 */
export function sanitizeHistory(rows) {
  const groups = [];
  const byTurn = new Map();
  let dropped = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row.turn_id !== 'string') { dropped += 1; continue; }
    let g = byTurn.get(row.turn_id);
    if (!g || g !== groups[groups.length - 1]) {
      // A turn id that shows up again after another turn started is not contiguous: treat it as a new (suspect) group.
      g = { turnId: row.turn_id, rows: [] };
      byTurn.set(row.turn_id, g);
      groups.push(g);
    }
    g.rows.push(row);
  }
  const turns = [];
  for (const g of groups) {
    const rs = g.rows;
    const first = rs[0];
    const last = rs[rs.length - 1];
    const userP = first.role === 'user' ? parsePayload(first) : null;
    const asstP = rs.length > 1 && last.role === 'assistant' ? parsePayload(last) : null;
    if (!userP || typeof userP.text !== 'string' || !userP.text.trim() || !asstP || typeof asstP.text !== 'string' || !asstP.text.trim()) {
      dropped += rs.length;
      continue;
    }
    const steps = [];
    let pending = null; // { calls, results, ids:Set }
    let middleDropped = 0;
    const closePending = () => {
      if (!pending) return;
      const complete = pending.calls.length > 0 && pending.results.length === pending.calls.length;
      if (complete) steps.push({ calls: pending.calls, results: pending.results });
      else middleDropped += 1 + pending.results.length;
      pending = null;
    };
    for (const row of rs.slice(1, -1)) {
      const p = parsePayload(row);
      if (row.role === 'tool_call') {
        closePending();
        const calls = p && Array.isArray(p.calls)
          ? p.calls.filter((c) => c && typeof c.id === 'string' && c.id && typeof c.name === 'string' && c.name)
            .map((c) => ({ id: c.id, name: c.name, arguments: c.arguments && typeof c.arguments === 'object' ? c.arguments : {} }))
          : [];
        const ids = new Set(calls.map((c) => c.id));
        if (!calls.length || ids.size !== calls.length) { middleDropped += 1; continue; }
        pending = { calls, results: [], ids, seen: new Set() };
      } else if (row.role === 'tool_result') {
        const id = p && typeof p.tool_call_id === 'string' ? p.tool_call_id : '';
        if (!pending || !pending.ids.has(id) || pending.seen.has(id)) { middleDropped += 1; continue; }
        pending.seen.add(id);
        const call = pending.calls.find((c) => c.id === id);
        pending.results.push({ tool_call_id: id, name: call.name, text: typeof p.text === 'string' ? p.text : '', is_error: !!p.is_error });
      } else {
        closePending();
        middleDropped += 1; // a user / assistant row in the middle of a turn
      }
    }
    closePending();
    dropped += middleDropped;
    turns.push({
      turnId: g.turnId,
      firstSeq: Number(first.seq) || 0,
      lastSeq: Number(last.seq) || 0,
      user: userP.text,
      steps,
      assistant: asstP.text,
    });
  }
  return { turns, dropped };
}

const ZERO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

export function piAssistantMessage(model, content, stopReason = 'stop') {
  return {
    role: 'assistant',
    content,
    api: model.api, provider: model.provider, model: model.id,
    usage: { ...ZERO_USAGE, cost: { ...ZERO_USAGE.cost } },
    stopReason,
    timestamp: 0,
  };
}

/** Sanitized turns -> pi-agent-core messages (user, assistant toolCall, toolResult, assistant text). */
export function turnsToMessages(turns, model) {
  const out = [];
  for (const t of turns) {
    out.push({ role: 'user', content: t.user, timestamp: 0 });
    for (const s of t.steps) {
      out.push(piAssistantMessage(model, s.calls.map((c) => ({ type: 'toolCall', id: c.id, name: c.name, arguments: c.arguments })), 'toolUse'));
      for (const r of s.results) {
        out.push({ role: 'toolResult', toolCallId: r.tool_call_id, toolName: r.name, content: [{ type: 'text', text: r.text }], isError: r.is_error, timestamp: 0 });
      }
    }
    out.push(piAssistantMessage(model, [{ type: 'text', text: t.assistant }]));
  }
  return out;
}

function shortArgs(args) {
  const s = JSON.stringify(args || {});
  return s.length > 240 ? `${s.slice(0, 237)}...` : s;
}

/**
 * The model's view of `messages` with old, large tool results replaced by a placeholder. Pure: returns a new array
 * (unchanged messages are the same objects). Age of a tool result = model calls (assistant messages) made after
 * the call that requested it.
 */
export function pruneToolOutputs(messages, { pruneAfter = PRUNE_AFTER_ITERATIONS, pruneMinTokens = PRUNE_MIN_TOKENS } = {}) {
  const callInfo = new Map(); // toolCallId -> { iter, name, args }
  let iter = 0;
  for (const m of messages) {
    if (m && m.role === 'assistant') {
      iter += 1;
      if (Array.isArray(m.content)) for (const c of m.content) if (c.type === 'toolCall') callInfo.set(c.id, { iter, name: c.name, args: c.arguments });
    }
  }
  const total = iter;
  let changed = false;
  const out = messages.map((m) => {
    if (!m || m.role !== 'toolResult' || m.pruned) return m;
    const info = callInfo.get(m.toolCallId);
    if (!info) return m;
    const age = total - info.iter;
    if (age <= pruneAfter) return m;
    const text = contentToText(m.content);
    const tokens = estimateTokens(text);
    if (tokens <= pruneMinTokens) return m;
    changed = true;
    const name = info.name || m.toolName;
    return {
      ...m,
      content: [{ type: 'text', text: `[Pruned tool_result: ${name}(${shortArgs(info.args)}), ~${tokens} tokens, ${age} model calls ago. Call ${name} again if you need the exact text.]` }],
      pruned: true,
    };
  });
  return changed ? out : messages;
}

/** pi-agent-core transformContext hook: prunes on every model call; stats.pruned counts placeholders sent. */
export function createTransformContext(env, stats = {}) {
  const limits = contextLimits(env);
  return async (messages) => {
    const view = pruneToolOutputs(messages, limits);
    stats.pruned = view === messages ? 0 : view.filter((m) => m && m.pruned).length;
    stats.maxPruned = Math.max(stats.maxPruned || 0, stats.pruned);
    return view;
  };
}

/**
 * Decides the compaction checkpoint. systemText + turns (sanitized) + the new question are estimated after pruning.
 * Returns null (fits) or { summarize: turns to fold, keep: recent turns, upToSeq, tokens }.
 */
export function planCompaction({ env, systemMessage, turns, question, model }) {
  const limits = contextLimits(env);
  const view = pruneToolOutputs([systemMessage, ...turnsToMessages(turns, model), { role: 'user', content: question, timestamp: 0 }], limits);
  const tokens = estimateContextTokens(view);
  if (tokens <= limits.compactThreshold || turns.length <= KEEP_RECENT_TURNS) return null;
  const summarize = turns.slice(0, turns.length - KEEP_RECENT_TURNS);
  return { summarize, keep: turns.slice(-KEEP_RECENT_TURNS), upToSeq: summarize[summarize.length - 1].lastSeq, tokens };
}

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/** Plain-text transcript of turns for the summariser (tool outputs clipped, total capped). */
export function renderTranscript(turns, previousSummary = '') {
  const parts = [];
  if (previousSummary) parts.push(`[Earlier memory]\n${previousSummary}`);
  turns.forEach((t, i) => {
    const lines = [`[Turn ${i + 1}]`, `Reader: ${clip(t.user, 600)}`];
    for (const s of t.steps) {
      for (const c of s.calls) lines.push(`Tool call: ${c.name}(${shortArgs(c.arguments)})`);
      for (const r of s.results) lines.push(`Tool result (${r.name}${r.is_error ? ', error' : ''}): ${clip(r.text, 300)}`);
    }
    lines.push(`Assistant: ${clip(t.assistant, 1200)}`);
    parts.push(lines.join('\n'));
  });
  let text = parts.join('\n\n');
  if (text.length > MAX_TRANSCRIPT_CHARS) text = `…${text.slice(-MAX_TRANSCRIPT_CHARS)}`;
  return text;
}

/** Deterministic summary (used when the model call fails or returns nothing). */
export function fallbackSummary(turns, previousSummary = '', lang = 'zh-tw') {
  const zh = lang !== 'en';
  const lines = [];
  if (previousSummary) lines.push(clip(previousSummary, 1500));
  turns.forEach((t) => {
    const tools = t.steps.flatMap((s) => s.calls.map((c) => `${c.name}(${shortArgs(c.arguments)})`));
    lines.push(`- ${zh ? '讀者問' : 'Reader asked'}: ${clip(t.user, 160)}${tools.length ? ` | ${zh ? '工具' : 'tools'}: ${clip(tools.join(', '), 300)}` : ''} | ${zh ? '回答' : 'answer'}: ${clip(t.assistant, 220)}`);
  });
  return lines.join('\n').slice(0, MAX_SUMMARY_CHARS);
}

const SUMMARY_PROMPT = {
  'zh-tw': '你負責壓縮一段 AI 助教對話的早期歷史。請用繁體中文寫成條列摘要（最多 12 點）：讀者問過的問題、你用過的工具與參數（例如讀過哪些文章、哪些章節）、給過的關鍵結論與連結。不要杜撰，不要加入新資訊，只輸出摘要。',
  en: 'You compress the early history of an AI-assistant conversation. Write a bullet summary (at most 12 bullets): the questions the reader asked, the tools you used with their arguments (which posts and sections were read), and the key conclusions and links given. Do not invent anything; output the summary only.',
};

/**
 * Summarises `turns` (plus an earlier summary) with the same streamFn as the agent. Returns { summary, message }:
 * message is the summariser's assistant message (for credit metering) or null when the fallback was used.
 */
export async function summarizeTurns({ stream, model, lang = 'zh-tw', turns, previousSummary = '', signal }) {
  const L = lang === 'en' ? 'en' : 'zh-tw';
  const transcript = renderTranscript(turns, previousSummary);
  let message = null;
  let text = '';
  try {
    const res = stream(model, {
      messages: [
        { role: 'system', content: `${COMPACTION_MARKER}\n${SUMMARY_PROMPT[L]}`, timestamp: 0 },
        { role: 'user', content: transcript, timestamp: 0 },
      ],
    }, { signal, maxTokens: COMPACT_MAX_OUTPUT_TOKENS });
    for await (const ev of res) {
      if (ev.type === 'text_delta' && ev.delta) text += ev.delta;
    }
    message = await res.result();
    if (message && message.stopReason === 'error') { text = ''; }
  } catch (_) {
    text = '';
  }
  const summary = text.replace(/\r\n?/g, '\n').trim().slice(0, MAX_SUMMARY_CHARS);
  if (!summary) return { summary: fallbackSummary(turns, previousSummary, L), message };
  return { summary, message };
}
