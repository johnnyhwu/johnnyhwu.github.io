CREATE TABLE IF NOT EXISTS metrics (
  slug TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS utm_hits (
  day TEXT NOT NULL,
  slug TEXT NOT NULL,
  utm_source TEXT NOT NULL,
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_content TEXT NOT NULL DEFAULT '',
  hits INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, slug, utm_source, utm_medium, utm_campaign, utm_content)
);

CREATE INDEX IF NOT EXISTS idx_utm_hits_day ON utm_hits(day);
CREATE INDEX IF NOT EXISTS idx_utm_hits_source ON utm_hits(utm_source, day);

-- Anonymous learning-interaction events (quiz / mark-as-done / roadmap), aggregated per day.
-- Written by POST /event (whitelisted event names only); no IP, User-Agent, cookie or user id is stored.
CREATE TABLE IF NOT EXISTS events (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  value_sum INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, event, slug, lang, label)
);

CREATE INDEX IF NOT EXISTS idx_events_day ON events(day);
CREATE INDEX IF NOT EXISTS idx_events_event ON events(event, day);

-- ---------------------------------------------------------------------------
-- v2: optional Google / GitHub sign-in + cross-device learning progress sync.
-- Minimal fields only: no OAuth access token, no IP / User-Agent.
-- v2.1 (migrations/0005): verified email + newsletter opt-in flag. The email is never returned by /auth/me and
-- is only sent to Kit when newsletter_opt_in was explicitly ticked. A DB that already ran the v2 schema needs
-- migrations/0005_user_email_newsletter.sql once (CREATE TABLE IF NOT EXISTS does not add columns).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,                       -- random UUID, used as the JWT `sub`
  provider TEXT NOT NULL,                    -- 'google' | 'github'
  provider_uid TEXT NOT NULL,                -- Google `sub` / GitHub numeric user id
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',            -- provider-verified email ('' if none was returned)
  newsletter_opt_in INTEGER NOT NULL DEFAULT 0, -- 1 once the reader ticked the opt-in box (never auto-reset)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (provider, provider_uid)
);

-- One row per (user, post). post_key = '<section>/<slug>', same as localStorage 'dso-learning-v1'.
CREATE TABLE IF NOT EXISTS user_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_key TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  quiz_best_score INTEGER NOT NULL DEFAULT 0,
  quiz_total INTEGER NOT NULL DEFAULT 0,
  quiz_aced INTEGER NOT NULL DEFAULT 0,
  quiz_attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, post_key)
);

CREATE INDEX IF NOT EXISTS idx_user_progress_user ON user_progress(user_id);

-- ---------------------------------------------------------------------------
-- v3: article AI assistant daily quota. Daily counters only; chat content is never stored.
-- subject_key = 'u:<users.id>' (signed in) or 'ip:<sha256(ip | day | salt)>' (anonymous; raw IP never stored).
-- Rows older than 7 days are purged by the Worker. A DB that already ran the v2 schema still has the old
-- placeholder table (keyed by user_id): run migrations/0003_chat_usage_v3.sql once (see README).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_usage (
  subject_key TEXT NOT NULL,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (subject_key, day)
);

CREATE INDEX IF NOT EXISTS idx_chat_usage_day ON chat_usage(day);

-- ---------------------------------------------------------------------------
-- v4: site-wide AI assistant search index (same as migrations/0006_article_chunks_fts.sql).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS article_chunks (
  chunk_id TEXT PRIMARY KEY,
  post_key TEXT NOT NULL,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  heading TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 3,
  tags TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_article_chunks_post ON article_chunks(post_key, lang);

CREATE VIRTUAL TABLE IF NOT EXISTS article_chunks_fts USING fts5(
  chunk_id UNINDEXED,
  post_key UNINDEXED,
  lang UNINDEXED,
  title,
  heading,
  tags,
  body,
  tokenize = 'unicode61 remove_diacritics 2'
);
