---
title: "JSON vs Code Tool Calling: 14-Model Audit"
subtitle: "Dissecting arXiv:2608.06370 across BFCL v4 and 3 ablations: the \\n bug, echo-return blind spots, and 6 transferable agent eval rules"
date: 2026-12-31
lastmod: 2026-12-31
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "Audit of The Bitter Lesson of Tool Calling (14 models, BFCL v4) with an interactive bug-filter explorer, fan-out token break-even simulator (N≈26), and 6 reusable agent evaluation rules."
categories: ["paper-intro"]
tags: ["Agent Harness", "Evaluation", "Benchmark", "Coding Agent"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *The Bitter Lesson of Tool Calling* ([arXiv:2608.06370](https://arxiv.org/abs/2608.06370)) · 14 models across 20 months of releases on BFCL v4 plus three ablations

If your agent calls external tools, you probably use JSON tool calling: the model emits a structured JSON object naming a function and its arguments, one turn at a time. A competing pattern—**Programmatic Tool Calling (PTC)**, popularized by CodeAct, smolagents, and Cloudflare Code Mode—lets the model write a single Python script against typed stubs to execute multiple calls in one pass.

*The Bitter Lesson of Tool Calling* pits these two interfaces against each other across 14 models on BFCL v4 and three ablations (chaining, parallelism, and context rot). On the surface it looks like a clean empirical showdown. Once you audit the tables, however, several headline results collapse into **one literal `\n` escaping bug** shared by three models, and the abstract's sharpest claim (an 18.8% chaining gain at chain length \(\ge 12\)) has no supporting breakdown in the body.

Below, you can test the numbers yourself with our **interactive 14-model bug-filter explorer** and **fan-out token break-even simulator**, see which empirical claims actually survive scrutiny, and take away **six transferable evaluation and interface-selection rules** that hold regardless of whether you trust this paper's scores.

{{< kpi-grid cols="4" >}}
{{< kpi label="Models Hit by \\n Escape Bug" value="3 / 14" tone="rose" >}}
GPT-4o, GPT-4.1, and GPT-5.4-mini drop 19.8–26.9 pp on PTC from a single newline encoding failure.
{{< /kpi >}}
{{< kpi label="Fan-Out Token Break-Even" value="N ≈ 26" tone="blue" >}}
JSON is cheaper below ~26 calls; above 26, PTC wins (3,535 vs. 5,097 tokens at N=48).
{{< /kpi >}}
{{< kpi label="Sonnet 5 JSON Cliff" value="N = 70 → 72" tone="amber" >}}
Single-model probe: JSON falls from 100% (N≤70) to 75% (N=72) and 0% (N=100); PTC stays 100%.
{{< /kpi >}}
{{< kpi label="18.8% Chaining Claim" value="Unbacked" tone="emerald" >}}
Stated in the abstract for chains ≥12, but §4.2 reports only an aggregated table across lengths 2–20.
{{< /kpi >}}
{{< /kpi-grid >}}

## Two Paradigms: JSON Tool Calling vs. Programmatic Tool Calling

{{< image src="fig1-paradigm-comparison.png" alt="Flow comparison of JSON tool calling and Programmatic Tool Calling (PTC), plus filesystem-discovery as a secondary reference condition." caption="Figure 1 | Execution flow of JSON tool calling vs. Programmatic Tool Calling (PTC). (Source: Original paper, Figure 1)" >}}

**JSON tool calling** pays one LLM inference round-trip per sequential call:

1. Tool JSON schemas are injected into the system prompt.
2. Turn 1: the model emits a JSON object calling `f1`.
3. The runtime executes `f1` and appends the return payload to the conversation.
4. Turn 2: the model reads `f1`'s result and emits a JSON object calling `f2`.

**Programmatic Tool Calling (PTC)** batches calls into one script:

1. A typed Python stub module is embedded in the system prompt, exposing one stub per tool.
2. The model writes a single Python script importing those stubs and issuing all required calls.
3. The agent loop executes the script in a shell subprocess, and the scorer parses stdout to extract tool names and arguments.
4. A **stop middleware** intercepts the next LLM call and terminates the loop so both paradigms get the same number of reasoning turns.

In Appendix B.1 (computing a triangle's area with `base=10, height=5`), the stub and emitted script look like this:

```python
# Typed stub embedded in the system prompt
def calculate_triangle_area(
    base: int, height: int,
    unit: str | None = None) -> dict:
    return _rpc.call('calculate_triangle_area',
        base=base, height=height, unit=unit)
```

```python
# Model-emitted PTC script
from stubs import calculate_triangle_area
result = calculate_triangle_area(base=10, height=5)
print(__import__('json').dumps(result))
```

The subprocess prints `{"calculate_triangle_area": {"base": 10, "height": 5}}`, and the scorer checks only whether the function name and arguments match the ground truth.

## Three Prerequisites Before Reading the Tables

- **BFCL v4 (Berkeley Function-Calling Leaderboard)**: A widely used function-calling benchmark; the paper evaluates a 309-entry subset spanning 8 categories.
- **95% Wilson Confidence Intervals**: More reliable than normal approximations at small \(n\) or near 0%/100%. Because the three ablations contain only 31–52 entries each, half-widths reach up to ±16.6%—small per-model differences are noise.
- **The `\n` Escaping Bug**: Three models (**GPT-4o, GPT-4.1, and GPT-5.4-mini**) intermittently emit literal two-character `\n` sequences instead of real line breaks inside multiline Python scripts, triggering immediate syntax errors and 0% scores in the subprocess. Keep those three names in mind—they reappear in almost every table.

## Main Results: Model Generations vs. One Software Bug

The study evaluates 14 models at temperature 0 across 20 months of releases (November 2024 to July 2026): five Anthropic models (Haiku 4.5, Sonnet 4.5, Sonnet 4.6, Opus 4.8, Sonnet 5) and nine OpenAI models (GPT-4o, GPT-4.1, GPT-5-nano, GPT-5, GPT-5.4-mini, GPT-5.4, GPT-5.6-Luna/Sol/Terra).

{{< image src="table2-bfcl-main-results.png" alt="Accuracy table comparing JSON tool calling and PTC across 14 models on the 309-entry BFCL v4 subset with 95% Wilson confidence intervals." caption="Table 1 | Main BFCL v4 subset accuracy (%) across all 14 models. (Source: Original paper, Table 2)" >}}

Use the interactive explorer below to toggle off the three `\n`-bug models and watch the headline delta flip immediately, or switch tabs to inspect the fan-out token break-even point and cliff:

{{< widget name="tool-calling-explorer" title="14-Model BFCL Audit & Fan-Out Break-Even Simulator" hint="Toggle off the 3 \\n-bug models to inspect the real delta, or switch tabs to slide fan-out N" >}}

Once you exclude GPT-4o (−26.9 pp), GPT-4.1 (−19.8 pp), and GPT-5.4-mini (−24.3 pp), the picture simplifies dramatically: **all five Anthropic models tie or edge ahead with PTC across every generation, while OpenAI splits by generation—the three GPT-5.6 releases pull clearly ahead (+4.2 to +10.6 pp) and the remaining models tie or gain modestly.**

{{< image src="fig2-accuracy-by-generation.png" alt="Side-by-side accuracy trends by model generation for OpenAI and Anthropic, comparing JSON tool calling and PTC." caption="Figure 2 | Accuracy by model generation: OpenAI needed several generations to close and invert the gap, while Anthropic achieved PTC parity from the start. (Source: Original paper, Figure 2)" >}}

## Three Ablations: Chaining, High Fan-Out, and Context Rot

### Ablation 1: Chaining (\(n=52\), Chain Lengths 2–20)

{{< image src="table3-chaining-ablation.png" alt="Chaining ablation accuracy table across 14 models (n=52, lengths 2 to 20), noting GPT-4.1 newline encoding collapse." caption="Table 2 | Chaining ablation accuracy (%). (Source: Original paper, Table 3)" >}}

Drop the GPT-4.1 `\n` bug outlier (40.4%) and the remaining 13 models split **6 wins, 6 losses, 1 tie**, with overlapping 95% CIs. There is no systematic accuracy winner here.

{{< admonition type="warning" title="Gap Between Abstract Claim and Body Evidence" >}}
The abstract and introduction claim that PTC's chaining advantage grows with chain length and reaches an **18.8% absolute gap at length \(\ge 12\)**. Yet no table or figure in the paper breaks results down by chain length; §4.2 shows only this aggregated table mixing lengths 2 through 20. Treat any abstract headline without a backing table in the body as unverified.
{{< /admonition >}}

Latency is a cleaner finding (§5.3): for 13 of 14 models, PTC finishes chaining tasks in roughly half the wall-clock time of JSON tool calling by eliminating sequential round-trips. The lone exception is GPT-5, where PTC runs 2.8× slower because longer reasoning traces wipe out the saved turns.

### Ablation 2: High Fan-Out and the Structural Cliff (\(n=32\), Fan-Out 7–48)

{{< image src="table4-parallelism-ablation.png" alt="Parallelism ablation accuracy table (n=32, fan-out 7 to 48) where most models score near 100% under both paradigms." caption="Table 3 | Parallelism ablation accuracy (%) for fan-out 7 to 48. (Source: Original paper, Table 4)" >}}

Most models saturate at 100% up to \(N=48\). The paper's strongest finding lives in §5.2's stress probe on **Claude Sonnet 5 alone** at \(N = 60, 70, 72, 75, 100\):

- **JSON tool calling**: enumeration accuracy holds at 100% through \(N=70\), drops to 75% at \(N=72\), and collapses to 0% at \(N=100\)—a **structural cliff**, not graceful degradation.
- **PTC**: stays at 100% at both \(N=72\) and \(N=100\), because loops or `asyncio.gather` do not scale output length linearly with \(N\).

Keep the scope honest: **this cliff was measured on one model (Sonnet 5)**, and the authors note that GPT-5.6-Sol did not collapse at \(N=100\). It is an observed structural failure mode worth testing on your own stack, not a universal law.

On token economics, the **break-even point sits near \(N \approx 26\)**: below 26 calls, PTC's fixed stub-module prompt overhead costs more; above 26, JSON overtakes it (at \(N=30\), JSON uses 3,559 tokens vs. PTC's 3,380; at \(N=48\), JSON reaches 5,097 vs. PTC's 3,535).

### Ablation 3: Context Rot (\(n=31\), Filtered vs. Flood)

{{< image src="table5-context-rot-ablation.png" alt="Context rot ablation table comparing JSON, PTC, and Arg across Filtered and Flood (128 schemas) conditions." caption="Table 4 | Context rot ablation: relevant schemas only (Filtered) vs. 128 total schemas (Flood). (Source: Original paper, Table 5)" >}}

Flooding the prompt with 128 schemas nudges JSON down by 2.3 pp, crashes the authors' custom **Arg (filesystem-discovery)** baseline by 32.0 pp, and lifts PTC by +5.5 pp on average. Two caveats stand out immediately:

1. **Unfair Arg baseline**: Even in the zero-noise Filtered condition, Arg already trails JSON by ~30 pp, and the paper never specifies how Arg is implemented. You cannot attribute its collapse solely to decoy navigation.
2. **Bug-driven PTC rebound**: The three biggest PTC gains under Flood belong to **GPT-5.4-mini (+35.5), GPT-4o (+22.6), and GPT-4.1 (+12.9)**—the exact three models afflicted by the `\n` escaping bug. The paper never rules out whether prompt length simply altered newline escaping rates.

{{< fold "Four Limitations Acknowledged in §7" "info" >}}
1. **Echo-return stubs**: BFCL v4 measures argument serialization accuracy, not end-to-end tool execution.
2. **Small ablation sizes**: Each ablation has only 31–52 entries, producing wide 95% CIs; only cross-model aggregates carry signal.
3. **Label noise**: An independent audit (Vaghasiya et al., 2026) found 20% disagreement between BFCL v4's LLM-judge and humans; this paper uses deterministic string matching instead, though ground-truth label noise may remain.
4. **Fixed input-token overhead**: PTC consumes 1.5× the input tokens in the chaining ablation before inverting at high fan-out.
{{< /fold >}}

## Six Transferable Evaluation & Design Rules

Even if you discount every headline number in this paper, its experimental design and mistakes leave behind **six reusable lessons** for anyone building or auditing agent benchmarks:

### A. Function-Calling Benchmarks Measure Formatting, Not Task Completion

BFCL grades whether the emitted `(function_name, arguments)` tuple matches a static ground truth—it never checks whether executing the backend actually solves the user's task. That keeps benchmarks cheap and reproducible, but every accuracy score should be read strictly as **call-formatting fidelity**, not end-to-end reliability.

### B. Echo-Return Stubs Quietly Turn Chaining Into Mental Math

Because echo-return stubs bounce arguments straight back (`{"circumference": {"radius": 7}}` instead of `43.98`), a chained task requiring `f1`'s output as `f2`'s input forces the model to compute intermediate values in its head. What looks like a multi-hop tool-chaining test becomes a mental-math and signature-matching test. *(The paper is slightly ambiguous about whether JSON turns share the exact same echo-return stub, though Figure 1 and Appendix C strongly imply shared tool semantics across paradigms.)*

### C. Stop Middleware: Lock Confounding Resources Before Comparing Paradigms

Without a stop middleware, letting a PTC loop take one extra LLM turn after subprocess execution grants it a free self-correction round after seeing stdout. Locking turn budgets equal ensures any accuracy difference reflects the interface itself, not extra inference budget. Whenever you compare two agent designs, control turns, latency, tokens, and retry opportunities first.

### D. Separate Enumeration Accuracy From Aggregation Accuracy

On high fan-out queries ("which 3 of these \(N\) items satisfy condition X?"), models sometimes skip calling tools and guess from parametric memory. Grading only the final answer (**aggregation accuracy**) rewards silent non-compliance. Switching to **enumeration accuracy**—verifying that all \(N\) calls actually fired—is a general principle for any agent eval where parametric shortcuts exist.

### E. Code Interfaces Force Premature Crispness: A Practical Selection Matrix

Single-turn PTC forces a model to commit all branching logic into `if/else` statements *before* observing real outputs. That is a strength on closed, deterministic workflows, and a liability when intermediate results require nuanced, natural-language judgment (multi-turn code agents soften this at the cost of single-turn speed). For a complementary look at how toolsets vs. pure Bash invert across model capability tiers, see our walkthrough of [Coding Agent Harness Design](../harness-design-coding-agents/).

| Workload Type | Recommended Paradigm | Why |
|---|---|---|
| Closed, deterministic (math, schema transforms, deterministic API chains) | PTC (single-turn commit) | No mid-flight ambiguity; deterministic code is an asset |
| Open-ended, fuzzy trade-offs, adaptive replanning from real outputs | JSON tool calling or multi-turn PTC | Needs natural-language judgment between steps instead of brittle booleans |
| High fan-out, many independent deterministic calls | PTC | Loops avoid per-response output length cliffs (single-model evidence so far) |

### F. Three Habits for Auditing Any Benchmark Paper

1. **Disaggregate every headline average**: Before trusting "11/14 models tie or win," check whether a handful of models share one engineering bug distorting the mean.
2. **Separate generation effects from vendor effects**: Trends that close over release dates (Figure 2's OpenAI curve) usually point to training-data evolution or encoding bugs, not an inherent vendor mismatch.
3. **Probe for structural cliffs, not smooth decay**: Cliffs like \(N=70 \to 72\) signal a hard capacity ceiling (output length or long-list attention). Stress-test your own concurrency ceiling before shipping.

## Takeaway

*The Bitter Lesson of Tool Calling* does not deliver a clean verdict on JSON vs. code tool calling—too many headline deltas are tangled up with the `\n` escaping bug and missing chain-length breakdowns. As a case study in **how to design and audit agent evaluations**, however, its six core lessons—echo-return blind spots, stop-middleware resource locking, enumeration vs. aggregation metrics, single-turn code brittleness, and cliff probing—will outlast any single leaderboard.
