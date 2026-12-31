#!/usr/bin/env python3
"""Read-only Dev.to analytics collector for DataSci Ocean.

Reads DEVTO_API_KEY from environment or repo-local `.env` (never prints credentials),
queries https://dev.to/api/articles/me/published, and writes a standardized snapshot
JSON to `seo/devto_snapshots/YYYY-MM-DD.json` for root `analytics` aggregation.

Usage:
  python3 scripts/devto_analytics.py                # Fetch & save today's snapshot
  python3 scripts/devto_analytics.py --summary      # Print summary of latest snapshot
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAP_DIR = ROOT / "seo" / "devto_snapshots"


def load_api_key() -> str:
    key = os.environ.get("DEVTO_API_KEY", "").strip()
    if key:
        return key
    for candidate in (ROOT / ".env", ROOT.parent.parent / ".env"):
        if candidate.exists():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line.startswith("DEVTO_API_KEY=") and not line.startswith("#"):
                    val = line.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
    raise SystemExit("DEVTO_API_KEY not found in environment or .env")


def fetch_published(api_key: str) -> list[dict]:
    req = urllib.request.Request(
        "https://dev.to/api/articles/me/published?per_page=100",
        headers={
            "api-key": api_key,
            "Accept": "application/vnd.forem.api-v1+json",
            "User-Agent": "DataSciOcean-Analytics/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_snapshot(articles: list[dict], today: str) -> dict:
    rows = []
    for a in articles:
        rows.append(
            {
                "id": a.get("id"),
                "title": a.get("title"),
                "url": a.get("url"),
                "canonical_url": a.get("canonical_url"),
                "published_at": a.get("published_at"),
                "page_views_count": a.get("page_views_count") or 0,
                "public_reactions_count": a.get("public_reactions_count") or 0,
                "comments_count": a.get("comments_count") or 0,
                "reading_time_minutes": a.get("reading_time_minutes") or 0,
                "tag_list": a.get("tag_list") or [],
            }
        )
    return {
        "schema_version": 1,
        "platform": "devto",
        "collected_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "date": today,
        "totals": {
            "articles": len(rows),
            "page_views": sum(r["page_views_count"] for r in rows),
            "reactions": sum(r["public_reactions_count"] for r in rows),
            "comments": sum(r["comments_count"] for r in rows),
        },
        "articles": rows,
    }


def print_summary(snap: dict) -> None:
    t = snap["totals"]
    print(
        f"Dev.to ({snap['date']}): {t['articles']} articles | "
        f"{t['page_views']} views | {t['reactions']} reactions | {t['comments']} comments"
    )
    for r in snap["articles"]:
        print(
            f"  - [{r['page_views_count']:4d} views | {r['public_reactions_count']:2d} react | "
            f"{r['comments_count']:2d} cmt] {r['title']} ({r['url']})"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch read-only Dev.to analytics snapshot")
    parser.add_argument("--summary", action="store_true", help="Print latest saved snapshot")
    args = parser.parse_args()

    if args.summary:
        snaps = sorted(SNAP_DIR.glob("*.json"))
        if not snaps:
            raise SystemExit("No Dev.to snapshots found yet.")
        print_summary(json.loads(snaps[-1].read_text(encoding="utf-8")))
        return 0

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    today = dt.datetime.now(tz_tw).strftime("%Y-%m-%d")
    api_key = load_api_key()
    articles = fetch_published(api_key)
    snap = build_snapshot(articles, today)
    SNAP_DIR.mkdir(parents=True, exist_ok=True)
    out = SNAP_DIR / f"{today}.json"
    out.write_text(json.dumps(snap, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print_summary(snap)
    print(f"Saved: {out.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
