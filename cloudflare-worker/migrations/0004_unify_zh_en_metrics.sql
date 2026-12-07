-- 0004: zh-TW and en versions of a post share one view / heart counter.
--
-- Until this migration the en page counted into "en/<section>/<slug>" and the zh-TW page into
-- "<section>/<slug>". The site and the Worker now always use the language-neutral key (no "en/" prefix);
-- this one-off folds every existing "en/..." row into its canonical row:
--   * canonical row exists      -> hits / likes are added to it (updated_at keeps the later one);
--   * canonical row is missing  -> it is created with the en counts;
--   * then the "en/..." rows are deleted.
-- utm_hits (UTM attribution per day) is folded the same way so /utm-summary by_slug stays consistent.
--
-- Idempotent: a second run finds no "en/" rows, so every statement is a no-op. Repeated prefixes
-- ("en/en/x") and upper-case "EN/" are folded too, matching canonicalMetricsSlug() in metrics-worker.js.
-- A row whose canonical slug would be empty (e.g. "en/") is left untouched.
-- No BEGIN / COMMIT: D1 rejects explicit transactions (wrangler d1 execute --file runs the file as a batch).
--
-- Run (user approval required, see cloudflare-worker/README.md):
--   wrangler d1 execute datasciocean-metrics-db --remote \
--     --file=cloudflare-worker/migrations/0004_unify_zh_en_metrics.sql --config cloudflare-worker/wrangler.toml

-- 1. metrics: merge en/ rows into the canonical row.
INSERT INTO metrics (slug, hits, likes, updated_at)
WITH RECURSIVE strip(orig, s) AS (
  SELECT slug, slug FROM metrics WHERE lower(substr(slug, 1, 3)) = 'en/'
  UNION ALL
  SELECT orig, ltrim(substr(s, 4), '/') FROM strip WHERE lower(substr(s, 1, 3)) = 'en/'
),
canon AS (
  SELECT orig, rtrim(s, '/') AS canonical FROM strip
  WHERE lower(substr(s, 1, 3)) <> 'en/' AND rtrim(s, '/') <> ''
)
SELECT c.canonical, SUM(m.hits), SUM(m.likes), MAX(m.updated_at)
FROM canon c JOIN metrics m ON m.slug = c.orig
WHERE true  -- required: disambiguates the upsert ON CONFLICT from a join ON
GROUP BY c.canonical
ON CONFLICT(slug) DO UPDATE SET
  hits = hits + excluded.hits,
  likes = likes + excluded.likes,
  updated_at = max(updated_at, excluded.updated_at);

-- 2. metrics: drop the merged en/ rows.
DELETE FROM metrics WHERE slug IN (
  WITH RECURSIVE strip(orig, s) AS (
    SELECT slug, slug FROM metrics WHERE lower(substr(slug, 1, 3)) = 'en/'
    UNION ALL
    SELECT orig, ltrim(substr(s, 4), '/') FROM strip WHERE lower(substr(s, 1, 3)) = 'en/'
  )
  SELECT orig FROM strip WHERE lower(substr(s, 1, 3)) <> 'en/' AND rtrim(s, '/') <> ''
);

-- 3. utm_hits: same fold, per (day, utm_source, utm_medium, utm_campaign, utm_content).
INSERT INTO utm_hits (day, slug, utm_source, utm_medium, utm_campaign, utm_content, hits, updated_at)
WITH RECURSIVE strip(day, orig, src, med, camp, cont, s) AS (
  SELECT day, slug, utm_source, utm_medium, utm_campaign, utm_content, slug
  FROM utm_hits WHERE lower(substr(slug, 1, 3)) = 'en/'
  UNION ALL
  SELECT day, orig, src, med, camp, cont, ltrim(substr(s, 4), '/') FROM strip WHERE lower(substr(s, 1, 3)) = 'en/'
),
canon AS (
  SELECT day, orig, src, med, camp, cont, rtrim(s, '/') AS canonical FROM strip
  WHERE lower(substr(s, 1, 3)) <> 'en/' AND rtrim(s, '/') <> ''
)
SELECT c.day, c.canonical, c.src, c.med, c.camp, c.cont, SUM(u.hits), MAX(u.updated_at)
FROM canon c JOIN utm_hits u
  ON u.day = c.day AND u.slug = c.orig AND u.utm_source = c.src AND u.utm_medium = c.med
 AND u.utm_campaign = c.camp AND u.utm_content = c.cont
WHERE true
GROUP BY c.day, c.canonical, c.src, c.med, c.camp, c.cont
ON CONFLICT(day, slug, utm_source, utm_medium, utm_campaign, utm_content) DO UPDATE SET
  hits = hits + excluded.hits,
  updated_at = max(updated_at, excluded.updated_at);

-- 4. utm_hits: drop the merged en/ rows.
DELETE FROM utm_hits WHERE slug IN (
    WITH RECURSIVE strip(orig, s) AS (
      SELECT slug, slug FROM utm_hits WHERE lower(substr(slug, 1, 3)) = 'en/'
      UNION ALL
      SELECT orig, ltrim(substr(s, 4), '/') FROM strip WHERE lower(substr(s, 1, 3)) = 'en/'
    )
    SELECT orig FROM strip WHERE lower(substr(s, 1, 3)) <> 'en/' AND rtrim(s, '/') <> ''
  );
