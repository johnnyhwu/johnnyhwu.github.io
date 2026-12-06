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
