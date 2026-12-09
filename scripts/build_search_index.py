#!/usr/bin/env python3
"""Build the AI assistant's search index (Sparse D1 FTS5 + Dense Vectorize payload) from the published posts.

Pure standard library (runs with the system python3 or `uv run`). Scans every published bilingual post bundle
(content/posts/<section>/<slug>/index.{zh-tw,en}.md, drafts skipped), strips Hugo shortcodes / images / HTML,
splits the body into semantic chunks along H2 / H3 headings (long sections are split again on paragraph
boundaries) and writes, into --out (default cloudflare-worker/.search-index/, gitignored):

  chunks.jsonl          one chunk per line: chunk_id, post_key, lang, title, heading, url, difficulty, tags,
                        date, content, embed_text (the text a Dense model embeds)
  d1-article-chunks.sql idempotent upsert SQL for D1: per post+lang it deletes the old rows of article_chunks /
                        article_chunks_fts and inserts the new ones, and drops chunks of posts that are gone.
                        Apply with: wrangler d1 execute datasciocean-metrics-db --remote --file <this file>
                        (tables: migrations/0006_article_chunks_fts.sql)
  vectorize.ndjson      Vectorize upsert payload ({id, values, metadata}) — only with --embed workers-ai
                        (Workers AI @cf/qwen/qwen3-embedding-0.6b: its 1024 dims are cut to the first 512
                        Matryoshka dims and L2-normalised by truncate_and_normalize(), the same as
                        cloudflare-worker/src/search.js truncateAndNormalize() on the query side). Without it,
                        vectorize-texts.jsonl lists the {id, text, metadata} to embed, and
                        tests/eval_retrieval.js embeds them locally.
  manifest.json         counts, tokenizer version, embedding_model, embedding_dims

FTS tokenisation (kept in sync with cloudflare-worker/src/search.js ftsTokens): lower-case; Latin / digit runs
become words (SKILL.state -> skill state); CJK runs become overlapping bigrams (記憶管理 -> 記憶 憶管 管理), a
lone CJK character stays a unigram. D1's FTS5 `unicode61` tokenizer then simply splits on spaces, so Chinese
queries match without a CJK-aware tokenizer inside SQLite.

Usage:
  python3 scripts/build_search_index.py                      # chunks + D1 SQL + texts to embed
  python3 scripts/build_search_index.py --embed workers-ai   # also call Workers AI qwen3-embedding-0.6b (needs
        CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN in the environment; free-tier neurons) -> vectorize.ndjson
  python3 scripts/build_search_index.py --check              # print stats only
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POSTS_DIR = ROOT / "content" / "posts"
DEFAULT_OUT = ROOT / "cloudflare-worker" / ".search-index"
LANGS = ("zh-tw", "en")
TOKENIZER_VERSION = 1
# Per-language chunk budget: ~1100 CJK characters and ~2000 Latin characters are a similar token count, and keep
# the whole site well under the Vectorize free tier (5M stored dimensions: ~4.3k chunks x 512 MRL dims ~ 2.2M).
MAX_CHUNK_CHARS = {"zh-tw": 1100, "en": 2000}
MIN_CHUNK_CHARS = {"zh-tw": 280, "en": 520}  # smaller sections are merged into the next one
EMBED_TEXT_CHARS = {"zh-tw": 1500, "en": 2400}
WORKERS_AI_MODEL = "@cf/qwen/qwen3-embedding-0.6b"
EMBED_DIMS = 512  # Matryoshka (MRL) prefix kept from the model's 1024 dims
WORKERS_AI_BATCH = 32  # the model accepts at most 32 documents per call

CJK = "㐀-䶿一-鿿豈-﫿぀-ヿ가-힯"
TOKEN_RE = re.compile(rf"[{CJK}]+|[a-z0-9]+")
CJK_RE = re.compile(rf"^[{CJK}]")


def fts_tokens(text: str) -> list[str]:
    """Same algorithm as ftsTokens() in cloudflare-worker/src/search.js."""
    out: list[str] = []
    for run in TOKEN_RE.findall(text.lower()):
        if CJK_RE.match(run):
            if len(run) == 1:
                out.append(run)
            else:
                out.extend(run[i:i + 2] for i in range(len(run) - 1))
        else:
            out.append(run)
    return out


def fts_text(text: str) -> str:
    return " ".join(fts_tokens(text))


# ----------------------------------------------------------------------------------------------- front matter
def _unquote(v: str) -> str:
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        v = v[1:-1].replace('\\"', '"') if v[0] == '"' else v[1:-1]
    return v


def split_front_matter(text: str) -> tuple[dict, str]:
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}, text
    fm: dict = {}
    for line in m.group(1).splitlines():
        mm = re.match(r"^(\w+):\s*(.*)$", line)
        if not mm:
            continue
        key, val = mm.group(1), mm.group(2).strip()
        if val.startswith("[") and val.endswith("]"):
            fm[key] = [_unquote(x) for x in re.findall(r"\"[^\"]*\"|'[^']*'|[^,\[\]]+", val[1:-1]) if x.strip()]
        else:
            fm[key] = _unquote(val)
    return fm, text[m.end():]


# ------------------------------------------------------------------------------------------------- clean body
def clean_markdown(body: str) -> str:
    s = body.replace("\r\n", "\n")
    s = re.sub(r"<!--.*?-->", " ", s, flags=re.S)
    # Image shortcodes: keep the alt text (it describes the figure), drop the rest.
    s = re.sub(r"\{\{<\s*image\b[^>]*?\balt=\"([^\"]*)\"[^>]*>\}\}", r"\1", s)
    s = re.sub(r"\{\{[<%].*?[>%]\}\}", " ", s, flags=re.S)
    s = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"<script.*?</script>|<style.*?</style>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<[^>\n]+>", " ", s)
    s = re.sub(r"\*\*|__", "", s)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def split_sections(body: str) -> list[tuple[str, str]]:
    """[(heading path, text)] split on H2 / H3 (fenced code is never treated as a heading)."""
    sections: list[tuple[str, list[str]]] = [("", [])]
    h2 = ""
    in_fence = False
    for line in body.split("\n"):
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        m = None if in_fence else re.match(r"^(#{2,3})\s+(.+?)\s*#*\s*$", line)
        if m:
            title = re.sub(r"\{#[^}]*\}", "", m.group(2)).strip()
            if len(m.group(1)) == 2:
                h2 = title
                sections.append((h2, []))
            else:
                sections.append((f"{h2} › {title}" if h2 else title, []))
            continue
        sections[-1][1].append(line)
    return [(h, "\n".join(lines).strip()) for h, lines in sections]


def pack_paragraphs(text: str, limit: int) -> list[str]:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    out: list[str] = []
    cur = ""
    for p in paras:
        while len(p) > limit:  # a single huge paragraph / code block
            if cur:
                out.append(cur)
                cur = ""
            out.append(p[:limit])
            p = p[limit:]
        if cur and len(cur) + len(p) + 2 > limit:
            out.append(cur)
            cur = p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    if cur:
        out.append(cur)
    return out


def chunk_post(post_key: str, lang: str, fm: dict, body: str) -> list[dict]:
    title = fm.get("title", post_key)
    tags = fm.get("tags", []) or []
    if isinstance(tags, str):
        tags = [tags]
    try:
        difficulty = int(str(fm.get("difficulty", "3")).strip() or 3)
    except ValueError:
        difficulty = 3
    url = f"/{'en/' if lang == 'en' else ''}{post_key}/"
    desc = clean_markdown(fm.get("description", ""))
    pieces: list[tuple[str, str]] = []
    for heading, text in split_sections(clean_markdown(body)):
        if heading == "" and desc:
            text = f"{desc}\n\n{text}".strip()
        for part in pack_paragraphs(text, MAX_CHUNK_CHARS[lang]):
            pieces.append((heading, part))
    # Merge tiny pieces into the following piece of the same post.
    merged: list[tuple[str, str]] = []
    carry: tuple[str, str] | None = None
    for heading, part in pieces:
        if carry:
            heading, part = carry[0] or heading, f"{carry[1]}\n\n{part}"
            carry = None
        if len(part) < MIN_CHUNK_CHARS[lang]:
            carry = (heading, part)
            continue
        merged.append((heading, part))
    if carry:
        if merged:
            h, p = merged[-1]
            merged[-1] = (h, f"{p}\n\n{carry[1]}")
        else:
            merged.append(carry)
    chunks = []
    for n, (heading, part) in enumerate(merged):
        cid = f"{lang}:{post_key}#{n}"
        if len(cid.encode()) > 64:  # Vectorize ids are at most 64 bytes
            cid = f"{lang}:{hashlib.sha1(post_key.encode()).hexdigest()[:16]}#{n}"
        embed_text = f"{title}\n{heading}\n{part}"[:EMBED_TEXT_CHARS[lang]]
        chunks.append({
            "chunk_id": cid,
            "post_key": post_key,
            "lang": lang,
            "title": title,
            "heading": heading,
            "url": url,
            "difficulty": difficulty,
            "tags": tags,
            "date": str(fm.get("date", ""))[:10],
            "content": part,
            "embed_text": embed_text,
        })
    return chunks


def collect(posts_dir: Path = POSTS_DIR) -> list[dict]:
    chunks: list[dict] = []
    for sec in sorted(p for p in posts_dir.iterdir() if p.is_dir()):
        for bundle in sorted(p for p in sec.iterdir() if p.is_dir()):
            post_key = f"{sec.name}/{bundle.name}"
            for lang in LANGS:
                f = bundle / f"index.{lang}.md"
                if not f.exists():
                    continue
                fm, body = split_front_matter(f.read_text(encoding="utf-8"))
                if str(fm.get("draft", "false")).lower() == "true":
                    continue
                chunks.extend(chunk_post(post_key, lang, fm, body))
    return chunks


# ------------------------------------------------------------------------------------------------------ SQL
def sql_str(v: str) -> str:
    return "'" + str(v).replace("'", "''") + "'"


def build_sql(chunks: list[dict]) -> str:
    lines = [
        "-- Generated by scripts/build_search_index.py — do not edit. Tables: migrations/0006_article_chunks_fts.sql",
        f"-- tokenizer v{TOKENIZER_VERSION}; {len(chunks)} chunks",
    ]
    by_post: dict[tuple[str, str], list[dict]] = {}
    for c in chunks:
        by_post.setdefault((c["post_key"], c["lang"]), []).append(c)
    keys = sorted({k for k, _ in by_post})
    if keys:
        keep = ",".join(sql_str(k) for k in keys)
        lines.append(f"DELETE FROM article_chunks_fts WHERE post_key NOT IN ({keep});")
        lines.append(f"DELETE FROM article_chunks WHERE post_key NOT IN ({keep});")
    for (post_key, lang), items in sorted(by_post.items()):
        lines.append(f"DELETE FROM article_chunks_fts WHERE post_key = {sql_str(post_key)} AND lang = {sql_str(lang)};")
        lines.append(f"DELETE FROM article_chunks WHERE post_key = {sql_str(post_key)} AND lang = {sql_str(lang)};")
        for c in items:
            tags = ", ".join(c["tags"])
            lines.append(
                "INSERT INTO article_chunks (chunk_id, post_key, lang, title, heading, url, difficulty, tags, date, content) VALUES ("
                + ", ".join([sql_str(c["chunk_id"]), sql_str(post_key), sql_str(lang), sql_str(c["title"]), sql_str(c["heading"]),
                             sql_str(c["url"]), str(int(c["difficulty"])), sql_str(tags), sql_str(c["date"]), sql_str(c["content"])])
                + ");"
            )
            lines.append(
                "INSERT INTO article_chunks_fts (chunk_id, post_key, lang, title, heading, tags, body) VALUES ("
                + ", ".join([sql_str(c["chunk_id"]), sql_str(post_key), sql_str(lang), sql_str(fts_text(c["title"])),
                             sql_str(fts_text(c["heading"])), sql_str(fts_text(tags)), sql_str(fts_text(c["content"]))])
                + ");"
            )
    return "\n".join(lines) + "\n"


# -------------------------------------------------------------------------------------------- Workers AI embed
def truncate_and_normalize(vec: list[float], dim: int = EMBED_DIMS) -> list[float]:
    """First `dim` values of a Matryoshka embedding, L2-normalised (same as truncateAndNormalize in search.js)."""
    head = [float(x) for x in vec[:dim]]
    norm = sum(x * x for x in head) ** 0.5
    return [x / norm for x in head] if norm > 0 else head


def embed_workers_ai(texts: list[str], batch: int = WORKERS_AI_BATCH) -> list[list[float]]:
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID")
    token = os.environ.get("CLOUDFLARE_API_TOKEN")
    if not account or not token:
        sys.exit("--embed workers-ai needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in the environment")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{WORKERS_AI_MODEL}"
    out: list[list[float]] = []
    for i in range(0, len(texts), batch):
        req = urllib.request.Request(url, data=json.dumps({"documents": texts[i:i + batch]}).encode(),
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=120) as res:
            data = json.loads(res.read())
        vecs = (data.get("result") or {}).get("data") or []
        if len(vecs) != len(texts[i:i + batch]):
            sys.exit(f"Workers AI returned {len(vecs)} vectors for {len(texts[i:i + batch])} texts")
        out.extend(vecs)
        print(f"  embedded {len(out)}/{len(texts)}", file=sys.stderr)
    return out


def vector_metadata(c: dict) -> dict:
    return {"post_key": c["post_key"], "lang": c["lang"], "title": c["title"][:200], "heading": c["heading"][:200],
            "url": c["url"], "difficulty": c["difficulty"], "tags": ", ".join(c["tags"])[:300], "date": c["date"]}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--embed", choices=("none", "workers-ai"), default="none")
    ap.add_argument("--check", action="store_true", help="print stats, write nothing")
    args = ap.parse_args()

    chunks = collect()
    posts = {(c["post_key"]) for c in chunks}
    per_lang = {lang: sum(1 for c in chunks if c["lang"] == lang) for lang in LANGS}
    print(f"{len(posts)} published posts, {len(chunks)} chunks ({', '.join(f'{k}: {v}' for k, v in per_lang.items())}), "
          f"avg {sum(len(c['content']) for c in chunks) // max(1, len(chunks))} chars")
    if args.check:
        return 0

    out: Path = args.out
    out.mkdir(parents=True, exist_ok=True)
    with (out / "chunks.jsonl").open("w", encoding="utf-8") as f:
        for c in chunks:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    (out / "d1-article-chunks.sql").write_text(build_sql(chunks), encoding="utf-8")
    with (out / "vectorize-texts.jsonl").open("w", encoding="utf-8") as f:
        for c in chunks:
            f.write(json.dumps({"id": c["chunk_id"], "text": c["embed_text"], "metadata": vector_metadata(c)}, ensure_ascii=False) + "\n")
    manifest = {"tokenizer": TOKENIZER_VERSION, "posts": len(posts), "chunks": len(chunks), "per_lang": per_lang,
                "embedding_model": WORKERS_AI_MODEL, "embedding_dims": EMBED_DIMS,
                "stored_dimensions": len(chunks) * EMBED_DIMS,
                "embedded": args.embed == "workers-ai"}
    if args.embed == "workers-ai":
        vecs = embed_workers_ai([c["embed_text"] for c in chunks])
        with (out / "vectorize.ndjson").open("w", encoding="utf-8") as f:
            for c, v in zip(chunks, vecs):
                f.write(json.dumps({"id": c["chunk_id"], "values": truncate_and_normalize(v), "metadata": vector_metadata(c)}, ensure_ascii=False) + "\n")
        manifest["model_dims"] = len(vecs[0]) if vecs else 0
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        shown = out.relative_to(ROOT)
    except ValueError:
        shown = out
    print(f"wrote {shown}/ (chunks.jsonl, d1-article-chunks.sql, vectorize-texts.jsonl{', vectorize.ndjson' if args.embed == 'workers-ai' else ''})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
