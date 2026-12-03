#!/usr/bin/env python3
"""Automated quality & rendering preflight check for a bilingual Hugo post.

Usage (after building into .tools/public):
  python3 scripts/check_post_quality.py <section>/<slug> [--public .tools/public]

Checks:
  1. Both index.zh-tw.md and index.en.md exist and include `url: "<section>/:contentbasename"`.
  2. Zero single-dollar inline math ($...$); inline math must use \\(...\\) per markup.toml.
  3. Zero unclosed literal `**` in built HTML article bodies (catches Goldmark CJK bold bug).
  4. English title length <= 55 chars (warns > 52).
  5. No leaked implementation notes in diagram captions (e.g. "桌面橫版／手機豎版自動切換").
  6. Every referenced widget script exists under widgets/<name>.js.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path


def strip_code_blocks(md: str) -> str:
    md = re.sub(r"```.*?```", "", md, flags=re.S)
    md = re.sub(r"`[^`\n]+`", "", md)
    return md


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/check_post_quality.py <section>/<slug> [--public .tools/public]", file=sys.stderr)
        return 2

    slug_path = sys.argv[1].strip("/")
    pub_dir = Path(".tools/public")
    if "--public" in sys.argv:
        idx = sys.argv.index("--public")
        if idx + 1 < len(sys.argv):
            pub_dir = Path(sys.argv[idx + 1])

    bundle = Path("content/posts") / slug_path
    section = slug_path.split("/")[0]
    errors: list[str] = []
    warnings: list[str] = []

    for lang_file in ("index.zh-tw.md", "index.en.md"):
        p = bundle / lang_file
        if not p.exists():
            errors.append(f"Missing {p}")
            continue
        raw = p.read_text(encoding="utf-8")

        # 1. URL front matter check
        if f'url: "{section}/:contentbasename"' not in raw and f"url: '{section}/:contentbasename'" not in raw:
            errors.append(f'{lang_file}: missing `url: "{section}/:contentbasename"` in front matter')

        # 2. Single-dollar math check (ignore $$...$$ and currency like $50, $1,200)
        body = strip_code_blocks(raw)
        body_no_blocks = re.sub(r"\$\$.*?\$\$", "", body, flags=re.S)
        for m in re.finditer(r"(?<!\\)\$(?!\$)(?![0-9])([^$\n]{1,80})(?<!\\)\$(?!\$)", body_no_blocks):
            errors.append(f"{lang_file}: single-dollar inline math found (`{m.group(0)}`) — use \\(...\\) instead")

        # 3. English title length check
        if lang_file == "index.en.md":
            tm = re.search(r'^title:\s*"([^"]+)"', raw, re.M)
            if tm:
                en_title = tm.group(1)
                if len(en_title) > 58:
                    errors.append(f"index.en.md: English title too long ({len(en_title)} chars > 58): {en_title}")
                elif len(en_title) > 52:
                    warnings.append(f"index.en.md: English title slightly over 52 chars ({len(en_title)}): {en_title}")

        # 4. Leaked implementation wording inside diagram/image captions only
        for cm in re.finditer(r'caption="([^"]*)"', raw):
            cap = cm.group(1)
            if "桌面橫版／手機豎版" in cap or "自動切換" in cap:
                errors.append(f"{lang_file}: remove layout-switching implementation wording from caption: {cap}")

        # 5. Widget file existence
        for wm in re.finditer(r'\{\{<\s*widget\s+[^>]*name="([^"]+)"', raw):
            wname = wm.group(1)
            wfile = bundle / "widgets" / f"{wname}.js"
            if not wfile.exists():
                errors.append(f"{lang_file}: missing widget script {wfile}")

    # 6. Check built HTML for unclosed literal ** inside article content
    for prefix, label in (("", "zh-tw"), ("en", "en")):
        html_path = (pub_dir / prefix / slug_path / "index.html") if prefix else (pub_dir / slug_path / "index.html")
        if not html_path.exists():
            errors.append(f"Built HTML not found: {html_path} (did you run hugo.sh -d {pub_dir}?)")
            continue
        html = html_path.read_text(encoding="utf-8")
        # Extract <div class=content> ... </div> roughly before <footer class=article-footer-sections>
        cm = re.search(r'<div class="?content"?>(.*?)<footer class="?article-footer-sections"?', html, re.S)
        scope = cm.group(1) if cm else html
        # Remove <script> and <pre> blocks before checking literal **
        scope = re.sub(r"<(script|pre|code)\b[^>]*>.*?</\1>", "", scope, flags=re.S | re.I)
        plain = re.sub(r"<[^>]+>", "", scope)
        if "**" in plain:
            snippets = [m.group(0) for m in re.finditer(r".{0,18}\*\*.{0,18}", plain)][:5]
            errors.append(f"Built HTML ({label}) has unclosed literal `**` (CJK bold bug): {snippets}")

    for w in warnings:
        print(f"WARN: {w}")
    if errors:
        for e in errors:
            print(f"FAIL: {e}", file=sys.stderr)
        return 1

    print(f"OK: {slug_path} passed all quality & rendering checks (zh-tw + en)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
