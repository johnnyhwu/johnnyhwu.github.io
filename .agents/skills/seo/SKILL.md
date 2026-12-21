---
name: seo
description: SEO checks for this Hugo blog, run before and after publishing a post and when asked about traffic, Google Search Console (GSC), rankings or clicks. Use it whenever you publish, fix or retitle a post (even if the user does not mention SEO), when the session start hook lists due SEO follow-ups, and for site-wide traffic analysis. Needs the local `gsc` MCP server; without it, skip the tool-based steps and tell the user what you skipped.
---

# SEO for DataSci Ocean

Procedure lives here; state lives in `seo/` (committed). Keep it that way so `AGENTS.md` stays short.

| Need | Read |
|---|---|
| What is due, what was checked | `seo/followups.md` (a `SessionStart` hook prints the due rows) |
| Open action items and the baseline | `seo/plan.md` |
| GSC limits, how the dir is organised | `seo/README.md` |
| Exact tool calls and thresholds | `references/gsc-recipes.md` |
| Past findings | newest file in `seo/reports/` (read only when relevant) |

## Preflight (every time, before any GSC call)

1. Check credentials: `test -f "$HOME/.config/gsc/service-account.json" || test -f "$HOME/.config/gsc/client_secrets.json"`;
   if neither exists, you are not on the owner's Mac (for example a cloud VM). **GSC is unavailable.**
   (The MCP config uses the service account; OAuth is only a fallback. See `.agents/plugins/gsc/README.md`.)
2. Check whether the `gsc` MCP tools (e.g. `get_site_details`) are present in your available toolset; if not, GSC is unavailable.
3. No browser is needed. Outside-site demand comes from `scripts/suggest.py` (Google autocomplete, no
   key), and internal link/orphan audits come from `scripts/link_graph.py` (offline, stdlib only); a Chrome look at
   the results page is optional and never blocks or counts as a skipped step.

If GSC is unavailable: skip every GSC step, still do the tool-free work below (`suggest.py` included), and **end the task by
telling the user which SEO steps you did not do and why**. Ignore `.agents/plugins/gsc/mcp_config.json` there (the server
cannot start without the credentials) and ignore the due-rows prompt except to report it. Never call `mcp__gsc__*` in that case: an
unauthenticated call waits for a browser and hangs.

## Before publishing a post (`publish-post` pre-flight)

These checks run **before** the skeleton is written, because their results feed the title, the H2s, the first
paragraph and the description in the Planner's plan. Record the outcome in `meta.seo` of the plan
(`queries`, `notes`) and in `plans/<slug>/work/seo.md`; the PR description (Step 4) repeats it.

Tool-free, always:
- Title and description: English title ≤ 52 chars with primary search terms front-loaded; description concise and specific.
  English title 52 characters or fewer, the searchable name inside those 52; keep caveats on the first screen rather
  than deflating the title).
- **Asymmetric bilingual strategy**: `zh-tw` plays to rank #1–#3 on Taiwan concept/comparison/paper-explainer
  queries; `en` differentiates from arXiv abstracts by leading with practical breakdown or critical audit angles.
- **GEO / AI Overview readiness**: under key definitional or comparison H2s (`X 是什麼`, `X vs Y`), open with a
  self-contained 40–60 word direct answer before diving into details.
- Contextual internal links (`plans/<slug>/links.json`), **Topic Cluster registration** (`data/clusters.yaml` for
  automatic bidirectional links), `scripts/link_graph.py` orphan audit, and descriptive alt text.
- If the post's `appendix` has `spinoff_candidate: true` for a standalone evergreen concept, add it to `seo/plan.md` G1.

Always, with no tool but the network (recipe in `references/gsc-recipes.md`):

0. **Outside demand** (`scripts/suggest.py --expand`, zh, plus `--lang en` for the English title):
   the paper's name and **the concept it depends on** (for Is Bash: "bash agent" and "programmatic tool
   calling"). A suggestion with another meaning (「dpo 醫學」) is a collision: the title needs a
   plain-words hook such as 「是什麼」. Comparison and question forms are H2 candidates. If the concept
   has demand and the site has no page that ranks for it (step 1), add it to **Concept-page
   candidates** in `seo/plan.md` (G1) with the suggestions as evidence; the paper post itself is not
   changed for it. This is the check that can change what the site writes next, so do not skip it
   because the paper's own name has no demand.

With GSC (about five minutes, recipes in `references/gsc-recipes.md`):

1. **Site vocabulary.** Query the last 90 days for the paper's concept and name variants. Reuse the
   phrasings readers actually type (`wiki skill` vs `wikiskill`, `dpo 是什麼`) in H2s, the first
   paragraph and the description, only where it reads naturally. A paper the site has never covered
   usually has no impressions under any of its names: one query for the name variants and one for the
   broad concept settle that; lead the title with the paper's name.
2. **Results page** (optional, only when a Chrome tool is already connected; at most two searches):
   who holds the name, AI Overview. If Google shows a CAPTCHA or an unusual-traffic page, stop: never
   solve it. Its absence is not a skipped check; do not mention it in the brief or the follow-up rows.
3. **Link targets.** From step 1, the existing posts that already earn impressions on the topic. Step 4
   links the new post to them through `plans/<slug>/links.json`. Links *back* from live posts would edit other posts, which is not this
   task's scope: list up to three candidates in the PR ("could link here from X, Y") and let the
   author decide. Also check no existing post already targets the same query; if one does,
   say so in the PR rather than publishing a competitor. Add the link-back candidates to the
   **Link-back queue** in `seo/plan.md` (G2) in the same PR, so the monthly batch picks them up.

Write the outcome as a short "SEO" block in the PR description: name variants used, what autocomplete
showed (collisions, question forms, concept demand), the title decision, links added, concept-page
candidates added, anything skipped.

## After publishing (`publish-post` final step)

Add two `post` rows to **Open** in `seo/followups.md` with absolute dates: +7 days (indexed and
crawled?) and +21 days (impressions, position, CTR), counted from the day the PR is opened (the author
merges soon after). Do this even when GSC was unavailable, and note "pre-publish checks skipped" in
the PR. The rows go in the same PR as the post.

When the hook lists rows as due, mention them to the user in a line. Run them (with GSC available)
when the session's task is publishing or SEO, or when the user agrees; do not start unrelated GSC
work in, say, a typo-fix session. Move each finished row to **Done** with a one-line result. If a post
PR is open, the `seo/` updates ride in it; otherwise commit them on a `claude/seo-followup-<date>`
branch and offer the PR rather than opening one. A title change from a check is always its own PR,
opened only when the user asks. Rules:

- Indexed check: if a URL is not indexed after 7 days, say so; only the user can press "Request
  indexing" in the GSC UI (no tool for it). Timely papers are worth asking for.
- Performance check: impressions over 100 with position 10 or better and low CTR means adjust the title
  **once** (PR, bump `lastmod`, add a line to `seo/log.md`, add a `post` row 3 weeks out). Under about
  30 impressions means nobody searches the name: record it, do not keep tweaking.
- Never judge a change on fewer than about 60 clicks in total; extend the window instead.

## Site-wide analysis (monthly `site` rows, or when asked)

> Scope boundary: this section maintains single-site `seo/plan.md` queues (G1/G2) and movers checks. Cross-platform funnel reporting (Blog + YouTube + Social + UTM) and 70/30 topic/refresh dispatching are owned by the root `analytics` skill.

A monthly row is not finished with a report. It ends with **actions**, because measuring without acting
is what this process did in its first month (`seo/reports/2026-11-21-process-reflection.md`):

1. **Decisions for the author**: one or two, each a yes/no question with the evidence and a
   recommendation, taken from `plan.md` items in `decide` or stuck in `todo` longest, and from G1
   (which concept page to write next). Ask them in the session's final message and record the answer
   (or "no answer yet") in `plan.md`. An item asked three months running without an answer is
   `dropped` with that reason.
2. **Link-back batch**: everything in the G2 queue, in one PR (`claude/link-backs-<date>`), opened when
   the user agrees. A post with a plan gets the link through its `plans/<slug>/links.json` and a
   re-render. A legacy post (no `plans/<slug>/`) has no generated file to protect, so the batch edits
   one sentence in both `index.*.md` by hand, the way the A6 title batch did; nothing else in the post
   changes. Log the batch in `seo/log.md`; move the rows to G2's done list.

Re-measure with the **same windows** as the baseline in `plan.md` (90 days vs the 90 before), note
how many posts were published in between (new posts alone move clicks), save a new dated file in
`seo/reports/` (never edit an old report), update statuses in `plan.md`, and add the next row to
`followups.md`. State the window, property and tool for every conclusion; label inferences.

Each monthly `site` row also runs a **movers check**: `compare_search_periods` by page, last 28 days
vs the 28 before, on `sc-domain:datasciocean.com`. List pages whose clicks fell by half or more
(at least 10 clicks before) or whose impressions fell by half or more (at least 300 before), and
whether the position moved too (same position with fewer clicks is a SERP or demand change, not
ours). Add a `post` row for any mover not already in `followups.md`; do not change a page from this
check alone.

## Blog Refresher (refreshing high-potential existing posts)

Use this workflow for the **30% refresh quota** (dispatched by root `analytics` skill or triggered when a post shows strong impressions with room to climb). Pushing a post from position #10 to #2 often beats writing 5 new posts.

### 1. Candidate selection & exclusion
- **Eligible**: last 28–90 days in GSC with **position 5–15** OR (**impressions > 100** and **CTR < 2%**), prioritizing Taiwan (`zh-tw`) high-demand queries first.
- **Exclude**: head queries already diagnosed as SERP-structure-bound (e.g. `seo/plan.md` A2 such as generic `dpo` / `computer architecture` where AI Overview or video packs cap CTR regardless of title) and posts already refreshed within the last 56 days.

### 2. SERP & content gap analysis
- Pull the post's top GSC queries (last 90 days) and run `scripts/suggest.py --expand` on its core concept (both `zh` and `--lang en`).
- Identify concrete gaps readers are searching for that the current post misses or under-covers:
  - Missing comparisons (`X vs Y`, e.g., `DPO vs PPO`, `GRPO vs DPO`)
  - Missing plain-language FAQ / troubleshooting questions
  - Outdated year references, benchmarks, or tooling examples (e.g., TRL / framework snippets)
  - Weak or buried direct answer for definitional queries

### 3. Targeted structural & CTR upgrade (both `index.zh-tw.md` and `index.en.md`)
- **Title & description**: front-load the primary search term and distinguishing comparison/benefit; keep English titles ≤ 52 chars (`seo-title-optimization` discipline). Avoid clickbait; keep caveats on the first screen.
- **GEO / AI Overview readiness**: under every major definitional or comparison H2, open with a self-contained **40–60 word BLUF direct answer**, and use native HTML/Markdown `<table>` for multi-option comparisons so both Google and AI search engines can extract cleanly.
- **Internal links & cluster sync**: run `scripts/link_graph.py`, ensure the post is registered in `data/clusters.yaml`, and add contextual links to newer related posts.
- **Freshness signal**: bump `lastmod` in both `index.zh-tw.md` and `index.en.md` (merging to `main` automatically triggers `scripts/notify_indexnow.py`). Keep URL (`url:`) unchanged to preserve existing backlinks and rankings.

### 4. Verify, PR & measurement window
- Run `scripts/check_post_quality.py`, `scripts/check_links.py`, and local Hugo build (`-d public` in worktree) before opening a dedicated PR (`feat/refresh-<slug>`).
- Record the exact before/after changes and hypothesis in `seo/log.md`, and add a `+21d` and `+56d` row to `seo/followups.md`.
- Do not judge the refresh on fewer than ~60 cumulative clicks; extend the measurement window instead.

## Technical SEO & AdSense Invariants (Custom Theme)

- **Primary domain**: `https://datasciocean.com` (never submit legacy `datasciocean.tech` to GSC or AdSense).
- **Thin-page protection (`layouts/_partials/is-thin.html`)**: `taxonomy`, `term` (`/tags/*`, `/categories/*`), 404 and pages with `noindex: true` (`/offline/`) emit `noindex, follow` and are left out of `sitemap.xml` (`layouts/sitemap.xml`). Page 2+ of every list is `noindex` too.
- **AdSense boundary (`layouts/_partials/adsense.html`)**: the ad script loads only on articles and page 1 of the home page.
- **Internationalization & Structured Data**: Translated pages must emit reciprocal `hreflang` (`zh-TW`, `en`) plus `x-default` (pointing to `zh-TW`), `BlogPosting` with `publisher.logo`, and `BreadcrumbList` JSON-LD.
- **Robots & Privacy**: `layouts/robots.txt` declares `Sitemap: https://datasciocean.com/sitemap.xml` and must not disallow `noindex` pages; bilingual About / Contact / Privacy / Terms pages must remain linked from the footer, and `static/ads.txt` must keep the publisher ID `4670030831550253`.
- **Historical GSC view baseline**: `data/gsc_hits.json` seeds per-post view counters from 16-month GSC page clicks. Once `[metrics].endpoint` (live Cloudflare D1 Worker) is enabled in `config/_default/params.toml`, treat `data/gsc_hits.json` as a frozen pre-launch baseline snapshot so organic clicks aren't double-counted by both GSC and the live Worker.

## Guardrails

- Property for analysis `sc-domain:datasciocean.com`; URL Inspection needs `https://datasciocean.com/`.
- Read-oriented only. Never use `submit_sitemap`, `manage_sitemaps`, `reauthenticate`, `add_site`,
  `delete_site` or `delete_sitemap`; `GSC_ALLOW_DESTRUCTIVE` stays unset.
- A GSC call that hangs or fails on auth: stop the call, do not retry in a loop, and ask the user to run
  `/mcp` and reconnect. A 403 or an empty property list means the service account is missing from that property's users.
- Large outputs go to the scratchpad and get analysed with `jq` or `uv run --no-project python -I`,
  not pasted into context.
- GSC data lags 2 to 3 days and shows only about 40% of impressions at query level. Do not over-read
  small numbers.
- Changes to live posts go through a PR; log each one in `seo/log.md`.
