-- One-off migration for a D1 database that already ran the v2 schema.sql.
-- v2 only reserved `chat_usage` (keyed by user_id, never written to); v3 keys it by subject_key so
-- anonymous readers can be counted too. The table only holds daily counters, so dropping it loses nothing.
DROP TABLE IF EXISTS chat_usage;

CREATE TABLE IF NOT EXISTS chat_usage (
  subject_key TEXT NOT NULL,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (subject_key, day)
);

CREATE INDEX IF NOT EXISTS idx_chat_usage_day ON chat_usage(day);
