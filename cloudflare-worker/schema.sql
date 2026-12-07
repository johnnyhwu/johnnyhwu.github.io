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
