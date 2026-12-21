# SEO follow-ups

The to-do queue for checks that happen *after* something shipped. A `SessionStart` hook
(`.agents/skills/seo/scripts/due.py`) injects every row in **Open** whose date has arrived, so a
new session finds out without being told. Keep the table format: first cell is `YYYY-MM-DD`.

How to close a row: do the check (recipe in `.agents/skills/seo/SKILL.md`), move the row to
**Done** with the result in one line, and, for recurring kinds, add the next row to Open.

Kinds: `post` (one-off check on a new or edited article), `experiment` (readout of a change set),
`site` (recurring whole-site measurement).
Cadence for new posts: `post` rows at 1 week (indexed?) and 3 weeks (impressions, position, CTR).
Recurring: `site` baseline monthly, never-crawled pages monthly.

## Open

| Due | Kind | Item | How |
|---|---|---|---|
| 2026-12-28 | post | `ai-concept/agent-self-evolution-blind-gate` indexed? | `batch_url_inspection` on zh and en; if not indexed, tell the author (only the GSC UI can request indexing) |
| 2027-01-11 | post | `ai-concept/agent-self-evolution-blind-gate`: impressions, position, CTR | post check; pre-publish GSC checks skipped (no GSC MCP tools in the publishing session; `suggest.py` ran: en demand on 'self evolving agent(s)' + survey/skills/framework/benchmark/harness and 'self improving agent(s)' + loop/harness/skill, so the en title leads with 'Self-Evolving Agents'; zh 「agent 自我演化」 has no demand, 「prompt 優化」 has generic tool intent, so the zh title keeps 'Prompt' and adds 'Self-Evolving Agent'); under about 30 impressions means record it and do not tweak the title |
| 2026-12-25 | experiment | A6 English-title batch: 56-day readout and decision on the other ~90 titles | same report; `fastapi-race-condition` was rewritten 2026-12-06 and the `mem0` en body was refreshed 2026-12-21 (title and description unchanged), so read the batch with and without them, and end the `mem0` window at 2026-12-20 (first readout: `reports/2026-12-21-followups-and-refresher.md`); a flat result means drop the remaining titles |
| 2026-12-23 | site | Monthly baseline: last 90 days vs the 90 before, against `reports/2026-11-24-monthly-baseline.md` | site baseline plus movers check; save a new dated report; ask the author the decisions still open in `plan.md` G3 |
| 2026-12-23 | site | B3 never-crawled posts: last-crawled dates for the 9 URLs not indexed on 2026-11-24 | `batch_url_inspection`; list in `reports/2026-11-24-monthly-baseline.md` |
| 2026-12-22 | post | `ai-concept/jev-overview` (zh): movers check, clicks 22 to 4 and impressions 1,154 to 348 at the same position (28 days to 2026-11-21) | post check; same position means demand changed, so record it; do not change the page from this alone |
| 2026-12-22 | post | `paper-intro/vision-as-a-tool`: impressions, position, CTR | post check; pre-publish GSC checks skipped (`suggest.py` ran: 'vision as a tool' completes to the paper's full title, 'VHarness' only collides with generic 'harness'); under about 30 impressions means record it and do not tweak the title |
| 2026-12-27 | experiment | Blog Refresher Batch 1 (`paper-intro/dpo`, `ai-concept/dropout`, `other/fastapi-race-condition`): +21d readout | compare clicks, CTR, position on `dpo`/`dpo ppo`/`grpo vs dpo`, `dropout`, and `is fastapi single threaded` vs 2026-11-24 baseline; do not judge under ~60 cumulative clicks |
| 2027-01-31 | experiment | Blog Refresher Batch 1 (`dpo`, `dropout`, `fastapi-race-condition`): +56d final readout | full 56-day verdict on A5, B4, and `dropout` refresh; record outcome in `seo/plan.md` |
| 2026-12-27 | post | `paper-intro/coding-agents-spend-your-money`: impressions, position, CTR | post check; pre-publish GSC checks skipped (`suggest.py` ran: no demand for the paper title; concept demand on 'coding agent token usage/efficiency', 'agent token cost' (claude code / cursor / copilot variants), 'swe-bench verified 是什麼'); under about 30 impressions means record it and do not tweak the title |
| 2027-01-02 | post | `ai-concept/always-on-agents`: impressions, position, CTR | post check; pre-publish GSC checks skipped (`suggest.py` ran: en demand on 'always-on agents anthropic/claude', 'building always on agents', 'how always on agents work', 'always-on agent architecture', 'persistent agents langchain/claude/openclaw'; zh「常駐 agent」has no demand, so zh title leads with 'Always-on Agent 是什麼'); under about 30 impressions means record it and do not tweak the title |
| 2027-01-11 | experiment | Blog Refresher Batch 2 (`other/pytorch-apple-silicon-m1-gpu`, `ai-concept/llm-fine-tuning-rlhf`, `paper-intro/mem0`; refreshed 2026-12-21): +21d readout | compare with the 28 days to 2026-12-18 (clicks / impressions / position / CTR): pytorch en 25 / 2,648 / 10.0 / 0.94%; rlhf zh 6 / 589 / 6.7 / 1.02% and en 4 / 1,934 / 10.8 / 0.21%; mem0 zh 6 / 654 / 7.4 / 0.92%. Queries: `pytorch on apple silicon`, `does pytorch work on apple silicon`, `pytorch mps vs cuda`, `pytorch_mps_high_watermark_ratio`; `sft`, `sft llm`, `sft rlhf dpo`; `mem0`, `mem0 介紹`. Titles changed on pytorch (both), rlhf (both) and mem0 zh; mem0 en title and description unchanged (A6). Check the pages were re-crawled first; do not judge under ~60 cumulative clicks |
| 2027-02-15 | experiment | Blog Refresher Batch 2 (`pytorch-apple-silicon-m1-gpu`, `llm-fine-tuning-rlhf`, `mem0`): +56d final readout | full 56-day verdict against the same baseline; also recheck that the PyTorch version, macOS and Python requirements in the pytorch post are still current; record the outcome in `seo/plan.md` |
| 2027-01-11 | post | `paper-intro/skillzip` en: has Google re-crawled it since the 2026-11-14 title change (last crawl 2026-10-26 when checked on 2026-12-21)? | `batch_url_inspection`; if re-crawled, compare impressions, CTR and position from the crawl date with the baseline (121 impressions, 0 clicks, position 6.8). Do not tweak the title again |
| 2026-12-28 | post | `paper-intro/harness-tax` (PR opened 2026-12-21): is it indexed and crawled? | `batch_url_inspection` on the zh and en URLs; pre-publish GSC checks were skipped (no gsc MCP tools in the session) |
| 2027-01-11 | post | `paper-intro/harness-tax`: impressions, position, CTR | post check; pre-publish GSC checks skipped (`suggest.py` ran: 'harness tax paper/arxiv/github' exists but collides with a tax-services firm ('login', 'client portal'); concept demand on 'agent harness 是什麼', 'claude code vs codex vs pi', 'coding agent harness benchmark'); under about 30 impressions means record it and do not tweak the title |
| 2026-12-28 | post | `ai-concept/agent-permissions-pre-execution-gate` (synthesis; PR opened 2026-12-21): is it indexed and crawled? | `batch_url_inspection` on the zh and en URLs; pre-publish GSC checks were skipped (no gsc MCP tools in the session) |
| 2027-01-11 | post | `ai-concept/agent-permissions-pre-execution-gate`: impressions, position, CTR | post check; pre-publish GSC checks skipped (`suggest.py` ran: zh demand on 'ai agent 權限管理', 'ai agent 安全性／安全治理'; en demand on 'ai agent guardrails framework/example', 'agent permissions claude', 'agent harness vs guardrail'; 'pre-execution check agent' and 'agent tool call approval' have no suggestions); under about 30 impressions means record it and do not tweak the title |

## Done

| Done | Kind | Item | Result |
|---|---|---|---|
| 2026-12-21 | experiment | A6 English-title batch: first readout | 2026-10-30 to 2026-11-26: en 34 clicks / 5,713 impressions / CTR 0.60% / position 10.2 vs baseline 29 / 8,366 / 0.35% / 8.8. Under 60 clicks, so no verdict; wait for the 2026-12-25 row. All six pages re-crawled since the change. `reports/2026-12-21-followups-and-refresher.md` |
| 2026-12-21 | post | `paper-intro/skillzip` en after the 2026-11-14 title change | 2026-11-14 to 2026-12-21: en 3 clicks / 294 impressions / position 18.7 / CTR 1.02% vs baseline 0 / 121 / 6.8. Last crawled 2026-10-26, before the change, so this does not measure the new title; recheck row added, no tweak |
| 2026-12-21 | post | `paper-intro/context-language-models` | 2026-11-10 to 2026-12-21: zh 1 / 181 / 8.0 / 0.55%; en 2 / 849 / 11.3 / 0.24%. zh meets the one-time title rule; reported to the author, not changed |
| 2026-12-21 | post | `paper-intro/jevact` | 2026-11-11 to 2026-12-21: zh 1 / 89 / 6.5 / 1.12%; en 3 / 99 / 14.2 / 3.03%. Each under 100 impressions; recorded, no title change |
| 2026-12-21 | post | `paper-intro/jev-mem` | 2026-11-13 to 2026-12-21: zh 6 / 327 / 7.6 / 1.83%; en 3 / 403 / 13.5 / 0.74%. Demand on `jev agent memory (architecture)`; zh is a borderline title-rule case, reported, not changed |
| 2026-12-21 | post | `paper-intro/decision-rag` | 2026-11-15 to 2026-12-21: en 21 / 595 / 7.9 / 3.53%; zh 4 / 348 / 9.9 / 1.15%. Strongest of the batch (`decision rag` 10 clicks at 4.0); zh is a borderline title-rule case, reported, not changed |
| 2026-12-21 | post | `paper-intro/skill-state` indexed? | zh and en Submitted and indexed, last crawled 2026-12-16 |
| 2026-12-21 | post | `paper-intro/skill-state` | 2026-11-23 to 2026-12-21: zh 1 / 37 / 5.9 / 2.70%; en 0 / 41 / 8.1. Little demand; recorded, no title change |
| 2026-12-21 | post | `paper-intro/is-bash-all-you-need` indexed? | zh and en Submitted and indexed, last crawled 2026-12-15 |
| 2026-12-21 | post | `paper-intro/is-bash-all-you-need` | 2026-11-19 to 2026-12-21: zh 9 / 115 / 6.2 / 7.83%; en 4 / 670 / 8.7 / 0.60%. en meets the one-time title rule, but its top queries are `bash vs openai api` (another intent); reported, not changed |
| 2026-12-21 | post | `paper-intro/videojev` indexed? | zh and en Submitted and indexed, last crawled 2026-12-16 |
| 2026-12-21 | post | `paper-intro/videojev` | 2026-11-27 to 2026-12-21: zh 0 / 70 / 6.2; en 0 / 140 / 8.7. en meets the one-time title rule (`videojev` 52 impressions at 7.5, 0 clicks); reported, not changed |
| 2026-12-21 | post | `paper-intro/vision-as-a-tool` indexed? | zh and en Submitted and indexed, last crawled 2026-12-15 (zh) and 2026-12-16 (en) |
| 2026-12-21 | post | `paper-intro/coding-agents-spend-your-money` indexed? | zh and en Submitted and indexed, last crawled 2026-12-06 (zh) and 2026-12-15 (en) |
| 2026-12-21 | post | `ai-concept/always-on-agents` indexed? | zh and en Submitted and indexed, last crawled 2026-12-12 (zh) and 2026-12-15 (en) |
| 2026-11-24 | post | `paper-intro/decision-rag` indexed? | zh and en Submitted and indexed, last crawled 2026-11-15 |
| 2026-11-24 | post | `paper-intro/jev-mem` indexed? | zh and en Submitted and indexed, last crawled 2026-11-15 |
| 2026-11-24 | post | `paper-intro/tasteful-agent` | 2026-11-01 to 2026-11-24: zh 0 clicks / 53 impressions / position 10.1; en 0 / 50 / 7.2. Each over 30 but under 100 impressions; recorded, no title change |
| 2026-11-24 | post | `ai-concept/subagent-fold` | 2026-11-01 to 2026-11-24: zh 8 / 141 / 4.9 / 5.7%; en 1 / 424 / 8.2 / 0.24%. The en page meets the one-time title rule, but its impressions are the exact title of the Anthropic post it discusses (searchers want the original); reported to the author, left for a separate PR on request |
| 2026-11-24 | site | Monthly baseline | `reports/2026-11-24-monthly-baseline.md`: 90 days to 2026-11-21, 1,853 clicks (+65% vs the 90 before, +20% vs the October baseline), 192,338 impressions (-11%, US), Taiwan 1,145 clicks at 6.3; 25 posts in the window. Movers: `jev-overview` (row added) |
| 2026-11-24 | site | B3 never-crawled posts | 7 of 16 URLs now indexed; 5 discovered-not-indexed (the `python-function` series), 4 unknown to Google though in the sitemap |
| 2026-11-16 | post | `paper-intro/llm-as-a-verifier` | checked 2026-11-19 (2026-10-27 to 2026-11-19): zh 4 clicks / 113 impressions / position 6.6 / CTR 3.5%; en 0 / 26 / 9.5. Up from the baseline (zh 24 impressions); en still under 30, recorded, no title change |
| 2026-11-16 | post | `paper-intro/procedural-graphs` | checked 2026-11-19 (2026-10-26 to 2026-11-19): zh 5 / 182 / 6.3 / 2.7%; en 0 clicks / 141 impressions / position 5.4. The en page meets the one-time title-adjustment rule (over 100 impressions, top 10, CTR 0); reported to the author, left for a separate PR on request |
| 2026-11-17 | post | `paper-intro/context-language-models` indexed? | checked 2026-11-19: zh and en Submitted and indexed, last crawled 2026-11-11 |
| 2026-11-17 | post | `paper-intro/wikiskill` | checked 2026-11-19 (2026-10-27 to 2026-11-19): zh 16 / 126 / 4.9 / 12.7%; en 9 / 231 / 6.7 / 3.9% vs baseline en CTR 1.4% at 7.3. Direction positive, but 25 clicks total is under 60, so no verdict |
| 2026-11-18 | post | `paper-intro/evoontology` | checked 2026-11-19 (2026-10-27 to 2026-11-19): zh 8 / 113 / 6.5 / 7.1%; en 0 / 84 / 7.5. Recorded, no title change |
| 2026-11-18 | post | `paper-intro/jevact` indexed? | checked 2026-11-19: zh and en Submitted and indexed, last crawled 2026-11-15 and 2026-11-16 |
| 2026-11-11 | post | `paper-intro/skillzip`: impressions, position, CTR | 2026-10-21 to 2026-11-11: zh 101 impressions, 3 clicks (CTR 3.0%), position 6.4; en 121 impressions, 0 clicks, position 6.8. Over 100 impressions at position under 10 with en CTR 0, so the en title qualifies for its one adjustment; only 9 impressions show a query (skillzip, skill zip). Not changed in this session: a title change is its own PR, on the author's go-ahead |
| 2026-11-10 | post | `paper-intro/evoontology` indexed and crawled check | zh and en both PASS, submitted and indexed, last crawled 2026-10-28 |
| 2026-11-10 | post | `paper-intro/tasteful-agent` indexed and crawled check | zh and en both PASS, submitted and indexed, last crawled 2026-11-03 |
| 2026-11-10 | post | `ai-concept/subagent-fold` indexed and crawled check | zh and en both PASS, submitted and indexed, last crawled 2026-11-03 (zh) and 2026-11-04 (en) |
| 2026-11-03 | post | `paper-intro/llm-as-a-verifier` re-crawl check | both indexed (PASS); en re-crawled 2026-10-30 (after the 2026-10-26 re-publish), zh last crawled 2026-10-17, so the zh page is not yet re-crawled with the new title; the owner can press Request indexing on the zh URL |
| 2026-11-03 | post | `paper-intro/procedural-graphs` indexed and crawled check | zh and en both PASS, submitted and indexed, last crawled 2026-10-27 |
| 2026-11-03 | post | `paper-intro/wikiskill` re-crawl check | both indexed (PASS); zh re-crawled 2026-11-01 (after the 2026-10-27 re-publish), en last crawled 2026-10-12, so the en page is not yet re-crawled with the new title; the owner can press Request indexing on the en URL |
| 2026-10-28 | post | `paper-intro/skillzip` indexed and crawled check | zh and en both PASS, submitted and indexed (last crawled zh 2026-10-27, en 2026-10-26) |
| 2026-10-26 | post | `paper-intro/many-shot-cot-icl` first performance check (2026-09-16 to 2026-10-26) | zh 65 impressions, position 9.1; en 40 impressions, position 8.4; 0 clicks. Each page is under 100 impressions and clicks are far under 60, so no title change; recheck with the next `site` baseline row |
