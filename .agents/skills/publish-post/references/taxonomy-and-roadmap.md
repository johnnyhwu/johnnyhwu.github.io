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

Tags drive the `/tags/` knowledge graph (`layouts/tags/taxonomy.html` + `assets/js/tag-graph.js`): each tag is a
node, tags used on the same post are linked, and `data/tag_groups.yaml` colours them by topic group.

- **Identical in both languages**: `index.zh-tw.md` and `index.en.md` carry the same `tags` list, in English, same
  spelling and case (the tag is the node name; a mismatch splits one topic into two nodes).
- **Never empty**: every published post has at least one tag. 1–5 tags per post (2–4 is typical), most specific first.
- **Reuse the core vocabulary first** (below). Do not create a near-synonym of an existing tag: e.g. no `LLM Agent(s)`
  (use `Single-Agent` / `Multi-Agent`), no `Neural Network` (use `Deep Learning`), no `Python` (use `Python Tip`),
  no `RAG` (use `Retrieval-Augmented Generation`).
- **Distinctive proper-noun tags are welcome** when they are the real subject of the post (a benchmark, library,
  tool or method family: `SWE-bench`, `ONNX`, `OpenHands`, `Token Cost`, `Model Merging`, `Coding Agent`). A
  1-post tag is hidden from the default graph view but always searchable, and becomes a core node once a second
  post uses it. Never delete these in clean-ups.
- **Topic groups (`data/tag_groups.yaml`)**: a tag not listed there automatically gets the soft neutral colour, so a
  new one-off tag needs no YAML change. Add it to one of the 6 groups when it becomes recurring (>= 2 posts) or
  clearly belongs to one; never list a tag in two groups.

### Core tag vocabulary (by topic group)

| Group (`id`) | Core tags |
|---|---|
| Agent & Orchestration (`agent`) | `Single-Agent`, `Multi-Agent`, `Deep Research`, `Agent Harness`, `Agent Orchestration`, `Coding Agent`, `Compound AI Systems`, `Model Routing`, `Recursive Self-Improvement`, `Skill Handbook`, `Open World`, `OpenHands` |
| Memory & Context (`memory`) | `Agent Memory`, `Prompting`, `Prompt Caching` |
| RAG & Retrieval (`rag`) | `Retrieval-Augmented Generation`, `Tabular Data`, `Text-to-SQL`, `Domain Adaptation` |
| LLM Training & Inference (`llm`) | `Large Language Model`, `Fine-Tuning`, `Inference Optimization`, `Test-Time Scaling`, `Mixture of Experts`, `LLM Alignment`, `Pre-Training`, `Synthetic Data Generation`, `Model Merging`, `Token Cost`, `Generation Diversity` |
| Multimodal & Evaluation (`eval`) | `Vision Language Model`, `Evaluation`, `Benchmark`, `LLM-as-a-Judge`, `Uncertainty Estimation`, `SWE-bench` |
| Foundations & Engineering (`foundations`) | `Machine Learning`, `Deep Learning`, `Probability`, `Linear Algebra`, `Regularization`, `PyTorch`, `Python Tip`, `Parallel Programming`, `Computer Architecture`, `Operating System`, `Developer Tools`, `AWS` |
| Neutral (not listed) | Web / deployment proper nouns such as `WordPress`, `Nginx`, `SSL`, `Heroku`, `Django`, `LINE`, `Chatbot`, `Namecheap`, `macOS`, `Terminal`, `Zsh`, `ONNX` |

`Large Language Model` is on half the site; add it only when the post is about LLMs themselves or LLM-based systems,
and still add the more specific tags (the graph caps every node at its 3 strongest links, so a generic tag alone
tells the reader little).

## 3. `data/roadmaps.yaml` vs `data/clusters.yaml`

| File | Job | Every post? |
|---|---|---|
| `data/clusters.yaml` | SEO internal links (`layouts/_partials/related.html`, `.agents/skills/seo/scripts/link_graph.py`) and the quiz "next" fallback | Yes, register every post in at least one cluster |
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
