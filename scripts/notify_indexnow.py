#!/usr/bin/env python3
"""Notify IndexNow (Bing / ChatGPT Search / Yandex / Seznam) of updated URLs.

Reads changed post bundles from `git diff` (default: HEAD~1..HEAD) or explicit
URLs, filters out drafts, and submits a single batch POST to api.indexnow.org.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

HOST = "datasciocean.com"
BASE_URL = f"https://{HOST}"
INDEXNOW_KEY = "d50e8a4f2c7b491ea36d8f1b9c2e4a70"
KEY_LOCATION = f"{BASE_URL}/{INDEXNOW_KEY}.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"

POST_FILE_RE = re.compile(
    r"^content/posts/(?P<section>[^/]+)/(?P<slug>[^/]+)/index\.(?P<lang>zh-tw|en)\.md$"
)


def parse_front_matter(path: Path) -> dict[str, str]:
    """Minimal YAML front matter parser for draft/url fields (stdlib only)."""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return {}
    if not text.startswith("---"):
        return {}
    end = text.find("\n---", 3)
    if end == -1:
        return {}
    fm: dict[str, str] = {}
    for line in text[3:end].splitlines():
        if ":" not in line or line.startswith((" ", "\t", "#")):
            continue
        k, v = line.split(":", 1)
        fm[k.strip()] = v.strip().strip('"').strip("'")
    return fm


def post_path_to_url(repo_root: Path, rel_path: str) -> str | None:
    m = POST_FILE_RE.match(rel_path)
    if not m:
        return None
    full_path = repo_root / rel_path
    if not full_path.exists():
        return None
    fm = parse_front_matter(full_path)
    if fm.get("draft", "").lower() == "true":
        return None

    section = m.group("section")
    slug = m.group("slug")
    lang = m.group("lang")
    prefix = "/en" if lang == "en" else ""

    raw_url = fm.get("url", "")
    if raw_url:
        resolved = raw_url.replace(":contentbasename", slug).strip("/")
        return f"{BASE_URL}{prefix}/{resolved}/"
    return f"{BASE_URL}{prefix}/{section}/{slug}/"


def changed_files(repo_root: Path, diff_range: str) -> list[str]:
    proc = subprocess.run(
        ["git", "-C", str(repo_root), "diff", "--name-only", diff_range],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return []
    return [line.strip() for line in proc.stdout.splitlines() if line.strip()]


def collect_urls(repo_root: Path, diff_range: str, extra_urls: list[str]) -> list[str]:
    urls: list[str] = []
    seen: set[str] = set()

    def add(url: str) -> None:
        if url and url not in seen:
            seen.add(url)
            urls.append(url)

    for rel in changed_files(repo_root, diff_range):
        url = post_path_to_url(repo_root, rel)
        if url:
            add(url)

    for u in extra_urls:
        add(u)

    if urls:
        # Also refresh root & llms.txt whenever posts change
        add(f"{BASE_URL}/")
        add(f"{BASE_URL}/llms.txt")
        if any("/en/" in u for u in urls):
            add(f"{BASE_URL}/en/")
            add(f"{BASE_URL}/en/llms.txt")
    return urls


def submit_indexnow(urls: list[str], dry_run: bool) -> int:
    if not urls:
        print("IndexNow: no changed post URLs to submit; skipping.")
        return 0

    payload = {
        "host": HOST,
        "key": INDEXNOW_KEY,
        "keyLocation": KEY_LOCATION,
        "urlList": urls,
    }
    body = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")

    if dry_run:
        print("IndexNow dry-run payload:")
        print(body.decode("utf-8"))
        return 0

    req = urllib.request.Request(
        ENDPOINT,
        data=body,
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            print(f"IndexNow submitted {len(urls)} URL(s): HTTP {resp.status}")
            return 0
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        print(
            f"IndexNow HTTP error {exc.code}: {err_body}",
            file=sys.stderr,
        )
        return 1
    except urllib.error.URLError as exc:
        print(f"IndexNow network error: {exc}", file=sys.stderr)
        return 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Submit changed URLs to IndexNow.")
    parser.add_argument(
        "--diff-range",
        default="HEAD~1..HEAD",
        help="Git diff range to scan for changed posts (default: HEAD~1..HEAD).",
    )
    parser.add_argument(
        "--url",
        action="append",
        default=[],
        help="Explicit URL to include (can be repeated).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the IndexNow JSON payload without sending the HTTP request.",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    urls = collect_urls(repo_root, args.diff_range, args.url)
    return submit_indexnow(urls, dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
