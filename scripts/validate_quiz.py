#!/usr/bin/env python3
"""Validate bilingual end-of-article quizzes (content/posts/<section>/<slug>/quiz.json).

See the CONTRACT comment below for the schema. Run from the repo root:
    python3 scripts/validate_quiz.py --post paper-intro/mem0 [--post ...] [--public public]
    python3 scripts/validate_quiz.py --all [--public public]
Exit 0 = all quizzes valid, 1 = problems found, 2 = usage error / nothing to check.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

# CONTRACT (rendered by layouts/_partials/article-quiz.html, graded by assets/js/learning.js):
#   {
#     "version": 1,
#     "questions": [                                       # 1-5 questions
#       {
#         "id": "kebab-case-id",                           # unique within the quiz
#         "type": "mc" | "tf",
#         "sectionAnchor": {"zh-tw": "...", "en": "..."},  # heading id (h2-h4) in each built page
#         "question":      {"zh-tw": "...", "en": "..."},
#         "options":       {"zh-tw": [...], "en": [...]},  # mc: 3-5 options; tf: exactly 2 (may be omitted)
#         "answer": 0,                                     # 0-based index into options
#         "explanation":   {"zh-tw": "...", "en": "..."}
#       }
#     ]
#   }
# Text fields go through Hugo's RenderString: inline math uses \( ... \) (never single-dollar math),
# bold markers must be balanced, and must not close right after full-width punctuation before CJK text.
# With --public <dir>, both languages' built HTML is parsed to prove every sectionAnchor is a real heading id,
# that the quiz rendered with the right question count, and that no literal bold markers leaked.

LANGS = ("zh-tw", "en")
MIN_QUESTIONS, MAX_QUESTIONS = 1, 5  # fewer, core questions beat padding; see .agents/skills/publish-post/references/quiz-guidelines.md
POSTS_DIR = Path("content/posts")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
VOID_TAGS = {"input", "br", "img", "hr", "meta", "link", "source", "wbr",
             "path", "circle", "polyline", "line", "rect", "polygon"}
SKIP_TAGS = ("script", "code", "pre", "svg")

# Currency like "USD 50" written with a dollar sign followed by a digit is allowed; any other lone dollar is not.
DOLLAR = chr(36)
SINGLE_DOLLAR_RE = re.compile("(?<![\\\\" + DOLLAR + "])\\" + DOLLAR + "(?![" + DOLLAR + "0-9])")

# CJK ideograph ranges, and the full-width punctuation that breaks CommonMark bold when it ends a bold run
# directly before CJK text (comma, period, ideographic comma, semicolon, colon, ?, !, closing paren/quotes).
CJK_RANGES = [(0x3400, 0x9FFF), (0xF900, 0xFAFF)]
FULLWIDTH_CODEPOINTS = [0xFF0C, 0x3002, 0x3001, 0xFF1B, 0xFF1A, 0xFF1F, 0xFF01, 0xFF09, 0x300D, 0x300F, 0x3011, 0x300B, 0x3009]
CJK_CLASS = "".join(f"{chr(a)}-{chr(b)}" for a, b in CJK_RANGES)
PUNCT_CLASS = "".join(chr(c) for c in FULLWIDTH_CODEPOINTS)
BAD_CJK_BOLD_RE = re.compile("[" + PUNCT_CLASS + "]" + re.escape("**") + "[" + CJK_CLASS + "]")

class PageIndex(HTMLParser):
    """Collects every id in the page, the ids of h2-h4 headings, and the quiz block's questions and text."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ids: set[str] = set()
        self.heading_ids: set[str] = set()
        self.quiz_found = False
        self.quiz_questions = 0
        self._depth = 0
        self._skip = 0
        self._text: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
            if tag in ("h2", "h3", "h4"):
                self.heading_ids.add(a["id"])
        if tag == "section" and "data-quiz" in a and not self._depth:
            self.quiz_found = True
            self._depth = 1
            return
        if not self._depth:
            return
        if tag not in VOID_TAGS:
            self._depth += 1
        if tag in SKIP_TAGS:
            self._skip += 1
        if "data-quiz-q" in a:
            self.quiz_questions += 1

    def handle_endtag(self, tag):
        if not self._depth or tag in VOID_TAGS:
            return
        if tag in SKIP_TAGS and self._skip:
            self._skip -= 1
        self._depth -= 1

    def handle_data(self, data):
        if self._depth and not self._skip:
            self._text.append(data)

    @property
    def quiz_text(self) -> str:
        return "".join(self._text)

BOLD = "**"
MATH_OPEN, MATH_CLOSE = "\\(", "\\)"


def check_text(where: str, text: str, errors: list[str]) -> None:
    if SINGLE_DOLLAR_RE.search(text):
        errors.append(f"{where}: lone dollar sign found; use \\( ... \\) for inline math (currency like {DOLLAR}50 is fine): {text[:80]!r}")
    if text.count(BOLD) % 2:
        errors.append(f"{where}: unclosed bold marker: {text[:80]!r}")
    if BAD_CJK_BOLD_RE.search(text):
        errors.append(f"{where}: bold closes right after full-width punctuation and before CJK text, so it will not render")
    if text.count(MATH_OPEN) != text.count(MATH_CLOSE):
        errors.append(f"{where}: unbalanced \\( ... \\) inline math")


def bilingual(where: str, value, errors: list[str]) -> dict | None:
    if not isinstance(value, dict):
        errors.append(f"{where}: must be an object with 'zh-tw' and 'en'")
        return None
    for lang in LANGS:
        v = value.get(lang)
        if not isinstance(v, str) or not v.strip():
            errors.append(f"{where}.{lang}: missing or empty")
    extra = set(value) - set(LANGS)
    if extra:
        errors.append(f"{where}: unexpected language keys {sorted(extra)}")
    return value

def check_options(w: str, qtype, opts, errors: list[str]) -> int:
    """Validate the options block and return the option count."""
    if opts is None and qtype == "tf":
        return 2  # the template falls back to the localized True / False labels
    if not isinstance(opts, dict):
        errors.append(f"{w}.options: must be an object with 'zh-tw' and 'en' lists")
        return 0
    lens = set()
    for lang in LANGS:
        lst = opts.get(lang)
        if not isinstance(lst, list) or not lst:
            errors.append(f"{w}.options.{lang}: missing or empty list")
            continue
        lens.add(len(lst))
        for j, o in enumerate(lst):
            if not isinstance(o, str) or not o.strip():
                errors.append(f"{w}.options.{lang}[{j}]: empty option")
            else:
                check_text(f"{w}.options.{lang}[{j}]", o, errors)
        if len({x.strip() for x in lst if isinstance(x, str)}) != len(lst):
            errors.append(f"{w}.options.{lang}: duplicate options")
    if len(lens) > 1:
        errors.append(f"{w}.options: zh-tw and en have different option counts {sorted(lens)}")
        return 0
    n = lens.pop() if lens else 0
    if qtype == "mc" and not 3 <= n <= 5:
        errors.append(f"{w}.options: 'mc' needs 3-5 options, found {n}")
    if qtype == "tf" and n != 2:
        errors.append(f"{w}.options: 'tf' needs exactly 2 options, found {n}")
    return n

def validate_schema(post: str, data, errors: list[str]) -> list[dict]:
    if not isinstance(data, dict):
        errors.append(f"{post}: quiz.json must be a JSON object")
        return []
    if data.get("version") != 1:
        errors.append(f"{post}: 'version' must be 1")
    extra = set(data) - {"version", "questions"}
    if extra:
        errors.append(f"{post}: unexpected top-level keys {sorted(extra)}")
    qs = data.get("questions")
    if not isinstance(qs, list):
        errors.append(f"{post}: 'questions' must be a list")
        return []
    if not MIN_QUESTIONS <= len(qs) <= MAX_QUESTIONS:
        errors.append(f"{post}: needs {MIN_QUESTIONS}-{MAX_QUESTIONS} questions, found {len(qs)}")

    seen: set[str] = set()
    allowed = {"id", "type", "sectionAnchor", "question", "options", "answer", "explanation"}
    for i, q in enumerate(qs, 1):
        w = f"{post} Q{i}"
        if not isinstance(q, dict):
            errors.append(f"{w}: must be an object")
            continue
        extra = set(q) - allowed
        if extra:
            errors.append(f"{w}: unexpected keys {sorted(extra)}")
        qid = q.get("id")
        if not isinstance(qid, str) or not ID_RE.match(qid):
            errors.append(f"{w}: 'id' must be lowercase kebab-case (got {qid!r})")
        elif qid in seen:
            errors.append(f"{w}: duplicate id {qid!r}")
        else:
            seen.add(qid)
            w = f"{post} Q{i} ({qid})"
        qtype = q.get("type")
        if qtype not in ("mc", "tf"):
            errors.append(f"{w}: 'type' must be 'mc' or 'tf' (got {qtype!r})")

        for field in ("sectionAnchor", "question", "explanation"):
            v = bilingual(f"{w}.{field}", q.get(field), errors)
            if not v:
                continue
            for lang in LANGS:
                s = v.get(lang)
                if not isinstance(s, str):
                    continue
                if field == "sectionAnchor":
                    if s.startswith("#") or any(c.isspace() for c in s):
                        errors.append(f"{w}.sectionAnchor.{lang}: give the bare heading id (no '#', no spaces): {s!r}")
                else:
                    check_text(f"{w}.{field}.{lang}", s, errors)

        n_opts = check_options(w, qtype, q.get("options"), errors)
        ans = q.get("answer")
        if not isinstance(ans, int) or isinstance(ans, bool) or not 0 <= ans < max(n_opts, 1):
            errors.append(f"{w}: 'answer' must be an integer index in 0..{max(n_opts, 1) - 1} (got {ans!r})")
    return [q for q in qs if isinstance(q, dict)]

def built_html(pub: Path, post: str, lang: str) -> Path:
    return (pub / post / "index.html") if lang == "zh-tw" else (pub / "en" / post / "index.html")


def validate_built(post: str, qs: list[dict], pub: Path, errors: list[str]) -> None:
    for lang in LANGS:
        p = built_html(pub, post, lang)
        if not p.exists():
            errors.append(f"{post} [{lang}]: built page not found at {p} (run scripts/hugo.sh -d {pub} first)")
            continue
        idx = PageIndex()
        idx.feed(p.read_text(encoding="utf-8"))
        if not idx.quiz_found:
            errors.append(f"{post} [{lang}]: quiz block (section[data-quiz]) missing from the built page")
        elif idx.quiz_questions != len(qs):
            errors.append(f"{post} [{lang}]: built quiz shows {idx.quiz_questions} questions, quiz.json has {len(qs)}")
        pos = idx.quiz_text.find(BOLD)
        if pos >= 0:
            errors.append(f"{post} [{lang}]: literal bold markers in the rendered quiz: {idx.quiz_text[max(0, pos - 20):pos + 20]!r}")
        for i, q in enumerate(qs, 1):
            anchor = (q.get("sectionAnchor") or {}).get(lang)
            if not isinstance(anchor, str) or not anchor:
                continue
            if anchor not in idx.ids:
                near = sorted(h for h in idx.heading_ids if h.startswith(anchor[:6]))[:3]
                hint = f" (similar heading ids: {near})" if near else ""
                errors.append(f"{post} Q{i} [{lang}]: sectionAnchor #{anchor} does not exist in {p}{hint}")
            elif anchor not in idx.heading_ids:
                errors.append(f"{post} Q{i} [{lang}]: #{anchor} exists but is not an h2-h4 heading")

def main() -> int:
    ap = argparse.ArgumentParser(description="Validate bilingual quiz.json files (schema + rendered anchors).")
    ap.add_argument("--post", action="append", default=[], help="<section>/<slug>; repeatable")
    ap.add_argument("--all", action="store_true", help="check every content/posts/*/*/quiz.json")
    ap.add_argument("--public", help="built site dir (e.g. public) to verify anchors and rendering")
    args = ap.parse_args()

    if not POSTS_DIR.is_dir():
        print(f"Run from the repo root ({POSTS_DIR} not found).", file=sys.stderr)
        return 2
    posts = [p.strip("/") for p in args.post]
    if args.all:
        posts += sorted(f.parent.relative_to(POSTS_DIR).as_posix() for f in POSTS_DIR.glob("*/*/quiz.json"))
    posts = list(dict.fromkeys(posts))
    if not posts:
        print("Nothing to check: pass --post <section>/<slug> or --all.", file=sys.stderr)
        return 2

    pub = Path(args.public) if args.public else None
    if pub and not pub.is_dir():
        print(f"--public {pub} is not a directory (build first: bash scripts/hugo.sh --gc --minify -d {pub}).", file=sys.stderr)
        return 2

    total_errors = 0
    for post in posts:
        errors: list[str] = []
        bundle = POSTS_DIR / post
        f = bundle / "quiz.json"
        for lang in LANGS:
            if not (bundle / f"index.{lang}.md").exists():
                errors.append(f"{post}: missing index.{lang}.md (quizzes must be bilingual)")
        qs: list[dict] = []
        if not f.exists():
            errors.append(f"{post}: {f} not found")
        else:
            try:
                data = json.loads(f.read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                errors.append(f"{post}: invalid JSON: {e}")
            else:
                qs = validate_schema(post, data, errors)
        if pub and qs:
            validate_built(post, qs, pub, errors)
        if errors:
            total_errors += len(errors)
            for e in errors:
                print(f"FAIL: {e}", file=sys.stderr)
        else:
            scope = "schema + anchors (zh-tw + en)" if pub else "schema"
            print(f"OK: {post}: {len(qs)} questions, {scope}")

    if total_errors:
        print(f"\n{total_errors} problem(s) in {len(posts)} quiz file(s).", file=sys.stderr)
        return 1
    print(f"\nAll {len(posts)} quiz file(s) valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
