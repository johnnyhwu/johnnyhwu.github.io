#!/usr/bin/env python3
"""Validate the curated learning roadmaps (data/roadmaps.yaml) and every post's `difficulty`.

Run from the repo root:
    python3 scripts/validate_roadmaps.py [--public public]
Exit 0 = valid, 1 = problems found, 2 = usage error.

Checks
  data/roadmaps.yaml (rendered by layouts/roadmap/single.html, layouts/posts/single.html and
  layouts/_partials/article-quiz.html through layouts/_partials/roadmap-nodes.html):
    - every track has a unique kebab-case `id`, `group` in {frontier, fundamentals}, and non-empty
      `title_zh`, `title_en`, `desc_zh`, `desc_en`
    - every track lists 5-10 posts, each `<section>/<slug>` existing in both languages and not a draft,
      with no duplicate inside a track (a post sitting on two tracks is reported as a note, not an error)
  every published post (content/posts/<section>/<slug>/index.{zh-tw,en}.md, draft: false):
    - integer `difficulty` 1-5 in both languages, and the same value in both
  with --public <dir>: /roadmap/ and /en/roadmap/ render every track as an element with id="<track-id>",
    in difficulty-then-date order, and each track post's page shows the learning-track pill.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

POSTS_DIR = Path("content/posts")
ROADMAPS = Path("data/roadmaps.yaml")
LANGS = ("zh-tw", "en")
GROUPS = ("frontier", "fundamentals")
MIN_POSTS, MAX_POSTS = 5, 10
TEXT_FIELDS = ("title_zh", "title_en", "desc_zh", "desc_en")
ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
KEY_RE = re.compile(r"^(paper-intro|ai-concept|python-tutorial|other)/[a-z0-9][a-z0-9._-]*$")


def _unquote(v: str) -> str:
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        inner = v[1:-1]
        return inner.replace('\\"', '"') if v[0] == '"' else inner.replace("''", "'")
    return v


def load_roadmaps(path: Path) -> list[dict]:
    """PyYAML when available; otherwise a strict parser for this file's simple shape
    (a top-level list of mappings with scalar values and one `posts:` list of scalars)."""
    text = path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore
        data = yaml.safe_load(text)
        if not isinstance(data, list):
            raise ValueError("top level must be a list of tracks")
        return data
    except ImportError:
        pass
    tracks: list[dict] = []
    cur: dict | None = None
    list_key: str | None = None
    for no, raw in enumerate(text.splitlines(), 1):
        line = raw.split(" #", 1)[0].rstrip() if not raw.lstrip().startswith(("\"", "'")) else raw.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        m = re.match(r"^- (\w+):\s*(.*)$", line)
        if m:
            cur = {m.group(1): _unquote(m.group(2))}
            tracks.append(cur)
            list_key = None
            continue
        if cur is None:
            raise ValueError(f"line {no}: expected '- id: ...' to start a track")
        m = re.match(r"^  (\w+):\s*(.*)$", line)
        if m:
            key, val = m.group(1), m.group(2)
            if val == "":
                cur[key] = []
                list_key = key
            else:
                cur[key] = _unquote(val)
                list_key = None
            continue
        m = re.match(r"^    - (.+)$", line)
        if m and list_key:
            cur[list_key].append(_unquote(m.group(1)))
            continue
        raise ValueError(f"line {no}: unsupported YAML shape: {raw!r}")
    return tracks


def front_matter(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}
    fm: dict[str, str] = {}
    for line in m.group(1).splitlines():
        mm = re.match(r"^(\w+):\s*(.*)$", line)
        if mm:
            fm[mm.group(1)] = mm.group(2).strip()
    return fm


def is_draft(fm: dict[str, str]) -> bool:
    return fm.get("draft", "false").strip().strip("\"'").lower() == "true"


def post_index() -> dict[str, dict[str, dict[str, str]]]:
    """{'<section>/<slug>': {'zh-tw': fm, 'en': fm}} for every bundle on disk."""
    out: dict[str, dict[str, dict[str, str]]] = {}
    for sec in sorted(p for p in POSTS_DIR.iterdir() if p.is_dir()):
        for bundle in sorted(p for p in sec.iterdir() if p.is_dir()):
            langs = {}
            for lang in LANGS:
                f = bundle / f"index.{lang}.md"
                if f.exists():
                    langs[lang] = front_matter(f)
            out[f"{sec.name}/{bundle.name}"] = langs
    return out


def published_date(fm: dict[str, str]) -> str:
    return _unquote(fm.get("date", ""))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--public", help="built site directory to check the rendered /roadmap/ pages and track pills")
    args = ap.parse_args()
    if not ROADMAPS.exists() or not POSTS_DIR.exists():
        print("Run from the repo root (data/roadmaps.yaml and content/posts/ not found).", file=sys.stderr)
        return 2

    errors: list[str] = []
    notes: list[str] = []
    posts = post_index()

    # 1. difficulty on every published post, both languages, same value
    difficulty: dict[str, int] = {}
    published = 0
    for key, langs in posts.items():
        missing = [l for l in LANGS if l not in langs]
        if missing:
            errors.append(f"{key}: missing index.{missing[0]}.md (posts must be bilingual)")
            continue
        drafts = [l for l in LANGS if is_draft(langs[l])]
        if len(drafts) == 2:
            continue
        if drafts:
            errors.append(f"{key}: draft in {drafts[0]} only; zh-tw and en must publish together")
            continue
        published += 1
        vals = {}
        for lang in LANGS:
            raw = langs[lang].get("difficulty")
            if raw is None:
                errors.append(f"{key} [{lang}]: missing `difficulty` (integer 1-5)")
                continue
            if not re.fullmatch(r"[1-5]", raw.strip()):
                errors.append(f"{key} [{lang}]: difficulty must be an integer 1-5, got {raw!r}")
                continue
            vals[lang] = int(raw)
        if len(vals) == 2:
            if vals["zh-tw"] != vals["en"]:
                errors.append(f"{key}: difficulty differs between zh-tw ({vals['zh-tw']}) and en ({vals['en']})")
            else:
                difficulty[key] = vals["zh-tw"]

    # 2. data/roadmaps.yaml
    try:
        tracks = load_roadmaps(ROADMAPS)
    except Exception as e:  # noqa: BLE001
        print(f"FAIL: cannot parse {ROADMAPS}: {e}", file=sys.stderr)
        return 1
    seen_ids: set[str] = set()
    where: dict[str, list[str]] = {}
    for i, t in enumerate(tracks):
        tid = str(t.get("id", "")).strip()
        tag = f"roadmaps.yaml track #{i + 1} ({tid or 'no id'})"
        if not ID_RE.match(tid):
            errors.append(f"{tag}: `id` must be kebab-case")
        elif tid in seen_ids:
            errors.append(f"{tag}: duplicate id")
        seen_ids.add(tid)
        if t.get("group") not in GROUPS:
            errors.append(f"{tag}: `group` must be one of {', '.join(GROUPS)}, got {t.get('group')!r}")
        for f in TEXT_FIELDS:
            if not str(t.get(f, "") or "").strip():
                errors.append(f"{tag}: `{f}` is missing or empty")
        plist = t.get("posts") or []
        if not isinstance(plist, list):
            errors.append(f"{tag}: `posts` must be a list")
            continue
        if not MIN_POSTS <= len(plist) <= MAX_POSTS:
            errors.append(f"{tag}: has {len(plist)} posts; each track needs {MIN_POSTS}-{MAX_POSTS}")
        dup = {k for k in plist if plist.count(k) > 1}
        for k in sorted(dup):
            errors.append(f"{tag}: lists {k} more than once")
        for k in plist:
            k = str(k)
            if not KEY_RE.match(k):
                errors.append(f"{tag}: {k!r} is not a `<section>/<slug>` key")
            elif k not in posts:
                errors.append(f"{tag}: {k} does not exist under content/posts/")
            elif any(is_draft(posts[k].get(l, {})) for l in LANGS):
                errors.append(f"{tag}: {k} is a draft")
            where.setdefault(k, []).append(tid)
    for k, ids in sorted(where.items()):
        if len(set(ids)) > 1:
            notes.append(f"{k} sits on {len(set(ids))} tracks ({', '.join(sorted(set(ids)))}); keep overlaps rare")

    # 3. rendered pages
    if args.public:
        pub = Path(args.public)
        for prefix in ("", "en/"):
            page = pub / prefix / "roadmap" / "index.html"
            if not page.exists():
                errors.append(f"{page}: not found (build first)")
                continue
            html = page.read_text(encoding="utf-8")
            if "data-rm-others" in html:
                errors.append(f"{page}: the retired 'other posts' list is back")
            for t in tracks:
                tid = str(t.get("id", ""))
                m = re.search(r"<article[^>]*\bid=\"?" + re.escape(tid) + r"\b[^>]*>(.*?)</article>", html, re.S)
                if not m:
                    errors.append(f"{page}: no track element with id={tid}")
                    continue
                rendered = re.findall(r"data-post-key=\"?([^\" >]+)", m.group(1))
                expect = sorted((k for k in (t.get("posts") or []) if k in difficulty),
                                key=lambda k: (difficulty[k], published_date(posts[k]["zh-tw"])))
                if rendered != expect:
                    errors.append(f"{page} #{tid}: node order {rendered} != expected (difficulty, date) {expect}")
        for k in sorted(where):
            for prefix in ("", "en/"):
                sec, slug = k.split("/", 1)
                page = pub / prefix / sec / slug / "index.html"
                if page.exists() and "article-track-pill" not in page.read_text(encoding="utf-8"):
                    errors.append(f"{page}: on a learning track but the track pill is missing")

    for n in notes:
        print(f"note: {n}")
    if errors:
        for e in errors:
            print(f"FAIL: {e}")
        print(f"\n{len(errors)} problem(s).")
        return 1
    counts = {g: sum(1 for t in tracks if t.get("group") == g) for g in GROUPS}
    print(f"OK: {len(tracks)} tracks ({', '.join(f'{g} {n}' for g, n in counts.items())}), "
          f"{len(where)} curated posts; difficulty set on all {published} published posts"
          + (f"; rendered pages checked in {args.public}" if args.public else "") + ".")
    return 0


if __name__ == "__main__":
    sys.exit(main())
