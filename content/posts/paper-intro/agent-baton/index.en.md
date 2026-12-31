---
title: "AgentBaton: Mid-Task Handoffs for Coding Agents"
subtitle: "Can a strong model hand off mid-task to a cheap one without losing accuracy? Dissecting NVIDIA's 2B detector, 3 readiness signals, and single-run caveats"
date: 2026-12-31
lastmod: 2026-12-31
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "Deep dive into NVIDIA's AgentBaton (arXiv:2610.35959): one-time capable-to-efficient mid-task handoff, 3 readiness signals, and a 2B detector cutting API cost by 65.9%—with an interactive handoff simulator and single-run/local-compute audit."
categories: ["paper-intro"]
tags: ["Model Routing", "Coding Agent", "Agent Harness", "Token Cost", "Inference Optimization"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *AgentBaton: Efficient Model Collaboration in Agentic Tasks* ([arXiv:2610.35959](https://arxiv.org/abs/2610.35959)) · NVIDIA, HKUST, UIUC · October 2026

Yes on API cost, with caveats on accuracy and accounting—and only when the strong model goes first. AgentBaton's 2B detector cuts mean API cost by 65.9% across 22 settings, keeping 12 within 5% relative accuracy; however, all runs are single-trial and exclude local GPU compute for Qwen and the detector.

If you run long-horizon coding agents, the cost-accuracy cliff is painfully familiar. On the 113 real-repo tasks in DeepSWE v1.1, running Kimi K3 end-to-end reaches 73.5% pass rate at USD 4.73 per task. Switching to a locally hosted Qwen3.8-27B drops the API bill to zero—and craters accuracy to 29.2%. As we saw in [Where Coding Agents Spend Your Money](/en/paper-intro/coding-agents-spend-your-money/) and [Harness Tax](/en/paper-intro/harness-tax/), every extra turn re-bills a growing context window at frontier rates.

Most teams reach for pre-task model routing: inspect the prompt upfront and send "easy" tasks to a cheap model. AgentBaton makes a sharper engineering argument: **switch models once mid-task, after the strong model turns an open-ended investigation into a scoped repair job**. With Kimi K3 handing off to Qwen3.8-27B, accuracy holds at 72.6% while API cost drops from USD 4.73 to USD 1.28 per task (−72.9%).

{{< kpi-grid cols="4" >}}
{{< kpi label="Mean API Cost Cut (22 Settings)" value="−65.9%" tone="emerald" >}}
12 of 22 settings improve or lose under 5% relative accuracy; the other 10 drop by 5% or more.
{{< /kpi >}}
{{< kpi label="Kimi → Qwen (DeepSWE)" value="72.6% / $1.28" tone="blue" >}}
Versus 73.5% / $4.73 for Kimi solo—a 72.9% API cut (excluding local GPU compute).
{{< /kpi >}}
{{< kpi label="2B Detector Latency" value="338 ms" tone="amber" >}}
Measured across 360 calls on one H100 (2K–121K input tokens); p95 is 1.11 seconds.
{{< /kpi >}}
{{< kpi label="Single-Run SE (n=113)" value="±4.4 pp" tone="rose" >}}
All numbers are single-trial; independent run-difference SE is ~6.2 pp, so small deltas are noisy.
{{< /kpi >}}
{{< /kpi-grid >}}

{{< image src="fig1-pareto-frontier.png" alt="Accuracy versus average API cost per task across reasoning-effort settings on DeepSWE v1.1, showing AgentBaton extending the empirical Pareto frontier." caption="Figure 1 | Accuracy–cost frontier on DeepSWE v1.1 across reasoning-effort settings. AgentBaton (green dashed frontier) pushes decisively toward the upper-left compared to single-model baselines. (Source: Original paper, Figure 1)" >}}

## Why Does Upfront Model Routing Fail on Long-Horizon Agents?

Upfront routers cannot observe difficulty that only surfaces during execution. When the authors fine-tuned a Qwen3.5-2B prompt router on 2,000 SWE-rebench V2 tasks, it reached 99.55% training accuracy yet routed only one test task to Qwen—defaulting almost everything to the expensive model and saving nothing.

Define the two roles cleanly: a **capable model** (expensive, accurate) and an **efficient model** (cheap or locally hosted). On DeepSWE v1.1, GPT-5.6 Sol alone scores 68.1% at USD 5.32/task, whereas local Qwen3.8-27B alone scores 29.2% at USD 0 recorded API cost.

The snag with pre-task routing is that an agent's required capability changes every turn. Early turns demand repository exploration, root-cause diagnosis, and architectural planning; late turns often reduce to localized edits and test runs. A router that reads only the issue text is blind to what sits inside the repository—and when uncertain, it falls back conservatively to the strong model. That motivates a different question: **can we hand off once mid-task instead?**

## Capable → Efficient vs. Efficient → Capable: Which Direction Works?

Only capable-to-efficient handoffs produce a usable sweet spot. In DeepSWE replay sweeps, the best efficient-to-capable point (Qwen → GPT at 30%) cuts API cost by just 6.1%, while late handoffs wreck accuracy; capable-to-efficient keeps near-baseline accuracy while cutting cost by 47.9%–82.4%.

A mid-task handoff requires two independent choices: **direction** (who starts) and **context transfer** (how history is passed). In both transfer modes, the second model inherits the exact same workspace, including all modified files and artifacts.

{{< image src="fig2-handoff-overview.png" alt="Overview of one-time model handoff showing shared workspace inheritance plus logfile transfer versus in-context transfer." caption="Figure 2 | One-time model handoff: the receiving model inherits the shared workspace and receives prior execution history either as an inspectable .jsonl logfile or directly in-context. (Source: Original paper, Figure 2)" >}}

{{< compare >}}
{{< compare-item title="In-Context Transfer" tone="emerald" >}}
- Passes the full conversation history of leg 1 directly into leg 2's prompt.
- **Best for**: Capable → Efficient when leg 1 is GLM-5.3 or Kimi K3.
- **Pitfall**: In Efficient → Capable, the expensive model re-reads long, noisy history every turn—costing more than running solo while absorbing wrong assumptions.
{{< /compare-item >}}
{{< compare-item title="Logfile Transfer (.jsonl)" tone="blue" >}}
- Writes each turn's reply, return code, stdout, and stderr to a `.jsonl` log; leg 2 starts a fresh session and inspects the tail via `cat` or `grep`.
- **Best for**: Almost all Efficient → Capable pairs, plus GPT-5.6 Sol → Efficient (the authors hypothesize that because GPT hides full reasoning traces, in-context loses its edge).
{{< /compare-item >}}
{{< /compare >}}

To isolate timing cleanly, the authors run leg 1 to completion to record a **baseline trajectory**, then replay the first \(p\%\) of shell commands inside a fresh container and let leg 2 finish. At 75% progress on DeepSWE (excerpted from Table 1):

| Direction | Pair | In-Context (Acc / Cost) | Logfile (Acc / Cost) |
| --- | --- | --- | --- |
| Efficient → Capable | Qwen → Kimi | 37.2% / USD 5.76 | **50.4% / USD 2.52** |
| Capable → Efficient | Kimi → Qwen | 76.1% / USD 3.34 | 76.1% / USD 3.34 |
| Capable → Efficient | GLM → Qwen | **62.8% / USD 2.07** | 59.3% / USD 2.07 |

Notice the first row: Qwen → Kimi with in-context transfer costs USD 5.76—*more* than Kimi running solo (USD 4.73)—while dropping accuracy to 37.2%. Fixing each pair's best transfer mode and sweeping progress from 0% to 90% exposes the asymmetry starkly:

{{< image src="fig3-direction-progress-deepswe.png" alt="Accuracy and mean API cost across handoff progress on DeepSWE v1.1 for Efficient-to-Capable (a-b) and Capable-to-Efficient (c-d)." caption="Figure 3 | DeepSWE v1.1 replay curves: (a–b) Efficient → Capable fails to beat the baseline cheaply; (c–d) Capable → Efficient traces a smooth cost–accuracy trade-off. (Source: Original paper, Figure 3)" >}}

| Direction | Pair & Replay Sweet Spot | Accuracy (Solo Baseline) | API Cost Cut |
| --- | --- | --- | --- |
| Efficient → Capable | Qwen → GPT (30%) | 70.8% (68.1%) | 6.1% |
| Capable → Efficient | GLM → Qwen (30%) | 61.1% (61.1%) | 82.4% |
| Capable → Efficient | Kimi → Qwen (45%) | 72.6% (73.5%) | 61.5% |
| Capable → Efficient | GPT → Qwen (60%) | 67.3% (68.1%) | 47.9% |

Two practical takeaways jump out. First, **Efficient → Capable is a trap**: letting the cheap model run long creates a mess the strong model cannot recover from, while switching early barely saves money. Second, the sweet spot shifts across models (**30%, 45%, 60%**), and online execution never knows total trajectory length in advance.

Use the interactive simulator below to compare directions, checkpoints, and the paper's three readiness case studies directly:

{{< widget name="handoff-simulator" title="Interactive Simulator: AgentBaton Handoff Timing & 3-Signal Inspector" hint="Switch direction, model, and checkpoint—or open Tab 2 to inspect the 3 paper case studies" >}}

## When Is a Task Ready to Hand Off? Three Readiness Signals

Safe handoff depends on task state, not turn count. All three signals must hold simultaneously: ① a substantive artifact exists, ② grounded execution feedback has been observed, and ③ remaining work is narrowed to local repair or verification. Crucially, the code can still be broken as long as the fault is localized.

Comparing checkpoints where Qwen failed versus succeeded on the same trajectory reveals a clear mental model: **efficient models excel at scoped local edits, not open-ended diagnosis**. Handoff succeeds once the strong model converts an investigative problem into a bounded implementation task:

| Question for Receiver | Readiness Signal | Counts (Paper Appendix B) | Does Not Count |
| --- | --- | --- | --- |
| Is there something to edit? | ① Substantive artifact | Working implementation, prototype, or target output | Pure exploration, plans, or unexecuted drafts |
| Do we know what is wrong? | ② Grounded feedback | Compiled, executed, or tested with visible output (**failures count** if they localize the bug) | Running a command without checking; broken env |
| How wide is the remaining scope? | ③ Scoped remainder | Localized debugging, patching, verification, or cleanup | Still choosing core approach or writing main logic |

{{< image src="fig4-readiness-case-studies.png" alt="Three case studies comparing early failed handoffs against ready successful handoffs: IPython session bundle, Raman fitting, and write-compressor." caption="Figure 4 | Early-fail vs. ready-pass checkpoints on identical trajectories. In (c) write-compressor, the encoder is still broken at 45%, yet Qwen succeeds because the fault is narrowed to sign-bit handling and arithmetic coding. (Source: Original paper, Figure 4)" >}}

The most illuminating example is **(c) `write-compressor` (GLM → Qwen)**:
- **30% handoff (FAIL)**: An encoder emits a compressed file, but decompression crashes somewhere unknown across the pipeline. Qwen cannot fix it.
- **45% handoff (PASS)**: The encoder is **still broken** at handoff. What changed is that GLM traced the mismatch to the very first token, isolating the fault to sign-bit handling and arithmetic coding. Given that narrowed scope, Qwen rewrites the encoder and produces a 2,370-byte file that decompresses cleanly.

Feedback does not need to be green tests—it only needs to shrink the failure surface. It is the exact moment a senior engineer hands a bug ticket to a junior: reproduction steps and the offending function are pinned down, even before the patch is written.

## How Does AgentBaton Detect Handoff Timing Online?

Instead of prompting the strong model to hand itself off, AgentBaton trains an external 2B detector (fine-tuned Qwen3.5-2B) with its own append-only history. Each turn, it reads only actions and tool outputs and emits a binary JSON verdict at 338 ms median latency (1.11 s p95).

Why not simply put the three signals into the strong model's system prompt? The paper tested self-handoff prompting on DeepSWE (Table 2), and it failed across the board:

| Leg 1 Model | Tasks Handed Off | Accuracy (Solo) | Mean API Cost (Solo) |
| --- | --- | --- | --- |
| GLM-5.3 | 6 / 113 | 54.9% (61.1%) | USD 2.54 (USD 3.16) |
| Kimi K3 | **0 / 113** | 64.6% (73.5%) | USD 4.89 (USD 4.73) |
| GPT-5.6 Sol | 113 / 113 | 62.8% (68.1%) | USD 3.75 (USD 5.32) |

GLM and Kimi almost never let go; GPT hands off every task yet loses ~5 points of accuracy for only ~30% savings. Tellingly, Kimi handed off **zero** tasks yet dropped from 73.5% to 64.6% (−10 tasks) while costing 3% more—suggesting either prompt interference or single-run variance. Either way, prompting the executor to dismiss itself is uncalibrated.

{{< image src="fig5-online-detector-history.png" alt="AgentBaton online detection diagram showing separate append-only message histories for the capable model and the 2B detector." caption="Figure 5 | AgentBaton online architecture: the capable model and the 2B detector keep separate append-only histories, leaving leg 1 undisturbed while letting serving engines reuse prefix KV cache. (Source: Original paper, Figure 5)" >}}

AgentBaton moves the decision to a sideline coach: after every turn of leg 1, the detector appends only the **action and tool response** (excluding leg 1's internal reasoning) to its own history and outputs `{"judgement":"HANDOFF_NOT_READY"}` or `{"judgement":"HANDOFF_READY"}`. The first `HANDOFF_READY` transfers control once and for all.

{{< fold "Under the hood: offline Codex labeling, why outcome labels bias early, and missed-handoff augmentation" "info" >}}
1. **Rule-based offline labeling**: The authors sampled 2,000 tasks from SWE-rebench V2, ran two random capable models per task (4,000 trajectories), and had Codex inspect each full trajectory's actions and tool outputs to label the earliest turn \(h\) where all three signals held. Reasoning traces, final grades, and receiver outcomes were strictly withheld—making the detector receiver-agnostic (it pairs with both Qwen3.8-27B and GPT-5.6 Luna).
2. **Why not brute-force handoffs for ground truth?** Besides costing 36,000 full container runs (4,000 × 9 checkpoints), single-trial outcome labels are **systematically biased early**. If true success probabilities at the first \(k\) checkpoints are \(p_i\), the probability of getting lucky at least once before the true ready point is:
$$
P = 1 - \prod_{i=1}^{k} (1 - p_i)
$$
For an illustrative sequence \(p_i = 0.1, 0.1, 0.2, 0.3\) (before jumping to 0.6), \(P \approx 55\%\)—over half the time, the earliest-success label lands too early.
3. **Training for missed handoffs**: A 6-turn trajectory ready at \(h=4\) yields one primary sample (N, N, N, R) plus \(T-h = 2\) extra samples where turn 4 is masked as context-only `(N)` and turns 5 or 6 target `R`. That teaches the 2B detector (fine-tuned 2 epochs, 32K max tokens; 9B showed no clear gain) to still trigger handoff even if it missed turn \(h\).
{{< /fold >}}

## What Do the Main Benchmarks Actually Show?

Across 22 model-pair and benchmark settings, AgentBaton cuts mean API cost by 65.9%, with 12 settings improving or losing under 5% relative accuracy. Against per-turn MTRouter it saves 47%–87% API cost, and against fixed-turn handoffs it gains 2.7–4.5 percentage points across all four comparisons.

Here is the DeepSWE v1.1 (113 tasks) slice from Table 3. Reference solo baselines: Qwen3.8-27B alone gets 29.2% / USD 0, and GPT-5.6 Luna alone gets 60.2% / USD 0.40.

| Leg 1 Model | Solo (Acc / Cost) | AgentBaton → Qwen3.8-27B | AgentBaton → GPT-5.6 Luna |
| --- | --- | --- | --- |
| GPT-5.6 Sol | 68.1% / USD 5.32 | 60.2% / USD 1.02 | 67.3% / USD 1.39 |
| Claude Opus 5 | 67.3% / USD 9.91 | 61.9% / USD 2.61 | 76.1% / USD 2.92 |
| GLM-5.3 | 61.1% / USD 3.16 | 58.4% / USD 0.49 | 66.4% / USD 0.83 |
| Kimi K3 | 73.5% / USD 4.73 | 72.6% / USD 1.28 | 77.0% / USD 1.58 |
| Gemini 3.8 Flash | 65.5% / USD 6.15 | 61.9% / USD 1.21 | 73.5% / USD 1.71 |

Three nuances matter when reading Table 3:
- **Savings survive paid receivers**: While the Qwen column omits local GPU compute for Qwen and the 2B detector, handing off to the **paid API model GPT-5.6 Luna** still cuts cost by **66.6% to 73.9%**, confirming the savings are real rather than an accounting artifact.
- **Always benchmark the cheap model solo**: On DeepSWE, Luna solo (60.2% / USD 0.40) beats GLM → Qwen on both cost and accuracy. AgentBaton's real payoff is reaching accuracy tiers cheap models cannot touch alone—like Kimi → Luna hitting 77.0% at USD 1.58.
- **Do not over-read accuracy gains after handoff**: Four of five models beat their solo scores when handing off to Luna on DeepSWE (Opus +8.8 pp), yet on Terminal-Bench four of five *dropped* by 1.3%–7.7%. For \(n=113, p \approx 0.69\), the binomial single-run standard error is:
$$
SE = \sqrt{\frac{p(1-p)}{n}} \approx 4.4\text{ pp}
$$
For the difference of two independent runs, \(SE \times \sqrt{2} \approx 6.2\) pp—putting even Opus's +8.8 pp at ~1.4 SE. The honest verdict is that accuracy roughly holds (with occasional fresh-session "second pair of eyes" luck), not that handoffs magically boost capability.

Against simpler online rules (Table 4, Qwen3.8-27B receiver):

| Handoff Rule | Online? | GLM · DeepSWE | Kimi · DeepSWE | GLM · Terminal-Bench | Kimi · Terminal-Bench |
| --- | --- | --- | --- | --- | --- |
| MTRouter (per-turn) | Yes | 58.4% / USD 3.67 | 66.4% / USD 4.37 | 80.9% / USD 1.35 | 85.4% / USD 1.07 |
| Fixed progress (oracle turns) | **No** | 59.3% / USD 0.52 | 74.3% / USD 1.28 | 78.7% / USD 0.38 | 86.5% / USD 0.83 |
| Fixed turn | Yes | 54.9% / USD 0.48 | 69.9% / USD 1.15 | 76.4% / USD 0.18 | 82.0% / USD 0.37 |
| **AgentBaton** | **Yes** | **58.4% / USD 0.49** | **72.6% / USD 1.28** | **80.9% / USD 0.27** | **86.5% / USD 0.57** |

This table isolates the detector's value: versus per-turn **MTRouter**, AgentBaton matches or beats accuracy while cutting cost by 47%–87%; versus **fixed turn** (even gifted AgentBaton's own mean turn), it wins by **2.7–4.5 pp** across all four settings for USD 0.01–0.20 extra—closing most of the gap to the oracle fixed-progress line.

## Caveats and the Transferable Engineering Principle

{{< admonition type="warning" title="Five Caveats Before You Deploy This" >}}
1. **Single-run evaluations**: No repeated trials or variance bands are reported; differences of a few percentage points sit inside binomial noise.
2. **Incomplete cost accounting**: Local GPU cost for Qwen3.8-27B and per-turn 2B detector calls are billed as USD 0; production budgets must add self-hosted inference cost.
3. **Readiness labels ignore receiver strength**: Codex labels do not test whether a weaker receiver can actually finish; validate pass rates if you swap in a smaller model.
4. **Under-specified router baseline**: Test accuracy, benchmark split, and threshold tuning for the prompt router are omitted—proving this setup failed, not that pre-task routing is always useless.
5. **Reproducibility gaps**: The paper omits the detector's online context cap, the share/handling of trajectories with no clear handoff point, and whether extra \(T-h\) positive samples were reweighted.
{{< /admonition >}}

Even beyond this paper's specific models, one principle transfers cleanly to any [coding agent harness](/en/paper-intro/harness-design-coding-agents/): **never let the executor decide when to step down**.

An agent is optimized to finish the task, not to protect your budget. Asking it via prompt to self-eject produces uncalibrated extremes—never letting go or handing off indiscriminately—while risking task interference. Separating "when to switch, stop retrying, trip a budget breaker, or escalate to a human" into a lightweight external trace-observer mirrors classic backend engineering: **services never run their own health checks or circuit breakers**.

For teams watching long-horizon coding agent bills climb, AgentBaton offers an immediately testable architecture: let the strong model turn ambiguity into a localized patch, let a small external detector call the handoff, and let a cheaper model close it out—just make sure your own evals include repeated runs and local compute costs.
