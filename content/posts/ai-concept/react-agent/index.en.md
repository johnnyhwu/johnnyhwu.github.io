---
title: "ReAct Agent Explained: Thought, Action, Observation"
subtitle: "From the reasoning-and-acting loop in Yao et al. to function calling and coding agent harnesses, plus the three ways it fails: loops, hallucinated observations and context bloat"
date: 2026-12-26
lastmod: 2026-12-26
draft: false
difficulty: 2
url: "ai-concept/:contentbasename"
description: "What is a ReAct agent? A practical breakdown of the Thought → Action → Observation loop from Yao et al. (ICLR 2023), ReAct vs chain of thought, how it became function calling and coding agent harnesses like Claude Code, and three failure modes (repetitive loops, hallucinated observations, context bloat) with fixes. Includes a step-by-step ReAct loop simulator."
categories: ["ai-concept"]
tags: ["ReAct", "Single-Agent", "Agent Harness", "Prompting"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

You inherit an unfamiliar repo and ask a chatbot: "Is this project on Pydantic v1 or v2?" It answers with confidence: "Most projects use v2 now, so switch to `model_validate()`." Sounds reasonable, except it never opened `pyproject.toml`. A coding agent such as Claude Code usually does something else first: it reads the file, sees `pydantic>=1.10,<2`, and tells you to keep the v1 API.

The gap between those two answers is the whole point of a 2022 paper: **let the model think and look things up in turns, so its reasoning has something real to hold on to.** The paper is ReAct, and almost every AI agent today descends from it. This post starts from the original loop, compares it with chain of thought, follows it into modern function calling and coding agent harnesses, and ends with the three failure modes you will hit in practice.

{{< kpi-grid cols="4" >}}
{{< kpi label="Pure-CoT failures that were hallucinations" value="56%" tone="rose" >}}
Human study on HotpotQA in the original paper; for ReAct failures the share was 0%.
{{< /kpi >}}
{{< kpi label="ALFWorld success (best run)" value="71% vs 45%" tone="emerald" >}}
ReAct against Act, the same agent with the reasoning removed, on the same prompts.
{{< /kpi >}}
{{< kpi label="ReAct failures that were reasoning errors" value="47%" tone="amber" >}}
Including runs stuck repeating earlier thoughts and actions.
{{< /kpi >}}
{{< kpi label="The three fields of the loop" value="T → A → O" tone="blue" >}}
The model writes Thought and Action; only the environment may write Observation.
{{< /kpi >}}
{{< /kpi-grid >}}

---

## What Is a ReAct Agent?

**ReAct (Reasoning + Acting) is an agent design in which a large language model interleaves reasoning and actions: it writes a Thought to decide the next step, emits an Action that calls a tool, receives the tool's result as an Observation, and keeps reasoning from there until it can answer.** It comes from Yao et al.'s 2022 paper "ReAct: Synergizing Reasoning and Acting in Language Models" (ICLR 2023), and it is the template for most agent loops in use today.

It has nothing to do with the React front-end library. The capital A is the hint: Re for Reasoning, Act for Acting.

The division of labour, in one line each:

- **Thought**: the model's inner monologue in plain language. It breaks the problem down, decides what to look up next and updates its view after each result.
- **Action**: a tool call the model emits, such as a search, a file read or a shell command.
- **Observation**: the real result from the tool or environment, pasted into the context by code. The model does not write it.

## The Problem ReAct Solves: Models That Only Think, or Only Act

Before ReAct, there were two ways to get a language model through tasks that need outside knowledge or many steps, and each was missing half the picture.

**The first was reasoning only.** Chain of thought (CoT) has the model write out its reasoning before answering, which works well for arithmetic and commonsense problems. But all of that reasoning happens inside the model. Its facts come from training data and cannot be checked or refreshed, and the longer the chain, the further an early wrong fact gets amplified. The paper calls this reasoning that is not grounded, and the result is factual hallucination.

**The second was acting only.** Other work had the model emit action sequences directly: click, search, move, in a web page or a text game. That does interact with the world, but the model has no room to stop and think. It does not decompose the goal, track where it is, or change plans when a result surprises it. On long tasks it drifts away from what it was asked to do.

ReAct's insight is that people already do both, interleaved. Cooking, you think "onions are done, heat the pan next," open the cupboard, find no soy sauce, and think "use salt instead." **Reasoning gives action a plan and handles exceptions; action gives reasoning new information.** Put both into a single trajectory and you have ReAct.

## How the Thought → Action → Observation Loop Works

### What a ReAct trajectory looks like

For the knowledge tasks, the paper gives the model just three actions backed by a simple Wikipedia API:

| Action | What it does |
|---|---|
| `search[entity]` | Returns the first 5 sentences of the entity's page, or the 5 most similar entity names if there is no exact match |
| `lookup[string]` | Returns the next sentence on the current page containing the string, like Ctrl+F in a browser |
| `finish[answer]` | Ends the task with an answer |

Here is the loop on a multi-hop question (an illustrative trajectory in the paper's format, with observations shortened): "In which city was the lead actor of *Inception* born?"

```text
Question: In which city was the lead actor of Inception born?
Thought 1: I need to find who starred in Inception, then look up where he was born.
Action 1: search[Inception]
Observation 1: Inception is a 2010 science fiction film written and directed by Christopher Nolan, starring Leonardo DiCaprio...
Thought 2: The lead is Leonardo DiCaprio. Next, his birthplace.
Action 2: search[Leonardo DiCaprio]
Observation 2: Leonardo DiCaprio ... was born in Los Angeles, California...
Thought 3: He was born in Los Angeles. I can answer.
Action 3: finish[Los Angeles]
```

Three things to notice:

1. **Thought is not decoration.** It splits the question into "find the actor, then find the birthplace," and after every result it picks the next move. Without it the model has to infer the next step from the actions alone, which is exactly where Act-only struggles.
2. **Observation is where facts come from.** "Los Angeles" comes from Observation 2, not from the model's memory. Even if the model remembered wrong, the environment pulls the trajectory back.
3. **Every step is readable.** You can see line by line why the model searched what it searched and where it went off track. That is worth a lot when you are debugging.

### Who writes which line: code writes the Observation

The original ReAct is pure few-shot prompting: a handful of hand-written trajectories like the one above, followed by the new question, and the model continues in the same format. One detail is easy to miss in an implementation: **the model should stop after the Action, and code fills in the Observation.**

You do that with a stop sequence: generation halts when it reaches `Observation:`. Code parses the Action, actually runs the tool, appends the result as `Observation: ...`, and calls the model again. In Python, roughly:

```python
def react(question, tools, llm, max_steps=8):
    prompt = FEW_SHOT_EXAMPLES + f"Question: {question}\n"
    for step in range(1, max_steps + 1):
        # The model writes Thought and Action only; stop at Observation
        out = llm(prompt + f"Thought {step}:", stop=[f"\nObservation {step}:"])
        thought, action = parse(out)            # e.g. search[Inception]
        if action.name == "finish":
            return action.arg
        obs = tools[action.name](action.arg)    # actually run it
        prompt += f"Thought {step}:{out}\nObservation {step}: {obs}\n"
    return None                                 # out of steps, no answer
```

Forget the stop sequence and the model will happily follow the format and write the Observation too, and it will look perfectly plausible. That is the first failure mode later in this post: the hallucinated observation.

## ReAct vs Chain of Thought: Is the Reasoning Grounded?

**ReAct and chain of thought both make the model write out its reasoning. The difference is where the facts come from: CoT relies entirely on the model's memory, so it is fluent but uncheckable; ReAct can call a tool at every step and take its facts from Observations, at the price of more steps, more tokens and a new risk of being derailed by useless tool results.** They are not rivals: the paper's best results combine the two.

| Aspect | Chain of thought | ReAct |
|---|---|---|
| Source of facts | What the model memorised | Observations from tools and the environment |
| Typical failure | Hallucinated facts that compound | Reasoning loops, derailment by unhelpful search results |
| Verifiability | Low: the chain itself cannot be checked | High: every fact traces back to an Observation |
| Cost | One generation | Many calls, each resending the history |
| Best for | Reasoning-heavy questions whose knowledge is already in the model | Fresh, private or verifiable information, or tasks that act on an environment |

The paper compared several prompting methods with PaLM-540B on two knowledge tasks, and the result is honest: ReAct does not win across the board.

| Prompting method | HotpotQA (EM) | FEVER (Acc) |
|---|---|---|
| Standard (answer directly) | 28.7 | 57.1 |
| CoT | 29.4 | 56.3 |
| CoT-SC (sample and vote) | 33.4 | 60.4 |
| Act (actions only) | 25.7 | 58.9 |
| ReAct | 27.4 | 60.9 |
| CoT-SC → ReAct | 34.2 | 64.6 |
| ReAct → CoT-SC | **35.1** | 62.0 |

Three things to read off the table:

1. **ReAct always beats Act.** With the same tools, the version that reasons does better on both tasks. Thinking pays for itself.
2. **On HotpotQA, ReAct alone loses to CoT-SC.** Search results are often unhelpful, and ReAct's format-bound reasoning struggles to recover once derailed. That is a real weakness, not noise.
3. **The combination is best.** The paper tried two switching rules: if ReAct has not answered within a step limit (7 steps for HotpotQA, 5 for FEVER), fall back to CoT-SC; or if fewer than half of the CoT-SC samples agree, meaning the model itself is unsure, fall back to ReAct to go and check. **Internal knowledge and external lookup complement each other, and together they beat either alone.**

{{< fold "More detail: implementation settings in the paper, and why the step cap can stay small" "info" >}}

- **How CoT-SC votes**: 21 reasoning samples per question (temperature 0.7), majority answer wins. "Fewer than half agree" is the trigger for ReAct, which turns the model's own inconsistency into a confidence signal.
- **Why those step caps**: 7 steps for HotpotQA, 5 for FEVER. Among correct trajectories, only around 1% used that many steps, so a looser cap would mostly burn tokens rather than add answers. The lesson still holds: an agent that has blown past the normal step count without converging is usually lost.
- **Loops and decoding**: the paper suspects reasoning loops come partly from greedy decoding (always taking the most likely token), which makes the model write the same next step whenever the context repeats.
- **Where Thought goes matters**: ALFWorld also has ReAct-IM (in the style of Inner Monologue), whose thoughts may only restate environment feedback and the immediate goal. It succeeds noticeably less often than ReAct, where thoughts can decompose goals, track progress and draw on common sense. The more flexible the reasoning, the more it helps.

{{< /fold >}}

{{< widget name="react-loop-sim" title="ReAct loop simulator: CoT hallucination, grounded ReAct, runaway retries" hint="Pick a way to answer and press “Next step”; in the failing-tool case, toggle stuck detection" >}}

Each of the four cases makes one point: pure CoT reasons smoothly and gets it wrong; ReAct reads the config and gets it right; without a stop sequence the model writes its own Observation; and when a tool keeps failing, an unguarded agent repeats the same action until it runs out of steps while context and cumulative tokens pile up.

## What the Original Experiments Show

### Decision-making tasks: where ReAct's lead is clearest

Beyond question answering, the paper tested two environments that need long sequences of actions: ALFWorld, a text-based household game ("put a clean mug in the coffee machine"), and WebShop, a simulated shopping site where the agent searches, filters and buys to match a request. These tasks require tracking subgoals and remembering progress, which is exactly where acting without reasoning is weakest.

- **ALFWorld**: ReAct's best run succeeded 71% of the time, against 45% for Act's best run and 37% for BUTLER, an imitation learning baseline. The paper points out that even ReAct's worst run (48%) beat the best run of both.
- **WebShop**: ReAct reached a 40.0% success rate, about 10 points above the previous best imitation-plus-reinforcement-learning method (28.7%), with a single prompt example.

Here Thought changes jobs, from checking facts to managing progress: decompose the subgoals (find the mug, clean it, place it), track what is done, and adjust when something unexpected happens. That is what a coding agent does on every turn today.

### The failure analysis: hallucination traded for loops

The most useful part of the paper is its human study. The authors sampled 50 ReAct and 50 CoT trajectories on HotpotQA and labelled why each one succeeded or failed:

| Type | Definition | ReAct | CoT |
|---|---|---|---|
| Success: true positive | Correct reasoning and facts | 94% | 86% |
| Success: false positive | Right answer, hallucinated reasoning or facts | 6% | 14% |
| Failure: reasoning error | Wrong reasoning, including failing to escape repeated steps | 47% | 16% |
| Failure: search result error | Search returned nothing or nothing useful | 23% | – |
| Failure: hallucination | Made-up reasoning or facts | 0% | 56% |
| Failure: label ambiguity | Prediction right in substance but not matching the label | 29% | 28% |

The table states the trade-off plainly: **ReAct all but eliminates hallucination, but it moves the failures to stuck reasoning and to being misled by useless observations.** The paper says the most common reasoning error is the model repeating its previous thoughts and actions without breaking out, and suspects greedy decoding plays a part. Uninformative searches account for 23% of the failures.

Both failure modes are still with us in today's coding agents, under new names: the stuck loop, and tool output that floods the context with irrelevant text.

## From Prompt Template to Function Calling: ReAct in Modern Agents

ReAct started as a prompting trick: show the model examples in the `Thought / Action / Observation` format, then parse the action out with a regular expression. That is fragile. The model can break the format, write arguments the parser cannot read, or simply write the Observation itself.

From 2023 on, the major model APIs turned tool calls into a structured interface: function calling (OpenAI) or tool use (Anthropic). The shape of the loop did not change, but every field got a sturdier implementation:

| Original ReAct (text template) | Modern function-calling agent |
|---|---|
| `Thought:` as free text | The model's visible reasoning, optional extended thinking, or a reasoning model's internal thinking |
| `Action: search[entity]`, parsed from a string | A structured tool call: tool name plus arguments matching a JSON Schema |
| Tools described in the few-shot examples | Tool names, descriptions and parameter schemas sent with every request |
| A stop sequence blocks `Observation:` | The turn ends when the model returns a tool call; code runs it |
| `Observation:` appended to the prompt | The result comes back in a dedicated tool-result message |
| One action at a time | Several parallel tool calls in one turn |
| The format is taught by examples | Models are trained on tool calling and need few or no examples |

Many frameworks kept the name. LangGraph's `create_react_agent`, for instance, builds exactly the model → tool → model loop. So when a framework calls something a "ReAct agent," it usually means: **one model, a set of tools and a while loop, with the model deciding when to stop.**

Thought has a new look too. The paper wrote reasoning out in the open because models of that time needed to write it down to think it through. Today's reasoning models think internally before emitting a tool call, so the visible Thought gets shorter or disappears. Its job does not: deciding the next step, interpreting results and revising the plan still happen on every turn.

## Coding Agent Harnesses: What Wraps the ReAct Loop

Open up a coding agent such as Claude Code or Codex CLI and the core is still a ReAct loop. The [Claude Code breakdown](../claude-code/) walks through its agentic loop: call the model, check whether the tool call needs confirmation, run it, append the result as an observation, repeat until the model says it is done. What changed is the layer of code around the loop, the **harness**:

| Harness component | The ReAct gap it fills | Further reading |
|---|---|---|
| Permission modes and pre-execution gates | Original ReAct runs whatever action it proposes, unchecked | [JevAct pre-execution gate](../../paper-intro/jevact/), [AI agent permissions in five layers](../agent-permissions-pre-execution-gate/) |
| Stuck detection and step limits | Reasoning loops that never break | [176 experiments on coding agent harness design](../../paper-intro/harness-design-coding-agents/) |
| Context compaction, offloading and truncation | The full history is appended every turn | [AI agent context management: keep, offload, compact?](../context-management/) |
| Tool set design (typed tools or bash only) | An action space that is too narrow or too cluttered | [Is Bash All You Need](../../paper-intro/is-bash-all-you-need/) |
| Errors as observations, self-verification | A pipeline that aborts on the first failure | [Harness engineering and the Ralph Loop](../harness-engineering/) |

The [Harness Tax](../../paper-intro/harness-tax/) study adds a sharper point: the same model in different harnesses solves about the same number of tasks, yet the bill can differ several-fold. The reason is the cost structure of the ReAct loop itself: every turn, the harness resends instructions, tool definitions and the accumulated history. **The loop is simple; the expensive part is how you design what wraps it.**

## Three Common ReAct Agent Failure Modes and Their Fixes

### The stuck loop: repeating the same action

**Symptom**: a tool returns an error or something useless, the model rephrases slightly and issues nearly the same call, gets the same error, and repeats until it runs out of steps. In the paper's human study these repeated steps are filed under reasoning errors, the largest share of ReAct's failures.

**Why it happens**: the context the model sees on each turn is almost the same, so the most natural continuation is "try again." Nothing tells it "you have tried this three times" unless you do.

**Fixes**:

- **Set a step or budget limit.** The paper itself caps steps (7 for HotpotQA) and switches methods at the limit instead of retrying forever.
- **Detect repeats and inject a reminder.** Treat "same tool name plus byte-identical arguments" as a repeat; past a threshold, add a line to the next Observation: "this exact call has failed several times; try a different approach." The [harness design study](../../paper-intro/harness-design-coding-agents/) guards against false alarms: a paginated read with a new offset resets the count, and a denied permission does not count as a failure.
- **Make error messages useful.** `No such file` beats `Error`, and `No such file; did you mean backend/pyproject.toml?` is better still. The error text is the model's only clue for the next step.

### The hallucinated observation: the model writes the tool result

**Symptom**: the trajectory contains something that looks like tool output, but the tool never ran; or the model reports "I ran the tests and they all pass" without ever calling the test command.

**Why it happens**: to a language model, an Observation is just more text. In a text-template ReAct, unless a stop sequence intervenes, the model follows the format and writes it. Structured function calling fixes most of this, because tool results arrive in their own message role that the model cannot forge; the verbal version, claiming to have done something, remains.

**Fixes**:

- In a text implementation, always stop generation before `Observation:` and accept only Observations filled in by code.
- Replace string parsing with structured tool calls.
- Verify claims like "done" or "tests pass" from outside: the harness runs the tests itself, or the final turn must include the real output of the test command. This is why [harness engineering](../harness-engineering/) puts self-verification in the harness rather than in the model's word.

### Context bloat: slower, pricier and dumber with every turn

**Symptom**: late in a task, each turn takes longer, the bill jumps, and the model starts forgetting what it read earlier or redoing finished work.

**Why it happens**: every turn appends Thought, Action and Observation to the history, and the next turn resends all of it. If the context at step \( t \) is roughly \( c_0 + k \cdot t \) tokens, the total input over \( T \) steps is

$$
\sum_{t=1}^{T} (c_0 + k \cdot t) \approx c_0 T + \frac{k T^2}{2}
$$

So **doubling the task length roughly quadruples the history term.** When an Observation is a whole file or thousands of lines of log, \( k \) gets very large. As the [context management](../context-management/) post shows, long histories are not just expensive; they also lower accuracy and make results less stable.

**Fixes**:

- **Truncate and summarise tool output**: return only the relevant part, or truncate past a threshold and tell the model "truncated; use offset to read on."
- **Compact or fold the history**: before the context fills, compress old turns into a summary, or offload finished subtasks and keep only a pointer.
- **Use prompt caching**: cache the stable prefix (system instructions, tool definitions) to cut the cost of resending it.
- **Keep intermediate data in the environment**: let the agent write a small script to process data and print only the conclusion, instead of reading the whole dataset into context.

## ReAct vs Plan-and-Execute, Reflection and Workflows

ReAct is the default, not the only option. The comparisons people search for most ("react agent vs …") sort out roughly like this:

| Architecture | How it works | Better than ReAct when | Cost |
|---|---|---|---|
| ReAct | Think a little, act, look at the result, every step | Exploratory tasks where the next step depends on the last result: debugging, research | Gets lost on long tasks; cost grows with the square of the steps |
| Plan-and-execute | Write a full plan first, then execute it step by step | Long tasks with fairly predictable steps; planner and executor can be different models | A wrong plan is executed faithfully |
| Reflection (e.g. Reflexion) | After a failure, reflect and carry the lesson into the next attempt | Tasks that allow several attempts and give a clear success signal | Re-runs add latency and cost |
| Fixed workflow | Code hard-wires the steps; the model handles each sub-task | Stable processes that must be predictable and auditable | No flexibility when something unexpected happens |

On this site, [Plan-and-Act](../../paper-intro/plan-and-act/) and [Pre-Act](../../paper-intro/pre-act/) both put an explicit planning layer in front of ReAct to stop long tasks from drifting. The [coding agent harness design study](../../paper-intro/harness-design-coding-agents/) found that planning acts as scaffolding for weaker models but can act as a brake on strong ones. In practice it is rarely either-or: a common pattern is a workflow or plan steering the outer task, with ReAct handling the details of each step.

## A Checklist Before You Build a ReAct Agent

1. **Write tool descriptions for the model**: name, purpose, what each parameter means and when not to use the tool; error messages should point to the next step.
2. **Observations always come from code**: use a stop sequence in a text implementation; in a structured one, never treat the model's text as a tool result.
3. **Cap steps and budget**: have a fallback at the cap, such as another strategy, a partial result or a hand-off to a person.
4. **Detect repeated calls**: remind on the same tool with the same arguments, without flagging normal paginated reads as stuck.
5. **Bound tool output size**: truncate, paginate or summarise so one Observation cannot eat half the context.
6. **Gate hard-to-undo actions**: put permission checks or a [pre-execution gate](../../paper-intro/jevact/) in front of writes, deletes, payments and outbound messages.
7. **Verify claims of completion**: the harness runs the tests, build or checks itself instead of taking the model's word.
8. **Keep the full trajectory**: log every Thought, Action and Observation; it is the most valuable data you have for debugging and evaluation.

## Conclusion: The Loop Is Simple; What Wraps It Is Not

ReAct did not invent tool calls. Its contribution was to spell out something that now seems obvious: **reasoning needs actions to get facts, and actions need reasoning to pick a direction.** Interleave them as Thought → Action → Observation and the model goes from answering from memory to working things out as it goes, with far fewer hallucinations and a trace you can read.

The 2022 paper was also honest about the cost: reasoning gets stuck in loops, useless observations lead the model astray, and every step makes the history longer. Four years on, coding agents have function calling, parallel tool calls and reasoning models, and all three problems are still there. What changed is that the harness now handles them, with step limits, stuck detection, context compaction and pre-execution gates. Understanding ReAct means understanding the skeleton of every agent today, and why each one needs a harness around it.

## References

- Shunyu Yao, Jeffrey Zhao, Dian Yu, Nan Du, Izhak Shafran, Karthik Narasimhan, Yuan Cao. [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629). ICLR 2023.
- Jason Wei et al. [Chain-of-Thought Prompting Elicits Reasoning in Large Language Models](https://arxiv.org/abs/2201.11903). NeurIPS 2022.
- Noah Shinn et al. [Reflexion: Language Agents with Verbal Reinforcement Learning](https://arxiv.org/abs/2303.11366). NeurIPS 2023.
