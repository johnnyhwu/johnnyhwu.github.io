#!/usr/bin/env python3
"""Checks the build-time math rendering (Hugo transform.ToMath, layouts/_markup/render-passthrough.html) of a built site.

Usage: python3 scripts/check_math.py <public dir>

  1. No raw TeX delimiter (\\( \\), \\[ \\], $$) left in the text of any page (code, scripts and TeX annotations excluded).
  2. No KaTeX render error, and no page loads katex.min.js / auto-render (only the AI assistant loads it, on demand).
  3. Every page with a formula loads katex.min.css; every font that CSS names exists in the build.
  4. static/lib/katex is the KaTeX version embedded in the Hugo version CI builds with (class names must match).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

# HUGO_VERSION (.github/workflows/hugo.yaml) -> KaTeX embedded in that release (internal/warpc). After a Hugo upgrade,
# find the new version (strings of the binary, or Hugo's package-lock.json), refresh static/lib/katex and add it here.
KATEX_IN_HUGO = {"0.164.0": "0.16.22"}

SKIPPED = re.compile(r"<(script|style|pre|code|annotation|textarea)\b[^>]*>.*?</\1>", re.S | re.I)
DELIMITER = re.compile(r"\\\(|\\\)|\\\[|\\\]|\$\$")
LOADS_KATEX_JS = re.compile(r"<script[^>]*\bsrc=[\"']?[^\s\"'>]*(?:katex(?:\.min)?\.js|auto-render)", re.I)


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    root = Path(sys.argv[1])
    errors: list[str] = []
    pages = math_pages = formulas = 0

    for page in sorted(root.rglob("*.html")):
        html = page.read_text(encoding="utf-8")
        rel = page.relative_to(root)
        pages += 1
        count = len(re.findall(r'<span class="?katex"?>', html))
        if count:
            math_pages += 1
            formulas += count
            if "/lib/katex/katex.min.css" not in html:
                errors.append(f"{rel}: has formulas but does not load katex.min.css")
        if "katex-error" in html:
            errors.append(f"{rel}: KaTeX render error")
        if LOADS_KATEX_JS.search(html):
            errors.append(f"{rel}: loads the KaTeX JavaScript")
        text = re.sub(r"<[^>]+>", "", SKIPPED.sub("", html))
        left = DELIMITER.search(text)
        if left:
            errors.append(f"{rel}: raw TeX left on the page: {text[max(0, left.start() - 20):left.end() + 40]!r}")
    if not formulas:
        errors.append(f"no rendered formula found under {root} (wrong directory, or the render hook is gone)")

    lib = root / "lib/katex"
    css = (lib / "katex.min.css").read_text(encoding="utf-8")
    fonts = set(re.findall(r"url\(([^)]+)\)", css))
    errors += [f"lib/katex/{f}: font named in katex.min.css is missing" for f in sorted(fonts) if not (lib / f).is_file()]

    workflow = Path(__file__).resolve().parent.parent / ".github/workflows/hugo.yaml"
    hugo = re.search(r"HUGO_VERSION:\s*([\d.]+)", workflow.read_text(encoding="utf-8")).group(1)
    shipped = re.search(r'version:"([\d.]+)"', (lib / "katex.min.js").read_text(encoding="utf-8"))
    want, got = KATEX_IN_HUGO.get(hugo), shipped.group(1) if shipped else None
    if want != got:
        errors.append(f"static/lib/katex is {got}, Hugo {hugo} embeds {want or 'an unknown version'} (see KATEX_IN_HUGO)")

    if errors:
        for e in errors[:40]:
            print(f"FAIL: {e}", file=sys.stderr)
        print(f"FAIL: {len(errors)} math problem(s)", file=sys.stderr)
        return 1
    print(f"OK: {formulas} formulas on {math_pages} of {pages} pages are pre-rendered (KaTeX {got}, {len(fonts)} fonts)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
