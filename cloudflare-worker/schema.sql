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
-- Minimal fields only: no email address, no OAuth access token, no IP / User-Agent.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,                       -- random UUID, used as the JWT `sub`
  provider TEXT NOT NULL,                    -- 'google' | 'github'
  provider_uid TEXT NOT NULL,                -- Google `sub` / GitHub numeric user id
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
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

-- v3 placeholder (AI study-buddy chat quota). Daily counters only; chat content is never stored.
CREATE TABLE IF NOT EXISTS chat_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day)
);
