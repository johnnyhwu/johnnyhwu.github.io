-- v4.1 AI assistant: Weekly Credits (src/chat.js, src/pricing.js) and the users.tier column.
--
-- chat_credits holds counters only (never chat content, never a raw IP):
--   subject_key = 'u:<users.id>'                 signed-in reader, period 'YYYY-Www' (ISO week, UTC)
--               | 'a:<dso_anon_id>'              anonymous reader (signed HttpOnly cookie), period 'YYYY-Www',
--                                                plus one row per UTC day 'YYYY-MM-DD' for the daily question cap
--               | 'ipgrp:<sha256(ip|week|salt)>' anonymous IP group cap, period 'YYYY-Www'
--   credits_used: 1 credit = 0.0001 USD of paid-equivalent model usage; requests: questions asked.
-- Rows untouched for 21 days are purged by the Worker. The old daily table chat_usage is no longer written and
-- can stay (it empties itself) or be dropped later.
--
-- Idempotency: the CREATE statements are safe to re-run. SQLite / D1 has no "ADD COLUMN IF NOT EXISTS", so the
-- ALTER is last: re-running the file stops there with "duplicate column name: tier" and changes nothing else.
-- Check first with: SELECT name FROM pragma_table_info('users') WHERE name = 'tier';
-- Until this file is applied the Worker treats every signed-in reader as tier 'free' (and credit queries fail,
-- so apply it BEFORE deploying the v4.1 Worker).
CREATE TABLE IF NOT EXISTS chat_credits (
  subject_key TEXT NOT NULL,
  period TEXT NOT NULL,
  credits_used INTEGER NOT NULL DEFAULT 0,
  requests INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (subject_key, period)
);
CREATE INDEX IF NOT EXISTS idx_chat_credits_updated ON chat_credits(updated_at);

ALTER TABLE users ADD COLUMN tier TEXT NOT NULL DEFAULT 'free';
