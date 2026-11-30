#!/usr/bin/env python3
"""Audit internal link graph across content/posts/ and data/clusters.yaml (stdlib only).

Reports per-post inbound/outbound contextual link counts, cluster membership, and orphan pages
(0 contextual inbound links AND not in any cluster).

Usage:
  python3 .agents/skills/seo/scripts/link_graph.py [--json] [--top N]
"""
import argparse
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
POSTS_DIR = ROOT / "content" / "posts"
CLUSTERS_FILE = ROOT / "data" / "clusters.yaml"

LINK_RE = re.compile(r"\]\((\.\.?/[^)\s#]+)\)")


def parse_clusters(path: Path):
    """Minimal YAML parser for data/clusters.yaml (stdlib only, no PyYAML needed)."""
    clusters = []
    cur = None
    if not path.exists():
        return clusters
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("- id:"):
            cur = {"id": line.split(":", 1)[1].strip(), "posts": []}
            clusters.append(cur)
        elif cur is not None and line.startswith("- "):
            cur["posts"].append(line[2:].strip().strip('"').strip("'"))
    return clusters


def resolve_target(section: str, raw_link: str):
    """Resolve ../slug/ or ../../section/slug/ to `<section>/<slug>`."""
    cleaned = raw_link.rstrip("/")
    parts = cleaned.split("/")
    if len(parts) == 2 and parts[0] == "..":
        return f"{section}/{parts[1]}"
    if len(parts) == 3 and parts[0] == ".." and parts[1] == "..":
        return f"{parts[2]}/{parts[3]}" if len(parts) > 3 else None
    if len(parts) == 4 and parts[0] == ".." and parts[1] == "..":
        return f"{parts[2]}/{parts[3]}"
    return None


def build_graph():
    posts = sorted(
        f"{p.parent.name}/{p.name}"
        for sec in POSTS_DIR.iterdir()
        if sec.is_dir()
        for p in sec.iterdir()
        if p.is_dir() and ((p / "index.en.md").exists() or (p / "index.zh-tw.md").exists())
    )
    post_set = set(posts)
    outbound = defaultdict(set)
    inbound = defaultdict(set)

    for key in posts:
        sec, slug = key.split("/", 1)
        pdir = POSTS_DIR / sec / slug
        for fname in ("index.en.md", "index.zh-tw.md"):
            fp = pdir / fname
            if not fp.exists():
                continue
            text = fp.read_text(encoding="utf-8", errors="ignore")
            for m in LINK_RE.finditer(text):
                tgt = resolve_target(sec, m.group(1))
                if tgt and tgt in post_set and tgt != key:
                    outbound[key].add(tgt)
                    inbound[tgt].add(key)

    clusters = parse_clusters(CLUSTERS_FILE)
    cluster_of = defaultdict(list)
    cluster_inbound = defaultdict(set)
    missing_cluster_posts = []
    for c in clusters:
        valid = []
        for p in c["posts"]:
            if p in post_set:
                valid.append(p)
                cluster_of[p].append(c["id"])
            else:
                missing_cluster_posts.append((c["id"], p))
        for p in valid:
            for other in valid:
                if other != p:
                    cluster_inbound[p].add(other)

    return {
        "posts": posts,
        "outbound": {k: sorted(outbound[k]) for k in posts},
        "inbound": {k: sorted(inbound[k]) for k in posts},
        "clusters": clusters,
        "cluster_of": {k: cluster_of[k] for k in posts},
        "cluster_inbound": {k: sorted(cluster_inbound[k]) for k in posts},
        "missing_cluster_posts": missing_cluster_posts,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--json", action="store_true", help="output machine-readable JSON")
    ap.add_argument("--top", type=int, default=15, help="number of top linked / orphan pages to print")
    args = ap.parse_args()

    g = build_graph()
    posts = g["posts"]
    true_orphans = [
        p for p in posts
        if not g["inbound"][p] and not g["cluster_inbound"][p]
    ]
    contextual_orphans = [p for p in posts if not g["inbound"][p]]

    if args.json:
        print(json.dumps({
            "total_posts": len(posts),
            "clusters": len(g["clusters"]),
            "clustered_posts": sum(1 for p in posts if g["cluster_of"][p]),
            "contextual_orphans": len(contextual_orphans),
            "true_orphans": len(true_orphans),
            "missing_cluster_posts": g["missing_cluster_posts"],
            "true_orphan_list": true_orphans,
        }, ensure_ascii=False, indent=2))
        return

    print(f"Total posts: {len(posts)} | Clusters: {len(g['clusters'])} ({sum(1 for p in posts if g['cluster_of'][p])} posts clustered)")
    print(f"Contextual-only orphans (0 inline inbound links): {len(contextual_orphans)}")
    print(f"True orphans (0 inline AND 0 cluster inbound links): {len(true_orphans)}")
    if g["missing_cluster_posts"]:
        print("WARNING: clusters.yaml references non-existent posts:")
        for cid, p in g["missing_cluster_posts"]:
            print(f"  - [{cid}] {p}")

    top_in = sorted(posts, key=lambda p: len(g["inbound"][p]), reverse=True)[:args.top]
    print(f"\nTop {args.top} posts by inline inbound links:")
    for p in top_in:
        print(f"  {len(g['inbound'][p]):2d} in | {len(g['outbound'][p]):2d} out | {p}")

    if true_orphans:
        print(f"\nSample true orphans (first {min(args.top, len(true_orphans))} of {len(true_orphans)}):")
        for p in true_orphans[:args.top]:
            print(f"  - {p}")


if __name__ == "__main__":
    main()
