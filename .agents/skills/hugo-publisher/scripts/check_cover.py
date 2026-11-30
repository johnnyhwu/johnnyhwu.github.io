#!/usr/bin/env python3
"""Mechanical checks for a generated cover (featured-image.md):
  - exact dimensions: 1800x945
  - 60px margins on 1200x630 logical canvas (90px at 1800x945) and y <= 570 bottom limit
  - file weight warning (> 250 KB) to protect mobile LCP
  - optional 300px-wide thumbnail export (`--thumb`) for the 2-second feed squint test
  - optional WebP export (`--webp`) for lightweight publishing

Needs Pillow + numpy (`uv run python`). Does not judge design: look at the preview and 300px thumbnail for that.
Usage:
  uv run python .agents/skills/hugo-publisher/scripts/check_cover.py <featured-image.png> [--thumb thumb.jpg] [--webp out.webp]
"""
import argparse
import sys
from pathlib import Path
import numpy as np
from PIL import Image


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cover", help="path to generated cover image (PNG or WebP)")
    ap.add_argument("--thumb", help="optional path to write a 300px-wide JPEG thumbnail for the squint test")
    ap.add_argument("--webp", help="optional path to write an optimized WebP copy (quality 85)")
    ap.add_argument("--max-kb", type=int, default=250, help="warn when file exceeds this size in KB (default: 250)")
    args = ap.parse_args()

    cover_path = Path(args.cover)
    im = Image.open(cover_path).convert("RGB")
    a = np.asarray(im).astype(int)
    ok = True
    if im.size != (1800, 945):
        print(f"FAIL size {im.size}, expected (1800, 945)")
        ok = False

    vals, counts = np.unique(a.reshape(-1, 3), axis=0, return_counts=True)
    bg = vals[counts.argmax()]                      # most common colour = ground
    ys, xs = np.where(np.abs(a - bg).sum(2) > 60)   # ignores faint texture such as ruled lines
    if xs.size == 0 or ys.size == 0:
        print("FAIL image appears completely blank")
        ok = False
    else:
        k = im.size[0] / 1200
        l, r, t, b = xs.min() / k, xs.max() / k, ys.min() / k, ys.max() / k
        print(f"content box (logical px of 1200x630): x {l:.0f}-{r:.0f}, y {t:.0f}-{b:.0f}")
        for name, bad in (("left", l < 60), ("right", r > 1140), ("top", t < 60), ("bottom", b > 570)):
            if bad:
                print(f"FAIL content crosses the {name} limit")
                ok = False

    size_kb = cover_path.stat().st_size / 1024
    print(f"file size: {size_kb:.1f} KB")
    if size_kb > args.max_kb:
        print(f"WARN file size {size_kb:.1f} KB exceeds {args.max_kb} KB (consider WebP or simpler flat fills for mobile LCP)")

    if args.thumb:
        thumb_path = Path(args.thumb)
        thumb_path.parent.mkdir(parents=True, exist_ok=True)
        thumb = im.resize((300, 158), Image.Resampling.LANCZOS)
        thumb.save(thumb_path, format="JPEG", quality=88)
        print(f"wrote 300px squint-test thumbnail: {thumb_path}")

    if args.webp:
        webp_path = Path(args.webp)
        webp_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(webp_path, format="WEBP", quality=85, method=6)
        w_kb = webp_path.stat().st_size / 1024
        print(f"wrote WebP copy: {webp_path} ({w_kb:.1f} KB)")

    print("OK" if ok else "see FAIL lines")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
