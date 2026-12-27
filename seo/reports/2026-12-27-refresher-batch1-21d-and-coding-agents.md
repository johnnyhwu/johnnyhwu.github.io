# Refresher Batch 1 +21d readout and `coding-agents-spend-your-money` post check, 2026-12-27

Property `sc-domain:datasciocean.com` (URL Inspection: `https://datasciocean.com/`), read-only, search type web,
`data_state: final`, settled through **2026-12-25**. The `gsc` MCP tools were not loaded in the session, so the server
configured in `.agents/plugins/gsc/mcp_config.json` was started over stdio and only `get_advanced_search_analytics` and
`batch_url_inspection` were called. Page totals come from `page,date` rows without `#fragment`; position is weighted by
impressions. Cells are clicks / impressions / CTR / position. Lines marked "inference" are interpretation.

## Summary

1. **Batch 1: no verdict yet.** 33 clicks in 19 days, under the 60-click floor. The final row stays on 2027-01-31.
2. **Direction is positive against the control.** Clicks per day went from 1.21 to 1.74 while other posts fell by about a
   quarter. But 1.74 only equals the registered 90-day baseline (1.74), and CTR (0.83%) is below it (1.06%).
3. **The target comparison queries have not appeared.** `dpo` + `ppo` had 1 impression and `grpo` 1.
4. **zh `fastapi-race-condition` had not been re-crawled** (last crawl 2026-12-03, refresh 2026-12-06), so its numbers do not
   measure the refresh.
5. **`coding-agents-spend-your-money`:** en 1 / 432 / 0.23% / 6.5, zh 0 / 81 / 0% / 9.5. en meets the one-time title rule on
   paper; recommendation: do not change the title now.

## 1. Blog Refresher Batch 1

Refreshed 2026-12-06 (commit 3fc510d). The change set is in `log.md`.

### Windows

| Name | Dates | Days |
|---|---|---|
| Baseline 90 (window of the 2026-11-24 report) | 2026-08-24 to 2026-11-21 | 90 |
| Before 19 (same length as After) | 2026-11-17 to 2026-12-05 | 19 |
| After 19 | 2026-12-07 to 2026-12-25 | 19 |

After is 19 days, not 21, because of the GSC lag and because the refresh day is left out. It also contains the December 2026
core update, the 2026-12-11 step drop and the run-up to Christmas (`2026-12-26-gsc-monthly-drop-investigation.md`), so read it
against the control, not alone.

### Pages

| Page | Baseline 90 | Before 19 | After 19 | Last crawl |
|---|---|---|---|---|
| zh `paper-intro/dpo` | 67 / 4,965 / 1.35% / 12.3 | 13 / 1,050 / 1.24% / 11.4 | 13 / 819 / 1.59% / 11.2 | 2026-12-22 |
| en `paper-intro/dpo` | 1 / 236 / 0.42% / 11.6 | 0 / 17 / 0% / 16.2 | 1 / 305 / 0.33% / 14.7 | 2026-12-15 |
| zh `ai-concept/dropout` | 44 / 3,666 / 1.20% / 11.9 | 5 / 659 / 0.76% / 6.8 | 8 / 977 / 0.82% / 6.9 | 2026-12-18 |
| en `ai-concept/dropout` | 4 / 1,701 / 0.24% / 12.2 | 1 / 1,025 / 0.10% / 11.1 | 6 / 1,238 / 0.48% / 8.8 | 2026-12-25 |
| zh `other/fastapi-race-condition` | 8 / 358 / 2.23% / 9.8 | 0 / 54 / 0% / 8.5 | 1 / 66 / 1.52% / 10.0 | **2026-12-03** |
| en `other/fastapi-race-condition` | 33 / 3,865 / 0.85% / 7.0 | 4 / 1,454 / 0.28% / 27.4 | 4 / 588 / 0.68% / 9.6 | 2026-12-21 |
| **All six** | 157 / 14,791 / 1.06% / 10.7 | 23 / 4,259 / 0.54% / 16.1 | **33 / 3,993 / 0.83% / 9.4** | |

All six are `Submitted and indexed`.

### Clicks per day against the control

Control: posts with impressions before 2026-11-17, without the batch, `yarn` and the two Mac posts that dropped on 2026-12-11.

| Set | Baseline 90 | Before 19 | After 19 | Before to after |
|---|---|---|---|---|
| Batch 1, six pages | 1.74 | 1.21 | 1.74 | +43% |
| Control zh | 12.46 | 12.42 | 9.05 | -27% |
| Control en | 4.46 | 5.42 | 4.05 | -25% |

### Registered queries (both languages; visible queries only)

| Query | Baseline 90 | Before 19 | After 19 |
|---|---|---|---|
| `dpo` | 32 / 1,724 / 1.86% / 6.0 | 7 / 470 / 1.49% / 5.9 | 7 / 373 / 1.88% / 6.6 |
| contains `dpo` and `ppo` | 1 / 19 / 5.26% / 23.6 | 0 / 3 / 0% / 9.3 | 0 / 1 / 0% / 4.0 |
| contains `grpo` | 0 / 0 | 0 / 0 | 0 / 1 / 0% / 3.0 |
| `dropout` | 22 / 890 / 2.47% / 8.0 | 3 / 274 / 1.09% / 7.2 | 2 / 402 / 0.50% / 7.7 |
| contains `single thread(ed)` | 0 / 58 / 0% / 5.5 | 0 / 9 / 0% / 7.1 | 0 / 7 / 0% / 3.0 |
| contains `thread` (fastapi page) | 1 / 226 / 0.44% / 6.4 | 1 / 34 / 2.94% / 6.9 | 1 / 40 / 2.50% / 4.3 |

### Reading

- **Too few clicks.** 23 against 33 clicks is within chance. At 1.74 per day the batch passes 60 clicks in the first half of
  January (inference), so the 2027-01-31 row should have enough.
- **The big position gain is mostly not a gain.** 16.1 to 9.4 comes largely from en `fastapi-race-condition` (27.4 to 9.6),
  whose Before window holds a burst of low-ranked impressions (442 on 2026-12-03 and 12-04). Its baseline position was 7.0.
- **`dropout` en is the clearest early mover**: 1 to 6 clicks and position 11.1 to 8.8. It is also the only page of the batch
  whose title changed. Six clicks prove nothing yet.
- **`dpo` (A5):** zh is flat in clicks on 22% fewer impressions. en went from about 1 impression a day to about 28 from
  2026-12-15, its last crawl date; the timing suggests the re-crawl (inference), and the position (14.7) is still too low
  for clicks.
- **`fastapi` (B4):** the wording moved up (`is fastapi single threaded` 7.1 to 3.0), still 0 clicks on 7 impressions. A
  direct answer in the snippet may satisfy the searcher without a click (inference).
- **Google has read the new sections.** Their "jump to section" links now get impressions: zh `DPO vs PPO（RLHF）vs GRPO 比較`
  47 at 5.2, zh `Dropout vs BatchNorm vs Weight Decay 比較` 57 at 5.3, en `Is FastAPI Single-Threaded or Multi-Threaded?` 66
  at 7.2. zh `fastapi` shows only old sections, which agrees with its crawl date.

**Decision:** no page change, no retitle. Judge at +56d (2027-01-31) and exclude zh `fastapi-race-condition` before its re-crawl
date. The owner can press Request indexing for `https://datasciocean.com/other/fastapi-race-condition/` in the GSC UI.

## 2. `paper-intro/coding-agents-spend-your-money`

Published 2026-12-06; window 2026-12-06 to 2026-12-25.

| Page | Clicks / impressions / CTR / position | Last crawl |
|---|---|---|
| zh | 0 / 81 / 0% / 9.5 | 2026-12-06 |
| en | 1 / 432 / 0.23% / 6.5 | 2026-12-15 |

- **en gained impressions after 2026-12-16**: 2 to 12 a day before, 30 to 50 a day since, at position 5 to 9.
- **Only 20 of the 432 en impressions show a query.** Those read like prompts typed to an assistant ("how much of coding agent
  cost is cache", "what actually drives the cost of a coding agent", a two-sentence question on cost per PR), mostly at
  position 1. Inference: part of these impressions come from AI search features, where a title earns few clicks.
- **zh:** the visible queries (`coder gf token`, `openagent 代币`) are about crypto tokens, another intent. Under 100
  impressions: recorded, no change.
- **Title rule:** en is over 100 impressions, inside the top 10 and at low CTR, so it qualifies for its one title change.
  Recommendation: **do not use it now.** The title "Coding Agent Token Cost: Where Your Money Goes" already leads with the
  concept phrase, and 95% of the impressions show no query to aim a new title at. The author decides; a change would be its
  own PR.

## 3. Limits

- With a page filter, country and device rows (and the `countries` filter) add up only to the visible-query rows (for this
  post 34 of 513 impressions), so they are not page totals. No Taiwan totals are given here for that reason.
- `data/gsc_hits.json` was not touched: it is the frozen pre-launch baseline (`docs/content-and-seo.md`), and the `seo` skill
  defines no other snapshot file. This report is the snapshot for the root `analytics` skill.
