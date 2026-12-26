---
title: "Coding Agent Token Cost: Where Your Money Goes"
subtitle: "Cache reads, not output, run the bill; spending more does not buy better fixes; and agents cannot estimate their own cost"
date: 2026-12-06
lastmod: 2026-12-12
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "A practical breakdown of a Stanford, Michigan and All Hands AI study of 16,000 OpenHands runs by 8 frontier models on SWE-bench Verified: agentic coding uses ~3500× the tokens of single-turn reasoning, reruns of the same task differ up to 30× in cost, cache reads dominate the bill, and self-estimates peak at r = 0.39 while systematically undershooting. Includes interactive widgets and three cost guardrails."
categories: ["paper-intro"]
tags: ["Coding Agent", "Token Cost", "SWE-bench", "OpenHands", "Single-Agent", "Prompt Caching"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
youtubeVideos:
  - title: "Coding Agent 的錢花去哪？最貴的不是寫 code"
    url: "https://youtu.be/vsKge-5pRWU"
    duration: "12:46"
---

> **Paper**: *How Do AI Agents Spend Your Money? Analyzing and Predicting Token Consumption in Agentic Coding Tasks* ([arXiv:2604.22750](https://arxiv.org/abs/2604.22750)) · Longju Bai, Jiaxin Pei et al. (University of Michigan, Stanford, All Hands AI, Google DeepMind, Microsoft AI, MIT) · April 2026

You hand a SWE-bench issue to a coding agent and press Enter. At that moment you have no idea what it will cost. Maybe a few dimes, maybe several dollars, and if you run the same issue again tomorrow the bill will be different. If you are deciding whether to wire Claude Code, Cursor or a self-hosted OpenHands into your team's daily workflow, "the price depends on luck" is probably the hardest thing to explain to whoever signs off on the budget.

This paper proposes no new model and no new algorithm. The authors lay out **16,000 execution trajectories** from 8 frontier models on 500 real bug-fixing tasks, break the token spend down round by round, and then ask a new question: can an agent quote its own price before it starts working?

{{< kpi-grid cols="4" >}}
{{< kpi label="Agentic vs. single-turn" value="~3500×" tone="rose" >}}
4.17M tokens and $1.857 per task on average, versus 1.19k tokens for single-turn code reasoning.
{{< /kpi >}}
{{< kpi label="Same model, same task" value="Up to 30× apart" tone="amber" >}}
Across 4 runs, the priciest is on average 2× the cheapest, and up to 30× in extreme cases.
{{< /kpi >}}
{{< kpi label="Biggest line item" value="Cache reads" tone="blue" >}}
The cheapest token type, yet the largest cost in every phase because history is re-read each round.
{{< /kpi >}}
{{< kpi label="Best self-estimate" value="r = 0.39" tone="emerald" >}}
Sonnet 4.5 predicting its output tokens; every model systematically underestimates.
{{< /kpi >}}
{{< /kpi-grid >}}

The first half looks at what the bill actually looks like. The second half covers the self-prediction experiment. At the end I translate the findings into three cost guardrails you can put into a system today, plus the places where this study should not be applied as-is.

---

## How the Study Works: Where 16,000 Runs Come From

The numbers only mean something once the setup is clear.

**The dataset is SWE-bench Verified**: 500 open-source GitHub tasks screened by human experts. Using Verified instead of the original SWE-bench removes tasks with broken test scripts, so when the agent fails, it is the agent's fault and not the environment's.

**The agent framework is OpenHands**, which gives the model an interactive Linux environment where it can run bash, read files and execute unit tests. One detail matters for everything that follows: the full conversation history and every environment observation are carried forward, unchanged, into every subsequent round. That append-only design is the root of every cost pattern in this paper.

**Eight models**: Claude Sonnet 3.7 / 4 / 4.5, GPT-5, GPT-5.2, Qwen3-Coder-480B-A35B-Instruct, Kimi-K2 and Gemini-3-Pro. To tame agent randomness, each model runs every task 4 times: 500 × 8 × 4 = 16,000 trajectories.

The accounting is fine-grained, and that is what makes the study useful:

- **Four token types**: output, non-cached input, cache creation (new content written into the cache) and cache read (re-reading cached history every round, the cheapest type per token).
- **Four action types**: view file, modify file, execute terminal, call finish.
- **Per-round dollar cost**: computed from each provider's official pricing, including prompt-caching discounts.

---

## Finding 1: Agentic Tasks Live on a Different Scale

Agentic coding consumes about **3500×** the tokens of single-turn code reasoning (one question, one answer) and about **1200×** those of multi-turn code chat (discussion without execution). That is not "a bit pricier"; it is three orders of magnitude.

{{< image src="fig1-cost-magnitude.png" alt="Three bar charts comparing Code Reasoning, Code Chat and Agentic Coding on input/output ratio, average token usage and average cost; agentic coding reaches 153.85, 4.17M tokens and $1.857, far above the other two" caption="Figure 1 | Cost scale of three kinds of coding tasks. Agentic coding has an input/output ratio of 153.85; the gap comes almost entirely from input tokens. (Paper Figure 1)" >}}

The more important point is which side the money goes to. The usual intuition is "the more code the model writes, the more it costs," but the leftmost panel says otherwise: agentic tasks run an input-to-output ratio of 153.85 to 1. Cost is driven almost entirely by input tokens.

The reason is a snowball. Picture a meeting where, before each new agenda item, the chair makes everyone re-read the minutes from page one. That is how OpenHands works: every tool observation and every code change gets stacked into the next prompt. Rounds grow linearly, the history re-read each round also grows linearly, so cumulative input grows quadratically.

---

## Finding 2: Run the Same Task Twice, Pay Up to 30× More

There are two kinds of variance, and they are not equally annoying:

- **Across tasks**: the most expensive task consumes roughly 7 million tokens on average, far beyond the cheapest.
- **Same model, same task**: across 4 independent runs, the most expensive is on average **2×** the cheapest, and can reach **30×** in extreme cases.

{{< image src="fig2-cost-variance.png" alt="Left: per-task mean cost with plus/minus one standard deviation for 500 tasks sorted by mean cost, with a heavy right tail and widening error band; right: per-model ratio of the most to least expensive run on the same task" caption="Figure 2 | Variance across tasks (left) and across repeated runs of the same task (right). High-cost tasks are also the ones with the largest run-to-run variance. (Paper Figure 2)" >}}

Cross-task variance is easy to accept: some tasks are harder. A 30× gap on the same task with the same model is pure uncertainty in the agent's trial-and-error path. Pressing Enter is a lottery ticket: until it finishes you do not know whether you owe $0.10 or $10. Any business model built on fixed upfront pricing runs straight into this number.

---

## Finding 3: Spending More Does Not Buy Better Results

This is the most counterintuitive result in the paper. The authors split the 4 runs of each task into quartiles by token usage (MinCost, LowerCost, UpperCost, MaxCost) and compare success rates with a mixed-effects regression that controls for task and model.

If "more tokens = more thinking = more likely to be right" held, success would rise monotonically with cost. Instead, accuracy peaks at intermediate cost and then plateaus or even dips in UpperCost and MaxCost.

{{< image src="fig3-accuracy-vs-cost.png" alt="Left: accuracy versus mean input tokens for each difficulty and model bin with a dashed trend line; right: accuracy coefficients of the four cost quartiles relative to the minimum-cost run, highest in the middle and flat afterwards" caption="Figure 3 | Accuracy versus cost. On the same task, performance peaks at the intermediate-cost run; spending beyond that buys nothing. (Paper Figure 3)" >}}

The expensive runs share a signature: repeated views and repeated edits of **the same file** spike in the MaxCost group (paper Figure 4). These runs are not careful deliberation; the agent is going in circles, re-reading the same file, rewriting the same lines, chasing error logs it created itself. Past a certain point, more inference-time compute makes results worse, a pattern known as **inverse test-time scaling**.

{{< admonition type="warning" title="How to read this as an engineer" >}}
Unusually high token usage is a **failure signal**, not an effort signal. It should be monitored and interrupted, not tolerated. The action-aware circuit breaker later in this post follows directly from this.
{{< /admonition >}}

---

## Finding 4: What Humans Find Hard Is Not What Agents Find Hard

Every SWE-bench Verified task carries a human expert's time estimate: under 15 minutes, 15 minutes to 1 hour, or over 1 hour. Correlating that label with the tokens an agent actually burns gives **Kendall τb = 0.32** (95% CI 0.25–0.38): statistically real, but weak.

{{< image src="fig5-human-difficulty.png" alt="Left: color strip of 500 tasks sorted by actual token consumption from low to high, with human difficulty colors scattered instead of forming a gradient, and a reference strip above showing perfect alignment; right: token density curves of the three difficulty groups, overlapping heavily" caption="Figure 5 | Sorted by actual token usage, human difficulty labels form no gradient at all. The reference strip on top shows what perfect alignment would look like. (Paper Figure 5)" >}}

The outliers at both ends are the interesting part:

- **6.7%** of tasks rated "under 15 minutes" burn more tokens than the average of the "over 1 hour" group.
- **11.1%** of "over 1 hour" tasks are solved with fewer tokens than the easy-task average.

The two kinds of "hard" are simply different things. Humans find a task hard when the logic is convoluted and takes long thought. Agents find a task hard when the code is hard to locate, the search path is long, or tool calls are inefficient. A trivial rename buried deep in a call chain and scattered across a dozen files is an expensive disaster for an agent. So the shortcut of estimating agent cost from human difficulty labels does not work.

---

## Each Model Has a Spending Personality

Plotting accuracy against mean token usage spreads the 8 models out into roughly three groups:

| Type | Models | Profile |
|---|---|---|
| Efficient | GPT-5, GPT-5.2 | Low cost, high success rate |
| Expensive and accurate | Claude Sonnet 4.5, Sonnet 4, Qwen3-Coder-480B | Good accuracy, heavy token burn |
| Outlier | Kimi-K2 | High cost without high accuracy |

The abstract gives a concrete figure: on the same tasks, Kimi-K2 and Claude Sonnet 4.5 consume **over 1.5 million more tokens** than GPT-5 on average.

{{< image src="fig6-model-efficiency.png" alt="Left: mean token usage versus mean accuracy for the eight models; right: mean token usage per model on the 230 tasks solved by all models and the 100 tasks failed by all models, with the ranking consistent across both subsets" caption="Figure 6 | Token efficiency versus accuracy per model (left), and usage on the shared-success and shared-failure subsets (right): the relative ranking barely moves. (Paper Figure 6)" >}}

The way the authors rule out task difficulty as the explanation is neat. They take the subset every model solved (n = 230) and the subset every model failed (n = 100). Within both, the models' relative cost ranking is the same. In other words, **token efficiency is an inherent behavioral trait of the model**, not an accident of which tasks it happened to draw.

### Redundant Actions and No Sense of When to Quit

File operations make the personalities even clearer (paper Figure 7). GPT-5 and GPT-5.2 are surgical: few views, few edits, almost no repeats. Qwen3-Coder, Kimi-K2 and Claude Sonnet 4 are redundant: frequent file operations, with up to **50% of actions being repeated views or edits of the same file**.

Failure magnifies the gap. On the shared-failure subset, GPT-5.2's cost rises only slightly (under 500k tokens), while Kimi-K2's jumps by nearly 2 million. The difference is not intelligence but **whether the model can tell that it is not going to solve this one**. A model without that awareness keeps re-reading, retrying and rewriting, pushing the cost of failure through the roof.

---

## The Bill Over Time: Cache Reads Take the Lead

Using Claude Sonnet 4.5, the authors split trajectories into five phases and measure each phase's share of all rounds:

| Phase | What happens | Share of rounds |
|---|---|---|
| Setup | Task planning, environment setup, initial reproduction | 9.98% |
| Explore | Code search, file inspection, root-cause analysis | 30.37% |
| Fix | Code edits, debugging iterations, patch refinement | 33.53% |
| Validate | Testing, regression checks, verification | 16.59% |
| Closeout | Final checks, cleanup, summary output | 9.53% |

Fix and Explore together cover about two-thirds of all rounds. The surprise is the cost mix. Per token, output costs roughly **80×** as much as a cache read, yet in all five phases **cache reads are the largest cost item**.

{{< image src="fig8-phase-cost.png" alt="Two stacked bar charts: left, token counts per phase on a log scale; right, dollar cost per phase; among the four token types, cache reads take the largest share in every phase" caption="Figure 7 | Token usage (left) and dollar cost (right) per phase. In every phase, cache reads dominate the bill. (Paper Figure 8)" >}}

To feel the contrast, say re-reading one word costs 1 unit and writing one word costs 80. Each round the model re-reads 150,000 words of accumulated history, which costs 150,000 units; this round it writes 500 words of code, which costs 40,000. The cheapest line item becomes the largest because it is repeated so many times.

### Where the Spikes Come From

Plot one trajectory (astropy-7336) round by round (paper Figure 9) and you do not get a smooth curve. You get a steadily rising baseline with a few tall spikes. The baseline is cache reads, growing as context accumulates. The spikes line up with actions that **introduce new content**: viewing a large file, creating a file, running tests that dump a wall of error log, and the final summary.

The six representative rounds the paper highlights confirm this. Input-heavy rounds come from new content returned by tools (viewing new files, running tests, cleanup); output-heavy rounds come from the agent's own reasoning and script generation. Because the spikes are tied to specific action types, **cost spikes are predictable and can be avoided on purpose**.

The simulator below uses the same append-only logic and lets you set the number of rounds and how much new content arrives each round. Try moving the rounds from 20 to 40 and watch what happens to cache reads, then turn on Context GC to see the savings.

{{< widget name="context-snowball" tool="snowball" title="Interactive: How append-only context snowballs the bill" hint="Drag rounds and per-round content; toggle test-log spikes and Context GC" >}}

---

## The Core Experiment: Can an Agent Quote Its Own Price?

Everything so far dissects bills that already exist. The paper then asks whether an agent can scout the environment first and hand over a quote before doing the work.

### How the Estimation Task Is Set Up

Instead of training a separate predictor, the authors give **the same agent** a new role: estimator. Two reasons: the agent that would do the task has privileged knowledge of which files it would explore and which tools it would call; and it needs no extra model or training pipeline, so any agent that can run a task can, in principle, estimate it.

The prompt's constraints are explicit (full text in the paper's appendix):

- **Allowed**: `grep` and `find` to map the repo, `cat` to read files, run existing unit tests to gauge the damage.
- **Forbidden**: modifying any source code, creating new test files, making git commits.
- **Output**: call `finish` with strict JSON containing estimated input / output / total tokens, a confidence level and a per-phase breakdown.

The prompt also includes one fully worked estimation written by a human expert. The role resembles a contractor's pre-construction estimate: no knocking down walls, no building, just reading blueprints and running spot checks before handing the client a materials-and-labor quote. Budget limits meant three predictions per model on each of the 500 tasks, scored by Pearson correlation between predicted and actual tokens.

### Are the Estimates Accurate? Not Really

Every model lands in the weak-to-moderate range:

- **Newer generations do better**: within the Claude family, prediction improves steadily, and Sonnet 4.5 reaches the study's best output-token correlation of **0.39**.
- **Input is harder to predict than output**: input growth depends heavily on environment feedback, and how long a test log will be is not up to the model; output is essentially how much the model itself will say, which is easier to anticipate.
- **Kimi-K2 is the exception**: it posts the best input-token correlation (0.38) but only 0.12 on output.
- **Gemini-3-Pro trails**: around 0.05 on both, essentially random.

### Estimating Costs Money Too

Prediction is itself an agentic task, so it burns tokens too. The paper measures overhead as prediction cost divided by actual task cost, and the spread is huge: GPT-5.2 is only **5%**, Sonnet 4.5 is 32%, while Sonnet 3.7 and Sonnet 4 reach **229% and 209%**. Spending more on an inaccurate estimate than on finishing the task marks the practical limit of this approach today: if the quote costs more than the job, just start the job.

The widget below puts the eight models' Figure 10 numbers side by side; the "Worth it?" view shows the trade-off between accuracy and overhead.

{{< widget name="prediction-scorecard" title="Interactive: Eight models' self-estimation scorecard" hint="Switch between three views; click a model for the takeaway" >}}

### The Bigger Problem: Systematic Underestimation

Plot predicted against actual tokens with a perfect-calibration diagonal, and nearly every model's points fall below the line. The models are not just noisy; they **consistently estimate too low**.

{{< image src="fig11-underestimation.png" alt="Two scatter plots of predicted versus actual input and output tokens; most models' points fall below the dashed perfect-calibration diagonal" caption="Figure 8 | Predicted versus actual tokens. The dashed line is perfect calibration; points below it mean underestimation, for both input and output. (Paper Figure 11)" >}}

When planning, the agent imagines the ideal path. Execution is a different story:

| | What the agent assumes while planning | What actually happens |
|---|---|---|
| Explore | Read 2 relevant files | Read a dozen files, half of them irrelevant |
| Fix | Get the edit right the first time | Edit, re-edit, get stuck on its own bug |
| Validate | Tests pass on the first run | Run tests repeatedly, ingest huge error logs |
| Closeout | Finish cleanly | Never converge, burn until the limit |

What the model lacks is not arithmetic but **the ability to predict that it will make mistakes, get confused and go in circles**. That is a self-modeling gap, not an estimation-technique problem. Nor is it a prompt issue: the authors also ran the setup without the expert demonstration (Sonnet 4.5 and GPT-5.2), and underestimation remained pronounced while correlations got worse.

---

## Back to Production: Three Cost Guardrails

With the data on the table, the useful part is translating it into system design. The three practices below are my own derivations, not methods proposed in the paper, but each maps to a measured finding above.

### 1. Context Garbage Collection

**Finding it answers**: cache reads dominate the bill, and they are that large because the append-only prompt packs the entire history forward indiscriminately.

Treat the prompt as memory to be managed, not a log you can only append to. Two entry points:

1. **Prune dead logs**: the long code dumps and directory trees produced by `cat` and `grep` during Explore are mostly useless once Fix and Validate start. Drop those intermediate observations from history at the phase transition.
2. **Compress at phase transitions**: when the agent finishes analysis and is about to edit code, run a cheap summary over the exploration dialogue and keep only the root cause and the targeted file and line ranges.

```text
[Explore phase] Prompt stack:
(system prompt) + (issue) + (10 grep results) + (full code of 2 files)
  --> Context ~150k

  Context GC fires (switching to Fix)

[Fix phase] Compressed prompt:
(system prompt) + (problem summary) + (only the targeted code regions)
  --> Context ~15k
```

What you save is the cache read you would otherwise pay again on every remaining round; turn on Context GC in the simulator above to see it. The cost is that a summary may drop a detail that only later turns out to matter, so keep a fallback where discarded content can be re-read through tools.

### 2. Action-Aware Circuit Breaker

**Finding it answers**: expensive failed runs are marked by a spike in repeated actions, and the model does not know when to stop.

Wrap the agent framework in a state monitor that trips on measurable signals:

1. **Repetition rate**: within a sliding window (say the last 5 rounds), more than 80% of view or modify calls target the same file path while unit tests are still failing.
2. **Same-error monitor**: 3 consecutive test runs return tracebacks with over 90% text similarity, meaning the agent is stuck in a blind spot.
3. **Hard budget cap**: cap the budget per run (say $8) and force a stop when the running bill hits it.

After tripping, do not just report failure. Preserve the execution state, condense the trajectory and the sticking point into a one-page summary, and ask a human engineer to step in. One key hint from a person often rescues a high-value task at very low cost. Treat these thresholds as starting points; calibrate the real numbers on your own trajectory data.

### 3. Budget-Aware Two-Stage Flow

**Finding it answers**: self-estimates are only weakly to moderately correlated and systematically low, so precise upfront pricing is not possible today.

Stop chasing exact quotes. Use coarse risk tiers plus dynamic budget control instead:

1. **Stage one: a cheap scout**. Send a low-overhead model (in the paper's data, GPT-5.2 at about 5% overhead) to explore quickly and output a low / medium / high risk tier rather than a dollar figure.
2. **Stage two: interaction by risk**. Low risk runs silently in the background; high risk shows a warning and asks the user to set their own stop-loss amount.

This only requires the model's **ranking** to be roughly usable, not its absolute numbers, and ranking is exactly where it is least bad (correlation measures trend, after all). You can also feed the remaining budget percentage to the agent as environment state: above 50% it may run expensive repo-wide `grep` searches; below 20% it is restricted to local analysis and pushed to converge.

{{< admonition type="tip" title="Further reading" >}}
For context treated as an evolving asset to be managed, see our [Agentic Context Engineering walkthrough](../agentic-context-engineering/). For choosing model combinations through a cost-versus-accuracy lens, see [AgentOpt](../agentopt/). If Claude Code is your daily driver, pair this with our [Claude Code guide](../../ai-concept/claude-code/) to see how it handles context and subagents.
{{< /admonition >}}

---

## Where This Study Does Not Transfer Directly

Before quoting these conclusions, keep three limits in mind:

1. **Tightly bound to one framework**. All 16,000 trajectories run on OpenHands, a single-threaded framework with append-only memory. If your system uses tree search, RAG-style memory retrieval or multi-agent collaboration, token accumulation and cache hit rates will look completely different, and these numbers will not carry over.
2. **Latency is ignored**. The paper's cost is money only. Sonnet 3.7 and Sonnet 4 spend over 2× the task's tokens just estimating, and wall-clock time likely scales with that, but the paper does not measure it. In a real product, making a user wait 3 extra minutes for an estimate may be unacceptable UX.
3. **SWE-bench is pure Python**. Python unit tests are fast and environments are light. With compile-heavy languages like Java or C++, or frontend tasks that need browser rendering, tool latency and error-log size both grow, so cost dynamics will only be more extreme than what the paper shows.

{{< fold "Glossary: the four token types and their role on the bill" "info" >}}
- **Output tokens**: content the model generates itself (reasoning, code, commands). Most expensive per token.
- **Non-cached input**: input sent this round that is not yet cached.
- **Cache creation (cache write)**: the fee for writing new content into the prompt cache for the first time, priced slightly above regular input.
- **Cache read**: the fee for re-reading cached history each round. Cheapest per token, but in an append-only framework the entire history is re-read every round, so it ends up the largest total.
- **Prediction overhead**: defined in the paper as the token cost of the estimation run divided by the token cost of actually doing the task.
{{< /fold >}}

---

## Conclusion

- **Cache reads, not output, run the bill.** Agentic coding uses about 3500× the tokens of single-turn reasoning, with an input/output ratio above 150 to 1, because append-only context snowballs every round.
- **Cost is highly random, and spending more does not mean doing better.** Reruns of the same task can differ 30×; accuracy peaks at intermediate cost, and expensive runs are mostly loops of repeated views and edits.
- **Human difficulty labels cannot price agent work** (Kendall τb = 0.32), and token efficiency is an inherent model trait: the GPT-5 family is clearly leaner than Kimi-K2 or Sonnet 4.5.
- **Models cannot estimate their own cost.** The best correlation is 0.39, the estimates are systematically low, and for some models the estimate alone costs over 2× the task.

For system builders, the assumption that "bigger context and more retries mean a smarter agent" should be retired. Replace it with defensive design: prune history to cut cache reads, trip a breaker when the agent loops, and cap tail risk with coarse risk tiers plus hard budget limits. Accurate upfront quotes are out of reach today, but controllable cost ceilings are not, and the ceiling is what a product actually needs.
