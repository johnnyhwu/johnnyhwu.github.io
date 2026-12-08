# Taxonomy & Learning Roadmap (`difficulty`, tags, `data/roadmaps.yaml`)

Referenced from `publish-post/SKILL.md` steps 5 and 7. Validator: `scripts/validate_roadmaps.py`.

## 1. `difficulty` (required, integer 1–5, same value in `index.zh-tw.md` and `index.en.md`)

Rate what a reader needs to bring, not how long the post is.

| Lv | Meaning | Typical posts |
|---|---|---|
| 1 | Entry level: no prerequisites, intuition-first tour | Python basics, "what is machine learning", first neural-network vocabulary, tool setup |
| 2 | Concept step-up: needs basic LLM / programming ideas; architecture or method overviews | ML five-step series, gradient descent, Claude Code / context-engineering explainers, survey-style papers |
| 3 | Single-paper walkthrough or engineering practice with a clear structure | most `paper-intro` posts on one method (Mem0, TableRAG, Plan-and-Act), backprop, race conditions |
| 4 | Advanced paper or system design: several cooperating modules, algorithm and experiment breakdowns | MIRIX, SkillOpt, DPO, MoE upcycling, vLLM agentic serving |
| 5 | Frontier deep dive: dense theory / algorithms, or a cross-paper synthesis of deep material | MCMC power sampling, HARNESS², RecursiveMAS |

- When torn between two levels, pick the one a reader who just finished the previous level of the same track would find comfortable.
- `/roadmap/` sorts each track by `difficulty` (ascending), then by publish date (oldest first), so the value directly
  decides a post's stop number in the hero "learning track" pill. Changing it on an old post re-orders its track.
- Drafts are skipped by the validator, but give them a value anyway so publishing them stays a one-line change.

## 2. Tags (`tags:` front matter)

- Reuse existing tags first (`/tags/` lists them); 2–5 tags per post, most specific first.
- Do not create a near-synonym of an existing tag (e.g. a new `LLM Agents` next to `Single-Agent` / `Multi-Agent`).
- A distinctive one-off term (benchmark, library, method family such as `SWE-bench`, `ONNX`) is fine when it is the
  real subject of the post; it can grow into a shared tag later.
- Phase B of the roadmap plan will publish the consolidated core-tag vocabulary and topic groups here; until then,
  follow the rules above and do not mass-rename existing tags from a publishing PR.

## 3. `data/roadmaps.yaml` vs `data/clusters.yaml`

| File | Job | Every post? |
|---|---|---|
| `data/clusters.yaml` | SEO internal links (`layouts/_partials/related.html`, `seo/scripts/link_graph.py`) and the quiz "next" fallback | Yes, register every post in at least one cluster |
| `data/roadmaps.yaml` | Curated learning tracks: `/roadmap/`, the hero track pill, the quiz "next stop" | No, only posts that belong to a coherent track |

### Decision tree for a new post (step 7)

1. **Fits an existing track's stated goal (`desc_zh` / `desc_en`) and the track has fewer than 10 posts?**
   Add `<section>/<slug>` under that track's `posts:` (list order does not matter; sorting is automatic).
2. **Fits a track that already has 10 posts?** Only swap it in if it teaches the track's goal better than the weakest
   current post (then drop that one); otherwise leave it in clusters only.
3. **No track fits, but there are now 5+ published posts on the same theme that do not sit on any track?**
   Propose a new track in the PR description (id, group, bilingual title + one-sentence "what the reader walks away
   with"); add it only after the user agrees.
4. **Standalone note, tool tip, news item or one-off deep dive?** Leave it out of roadmaps. The `/roadmap/` closing
   banner sends readers to all posts and the topic graph for these.

### Track entry shape

```yaml
- id: agent-context-memory          # kebab-case, unique; also the anchor /roadmap/#<id>
  group: frontier                    # frontier (AI Agent & LLM frontier) | fundamentals (AI & programming basics)
  title_zh: "AI Agent 記憶與 Context 工程"
  title_en: "AI Agent Memory & Context Engineering"
  desc_zh: "一句話：讀完這條路線能帶走什麼"
  desc_en: "One sentence: what the reader walks away with"
  posts:                             # 5-10 posts, <section>/<slug>, published (not draft)
    - ai-concept/context-engineering
```

Keep a post on one track; overlaps are allowed but reported as a note by the validator.

## 4. Check

```bash
python3 scripts/validate_roadmaps.py --public public
```

It checks every track (unique id, valid group, bilingual title/desc, 5–10 existing non-draft posts), that every
published post has the same integer `difficulty` 1–5 in both languages, and, with `--public`, that `/roadmap/` and
`/en/roadmap/` render each track with `id="<track-id>"` in (difficulty, date) order and that every track post shows
the hero track pill.
