-- One-off migration for a D1 database that already ran the v2 schema.sql (users without email columns).
-- Adds the provider-verified email and the newsletter opt-in flag to `users`. Existing rows get the defaults
-- ('' / 0); progress rows and user ids are untouched (no table rebuild, so ON DELETE CASCADE never fires).
--
-- Idempotency: SQLite / D1 has no "ADD COLUMN IF NOT EXISTS". Both columns are added in one file, which
-- `wrangler d1 execute --file` runs as one batch, so either both are added or neither is. Running the file a
-- second time stops at the first statement with "duplicate column name: email" and changes nothing, which is
-- the expected, safe outcome. Check first with:
--   SELECT name FROM pragma_table_info('users') WHERE name IN ('email', 'newsletter_opt_in');
-- (0 rows = run this file; 2 rows = already migrated, nothing to do.)
ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN newsletter_opt_in INTEGER NOT NULL DEFAULT 0;
