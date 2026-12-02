#!/usr/bin/env python3
"""Import historical page clicks from Google Search Console CSV into data/gsc_hits.json.

Usage:
  1. In Google Search Console -> Performance -> Search results -> Date: Last 16 months -> Export CSV.
  2. Unzip and pass Pages.csv to this script:
       python3 scripts/import_gsc_hits.py /path/to/Pages.csv

The script normalizes URLs to site-relative paths (e.g. "/paper-intro/dpo/"),
aggregates clicks across query/fragment variants, and writes data/gsc_hits.json
which Hugo automatically injects as historical base view counts on each post.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path
from urllib.parse import urlparse


def normalize_path(url: str) -> str | None:
    parsed = urlparse(url.strip())
    path = parsed.path
    if not path or path == "/":
        return None
    if not path.endswith("/"):
        path += "/"
    return path


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/import_gsc_hits.py /path/to/Pages.csv", file=sys.stderr)
        return 2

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

    out_path = Path(__file__).resolve().parent.parent / "data" / "gsc_hits.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sorted_hits = dict(sorted(hits.items(), key=lambda kv: (-kv[1], kv[0])))
    out_path.write_text(json.dumps(sorted_hits, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(sorted_hits)} page paths ({sum(sorted_hits.values()):,} total clicks) to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
