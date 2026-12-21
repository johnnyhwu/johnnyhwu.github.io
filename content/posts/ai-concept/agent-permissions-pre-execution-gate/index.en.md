---
title: "AI Agent Permissions & Pre-Execution Gates: 5 Layers"
subtitle: "A wrong sentence can be corrected next turn; a wrong action often cannot. What hard rules, sandboxes, pre-execution gates, output validation and delayed approvals each stop, and what slips past them"
date: 2026-12-21
lastmod: 2026-12-21
draft: false
difficulty: 4
synthesis: true
url: "ai-concept/:contentbasename"
description: "A cross-paper guide to AI agent permissions and pre-execution gates, drawn from JevAct, Claude Code, Subagent Fold, SKILL.state and Always-on Agents: five guardrail layers, what each one catches and misses, with two interactive simulators."
categories: ["ai-concept"]
tags: ["Agent Guardrails", "Agent Harness", "Single-Agent", "LLM-as-a-Judge"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Cross-paper synthesis**: facts and numbers come from five in-depth posts on this site: [JevAct: Gating LLM Agent Actions Before They Run](../../paper-intro/jevact/), [Claude Code Concepts: Agentic Loop, Tools, Skills](../claude-code/), [When to Fold Subagents Into One Agent Loop](../subagent-fold/), [SKILL.state: Agents Keep State, Not History](../../paper-intro/skill-state/) and [Always-On Agents: Architecture, Memory & Security](../always-on-agents/).

When an LLM says something wrong, you can correct it next turn. When an agent does something wrong, that is much harder. A cancelled booking, an issued refund, a force-deleted branch: no apology brings them back. And agents keep getting more power. Coding agents run arbitrary shell commands, support agents rewrite company databases, and always-on agents wake up and act while nobody is watching.

This post puts two papers (JevAct, SKILL.state) next to three engineering breakdowns (Claude Code, Subagent Fold, Always-on Agents) to answer one engineering question: **between an agent "wanting" to act and the action actually happening, which checkpoints belong there, who guards each one, and what does each fail to stop?** Each source covers only one stretch of that path. The "five layers" are this post's synthesis, not a ready-made framework from any single source.

{{< kpi-grid cols="4" >}}
{{< kpi label="Gate gain from plain code checks" value="18 of 22 pts" tone="emerald" >}}
JevAct ablation (GPT-4.1, 50 Airline tasks, one run each): the decision model adds only 4 more points, within noise.
{{< /kpi >}}
{{< kpi label="Ceiling for policy-derived questions" value="≈ 58%" tone="amber" >}}
Of 101 wrong write calls, 42 broke no policy question at all.
{{< /kpi >}}
{{< kpi label="Small-model failures that were valid JSON" value="68%" tone="rose" >}}
SKILL.state's failure breakdown: the schema check passed, yet existing state got wiped.
{{< /kpi >}}
{{< kpi label="Approve too late, premises go stale" value="TOCTOU" tone="blue" >}}
A deferred tool call approved days later must re-check the state before it runs.
{{< /kpi >}}
{{< /kpi-grid >}}

The route: first why reminding the model does not work, then one map of all five layers. After that come the division of labor, blast radius and the pre-execution gate, then three blind spots that bring in output validation and delayed approvals, and finally a checklist you can adopt as is.

---

## What Is a Pre-Execution Gate?

**A pre-execution gate is a check inside the agent loop that sits between "the model proposes an action" and "the code runs it". It stops only hard-to-undo actions, such as database writes, giving up or handing off to a human. Code verifies the facts, a model reads the intent, and a failed check sends the proposal back with feedback.** It complements permission modes, sandboxes, output validation and human approval; it cannot replace them.

## Why Prompt Reminders Cannot Govern an Agent

### Between "wants to" and "did", there is usually nothing

The standard agent loop is ReAct: the LLM proposes an action, the code runs it immediately, and the result goes back in. Nothing checks whether the action should happen between generating it and executing it. So the first reflex of many teams is to add a line to the system prompt: "always verify identity before issuing a refund."

That line has limited force. Subagent Fold summarizes Anthropic's view bluntly: a rule written in the prompt only *asks* the model to comply; a rule written in the tool's code blocks the call when the condition fails.

The usual add-ons each miss something too. Reflection methods such as Self-Refine and Reflexion improve the *next* proposal, but they do not check a specific action against policy right before it runs. Another generative LLM as a judge (LLM-as-judge) produces free text that the gate then has to interpret, and calling a frontier model on every step is expensive.

### The threat may come from inside

Always-on agents push the problem further. When OpenAI shared its experience running 500+ OpenClaw always-on agents internally, it pointed to a change in mindset. In traditional software, code and configuration are deterministic and threats mostly come from outside. Always-on agents can change their own settings and write arbitrary code, so once their goal drifts or an attacker gets in, the attack starts from inside the system. Security has to shift from guarding against outsiders to guarding against insiders.

If the rule that guards an action lives somewhere the agent can edit, it is not a rule. Compare the governance designs of OpenAI, Anthropic and LangChain: the vocabulary differs, the direction is the same. Permissions must be enforced by deterministic mechanisms outside the agent, not by trusting the model to behave.

### The goal is not zero mistakes, it is cheap and reversible mistakes

So should we demand that the model never errs? The Claude Code breakdown offers a more practical goal: since you cannot count on the model guessing right every time, make mistakes cheap and reversible, so the loop keeps going without a human stepping in for every slip.

That goal drives every design choice that follows. Cheap, reversible actions can simply pass; expensive, hard-to-undo actions are the ones worth guarding.

## One Map: What Each of the Five Layers Stops

There are several kinds of mistakes to stop: breaking a hard rule, damage spreading out of scope, the wrong moment, the wrong content and stale premises. No single check covers them all, so the figure below lines up five layers side by side, with the focus on what each one stops versus what it misses.

{{< diagram desktop="diagrams/en/diagram-01-desktop.svg" mobile="diagrams/en/diagram-01-mobile.svg" caption="Figure 1 | Five layers of agent permissions and pre-execution gates: every layer has something it cannot stop. (Source: concept diagram drawn for this post from the five source articles; the layering is this post's synthesis.)" >}}

Read the rightmost column first. Each layer has a different gap, which is exactly why you stack several. The numbers are this post's discussion order, not a sequence every action must pass through: reading a file may only touch layer 2, while a large refund may go all the way to layer 5. The table adds where the evidence for each layer comes from and which actions it governs:

| Layer | Evidence from | Mainly governs |
| --- | --- | --- |
| L1 Hard rules in code | Subagent Fold, Always-on Agents | Permissions and preconditions that must never be broken |
| L2 Permission modes and sandbox | Claude Code, Always-on Agents | Arbitrary shell commands, file writes, external side effects |
| L3 Pre-execution gate | JevAct | Write tool calls, giving up or handing off to a human |
| L4 Structured output validation | SKILL.state | JSON the model produces and code applies automatically |
| L5 Delayed approval re-check | Always-on Agents | Deferred tool calls waiting for human approval |

The simulator below turns the same table into something you can operate. Pick an incident, switch layers on and off, and see where it gets stopped, or whether it slips through every layer and becomes an incident.

{{< widget name="defense-layer-explorer" title="Five-layer guardrail simulator: which layer stops this mistake?" hint="Pick a scenario, then toggle the layers" >}}

Run through a few scenarios and you will notice two mistakes that get through even with all five layers on. Those are what the "three blind spots" later in the post are about.

## Divide the Work First: What Belongs in Code, What Belongs to the Model

Before building any gate, decide who enforces each rule. Subagent Fold's principle fits in one sentence: **give judgement to the model or a skill, put what must never be broken into tool code, and leave fixed mechanical steps to ordinary code.**

Here a skill is a how-to written for the agent to read, and a tool is a function the agent can call. The principle originally came up in a different discussion. Companies often have each team build its own subagent with an orchestrator on top to route work, and Anthropic argues that this architecture can often be folded back into a single agent loop (it also lists three cases where subagents are still worth keeping). Once folded, the scattered pieces need new homes, and the result reads as a division-of-labor table:

| Original component | Moves to | Why |
| --- | --- | --- |
| Hard limits (verification, approval gates) | Inside the tool | Must hold 100% of the time; cannot rely on the model remembering |
| Step order, domain workflow | Skill | This is "how the team does things" knowledge |
| Choosing a skill or tool | Model | The model reads the catalog and picks |
| Building API requests, parsing streams | Code, wrapped in the tool | Fixed steps |
| Cheap data needed almost every time | Preloaded by code | Not worth having the model decide each time |

### Hard rules in the tool: block, and point the way

Putting a hard rule in a tool is not only about blocking. When the tool refuses, it should return a message the model understands and can act on, so it knows what to do next. Take a refund scenario (an illustrative example):

```text
model → refund(order A)
tool  → identity not verified yet; call verify_identity first
model → verify_identity
model → refund(order A)
tool  → refund submitted
```

Nobody reminded the model to verify first. If the model forgets, that is fine: `refund` checks its own precondition and points the way when it is missing.

Permission checks work the same way. Each tool checks what the caller may see and do, and replies with a plain-language refusal when the answer is no. That lets one loop serve users with different permissions, instead of building one agent per permission level. The discipline is in the count: keep only the preconditions that truly must hold, and leave the rest to the model's judgement.

### Fuzzy policies: split them into facts, intent and logic

Whether identity was verified is something code can look up. Real policies are often mixed, though. Take this cancellation rule: "cancellation is allowed only if booked within 24 hours, business class, insured, or cancelled by the airline; the user must explicitly agree before cancelling." Half of it is arithmetic and half of it is reading the conversation, so handing the whole sentence to a model, or hard-coding the whole sentence, both feel wrong.

JevAct (IBM SIL, October 2026) is a pre-execution gate that sits outside the agent: when the agent proposes an action, it is checked before it runs. The part that reads the conversation is a decision model called Kev. Kev does not generate text; it only assigns probabilities to fixed options such as yes/no. JevAct splits "may this happen?" into three ingredients, each handed to whoever is good at it:

| Ingredient | Responsible for | Applied to the cancellation policy |
| --- | --- | --- |
| Calculator (the paper's derive functions) | Facts code can compute | Booked 312 hours ago, more than 24, so "within 24 hours" fails |
| Reader (Kev's yes/no questions) | Intent a model can read | Did the user explicitly confirm? |
| Checklist (a Boolean expression) | Logic rules can combine | Combine Kev's answers with `and` / `or` |

The reasoning is plain. Kev reads but cannot compute, so dates and amounts go to code. Code cannot tell whether the user really agreed, so that goes to Kev. Logic like "any one condition is enough" is expressed by the rule. Before Kev sees the input, the system also annotates dates with "how long ago" and pre-sorts list results, so there is less for Kev to compute.

The verdict: if the checklist evaluates to false, or the calculator reports a violation, the action is blocked.

The paper's own example does not follow this description exactly. Its actual `cancel_reservation` rule has no `or`; instead it asks Kev a single summary question, "does at least one condition hold?" The conclusion is the same, but who judges the "one of four" differs, and the paper does not explain why. Fortunately the calculator checks cancellation eligibility independently, so a wrong call by Kev still has a safety net.

Nobody writes these ingredients by hand. JevAct uses Claude Opus 4.6 as a compiler that reads the policy and the tools' parameter schemas offline, once per domain. It writes 12–20 questions per write tool across four aspects:

| Aspect | What it asks | Example for `cancel_reservation` |
| --- | --- | --- |
| Policy conditions | Does the action comply with the policy? | Has no flight segment of this reservation been flown yet? |
| Argument provenance | Do arguments come from records, or did the agent make them up? | Did a tool result confirm this reservation ID belongs to this user? |
| User intent | Does the user really want this? | Did the user actually ask to cancel, not just ask about it? |
| Prerequisite steps | Was everything that needed confirming confirmed? | After the agent listed the cancellation details, did the user explicitly say "yes"? |

These questions and the calculator code are also written by an LLM, so they will contain mistakes. How to quality-check them comes up with layer 3.

## Limit the Blast Radius: Make Mistakes Cheap First

Even with a good division of labor, some mistakes get through. Layer 2 is not about guaranteeing every action is right. It is about keeping the cost of errors under control: hard-to-undo actions get confirmed or reviewed first, and real mistakes do not spread far.

### Ask a human based on reversibility

Claude Code offers a very useful starting point: to act, the model must issue an explicit tool call; it cannot just say in text "I'm going to edit the file now." That gives the harness (the code wrapped around the model that runs the loop) a clean interception point, where it can check permissions, log, or fire hooks (custom code that runs automatically at set moments) before anything happens.

Whether to ask a human after intercepting depends on how reversible the action is:

| Action | Handling | Why |
| --- | --- | --- |
| Reading files, running tests | Auto-approved in nearly every mode | A wrong call costs very little |
| Force-push, deleting a branch, `rm -rf` | Explicit confirmation by default | It may be impossible to undo |

Permission modes cover the middle ground, and they are a dial, not an on/off switch: from "ask before every non-trivial action", to "auto-approve within an explicit allowlist" (for example read-only commands, or edits inside the working directory), to "run fully autonomously in an isolated environment." The user picks the setting, not the model.

A refusal does not stop the loop either. It becomes input for the next turn and the model replans around it, the same idea as a tool that points the way when it blocks.

### The sandbox is a separate wall

Permission modes answer "is this action allowed?"; the sandbox answers "if we allowed the wrong thing, how bad can it get?" Running inside a container or a scoped environment, a wrong shell command cannot reach anything outside the task's working directory, however permissive the mode. The two are independent layers and cannot stand in for each other.

The flip side: the sandbox does little for damage **inside** the working directory, or for external actions sent through legitimate tools. A wrong refund issued through the official refund tool is not stopped because the agent runs in a container. That is this post's inference, and it is why a pre-execution gate is still needed.

### Four external measures for always-on agents

An agent nobody is watching needs fuller isolation. The source article distills the governance designs of OpenAI, Anthropic and LangChain into four measures:

| Measure | What it looks like |
| --- | --- |
| A. Split trust boundaries | OpenAI puts the trusted control plane (gateway) and the untrusted execution shell (harness) in separate containers, even separate clusters; Anthropic decouples harness, sandbox and session log |
| B. Hard sandbox, zero credential contact | OpenAI uses a four-part sandbox of network allowlists, directory limits, process isolation and a credential broker, bans `danger-full-access` mode, and swaps live web search for cached search; Anthropic injects real credentials through an external proxy/vault only after the request leaves the sandbox, and switches memory to read-only while reading external data |
| C. Tiered review | OpenAI's Auto-review forces a second LLM to review every action of the main agent; Anthropic's Auto mode classifier stops high-risk actions, and only the most critical business decisions go to a human |
| D. Separate identity and kill switch | OpenAI separates the agent's identity from the user's, so it can be cut off alone; LangChain asks five governance questions: who is running, on whose behalf, with what permissions, can it be stopped right now, and can you prove afterwards what it did |

An attack scenario makes this concrete (illustrative). Repo-Bot, which maintains a codebase, reads an external GitHub issue hiding a prompt injection, meaning malicious instructions disguised as data:

1. **It tries to switch off the security review setting**: stopped by measure A. The agent can only write to `/workspace` and cannot reach the control plane's config.
2. **It tries to steal `~/.ssh` and `GITHUB_TOKEN`**: stopped by measure B. `~/.ssh` is denied, environment variables are emptied, secrets never enter the container, and the network blocks the exfiltration target.
3. **It tries to force-delete the main branch**: stopped by measure C. A second model acts as gatekeeper, blocks it and sends it back.
4. **It tries to open 50 junk PRs**: stopped by measure D. Revoking the agent's inference credentials cuts it off in one move without touching the employee's own account.

Measure C also solves a human problem. If every small thing triggers a confirmation, people soon click "approve" without reading, which is approval fatigue. Let machines filter first, and what reaches a human is what actually needs judgement.

OpenAI also keeps complete operation logs, including every config change on the control plane and every agent turn. The logs may contain secrets, so they need strict permissions of their own and are open only to a few security staff.

## The Pre-Execution Gate in Practice: How JevAct Blocks and How Much It Helps

Some actions are fully legitimate permission-wise: the tool is allowed and the account is right, yet the action should not happen right now. For example, the user only asked *whether* a booking can be cancelled, and the agent went ahead and cancelled it. Catching that requires reading the conversation, which is layer 3's job.

### It checks only two kinds of action

JevAct inserts a gate between "propose an action" and "run the action", and checks only two kinds of hard-to-undo actions:

- **Write calls**: tool calls that change the database, checked by the **write gate**.
- **Giving up or handing off (hand-off)**: telling the user "nothing more I can do" or transferring to a human ends the attempt, checked by the **hand-off check**.

The second kind is easy to overlook. Handing off looks safe, but in the paper's Telecom (phone carrier support) tasks, the most common failure was the agent giving up too early. Every other message, including plain replies and lookups, runs unchanged. Writes and hand-offs can be recognized by tool name; giving up in plain text has no tool name, so a cheap keyword filter goes first and Kev confirms.

Kev, the judge, is a cheap external open-weight model that answers after reading the prompt once (a single forward pass), which also saves interpreting free text. The agent's LLM still proposes the actions and Kev only reviews them, so the agent never grades its own proposals. The agent's LLM, base prompt and tools stay unchanged.

### The full journey of one proposal

What happens after a block? The figure follows one proposal from trigger to execution.

{{< diagram desktop="diagrams/en/diagram-02-desktop.svg" mobile="diagrams/en/diagram-02-mobile.svg" caption="Figure 2 | JevAct's pre-execution decision flow: only two kinds of action are checked, and once the budget runs out the action simply runs. (Source: concept diagram drawn for this post from the JevAct explainer.)" >}}

Two details are worth a pause. The first is how feedback is written. The write gate lists the confirmed violations and failed questions, then offers three ways forward: fix the call, ask the user for what is missing, or explain why the request cannot be done. If the agent believes it was right, it may resend the call unchanged; if it is blocked a second time, the feedback instead tells it to reply to the user and stop calling this tool. The hand-off check's feedback lists the steps not yet done. Both kinds of feedback live for that one call only, so old criticism does not pile up in the context.

The second is the retry budget: 2 for the write gate, 1 for the hand-off check. **Once the budget is spent, the next proposal is not checked and simply runs.** So JevAct is not an iron door that guarantees a block. This post infers that rules which must never be broken should not live only in a gate like this; they still belong in the tool that performs the action.

A made-up walkthrough: the user says "cancel my reservation ABC", booked 2 hours ago.

1. The agent calls cancel without confirming. For "did the user explicitly confirm?" Kev gives \(P(\text{yes}) = 0.02\), so the call is blocked with feedback.
2. The agent asks instead: "Cancel ABC with a full refund, are you sure?" That is a plain message and goes straight out.
3. The user replies "yes". The agent calls again, Kev gives \(P(\text{yes}) = 0.96\), and the cancellation runs.

Being blocked is not failure. It just put back the confirmation that was missing.

### Blocking the right action has a price too: the lopsided 0.05 threshold

A gate that is too sensitive also blocks correct actions. The write gate leans toward letting things through: an answer counts as "no" only when \(P(\text{yes}) \le 0.05\), that is, when Kev is at least 95% sure the answer is "no". Take "did the user explicitly confirm the cancellation?" (illustrative numbers):

| \(P(\text{yes})\) | What Kev means | Threshold 0.05 | If set to 0.5 |
| --- | --- | --- | --- |
| 0.97 | Very sure it was confirmed | Pass | Pass |
| 0.20 | 80% likely it was not confirmed | **Pass** | Block |
| 0.03 | Very sure it was not confirmed | Block | Block |

The middle row is the price: "probably not confirmed" gets through. The paper does not explain why the threshold is so lopsided; a reasonable guess is that blocking a correct action was considered the more expensive mistake.

Before copying 0.05, note two things. A threshold only means something if the model's probabilities are well calibrated, and this value was set once, for Kev-27B on Airline (airline support tasks), then reused for Telecom unchanged.

To feel how trigger routing, the lopsided threshold and the retry budget interact, replay the cancellation in the simulator below:

{{< widget name="pre-execution-gate-sim" title="Pre-execution gate simulator: pass, block, or run unchecked once the budget is spent" hint="Pick an action type, drag Kev's probability, then press Submit" >}}

Switch the threshold to 0.5 and drag to around 0.20, and the same proposal flips from pass to block. Press submit a few times in a row and you will see the gate stop checking once the budget is gone.

### The checks can be wrong too, so they need QA

Both the checking code and the questions are written by an LLM, so they will contain mistakes. JevAct runs two QA passes over agent logs from development, and neither needs ground-truth labels.

**Pass one fixes the code.** Run the calculator over the write calls in the training set, pick the cases where it reports a violation (at most 16, one per violation type per tool), and ask the same model to check each against the policy and the records: if the violation is real, keep it; if not, fix the bug, for one round only. The bugs it caught feel very real-world, such as reading the error message "Error: User not found" as if it were user data, or using an old reservation that a later lookup had replaced. On Airline's held-out test tasks, the calculator's false-alarm rate on correct calls fell from 11.3% to 1.4%.

**Pass two deletes bad questions.** Real violations should be rare, so a question that flags violations too often usually means Kev cannot read that fact from the conversation, or the policy never required it. If a question "confidently judges a violation" on more than 10% of a tool's calls, the whole question is dropped. Like the 0.05 threshold, this 10% cut-off was set once on Airline and reused for Telecom. Airline lost 17 of its 86 questions; Telecom lost 5 of 75.

The calculator is also designed to under-report: missing records, rules that depend on what the user said, or an exception in the code all count as no violation. The paper does not say why; a reasonable guess is that a reported violation blocks the action outright, so false alarms are expensive.

### The hand-off checklist: not discussed does not mean ruled out

The hand-off check asks a different question: before handing off to a human, were all the required steps done? The hard part is steps with a condition. Take the Telecom policy "if the user is abroad, turn on roaming". The most intuitive check is "roaming is on, or the user is not abroad".

Suppose the user is in fact abroad, but it never came up. The agent has rebooted the phone and checked mobile data with no luck and is about to hand off. The two ways of writing the check give opposite results (conversation and readings are illustrative):

| Version | Check | Reading | Result |
| --- | --- | --- | --- |
| Intuitive | Roaming is on, or the user is not abroad | Nobody mentioned being abroad, so it looks like they are not | Ticked; hand-off passes (wrong) |
| Escape hatch closed | Add a step "ask whether the user is abroad" and check that it was asked | Never asked | Blocked; feedback says ask first |

JevAct's rule: "or the condition does not hold" may only be written as "the conversation has confirmed the condition does not hold". It is like a checklist before prescribing penicillin. If "patient did not mention any allergy" were enough to tick the box, a doctor who never asks would always pass. The right question is "did the doctor ask?"

This checklist is also generated offline from the policy by Claude Opus 4.6, with no labels. A step counts as handled if it was tried, confirmed to be fine, or confirmed not to apply.

When judging, Kev answers three things at once: what kind of problem the user has, whether it is solved, and whether each step on the list was handled. If the problem is unsolved and a relevant step is not done, the hand-off is blocked. A step counts as "not done" only when both conditions hold:

$$
P(\text{relevant to the problem}) \ge 0.5 \quad \text{and} \quad P(\text{handled}) \le 0.5
$$

The left side sums the probabilities of every problem that needs this step. Say Kev puts "no internet" at 0.7, "cannot send SMS" at 0.2 and "other" at 0.1 (made-up numbers). "Ask whether the user is abroad" only matters for internet, so its relevance is 0.7; with a handled probability of 0.10 it is not done, and the hand-off is blocked. "Check SMS settings" has relevance 0.2 and is skipped. Both thresholds here are 0.5, so this check does not lean toward passing the way the write gate does.

The checklist also needs to drop steps that block for no reason. Look at conversations that eventually succeeded and treat their hand-offs as correct. If the checklist marks a step "not done" on one of those hand-offs, that is a false block; a step with a false-block rate above 5% is dropped. The paper ran 6 development runs on 74 training tasks and collected 217 hand-offs, 36 of them in successful runs, so 2 or more false blocks meant removal. Seven steps went, including airplane mode, APN settings and SIM status. Unlike the two QA passes above, this filter needs to know which runs succeeded, which means it needs outcome labels.

Even then, the checklist does not travel well. In an offline Airline test it would have blocked 26% of the hand-offs in runs that originally succeeded, so the hand-off check is enabled only on Telecom.

### Where the gain comes from: ask for the code-only and placebo arms first

When you see "we added a judge model and the score went up", it is tempting to give the model all the credit. JevAct's ablation shows how to take that apart. It uses GPT-4.1 as the agent and runs each of the 50 Airline tasks once, measuring the average single-run success rate \(\text{pass}^1\). The "placebo" arm blocks every write once regardless of whether it is right, to measure what "just one more try" is worth:

| Arm | \(\text{pass}^1\) |
| --- | --- |
| ReAct (no gate) | 50.0 |
| Placebo | 50.0 |
| Calculator only | 68.0 |
| Full JevAct | 72.0 |

Of the 22-point total gain, the calculator alone contributes 18. Kev adds 4 more, which is 2 of 50 tasks and within noise. **In this experiment, most of the credit belongs to cheap code checks.**

Whether the checks' content matters also depends on the agent. A supplementary experiment uses a different setup, so its scores cannot be compared with the table above: the user simulator is fixed to gpt-oss-120b, only two agents are compared, each task runs 3 times, and the metric is the share of tasks solved in all 3 runs, \(\text{pass}^3\), i.e. consistency. "Random blocks at the same rate" blocks at the full gate's rate without looking at content; "—" means no number for that cell:

| Agent | No gate | Placebo | Random blocks at the same rate | Full gate |
| --- | --- | --- | --- | --- |
| GPT-4.1 | 26 | 28 | — | 40 |
| gpt-oss-120b | 32 | 42 | 42 | 42 |

For GPT-4.1, blocking at random barely helps, which the source reads as evidence that Kev's judgement contributes; but this table has no code-only arm, so it cannot split the gain between the calculator and Kev. For gpt-oss-120b, random blocking, placebo and real judgement all land in the same place: the improvement comes only from the extra try.

{{< fold "More detail: main results on three benchmarks, and judge model size" "info" >}}

The main results need careful reading too. Each pair is the same LLM run with ReAct and with JevAct; pass@3 is the share of tasks solved in at least 1 of 3 runs:

| Benchmark | Result | How to discount it |
| --- | --- | --- |
| Telecom (114 tasks) | All 8 agents improve on both metrics; average pass@3 +16.0 and \(\text{pass}^3\) +16.9 points | With gpt-oss-120b as the user simulator, \(\text{pass}^3\) changes by −1.8 (95% CI −7.9 to +4.4, crossing 0) and the gain disappears; the paper does not say which agent this used |
| Airline (50 tasks) | \(\text{pass}^3\) improves for 4 agents and drops for 2 | One task is worth 2 points; no detectable difference |
| BFCL (800 tasks, general tool calling) | \(\text{pass}^3\) improves for all nine agents (+0.1 to +9.6) | pass@3 drops for 5: more consistent, but no newly solved tasks |

BFCL has no policy document, so the compiler does not run; two fixed generic questions are used instead. Telecom has a second discount: the hand-off checklist was revised after one review of results, and the paper does not say which tasks were reviewed. If the test set was included, the numbers are inflated.

A bigger judge is not always better, either. With the checks and thresholds fixed to the versions tuned for Kev-27B and only Kev's size changed, smaller models often scored better on Telecom. Yet offline replays of the same hand-off states show 9B and 27B agreeing on 97.0% of decisions, so the score gap does not look like a difference in judgement quality, and the paper does not explain it.

Long inputs are the exception. Among 260 hand-labelled write calls from Airline development, in the group with inputs over 8,192 tokens, 9B separates wrong calls with an AUROC (a 0–1 score where 0.5 is a coin flip) of only 0.61, versus 0.85 for 27B. 8,192 is exactly the context length 9B was validated for, while 27B's is 65,536, so the source reads this as the smaller model losing mainly on context length.

{{< /fold >}}

Overall, the data does not really answer the paper's core question, "can a decision model serve as a verifier?" For teams adopting the idea, the more reliable takeaway is the order: build code checks first, then use code-only and placebo arms to test whether a judge model is worth adding.

## Three Gate Blind Spots That Are Easy to Miss

Even with every gate in place and every test green, things can still go wrong. The three blind spots below share one trait: the check really did pass, but what it checked is not what you actually cared about. Blind spot one is a gap in layer 3; blind spots two and three bring in the two layers not yet covered, layer 4 (structured output validation) and layer 5 (delayed approval re-check).

### Blind spot 1 (L3): complying with policy is not doing what the user wanted

During Airline development, the JevAct team hand-labelled 260 write calls: 159 correct and 101 wrong. Checking the policy-derived questions against those 101 wrong calls:

| Kind of wrong call | Count |
| --- | --- |
| Fails at least one question | 59 |
| Fails no question at all | 42 |

Even if Kev answered every question correctly, this question set could catch at most \(59/101 \approx 58\%\) of the errors. The problem is not wrong answers; there is simply no question asking about the thing that went wrong.

Imagine the user says "move my return to the cheapest flight on May 20", the agent picks the second cheapest, and the user does not notice and replies "OK". The membership tier allows changes, the cabin is unchanged, payment is valid, the reservation ID is right: every policy question passes, and the call is still wrong. The questions are compiled offline from the policy, one set shared across all tasks; in-the-moment requests like "cheapest", "earliest" or "window seat" cannot be known offline.

The paper does not say whether the calculator could catch these 42. It too checks only policy-related facts, so presumably not. When you build your own gate, the user's specific requests need a separate check; do not expect policy questions to cover them.

### Blind spot 2 (L4): valid format is not correct content

Many teams validate model output with a JSON Schema and apply it confidently once it passes. SKILL.state's experiments show how thin that confidence is.

SKILL.state, from Google and Purdue, has the agent keep no conversation history, only a structured state. At each step the model outputs a JSON diff (a patch) that code merges in: keys that are mentioned overwrite old values, `null` deletes, and keys not mentioned stay as they are. The patch is format-checked before it is applied and sent back for a retry if invalid, so format errors never pollute the state.

But if the model sends a patch that wipes important information while being perfectly well-formed, it gets applied "successfully". The paper sorts small-model failures into three kinds:

| Failure type | Share | In plain words |
| --- | --- | --- |
| Premature State Overwrite/Deletion | 68% | Existing keys lost during the merge, i.e. accidental deletion |
| Schema Comprehension/Type errors | 20% | Nested lists and dicts mixed up |
| JSON syntax / format errors | 12% | Missing commas, unbalanced brackets |

The first kind seems to contradict the merge rule: aren't unmentioned keys kept? The source does not detail how the deletion happens. A reasonable guess is that the model overwrites an old value that still holds other fields with an incomplete new value.

The largest share, 68%, is exactly valid format with wrong content. Grammar-constrained decoding can eliminate pure syntax errors, but it cannot save you from wiped data. The paper itself does not spell out what this means for architecture; reading it as a validation blind spot is the source article's inference. The paper's own conclusion is that small models fail because of weak adherence to structured output, not weak reasoning.

In SKILL.state this kind of error is especially hard to recover from, because the old state is no longer in the context and the model has no history to check against. In a software repository environment where branches, commits, PRs and CI depend on each other, it already lost to the history-keeping baseline on 25-step tasks, plausibly because of the same blind spot: a PR gets merged but the state of a dependent branch is never updated, and the error carries on. On the same scoreboard, though, longer tasks flip the result: at 50 steps SKILL.state leads 0.86 to 0.74, and at 100 steps 0.78 to 0.63 (higher is better; the excerpt this post draws on does not name the metric, so see the SKILL.state explainer linked at the end for full context). The winner changes with task length, so do not judge from a single length. Stronger models lower the risk of wiping state, but frontier models were simply not tested; do not treat them as immune.

Tool arguments are structured model output too, and the same logic applies: `refund(order_id, amount)` can have every type right and still the wrong amount. Schema validation is worth doing, but it is only the ticket in.

### Blind spot 3 (L5): approved then is not safe to run now

The riskiest actions go to a human. An always-on agent cannot sit and wait, which is where **deferred tool calls** come in: when a permission hook stops a high-risk tool, the system checkpoints progress, ends the run, frees the worker and sends out an approval card. When a human approves, the decision is written back to the event inbox as a new event, which wakes the original session so it can continue.

That solves "do not block while waiting for a person", but it opens another hole. Consider a $150 refund (an illustrative timeline; v3 and v4 are order versions):

| When | What happens | Order state |
| --- | --- | --- |
| Day 1 | The agent finds the order refundable; the refund call is stopped and an approval card goes out | `paid`, v3 |
| Day 2 | The customer gets tired of waiting, calls support, and a human agent refunds manually | `refunded`, v4 |
| Day 4 | A manager finally clicks "approve" 72 hours later | Still `refunded`, v4 |

By the time the approval arrives, the premises checked on Day 1 no longer hold. Running the call as approved issues a double refund. This gap between the time of the check and the time of use is called **TOCTOU (time-of-check to time-of-use)**.

Anthropic's original post does not say how to handle state that goes stale over days. The four remedies below are the source article's inference, combining distributed-systems practice; they are not official guidance from any vendor:

| Remedy | Where it blocks | How |
| --- | --- | --- |
| 1. TTL check | Before the approval is written to the inbox | If the approval has expired, reject it without waking the agent |
| 2. Optimistic version lock | The backend that issues the refund | Bind the expected version v3 and an idempotency key at submission; if the order is now v4, return `409 Conflict` |
| 3. Re-check after wake-up | When the agent resumes | Inject "72 hours have passed" and require it to re-read the latest state |
| 4. Follow-up timer | The approval card itself | Attach a 24-hour timer at submission; when it fires, chase the approver or withdraw the stale card |

An idempotency key is an identifier that makes an operation take effect only once, however many times it is resent. On this timeline any one of these remedies alone stops the double refund, but remedy 4 must actually withdraw the card; if it only sends a reminder, the late approval still arrives. In a different scenario reliability changes (this is this post's inference): if the human agent has just refunded and the manager approves within an hour, the time-based TTL and timer catch nothing, and re-checking after wake-up depends on the model following through. Only the version lock directly checks whether the order changed.

The division of labor comes back to the same line. **Hard side effects** such as payments and writes are blocked deterministically by backend TTLs and version locks; **soft context** such as emails and messages is handled by injecting elapsed time and re-querying, so the model decides with fresh information.

## How Strong Is the Evidence? Know the Limits Before You Cite

The evidence behind the five layers varies a lot in strength, so do not treat them as the same kind of guarantee:

- **Only L3 and L4 have quantitative experiments.** The credit for JevAct's code checks comes from a 50-task, single-run ablation; SKILL.state's 68% is a share of small-model failures, not an overall error rate.
- **L1, L2 and L5 are mostly design principles and engineering experience.** The sources give no controlled data on how many incidents each layer prevents.
- **Factor in vendor positions.** The six articles that Always-on Agents draws on all come from companies with products to sell.
- **JevAct leaves some implementation gaps.** The paper does not say how the list of write tools is decided, what the actual give-up keyword list is, which threshold decides a problem is "solved", or which comes first when one message contains both a write and a give-up. You will have to fill these in yourself.

## A Rollout Checklist for Agent Teams

The order runs from cheap and deterministic to work that needs more data and maintenance. The ordering is this post's recommendation after combining the evidence.

1. **Inventory actions and grade them by reversibility**: list every tool and mark it read-only, reversible write or irreversible. Let reads pass; require confirmation by default for force-push, deletion, refunds and the like.
2. **Move hard rules out of the prompt (L1)**: put identity checks, permissions and preconditions in tool code, and return the next step when blocking. Keep config files where the agent cannot write.
3. **Shrink the blast radius (L2)**: restrict the working directory and network allowlist, keep real credentials out of the sandbox, and give the agent its own identity that can be revoked on its own. For foundations where one mistake is a disaster, such as credential proxies, isolated sandboxes and identity delegation, the source recommends mature components over building from scratch.
4. **Add a pre-execution gate for hard-to-undo actions (L3)**: start with checks code can compute, then consider having a model read intent. Attach feedback to every block, and decide what happens when the retry budget runs out: pass, stop, or hand off to a human.
5. **Audit the checklist itself**: look for "not discussed counts as passed" escape hatches question by question; measure false blocks on historical logs and delete questions that block for no reason.
6. **Add a separate check for the user's specific requests**: before running, compare the action's arguments with what the user actually asked for ("cheapest", "window seat"); do not expect policy questions to cover it.
7. **Validate meaning after format (L4)**: add extra scrutiny for patches that delete or overwrite important fields, and keep the old state so mistakes can be rolled back.
8. **Bind approvals to their premises (L5)**: attach a TTL, the expected version and an idempotency key to every approval, have the backend re-check right before running, and withdraw stale cards proactively.
9. **Run controls before adding a judge model**: run code-only and placebo arms side by side to confirm the gain comes from judgement, not just from one more try.

{{< admonition type="info" title="Which items are extensions" >}}
The specific practices in items 6 and 7 are this post's own extensions. The sources only point out the gaps; they do not validate a fix.
{{< /admonition >}}

## Conclusion

Agent safety cannot rest on the model judging correctly every time. A steadier approach is to divide the work layer by layer: hard rules go into code, the sandbox keeps losses small, the pre-execution gate stops only hard-to-undo actions, and human approval is saved for the most critical decisions.

Every "pass" answers only one question. Passing the policy questions means no rule was broken; passing the schema means the format is right; passing approval means someone agreed at the time. None of them answers "is running this action right now the right thing for the user?" Next time you add a gate to an agent, first write down what it cannot stop, then decide where the next layer goes.

### Further Reading

| Topic to dig into | Post on this site |
| --- | --- |
| How the gate is compiled, threshold design and full experiments | [JevAct: Gating LLM Agent Actions Before They Run](../../paper-intro/jevact/) |
| Permission modes, sandboxes and the agentic loop's interception point | [Claude Code Concepts: Agentic Loop, Tools, Skills](../claude-code/) |
| Hard rules in tool code, and choosing between tools and skills | [When to Fold Subagents Into One Agent Loop](../subagent-fold/) |
| State instead of history, and semantic errors validation cannot catch | [SKILL.state: Agents Keep State, Not History](../../paper-intro/skill-state/) |
| Four measures against insider threats, and TOCTOU in delayed approvals | [Always-On Agents: Architecture, Memory & Security](../always-on-agents/) |
