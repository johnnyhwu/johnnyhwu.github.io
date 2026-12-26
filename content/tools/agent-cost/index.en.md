---
title: "AI Agent Cost Calculator: Claude Code vs Codex"
date: 2026-12-26
lastmod: 2026-12-26
draft: false
description: "Free calculator for coding-agent token bills. Compare Claude Code, Codex CLI and Pi, see how re-sent history inflates cache reads, and test early compaction. Open formulas, shareable links."
---

The same model on the same task can cost twice as much in a different coding agent. This page brings together the three interactive models from two of our paper walkthroughs. Each answers one question:

- **Harness tax**: when Claude Code, Codex CLI and Pi run the same task, where does the price gap come from?
- **Context snowball**: how much of the bill goes to history that is re-read every round?
- **Compaction threshold**: does compacting the context early really save money?

The URL updates as you change the inputs, so a copied link hands the same settings to someone else.

{{< agent-cost >}}

## The formulas

Each calculator has its own assumptions, defaults and prices, so **do not compare amounts across tabs**. These are the formulas the code runs. All prices are in US dollars per million tokens: \(P_w\) is cache write, \(P_r\) is cache read and \(P_o\) is output.

{{< fold "Harness tax: prefix, accumulated context and output" >}}
Let \(p\) be the harness prefix (instructions plus tool definitions), \(t\) the new tool output per turn, \(o\) the model output per turn and \(n\) the number of turns. Each turn then adds \(h = t + o\) to the history:

$$C_{\text{prefix}} = \frac{p\,\big(P_w + (n-1)P_r\big)}{10^6}$$

$$C_{\text{acc}} = \frac{h}{10^6}\Big((n-1)P_w + \tfrac{(n-1)(n-2)}{2}P_r\Big)$$

$$C_{\text{output}} = \frac{n\,o\,P_o}{10^6}$$

The three parts add up to the cost of one task. The cost ratio is Claude Code's total divided by Pi's. With prompt caching off, \(P_w\) and \(P_r\) both become the ordinary input price.

| Harness | Prefix \(p\) | Turns factor | Output factor | Tool-output factor |
| --- | --- | --- | --- | --- |
| Pi | 2,700 | 1 | 1 | 1 |
| Codex CLI | 15,000 | 79 ÷ 40 | 2,057 ÷ 1,984 | 0.26 |
| Claude Code | 32,000 | 52 ÷ 40 | 2,703 ÷ 1,984 | 1.15 |

The last three columns apply only when the behavior option is on, and the resulting turn count is rounded to a whole number. Prefix sizes are Fable 5's first requests; turns and output are the paper's TB4 measurements. **The tool-output factors are our own back-calculation from the costs in the paper's Figure 6, not measurements.**
{{< /fold >}}

{{< fold "Context snowball: re-reading the context every round" >}}
Round \(r\) re-reads the accumulated context \(c_r\) and writes that round's new content \(w_r\):

$$C_r = \frac{c_r P_r + w_r P_w + 500\,P_o}{10^6}$$

$$c_1 = 0,\qquad c_{r+1} = c_r + w_r + 500$$

- In round 1, \(w_1\) is the 12,000-token initial context. After that it is the amount you set per round.
- With test logs on, every 8th round adds 25,000 tokens.
- With Context GC on, a context above 15,000 tokens is cut to 15,000 at 40% of the rounds (round 2 at the earliest). The cost of compressing is not included, so the savings are on the optimistic side.
- Prices are \(P_r\) = 0.30, \(P_w\) = 3.75 and \(P_o\) = 15, using Claude Sonnet 4.5 list prices as an example. They are not measurements from the paper.
{{< /fold >}}

{{< fold "Compaction threshold: summaries, lost cache and rework" >}}
Each main-agent turn pays for three things. Here \(c\) is the current context and \(k\) the part already in the cache:

$$C_{\text{turn}} = \frac{k P_r + (c-k)P_w + 2{,}500\,P_o}{10^6}$$

The context starts at the 32,000-token prefix and grows by 2,500 output tokens plus that turn's tool output. When it crosses the threshold with work left to do, one extra summary call is billed:

$$C_{\text{compaction}} = \frac{k P_r + (c-k)P_w + 6{,}000\,P_o}{10^6}$$

- After compaction 36,000 tokens remain. Only the 32,000-token prefix is still cached; the rest is written again, and the turns you set as redone are added to the work left.
- With test logs on, every 10th turn adds 20,000 tokens. With the cap on, ordinary tool output and logs are each limited to 2,000 tokens.
- A run still unfinished after 1,200 turns is shown as never finishing.
- **Turns redone is your assumption.** The paper does not measure it directly. Success rates and model window limits are not modeled.
{{< /fold >}}

{{< fold "Model prices used by the harness tax and compaction calculators" >}}
US dollars per million tokens, from Table 41 of the HarnessTax paper. They do not follow later price changes.

| Model | Input | Cache read | Cache write | Output |
| --- | --- | --- | --- | --- |
| Claude Fable 5 | 10 | 1 | 12.5 | 50 |
| Claude Opus 5.5 | 4 | 0.2 | 5 | 20 |
| Claude Sonnet 4.6 | 3 | 0.3 | 3.75 | 15 |
| GPT-5.6 Sol | 4 | 0.4 | 5 | 20 |
| GPT-5.6 Luna | 0.2 | 0.02 | 0.25 | 1.2 |

GPT-5.6 Luna appears only in the harness tax calculator.
{{< /fold >}}

## Before you rely on it

This is a simplified model for reading **proportions and trends**. It is not a quote, and it does not reproduce the paper's measured amounts. The harness tax calculator assumes no compaction and no subagents, yet in the paper subagents are the main reason some combinations cost far more. To estimate your own bill, take turns, tool output per turn and model output per turn from your real logs first.

## Where the numbers come from

- [Harness Tax walkthrough](/en/paper-intro/harness-tax/): experiment design, measured results and limits behind the harness tax and compaction calculators.
- [Where coding agents spend your money](/en/paper-intro/coding-agents-spend-your-money/): why cache reads, the cheapest token type, dominate the bill.
