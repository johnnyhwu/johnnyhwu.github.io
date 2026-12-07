#!/usr/bin/env python3
"""Import historical page clicks from Google Search Console CSV into data/gsc_hits.json.

Usage:
  1. In Google Search Console -> Performance -> Search results -> Date: Last 16 months -> Export CSV.
  2. Unzip and pass Pages.csv to this script:
       python3 scripts/import_gsc_hits.py /path/to/Pages.csv
  Re-canonicalize the existing data/gsc_hits.json in place (no CSV needed):
       python3 scripts/import_gsc_hits.py --canonicalize-existing

The script normalizes URLs to language-neutral site-relative paths: the zh-TW page
("/paper-intro/dpo/") and its en version ("/en/paper-intro/dpo/") share one key, the
path without the "/en" prefix, and their clicks are summed (the site shows one shared
view / heart counter per post). Clicks are also aggregated across query/fragment
variants. Hugo looks up data/gsc_hits.json with the same canonical path
(layouts/baseof.html, layouts/posts/single.html) as the historical base view count.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path
from urllib.parse import urlparse


def canonical_path(path: str) -> str | None:
    """Drop any leading "/en" language prefix so both language versions share one key."""
    if not path.endswith("/"):
        path += "/"
    while path.lower().startswith("/en/"):
        path = path[3:]
    if not path or path == "/":
        return None
    return path


def normalize_path(url: str) -> str | None:
    parsed = urlparse(url.strip())
    path = parsed.path
    if not path or path == "/":
        return None
    return canonical_path(path)


def write_hits(hits: dict[str, int]) -> int:
    out_path = Path(__file__).resolve().parent.parent / "data" / "gsc_hits.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sorted_hits = dict(sorted(hits.items(), key=lambda kv: (-kv[1], kv[0])))
    out_path.write_text(json.dumps(sorted_hits, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(sorted_hits)} page paths ({sum(sorted_hits.values()):,} total clicks) to {out_path}")
    return 0


def canonicalize_existing() -> int:
    data_path = Path(__file__).resolve().parent.parent / "data" / "gsc_hits.json"
    current = json.loads(data_path.read_text(encoding="utf-8"))
    hits: dict[str, int] = {}
    for raw_path, clicks in current.items():
        path = canonical_path(raw_path)
        if path and int(clicks) > 0:
            hits[path] = hits.get(path, 0) + int(clicks)
    return write_hits(hits)


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/import_gsc_hits.py /path/to/Pages.csv | --canonicalize-existing", file=sys.stderr)
        return 2
    if sys.argv[1] == "--canonicalize-existing":
        return canonicalize_existing()

    csv_path = Path(sys.argv[1])
    if not csv_path.exists():
        print(f"File not found: {csv_path}", file=sys.stderr)
        return 1

    hits: dict[str, int] = {}
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames:
            print("Empty CSV", file=sys.stderr)
            return 1
        url_col = next((c for c in reader.fieldnames if "page" in c.lower() or "網頁" in c), reader.fieldnames[0])
        click_col = next((c for c in reader.fieldnames if "click" in c.lower() or "點擊" in c), reader.fieldnames[1])

        for row in reader:
            path = normalize_path(row.get(url_col, ""))
            if not path:
                continue
            raw_clicks = (row.get(click_col, "0") or "0").replace(",", "").strip()
            try:
                clicks = int(float(raw_clicks))
            except ValueError:
                continue
            if clicks > 0:
                hits[path] = hits.get(path, 0) + clicks

    return write_hits(hits)


if __name__ == "__main__":
    raise SystemExit(main())
