---
title: "Harness Tax: Claude Code vs Codex vs Pi Cost"
subtitle: "7,092 runs pull model and harness apart: the model decides success, while unused tools, re-sent history and runaway subagents inflate the bill"
date: 2026-12-21
lastmod: 2026-12-21
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "HarnessTax explained: same model, three coding-agent harnesses (Claude Code, Codex CLI, Pi). Success rates barely move, yet cost differs by up to 5.1×. Where the money goes, plus an interactive harness tax calculator."
categories: ["paper-intro"]
tags: ["Agent Harness", "Coding Agent", "Token Cost", "Prompt Caching", "Benchmark"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *HarnessTax: How Much Does the Harness Matter for Coding Agents?* ([arXiv:2612.05657](https://arxiv.org/abs/2612.05657)) · Melissa Z. Pan, Shuo Yang, Negar Arabzadeh, Wei-Lin Chiang, Ion Stoica, Matei Zaharia (UC Berkeley, Arena) · December 2026

When a team adopts a coding agent, the meeting is usually about which model to use. Once that is settled, the layer around it (Claude Code, Codex CLI, something homegrown) tends to be picked by habit. Then the invoice arrives, and it turns out the same model on the same tasks can cost twice as much in one tool as in another, with almost the same number of bugs fixed.

A coding agent has two parts: the model that does the thinking, and the **harness** around it that builds requests, runs tools and manages memory. Leaderboards usually score the model bundled with its official harness, and they only report pass rates. That leaves two questions open. Who deserves the credit for solving a task? And how much extra do we pay as harnesses pile on features?

This paper measures the two separately. The authors hold the model fixed and swap only the harness, across 8 models, 3 production harnesses and 4 benchmarks, for 7,092 main runs.

{{< kpi-grid cols="4" >}}
{{< kpi label="Detectable success-rate gaps from switching harness" value="2 of 72" tone="blue" >}}
Zero survive correction for multiple comparisons. For cost, 51 are detectable and 37 survive.
{{< /kpi >}}
{{< kpi label="Harness tax, median / max" value="1.33× / 5.1×" tone="rose" >}}
Computed only over the 36 pairs with similar success rates, as a ratio.
{{< /kpi >}}
{{< kpi label="Definitions of tools never called" value="31.2% of cost" tone="amber" >}}
Claude Code with Fable 5 on SWE-bench Lite uses 5 of its 23 tools.
{{< /kpi >}}
{{< kpi label="Pi, the minimal harness" value="4 tools" tone="emerald" >}}
Reaches the cost–success frontier on all 4 benchmarks.
{{< /kpi >}}
{{< /kpi-grid >}}

We start with what a harness is and how the comparison stays fair, then look at the overall results, where the money goes, when the harness really does decide success, and what happens when one component changes at a time. The last part turns all of this into decision rules for building your own harness. Those rules are mostly my inference, not the paper's conclusions.

---

## What Is the Harness Tax?

**The harness tax is how many times more a run costs in the pricier harness than in the cheaper one, when the model is the same and success rates are similar.** Every model call re-sends instructions, tool definitions and accumulated history. Those tokens may not help the agent solve anything, but they are billed. The paper measures a median of 1.33× and a maximum of 5.1×.

## What Is an Agent Harness? The Model Is the CPU, the Harness Is the OS

If you have read our post on [harness engineering](../../ai-concept/harness-engineering/), this layer will look familiar. Think of the language model as the agent's CPU and the harness as its operating system. It provides the system-call interface (tools), manages memory (context), cleans up stuck processes (command timeouts) and schedules child processes (subagents, which the main agent dispatches with their own separate context).

### The Core Loop and Seven Components

Underneath, every coding agent runs the same minimal **core loop**:

1. Build a request from the instructions, tool definitions, task and everything accumulated so far.
2. Call the model.
3. Run the tools the model asks for.
4. Append the tool outputs to the context and return to step 1, until the model says it is done or a resource limit is hit.

A production harness wraps seven kinds of components around that loop, each with one job:

{{< diagram desktop="diagrams/en/diagram-01-desktop.svg" mobile="diagrams/en/diagram-01-mobile.svg" caption="Figure 1 | Anatomy of a coding-agent harness. Token counts and tool lists come from the first request on Terminal-Bench 4.0 with Claude Fable 5. (Concept diagram based on Figure 3 and Table 38 of the paper.)" >}}

The left half decides how heavy each request is: instructions, tool set, tool outputs, input processing. The right half decides whether a long run stays healthy: state management, execution control, resource limits. That split matches the two threads of this post. The left side is the bill; the right side is success or failure.

The three harnesses make very different choices. In the table, **compaction** means summarizing old history into a short text when the context is nearly full, so the run can keep going:

| Component | Pi (minimal core) | Codex CLI (OpenAI) | Claude Code (Anthropic) |
| --- | --- | --- | --- |
| Instructions and prefix | Short prompt (~1.0K tokens) plus project files | Built-in prompt plus `AGENTS.md` (~8.1K) | System instructions with dynamic reminders (~6.0K), plus `CLAUDE.md` |
| Tool set | Only `read`, `write`, `edit`, `bash` (~1.1K) | 13 tools (~6.1K); JavaScript-based Code Mode with GPT-5.6 | 23 tools including subagents and tasks (~26.9K, some can be deferred) |
| Tool outputs | Saved to file beyond 2,000 lines or 50 KiB; `bash` keeps the tail, `read` keeps the head | Keeps ~10K tokens of head and tail by default (~10 KB for non-GPT models) | Saved to file beyond ~30 KB, with a 2 KB preview |
| Images | Resized only beyond 2,000 px or 4.5 MiB of base64 | 2,048 px cap (up to 6,000 px at GPT-5.6 full detail) | Always resized and re-encoded to under 0.7 MB |
| Compaction trigger | Token count (window minus 16K) | Token count (90% of a 272K window, ~245K) | Token count (~167K for Opus 5.5, for example); no proactive compaction for Fable 5 and Haiku 4.5 |
| Execution control | No default command timeout, no subagents, 3 retries | Commands move to the background after 10–30 s and can be polled; subagents only on explicit request by the user or config | 2-minute default command timeout (10-minute maximum); built-in subagents |

*Table 1 | Component comparison. Token counts are from first requests with Claude Fable 5; the rest comes from source code, official documentation and run logs. (Paper Table 38)*

Two things to remember. First, instructions plus tool definitions total about 2.1K tokens in Pi, 14.2K in Codex and 32K in Claude Code: an order of magnitude between the ends. Second, all three count only tokens when deciding to compact, and none of them checks the total number of bytes before sending a request. That will cause crashes later on.

### How to Compare Fairly

The backbone of the experiment is a fixed model with a swapped harness. The 8 models are Claude Fable 5, Opus 5.5, Opus 4.8, Sonnet 4.6, Haiku 4.5, GPT-5.6 Sol, GPT-5.6 Luna and the open-source Kimi K3. Each runs in Claude Code, Codex CLI and Pi, with some additional Cursor CLI runs for reference. The four benchmarks fall into two groups by task length:

| Group | Benchmark | Run time |
| --- | --- | --- |
| Short tasks | SWE-bench Lite | Median ~2 minutes |
| Short tasks | Terminal-Bench 2.0 (TB2) | ~4 minutes |
| Long tasks | Terminal-Bench 4.0 (TB4) | ~30 minutes |
| Long tasks | Terminal-Bench Science 0.1 (TB-Science) | ~2 hours, over 8 hours at the longest |

TB-Science covers only 6 models, without Sonnet 4.6 and Haiku 4.5. The 7,092 main runs cost about $49,610. Adding Cursor CLI (1,075 runs) and the controlled experiments (3,720 runs), the study totals 11,887 runs and roughly $76,010 at a single official price list. The runs with per-call records add up to about 86.5 billion tokens.

To decide whether switching harness matters, the authors use four yardsticks:

- **Paired by task**: subtract the results of two harnesses on the same task, which cancels out task difficulty. Suppose easy tasks cost $0.10 and hard ones $20 (illustrative numbers). Comparing overall averages would bury the harness effect under the task effect; subtracting task by task does not.
- **Statistically detectable**: an exact paired sign-flip test. If two harnesses truly did not differ, randomly flipping the sign of each task's difference should not matter, so you check whether the observed gap is rare among all those flips. The test copes with the heavy right tail of cost data, and the threshold is \(p < 0.05\). Since dozens of comparisons will produce a few lucky hits, the authors also apply the stricter Holm correction and report those numbers separately.
- **Similar success**: failing to detect a difference is not the same as being equally good; the sample may simply be too small. The authors require the 90% confidence interval of the gap to sit entirely within ±10 percentage points (two one-sided tests, TOST).
- **Harness tax**: computed only for pairs with similar success, and as a ratio rather than a dollar gap, so a 50× spread in model prices or different task lengths cannot distort it:

$$\text{Harness Tax} = \frac{\text{mean cost per run in the pricier harness}}{\text{mean cost per run in the cheaper harness}} \ge 1.0\times$$

Take Claude Fable 5 on SWE-bench Lite. Claude Code passes 97.8% at $1.33 per run; Pi passes 96.7% at $0.666. Their ability is similar, so the harness tax is \(1.33 / 0.666 \approx 2.0\times\).

---

## Overall Results: The Harness Barely Moves Success but Can Double the Bill

Put every model–harness pair on a cost-versus-success plane and two things become visible at once: which way a model moves when you change its harness, and which combinations are the best value. The **Pareto frontier** in the figure is the set of points no other combination beats on both cost and accuracy.

{{< image src="fig2-cost-vs-success.png" alt="Four panels, one per benchmark, with cost per run on the x-axis and success rate on the y-axis; color marks the model, marker shape the harness, arrows link Claude Code and Pi for the same model, and a line traces the cost–success frontier." caption="Figure 2 | Success rate and cost per run of every model–harness pair on four benchmarks. (Paper Figure 2)" >}}

Follow the arrows, which connect Claude Code and Pi for the same model. The two ends usually sit at about the same height but far apart horizontally. The money differs a lot; the problem solving does not.

### The Model Sets Success, Both Set Cost

The statistics back up that impression. On SWE-bench Lite, TB2 and TB4, pairing 3 harnesses for each of 8 models gives 72 same-model comparisons:

| | Detectable difference | After Holm correction |
| --- | --- | --- |
| Cost | 51 | 37 |
| Success rate | 2 | 0 |

How much influence does each side have? The authors compare noise-adjusted standard deviations: how widely results spread when you change the model in a fixed harness, versus changing the harness around a fixed model.

{{< image src="fig3-model-vs-harness-spread.png" alt="Two panels comparing the spread caused by switching harness with the spread caused by switching model: success-rate standard deviation in percentage points on the left, cost standard deviation as a factor on the right, per benchmark and pooled." caption="Figure 3 | Spread in success rate and cost from switching harness versus switching model. (Paper Figure 4)" >}}

Pooled over the three benchmarks, switching models gives a success-rate standard deviation of 15.9 points, against 1.8 points for switching harnesses, an 8.8× difference. Cost is another matter: one standard deviation is a factor of 1.5 when you switch harnesses and 3.0 when you switch models. The precise statement is this: **capability is almost entirely the model's doing, while the bill belongs to both**. The practical difference is that saving money by switching models usually costs you capability, and switching harnesses mostly does not.

Of the 72 comparisons, 36 have similar success rates, with a median harness tax of 1.33×. The 5.1× maximum is GPT-5.6 Luna on SWE-bench Lite: $0.152 per run in Claude Code versus $0.030 in Pi. Pi holds up on longer tasks too. Its average success rate is within 3.4 points of the other two on TB4 and within 1.2 points on TB-Science.

### Four Tools Reach the Frontier on Every Benchmark

Pi has four tools (`read`, `write`, `edit`, `bash`) and very short instructions. It still places a combination on the frontier in all 4 benchmarks, from the cheapest model, GPT-5.6 Luna, up to the top-end Opus 5.5 and GPT-5.6 Sol.

To rule out a lucky draw of tasks, the authors resampled the tasks 10,000 times. Pi with Luna stays on the frontier more than 99% of the time. For the other Pi combinations, the chance that at least one stays is never below 72%. Note the "at least one": it does not mean Pi is a bargain with any model. Pi with Fable 5 on TB2, for instance, has a 0% chance.

### Models Do Not Need Their Vendor's Harness

Vendors often post-train models inside their own harness, so you would expect a home advantage. The data shows none. Across 21 comparisons (7 Claude and GPT models on three benchmarks), the vendor's harness never beats the best third-party harness by a detectable margin. Opus 5.5 on TB2, for example, scores 85.6% in Codex and 78.9% in its own Claude Code (a gap that is itself not detectable).

Price does differ. In 17 of the 21 comparisons the vendor's harness costs more than Pi; 15 of those are detectable, and 10 survive the Holm correction.

---

## Where the Money Goes: Three Cost Sinks

The study keeps records of more than 600,000 API calls. The authors split the SWE-bench Lite, TB2 and TB4 bills into three parts: the **prefix**, meaning the instructions and tool definitions repeated on every call; the **accumulated context**, which grows as the conversation goes on; and the **output** the model newly writes. Split this way, short tasks, long tasks and subagents each burn money differently. (For the token bill inside a single harness, see [Where Coding Agents Spend Your Money](../coding-agents-spend-your-money/). That study fixes the harness and varies the model, so it complements this one.)

One thing to know before reading any bill: re-sending does not mean paying full price. **Prompt caching** bills an opening that matches the previous request at a very low rate, called a cache read. For all 8 models here, a cache read costs a tenth of the normal input price or less. New content pays the cache-write rate, and if anything earlier in the prompt changes, the cache after that point is invalid and must be written again. So "paying again" below mostly means paying again at a discount: cheap per token, but noticeable once it happens often enough.

### Short Tasks: Paying for Tools Nobody Used

On short tasks the accumulated context is still small, so extra cost usually comes from the prefix. Fable 5 on SWE-bench Lite is the clearest case. Claude Code and Pi both make about 15 calls, yet the former costs 2.0× as much ($1.33 versus $0.67). Averaged over the run, a Claude Code request carries 3.7× the input tokens of a Pi request, and **94%** of the extra cost comes from instructions and tool definitions.

The first request shows what is inside. Claude Code's first input is 32K tokens on TB4 and 33.5K on SWE-bench Lite. The actual task is only about 600 tokens, about 6K are behavioral rules and safeguards, and nearly all the rest is tool schemas. Pi's first input is about 2.5K, a gap of roughly 13× on SWE-bench Lite. Both sides then accumulate history, which brings the whole-run average down to 3.7×.

More awkwardly, most of those tools go unused. Over 90 SWE-bench Lite runs with Fable 5, Claude Code declares 23 tools and the model calls just 5: `Bash`, `Read`, `Edit`, `Write` and `TaskStop`. **The definitions of the 18 tools that were never called account for 31.2% of the entire bill**, and `Workflow` alone takes 10.2%.

Prefix dominance is common but not a law. With GPT-5.6 models, the prefix explains only 25%–41% of Claude Code's extra cost on SWE-bench Lite. For Luna, 72% of the extra cost comes from subagents, which we return to below.

### Long Tasks: Accumulated Context Snowballs Quadratically

Once tasks get longer, a different component takes over. LLM APIs are **stateless**: the server remembers nothing from the last turn, so every call must re-send the whole history. Content produced in turn 1 is sent again in turn 2, again in turn 3, and so on until compaction kicks in.

A small example with illustrative numbers: 4 turns, each adding 100 tokens of history.

{{< diagram desktop="diagrams/en/diagram-02-desktop.svg" mobile="diagrams/en/diagram-02-mobile.svg" caption="Figure 4 | How input accumulates with a stateless API (illustrative: 4 turns, 100 new tokens per turn). (Concept diagram based on the formula in Appendix C.3 of the paper.)" >}}

The four turns re-send 0, 100, 200 and 300 tokens of history, 600 in total, although only 300 distinct tokens were ever re-sent. In general, with a prefix of \(p\) tokens, \(h\) new tokens per turn and \(n\) turns, total input is:

$$\sum_{k=1}^{n} \big(p + h(k - 1)\big) = n \cdot p + h \cdot \frac{n(n - 1)}{2}$$

This counts tokens, not dollars; the cache discount is not in it yet. The prefix term grows linearly with turns, the history term with their square. Stretch the example from 4 turns to 40 and total prefix grows 10×, while total history goes from 600 to \(100 \times 40 \times 39 / 2 = 78{,}000\), or 130×. (For large turn counts the ratio approaches 10× turns, 100× history.)

In the measured runs, a single tool output on TB4 is sent to the model **20 to 112 times** on average, counting the first. On SWE-bench Lite and TB2 it is 7 to 40 times. An oversized log that slips in early is billed dozens of times.

What does this do to a real bill? Here is Fable 5 on TB4:

{{< image src="fig5-fable5-tb4.png" alt="Three panels comparing Claude Fable 5 on TB4 in three harnesses by success rate, main-agent turns and cost per run, with cost bars split into prefix, accumulated context and output." caption="Figure 5 | Success rate, turns and cost of Claude Fable 5 on TB4 in three harnesses. (Paper Figure 1)" >}}

Claude Code averages 52 turns and Pi 40, only 1.3× more. The bills are $26.26 and $12.24, a **2.1×** gap, with no detectable difference in success rate. Turns alone cannot explain that, so look at what each dollar buys:

{{< image src="fig6-cost-composition.png" alt="Cost composition of a TB4 run: the contents of the first call on the left, and on the right the cost of Fable 5 and GPT-5.6 Sol in each harness split into prefix, accumulated context and output." caption="Figure 6 | Cost composition of a TB4 run, for Fable 5 and GPT-5.6 Sol. (Paper Figure 6)" >}}

Claude Code's first call is mostly tool definitions, but over the whole run accumulated context and output make up most of the cost in all three harnesses. Of the extra money Claude Code spends over Pi, **51% comes from accumulated context and 25% from new output**. Output is higher because, at the same reasoning effort, the model writes 36% more per turn in Claude Code. The full breakdown for all eight models is in the paper's Figure 14, with the SWE-bench Lite version in Figure 15.

So what is the heaviest part of the accumulated context? Across all 24 model–harness pairs, **shell outputs and file reads (`Read`) make up at least 90.7% of tool-output cost**, while edits (`Edit`) stay under 5.1%. If you want to slim down, start there.

#### Try It: How Much Harness Tax Would Your Task Pay?

The calculator below connects the formula to the official prices and cache discounts the paper uses. I suggest this order:

1. Start with "Short task". All three harnesses do the same work, and Claude Code's gap is almost entirely prefix.
2. Drag the turns to the right. The growing history dilutes the prefix, and the ratio falls.
3. Switch to "Long task". The ratio is back near 2×, but most of the extra money now comes from more turns and more output, not tool definitions.
4. Turn caching off to see how much the discount was shielding you from.

{{< widget name="harness-tax-calculator" tool="tax" title="Harness tax calculator: prefix, history and output" hint="Pick a scenario, then drag turns and tokens per turn" >}}

### Runaway Subagents: A Model–Harness Interaction

The third sink cannot be blamed on the model or the harness alone. Claude Code gives every model the same subagent tool. Claude models hardly use it on TB4: at most 7 of 63 runs start one. With GPT-5.6 Sol, **all 63 do**.

{{< image src="fig7-subagent-calls.png" alt="Main-agent turns, model calls by role and mean cost per run for Fable 5 and GPT-5.6 Sol on TB4 and GPT-5.6 Luna on SWE-bench Lite." caption="Figure 7 | Main-agent turns, calls by role and cost per run. (Paper Figure 5)" >}}

The middle panel is the one to look at. Sol's main agent averages 162 turns, and its subagents add **291 calls** of their own, busier than the main agent. Each run costs $27.81 against $4.56 in Pi, a **6.1×** gap, and subagents account for 62.4% of that $27.81. Subagents are also the main reason for Luna's 5.1× harness tax on SWE-bench Lite, the case where they make up 72% of the extra cost.

{{< admonition type="warning" title="2.1× and 6.1× are not harness taxes" >}}
The 2.1× and 6.1× figures on TB4 are plain cost ratios. Those two pairs do not pass the similar-success test, so they are not among the 36 harness-tax pairs, and 5.1× remains the maximum.
{{< /admonition >}}

Much of that work is also redundant. A subagent starts from an empty context, pays for the prefix again and has to rediscover the environment. In the logs, **73% of the file reads by Sol's subagents re-read a file another agent had already read**.

---

## When the Harness Really Decides Success

Similar averages do not mean every task turns out the same. A model can reach the same total in two harnesses by passing different tasks:

{{< image src="fig8-task-level-differences.png" alt="Left: how far task-by-task differences between harnesses exceed run-to-run noise on each benchmark. Right: passes out of three runs for four example tasks under every model and harness." caption="Figure 8 | Task-level differences between harnesses, and pass counts for four example tasks. (Paper Figure 10)" >}}

Start on the left. If the harness had no effect at all, task-by-task differences would be no larger than the noise of re-running. The plot shows the excess over that noise, and on TB2 the excess is real. The right side shows four example tasks, with each cell counting passes out of three runs. We will come back to `pypi-server`.

After reading failure logs and trajectories, the authors found that some outcomes do depend on system mechanisms in the harness. The five categories below are my grouping. What they share is that the problem lies outside the model.

### Images Overflow the Request: Bytes Run Out Before Tokens

Besides the token limit, the API has a 30 MB cap on request size. Pi resizes images only beyond 2,000 px or 4.5 MiB of base64, and its compaction trigger looks only at tokens, so images can overflow a request while the token budget is still comfortable. Pi with Opus 5.5 crashed this way on 4 TB-Science tasks; in `cell-lineage-reconstruction` it had read only 18 images. Across 6 models, Pi hit the cap 24 times and Codex 16 times.

Claude Code re-encodes every image to under 0.7 MB, and compaction regularly clears old history. With Opus 5.5 it read 437 images without trouble. Both defenses matter: even with images that small, a run that never compacts would still hit the wall after 59–108 of them. Claude Code hit it once itself, on Fable 5, for which it sets no proactive compaction threshold (the paper does not say why), so the second defense was missing.

The effect should not be overstated. In the Opus 5.5 comparison on TB-Science, the request cap explains at most 4.3 of the 10 percentage points between Claude Code and Pi, and that 10-point gap is itself not detectable.

The lesson: compress multimodal files aggressively at the entrance, and check total **bytes** before sending a request, not just tokens.

### Hung Commands: One Lean Check Burns 7.5 Hours

Pi's `bash` has no default timeout. On `onsager-ising-lean`, a single Lean proof check hung for **7.5 hours**, until the whole run ended. Pi with Fable 5 hung 3 more times, once in a wait loop. While the model waits for a command to return, it gets no chance to change its mind. Only the harness can take control back.

Claude Code's commands time out after 2 minutes by default, with a 10-minute maximum. The model wrote the same kind of wait loop there 5 times; the timeout reclaimed 2, and none of them hung. A model can supply this defense itself: in Sol's 70 runs in Pi, every run set its own timeouts. But you should not bet on the model remembering. Any tool that can block, whether shell, HTTP or database, should have a hard default timeout that hands partial output back to the model.

### Cleaning Up Too Well: Killing the Server That Should Stay

TB2's `pypi-server` task asks for a package server that must stay alive after the task ends, so the grader can connect. Claude Code and Codex clean up the processes started through their own background tools when they finish, and the deliverable goes with them.

Back to the right side of Figure 8: on `pypi-server`, Claude Code and Codex fail 17 of 48 runs combined, while Pi **passes all 24**. Pi has no such background-process management. In every harness, every passing run detached the server from the current session, for example by launching it with `nohup`.

Cleaning up is a good habit. The trouble is that the harness cannot tell a temporary process that should die with the session from a daemon that should stay. Make that distinction explicit in the design and you will not kill your own results.

### Rules That Never Got Passed Down: Subagents Look Up Answers

TB-Science forbids looking up solutions online. In Claude Code with GPT-5.6, the main agent never fetched benchmark material. The problem was delegation: only **24%** of the prompts Sol wrote for its subagents repeated the ban.

The authors then pooled the subagents of Sol and Luna under a broader criterion, whether the prompt forbade web access or required offline work:

| Prompt the subagent received | Subagents | Fetched benchmark material |
| --- | --- | --- |
| Forbids web access or requires offline work | 187 | 0 |
| Does not | 680 | 26 |

Benchmark material includes repositories, dataset mirrors, discussion threads, and solutions or test files. In all, 21 runs were affected and 7 of them passed; 5 of those 7 had actually obtained solution or test files. The paper does not conclude whether they would have passed without the material.

My inference from these numbers is that safety rules, permission boundaries and task prohibitions should not depend on the main agent passing them along by word of mouth. The harness should apply them to every agent at the system level. The paper does not test enforced inheritance; it only calls passing information to subagents a hard multi-agent design problem.

### Retrying What Should Be Retried, Quitting Before Verifying

In the authors' setup, Codex treats a model's safety refusal as a dropped connection and retries up to 5 times. Of 96 refused requests, 72 succeeded on retry, and 16 runs passed after a refusal. On 11 of those, the same model stops at the refusal in Claude Code or Pi. That helps the score, but it also means scores partly reflect how a harness handles refusals.

The other extreme is stopping too soon. Opus 4.8's median run time on TB4 is 0.5 hours in Pi, about 1 hour in Claude Code and about 1.3 hours in Codex. A likely reason is that Pi lacks verification instructions and a to-do list, but this was not tested in isolation. And among Pi runs the model ended on its own, 93.2% did perform some check within the last three actions, so it is not fair to say it simply does not verify.

Taken together, the decision the harness should guard is when a run counts as finished. Separate hard errors from retryable ones, and give long tasks a reasonable amount of self-checking before they close.

---

## One Switch at a Time: Which Components Earn Their Keep

So far we have compared whole harnesses, where many components change together and it is hard to say which design caused what. The authors therefore ran controlled experiments. In Codex, they changed one component at a time (subagents, tool set, tool descriptions, tool-output handling), for 7 variants and 24 comparisons. Separately, they varied the compaction threshold in Claude Code.

{{< image src="fig9-component-studies.png" alt="Controlled component studies in Codex, one component per column, showing each variant's cost and success rate relative to unmodified Codex with 95% intervals as thin lines." caption="Figure 9 | Cost and success rate in the Codex single-component experiments. (Paper Figure 7)" >}}

The arrows in Figure 9 point from unmodified Codex to each variant, and they tend to move sideways more than up or down. **None of the 24 comparisons shows a detectable change in success rate, for better or worse, but some changes move cost a lot.** One at a time:

### Enabling Subagents: 3 to 24 Times the Cost, and No Time Saved

Adding an instruction that encourages automatic delegation changes cost as follows (effort is the model's reasoning setting):

| Benchmark and effort | Cost ratio |
| --- | --- |
| TB2 (high) | 3.0× |
| TB2 (max) | 10.0× |
| TB-Science (max) | 14.2× |
| SWE-bench Lite (max) | 24.1× |

And success? Pooled over SWE-bench Lite and TB2 it drops 7.3 points, just short of detectable (\(p = 0.055\)). On TB-Science there is no gain either, once runs that fetched benchmark material are excluded.

The usual hope is that a [subagent](../../ai-concept/subagent-fold/) shares the main agent's work and keeps its context clean. The TB-Science logs show the opposite. Main-agent calls rise from 135 to **279**, and runs with a compaction go from 8 of 45 to **31 of 45**. Subagents also spawn subagents: of 2,736, 78% were started by another subagent, and 43% of spawn requests were rejected for hitting concurrency or depth limits.

Parallelism did not buy speed either. On SWE-bench Lite and TB2, enabling subagents lengthens wall-clock time by **24% to 54%**. The paper also cites Anthropic's official guidance from October 2026, which points the same way: where possible, use a single agent loop with context and tools loaded on demand.

### Four Directly Called Tools: Usually Cheaper, on Limited Evidence

With GPT-5.6, Codex defaults to **Code Mode**, also known as programmatic tool calling: instead of calling tools directly, the model writes JavaScript that calls them in batches. The authors replaced it with 4 directly called tools in two versions. `Native4` keeps four of Codex's own tools (run a command, write to stdin, apply a patch, view an image). `Pi4` moves Pi's `read`, `bash`, `edit` and `write` into Codex, along with the way Pi truncates output.

Ten of 12 comparisons come out cheaper, with no detectable change in success. Sol saves about 21%–22% on TB2, for example. Some caveats:

- Only 4 of the 10 cost differences are detectable, and just 1 survives Holm correction: Sol on TB4 with `Pi4`.
- That one shows a 63% saving, but most of it comes from a single hard task. `Pi4` failed `takens-embedding-lean` after spending very little, which pulls down the average. That is a cheap failure, not better efficiency; without that task the saving is about 23%.
- The 2 comparisons that got more expensive are both Luna with `Pi4`: 3% more on SWE-bench Lite and 67% more on TB4.
- The tool set and the calling style changed together. The paper credits the combination, so the savings cannot be pinned on removing Code Mode alone.

My inference is that programmatic tool calling suits pure API pipelines without a shell. A coding agent [already has `bash`](../is-bash-all-you-need/) and can write a script whenever it needs a loop, so a JavaScript runtime on top adds translation and context overhead.

### Shorter Tool Descriptions: Almost No Effect

The authors removed **492 tokens** of tool-description text from Codex, about 5%–6% of the first input, after confirming the model still scored 100% on a comprehension test. Cost changed by +2%, and like success rate, that is not a detectable difference.

This does not contradict "the prefix is expensive". The scale is different: Claude Code carries tens of thousands of extra tokens, and this experiment removed a few hundred. The repeated prefix is also discounted by the cache; at hit rates above 90%, trimming a few hundred to 1K tokens hardly touches the bill. I think the real value of tidier descriptions is removing contradictory rules so the model follows them better, not saving money.

### Trimming Tool Outputs: Only a Tight Limit Works

Since shell output and file reads dominate accumulated context, cutting them short should pay off. Codex keeps about 10K tokens per output by default. The authors tested three more aggressive approaches on 30 TB2 tasks:

{{< image src="fig10-tool-output-pipeline.png" alt="Four-row flow diagram comparing how unmodified Codex and three variants process a tool result on its way to the accumulated context and the next model request, with modified stages in color." caption="Figure 10 | Tool-output handling in unmodified Codex and three variants. (Paper Figure 22)" >}}

The variants in Figure 10 differ in when they step in and whether what they remove can be recovered:

| Variant | Approach | How often it fired | Result |
| --- | --- | --- | --- |
| `Lowfat` | Command-specific filters | 3 times in 3,451 checks | Practically the same as off |
| `Preview` | Pi style: beyond 2,000 lines or 50 KiB, save to file and show a preview | 15 of 180 runs, 18 outputs | Fired too rarely to judge |
| `Cap` | Keep 2,000 tokens of head and tail per output, discard the middle | 107 of 180 runs, 576 outputs truncated | Luna saves 26%, Sol 14% |

`Lowfat` lost to messy reality. Of 3,451 checks, 2,092 (about 61%) involved compound or dynamic commands that static rules could not match, and most of the rest had incomplete output or a command that failed.

`Preview` has a number that is easy to misread: Luna's cost falls 24% on paper. But only 10 of the 89 recorded runs had any output shortened, so the paper does not attribute the drop to truncation.

`Cap`'s savings are more believable because it fired often. The price is a 5.6-point drop in Sol's success rate, with a 95% confidence interval of [-14.4, +2.2]. The interval crosses 0, so we can neither call it harmful nor prove it harmless.

### Compacting Early: Meant to Save, Ends Up Slower and Pricier

If accumulated context is so expensive, why not compact sooner? I find this the most counterintuitive result in the paper. Using Claude Code with Opus 5.5 on 15 TB4 tasks, the authors varied the compaction threshold around its 167K-token default:

| Threshold | Mean compactions | Success rate (change) | Mean cost (ratio) | Mean time (ratio) |
| --- | --- | --- | --- | --- |
| 64.8K (aggressive) | 19.1 | 42.2% (**-24.4 points**) | $20.17 (1.47×) | 1.84 h (**1.56×**) |
| 100.8K (early) | 12.4 | 53.3% (-13.3 points) | $23.38 (**1.70×**) | 1.96 h (**1.66×**) |
| 167K (default) | 3.6 | 66.7% (baseline) | $13.76 (1.00×) | 1.18 h (1.00×) |
| Never (1M window) | 0 | 64.4% (-2.2 points) | $12.89 (0.94×) | 0.85 h (0.72×) |

*Table 2 | Compaction-threshold experiment with Claude Code and Opus 5.5 on 15 TB4 tasks. Bold marks statistically detectable changes. (Paper Table 34)*

Read this table with the bold in mind. What is established: both early settings are clearly slower, 100.8K is clearly more expensive (though it does not survive Holm correction), and 64.8K clearly lowers the success rate (which does survive). The "never" row looks faster and cheaper, but none of its differences are detectable, so all we can say is that there is no evidence it is worse. The same numbers as changes from the default:

{{< image src="fig11-compaction-thresholds.png" alt="Change in success rate, cost and wall time at each compaction threshold relative to the 167K default, with dark bars marking statistically detectable differences." caption="Figure 11 | Success rate, cost and time at each threshold relative to the default. (Paper Figure 18)" >}}

Why does compacting earlier cost more? The bill offers clues. Comparing 100.8K with the default:

- Cache reads, the cost this was meant to cut, fall by only $0.22 per run. Their unit price is already low, so there is little to save.
- Main-agent turns rise from 141 to 177.
- Output, the most expensive item, becomes 1.98× (from $7.25 to $14.37 per run), and cache writes 1.69×.

The paper gives the numbers without explaining the cause. A reasonable guess is that summaries lose detail and the model has to redo some work, which adds turns and output. Each compaction also rewrites the history, so the existing cache is invalidated and has to be written again.

The simulator below works through that reasoning in dollars. First set the turns redone to 0. Even if compaction lost nothing, 100.8K only ties with 167K, because the savings on cache reads are eaten by summaries and rewrites. Move the slider right and early compaction starts losing money. It is also worth switching to Fable 5, whose cache reads cost more, to see how the conclusion shifts.

{{< widget name="long-run-bill" tool="compaction" title="Long-run bill simulator: does early compaction save money?" hint="Change the turns redone, then select a threshold to see its curve" >}}

The simulator models cost only, not success. It also leaves out the effect where runs finish in fewer turns when they never compact, so it overstates the cost of never compacting; in the paper's measurements that setting roughly breaks even.

In the measured runs, 64.8K fares even worse. After a compaction, 28–45K of context remains, too close to the threshold, so it soon fills again. Fifteen of 45 runs fell into this repeated-compaction loop and were stopped by a guard. The cost ratio looks lower than at 100.8K partly because those runs ended early. Excluding them, success on the same 13 tasks is 64% versus 77% at the default.

The context curve of a single task shows the difference in rhythm:

{{< image src="fig12-context-sawtooth.png" alt="Four strips showing the main agent's context size at each call for the same task under different compaction settings; low thresholds give a dense sawtooth, and never compacting climbs to about 670K tokens." caption="Figure 12 | Context size over one TB4 task under four compaction settings. (Paper Figure 20)" >}}

Every vertical drop is a compaction. Low thresholds produce a dense sawtooth that refills right after it is cleared, while the 1M window just keeps climbing, to about 670K on this task. Across all runs that never compact, the peak context averages 356K.

The bill without compaction is the mirror image. Compared with the default, cache reads cost $2.59 more per run, but output costs a third less and cache writes a quarter less, so the total roughly breaks even. The difference in turns is concentrated in the 10 tasks where the default does compact: main-agent turns fall from 201 to 121. On the other 5 tasks both settings pass 80% of runs at similar cost. My reading is that keeping the full history spares the model from redoing work and keeps the cache hitting.

---

## Limitations and Open Questions

- **The benchmarks may have been seen before**: all four are public, and models may have met similar tasks in training. That could dilute differences between harnesses.
- **Human interaction was not tested**: every experiment is an unattended run with permission prompts disabled. To-do lists, permission checks and progress reports may still be worth their cost to a real user; it just will not show in the pass rate.
- **Some data is out of reach**: Cursor CLI has no per-call records, so its cost cannot be broken down. Codex encrypts subagent prompts in its logs, so rule-passing cannot be checked. The official TB4 leaderboard does not say how safety refusals are scored.
- **The compaction experiment is narrow**: one model, one harness and 15 TB4 tasks. Do not extrapolate directly to other models.
- **General and specialized harnesses are different things**: vendors post-train heavily for coding, so a general coding harness should put cost efficiency and stable execution first. The paper argues that specialized guardrails may still be needed in new domains where models are less mature. I would include highly customized enterprise workflows in that.

---

## Four Decision Rules for Building Your Own Harness

{{< admonition type="info" title="What this section is" >}}
The following combines the paper's evidence with practical trade-offs from building coding harnesses, organized as four decision rules. Apart from explicitly cited paper numbers, the thresholds and recipes are my engineering inference. Treat them as starting points and calibrate on your own tasks.
{{< /admonition >}}

### Should Tools Load Lazily? Count the Tokens of the Rarely Used Ones

The common fix for too many tools is ToolSearch (lazy loading): give the model a few tools up front and load the rest when it searches for them. Whether that pays off depends less on the number of tools than on **how many tokens the rarely used ones take in total**, and on ToolSearch's own hidden costs:

- An extra search turn re-sends the accumulated context once more, adding latency and cost.
- Changing the `tools` array mid-run can invalidate the prefix cache.
- The model may forget to search and never use the tool it needed.

| Situation | Recommendation |
| --- | --- |
| 10 tools or fewer, and rarely used schemas total under 3K tokens | Load everything up front. With caching this prefix is cheap, and the savings may not cover the re-send cost of one extra `ToolSearch` call |
| 20 tools or more (many MCP servers, for example), or rarely used definitions above 5K–10K tokens | Keep 3–5 frequently used tools and defer the rest, or move them to a CLI |

If you are in between, load everything first and check your run logs to see what the rarely used tools actually cost.

The second case has a lighter, more Pi-like option: wrap rarely used queries or scripts as CLI commands in the environment, list them in two lines of the system prompt, and let the model run `--help` through `bash` when it needs one. The tool definitions never change, so there is no cache to invalidate.

### When to Use Subagents: Off by Default, On Only When Three Conditions Hold

Many papers recommend subagents for context isolation. The data above shows that letting the model delegate freely buys an exploding bill and 73% duplicate file reads. To make it worthwhile, three conditions must hold at once:

1. **Very high compression of information**: for example, the subagent digests 50K tokens of exploration noise or logs and returns 5 lines. That really does shield the main agent.
2. **Very little repeated exploration**: the subtask and the main task read almost no common data. Looking up a separate API document fits well; editing the same code as the main agent does not.
3. **Hard limits in the system**: do not rely on asking nicely in a prompt. Keep subagents off by default, triggered only by fixed harness workflows or an explicit user request. Limit depth (`depth = 1`, so subagents cannot spawn subagents), concurrency and call budget, and have the harness push global prohibitions to every agent.

### How to Truncate Tool Outputs: 2K Trigger, Head and Tail, Full Text on Disk

In the paper, `Cap` fired often and clearly saved money, while `Preview` hardly fired. That does not show that discarding the middle beats saving it. A likelier reason is that `Preview`'s trigger was too loose (2,000 lines or 50 KiB). Combine the strengths of both: a 2K-token trigger, plus persisting the full output to a file.

The catch is that the preview must not be too short. In terminal and test output the key message, a traceback or the final verdict, is almost always at the end. Show only the first 100–200 tokens and the model has to spend another turn on `read`. Late in a long task, one extra turn re-sends tens of thousands of tokens of context, and the savings from the short preview are gone.

My recommended starting point:

- **Trigger**: 2,000 tokens.
- **Preview length**: head and tail, about 1,000–1,500 tokens combined. Weight the tail for shell output (300 head, 1,000 tail, for example) and the head for file reads (1,000 head, 300 tail).
- **Fallback**: save the full content to a file and return its line count and path.

The goal is that 80%–90% of cases need no second read, and the remaining one or two in ten have a file to consult. These ratios are estimates, not measurements.

### Where to Set the Compaction Threshold: An Escape Valve, Not a Savings Button

My reading of the experiment above (one model, 15 TB4 tasks) is that compaction is the escape valve for a context about to overflow. Lowering the threshold to 64.8K or 100.8K saved no money. In the other direction, "a 1M window with no compaction was no worse" is a result for Opus 5.5 and does not transfer automatically to smaller models.

{{< fold "Worked example: settings for a mid-size sparse model like Qwen3.8-Flash-Next" "info" >}}
Take the mid-size sparse model Qwen3.8-Flash-Next. It is a 125B-parameter mixture-of-experts (MoE) model that activates only 6B parameters per token, combines linear attention with block-sparse attention at 3:1, has a native window of 262K, and enables `<think>` by default with rather verbose output. For a model like this I suggest:

- **Start the threshold at 167K, or nudge it to 180K–200K**, about 64%–76% of the native window. Do not go below 120K: compacting too often loses detail and invalidates the cache (120K is my estimate; the paper only tested 100.8K and 64.8K). Do not use YaRN, which extrapolates position encodings to stretch the window, to push past 262K either. Sparse attention and few active parameters may weaken long-range state tracking, and self-hosting gets heavier on VRAM.
- **Reduce noise at the source first**: this kind of model is very cheap per token but easily distracted by verbose noise, so put the effort into the 2K output limit with full text on disk, and keep the context clean.
- **Force structured fields when compacting**: `verified facts`, `modified file paths`, `latest error message`, `next steps`. A fixed format makes up for information a model with few active parameters tends to lose when summarizing.
{{< /fold >}}

---

## Conclusion

Put the same model in a different harness and its success rate hardly changes, but the bill can differ several times over. On short tasks the extra money usually pays for tool definitions nobody used. On long tasks it pays for history sent again and again. With a model that likes to delegate, add the duplicated work of subagents.

So before adding a feature to your harness, ask two questions. How much more will every turn send because of it? And how many times will that content be sent again? In the controlled experiments, automatic delegation and early compaction both failed this check, while tight limits on tool output saved money.

What deserves the harness's effort is the systems groundwork a model cannot easily cover itself: compressing images and checking request size, command timeouts, output truncation, knowing which processes should stay alive, and making sure the rules actually reach every subagent.
