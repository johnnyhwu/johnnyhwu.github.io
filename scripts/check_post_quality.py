#!/usr/bin/env python3
"""Automated quality & rendering preflight check for a bilingual Hugo post.

Usage (after building into .tools/public):
  python3 scripts/check_post_quality.py <section>/<slug> [--public .tools/public]

Checks:
  1. Both index.zh-tw.md and index.en.md exist and include `url: "<section>/:contentbasename"`.
  2. Zero single-dollar inline math ($...$); inline math must use \\(...\\) per markup.toml.
  3. Zero unclosed literal `**` in built HTML article bodies (catches Goldmark CJK bold bug).
  4. English title length <= 58 chars (warns > 52). With `--base <git ref>` (CI) a long title that is already on that ref
     only warns: retitling an old post is a separate PR.
  5. No leaked implementation notes in diagram captions (e.g. "桌面橫版／手機豎版自動切換").
  6. Every referenced widget script exists under widgets/<name>.js.
  7. Reading time (built HTML): shown minutes are >= 1, match an independent count of the visible article text, and
     the word count was not truncated or inflated (formulas count once; their rendering is checked by check_math.py).
  8. Answer blocks (warning only, posts dated ANSWER_BLOCKS_SINCE or later): opening paragraph and first paragraph under
     question / definition / comparison H2s. Spec: .agents/skills/publish-post/references/answer-blocks.md

`--all-reading-time` runs only check 7, on every built post (use it after touching layouts/, markup.toml or shortcodes):
  python3 scripts/check_post_quality.py --all-reading-time --public public
"""
from __future__ import annotations

import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

# Hugo's own reading speeds: 501 units/min with hasCJKLanguage (zh-tw), 213 words/min without (en).
UNITS_PER_MIN = {"zh-tw": 501, "en": 213}
# Hugo also counts inline SVG labels and module scripts, so it may run somewhat above the visible text (site max 1.29).
# Below the visible text it can only be a truncated .Plain.
MIN_COUNT_RATIO, MAX_COUNT_RATIO = 0.85, 1.6


# Answer blocks: older posts predate the rule and are never checked. Lengths are the spec, SLACK avoids borderline noise.
ANSWER_BLOCKS_SINCE = "2026-12-29"
ANSWER_LENGTH = {"zh-tw": (60, 90, "characters"), "en": (40, 60, "words")}
ANSWER_SLACK = 10
KEY_H2 = {
    "zh-tw": re.compile(r"是什麼|什麼是|為什麼|為何|如何|怎麼|差在哪|差別|差異|比較|嗎|[？?]|\bvs\b", re.I),
    "en": re.compile(r"^(?:what|why|how|when|which|should|do|does|is|are|can)\b|\?|\bvs\b|\bversus\b|\bcompared\b", re.I),
}
WARM_UP = {
    "zh-tw": re.compile(r"本文|這篇文章|這篇筆記|在這一?[節篇章]|本[節章]|隨著|近年來?|接下來|讓我們"),
    "en": re.compile(r"(?:in|throughout) this (?:post|article|section)|this (?:post|article|section)|let['’]s|let us|"
                     r"in recent years|with the r(?:ise|apid)|as ai\b", re.I),
}


def strip_code_blocks(md: str) -> str:
    md = re.sub(r"```.*?```", "", md, flags=re.S)
    md = re.sub(r"`[^`\n]+`", "", md)
    return md


class _VisibleText(HTMLParser):
    """Visible text; a rendered KaTeX formula counts once, as its TeX source (like layouts/_partials/page-text.html)."""
    SKIP = {"script", "style", "svg"}
    VOID = {"br", "hr", "img", "input", "source", "wbr", "col", "area", "embed", "link", "meta", "track"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.depth = 0
        self.formula: list[str] = []  # open tags inside <span class="katex">, empty outside a formula

    def handle_starttag(self, tag, attrs):
        if self.formula or (tag == "span" and dict(attrs).get("class") == "katex"):
            if tag not in self.VOID:
                self.formula.append(tag)
        elif tag in self.SKIP:
            self.depth += 1
        elif tag not in {"a", "b", "code", "em", "i", "span", "strong", "sub", "sup"}:
            self.parts.append(" ")

    def handle_startendtag(self, tag, attrs):
        if not self.formula:
            super().handle_startendtag(tag, attrs)

    def handle_endtag(self, tag):
        if self.formula:
            while self.formula and self.formula.pop() != tag:
                pass  # the minifier may omit optional end tags
        elif tag in self.SKIP and self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if self.formula:
            if self.formula[-1] == "annotation":
                self.parts.append(f"\\({data}\\)")
        elif not self.depth:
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


def first_paragraph(md: str, skip_quotes: bool = False) -> str | None:
    """First block of md if it is plain prose, else None (heading, shortcode, image, table, list, quote, code, formula)."""
    for block in re.split(r"\n\s*\n", md.strip()):
        block = block.strip()
        if not block or (skip_quotes and block.startswith(">")):
            continue
        return None if re.match(r"#|\{\{|!\[|\||[-*+]\s|\d+\.\s|>|```|\$\$|<", block) else block
    return None


def answer_length(text: str, lang: str) -> int:
    text = re.sub(r"\{\{.*?\}\}", "", text, flags=re.S)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)  # links count as their label
    text = re.sub(r"\\\(.*?\\\)", " 1 ", text, flags=re.S)  # a formula counts once
    if lang == "en":
        return sum(1 for w in text.split() if re.search(r"\w", w))
    cjk = r"[\u3400-\u9fff]"
    return len(re.findall(cjk, text)) + len(re.findall(r"[A-Za-z0-9][A-Za-z0-9.,%'’_/-]*", text))


def check_answer_blocks(raw: str, lang: str) -> list[str]:
    fm = re.match(r"---\n(.*?)\n---\n", raw, re.S)
    date = re.search(r"^date:\s*[\"']?(\d{4}-\d{2}-\d{2})", fm.group(1), re.M) if fm else None
    if not date or date.group(1) < ANSWER_BLOCKS_SINCE:
        return []
    body = re.sub(r"<!--.*?-->", "", raw[fm.end():], flags=re.S)
    body = re.sub(r"^```.*?^```", "```", body, flags=re.S | re.M)  # a `## ` inside code is not a heading
    opening, *sections = re.split(r"^##[ \t]+", body, flags=re.M)
    blocks = [("opening", first_paragraph(opening, skip_quotes=True))]
    for section in sections:
        heading, _, rest = section.partition("\n")
        if KEY_H2[lang].search(heading):
            blocks.append((f"H2 `{heading.strip()}`", first_paragraph(rest)))

    low, high, unit = ANSWER_LENGTH[lang]
    found: list[str] = []
    if len(blocks) == 1:
        found.append("no question, definition or comparison H2 to carry an answer block")
    for where, text in blocks:
        if text is None:
            found.append(f"{where}: no answer block (a plain paragraph must come first)")
            continue
        n = answer_length(text, lang)
        if not low - ANSWER_SLACK <= n <= high + ANSWER_SLACK:
            found.append(f"{where}: answer block has {n} {unit}, expected {low}-{high}")
        if WARM_UP[lang].match(text.lstrip("*_ ")):
            found.append(f"{where}: answer block starts with a warm-up, lead with the answer")
        if where == "opening" and not re.search(r"\d", text):
            found.append("opening: answer block has no concrete number")
    return found


def title_on_base(path: Path) -> str | None:
    """English title of the post on the --base ref, None without --base or for a new post."""
    if "--base" not in sys.argv[:-1]:
        return None
    ref = sys.argv[sys.argv.index("--base") + 1]
    old = subprocess.run(["git", "show", f"{ref}:{path.as_posix()}"], capture_output=True, text=True, encoding="utf-8")
    m = re.search(r'^title:\s*"([^"]+)"', old.stdout, re.M) if old.returncode == 0 else None
    return m.group(1) if m else None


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

        lang = "en" if lang_file == "index.en.md" else "zh-tw"
        warnings.extend(f"{lang_file}: {w} (see publish-post references/answer-blocks.md)" for w in check_answer_blocks(raw, lang))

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
                if len(en_title) > 58 and en_title == title_on_base(p):
                    warnings.append(f"index.en.md: existing English title is too long ({len(en_title)} chars > 58): {en_title}")
                elif len(en_title) > 58:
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
