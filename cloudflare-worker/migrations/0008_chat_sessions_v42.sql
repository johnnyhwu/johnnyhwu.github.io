-- v4.2 AI assistant: server-side conversations (src/session.js, src/context-manager.js).
--
-- chat_sessions: one row per conversation, owned by a verified owner_key:
--   'u:<users.id>'     signed-in reader (from the HS256 dso_session JWT)
--   'a:<dso_anon_id>'  anonymous reader (from the HMAC-signed HttpOnly dso_anon_id cookie)
-- Every read / delete is filtered by id AND owner_key, so a session id alone never opens someone else's chat.
-- expires_at slides forward on every committed turn: anonymous +7 days, signed in +30 days. Expired rows (and
-- their events) are deleted lazily by the Worker (ctx.waitUntil when a new session starts) and are never served.
-- compacted_up_to_seq / compacted_summary: the 32K auto-compaction checkpoint. Events with seq <= the checkpoint
-- are replaced in the model's view by the summary; the original chat_events rows are never rewritten.
--
-- chat_events: append-only transcript of a session, one row per event, written only as a whole turn
-- (env.DB.batch, committed = 1) after the answer finished: user -> (tool_call -> tool_result*)* -> assistant.
-- A turn that was interrupted (client gone, timeout, upstream error) writes nothing, so no orphan tool_call can
-- ever reach a model. payload_json:
--   user        { "text" }
--   tool_call   { "calls": [{ "id", "name", "arguments" }] }               one model call that asked for tools
--   tool_result { "tool_call_id", "name", "text", "is_error" }
--   assistant   { "text", "sources": [{ "title", "url" }] }
-- est_tokens: token estimate of the payload (pruning / compaction decisions without re-parsing).
--
-- Idempotent: safe to re-run. Until this file is applied the Worker keeps working without server-side history
-- (the browser's own last 4 rounds are used, as in v4.1) and GET /api/chat/sessions answers { available: false }.
CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  owner_key TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'zh-tw',
  compacted_up_to_seq INTEGER NOT NULL DEFAULT 0,
  compacted_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_owner ON chat_sessions(owner_key, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_exp ON chat_sessions(expires_at);

CREATE TABLE IF NOT EXISTS chat_events (
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  turn_id TEXT NOT NULL,
  role TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  est_tokens INTEGER NOT NULL DEFAULT 0,
  committed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (session_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_chat_events_turn ON chat_events(session_id, committed, seq);
