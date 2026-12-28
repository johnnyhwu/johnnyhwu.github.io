# SEO action plan

Source: `reports/2026-10-23-gsc-baseline.md`. Update statuses in place; record each change in `log.md`.

Status: `todo` / `doing` / `done` / `dropped` (say why) / `decide` (needs the author's call).

## Baseline to beat (last 90 days to 2026-10-22)

Clicks 1,544 | impressions 178,168 | CTR 0.87% | position 10.3 | Taiwan clicks 1,023 | Taiwan CTR 2.67%.
Re-measure with the same windows (90 d vs the preceding 90 d) and note any new post counts, since
new posts alone move clicks.

Latest re-measure (2026-11-24, 90 days to 2026-11-21): clicks 1,853 | impressions 192,338 | CTR 0.96% |
Taiwan clicks 1,145 | Taiwan CTR 2.28% at position 6.3; 25 posts published in that window
(`reports/2026-11-24-monthly-baseline.md`).

Latest re-measure (2026-12-24, 90 days to 2026-12-21): clicks 1,910 | impressions 219,246 | CTR 0.87% | position 10.0 |
Taiwan clicks 1,085 | Taiwan CTR 1.84% at position 6.5 (query mix: `google colab` and `machine learning` added 5,213
zero-click impressions; 2.02% without them); 30 posts published in that window
(`reports/2026-12-24-monthly-and-followups.md`).

## Strategy in one line

About two thirds of clicks come from Taiwan at position 6. Protect and grow that. The US/English
market is 29% of impressions at position 12-23 and is a separate, slower decision (C1).

---

## Where the effort pays (my estimates, none measured yet)

Added 2026-10-26 after checking how large each item could be. The English title batch (A6) is worth
at most about +3-6% of clicks even if it works; clicks are concentrated (top 10 posts = 47%).

| Item | Size of the prize | Verdict |
|---|---|---|
| Per-post checks at publish time (`seo` skill) | Avoids self-inflicted losses (cut titles, ambiguous names, orphan pages); does not create demand | Standing process, see `followups.md` |
| A5 extend the DPO article | DPO is the biggest Taiwan query we hold; uplift unknown | Best single bet, needs the author's call |
| A6 English titles | +3-6% at best; measured at about +2% at most | Done 2026-12-25: small, not conclusive; bulk batch of the other ~90 dropped (`reports/2026-12-25-a6-56d-readout.md`) |
| B1 agent-memory hub | Unknown | Worth a look after A5 |
| B3 never-crawled posts | Small, ten posts | Monthly check only |
| A7, B4, B2, C2-C4 | Low | Candidates to drop; keep unless a readout says otherwise |
| C1 US/English market | Large but needs backlinks and authority GSC cannot show | Decision for the author |
| G1 concept pages, G2 link-backs, G3 monthly decisions | Unknown; G1 is the only item that adds pages where demand already exists | Added 2026-11-21 after the first month showed no lift (`reports/2026-11-21-process-reflection.md`) |

## A. Taiwan market (highest return)

### A1. Check hreflang and canonical output for the zh/en pairs. `done` (2026-10-23): no fix needed
- Result: all 393 sitemap URLs on the live site return 200; canonical is self-referencing; hreflang
  `zh-TW` / `en` / `x-default` present and reciprocal (only `/en/offline/` lacks it, harmless).
  Details: `reports/2026-10-23-a1-hreflang-check.md`.
- Correction to the earlier hypothesis: the zh-vs-en CTR gap in Taiwan is mostly different queries
  per version (English pages are 8% of Taiwan impressions, and 30% of those are one generic query),
  not Google picking the wrong version. Do not spend more time on language routing.

### A2. Low CTR at good rank for generic concept queries in Taiwan. `done` (2026-10-23): diagnosed, mostly not a copy problem
- Checked the live Taiwan results page for `dpo`, `dropout`, `計算機結構`, `computer architecture`.
  Details: `reports/2026-10-23-a2-serp-review.md`.
- Result: the low CTR is mostly SERP structure and intent, not our title/description. `dpo` has an
  AI Overview and a second meaning (Data Protection Officer); `computer architecture` has a video
  carousel and image pack above us; `計算機結構` is course-notes intent. Our snippets (title, date,
  sitelinks) look healthy. **Do not rewrite titles for these head queries.**
- The one concrete copy defect found is A6. The winnable targets are long-tail queries: A5, A7.

### A5. Extend the DPO article to cover what Google's related searches ask. `doing` (2026-12-06 Blog Refresher Batch 1: added DPO vs PPO vs GRPO table, TRL `DPOTrainer` example, FAQ; +21d read 2026-12-27, no verdict; final 2027-01-31)
- Evidence: we are #2 for `dpo` and `dpo 是什麼` with a short article (~3,800 characters, five sections;
  PPO mentioned once, GRPO and TRL never). Google's related searches: `dpo ppo 區別`, `grpo vs dpo`,
  `dpo 算法`, `dpo rlhf`, `dpo trainer`. Taiwan `dpo` demand is the largest of any query we hold
  (1,472 impressions in 90 days).
- Do: add sections on DPO vs PPO, DPO vs GRPO, the loss in plain words, and a short TRL training example.
  Keep it accurate to the paper; this is an article change, so it goes through the usual PR and the
  author decides whether it comes from the AI-Research pipeline or a direct edit.
- Measure: impressions and position for `dpo ppo`, `grpo vs dpo`, `dpo 算法` queries over 28-56 days.
- 2026-12-27 +21d (`reports/2026-12-27-refresher-batch1-21d-and-coding-agents.md`): zh 13 clicks / 819 impressions / 1.59% / 11.2 vs 13 / 1,050 /
  1.24% / 11.4 in the 19 days before; `dpo` + `ppo` and `grpo` queries 1 impression each. No verdict yet.

### A6 (includes A8). Shorten long English titles on well-ranked pages. `done` (2026-12-25 56-day readout: small, not conclusive; the other ~90 titles `dropped` as a batch)
- 2026-12-25 56-day readout (2026-10-30 to 2026-12-23, `reports/2026-12-25-a6-56d-readout.md`): en 59 clicks / 12,444 impressions /
  0.47% / position 12.9 vs 29 / 8,366 / 0.35% / 8.8. With `fastapi` cut at 2026-12-05 and `mem0` at 2026-12-20: 56 clicks, 0.48%;
  without both: 43 clicks, 0.28% to 0.63%. Mix CTR +0.21 points against +0.01 on 127 other en posts, but clicks per day stayed
  at about 1.0 and only `what-is-computer-architecture` and `claude-code` gained. Decision: no bulk batch for the other ~90
  titles (upper-bound gain about 36 clicks per 90 days, about 2%); shorten an over-52 en title only when the post is refreshed
  or meets the one-time title rule, front-loading a phrase people type. New posts keep the 52-character cap.
- 2026-12-21 first readout (28 days from 2026-10-30): en CTR 0.60% vs 0.35%, but only 34 clicks and position 10.2 vs 8.8, so
  no verdict; decide at the 2026-12-25 row (`reports/2026-12-21-followups-and-refresher.md`).
- One experiment, six pages: `what-is-computer-architecture` (#77) plus `mem0`, `fastapi-race-condition`,
  `claude-code`, `sparse-upcycling`, `mem-rl` (#79). Baseline and how to read the result:
  `reports/2026-10-23-title-batch-baseline.md`. English baseline is only 29 clicks in 28 days across the six,
  so judge the aggregate (CTR 0.35%) and use 56 days if needed.
- Done 2026-10-23: title is now `Computer Architecture vs Computer Organization` (46 chars), `lastmod` bumped,
  `verify_post.py` and a local Hugo build pass. Audit of all English titles and drafts for the next
  ones: `reports/2026-10-23-a6-en-title-audit.md`. Google truncates by pixel width at roughly
  47-62 chars; 52 or fewer is safe. 97 of 142 English titles are above 55.
- Original note follows.
- Evidence: shown truncated on Google as "Computer Architecture Explained: The Bridge ...".
- Do: front-load the distinguishing words, for example "Computer Architecture vs Computer Organization:
  What's the Difference?" (keep under about 60 characters). Expected lift is small, since video and image
  blocks sit above it; the benefit is mainly for the comparison query in A7.
- Check other English titles for the same truncation before changing only one. (Done: see A8.)

### A8. Shorten the next batch of long English titles on well-ranked pages. `done` (merged into A6; first batch of five in PR #79). The remaining ~90 titles: `dropped` 2026-12-25 as a batch (A6 readout: no measurable click gain); handled one by one in refreshes.
- Original note follows.
- Evidence: 94 of 135 English pages with impressions have titles above 55 chars and carry 65% of
  their impressions. Best candidates are where position is already good: `fastapi-race-condition` (7.8),
  `claude-code` (8.3), `pytorch-apple-silicon-m1-gpu` (7.3), `sparse-upcycling` (7.4), `mem-rl` (8.4).
- Do: apply the draft titles in the audit report to about five pages, one PR, then wait 28 days
  and compare before doing the other ~90. Titles are editorial; each draft must be checked against its article.
- Optional follow-up for the author: tighten the `title` rule in `hugo-conventions.md` from "about 50-60"
  to "52 or fewer, key terms before the colon", since most posts overshoot today.
- Low priority, related: 108 of 142 English descriptions are above 160 chars (this post's was 255).

### A7. Lean into comparison queries on the architecture article. `todo` (small)
- Evidence: we are **#1** in Taiwan for `computer organization vs computer architecture`, ahead of
  GeeksforGeeks and a university page. The generic `computer architecture` is crowded and unwinnable.
- Do: keep the `Computer Architecture vs Computer Organization` section prominent (it already exists), make
  sure the English page's title/description say "vs" and "difference" (see A6), and consider an FAQ block.
- Still open (nationwide, not Taiwan-specific, not yet examined on the live SERP): `mem0` 2,810 imp pos 9.2;
  `memgpt` 1,489 pos 12.2; `direct preference optimization` 905 pos 17.7.
- Caveat for A5-A7: changing a title or article can move rankings either way. Change a few pages, not
  all, and log dates in `log.md`.

### A3. Keep publishing timely papers/techniques in Chinese, early. `todo` (ongoing)
- Evidence: pages that started getting impressions this window earn 20-60 clicks each in 90 days
  (`wikiskill`, `jev-overview`, `adaptive-chunking`, `bias-variance-tradeoff`, `dream-rsi`).
- Short, specific names in the title and H1 matter more than the full paper title.

### A4. Stop optimizing for exact-title + "arxiv" queries. `done` (decision)
- 1,070 such queries gave 13,327 impressions and 34 clicks. The searcher wants the paper.

## B. Coverage and structure

### B1. Agent-memory hub page. `todo`
- Evidence: mem0, memgpt, langmem, mirix, memrl all have steady impressions; `tags/agent-memory`
  ranks around 20. Inference (not proven): a comparison/overview page that links all of them
  would capture broader queries and strengthen internal links.
- Needs: the author's agreement on scope; content comes via the AI-Research pipeline.
- 2026-11-14 (F8): queries that land on two or more of our posts split "agent memory" into three
  clusters, not one: memory systems (mem0, memgpt, langmem, mirix), self-evolving skills (skillopt,
  skillzip, wikiskill, ctx2skill), and context engineering. A hub, if any, is per cluster.

### B2. Merge or rewrite the two AWS posts. `todo`
- `aws-ml-service` and `aws-ai-service` compete for the same queries, at position 27-65.
- Do: pick one canonical post, fold in the other, redirect the loser.

### B3. Ten old posts never crawled. `doing` (2026-12-24: 10 of 16 URLs indexed; the zh Python basics are the stuck part)
- `python-function` 1-3, `python-loop`, `define-problem`, `face-recognition`,
  `house-price-prediction`, `chateval` (and English twins). "Discovered - currently not indexed".
- Do: add contextual internal links from indexed pages; consider consolidating the Python series;
  request indexing manually in the Search Console UI (no tool for it here).
- Measure: `batch_url_inspection` shows a last-crawled date.
- 2026-11-24: still not indexed are zh `python-function`, zh and en `python-function-2` and `-3`
  (discovered), zh `python-loop`, en `define-problem`, en `house-price-prediction`, en `chateval` (unknown to
  Google, though in the sitemap). Next lever: consolidate the function series; Request indexing for the four unknown.
- 2026-12-24: newly indexed zh and en `python-function-2`, en `chateval`. Still out: en `python-function-3`, `define-problem`,
  `house-price-prediction` (discovered); zh `python-function`, `python-function-3`, `python-loop` (unknown to Google, two of
  them regressed from "discovered"). Request indexing on those three zh URLs is the cheapest next step (owner, GSC UI).

### B4. Check `fastapi-race-condition` for a direct answer to "is FastAPI single threaded". `doing` (2026-12-06 Blog Refresher Batch 1: added BLUF answer + execution model comparison table & FAQ in zh/en; +21d read 2026-12-27, no verdict; final 2027-01-31)
- 297 impressions at pos 7.6, 0 clicks. Unverified whether the article answers it up front.
- 2026-12-27 +21d (same report as A5): `single threaded` queries 0 clicks / 7 impressions at 3.0 (was 9 at 7.1); en page 4 / 588 / 0.68% / 9.6.
  zh not re-crawled since the refresh (last crawl 2026-12-03). No verdict yet.

### B5. Refresh `other/yarn` for `how to install yarn` (en CTR) and content depth. `doing` (2026-12-26 Blog Refresher, author approved; readout due 2027-01-16 & 2027-02-20)
- Evidence (`reports/2026-12-26-gsc-monthly-drop-investigation.md` section 6 and recommendation 5; GSC not re-queried in the refresh
  session): en 28 days 2026-11-13 to 12-10: 10,259 impressions at position 8.7, CTR about 0.03%; 2026-12-11 to 12-24 (x2):
  20,246 impressions at 9.6, about a quarter of all site impressions; `how to install yarn` 5,474 impressions, 0 clicks.
  28 days to 2026-12-18: 11 clicks / 12,380 / 0.09% / 9.0 (`reports/2026-12-21-followups-and-refresher.md`). Caveat from that
  report: part of the December impression jump looks automated (`yarn tutorial for remote workers`), so judge clicks and the
  `how to install yarn` family, not raw impressions. The en body was 649 words (`reports/2026-12-21-adsense-readiness-audit.md`).
- Done: en title "A Beginner's Guide to Yarn: The Fast and Secure Alternative to NPM" (66) -> "How to Install Yarn: Corepack,
  npm, Mac & Windows" (49); zh title -> "Yarn 安裝教學：Corepack／npm 安裝、Yarn vs npm 與 v1 vs Berry 差異". Both bodies rewritten:
  BLUF install answer, install-method table (Corepack / npm / Homebrew / Yarn 6 preview), Node 25+ Corepack note, Windows
  and Linux, Yarn 1 Classic vs Berry table, `yarnPath` vs `packageManager` resolution, npm / Yarn 1 / Yarn 4 command table,
  yarn vs npm vs pnpm, error fixes, FAQ; commands run on Node 22.23.4 + Corepack 0.36.0 (Yarn 4.19.0 / 1.22.22). Tag `Node.js`
  added; registered in `data/clusters.yaml` (was an orphan); quiz 2 -> 3 questions. URL and `date` unchanged, `lastmod` 2026-12-26.
- Autocomplete (`suggest.py`, 2026-12-26) used for H2s: en `how to install yarn on windows / mac / ubuntu / with npm / globally`,
  `yarn vs npm vs pnpm (2026)`, `yarn command not found (mac / nvm / corepack)`, `corepack enable yarn (4 / 1 / not working)`,
  `yarn berry vs classic`; zh only `npm 安裝 yarn`, `windows 安裝 yarn`, `yarn vs npm / pnpm` (no 是什麼 or 差別 forms).
- Measure: clicks, CTR, position on `how to install yarn` family and on the page, en and zh, vs the baseline above; one title
  change only (A6 rule), do not retitle again before the +56d row; do not judge under ~60 cumulative clicks.

## C. Decisions and lower-priority items

### C1. Decide whether to invest in the US/English market. `decide`
- English pages: US pos 23.0, 14,501 impressions, 7 clicks. That is a ranking/authority problem, not a
  title problem. Raising it likely needs backlinks and differentiated content.
- English pages still deliver about a quarter of clicks overall, so do not deindex them.

### C2. Thin tag and pagination pages. `done` (2026-12-21: all taxonomy and page 2+ URLs are `noindex` and out of the sitemap; see `reports/2026-12-21-adsense-readiness-audit.md`)
- `/page/N/` and many `/tags/*` pages get impressions with zero clicks at position 10-40.
- Consider `noindex` for tags with one or two posts. Watch crawl stats first.

### C3. Image alt text on figure-heavy posts. `todo` (low value)
- Image search has impressions but ranks 33-49.

### C4. Spot-check mobile experience. `todo` (low confidence)
- Mobile is 13% of impressions, unusually low. Could simply be a desktop-heavy technical audience.
- Needs PageSpeed Insights / CrUX; not available through GSC.
- 2026-11-14: keyless PSI quota is exhausted; a free API key is needed. A lab run on `self-index`
  (1.3 MB PNG cover) gave LCP 20.5 s on simulated slow 4G; see F5. CLS is 0 on post pages.

## F. From the claude-seo review (2026-11-14)

Studied `AgriciDaniel/claude-seo` v2.6.0 and ran its checks against our build and the live site. Not
installed: it writes a global `~/.claude/skills/seo` (name clash with ours), stores API keys in plain
text in `settings.json`, and `flow sync` pulls prompt text from a remote repo at run time. Its 0-100
scores, 1,500-word floor, FAQ blocks, llms.txt, Indexing API and character-count title limits (wrong
for CJK) are not adopted. Verified already fine: JSON-LD on all 294 posts, canonical/hreflang/x-default
on 300 pages, alt text, CLS 0, 404/301 behaviour, sitemap in both languages.

### F1. Broken internal links. `done` (PR #96)
- 12 live 404s from `../<slug>/` links across sections (vllm-agentic-serving, aws-ai-service).
- Prevented by `scripts/check_links.py`, run on the built site before every post PR.

### F2. Paper-intro posts that do not link their paper. `doing` (PR #96)
- 25 of 75 had none; 19 linked. Left: clam, erl, intent-sim, mrag, table-rag (no source) and
  cerebras-rag (a blog post, maybe misfiled in paper-intro). `validate_plan.py` now errors on it.

### F3. About page and author identity. `done` (2026-11-30)
- Added bilingual `/about/` pages (`content/about/index.zh-tw.md`, `index.en.md`), enabled the About menu entry in
  both languages, and added a `Person` JSON-LD block with `sameAs` links in `layouts/partials/head/link.html`
  (driven by `[author] sameAs` in `config/_default/params.toml`).

### F4. Large image previews. `done` (this PR) / covers `todo`
- Added `max-image-preview:large` site-wide (`layouts/partials/head/link.html`).
- 160 of 294 covers are under 1200 px wide, which Google wants for large previews. New covers are
  1800 px; old ones would need regenerating.

### F5. Image weight. `todo`
- 107 MB of images; covers are PNG, `self-index` is 1.3 MB (LCP 20.5 s in a slow-4G lab run).
- Do: a cover size gate in Step 4 and WebP output. Uncertain payoff: mobile is 13% of impressions.

### F6. Monthly movers check. `doing` (added to the `seo` skill's site-wide step)
- `compare_search_periods` found drops `followups.md` did not track (28 d vs previous 28 d, to
  2026-11-11): `jev-overview` clicks 34 -> 9, `dream-rsi` 20 -> 2 at a similar position, en
  `wikiskill` impressions 1,042 -> 239. Not yet explained.

### F7. Free data sources. `decide`: see D.

### F8. Pipeline rules. `todo`
- Concept posts open with a one-sentence "X is ..." definition.
- Record the SERP's dominant result type in `meta.seo` at P1. (Superseded 2026-11-21: the results page is
  optional now; P1 records autocomplete findings instead, see G.)
- Find topic clusters from GSC queries that land on several of our posts (no SERP scraping).
- 17 posts have no inbound contextual link from another post; add them inline in both `index.*.md`.

### F9. Moved publish dates on `dropout` and `backpropagation`. `decide` (asked in G3 on 2026-12-24)
- Commit 20d5102 moved them into 2026 on purpose. Google treats date changes without content change as
  fake freshness. Option: restore the original `date` and move only `lastmod`.

## G. Closing the loop (added 2026-11-21)

The first month measured and recorded but changed little (`reports/2026-11-21-process-reflection.md`).
These three turn findings into work. The `seo` skill feeds and drains them.

### G1. Concept-page candidates. `doing`

Concepts that new paper posts depend on and that people type into Google, with no page of ours that
ranks for them. Evidence is `suggest.py` output (phrasing, not volume) plus GSC (our impressions). A
concept post is a new `AI-Research` topic (Step 2 runs there), so each one is the author's call; the
monthly `site` row asks about the top one.

| Added | Concept | Evidence | From post | Status |
|---|---|---|---|---|
| 2026-11-21 | programmatic tool calling | autocomplete (tw): "… claude code", "… mcp", "… anthropic", "… vs mcp"; the site has no page for it | `paper-intro/is-bash-all-you-need` | `decide` |
| 2026-11-21 | subagent vs skill / vs multi agent | autocomplete (tw): 「subagent 是什麼」, "subagent vs skill", "subagent vs multi agent", "subagent vs agent teams"; `ai-concept/subagent-fold` exists but had no site demand at publish | `ai-concept/subagent-fold` | `decide` (extend `subagent-fold` or a new explainer) |
| 2026-11-21 | agent memory | autocomplete (tw): "agent memory architecture", "… benchmark", "… management"; same as B1 hub | B1, `jev-mem` | `decide` (folds into B1) |
| 2026-11-23 | ReAct agent | autocomplete (tw): "react agent loop", "… langchain", "… prompt", "react agent vs langgraph", "… vs chain of thought", "… vs planning agent"; GSC 90 days: zero impressions for "react"; the site has no ReAct page | `paper-intro/skill-state` | `done` (2026-12-26, author approved: evergreen explainer `ai-concept/react-agent`; re-run `suggest.py` 2026-12-26: en "react agent loop / pattern / framework / architecture / meaning", "what is react agent (in langchain / langgraph)", "react agent vs plan and execute / chain of thought / reflection agent / workflow / langgraph"; tw same vs-forms, no 「是什麼」 suggestions; readout rows in `followups.md`) |
| 2026-11-23 | long-horizon agents | autocomplete (en): "long horizon agents", "… meaning", "… benchmark", "long horizon agentic tasks"; site demand only for `plan-and-act`'s title | `paper-intro/skill-state` | `decide` |
| 2026-11-27 | temporal grounding | autocomplete (tw + en): "temporal grounding meaning", "what is temporal grounding", "temporal grounding video llm", "video temporal grounding benchmark/survey"; site has no explainer page (GSC check skipped) | `paper-intro/videojev` | `decide` |
| 2026-12-01 | multimodal agent | autocomplete (tw): "multimodal agents meaning", "multimodal agent framework", "multimodal agent benchmark", "multimodal vs multi agent"; site has no explainer page (GSC check skipped) | `paper-intro/vision-as-a-tool` | `decide` |
| 2026-12-22 | context compaction | autocomplete (en): "context compaction llm", "… techniques", "… threshold", "… for ai agents", "what is context compaction in claude code / codex"; `ai-concept/context-management` covers it in part, but whether it ranks for 'compaction' is unchecked (GSC check skipped) | `paper-intro/harness-design-coding-agents` | `decide` (GSC checked 2026-12-24: 3 impressions in 90 days for 'compaction', none ranking; extend `context-management` or a new explainer) |
| 2026-12-26 | agent harness optimization (AHO) | autocomplete (en): "harness optimization github / paper / huggingface", "agent harness optimization", "meta harness optimization", "retrospective harness optimization", "ai harness optimization"; (tw) "agent harness 是什麼", "agent harness 中文". The site has paper posts on single methods (`harness2`, `active-saddler`) but no explainer comparing search-based vs learning-based AHO (Meta-Harness, GEPA, AutoSaddler, ActiveSaddler); GSC check skipped | `paper-intro/active-saddler` | `decide` |
| 2026-12-28 | agent skill / SKILL.md (what it is, how to write one) | autocomplete (tw): 「agent skill 是什麼」, 「agent skill 教學 / 範例」, 「skill.md 怎麼寫 / 格式 / 範例」, "agent skill vs mcp / rag / tool / workflow", "claude skill vs subagent / plugin / command"; (en) "what is agent skills vs tools", "how do agent skills work", "agent skills vs mcp". The site has many skill papers but no evergreen explainer (GSC check skipped) | `paper-intro/demystifying-agent-skills` | `decide` |

### G2. Link-back queue. `doing` (2026-11-30: bidirectional cluster links automated via `data/clusters.yaml` + `layouts/_partials/related.html`)

All 7 major topic clusters (covering every post below) now automatically cross-link bidirectionally via
`data/clusters.yaml` and `layouts/_partials/related.html`, eliminating orphan pages without hand-editing old
posts. Audit coverage anytime with `python3 .agents/skills/seo/scripts/link_graph.py`. Inline contextual
link-backs below remain optional for high-priority pages during monthly batches.

| From (source post) | To | Listed in |
|---|---|---|
| `ai-concept/claude-code` (Skills section), `paper-intro/wikiskill` (compiling traces into skills), `paper-intro/skillopt` (why skill documents matter) | `paper-intro/demystifying-agent-skills` | this PR (demystifying-agent-skills) |
| `ai-concept/claude-code` (Agentic Loop section), `ai-concept/context-management` (the ReAct \(O(T^2)\) paragraph), `ai-concept/agent-permissions-pre-execution-gate` ("標準的 Agent 迴圈叫 ReAct") | `ai-concept/react-agent` | this PR (react-agent) |
| `paper-intro/is-bash-all-you-need` (bash vs typed tools), `paper-intro/harness-tax` (component studies), `ai-concept/context-management` (compaction) | `paper-intro/harness-design-coding-agents` | this PR |
| `paper-intro/skillopt` (selection set / strict gate), `paper-intro/procedural-graphs` (ten-round log), `paper-intro/evoontology` (gate ablation) | `ai-concept/agent-self-evolution-blind-gate` | this PR |
| `paper-intro/jevact` (closing section), `ai-concept/claude-code` (permissions section), `ai-concept/always-on-agents` (security / deferred tool calls) | `ai-concept/agent-permissions-pre-execution-gate` | this PR |
| `ai-concept/harness-engineering`, `ai-concept/subagent-fold` (subagent cost), `paper-intro/coding-agents-spend-your-money` | `paper-intro/harness-tax` | this PR |
| `paper-intro/harness2` (harness optimization loop), `ai-concept/agent-self-evolution-blind-gate` (dev-set gate / regression checks), `paper-intro/skillopt` (training-set selection) | `paper-intro/active-saddler` | this PR |
| `ai-concept/openclaw-intro` (long-running execution), `ai-concept/claude-code` (permissions section), `ai-concept/context-management` (fold / drop) | `ai-concept/always-on-agents` | this PR |
| `ai-concept/claude-code` (cost / context section), `ai-concept/context-management`, `paper-intro/agentopt` (cost-aware model choice) | `paper-intro/coding-agents-spend-your-money` | PR #126 |
| `paper-intro/is-bash-all-you-need` (Unix tools for agents), `paper-intro/sketchvlm` (VLM drawing on images), `ai-concept/harness-engineering` | `paper-intro/vision-as-a-tool` | PR #113 |
| `paper-intro/video-deep-research`, `ai-concept/vllm-agentic-serving`, `paper-intro/sparse-upcycling` | `paper-intro/videojev` | PR #111 |
| `paper-intro/memgpt`, `ai-concept/context-engineering`, `paper-intro/plan-and-act` | `paper-intro/skill-state` | PR #107 |
| `ai-concept/claude-code`, `ai-concept/context-engineering` | `paper-intro/is-bash-all-you-need` | PR #103 |
| `ai-concept/jev-overview`, `paper-intro/cerebras-rag` | `paper-intro/decision-rag` | PR #101 |
| `paper-intro/cerebras-rag` (RRF), `paper-intro/mem0` (LoCoMo) | `paper-intro/jev-mem` | PR #100 |
| `paper-intro/jev-as-a-judge`, `ai-concept/jev-overview` | `paper-intro/jevact` | PR #95 |
| `ai-concept/context-engineering`, `paper-intro/memgpt`, `paper-intro/agentic-context-engineering` | `paper-intro/context-language-models` | PR #94 |
| `ai-concept/claude-code` (subagent section), `ai-concept/harness-engineering` | `ai-concept/subagent-fold` | PR #93 |
| `paper-intro/chateval`, `paper-intro/jev-as-a-judge` | `paper-intro/tasteful-agent` | PR #91 |
| `ai-concept/openai-data-agent`, `ai-concept/context-engineering` | `paper-intro/evoontology` | PR #90 |
| `paper-intro/skillopt`, `paper-intro/agentic-context-engineering` | `paper-intro/wikiskill` | PR #89 |
| `paper-intro/cer`, `paper-intro/deepconf` | `paper-intro/llm-as-a-verifier` | PR #87 |
| `paper-intro/pre-act`, `paper-intro/skillopt` | `paper-intro/procedural-graphs` | PR #85 |

Before editing, check each source still has a sentence where the link reads naturally; skip it if not,
and say so. `context-engineering` and `claude-code` appear several times: add at most two links to
any one post per batch.

Done: (none yet)

### G3. Each monthly `site` row ends with one or two decisions for the author. `doing`

First batch (2026-11-23 row, asked 2026-11-24): A5 (extend DPO, waiting since 2026-10-23; `dpo` now 1,724
impressions at position 6.0) and the top G1 candidate (recommended: ReAct agent). Answer: no answer yet (asked once).

Second batch (2026-12-23 row, asked 2026-12-24): A5 left the list (done in Refresher Batch 1). Asked: the ReAct agent
explainer (G1, second time; GSC still zero impressions for `react agent`) and F9 (restore the original `date` on `dropout`
and `backpropagation`, keep `lastmod`; recommended yes). Answer: ReAct explainer yes (2026-12-26), published as
`ai-concept/react-agent`; F9 no answer yet.

Ad hoc (drop investigation, asked 2026-12-26): refresh `en/other/yarn`? Answer: yes (2026-12-26), done as B5.

## D. Needs data GSC does not have

| Question | Source needed |
|---|---|
| Why is US ranking weak (backlinks, authority)? | Backlink tool (Ahrefs/Semrush) |
| Which uncovered topics have demand? | Google Trends / keyword tool |
| What do visitors do after landing? | Google Analytics |
| Core Web Vitals | PageSpeed Insights / CrUX (free API key; keyless quota is used up) |

Free options found 2026-11-14 (none set up yet; each needs the author's account):
- Analytics is off (`config/_default/params.toml`, `analytics` block). The theme supports GoatCounter,
  Umami and Cloudflare Web Analytics, which are cookie-less and free; Plausible is paid.
- Bing Webmaster Tools imports the site from GSC and shows backlinks; Ahrefs Webmaster Tools is free
  for a verified own site. Either answers C1's backlink question.

## E. Open questions

- What caused the 2026-07-10 spike and the Jul-Aug position slide (10.7-12.0)? Not explained.
- ~~Is Google serving the English page to Taiwanese users?~~ Answered by A1: no evidence of that.
- ~~Why do generic concept queries convert at 1-3% at positions 4-8?~~ Answered by A2: SERP blocks and intent.
- Does the Google AI Overview for `dpo` cite us? Not visible in page text; check by eye.
- Do the same live-SERP review for `mem0`, `memgpt` and `direct preference optimization` before touching those pages.
