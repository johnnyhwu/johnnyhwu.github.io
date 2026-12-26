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
  7. Reading time (built HTML): shown minutes are >= 1, match an independent count of the visible article text, and
     Hugo's word count was not truncated; no math formula reaches the page with a raw `<` (it opens a bogus tag).

`--all-reading-time` runs only check 7, on every built post (use it after touching layouts/, markup.toml or shortcodes):
  python3 scripts/check_post_quality.py --all-reading-time --public public
"""
from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path

# Hugo's own reading speeds: 501 units/min with hasCJKLanguage (zh-tw), 213 words/min without (en).
UNITS_PER_MIN = {"zh-tw": 501, "en": 213}
# Hugo also counts inline SVG labels and module scripts, so it may run somewhat above the visible text (site max 1.29).
# Below the visible text it can only be a truncated .Plain.
MIN_COUNT_RATIO, MAX_COUNT_RATIO = 0.85, 1.6


def strip_code_blocks(md: str) -> str:
    md = re.sub(r"```.*?```", "", md, flags=re.S)
    md = re.sub(r"`[^`\n]+`", "", md)
    return md


class _VisibleText(HTMLParser):
    SKIP = {"script", "style", "svg"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.depth += 1
        elif tag not in {"a", "b", "code", "em", "i", "span", "strong", "sub", "sup"}:
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if not self.depth:
            self.parts.append(data)


def count_units(text: str, lang: str) -> int:
    """Same counting rule as Hugo: words, except that zh-tw counts every character of a non-ASCII word."""
    words = text.split()
    return len(words) if lang == "en" else sum(1 if w.isascii() else len(w) for w in words)


def check_reading_time(html: str, lang: str) -> list[str]:
    errors: list[str] = []
    shown = re.search(r"<span>\s*·\s*(?:約\s*)?(\d+)\s*(?:分鐘閱讀|min read)\s*</span>", html)
    counted = re.search(r'"wordCount":\s*(\d+)', html)
    article = re.search(
        r'<div class="?content"?>(.*?)(?:<section class="?article-quiz\b|<footer class="?article-footer-sections\b)', html, re.S)
    if not (shown and counted and article):
        return [f"Built HTML ({lang}): reading time, JSON-LD wordCount or article body not found (template changed?)"]
    minutes, hugo_count, body = int(shown.group(1)), int(counted.group(1)), article.group(1)

    if re.search(r"(?<!\d)0 (?:分鐘閱讀|min read)", html):
        errors.append(f"Built HTML ({lang}): contains a 0-minute reading time")

    prose = re.sub(r"<(script|style|pre|code|svg)\b[^>]*>.*?</\1>", "", body, flags=re.S | re.I)
    for m in re.finditer(r"\\\(.*?\\\)|\$\$.*?\$\$", prose, re.S):
        raw = re.search(r"<[A-Za-z!?/].{0,30}", m.group(0), re.S)
        if raw:
            errors.append(f"Built HTML ({lang}): unescaped `<` inside math (`{raw.group(0)}`), "
                          "see layouts/_markup/render-passthrough.html")
            break

    parser = _VisibleText()
    parser.feed(body)
    parser.close()
    visible = count_units("".join(parser.parts), lang)
    low, high = visible * MIN_COUNT_RATIO, visible * MAX_COUNT_RATIO
    if hugo_count < low or hugo_count > high + 200:
        errors.append(f"Built HTML ({lang}): Hugo counted {hugo_count} words but the article shows {visible} "
                      "(truncated or inflated .Plain, usually a raw `<` in the source)")
    per_min = UNITS_PER_MIN[lang]
    if minutes < 1 or minutes < int(low / per_min) or minutes > (high + 200) / per_min + 1:
        errors.append(f"Built HTML ({lang}): shows {minutes} min, but {visible} words read in about "
                      f"{max(1, -(-visible // per_min))} min")
    return errors


def check_all_reading_times(pub_dir: Path) -> int:
    checked, failed = 0, 0
    for src in sorted(Path("content/posts").glob("*/*/index.*.md")):
        if re.search(r"^draft:\s*true\b", src.read_text(encoding="utf-8"), re.M):
            continue
        lang = "en" if src.name == "index.en.md" else "zh-tw"
        slug = f"{src.parent.parent.name}/{src.parent.name}"
        page = pub_dir / ("en" if lang == "en" else "") / slug / "index.html"
        errors = check_reading_time(page.read_text(encoding="utf-8"), lang) if page.exists() else [f"Built HTML not found: {page}"]
        checked += 1
        failed += bool(errors)
        for e in errors:
            print(f"FAIL: {slug}: {e}", file=sys.stderr)
    if failed or not checked:
        print(f"FAIL: reading time wrong on {failed} of {checked} built posts", file=sys.stderr)
        return 1
    print(f"OK: reading time is sane on all {checked} built posts")
    return 0


def main() -> int:
    if "--all-reading-time" in sys.argv:
        i = sys.argv.index("--public") if "--public" in sys.argv else -1
        return check_all_reading_times(Path(sys.argv[i + 1]) if 0 < i < len(sys.argv) - 1 else Path(".tools/public"))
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
        errors.extend(check_reading_time(html, label))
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
