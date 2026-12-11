/**
 * Small writer around pi-ai's AssistantMessageEventStream, shared by the Fake LLM (src/fake-llm.js) and the
 * real provider adapters (src/llm-provider.js createProviderStreamFn). It keeps the partial AssistantMessage and
 * emits the pi-ai event protocol the pi-agent-core loop consumes:
 *   start -> text_start / text_delta* / text_end -> toolcall_start / toolcall_end -> done | error
 */
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';

export const ZERO_USAGE = {
  input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

let seq = 0;
export function toolCallId(prefix = 'call') {
  seq = (seq + 1) % 1e9;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}`;
}

export function createAssistantWriter(model) {
  const stream = createAssistantMessageEventStream();
  const message = {
    role: 'assistant',
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { ...ZERO_USAGE, cost: { ...ZERO_USAGE.cost } },
    stopReason: 'pending',
    timestamp: Date.now(),
  };
  let started = false;
  let textIndex = -1;
  let finished = false;

  function ensureStart() {
    if (started) return;
    started = true;
    stream.push({ type: 'start', partial: message });
  }
  function endText() {
    if (textIndex < 0) return;
    const block = message.content[textIndex];
    stream.push({ type: 'text_end', contentIndex: textIndex, content: block.text, partial: message });
    textIndex = -1;
  }
  return {
    stream,
    message,
    text(delta) {
      if (finished || !delta) return;
      ensureStart();
      if (textIndex < 0) {
        message.content.push({ type: 'text', text: '' });
        textIndex = message.content.length - 1;
        stream.push({ type: 'text_start', contentIndex: textIndex, partial: message });
      }
      message.content[textIndex].text += delta;
      stream.push({ type: 'text_delta', contentIndex: textIndex, delta, partial: message });
    },
    toolCall({ id, name, arguments: args }) {
      if (finished) return;
      ensureStart();
      endText();
      const call = { type: 'toolCall', id: id || toolCallId(), name, arguments: args && typeof args === 'object' ? args : {} };
      message.content.push(call);
      const idx = message.content.length - 1;
      stream.push({ type: 'toolcall_start', contentIndex: idx, partial: message });
      stream.push({ type: 'toolcall_end', contentIndex: idx, toolCall: call, partial: message });
    },
    usage(input, output) {
      message.usage.input = input || 0;
      message.usage.output = output || 0;
      message.usage.totalTokens = (input || 0) + (output || 0);
    },
    done(reason) {
      if (finished) return;
      ensureStart();
      endText();
      finished = true;
      const hasTools = message.content.some((c) => c.type === 'toolCall');
      message.stopReason = reason || (hasTools ? 'toolUse' : 'stop');
      stream.push({ type: 'done', reason: message.stopReason, message });
    },
    fail(errorMessage, reason = 'error') {
      if (finished) return;
      endText();
      finished = true;
      message.stopReason = reason;
      message.errorMessage = String(errorMessage || 'error');
      stream.push({ type: 'error', reason, error: message });
    },
  };
}

/** Plain text of a pi-ai message content (string or blocks). */
export function contentToText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
}
