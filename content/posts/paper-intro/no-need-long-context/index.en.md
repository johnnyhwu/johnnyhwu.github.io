---
title: "You Don't Need Long Context? NVIDIA Paper Audit"
subtitle: "Handoff compaction and selective file reading hold accuracy on frontier models—but the claimed 4–8× savings hinge on an 80% short-window discount APIs don't offer"
date: 2026-12-31T00:00:00+08:00
lastmod: 2026-12-31T00:00:00+08:00
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "A critical breakdown of NVIDIA's 'You don't need long context': 16K–48K windows with a 6-field handoff brief and selective file reading match full-history accuracy across 13 benchmarks, but 4–8× savings assume an 80% short-window discount. Includes two interactive simulators and a prefix-cache billing audit."
categories: ["paper-intro"]
tags: ["Agent Memory", "Agent Harness", "Prompt Caching", "Token Cost", "Coding Agent"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *You don't need long context* ([arXiv:2611.05306](https://arxiv.org/abs/2611.05306)) · Peter Belcak, Pavlo Molchanov et al. (12 authors, NVIDIA) · November 2026 · Preprint

Most agent tasks do not require a 256K context window. Across 13 benchmarks on Claude Opus 4.5 and GPT 5.6 Sol, NVIDIA shows 16K–48K windows with handoff compaction and selective file reading match full-history accuracy—but the headline 4–8× cost savings assume an 80% short-window discount that current APIs do not offer.

If you have built a coding agent or a document-analysis pipeline, the failure mode is familiar: ten tool calls in, the conversation history balloons; or a giant spec gets pasted in on turn one and eats the window immediately. The knee-jerk fix is switching to a larger-context model. NVIDIA's paper flips the question: do these tasks actually need long context in the first place?

Their intervention is strikingly plain—no fine-tuning, no new architecture. Everything lives in the [agent harness](/en/paper-intro/harness-design-coding-agents/): when a conversation nears its threshold, the model writes a structured **six-field handoff brief**, drops the old history completely, and starts fresh with `Task + Brief` (compaction). Long documents never enter the chat; they sit on disk for the agent to search with `grep` and bounded read windows.

{{< kpi-grid cols="4" >}}
{{< kpi label="16K vs 256K decode throughput" value="3.6×–7.0×" tone="blue" >}}
Measured on H100 with vLLM across three open-weight models when shrinking the window to 16K.
{{< /kpi >}}
{{< kpi label="Long-horizon drops > 2 pp" value="6 / 44" tone="emerald" >}}
Across 6 long-horizon benchmarks: 1 of 22 settings on Opus 4.5, 5 of 22 on GPT 5.6 Sol.
{{< /kpi >}}
{{< /kpi-grid >}}
{{< kpi-grid cols="2" >}}
{{< kpi label="Opus retail API bill (16K/12K)" value="1.3× (not 6.7×)" tone="amber" >}}
SWE-bench Verified drops from $420 to $312.65; the chart's 6.7× assumes an 80% short-window discount.
{{< /kpi >}}
{{< kpi label="GPT retail API bill (16K/12K)" value="+21% pricier" tone="rose" >}}
SWE-bench Verified rises from $167.68 to $203.12 at retail; the paper's chart shows 4.1× via the 80% discount.
{{< /kpi >}}
{{< /kpi-grid >}}

Below, we unpack why long context hurts hardware throughput, walk through the three history-management regimes, the six-field handoff prompt, and selective reading, then audit both the 13-benchmark accuracy claims and the real API bill once prefix-cache write premiums enter the picture.

## Why Does Long Context Cost So Much?

Long context drives up serving cost linearly per generated token because attention must reread the entire KV cache, while larger windows shrink GPU concurrency. On an H100 running vLLM across three open-weight models, shrinking the window from 256K to 16K raises decode throughput by 3.6× to 7.0×.

Every new token forces attention to read the **KV cache** of all prior tokens, so memory-bandwidth work scales linearly with depth. In cloud serving, a second penalty compounds it: reserving larger KV-cache footprints per request cuts the number of concurrent requests a single GPU can host, dragging total throughput down (standard [LLM serving physics](/en/ai-concept/vllm-agentic-serving/), though the paper measures the combined effect rather than isolating each term).

The authors benchmarked GLM 5.2, Kimi K2.6, and Qwen 3 Coder Next on H100 with vLLM, varying only the context window:

{{< image src="fig1-throughput-vs-window.png" alt="Decode throughput on H100 with vLLM for GLM 5.2, Kimi K2.6, and Qwen 3 Coder Next dropping sharply as the context window grows from 16K to 256K." caption="Figure 1 | Decode throughput falls steeply as the context window grows. Shrinking from 256K to 16K yields 3.6×, 5.6×, and 7.0× higher throughput across the three models. (Source: Figure 4 of the paper)" >}}

Flat-rate commercial APIs hide this cliff from callers because 16K and 256K tokens are billed at the same per-token price. For self-hosted GPU fleets or providers, however, the underlying compute gap is massive.

Defining "long" as ~256K and "short" as 16K–50K, the paper splits long context into two sources:

| Code | Source | Why context grows |
| --- | --- | --- |
| LCW1 | Long-horizon tasks | Each agent action appends tool calls and outputs to the conversation |
| LCW2 | Long-input tasks | Large documents are pasted directly into the initial prompt |

The paper's core move is **reducing LCW2 to LCW1**: save long inputs to disk and give the agent selective file-reading tools, turning document reading into a sequence of short actions. Solve long-horizon tasks in a short window (RQ1), and long-input tasks follow (RQ2)—then push the idea to the extreme of resetting after every single action (RQ3).

## What Is Context Compaction? FHA vs EoCC vs SAC

Context compaction asks the model to write a handoff state when history nears a cap, discard prior turns, and restart in a fresh conversation. Using a minimal bash-only agent, NVIDIA compares full-history accumulation (FHA), threshold-triggered compaction (EoCC), and single-action compaction (SAC).

Picture an on-call engineer filling up a notebook: before the shift ends, they write a crisp handoff sheet, and the next engineer works solely from `Original Ticket + Handoff` without inheriting the messy notebook. To prevent complex harness features from confounding the results, the authors deliberately use the barebones `mini-swe-agent` and its general-purpose cousin `mini-agent`—one tool (`bash`), one action per turn. Unlike tiered [context management](/en/ai-concept/context-management/) that keeps rolling middle summaries, compaction performs a clean shift change.

The three regimes differ only in how long old turns survive:

| Regime | Full Name | When compaction fires | Main trade-off |
| --- | --- | --- | --- |
| **FHA** | Full-History Accumulation | Never (baseline) | Context grows monotonically; KV cache and input tokens pile up |
| **EoCC** | End-of-Conversation Compaction | Once history crosses a threshold (e.g. 24K in `32K/24K`) | If writing the brief hits the 32K hard cap, the conversation terminates |
| **SAC** | Single-Action Compaction | After every single action and tool response | Requires two LLM calls per action (one to act, one to update state) |

{{< image src="fig2-context-regimes.png" alt="Side-by-side diagram of FHA, EoCC, and SAC showing exactly which messages sit in each conversation and where compaction splits the history." caption="Figure 2 | Messages inside each conversation under FHA, EoCC, and SAC. Notice on the right that SAC takes a second model round per action to update the semantic state. (Source: Figure 3 of the paper)" >}}

There is an irreversible catch: once compacted, the old conversation is truly discarded. Anything omitted from the handoff brief is gone forever. Section 3.1 mentions saving full history to disk for on-demand lookup, but the paper never tests that safeguard. That makes the brief's structure do-or-die.

## How Should a Handoff Brief Be Written vs a Summary?

A handoff brief should be written as an actionable shift report, not a chronological summary. Across every task type, the paper uses a single six-field compaction prompt—Goal, Confirmed Facts, Edits Made, Verification Log, Dead Ends, and Remaining Plan—and stores retrieval commands instead of copying truncated outputs.

Asking an LLM to "summarize the conversation so far" is the most common mistake. As Appendix A notes, generic summaries weight facts evenly and get hijacked by repetition: if an agent ran a failing test five times, a summary burns half its budget recounting test runs while burying the actual blockers.

The six-field prompt in Appendix G.1 is the single most immediately reusable artifact in the paper. Below is an illustrative example of fixing a timezone crash in `parse_date()`:

| Field | What to record | Illustrative example |
| --- | --- | --- |
| **1. Goal** | One line defining the target outcome | Make `parse_date('2024-01-01+08:00')` succeed with all existing tests passing |
| **2. Confirmed Facts** | Exact paths, commands, observations, and errors; separate verified facts from guesses | Crash at `utils/dates.py:42`; (unverified) format string may be missing `%z` |
| **3. Edits Made** | Which files changed, what changed, and verification status | Added `%z` branch in `dates.py`; not yet verified |
| **4. Verification Log** | Checks run, results, and active blockers | `pytest tests/test_dates.py`: 2 failures on timezone comparison |
| **5. Dead Ends** | Approaches tried and failed—never repeat these | Cannot switch to `dateutil`; environment blocks installing packages |
| **6. Remaining Plan** | Ordered next steps, next concrete command, and done criteria | Next: normalize tz in comparison; done when `test_dates` and repro script pass |

**Dead Ends** is the quiet MVP. Once old turns vanish, omitting failed attempts invites the next shift to walk straight back into the same wall. Equally important is **storing pointers, not blobs**: if tool output was truncated, record the exact command to fetch it again rather than paraphrasing fragments.

Explore how FHA, EoCC, and SAC trajectories diverge—and inspect each of the six brief fields versus a generic summary—in the interactive simulator below:

{{< widget name="context-regime-explorer" title="FHA vs EoCC vs SAC Trajectory & 6-Field Brief Explorer" hint="Toggle window/threshold presets and step counts to compare peak context and LLM calls, then inspect the 6-field brief vs a chronological summary." >}}

## Does Selective File Reading Beat Pasting Full Documents?

For very long documents, yes—but for shorter documents it can cost more tokens than pasting. Storing a 1M-character, 18,830-line grammar book on disk lets the agent read just 36 lines (0.2%) via `grep` and bounded reads, matching or beating full-paste accuracy on LOONG and AA-LCR, while 10K–100K documents often exceed full-paste length.

For long-input tasks (LCW2), the document never enters the prompt. It sits in the workspace, and the agent navigates it with standard Unix tools (`grep`, `sed`, `head`, `tail`) plus four lightweight helpers (Section 2.4.2, Appendix E):

| Tool | Role |
| --- | --- |
| `docs-list` | List available files in the workspace |
| `doc-stats` | Check file size and line counts |
| `doc-read` | Read a bounded window (6,000 chars default, 8,000 hard cap) with pagination hints |
| `doc-syn` | Generate synonym and variant search terms |

Appendix E.2 walks through a real example: translating a Kalamang sentence using an ~1M-character, 18,830-line grammar book. The agent runs `grep` for `kademor` (hitting line 3840), reads lines 3835–3870 with `doc-read` (36 lines), and answers. Even though `grep` scanned the whole file, only the matching line and a 36-line slice—roughly 0.2% of the book—ever entered the model's context.

Selective reading does not happen automatically. It takes **two guardrails working together**: a tool-level 8,000-character hard cap so the agent physically cannot dump a file into context, plus explicit system-prompt instructions to search entities first, read small slices, and avoid dumping full files.

Where does this stop paying off? Using Opus 4.5 on LOONG (48K/40K, 1,600 items), the authors plotted accumulated conversation length against raw document length:

{{< image src="fig5-loong-conversation-length.png" alt="Scatter plot of total conversation length vs document length on LOONG, with a dashed y = x equal-length reference curve." caption="Figure 3 | Accumulated selective-reading conversation length vs original document length on LOONG. Many 10K–100K items sit above the y = x line. (Source: Figure 8 of the paper)" >}}

The dashed curve is \(y = x\) (curved because the x-axis is logarithmic while the y-axis is linear). In the 10K–100K range, plenty of points land above \(y = x\): back-and-forth searching actually spent more context than pasting the document outright. When a file is modest in size, pasting it directly is often both simpler and cheaper.

## Does Short-Window Compaction Really Hold Accuracy?

On frontier closed models, accuracy mostly holds—largely because most benchmark items only trigger 0 to 2 compactions. Across 44 long-horizon settings on Opus 4.5 and GPT 5.6 Sol, only 6 drop by more than 2 percentage points, whereas smaller open-weight models degrade sharply or collapse under tight caps.

The main evaluation covers 13 benchmarks on Claude Opus 4.5 and GPT 5.6 Sol. Every \(\Delta\) accuracy figure below is `short-window accuracy minus full-history baseline` in percentage points (pp).

### RQ1 Long-Horizon: Steady Overall, Because Most Tasks Are Short

Six benchmarks—SWE-bench Verified, SWE-bench Multilingual, Terminal-Bench, FRAMES, BFCLv3, and \(\tau^2\)-bench—were tightened from 48K down to 16K (and 12K/8K on the last two):

{{< image src="fig3-long-horizon-results.png" alt="Delta accuracy and estimated cost savings for Claude Opus 4.5 and GPT 5.6 Sol across six long-horizon benchmarks as context limits tighten." caption="Figure 4 | Long-horizon results (RQ1): top rows show accuracy delta vs FHA; bottom rows show estimated cost-savings multiples. (Source: Figure 5 of the paper)" >}}

Accuracy does not fall off a cliff. Out of 22 settings per model, drops exceeding 2 pp occur once on Opus 4.5 (FRAMES at 24K: −3.7 pp) and five times on GPT 5.6 Sol (three on FRAMES, two on Terminal-Bench). FRAMES is the consistent soft spot—multi-hop evidence gathering is naturally where losing an unrecorded clue hurts most.

Why does overall accuracy stay flat? Look at how long the tasks actually are. On SWE-bench Verified with Opus 4.5, the median uncompacted trajectory is only 32K tokens, and even the longest hits 200K (Table 3). At a 48K cap, over half the tasks never touch the compaction threshold at all; only when tightened to 16K/12K does the median task compact. The flat average is carried by tasks needing **0 to 2 compactions**. How genuinely long tasks fare under repeated handoffs is hidden inside the aggregate—the paper never breaks results out by trajectory length.

{{< fold "Statistical noise check: how much does ±2–3 pp actually mean?" "info" >}}
The paper reports no repeated runs or confidence intervals. On a 500-item benchmark at 70% accuracy, the single-run standard error is roughly:

$$
\sqrt{\frac{0.7 \times 0.3}{500}} \approx 2\ \text{pp}
$$

Subtracting two runs roughly widens the standard error of the difference to ~3 pp (treating them as independent). Swings of ±2 to 5 pp—including settings where compaction appears to *improve* accuracy—sit largely inside sampling noise and should not be read as real capability gains.
{{< /fold >}}

### RQ2 Long-Input: Driven by Selective Reading, Not Compaction

In the long-input suite (mostly 16K cap), the median number of compactions is essentially 0 (Appendix F), meaning the gains in Figure 5 come almost entirely from selective file reading:

{{< image src="fig4-long-input-results.png" alt="Delta accuracy and estimated cost savings across seven long-input benchmarks comparing selective file reading against full-document pasting." caption="Figure 5 | Long-input results (RQ2): real-document benchmarks on top, synthetic needle-in-a-haystack benchmarks below. (Source: Figure 6 of the paper)" >}}

Separating real documents from synthetic needle-finding tasks—and computing **actual retail savings without any hypothetical discount** from Tables 11–17—gives a much clearer picture:

| Category | Benchmark | \(\Delta\) Accuracy (Opus / GPT, pp) | Actual Retail Savings |
| --- | --- | --- | --- |
| Real documents | LongBench v2 | −0.4 / +1.8 | Opus 1.5× cheaper; GPT 14% pricier |
| Real documents | LOONG (filings, papers) | ~+10 / +3 to +5 | ~2.6× to 4.4× |
| Real documents | AA-LCR (cross-doc reasoning) | +15 to +19 / +1 | ~1.8× to 3.5× |
| Synthetic needle | NIAH, RULER, Counting-Stars, BABILong | +4.6 to +40 | ~5× to 70× |

The three real-document rows are genuinely persuasive: aside from GPT on LongBench v2, they save real tokens while matching or improving accuracy. The synthetic needle row should **not** be extrapolated: `grep` trivially dominates keyword-overlapping needles (which the authors acknowledge for NIAH). Worse, NIAH, RULER, and BABILong run 500K–1M tokens—far past Opus's 200K window—yet the paper never states whether the full-history baseline was truncated or whether GPT's 1M mode was enabled. If the baseline never saw the answer span, part of the +40 pp jump is just truncation.

### RQ3 Single-Action Compaction (SAC) & Open-Weight Collapse

Pushing compaction to every turn (SAC) cuts peak conversation length from 130K–200K down to 15K–37K (up to ~12× smaller; median 7K–9K). Converting accuracy into solved items:

| Model / Benchmark | Items | Full History (FHA) | Single-Action (SAC) | Diff |
| --- | --- | --- | --- | --- |
| Opus / SWE-bench Verified | 500 | 70.0% (350) | 70.2% (351) | +1 |
| Opus / Terminal-Bench | 89 | 47.2% (42) | 51.8% (46) | +4 |
| GPT / SWE-bench Verified | 500 | 84.4% (422) | 82.4% (412) | −10 |
| GPT / Terminal-Bench | 89 | 87.6% (78) | 84.3% (75) | −3 |

On 89-item Terminal-Bench, 3–4 tasks is noise. On 500-item SWE-bench Verified, Opus is flat and GPT drops 10 tasks (−2 pp), still near the noise floor. Note that Table 2's "Best EoCC" column cherry-picks the highest of four EoCC settings, and SAC is never tested outside these two coding benchmarks.

Crucially, Appendix D (Tables 9–10) reveals that smaller open-weight models **lose accuracy sharply or collapse** when compacted too tightly. Never copy a 16K frontier threshold blindly onto a smaller model—benchmark your own model's floor first.

## Are the Claimed 4–8× Cost Savings Real on Current APIs?

Not on current flat-rate APIs. At official retail prices on SWE-bench Verified (16K/12K), Opus 4.5 drops only from $420 to $312.65 (1.3× cheaper) while GPT 5.6 Sol rises from $167.68 to $203.12 (21% pricier); the paper's 6.7× and 4.1× figures come mostly from assuming an 80% short-window discount.

This is the sharpest gap between headline and bill: accuracy is measured, but the **cost-savings multiples in Figures 4 and 5 are hypothetical** ("estimated optimized retail cost", Appendix B).

### Inside the 80% Discount Formula

The authors take the 256K-to-16K vLLM throughput ratio \(r_M = T_M(256\text{K}) / T_M(16\text{K})\) from Figure 1 (0.2772 for GLM, 0.1777 for Kimi, 0.1439 for Qwen), average and round to \(r = 0.20\), and linearly interpolate closed-model pricing by window cap \(W\):

$$
C^{\text{est}}(W) = C(W^{\max}) \left[ r + (1-r)\,\frac{\max(W, 16\text{K}) - 16\text{K}}{W^{\max} - 16\text{K}} \right]
$$

At \(W = 16\text{K}\), the bracket equals 0.2—slashing Opus 4.5's $25/M output price to $5/M (with input and cache prices discounted proportionally). Putting nominal retail bills next to the paper's chart makes the gap unmistakable (Table 3, SWE-bench Verified 16K/12K):

| Model | Retail API Bill: FHA → Compacted | Actual Retail Ratio | Paper Chart Multiple |
| --- | --- | --- | --- |
| Claude Opus 4.5 | $420.00 → $312.65 | 1.3× cheaper | 6.7× |
| GPT 5.6 Sol | $167.68 → $203.12 | **21% pricier** | 4.1× |

Check the arithmetic yourself: apply 0.2× to Opus's $312.65 and you get $62.53 (\(420 / 62.53 \approx 6.7\times\)); apply 0.2× to GPT's $203.12 and you get $40.62 (\(167.68 / 40.62 \approx 4.1\times\)). For those multiples to materialize in real life, three assumptions must all hold: window-tiered API pricing (does not exist today), identical cost curves for closed and open models (unverified), and full-window billing for the baseline (even though most baseline tasks are short). The one setting where the speedup is genuinely capturable is **self-hosted GPU serving** with a hard sequence cap.

### The Missing Line Item: Prefix-Cache Write Premiums

API users face a second friction: compaction fights **prefix caching**. Appending to a full history keeps the entire prefix warm; starting a fresh conversation with a new handoff brief invalidates everything after the task prompt and forces a rewrite—the exact billing dynamic we unpacked in [Harness Tax](/en/paper-intro/harness-tax/). Under [Anthropic's pricing](https://platform.claude.com/docs/en/about-claude/pricing), cache reads cost 0.1× base input, but 5-minute cache writes cost 1.25× and 1-hour writes cost 2.0×.

Table 3's own Opus 4.5 token counts (millions of tokens) expose the cache-hit loss:

| Token Category (Opus 4.5, SWE-bench Verified) | Full History (FHA) | Compacted (16K/12K) |
| --- | --- | --- |
| Cached input hits ($0.5/M) | 420.0M | 127.3M |
| Uncached fresh input ($5/M) | 20.0M | **28.3M** |
| Output ($25/M) | 4.4M | 4.3M |

Compaction slashes cheap cache reads while *increasing* expensive fresh input. The paper models only $5/M fresh and $0.5/M cached input, omitting write premiums entirely. Taking an upper bound (treating all fresh input as cache writes), 5-minute caching (+$1.25/M) moves Opus from $313 to $348 vs $445 FHA (still ~1.3× cheaper), while 1-hour caching (+$5/M) pushes compacted cost to $454 vs $520 FHA—squeezing the advantage down to ~1.1×. High-frequency SAC is the likeliest to turn net-negative on APIs, yet the paper reports zero token or cost numbers for SAC.

Test the exact numbers yourself below—switch between models, retail vs hypothetical discount pricing, and Anthropic cache-write tiers:

{{< widget name="compaction-cost-auditor" title="Compaction & Prefix-Cache Cost Auditor (SWE-bench Verified 16K/12K)" hint="Toggle between models, current flat-rate API vs the paper's r=0.20 discount, and Anthropic cache-write premiums to see where the 4–8× claim comes from." >}}

## Limitations and What to Actually Ship

Beyond the accuracy and billing caveats above, four open gaps limit blind adoption:

- **No ablation on the handoff prompt**: Appendix A claims the six-field brief beat summarization and message pruning, but reports zero comparative numbers.
- **No test of archival history lookup**: Saving discarded history to disk for fallback queries is proposed in Section 3.1, never evaluated.
- **No length-stratified breakdown**: Whether errors compound across 5–10+ compactions on truly long tasks remains unanswered.
- **Thinnest evidence for SAC**: Evaluated on only two coding benchmarks, with no cost data.

{{< admonition type="tip" title="Five practical takeaways for engineering teams" >}}
1. **Treat long context as a habit, not a hard requirement**: On frontier models, solid [context engineering](/en/ai-concept/context-engineering/) within 16K–48K and 0–2 handoffs handles most tasks without losing accuracy.
2. **Steal the six-field handoff brief**: Replace "summarize so far" with Goal, Confirmed Facts, Edits Made, Verification Log, Dead Ends, and Remaining Plan—especially **Dead Ends** and **retrieval commands** for truncated outputs.
3. **Prefer selective file reading for large documents**: Enforce it with both a tool-level character cap (e.g. 8,000 chars) and system prompt rules; for modest files (10K–100K), pasting directly is often cheaper.
4. **Keep "4–8× savings" out of API budgets**: Self-hosted vLLM deployments can capture the throughput gain; API teams should model their own traffic with prefix-cache write premiums included.
5. **Re-benchmark thresholds whenever you swap models**: Smaller open-weight models collapse under tight compaction thresholds that frontier models tolerate easily.
{{< /admonition >}}
