# Due follow-ups, A6 first readout and refresher candidates, 2026-12-21

Property `sc-domain:datasciocean.com` (URL Inspection: `https://datasciocean.com/`), Search Console API with the
service account, read-only, web search, page rows without `#fragment`. Post checks run from the publish (or change) date
to 2026-12-21; the last 2 to 3 days are incomplete. The 15 closed rows are in `followups.md`.

## A6 English-title batch: first readout

All six English pages were crawled after the 2026-10-23 change (latest crawls 2026-12-04 to 2026-12-19).

| Window | EN clicks | EN impressions | EN CTR | EN position | CTR at the baseline page mix | ZH clicks | ZH CTR | ZH position |
|---|---|---|---|---|---|---|---|---|
| Baseline 2026-09-25 to 2026-10-22 | 29 | 8,366 | 0.35% | 8.8 | 0.35% | 60 | 2.18% | 6.1 |
| First 28 days, 2026-10-30 to 2026-11-26 | 34 | 5,713 | 0.60% | 10.2 | 0.67% | 50 | 1.70% | 5.0 |
| So far, 2026-10-30 to 2026-12-18 | 50 | 11,377 | 0.44% | 13.1 | 0.48% | n/a | n/a | n/a |

- **No verdict yet.** 34 clicks is under the 60-click floor. CTR moved up, but by about five clicks, and part of the gain
  faded in the longer window while the position got worse. Leave the other ~90 titles alone.
- The gain is two pages: `what-is-computer-architecture` (0.23% to 0.71%) and `claude-code` (0.64% to 1.20%). `mem0` and
  `fastapi-race-condition` went down; `sparse-upcycling` still has 0 clicks.
- For the 2026-12-25 readout: `fastapi-race-condition` was rewritten on 2026-12-06 (Refresher Batch 1), so report the batch
  with and without it. The baseline re-pulled today is slightly larger than the one recorded in October (8,366 vs 8,248).

## Posts that meet the one-time title rule (over 100 impressions, position 10 or better, low CTR)

Reported only; no title was changed.

| Page | Clicks / impressions / position / CTR | Read |
|---|---|---|
| en `is-bash-all-you-need` | 4 / 670 / 8.7 / 0.60% | Top queries are `bash vs openai api` and `openai api vs bash` (257 impressions, 0 clicks): a different intent, so a title change may not help |
| en `videojev` | 0 / 140 / 8.7 / 0% | `videojev` itself has 52 impressions at 7.5: name searchers see us and do not click. Best title candidate |
| zh `context-language-models` | 1 / 181 / 8.0 / 0.55% | Few visible queries |
| zh `decision-rag` | 4 / 348 / 9.9 / 1.15% | Borderline position |
| zh `jev-mem` | 6 / 327 / 7.6 / 1.83% | Borderline CTR |

`en/paper-intro/skillzip` had its title changed on 2026-11-14, but URL Inspection gives 2026-10-26 as its last crawl, so Google
had probably not read the new title. Its numbers do not measure the change; a recheck row was added.

## Site, last 28 days (2026-11-21 to 2026-12-18) vs the 28 before

Clicks 618 vs 663 (-7%), impressions 91,961 vs 57,122 (+61%). `en/other/yarn` alone added 8,785 impressions and 6 clicks.

| Page | Clicks | Impressions | CTR | Position | Clicks before |
|---|---|---|---|---|---|
| `en/other/beautify-terminal-on-macos` | 64 | 1,661 | 3.85% | 9.8 | 48 |
| `other/what-is-computer-architecture` | 39 | 1,808 | 2.16% | 5.0 | 39 |
| `en/other/pytorch-apple-silicon-m1-gpu` | 25 | 2,648 | 0.94% | 10.0 | 31 |
| `ai-concept/subagent-fold` | 19 | 408 | 4.66% | 6.1 | 7 |
| `paper-intro/dpo` | 18 | 1,468 | 1.23% | 12.8 | 23 |
| `ai-concept/vllm-semantic-router` | 17 | 223 | 7.62% | 6.4 | 23 |
| `en/paper-intro/decision-rag` | 15 | 402 | 3.73% | 9.1 | 6 |
| `en/paper-intro/wikiskill` | 12 | 560 | 2.14% | 13.0 | 11 |
| `ai-concept/dropout` | 11 | 1,261 | 0.87% | 7.5 | 13 |
| `en/other/yarn` | 11 | 12,380 | 0.09% | 9.0 | 5 |
| `paper-intro/evoontology` | 11 | 266 | 4.14% | 7.5 | 10 |
| `ai-concept/bias-variance-tradeoff` | 10 | 551 | 1.81% | 6.8 | 15 |

Movers for the 2026-12-23 monthly row to pick up (clicks): zh `beautify-terminal-on-macos` 18 to 7, zh `sag` 18 to 4, zh
`wikiskill` 18 to 7, zh `basic-probability-joint-marginal-conditional` 12 to 1, `en/paper-intro/memgpt` 12 to 1.

## Blog Refresher candidates

Filter: impressions over 100, CTR under 2%, position 5 to 15, same 28 days: 103 pages. Excluded: A2 head queries (`dpo`,
`dropout`, `what-is-computer-architecture`), posts published, refreshed or retitled in the last 56 days, exact-title paper queries
(A4), and `google-colaboratory` (3,317 of its 4,271 impressions are the navigational query `google colab`).

| # | Post | Evidence | Gap to fill |
|---|---|---|---|
| 1 | `other/pytorch-apple-silicon-m1-gpu` (en) | 25 / 2,648 / 10.0 / 0.94%; position was 6.6 the 28 days before at similar impressions. 90 days: `pytorch on apple silicon` 71 at 6, `does pytorch work on apple silicon` 36 at 6 | Untouched since 2023-05: installs a nightly build on Python 3.8. Needs a stable install path, a direct answer to "does PyTorch work on Apple Silicon", MPS vs CUDA / CPU / MLX, and `PYTORCH_MPS_HIGH_WATERMARK_RATIO` (all in autocomplete) |
| 2 | `ai-concept/llm-fine-tuning-rlhf` (zh and en) | zh 6 / 589 / 6.7 / 1.02%, Taiwan 178 impressions; en 4 / 1,934 / 10.8 / 0.21%. 90 days zh: `sft llm` 83 at 2, `sft` 57 at 6, `sft rlhf` 31 at 2 | No "SFT 是什麼" direct answer or SFT vs RLHF vs DPO table (autocomplete: `sft rlhf dpo`, `… grpo`, `… rlaif`); link to the refreshed `dpo` post. The en title is far over 52 characters |
| 3 | `paper-intro/mem0` (zh first) | zh 6 / 654 / 7.4 / 0.92%, Taiwan 190 impressions; 90 days: `mem0` 1,822 at 7, `mem0 介紹` 73 at 1 | The zh title is the full paper name, with no 是什麼 or 介紹. Check the results page first (`mem0` may be navigational), and wait for the A6 readout on 2026-12-25, since the en page is in that batch |

Runner-up: `en/other/yarn` (11 / 12,380 / 9.0 / 0.09%). The post does not cover Corepack, but impressions jumped from
3,595 and the queries include strings such as `yarn tutorial for remote workers`, which look automated (inference). Confirm the
demand lasts before spending a refresh on it.
