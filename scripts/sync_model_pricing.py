#!/usr/bin/env python3
"""Compare the AI assistant's credit price table with OpenRouter's public model list (stdlib only).

cloudflare-worker/src/pricing.js holds MODEL_PRICING: USD per 1M tokens for every model the Worker may route to.
Credits are charged at that paid-equivalent market rate (1 credit = 0.0001 USD) even when a route is a free
tier, so the weekly budget stays meaningful. This script reads the table, fetches
https://openrouter.ai/api/v1/models (public, no key), matches models by the same normalised id the Worker uses
(provider prefix and ":free" dropped, lower-case), and prints where the table differs from the market price.

It never edits pricing.js: review the report and change the table by hand in the same PR.

Usage:
  python3 scripts/sync_model_pricing.py                 # report (default --diff)
  python3 scripts/sync_model_pricing.py --tolerance 0.15  # flag only > 15% differences
  python3 scripts/sync_model_pricing.py --json out.json   # machine-readable report
  python3 scripts/sync_model_pricing.py --models-file models.json  # offline: a saved /api/v1/models response
Exit code: 0 when every known model is within tolerance, 1 when some differ (or are missing upstream), 2 on error.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRICING_JS = ROOT / "cloudflare-worker" / "src" / "pricing.js"
OPENROUTER_MODELS = "https://openrouter.ai/api/v1/models"
SKIP_KEYS = {"default", "fake-agent-1"}

ROW_RE = re.compile(r"""^\s*['"]?([A-Za-z0-9._-]+)['"]?\s*:\s*\{\s*input:\s*([0-9.]+)\s*,\s*output:\s*([0-9.]+)\s*\}""")


def normalise(model_id: str) -> str:
    """Same rule as normaliseModelId() in pricing.js."""
    mid = (model_id or "").strip().lower()
    mid = re.sub(r":(free|beta|extended|thinking)$", "", mid)
    return mid.split("/")[-1]


def read_table(path: Path = PRICING_JS) -> dict[str, dict[str, float]]:
    text = path.read_text(encoding="utf-8")
    start = text.index("export const MODEL_PRICING")
    end = text.index("};", start)
    table = {}
    for line in text[start:end].splitlines():
        m = ROW_RE.match(line)
        if m:
            table[m.group(1)] = {"input": float(m.group(2)), "output": float(m.group(3))}
    if not table:
        raise SystemExit(f"could not parse MODEL_PRICING in {path}")
    return table


def fetch_models(models_file: str | None) -> list[dict]:
    if models_file:
        data = json.loads(Path(models_file).read_text(encoding="utf-8"))
    else:
        req = urllib.request.Request(OPENROUTER_MODELS, headers={"User-Agent": "dso-pricing-sync/1.0", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310 (fixed https URL)
            data = json.loads(res.read().decode("utf-8"))
    return data.get("data", data if isinstance(data, list) else [])


def market_prices(models: list[dict]) -> dict[str, dict]:
    """Normalised id -> cheapest paid (non-zero) price per 1M tokens across providers / variants."""
    out: dict[str, dict] = {}
    for m in models:
        pricing = m.get("pricing") or {}
        try:
            inp = float(pricing.get("prompt", 0)) * 1_000_000
            outp = float(pricing.get("completion", 0)) * 1_000_000
        except (TypeError, ValueError):
            continue
        if inp <= 0 and outp <= 0:
            continue  # ":free" variants carry no market price
        key = normalise(m.get("id", ""))
        cur = out.get(key)
        if cur is None or inp + outp < cur["input"] + cur["output"]:
            out[key] = {"input": round(inp, 4), "output": round(outp, 4), "id": m.get("id")}
    return out


def compare(table: dict, market: dict, tolerance: float) -> list[dict]:
    rows = []
    for key, price in sorted(table.items()):
        if key in SKIP_KEYS:
            continue
        mk = market.get(key)
        if mk is None:
            rows.append({"model": key, "status": "missing", "table": price})
            continue
        def off(a: float, b: float) -> float:
            return abs(a - b) / b if b else (0.0 if a == b else 1.0)
        worst = max(off(price["input"], mk["input"]), off(price["output"], mk["output"]))
        rows.append({
            "model": key,
            "status": "ok" if worst <= tolerance else "differs",
            "table": price,
            "market": {"input": mk["input"], "output": mk["output"]},
            "openrouter_id": mk["id"],
            "max_relative_diff": round(worst, 4),
        })
    return rows


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--diff", action="store_true", help="print the comparison (default)")
    ap.add_argument("--tolerance", type=float, default=0.10, help="relative difference treated as equal (default 0.10)")
    ap.add_argument("--json", metavar="PATH", help="also write the report as JSON")
    ap.add_argument("--models-file", metavar="PATH", help="read a saved OpenRouter /api/v1/models response instead of fetching")
    args = ap.parse_args()

    table = read_table()
    try:
        market = market_prices(fetch_models(args.models_file))
    except Exception as e:  # network / JSON errors
        print(f"error: could not load the OpenRouter model list: {e}", file=sys.stderr)
        return 2
    rows = compare(table, market, args.tolerance)

    print(f"MODEL_PRICING ({PRICING_JS.relative_to(ROOT)}) vs OpenRouter, USD per 1M tokens, tolerance {args.tolerance:.0%}")
    print(f"{'model':<26} {'table in/out':>16} {'market in/out':>16}  status")
    for r in rows:
        t = f"{r['table']['input']:.3f}/{r['table']['output']:.3f}"
        mk = f"{r['market']['input']:.3f}/{r['market']['output']:.3f}" if "market" in r else "-"
        print(f"{r['model']:<26} {t:>16} {mk:>16}  {r['status']}{'  (' + r['openrouter_id'] + ')' if r.get('openrouter_id') else ''}")
    bad = [r for r in rows if r["status"] != "ok"]
    print(f"\n{len(rows) - len(bad)}/{len(rows)} models within tolerance" + (f"; review: {', '.join(r['model'] for r in bad)}" if bad else ""))
    if args.json:
        Path(args.json).write_text(json.dumps({"tolerance": args.tolerance, "rows": rows}, ensure_ascii=False, indent=2), encoding="utf-8")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
