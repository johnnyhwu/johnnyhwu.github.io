# Monthly site baseline and due follow-ups, 2026-12-24

Property `sc-domain:datasciocean.com` (URL Inspection: `https://datasciocean.com/`), Search Console API v1 called
directly with the local service account (read-only scope `webmasters.readonly`; the `gsc` MCP tools were not loaded in
this session), web search only, page rows without `#fragment`. Data lags 2 to 3 days, so windows end 2026-12-21.
Closes four `followups.md` rows: the 2026-12 monthly baseline, B3, `jev-overview` (zh) and `vision-as-a-tool`.

## Headline: last 90 days vs the 90 before

| Window | Clicks | Impressions | CTR | Position | Taiwan clicks | Taiwan impressions | Taiwan CTR | Taiwan position |
|---|---|---|---|---|---|---|---|---|
| 2026-09-23 to 2026-12-21 | 1,910 | 219,246 | 0.87% | 10.0 | 1,085 | 59,027 | 1.84% | 6.5 |
| 2026-06-25 to 2026-09-22 | 1,313 | 197,319 | 0.67% | 10.6 | 876 | 30,495 | 2.87% | 6.4 |
| Last month (90 days to 2026-11-21) | 1,853 | 192,338 | 0.96% | about 9.4 | 1,145 | 50,113 | 2.28% | 6.3 |
| Baseline in `plan.md` (90 days to 2026-10-22) | 1,544 | 178,168 | 0.87% | 10.3 | 1,023 | n/a | 2.67% | n/a |

Totals are the property-level aggregate (no dimension); last month's report summed `device` rows, which gives the same
clicks and impressions (checked: device rows sum to 1,910 / 219,246). 30 posts were published inside the current window,
11 of them since last month's report, so new posts explain part of any rise (not measured how much).

- Clicks +45% vs the 90 days before and +3% vs last month's window; +24% vs the October baseline. Growth has slowed:
  the last 28 days (2026-11-24 to 2026-12-21) had 597 clicks vs 667 in the 28 before (-10%), while impressions rose
  55% to 93,304 and position slid from 8.6 to 11.6. More impressions at worse positions; the click loss is spread over the movers below.
- **Taiwan CTR fell from 2.87% to 1.84% at the same position (6.4 to 6.5).** Impressions doubled, mostly from generic
  head queries with no clicks: `google colab` 7 to 4,277 impressions (0 clicks, position 9.4) and `machine learning`
  0 to 936 (0 clicks). Without those two, Taiwan CTR is 2.02%. Inference: a query-mix change (broad tutorial queries
  where the SERP is owned by Google's own product page and encyclopedias), not a snippet problem on our pages.
- Taiwan clicks still came from the same places: `dpo` 33 clicks / 1,523 impressions at position 2.1 (was 13 / 1,524
  at 4.5; Refresher Batch 1 readout is its own row on 2026-12-27), `vllm semantic router` 23, `計算機結構` 20,
  `計算機組織` 13 (position 8.5 to 3.5), `bias variance tradeoff` 11 (was 1).
- English pages: 688 clicks vs 298 (+131%), on fewer impressions (138,722 vs 144,765). `en/other/beautify-terminal-on-macos`
  (124 clicks, new in this window) and `en/other/pytorch-apple-silicon-m1-gpu` (76, was 5) carry most of it. US clicks
  54 to 131 at about the same position (11.3 to 11.6). This is the first month C1 has real English click growth to point at.
- Mobile share of impressions rose from 9% to 24% (18,567 to 53,273), position 10.5 to 12.9. Inference: the new generic
  queries are searched on phones; relevant to C4, but still no Core Web Vitals data to act on.

## Movers check (last 28 days vs the 28 before, by page)

Windows 2026-11-24 to 2026-12-21 vs 2026-10-27 to 2026-11-23, all 727 / 711 pages (no top-N cut this time). Rule: clicks
fell by half or more from at least 10, or impressions by half or more from at least 300.

| Page | Clicks | Impressions | Position | Read |
|---|---|---|---|---|
| `ai-concept/basic-probability-joint-marginal-conditional` | 10 to 2 | 938 to 517 | 3.9 to 6.6 | Position fell too: a ranking loss. Row added |
| `paper-intro/sag` | 15 to 5 | 301 to 277 | 6.0 to 7.7 | Position fell a little, impressions flat. Row added |
| `paper-intro/wikiskill` (zh) | 18 to 6 | 150 to 131 | 5.0 to 5.2 | Same position: SERP or demand change. Row added |
| `other/beautify-terminal-on-macos` (zh) | 16 to 6 | 235 to 169 | 5.2 to 6.4 | Small numbers; the en twin rose 51 to 59. Row added |
| `en/paper-intro/memgpt` | 12 to 1 | 1,771 to 2,338 | 8.2 to 9.9 | More impressions, worse position, almost no clicks. Row added |
| `paper-intro/adaptive-chunking` | 10 to 4 | 390 to 400 | 7.4 to 8.3 | Borderline. Row added |
| `python-tutorial/google-colaboratory` | 1 to 2 | 4,657 to 1,196 | 9.3 to 9.6 | The `google colab` impression spike is fading; same position. Row added |
| `ai-concept/what-is-machine-learning` | 6 to 2 | 1,738 to 549 | 7.0 to 10.7 | Position fell on a generic query. Row added |
| `ai-concept/conditional-vs-joint-probability` | 3 to 5 | 568 to 263 | 5.1 to 5.2 | Impressions only, clicks up. Row added |

Five of these (zh `beautify-terminal-on-macos`, `sag`, zh `wikiskill`, `basic-probability-joint-marginal-conditional`,
`en/paper-intro/memgpt`) were already flagged as movers on 2026-12-21; the drop held for a second window. No page was
changed from this check.

Risers: `ai-concept/subagent-fold` 9 to 17 clicks; `en/paper-intro/decision-rag` 6 to 15; `paper-intro/is-bash-all-you-need`
0 to 9; `en/other/yarn` 3,761 to 13,919 impressions for 10 clicks; `en/paper-intro/harness2` 0 to 2,163 impressions at 6.5.

## B3: never-crawled posts (the 9 URLs not indexed on 2026-11-24)

URL Inspection API, 2026-12-24. All nine return 200 on the live site with `index, follow` and a self-referencing canonical,
and all are in `zh-tw/sitemap.xml` or `en/sitemap.xml`.

| State | URLs |
|---|---|
| Newly indexed (3) | zh `python-function-2` (crawled 2026-12-23), en `python-function-2` (2026-12-15), en `chateval` (2026-12-15) |
| Discovered, not indexed (3) | en `python-function-3`, en `define-problem`, en `house-price-prediction` |
| Unknown to Google (3) | zh `python-function`, zh `python-function-3`, zh `python-loop` |

- 10 of the original 16 URLs are now indexed (7 on 2026-11-24, plus 3).
- zh `python-function` and zh `python-function-3` were "Discovered, not indexed" on 2026-11-24 and now read "URL is unknown to
  Google" with no sitemap or referring URL. Inference: Google dropped them from its discovered set; the API gives no reason.
- The three newly indexed URLs list internal referrers (`python-module`, `/en/roadmap/`, `/en/`), so the cluster and roadmap
  links from 2026-11-30 are the likely route (inference). The stuck ones are the zh Python basics, as last month.
- Next lever, unchanged: the owner can press Request indexing on the three "unknown" zh URLs in the GSC UI; consolidating
  the Python function series is still the structural option. Monthly row added.

## Post rows

### `ai-concept/jev-overview` (zh): movers check from 2026-11-24

| Window | zh clicks / impressions / position | en clicks / impressions / position |
|---|---|---|
| 2026-09-27 to 2026-10-24 | 22 / 1,154 / 8.9 | 5 / 1,519 / 8.2 |
| 2026-10-25 to 2026-11-21 | 4 / 348 / 8.8 | 3 / 753 / 8.7 |
| 2026-10-27 to 2026-11-23 | 1 / 337 / 9.1 | 3 / 683 / 8.6 |
| 2026-11-24 to 2026-12-21 | 4 / 360 / 8.2 | 4 / 737 / 21.9 |

- zh daily data in 14-day blocks from the 2026-09-22 publish: 1,060 / 604 / 231 / 172 / 194 / 171 impressions, now flat at
  about 170 to 190 per fortnight with 1 to 2 clicks. Read: a launch spike that decayed and settled; position never moved,
  so it was demand, as recorded last month. No change to the page. Visible queries are tiny (`jev 價格`, `jev模型多大`).
- New: the **en** page's position went from 8.6 to 21.9 in the last 28 days on the same impressions. Not a mover by the
  click/impression rule (3 to 4 clicks), so recorded here only.

### `paper-intro/vision-as-a-tool`: performance from the 2026-12-01 publish

2026-12-01 to 2026-12-23 (the last days are incomplete): zh 1 click / 53 impressions / position 6.3 / CTR 1.9%; en 3 / 177 /
10.7 / 1.7%. Queries: `vision as a tool` (en 26 at 5.1), `vision-as-a-tool` (en 20 at 4.7, 1 click), the full paper title
(en 17 at 6.5), `vharness` (zh 10 at 4.4). en is over 100 impressions but at position 10.7, so the one-time title rule does
not apply; zh is under 100. Recorded, no title change. The name searches land on us at position 5, as `suggest.py` predicted.

## G1 check: context compaction

The 2026-12-22 G1 row asked for a GSC check first. 90 days to 2026-12-21, queries containing `compaction`: two rows, 3
impressions in total, both on `en/ai-concept/context-management` (one at position 66). The site does not rank for it;
`react agent` likewise has zero impressions. Both stay `decide`; the evidence for each is autocomplete only.

## Decisions for the author (G3, second batch)

1. **G1: write a ReAct agent explainer?** Asked once on 2026-11-24, no answer. Autocomplete shows steady comparison forms
   (`react agent vs langgraph`, `… vs chain of thought`), our GSC shows zero impressions, and several agent posts depend on
   the concept. Recommendation: yes, as the next `ai-concept` topic.
2. **F9: restore the original `date` on `dropout` and `backpropagation`, keep `lastmod`?** In `decide` since 2026-11-14.
   `dropout` got a real refresh on 2026-12-06, so its `lastmod` already carries honest freshness; the moved `date` adds
   nothing and risks a fake-freshness reading. Recommendation: yes, one small PR.

A5 (extend DPO) is no longer a question: it was done in Refresher Batch 1 on 2026-12-06 and is read on 2026-12-27.
