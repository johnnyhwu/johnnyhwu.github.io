-- v4 site-wide AI assistant: Sparse half of search_articles (Hybrid Dense + Sparse retrieval).
-- Rows come from scripts/build_search_index.py (d1-article-chunks.sql). Public post text only: no user data.
--   article_chunks      one row per H2 / H3 chunk of a published post (display fields + raw text)
--   article_chunks_fts  FTS5 index over pre-tokenised text (CJK bigrams + Latin words, see src/search.js
--                       ftsTokens), so D1's default unicode61 tokenizer only has to split on spaces.
-- Idempotent: safe to run again. Apply: wrangler d1 execute datasciocean-metrics-db --remote --file migrations/0006_article_chunks_fts.sql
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
