---
title: "Coding Agent Harness Design: Context, Plans, Bash"
subtitle: "Fix the execution substrate, change one component at a time: context management keeps runs alive rather than adding skill, and planning and tool interfaces flip with model capability"
date: 2026-12-22
lastmod: 2026-12-22
draft: false
difficulty: 4
url: "paper-intro/:contentbasename"
description: "A practical breakdown of 176 controlled coding-agent harness experiments: context management tiers T0–T4, update_plan planning, and bash-only vs. a structured tool set across 4 models. Includes an explorer for every measured setting and a context-budget simulator."
categories: ["paper-intro"]
tags: ["Agent Harness", "Coding Agent", "SWE-bench", "Token Cost"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *An Empirical Study of Harness Design for Coding Agents* ([arXiv:2609.20804](https://arxiv.org/abs/2609.20804)) · Run-Ze Fan, Zihao Zhang, Simin Ma, Yebowen Hu, Shouju Wang, Kaiqiang Song, Fei Liu, Hamed Zamani, Xiaoyang Wang (UMass Amherst, Zoom, Emory University, UNC Charlotte) · September 2026

Anyone who has shipped a coding agent has seen this: put the same model in a different scaffold and the score moves a lot; swap the model and the scaffold that used to work best drops to the bottom. In the meeting someone says "framework X is better", but nobody can say what is actually better about it: its context compression, its to-do list, or the tools it hands the model.

This paper takes the direct route. The authors write a modular **harness** from scratch (the software layer that turns a language model into an agent: the control loop, the tool interface and context management), pin the execution substrate, and switch one component at a time. The three components are **context management**, **task planning** and the **action space** (eight structured tools, or a single bash tool). The study covers 4 models, 2 long-horizon benchmarks and 4 context-window budgets: 176 settings in total.

{{< kpi-grid cols="4" >}}
{{< kpi label="Value of context management at 32k" value="+35.7 pp" tone="blue" >}}
On SWE-Bench, T1–T4 average this far above unmanaged T0; at 128k the gap is only +2.7.
{{< /kpi >}}
{{< kpi label="Staged T4 is cheapest" value="7 of 8" tone="emerald" >}}
Lowest cost in 7 of 8 model–benchmark panels, at accuracy comparable to the other tiers.
{{< /kpi >}}
{{< kpi label="Planning for the weak 30B model" value="13.6% → 25.2%" tone="amber" >}}
SWE-Bench success almost doubles; for strong models the same switch mainly cuts cost by about a third.
{{< /kpi >}}
{{< kpi label="Bash-only for the strong 550B model" value="Cost −53%" tone="rose" >}}
SWE-Bench success also rises 3.6 points; the same change costs 30B 15 points.
{{< /kpi >}}
{{< /kpi-grid >}}

The one-sentence conclusion: harness design is a **conditional systems problem**. Whether a component is worth enabling depends on model capability × task type × window budget; stacking every popular component does not make an agent better. Context management earns its keep mostly by preventing window overflow. Planning is a scaffold that stops weak models from quitting early and a brake that saves strong models money. A structured tool set protects models that are poor at the shell, while a strong, shell-fluent model does better and spends less with bash alone.

Below: how the experiment is built, how each component is implemented, the three experiments with their trajectory analysis, and a selection checklist you can take back to your own harness.

## What is a coding agent harness, and why can't bundle comparisons tell you how to design one?

A coding agent harness is the execution layer around a language model that lets it act repeatedly: it assembles each turn's input, parses and runs tool calls, appends results to the conversation history, and decides what to keep when that history gets too long. Whether a model fixes a GitHub issue depends on this layer as well as on the model.

The trouble is that most work evaluates the harness as a monolithic system. The paper cites an earlier cross-framework study (Cao et al., 2026): Claude-Opus-4.5 did best on OpenHands, while Claude-Sonnet-4.5 scored highest on SWE-Agent.

That kind of result gives an engineering team almost nothing to act on. The two frameworks differ in planning, tool interface and context compression, all interacting with the underlying model. Once mixed, you cannot attribute the gap to any component or predict whether it holds for another model. Execution-graded benchmarks such as SWE-Bench and Terminal-Bench score the *whole agent system*, so model capability, control loop, action interface and context strategy are blended into one number. Our post on [Harness Tax](../harness-tax/) looks at the same problem from the other side: it keeps the model fixed and swaps three production harnesses wholesale, finding that success barely moves while the bill differs by up to 5.1×.

This paper goes one level deeper: **fix the substrate, change one component at a time**, and watch how each effect varies with capability and window budget. The closest related work, Liu (2026), runs a full factorial design but studies prompt-level scaffolds on short-horizon reasoning with no window pressure. Dynamic approaches that train models with reinforcement learning to manage their own context are out of scope.

## Experimental design: a fixed substrate and three knobs

### A modular harness written from scratch

The authors build a lightweight ReAct-loop harness on LangGraph. A ReAct loop repeats "the model reasons and emits an action → the tool runs → the observation goes back to the model". The execution substrate (safety gates, post-edit diagnostics, stuck detection) never changes; only three components are switched independently:

- **Context management**: how history is compressed when it grows too long.
- **Planning**: whether the model maintains an explicit to-do plan.
- **Action space**: eight structured tools, or bash only.

The figure below puts the whole loop and the default T4 context-management flow together. The top row is the four steps of each turn; the bottom row is the compression flow that runs when history is nearly full.

{{< diagram desktop="diagrams/en/diagram-01-desktop.svg" mobile="diagrams/en/diagram-01-mobile.svg" caption="Figure 1 | The modular harness: ReAct execution loop (top) and the T4 staged context-management flow (bottom). (Concept diagram redrawn from Figure 2 and Algorithm 1 of the paper.)" >}}

Two details matter. First, the plan is injected while assembling each turn's input and never written into the history \(H\), so compression can never delete it; the planning section below comes back to this. Second, only the middle region \(M\) is compressed. The preamble and the latest turns stay verbatim, so the model never forgets the task and always sees exactly what it just did.

### Two model axes, two benchmarks, four windows

To see an effect change with capability you need a clean capability axis. The authors use three sizes from one family, Nemotron-3 (30B, 120B, 550B), and add Mistral-Medium-3.5-128B (written Mistral-3.5-128B in the tables) from another family to test whether the findings travel.

| Item | Setting |
| --- | --- |
| Benchmarks | SWE-Bench Verified (500 human-verified real GitHub issues, all Python), Terminal-Bench 2.1 (89 end-to-end command-line tasks) |
| Metrics | Task success rate, mean cost per task |
| Window budgets | 32k, 64k, 96k, 128k |
| Serving | SGLang locally, BF16, temperature 0, top-p 0.95, at most 16,384 output tokens per turn |
| Run limit | At most 300 steps per task; Harbor owns each task's container and verifier |

Costs use OpenRouter prices (checked August 2026), in USD per million tokens:

| Model | Input | Output |
| --- | --- | --- |
| Nemotron-3 30B | $0.05 | $0.20 |
| Nemotron-3 120B | $0.08 | $0.45 |
| Nemotron-3 550B | $0.50 | $2.20 |
| Mistral-Medium-3.5-128B | $1.50 | $7.50 |

### Where the 176 settings come from

Each model–benchmark pair runs 22 settings: five context-management tiers (T0–T4, explained next) × four windows = 20, all with planning on and the predefined tool set. Two more single-component ablations run at T4/128k: one with planning off, one with bash only. 22 × 4 models × 2 benchmarks = 176.

Keep one limitation in mind from the start: **planning and the action space are ablated only at T4/128k**. This is not a full factorial design.

### Telling real differences from noise

Each task runs once, so comparing two settings means paired outcomes on the same tasks. Success rates are compared with a **two-sided exact McNemar test**, which looks only at tasks where one setting succeeds and the other fails and asks whether the flips are lopsided. Because many comparisons run at once, the **Benjamini–Hochberg procedure** holds the false discovery rate at 0.05 (significant means adjusted \(q < 0.05\)), separately for three families: managed tier vs. T0, planning on vs. off, full tool set vs. bash only.

A success rate tells you which setting is better, not why. So every trajectory is annotated turn by turn, and findings like "stopped while still localizing" or "cut post-edit verification" come from these labels:

- **SWE-Bench**: each turn is Localize, Reproduce, Fix, Verify or Other.
- **Terminal-Bench**: each action gets one of 10 action types, grouped into Understand, Write Code, Verify and Other.
- **Earliest failure stage**: for unresolved SWE-Bench runs, the first stage that went wrong in the order file localization → line localization → patch → verify.

A few behavioral metrics recur below: **re-patches** (editing a file that was already edited), **runs that end without any edit**, and **largest single edit in lines**. Differences in success rate are given in percentage points (pp, absolute); cost changes are relative percentages.

{{< fold "Trajectory labels come from an LLM judge. Can we trust them?" "info" >}}
GPT-5.5 is the judge (reasoning effort high, temperature 0.6). To check it, three human annotators each labeled a disjoint third of 200 trajectories (not all three on all 200), 15,610 labeled units in total.

Raw human–judge agreement is 94.2%, with a weighted mean Cohen's \(\kappa = 0.929\) (\(\kappa\) is agreement after removing chance; 1 is perfect). By component, agreement ranges from 88.7% to 98.4% (\(\kappa\) 0.858 to 0.980). The weakest part is Terminal-Bench action labeling, at 79.8% to 97.3% (\(\kappa\) 0.758 to 0.965). That is solid enough for the mechanism analysis, though fine-grained Terminal-Bench proportions deserve some error margin.
{{< /fold >}}

## How the three knobs are implemented

### Context management: compress only the middle, three building blocks, five tiers

Long-horizon tasks have an obvious failure: every step appends tool output to the history, and after a few dozen steps the window is full. T0 (no management) simply errors out when that happens.

The harness first applies one unconditional guard: each tool output is truncated to 24k characters before it enters the history \(H\). Real compression happens once the history grows, with \(H\) split into three regions:

- **Preamble**: the task description and other opening content, always verbatim.
- **Recent window**: the latest turns, budgeted at 30% of the usable window with a floor of 2 turns, also always verbatim.
- **Middle region** (\(M\)): the only region that gets compressed.

Three composable mechanisms act on the middle region:

1. **Elision (M1)**: rule-based, no LLM call. Bulky tool outputs in the middle are replaced by a one-line stub and the original is dropped.
2. **Recall (M2)**: makes M1 reversible. Before replacement, the original is saved to an external store and the stub carries an `event_id`; the model can call `recall_event(id)` to get it back.
3. **Summarization (M3)**: a separate, tool-free LLM call (to the same model under test) incrementally folds the oldest middle events into a structured summary with seven fixed headings, inserted right after the preamble: Goal, Files touched, Done, Pending, Errors & fixes, Current state, Next step.

`recall_event` is easy to confuse with `read_file`. `read_file` reads the **current state** of a file on disk and feeds `file_state` tracking; `recall_event` returns an **old output from the conversation history**, which is useful for things that are hard or expensive to reproduce, such as the full log of a test failure from twenty turns ago.

The three mechanisms combine into five tiers:

| Tier | M1 elision | M2 recall | M3 summary | Trigger | Role |
| --- | --- | --- | --- | --- | --- |
| T0 | ✕ | ✕ | ✕ | — | Unmanaged baseline; overflow ends the run |
| T1 | ✓ | ✕ | ✕ | \(B_2\) (0.85) | Rule-based, lossy elision |
| T2 | ✓ | ✓ | ✕ | \(B_2\) (0.85) | Reversible elision (with `recall_event`) |
| T3 | ✕ | ✕ | ✓ | \(B_2\) (0.85) | LLM summarization only |
| T4 (default) | ✓ | ✓ | ✓ | \(B_1\) (0.60) → \(B_2\) (0.85) | Free elision first, summarize only if still over |

Thresholds are fractions of the usable window. T1–T3 each have a single action, so they fire only at the hard threshold \(B_2 = 0.85\). T4 works in two stages: above the soft threshold \(B_1 = 0.60\) it elides (M1) and offloads the originals (M2); only if usage is still above \(B_2 = 0.85\) does it pay for an M3 summary.

An illustrative number (our assumption, not the paper's data): with a 128k window, once history reaches about 77k tokens (0.60), T4 swaps old multi-thousand-token `grep` results and test logs in the middle for one-line stubs at zero inference cost. Only if it is still near 109k tokens (0.85) after that does it run an extra LLM summary.

{{< widget name="context-budget-sim" title="Context-budget simulator: how T0–T4 survive a long task" hint="Switch window and tier, then drag tool output per turn to see the curve and cost" >}}

Try a 32k window with T0 first: the curve hits the ceiling quickly and the run ends. Switch to T1 and usage saw-tooths along the 85% line. T3 pulls the curve down, but the "extra summary tokens" column jumps. T4 absorbs most of the growth with free elision, so it summarizes least and the main model reads the fewest tokens in total. That is the intuition behind the cost result in the next section.

{{< fold "A small inconsistency in the paper: can summarized events be recalled?" "info" >}}
According to the summary wrapper text and the `recall_event` tool description in the appendix, events folded away by M3 in T4 can also be recalled in full, not only outputs elided by M1. The appendix labels that wrapper "shared by T3 and T4", yet the tool table says `recall_event` is available only in T2 and T4. This barely affects the conclusions, because, as shown below, `recall_event` is almost never called.
{{< /fold >}}

### Planning: a persistent plan re-injected every turn

The paper's planning component is a **persistent planning scaffold** built around an `update_plan` tool. If you have read our [Plan-and-Act](../plan-and-act/) post, think of it as a lighter version: no separate planner model, just the same model maintaining a to-do list.

- **Where the plan lives**: only in harness memory. It is not written to disk and never accumulates in the persistent history \(H\). Each turn the harness serializes the current plan into a `<system-reminder>` block appended to the model input.
- **Mandatory opening move**: the system prompt requires that for any non-trivial task (three or more steps) the first action is `update_plan`. While the plan is empty, the harness keeps injecting a reminder.
- **Full overwrite**: every `update_plan` call resends the whole list and replaces the old one; there are no partial edits. Each item has `content` (imperative), `status` (`pending` / `in_progress` / `completed`) and `activeForm` (present continuous).
- **Discipline**: only one item may be `in_progress` at a time, and items are checked off as soon as they finish, not batched. The paper does not say whether code enforces this or it is prompt-only.

The paper does not explain why the plan stays out of the history or why updates overwrite the whole list. Plausible reasons: old plan versions would pile up in history and eat tokens (and could be deleted by compression), and full overwrites avoid partial diffs that point at the wrong index.

**An extension: where the dynamic plan sits affects the prefix cache.** This part is our own engineering inference; the paper does not discuss KV-cache hit rates at all. Still, the paper says later turns *append* the plan to the model input, which happens to be the most cache-friendly position.

An inference server's prefix cache (KV-cache prefix reuse) can only reuse a span that is identical from the very first token. With the plan at the tail, the next turn drops the old plan and appends a new one, while the system prompt, tools and the long history \(H_1 \dots H_{t-1}\) stay byte-identical and hit the cache; only the previous turn's single output \(\text{Response}_t\) is recomputed. Put the plan before the history instead, and every plan update invalidates the 30k–100k tokens of history behind it, so time to first token and cost both spike.

{{< diagram desktop="diagrams/en/diagram-02-desktop.svg" mobile="diagrams/en/diagram-02-mobile.svg" caption="Figure 2 | Prefix-cache coverage with the dynamic plan at the tail versus before the history. (Concept diagram of our own inference; the paper does not discuss the KV cache.)" >}}

Option A, on top, changes only the tail each turn. Option B, below, breaks the prefix at the front and recomputes everything after it. For a stricter append-only design, the plan state can ride in the `update_plan` tool result, or all dynamic reminders can be packed into a single tail block.

### Action space: eight predefined tools, or just bash

| | Predefined tool set | Bash-only interface |
| --- | --- | --- |
| Tools | Eight: `read_file`, `write_file`, `edit_file`, `list_files`, `glob_files`, `grep_text`, `web_fetch`, `bash` | Only `bash` (`/bin/sh -c` underneath), plus whichever auxiliary tools are on (`update_plan`, `recall_event`) |
| Parallelism | Up to eight read-only tools per turn | `bash` only |
| Edit safety | `file_state` tracking and automatic post-edit diagnostics | Skips read-before-write checks and automatic static diagnostics, so the prompt tells the model to read files back after editing |

`web_fetch` can download pages, but the tool set deliberately has no search engine, so the model cannot simply look up the GitHub PR that solves a SWE-Bench task.

Switching to bash-only is more than "fewer tools". The system prompt changes to a bash-specific version with an extra block on working with only a shell, and `file_state` tracking and post-edit diagnostics disappear too. This matters when reading the results: what is measured is the combined effect of a whole interface. Our [Is Bash All You Need?](../is-bash-all-you-need/) post asks the same question from another direction and makes a good companion.

{{< fold "The fixed execution substrate: guards shared by all 176 settings, worth copying" "abstract" >}}
These mechanisms never change across the 176 settings. They are not ablated, so the paper does not measure what each is worth; as engineering, the details are still worth a look.

1. **Four-part tool contracts and generated prompts**: tool descriptions follow When → Protocol → Error modes → Side effects (not every tool has all four; the bash-only `bash` description has no When section), point to each other and draw clear boundaries. Recoverable errors suggest a next step, for example "file too large, use `bash` with `head` or `sed`". The tool-rules block in the system prompt is generated from the live tool registry, so the rules the model sees always match the tools it has.
2. **`file_state` state machine and `full_read` guard**: `read_file` marks a file `full_read=True` only when `offset=1` and the read covers the whole file; a partial read does not unlock editing. A successful edit returns a unified diff and renews `file_state`. If the file was changed externally or by `bash`, a content-hash check blocks the edit and asks for a re-read; no-op edits with `old_text == new_text` are rejected too.
3. **Stuck detection that avoids false positives**: a repeat is "same tool name and byte-identical arguments", so paging with a new `offset` resets the count. After five in a row the harness injects one reminder, in two tones: "this keeps failing, change approach" and "this keeps succeeding, move on". Eight identical failing calls in a row end the run early. Permission denials do not count as failures.
4. **Overflow guards, permissions and instant diagnostics**: search tools silently skip `.git`, `__pycache__`, `.venv` and `node_modules`; `grep_text` also skips binaries and files over 10 MB. `bash` times out after 120 s by default (600 s max) and still returns partial stdout/stderr with `timed_out=True`. Permissions have three levels, Allow / Ask / Deny: `rm -rf`, `sudo`, `git push` and `git reset --hard` are denied by default, read-only commands like `git status`, `ls` and `cat` pass, and everything else is reviewed. After a Python file is edited, ruff or pyflakes runs automatically (falling back to a syntax check), so the model sees syntax errors and undefined names before spending a turn on tests.
{{< /fold >}}

## Experiment 1: context management mostly keeps runs from overflowing

### The tighter the window, the more it matters

The value of context management is defined as the mean success rate of T1–T4 minus T0, averaged over the four models. As the window grows from 32k to 128k, the gap shrinks steadily:

| Window budget | 32k | 64k | 96k | 128k |
| --- | --- | --- | --- | --- |
| SWE-Bench: managed tiers over T0 | +35.7 pp | +15.9 pp | +5.5 pp | +2.7 pp |
| Terminal-Bench: managed tiers over T0 | +9.5 pp | +7.5 pp | +4.8 pp | +2.8 pp |
| SWE-Bench: T0 overflow rate | 78.7% | — | — | 8.7% |
| Terminal-Bench: T0 overflow rate | 61.0% | — | — | 12.1% |

(The paper's main text gives T0 overflow only at the two ends.) The two trends move together: as T0 overflows less, the managed advantage shrinks. Every managed tier has a 0% overflow rate at every budget.

The 32k extreme says it best. On SWE-Bench, unmanaged T0 fails even the strong models: Nemotron-3 550B scores 6.4% and Mistral 12.6%, while with management (T1–T4) both land between 51% and 66%. At 128k the gap is small; for 30B, T0 is 24.8% and T4 is 25.2%.

{{< image src="fig3-success-vs-window.png" alt="Eight panels, one per model and benchmark (SWE-Bench Verified and Terminal-Bench), showing success rate against window budget from 32k to 128k: the black line is unmanaged T0, light-blue lines are T1 to T4 and the dark-blue line their mean; an orange curve on the right axis is the share of T0 runs lost to window overflow, falling as the window grows." caption="Figure 3 | Success rate and T0 overflow rate against window budget. (Paper Figure 3)" >}}

Compare the distance between the black line (T0) and the dark-blue line (mean of managed tiers) with the orange overflow curve: at 32k the lines are furthest apart and the orange curve is highest; toward 128k the orange curve falls and the black line catches up. The managed curves themselves are fairly flat, meaning **context management makes success much less sensitive to window size**.

The trajectory labels agree. At 32k, T0's median SWE-Bench trajectory is only 20–30 turns and most runs die while still localizing; with management, median length grows to roughly 50–180 turns and runs reach verification, with the order and mix of stages largely unchanged. At 128k the tiers look almost the same: 30B's median length is 39–42 turns, 550B's is 70–74, and re-patch counts differ by fewer than 2 per task.

In other words, context management lengthens the trajectory so the model lives long enough to edit and verify; it does not change how the model behaves. That is also why the next two experiments can safely sit at T4/128k. For a wider look at the trade-offs between keeping, offloading, compacting and dropping context, see our [AI agent context management](../../ai-concept/context-management/) post.

### T4 is cheapest: elide for free first, pay for summaries later

If T1–T4 all prevent overflow at similar accuracy, the next question is which one is most economical.

{{< image src="fig4-tier-success-cost.png" alt="Eight panels for four models on two benchmarks, with tiers T0 to T4 on the x-axis: each tier is a capsule spanning the minimum to maximum success rate across the four window budgets with a bar at the mean, so a taller capsule means more sensitivity to window size; T4 is shown in green; an orange line on the right axis is the mean cost per task over the four budgets." caption="Figure 4 | Success-rate range and mean cost per context-management tier. (Paper Figure 4)" >}}

Read two things here. Capsule height: T0's capsule is the tallest, so it is the most at the mercy of window size; T1–T4 are short and similar. The orange line: T4 is the cheapest in 7 of 8 model–benchmark panels.

Why is T4 cheaper? The authors break down actual context use and mechanism calls per tier.

{{< image src="fig5-compression-mechanisms.png" alt="Three panels, each curve the equal-weight mean over four models and two benchmarks, with window budget on the x-axis: (a) mean peak context as a share of the nominal window; (b) mean M1 elision and M3 summarization calls per task on a log scale; (c) mean cost per task." caption="Figure 5 | Peak context ratio, M1/M3 calls and cost per tier. (Paper Figure 5)" >}}

- **(a) Peak context**: at 32k, T1 and T2 trajectories still reach almost the full window, while T3 and T4 stay well below. T4 has the lowest mean peak ratio at every budget.
- **(b) Mechanism calls**: T4 calls M1 less often than T1 and T2 at 32k and 64k and stays similarly low at larger windows; it also calls M3 less often than T3 at every budget.
- **(c) Cost**: averaged over the eight model–benchmark pairs, T4 has the lowest mean cost per task at every budget.

The paper's explanation: T4's free M1 at the 0.60 soft threshold absorbs most of the growth, so many runs never reach the point where a summary is needed. Fewer expensive M3 calls means lower cost.

### M2 recall: almost never used, and no accuracy gain

T1 and T2 differ only by M2, which makes a clean comparison. The result is blunt:

- **No accuracy gain**: across 32 model × benchmark × window pairs, T2 wins 15, loses 14 and ties 3; the equal-weight mean difference is −0.36 points.
- **Almost never called**: of the 64 settings with M2 on (T2 and T4), 36 (56.3%) never call `recall_event`, and the median is 0. The equal-weight mean falls from 0.540 calls per task at 32k to 0.007 at 128k; the 16 T4/128k planning and action-space ablations record no calls at all.
- **Used almost only by the weak model**: calls cluster in the most pressured settings and come almost entirely from Nemotron-3 30B. Even its busiest setting (30B, Terminal-Bench, 32k, T2, 4.326 calls per task) scores 3.37 points below T1.

The paper concludes that lossless offloading adds a mechanism most models rarely use, and that retrieving elided observations does not reliably turn into solved tasks. Whether models re-read files with `read_file` instead of recalling is not analyzed.

{{< admonition type="tip" title="When is it still worth saving outputs to files? (our engineering inference)" >}}
In pure coding work the real state lives on disk and re-reading it is cheap, so you can skip a runtime `recall_event`. Saving outputs still pays off in two cases. One is observability and evaluation logs for humans, which you keep anyway. The other is tools that run slow database queries or call external APIs whose results cannot be reproduced: write the large result to a scratch file and let the model search it with the file tools it already knows.
{{< /admonition >}}

## Experiment 2: planning is a scaffold for weak models and a brake for strong ones

This experiment holds T4, 128k and the full tool set fixed and switches planning on or off. The SWE-Bench picture first:

| Model | SWE success (off → on) | SWE cost per task (off → on) | SWE median turns (off → on) | What happens in the trajectories |
| --- | --- | --- | --- | --- |
| Nemotron-3 30B | 13.6% → 25.2% (+11.6 pp) | $0.02 → $0.09 | 5 → 40 | No-edit exits 68.6% → 27.8%; stuck localizing 58.4% → 10.4% |
| Nemotron-3 120B | 46.6% → 44.0% (−2.6 pp, n.s.) | $0.25 → $0.34 | 27 → 33 | Transition zone; Terminal-Bench cost falls about 26% |
| Nemotron-3 550B | 67.8% → 65.8% (−2.0 pp) | $3.31 → $2.33 (about −30%) | 108 → 74 | Cuts redundant post-edit verification |
| Mistral-3.5-128B | 69.0% → 68.6% (−0.4 pp) | $4.65 → $3.14 (about −32%) | 68 → 53 | Same; Terminal-Bench cost falls even more, about 40% |

{{< image src="fig6-planning-on-off.png" alt="Two panels, success rate and mean cost per task, with a pair of bars per model: the hollow left bar is planning off and the filled right bar planning on, under T4, a 128k window and the full tool set." caption="Figure 6 | Absolute success rate and cost with planning on and off. (Paper Figure 6)" >}}

The standout is the 30B pair in the success panel: planning almost doubles it. In the cost panel, look at the two strong models on the right: the filled bars are clearly shorter, while accuracy barely moves.

Table 5 of the paper gives the relative change in turns, tool calls and mean input tokens per call when planning is switched on (TB = Terminal-Bench):

| Model | SWE turns | SWE tool calls | SWE input per call | TB turns | TB tool calls | TB input per call |
| --- | --- | --- | --- | --- | --- | --- |
| Nemotron-3 30B | +293.2% | +474.0% | +104.1% | +66.7% | +83.8% | +24.0% |
| Nemotron-3 120B | +20.1% | +42.7% | +10.3% | −15.0% | −23.1% | −12.0% |
| Nemotron-3 550B | −24.3% | −24.5% | −12.4% | +6.8% | +7.9% | −1.7% |
| Mistral-3.5-128B | −23.2% | −23.3% | −15.1% | −22.5% | −21.9% | −13.0% |

With planning on, 30B takes almost four times as many SWE-Bench turns and almost six times as many tool calls; Mistral goes down on all three metrics on both benchmarks; 550B drops clearly only on SWE-Bench, with little change on Terminal-Bench.

### Weak models: planning keeps them going until the first edit

With planning off, 30B's median SWE-Bench trajectory is just 5 turns; 68.6% of runs end without editing anything and 58.4% end while still localizing. With planning on, those fall to 27.8% and 10.4%.

Put plainly, 30B gives up too early. The mandatory opening plan and the per-turn plan reminder carry it through initial exploration to at least one edit attempt, and those extra turns are where the extra cost comes from. Terminal-Bench moves the same way: +4.5 points of success, about 75% more cost.

### Strong models: planning tells them when to stop

550B and Mistral go the other way. With planning on, 550B's median SWE-Bench trajectory shrinks from 108 to 74 turns, and Mistral's from 68 to 53. By stage, what gets cut is **mainly post-edit verification**, not localization or fixing; no-edit exits and file-localization failures barely change.

The paper suggests (as a hypothesis) that planning mainly improves strong models' stopping behavior: they already know how to edit, but keep re-verifying afterwards. It does not identify the mechanism; one plausible reading is that once every item on the list is checked off, the model is more willing to finish.

{{< image src="fig8-swe-trajectory-profiles.png" alt="Grid of SWE-Bench trajectory profiles with one column per model and one row per harness setting (planning on, planning off, bash only), all at T4 and 128k; stacked areas show the share of runs still active at each turn, colored by localize, reproduce, fix, verify and other, with a dashed line at the median trajectory length." caption="Figure 7 | SWE-Bench trajectory profiles across harness settings. (Paper Figure 8)" >}}

Both shapes are visible directly. In the 30B column, the planning-off row collapses within the first few turns, with the median at turn 5, while planning on stretches into a long tail. The 550B and Mistral columns go the other way: with planning on the dashed line moves left, and the band that disappears is mostly the late verification color.

### Mid-size models and Terminal-Bench: two forces pulling against each other

120B sits in a transition zone. Its SWE-Bench trajectory-length distributions with and without planning almost overlap and accuracy shows no consistent gain; its no-edit exit rate even rises from 15.6% to 24.4% with planning on. At mid capability, planning is not a simple win.

On Terminal-Bench, planning has two opposing effects at once: it lengthens runs that would have ended early and trims overly long tails. Whichever dominates sets the direction of cost:

| Model | Terminal-Bench cost change (off → on) | Main reason |
| --- | --- | --- |
| Nemotron-3 30B | about +75% | Prevents early exits, lengthens runs |
| Nemotron-3 120B | about −26% | Trims overly long tails |
| Nemotron-3 550B | about −3.6% | Exploratory tails shrink only a little |
| Mistral-3.5-128B | about −40% | Medium and long runs both get shorter |

On success, 550B and Mistral drop 1.1 and 2.2 points on Terminal-Bench, small decreases just as on SWE-Bench.

## Experiment 3: tool set or bash-only depends on the model and the task

Again at T4, 128k with planning on, this time comparing the full tool set with bash only:

| Model | SWE-Bench (all tools vs bash) | Terminal-Bench (all tools vs bash) | Key trajectory mechanism |
| --- | --- | --- | --- |
| Nemotron-3 30B | 25.2% ($0.09) vs 10.2% ($0.03) | 13.5% ($0.14) vs 3.4% ($0.02) | Bash-only: 66% of TB runs halt after calling tools that do not exist |
| Nemotron-3 120B | 44.0% ($0.34) vs 42.4% ($0.35) | 28.1% ($0.28) vs 23.6% ($0.41) | Tools win slightly with shorter runs (SWE mean 101 → 77 turns) |
| Nemotron-3 550B | 65.8% ($2.33) vs 69.4% ($1.11) | 44.9% ($2.43) vs 50.6% ($1.70) | Bash halves SWE cost; re-patches 4.6 → 1.5; largest edit 18 → 54 lines |
| Mistral-3.5-128B | 68.6% ($3.14) vs 45.4% ($1.72) | 37.1% ($2.22) vs 43.8% ($2.75) | Flips by task: even with all tools, 71.9% of its TB actions go through bash |

{{< image src="fig7-action-space.png" alt="Three panels comparing bash only with the full tool set under T4, 128k and planning on: (a) success rate, (b) mean cost per task, (c) share of tool calls issued through bash when the full tool set is available." caption="Figure 8 | Effect of the action space: success, cost and shell reliance. (Paper Figure 7)" >}}

Read (a) first, then (c). In (a), 30B collapses with bash only while 550B wins on both benchmarks with it. Panel (c) explains Mistral's flip: it already relies heavily on bash on Terminal-Bench.

### Weak models: the tool set is the only language they speak clearly

For 30B, the predefined tool set adds 15.0 points on SWE-Bench and 10.1 on Terminal-Bench.

The paper's explanation is that the action vocabulary a model learned in training has to match the harness interface. Without the predefined tools, 30B does not translate what it wants to do into bash commands; it falls back to the tool-calling patterns it learned and calls tools that do not exist in bash-only mode. The harness cannot execute them, and 66% of bash-only Terminal-Bench runs halt after such an out-of-schema call, with mean trajectory length falling from 71 turns to 15. On SWE-Bench, 75.4% of 30B's bash-only runs end without a single edit.

### Mid-size models: the tool set makes execution efficient

For 120B, the tool set's accuracy edge shrinks to 1.6 points on SWE-Bench and 4.5 on Terminal-Bench, but execution becomes leaner: mean trajectories fall from 101 to 77 turns (SWE-Bench) and from 96 to 70 (Terminal-Bench) at no extra cost. Unlike 30B, 120B does not score by running longer.

### Strong models: bash lets them do a big chunk in one go

At 550B the picture flips. Bash only raises success by 3.6 points on SWE-Bench and 5.6 on Terminal-Bench, cuts cost by 53% and 30%, and needs 32% and 24% fewer tool calls. For this model the predefined tools are not a scaffold but overhead: choosing tools and extra back-and-forth.

Edit granularity shows what changes (paper Table 7):

| Model | SWE re-patches (all tools → bash) | SWE median largest edit (lines) | TB create/overwrite share of writes |
| --- | --- | --- | --- |
| Nemotron-3 30B | 3.3 → 0.4 | 26 → 13 | 28% → 64% |
| Nemotron-3 120B | 2.8 → 2.2 | 22 → 24 | 39% → 76% |
| Nemotron-3 550B | 4.6 → 1.5 | 18 → 54 | 51% → 76% |
| Mistral-3.5-128B | 3.0 → 1.3 | 87 → 68 | 28% → 57% |

With bash only, every model re-patches the same file less, and Terminal-Bench writes shift toward coarser "create or overwrite the whole file" actions; the largest single edit changes in different directions per model. 550B's Terminal-Bench runs make it concrete: with bash only, the median trajectory falls from 47 actions to 31 while the share of write-code actions rises from 16% to 27%.

The paper's reading: a shell lets a capable model bundle several low-level operations into one compound command or script, whereas a structured interface splits the same work into many small interactions. Predefined tools lower the complexity of each action, often at the price of more interactions and more rounds of incremental patching.

### Mistral, from another family: one model, flipped by task

Mistral-Medium-3.5-128B exposes a second boundary of the crossover: task type. The full tool set leads by 23.2 points on SWE-Bench, yet bash only gains 6.7 points on Terminal-Bench.

Figure 8 (c) explains the flip. Even with all tools available, 71.9% of Mistral's workspace actions on Terminal-Bench go through bash, against only 40.4% on SWE-Bench. Terminal-Bench is shell-centric to begin with, so removing competing workspace tools brings the interface closer to what the model prefers; on SWE-Bench, the predefined read, search and edit actions still matter. Bash-only failures on SWE-Bench mostly happen before any patch: 32.8% of Mistral's bash-only runs end without editing a file (1.2% with all tools), and among unresolved runs, earliest failure at "could not find the right file" rises from 16.0% to 41.4%.

### The crossover in one picture

Earliest-failure attribution makes the capability axis clearer still: the failure point moves later as capability grows. More than half (56.3%) of 30B's unresolved runs first fail at file localization, rising to 73.8% with planning off and 76.6% with bash only; 550B and Mistral mostly fail at the patch itself (about 57%–65%). Weak models get stuck on *where* to change the code; strong models on *whether the change is right*. That is why planning and tools act so differently at the two ends.

{{< diagram desktop="diagrams/en/diagram-03-desktop.svg" mobile="diagrams/en/diagram-03-mobile.svg" caption="Figure 9 | How the effects of planning and the action space flip with model capability. (Concept diagram compiled from Tables 3–7, §3.2 and §4 of the paper.)" >}}

Read each row left to right and the color flips twice. In the planning row, it is a lifeline for 30B and a cost brake for 550B and Mistral. In the action-space row, the tool set wins for 30B and 120B, bash wins for 550B, and Mistral splits between the two benchmarks. This is what the authors mean by a conditional systems problem: no component points the same way for every model.

To check the matrix yourself, the explorer below lets you step through all 176 measured settings.

{{< widget name="harness-config-explorer" title="Harness configuration explorer: every measured setting" hint="Pick a benchmark and model, then select any cell to compare it with its baseline" >}}

A good path: choose SWE-Bench and Nemotron-3 30B, then select "No plan" and "Bash-only" at the bottom and watch success fall by more than half. Switch to 550B and select the same two cells: success holds or rises while cost drops sharply. Then switch "Show" to cost per task and compare T3 and T4 in the 32k column; T4 is usually the lighter shade.

## Limitations and open questions

- **The action space is a bundled intervention**: switching to bash changes the number of tools, the system prompt, `file_state` tracking and post-edit diagnostics together. The measured effect belongs to the whole interface, not to tool count or action granularity alone.
- **Not a full factorial design**: planning and the action space are ablated only at T4/128k. Whether they interact with tight windows such as 32k or with the compression mechanisms is untested.
- **Single runs, small samples**: each task runs once, and Terminal-Bench 2.1 has only 89 tasks, so many single Terminal-Bench comparisons are not significant; conclusions there rest on consistent direction across models and budgets.
- **Parameter count is not capability**: model size is only a rough proxy. Training, prior exposure to tool interfaces and shell fluency can all shape the trends, as Mistral's benchmark-dependent preference shows. SWE-Bench Verified is all Python, so other languages need their own validation.
- **Conclusions are tied to this implementation**: one planning prompt and update mechanism, one fixed-threshold compression policy. The paper estimates conditional effects of these specific implementations and does not claim a universally best harness.
- **The fixed substrate is unmeasured**: four-part tool contracts, `file_state`, post-edit diagnostics, stuck detection and 24k truncation are shared by all settings, and there is no evidence of what each is worth.

## A selection checklist for your own coding harness

Here the findings become implementation decisions, each marked as directly supported by the paper or as our own extension.

### 1. Default to staged context management; M2 can wait

Supported by the paper: T4, with free M1 elision at a 60% soft threshold and incremental M3 summaries only at an 85% hard threshold, is cheapest at comparable accuracy, and always keeps the preamble and the recent window (30%, at least 2 turns). M2 is almost unused in pure coding work and adds nothing.

Our inference: for typical coding work, a "simplified T4" with M1 + M3 is enough and skips the complexity of an external event store. Note that the paper never tested a staged policy without M2; this is inferred from T2 ≈ T1 and the near-zero recall usage.

### 2. Decide on planning by model tier, and keep dynamic state at the tail

Supported by the paper: weak models use `update_plan` to avoid quitting early, raising success; for strong models planning mainly saves money, about 30%–32% on SWE-Bench (550B saves only 3.6% on Terminal-Bench, and the over-verification mechanism was observed on SWE-Bench). Implementation: keep the plan in external memory, overwrite it whole each time, allow only one `in_progress` item.

Our inference: inject the dynamic `<system-reminder>` at the tail of the input to preserve the long history's prefix cache (see Figure 2).

### 3. Configure the action space by shell fluency × task type

Supported by the paper: for models weak at the shell, or tasks that need precise localization in large repositories, keep the structured tool set and the guards that come with it. For strong models fluent in compound shell commands, and for command-line-heavy tasks, a lean interface increases action granularity and cuts re-patching and call counts. In practice, before switching models, run one "all tools vs bash only" comparison on your own tasks; it beats copying any framework's default.

### 4. Make the fixed substrate's guards standard

Four-part tool contracts with error guidance, `file_state` full-read and external-change hash checks, instant static diagnostics after edits, stuck detection that avoids false positives (nudge at 5, stop at 8, permission denials excluded), and 24k-character output truncation. They are the base that let this harness run all 176 settings reliably and are cheap to build. To repeat: the paper did not ablate them, so their value is engineering judgment, not an experimental result.

### 5. Add trajectory-stage metrics and earliest-failure attribution to evaluation

A final pass rate alone is easy to misread. When a strong model holds its score with planning on but saves a lot of money, the score alone suggests planning is useless. We suggest also tracking the no-edit exit rate, re-patches per file and the number of post-edit verification turns, and borrowing the paper's file localization → line localization → patch → verify attribution to find where the bottleneck sits. This is our extension; the paper uses these as analysis tools.

## Conclusion

- **There is no universally best harness.** The same component can flip direction with a different model, task or window. Choose components for your target model, task type and budget rather than turning everything on.
- **Context management keeps runs alive; it does not add skill.** Its value comes almost entirely from preventing overflow, and grows as the window tightens. Staged T4 (elide first, summarize later) is cheapest, and M2 recall is barely used.
- **Planning changes role with capability.** For weak models that quit early it is the scaffold that gets them to a first edit; for strong models that cannot stop verifying it is the brake that ends the run.
- **There is a crossover between tools and bash.** A tool set protects models weak at the shell; bash lets strong models pack many operations into one command; Mistral's flip is a reminder that how shell-centric the task is matters just as much.
- **Evaluate harnesses by trajectories, not just scores.** The most valuable thing about this paper is that every effect is tied to an observable change in behavior, and that is the method most worth borrowing for your own evaluations.
