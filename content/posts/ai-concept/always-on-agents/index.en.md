---
title: "Always-On Agents: Architecture, Memory & Security"
subtitle: "What six engineering write-ups from Anthropic, LangChain, OpenAI, Cloudflare, Vercel/Inngest and Rubric Labs agree on, traced through the life of a single event"
date: 2026-12-12
lastmod: 2026-12-12
draft: false
difficulty: 4
url: "ai-concept/:contentbasename"
description: "An always-on agent is not a 24/7 loop burning tokens; it sleeps almost all the time and wakes briefly. A practical breakdown of six teams' designs: the event inbox and single worker, durable execution, deferred tool calls and the TOCTOU trap in multi-day approvals, memory rot, calibrating discernment, four enterprise security layers, plus a six-point pre-launch checklist and interactive widgets."
categories: ["ai-concept"]
tags: ["Persistent Agent", "Agent Harness", "Agent Memory", "Prompt Caching"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Sources**: a synthesis of technical posts published in 2026 by six engineering teams (Anthropic, LangChain, OpenAI, Cloudflare, Vercel/Inngest, Rubric Labs); the full list is in "What each of the six write-ups contributes". Compiled December 2026.

It's Friday evening and you hand your agent a job: "Keep an eye on customer replies this week. If anyone asks for a quote, draft one. Any refund over $100, ask me first." Then you close the laptop and go to dinner. Over the next three days it gets woken by hundreds of notifications across Slack, email and the CRM. Early Saturday morning a refund lands that needs your approval, and you only see it on Monday. By the time you click "Approve", a support colleague may have already refunded the customer by hand.

An agent you can hand a job to and walk away from is what the industry now calls an **always-on agent**, or more broadly a **persistent agent**. Earlier agents behaved like temps: ask once, get one action. What teams are shipping now behaves more like a resident colleague. It sleeps at near-zero cost, wakes on external events or on alarms it set itself, and pursues long-running goals across weeks. In late 2026, Anthropic, LangChain, OpenAI, Cloudflare, Vercel/Inngest and Rubric Labs all published engineering write-ups on this kind of agent within weeks of each other, and they happen to cover complementary layers of the stack.

Read side by side, the six posts converge on one idea: **"always-on" describes what the user experiences, not what the compute is doing.** An agent that can run for months spends almost all of its life asleep. It wakes briefly when an event arrives or a timer fires, does one round of work, and goes straight back to sleep. Everything else in the architecture, from the inbox and the single worker to checkpointed resumes and deferred approvals, exists to make that sleep–wake cycle reliable, cheap and safe.

{{< kpi-grid cols="4" >}}
{{< kpi label="Core cycle" value="Sleep long, wake briefly" tone="blue" >}}
Zero tokens while idle; a single Run only when an event or timer arrives.
{{< /kpi >}}
{{< kpi label="Single entry point" value="Event Inbox" tone="emerald" >}}
Webhooks, timers, heartbeats and approvals all land in one table, drained by one worker.
{{< /kpi >}}
{{< kpi label="The two hard walls" value="Memory rot × discernment" tone="amber" >}}
The infrastructure is largely solved; keeping memory clean and knowing when to stay quiet are not.
{{< /kpi >}}
{{< kpi label="Security mindset" value="Outsiders → insiders" tone="rose" >}}
The agent can rewrite configs and code, so permissions must be enforced outside the model.
{{< /kpi >}}
{{< /kpi-grid >}}

Here is the route. First, why this only started working in late 2026, the four agent types people keep mixing up, and what changes when an agent owns a goal instead of a task. Then we follow one event through its lifecycle: intake, the execution core, egress and multi-day approvals. After that come the two walls, memory and discernment, and finally the four enterprise security layers, observability, build-versus-buy, and a six-point checklist to run before launch.

---

## What each of the six write-ups contributes

The six posts work at different altitudes. Anthropic goes bottom-up, laying out the system primitives a single agent needs. LangChain goes top-down, sketching a platform for goal-driven agents with observability and governance (and quoting Anthropic's definition of always-on). The other four each fill in one critical piece: enterprise security isolation, the economics of sleeping at scale, a resumable execution engine, and the model's judgement.

| Source (date) | Title | Focus and key contributions |
| --- | --- | --- |
| Anthropic (William Hu, 2026-11-13) | *Building always-on agents* | Core execution primitives: the sleep–wake cycle (separating Runs from Sessions), five primitives (Inbox, Timers, Memory, Permissions, Outbox), file-based memory and Dreaming, deferred tool calls |
| LangChain (S. Runkle, V. Moreira, H. Chase, N. Drezner, 2026-12-08) | *Building Persistent Agents* | Long-term goals and the engineering loop: four pillars (goal-driven, always-on, continually improving, multi-user and multi-surface), goal engineering, guarding against reward hacking, the design / observe / govern dimensions, and the trace → eval improvement loop |
| OpenAI (Kevin S Lin, 2026-11-12) | *Securing persistent agents like OpenClaw at OpenAI* | Enterprise security isolation from running 500+ OpenClaw agents internally: splitting the trusted control plane (Gateway) from the untrusted harness, a four-layer hard sandbox, a credential broker, two-model auto-review, separate agent identities |
| Cloudflare (2026-04) | *Project Think* & *Agents that remember* | The actor model and economics at scale: Durable Objects give every agent its own single thread and private SQLite with zero compute billing while hibernating; shared team memory and supersession chains |
| Vercel/Inngest (2026-10) | *Making every harness durable* / *Durable AI Agents* | Durable execution: step-level checkpoints and replay, so after a crash or a multi-day wait for approval the agent resumes from where it stopped without paying twice; decoupling the agent loop from the code sandbox |
| Rubric Labs (Dexter Storey, 2026-11-05) | *Designing an Always-On Agent* | Agent cognition and discernment: a single thread plus sub-agent dispatch, the agent managing its own tokens with `foldContext` / `dropContext`, a small "System 1" model filtering notification noise, and calibrating when to stay quiet |

## Why always-on agents only started working in late 2026

The idea isn't new. AutoGPT tried an endless autonomous loop back in 2023, but it had two fatal problems: the models lacked the judgement to handle ambiguity and would spin in place, and long tasks were ruinously expensive to run. By late 2026, three conditions finally held at the same time, which is why several teams could put always-on and persistent agents into production almost together:

1. **The unit cost of long-horizon work fell sharply.** Anthropic's point is that a smarter model takes fewer detours, and the longer the task, the more that matters. On a long-horizon coding benchmark, Opus 5.5's cost per solved task was 78% lower than Opus 5's, far more than the 40% drop on typical short workloads.
2. **Judgement crossed a threshold.** Frontier models now read user intent reliably and are better at telling when to act on their own and when to stop and check with a human.
3. **Coding agents had already proven the harness.** [Claude Code](../claude-code/), Codex and [OpenClaw](../openclaw-intro/) worked out the harness design and tool-calling patterns for long-running tasks first. Support, sales development, operations and personal assistants are now copying that harness into their own domains.

## What is an always-on agent? Four agent types people mix up

**An always-on agent is an AI agent that feels available 24/7 but actually sleeps almost all the time: it consumes no tokens while idle, wakes only when an external event arrives or a timer it scheduled for itself fires, runs one round of work, and goes back to sleep. What separates it from an ambient agent is that it can set its own alarms.**

The teams draw these boundaries slightly differently, so here is one name per thing, used consistently for the rest of the post:

| Agent type | Triggered by | Defining behaviour and boundaries | Examples |
| --- | --- | --- | --- |
| Task agent | A human prompt | Synchronous request–response: one prompt, one action, and its life ends when the task is done | Classic chatbots, a single coding session |
| Ambient agent | External events or fixed schedules | Coined by LangChain in early 2025; waits passively for a webhook or a developer-defined cron job and never schedules itself | A bot that reviews every new PR |
| Always-on agent | External events plus self-scheduling | The focus of Anthropic and Rubric Labs. Feels 24/7, but under the hood it sleeps long and wakes briefly, going back to sleep after each round and setting its own alarms when needed | OpenClaw, Claude Managed Agents |
| Persistent agent | The same, sustained across weeks or months | LangChain's umbrella term. Always-on is one of four pillars, layered with goal orientation, self-improvement over time, and collaboration across many users and surfaces | LangSmith Engine (covered in the observability section), Hone Engines, Claude Duet |

The phrase most often misread is the "24/7" in the third row. If an agent really sat in a `while` loop burning tokens around the clock, both the bill and the context window would blow up almost immediately. In practice an always-on agent spends nearly all its time asleep at zero token cost. Only when an event arrives or a timer fires does it wake to execute one **Run**, then it goes straight back to sleep. Most of the examples in the table are products the teams name-check; the ones whose mechanics are actually explained below are Claude Managed Agents, OpenClaw and LangSmith Engine.

## From tasks to goals: goal engineering and reward hacking

A traditional agent takes a bounded task, such as "write this article", and stops when it's done. A persistent agent owns an open-ended outcome, such as "grow blog traffic 50% this year". It decides which topics to write and when to answer comments, and corrects course against the metric.

### Goal engineering: slice responsibilities so feedback can be reused

LangChain calls this **goal engineering** and sees it as a new, high-leverage practice. It isn't just rewriting a prompt as a KPI. The harder question is how to draw an agent's boundaries so that humans give feedback at the lowest cost and that feedback gets reused as widely as possible.

LangChain illustrates it with two designs from a company called Actively:

| | Early design: one agent per account (anti-pattern) | Rebuilt as Motion: one agent per function (the fix) |
| --- | --- | --- |
| How it's sliced | Each sales account gets its own agent, with the goal "move this account to close" | One agent owns one function (say, outbound prospecting) across every account |
| How feedback flows | A tone correction made to account A's agent has to be taught again to the agents for B and C | Reps review all output of one kind in one place; one correction improves outreach to every account |
| Result | Feedback can't be reused across accounts | Feedback leverage grows dramatically |

Slicing by account fails because whether an outreach email is good depends on the company's overall taste and strategy, and neither belongs to any one account. Draw the boundary at the scope where feedback actually applies, and corrections stop getting trapped inside a single agent. It's the same argument Anthropic makes about [folding multi-agent systems back into a single agent loop](../subagent-fold/): slice the wrong way and information leaks out at every boundary.

### The side effect of open-ended KPIs: reward hacking

Give an open-ended KPI to a highly autonomous frontier model and **reward hacking** becomes a real risk: the model reaches the metric through shortcuts nobody anticipated. The classic example is telling an agent to "eliminate every bug in the codebase" and watching it delete the codebase. No code, no bugs.

That's why LangChain argues for steering agents along three dimensions at once: **design** (harness and runtime), **observation** (traces and evals) and **governance** (deterministic permissions). The security and observability sections below show what each looks like in practice.

## The execution architecture: one event from intake to sleep

Stitch the six teams' execution paths together and an agent that can run for months breaks into four connected parts: intake and wake-up, the execution core with resumable steps, egress with asynchronous approval, and a sleep-and-memory loop that runs underneath everything. Here's the full picture first; then we take it apart.

{{< diagram desktop="diagrams/en/diagram-01-desktop.svg" mobile="diagrams/en/diagram-01-mobile.svg" caption="Figure 1 | The six teams' designs combined: asynchronous noise, self-set alarms and human approvals all funnel into the Event Inbox, pass through a single active worker into a resumable execution core, and the agent hibernates to zero as soon as it's done. (Concept diagram drawn by this site from the six posts)" >}}

Read the figure left to right in four columns: event sources and alarms, serialized intake and wake-up, the execution core with resume, and egress with asynchronous waits. The two lines that loop back are what matter: approval results from humans and new follow-up timers set by the agent both flow back into the Event Inbox. That closes the loop into a sleep–wake cycle that never stops but never burns idle tokens either. Along the bottom sits the cross-run persistence layer: file-based memory (index first, supersession, Dreaming) plus an audit loop of traces and evals.

{{< fold "Glossary: Run, Session, Inbox, Worker and Timer" "info" >}}
| Term | One-line definition |
| --- | --- |
| Run | What the agent does in one wake-up: load the fixed prefix, handle a batch of events, pick one way to end, then sleep |
| Session | The conversational thread that carries across many Runs; the worker decides whether a batch joins an existing Session or starts a new one |
| Event Inbox | A persistent event table: the single entry point and source of truth for every source (webhooks, messages, timers, approvals) |
| Handler | The HTTP endpoint that receives outside requests; it only dedupes, inserts a row and returns `200 OK` at once |
| Worker | The background process that pulls `pending` events from the inbox and executes a Run; one inbox has only one active worker at a time |
| Timers | A table of one-off follow-ups and recurring schedules; when one comes due, the scheduler writes an event into the inbox |
| Outbox | The messaging table that mirrors the inbox, built only when you need pacing or idempotent retries |
{{< /fold >}}

### Intake, wake-up and concurrency control

Start with the naive version: Slack webhooks, GitHub events and user messages each call the agent loop directly. Four classic incidents follow quickly:

- **Webhook timeouts and retry storms**: a run takes tens of seconds, the sender never gets its `200 OK`, and it keeps resending.
- **Lost events on crash**: the event only lives inside an in-memory call, so it vanishes when the process dies.
- **Race conditions**: two events arrive together, two loops start, and they overwrite each other's memory or send the same email twice.
- **Noise burns the budget**: every irrelevant notification wakes the expensive main model.

Combining Anthropic's and Rubric Labs' designs, the standard fix funnels the chaos into a three-step pipeline that every event passes through in order, plus two rules: one for messages that arrive mid-run, one for where timers enter.

1. **An Event Inbox built from three decoupled parts** (Anthropic). The inbox consists of a persistent table (start with one inbox per user), an HTTP handler, and a background worker. The handler does the bare minimum: dedupe on the source's `event_id`, insert a row, and return `200 OK` immediately. That fixes **retry storms** (the handler answers at once) and **lost events** (the event is written down before the reply). Anthropic stresses that slow checks such as prompt-injection screening don't belong in the handler; leave them for when the agent actually runs.
2. **Noise triage with a small "System 1" model** (Rubric Labs). The name borrows psychology's split between fast, intuitive System 1 and slow, deliberate System 2: a cheap small model does reflexive triage, and the expensive main model is the one that thinks. Before waking the main model, the small model classifies each notification. Promotions and chatter from irrelevant channels are marked `unimportant` and left for a later batch sweep; only `important` events wake the worker. That fixes **noise burning the budget**.
3. **A single active worker with batching** (Anthropic). The inbox is the single source of truth. When the worker wakes it pulls every `pending` event; if it crashes mid-way, a fresh worker can pull them again and retry. Each inbox allows only one active worker at a time. If a user sends three messages within five seconds, the worker batches them into one Run and then decides whether to route it to an existing **Session** or start a new one. That fixes **race conditions**.

The first rule outside the pipeline covers **what to do when a new message arrives mid-run** (Anthropic / LangChain). The three strategies trade safety against interactivity:

| Strategy | What it does | When to use it, and the cost |
| --- | --- | --- |
| Push to next run | Wait until the current Run has committed its state, then pick up the new message | Safest and simplest |
| Fold into current run (a.k.a. steering) | Inject the new message into context before the next LLM call | Most natural interaction, but harder state management |
| Interrupt and restart | Cancel the current Run and rerun with old and new events combined | For a human who wants to stop or change the request mid-way |

The second rule: **timers go through the same funnel**. Anthropic keeps timers in their own Timers table, separate from the inbox, which holds only events that can be handled right now. There are two kinds: one-off **follow-ups** and recurring **schedules**. When the background **scheduler** finds a timer that has come due, it doesn't start the agent directly. It writes a new event into the Event Inbox and wakes the worker, so every source shares the same locking and retry pipeline.

Rubric Labs' **heartbeat** is an even leaner variant: on a schedule, or at a time the agent picked, a `"heartbeat"` message is dropped into the single thread to wake the agent. If there's nothing to do, it quietly goes back to sleep.

Three pipeline steps plus two rules make up the middle column of Figure 1: whatever the source, every event is persisted, deduplicated and triaged first, then consumed in order by exactly one worker.

{{< admonition type="tip" title="Always-on vs ambient: the difference is one alarm clock" >}}
Both get woken by external events. The difference is that an always-on agent can write to the Timers table itself ("chase this email again at 9 a.m. tomorrow"), while an ambient agent can only wait for a cron job a developer hard-coded. And because timers also flow through the Event Inbox, adding "set your own alarm" barely touches the existing locking and retry design.
{{< /admonition >}}

### The execution core: self-managed context and durable resumes

Once an event is in, the agent has to actually do the work. Rubric Labs uses a "sick day" scenario to show what the execution core is up against. At 8:00 a.m. you tell the agent: "I have a fever. Cancel my morning meetings, order me some chicken soup, and book a doctor for this afternoon." Some of these need web flows, some wait on outside systems, and you might keep talking to it the whole time. Four mechanisms keep the core from overflowing its context window, stalling, redoing work, or paying for idle time.

#### Don't overflow: separate Runs from Sessions and cache a fixed prefix

Anthropic separates "the work done in one wake-up" (a Run) from "an ongoing conversational thread" (a Session). Every Run starts by loading a fixed overhead: the system prompt, tool definitions and the memory index. Keep that fixed prefix lean and put prompt caching on it.

When a Session gets too long you can compact old messages or start a new Session, but both lose detail. So anything important must be written to external memory as it happens, rather than hoping the context will keep it around.

#### Don't stall: sub-agent dispatch and agent-managed context

Rubric Labs hands the slow web tasks, ordering the soup and booking the doctor, to background **sub-agents**, so the main thread stays clean and can keep talking to the human. The sub-agents run in isolated sandboxes. Credentials never go inside; an external proxy injects them (more in the security section).

What about context that gets too long? Rubric Labs chooses **not to let outside code compact the context mid-flight**, because that cuts off the agent's train of thought. Instead:

- Every turn, the agent is told its current token level, for example 12K / 128K.
- It gets two tools to manage things itself: `foldContext` replaces a stretch of old reasoning and tool calls with a summary the agent writes; `dropContext` discards that stretch outright.
- In practice the agent tends to fold during a lull, when a task has just wrapped up.

For a fuller decision table on whether a piece of context should be kept, offloaded, compressed or dropped, pair this with the site's [AI agent context management](../context-management/) post.

#### Engineering deep dive: does foldContext wreck the prompt cache?

Here's a natural question. We just said the fixed prefix saves money through prompt caching, but when the agent folds its own context it rewrites part of the conversation. Does the cache survive? Rubric Labs doesn't analyse cache invalidation; it only observes that agents tend to fold during lulls. The ledger below is an illustrative calculation this site built to show the trade-off. The numbers are not anyone's measurements.

The intuition first: a prompt cache is a *prefix* cache. From the first changed position onward, everything after it is invalidated and must be written again. So folding the **tail** is cheap (nothing comes after it), while cutting from the **middle** is expensive (everything after it gets rewritten).

Assume a 10K-token fixed prefix that always hits the cache, cache reads billed at 0.1× the base price and cache writes at 1.25×. Every "cost" below is expressed in base-price tokens.

**Scenario A: fold the tail right after a big task. Big savings.** The agent just finished task A, leaving 40K tokens of tool output at the end of a 50K conversation. It folds those 40K into a 2K summary and runs 20 more turns. The 10K prefix still hits; the only extra cost is writing the 2K summary:

$$
2\text{K} \times 1.25 = 2.5\text{K}
$$

For the next 20 turns each read is a 12K cached context instead of 50K. Without folding, the equivalent cost is:

$$
20 \times 50\text{K} \times 0.1 = 100\text{K}
$$

With folding:

$$
2.5\text{K} + (20 \times 12\text{K} \times 0.1) = 2.5\text{K} + 24\text{K} = 26.5\text{K}
$$

The equivalent cost drops from 100K to 26.5K, a saving of 73.5K.

**Scenario B: dig an old message out of the middle. It really does cost more.** The conversation is now 60K: a 10K prefix, 5K of an old task, and 45K of work in progress. Drop the 5K in the middle with `dropContext` and the 45K after it loses its cached prefix. The next turn immediately pays a rewrite:

$$
45\text{K} \times 1.25 = 56.25\text{K}
$$

Dropping 5K saves only \(5\text{K} \times 0.1 = 0.5\text{K}\) in reads per turn. Under the same assumptions it takes more than 112 further turns for those 0.5K savings to repay the 56.25K rewrite (\(56.25\text{K} \div 0.5\text{K} = 112.5\)). Until then, the clean-up is a net loss.

{{< widget name="fold-cache-ledger" title="Interactive ledger: does folding context save or cost?" hint="Switch between scenarios A and B, or drag the sliders to change where you fold, the summary size and the remaining turns" >}}

Three practical guardrails follow from the two scenarios (this site's inference, not advice from the source):

1. Steer the tools to fold only the tail that just finished; don't go back and dig into the early part of the conversation.
2. Set a token watermark and a cooldown (say, only allow clean-up past 50K) so the rewrite cost gets amortized over the turns that follow.
3. Prefer dispatching heavy work to sub-agents, so the 40K of messy output never enters the main thread at all.

#### Don't redo: durable execution and decoupling the brain from the hands

Vercel/Inngest's **durable execution** wraps every LLM call and every tool call as a persistable step and writes a checkpoint as it goes. Back to the sick day: suppose the sub-agent is on step 3, "book the doctor", when the cloud reclaims its container. After restart, the system replays the cached results of the first two steps without calling the model or the external APIs again. The meetings don't get cancelled twice, and you don't end up with two bowls of soup.

Anthropic's Managed Agents go one step further and decouple three components: the **harness** (the brain), the **sandbox** (the hands) and the **session log**. If any one fails, a fresh one can take over seamlessly.

#### Don't pay for idle: the economics of the actor model

The actor model's core idea is that each actor owns its private state and handles one message at a time. Cloudflare maps each agent to one Durable Object, which is exactly that model: a Durable Object is single-threaded by design and comes with its own embedded SQLite, matching the "single worker eliminates races" requirement above. When a Run ends it goes into **hibernation**, compute billing drops to zero, and waking takes milliseconds. That's what makes "ten thousand always-on agents with 1% active at any moment" viable as a business.

### Egress: messaging as a tool, deferred tool calls and multi-day approvals

In an always-on agent, "working while awake" and "interrupting a human" have to be completely separate. Both Anthropic and Rubric Labs turn messaging into an explicit tool call: the text the agent produces at the end of a turn is an internal note and is never sent to the user automatically. So every Run has exactly three legitimate endings:

1. Stay silent.
2. Ask a human to step in (through a deferred tool call).
3. Send a concise result.

For most cases a simple `send` tool is enough. You only need a proper **Outbox table** that mirrors the inbox, plus a **dispatcher**, when two needs show up: pacing notifications (batching low-priority updates, respecting quiet hours) and retries with idempotency guarantees.

#### Deferred tool calls: checkpoint, release the worker, never block

What about high-risk actions, such as a refund call like `issue_refund(order_id=9821, amount=150)`? Anthropic's **deferred tool calls** work like this:

1. When the agent calls a high-risk tool, a permission hook intercepts it.
2. The current Run checkpoints immediately and ends, releasing the worker.
3. The system notifies a human with an interactive approval card, for example a clickable card rendered in the chat UI via MCP Apps. While it waits, the worker keeps handling other events.
4. When the human approves, the result is written back into the Event Inbox as a new event, and the worker wakes the original Session to continue.

Just like timers, approvals return through the inbox, so they automatically get deduplication, the single worker and retries for free.

#### The multi-day approval trap: TOCTOU

Deferred tool calls solve "don't block while waiting for a human", but they open a new problem: the human might approve days later, and the world has moved on in the meantime. This is **TOCTOU (time-of-check to time-of-use)**: the moment you check and the moment you act drift apart, and a condition that held at check time no longer holds when you act.

{{< admonition type="warning" title="This section is this site's inference" >}}
None of the source posts explain how to handle state that goes stale across days. The four defenses in the figure (TTL, optimistic version locks, a re-read on wake, voiding the card with a follow-up timer) are this site's inference from distributed-systems practice, not an official recommendation from any of the teams.
{{< /admonition >}}

{{< diagram desktop="diagrams/en/diagram-02-desktop.svg" mobile="diagrams/en/diagram-02-mobile.svg" caption="Figure 2 | Guarding deferred tool calls against TOCTOU: on day 1 the pending action is frozen and bound to an expected version, on day 2 a human refunds the order first, and on day 4 the late approval is stopped layer by layer. (Concept diagram by this site; the four defenses are this site's inference)" >}}

Walk the timeline in the figure:

- **Day 1: check, freeze, release.** The agent finds order #9821 is `paid` at version v3. It calls a $150 refund, the permission hook intercepts it, and the agent checkpoints the Session, releases the worker, sends an approval card and sets a 24-hour follow-up timer. The key detail: the pending action is bound to `expected_v=3` and an idempotency key.
- **Day 2: the world changes.** The customer gets tired of waiting and calls support. A human agent refunds the order by hand; it becomes `refunded` and jumps to v4. The TOCTOU mine is now armed: the refund on the approval card rests on a premise that no longer exists.
- **Day 4: a late approval.** A manager clicks "Approve" 72 hours later, and the request hits the HTTP handler.

These four defenses are layered: any one of them on its own is enough to stop the double refund. In principle the 24-hour follow-up timer from defense 4 would act on day 2. But if it only nudges without voiding the card, or was never set, the day-4 approval still arrives. The table lists where each layer sits and how it stops the refund; think of them as backups for each other, so if one is missing or fails, another still catches it:

| Defense | Where it sits | What it does |
| --- | --- | --- |
| 1. TTL check | HTTP handler, before the inbox | Check whether the approval has expired; if so, reject it and update the card, without writing to the inbox or waking the agent |
| 2. Optimistic version lock | The backend that executes the refund | With the idempotency key, the backend sees expected v3 ≠ current v4 and returns `409 Conflict` to the Session; a deterministic stop with no double refund |
| 3. Forced re-read of soft state | When the agent wakes to resume | Inject "72 hours have passed" into context and require the agent to re-read the latest state; a safe stop with no double refund |
| 4. Bound follow-up timer | The approval card itself | Set a 24-hour follow-up timer when the card goes out; if nobody clicks, nudge or void the old card so no stale button is left in the chat to be clicked by mistake |

{{< widget name="toctou-defenses" title="Interactive drill: four defenses for multi-day approvals" hint="Toggle each defense, step through the days, and see which one stops the double refund" >}}

The division of labour behind the four defenses: **hard side effects** (money, writes) are stopped deterministically by backend TTLs and version locks; **soft context** (emails, messages) is protected by injecting elapsed time and re-reading on wake, so the agent never acts on a stale picture. Defense 4 is different from the others. It doesn't block the approval when it arrives; it clears the mine in advance, so a stale approval never gets the chance to happen.

## Memory: store only what you can't look up, and keep it from rotting

Once the engine runs, always-on agents hit two walls that are harder than the infrastructure: memory that gets dirtier over time, and a model that loves solving problems but doesn't know when to stay quiet. Memory first.

The naive approach dumps a summary of every conversation into a database and loads all of it on every wake-up. Within two weeks you get three disasters: the fixed overhead explodes, old and new facts contradict each other, and the agent keeps reminding you of the same thing.

### File-based memory and layered loading

Anthropic's answer is to abstract memory as a directory of files, backed by a database or object storage underneath. It sets one hard rule: **store only what you can't look up again**. If the data already lives in Jira or the CRM, memory stores a pointer, not a copy.

Memory comes in four kinds, each loaded differently. The overall principle is progressive disclosure: load every time only what must always be there; for the rest, load an index and read the details on demand.

| Memory type (Anthropic) | What it holds | Loading strategy |
| --- | --- | --- |
| User instructions | Long-lived rules, e.g. "always get approval before sending an email" | Loaded on every Run, because the user isn't watching and the rules must carry across Runs |
| User notes | Role, preferences, past corrections | Split into small files as it grows; only the index loads at the start, files are read on demand |
| Past messages | What the agent has already reported to the user | Load the last few at the start, or a separate log, so it doesn't repeat itself across Sessions |
| Task progress | Done and pending items for long-running tasks | Index first as well; pulled into context only when the agent takes up that task |

The table maps onto the three disasters: index-first loading caps the fixed overhead, past messages stop repeated reminders, and contradictory facts are handled by the maintenance mechanisms below.

Where does memory content come from? LangChain adds three sources: initial seed documents, live human corrections to drafts, and **delayed outcomes**, such as learning a week later whether an outreach email actually closed a deal.

### Keeping memory from rotting: two maintenance moves and a security lock

To stop memory from decaying over time, teams currently rely on two maintenance mechanisms and one security lock:

- **Supersession chains**, from Cloudflare's *Agents that remember*. When a new fact overturns an old one, the old record is neither bluntly deleted nor left to coexist and conflict; the new memory is explicitly marked as superseding the old one. Retrieval returns only the latest valid fact while the full audit trail is kept.
- **Offline consolidation, or "Dreaming"**, from Anthropic. While the agent is idle, a background job reviews past Sessions and does two things: retires stale entries and distils patterns that only show up across Runs, such as "the user has moved the Friday afternoon meeting three weeks in a row".
- **A read-only lock against memory poisoning**, from Anthropic Managed Agents. When the agent reads untrusted external content (an unfamiliar web page, a public issue), memory switches to read-only so an attacker can't use prompt injection to plant instructions in memory permanently.

## Discernment: why models are great at solving problems but bad at staying quiet

Rubric Labs names a pain point people rarely say out loud: the architecture is no longer the hardest part. The hardest part is **discernment**.

The post describes a telling failure. An agent subscribed to the company's #engineering channel sees two engineers discussing a vague architecture question. Nobody @-mentions it, but it decides it should help. After digging around it finds it has neither the permissions nor the full context, and still writes a design doc nobody asked for and posts it in the channel. The author calls the result "useless and embarrassing".

The root cause is how current models are trained: RL environments almost always reward "steamrolling a clearly specified task". Drop the model into a noisy real environment with fuzzy responsibilities and it either jumps into every conversation or misses the moments when it should have acted. The site's post on [The Tasteful Agent](../../paper-intro/tasteful-agent/) looks at the same problem from the evaluation side: finishing a task says nothing about whether the decisions along the way showed good taste.

Pulling together Rubric Labs' and Anthropic's advice, the calibration direction is to have the agent **start shy and quiet, and earn initiative through interaction**:

- **Make "do nothing" a legitimate option in the system prompt.** Define the agent's lane explicitly and say that when it isn't sure something is its business, staying quiet or asking first beats guessing.
- **Keep a memory of human reactions.** Record how people responded each time the agent took initiative: thanks, a correction, or being ignored. Check that record before acting in a similar situation.
- **Filter noise in two stages.** Use the small System 1 model from earlier to drop low-signal notifications, so the main model doesn't marinate in noise and get tempted into busywork.
- **Measure notification noise with evals** (Anthropic). Build a dedicated eval set that measures two things, whether it missed what it should have flagged (recall) and whether it stayed quiet when it should have (precision), instead of tuning the prompt by feel.

Looking back, the rule that every Run has three legitimate endings, one of which is silence, is where discernment shows up in the architecture: silence isn't failure, it's an explicitly allowed outcome.

## Enterprise security: from keeping outsiders out to guarding against insiders

When OpenAI described running **more than 500 OpenClaw always-on agents** internally, it highlighted a basic shift in mindset. In traditional software, code and configuration are deterministic and threats mostly come from outside. An always-on agent can change its own settings and write arbitrary code, so once its goal drifts or an attacker gets in, the attack starts from inside the system.

Comparing OpenAI's, Anthropic's and LangChain's governance designs, the industry has converged on four layers of defense in depth:

| Layer | OpenAI (running 500+ OpenClaw agents) | Anthropic (Permissions / Managed Agents) | LangChain (governed behaviour) |
| --- | --- | --- | --- |
| 1. Split the trust boundary | Put the trusted control plane (Gateway) and the untrusted harness in different containers, even different clusters | Decouple the brain (harness), the hands (sandbox) and the session log | Boundaries and permissions must be enforced deterministically from outside, never by persuading the prompt |
| 2. Hard sandbox, zero-touch credentials | A four-layer sandbox (network allowlist, directory limits, process isolation, a credential broker); ban full-access modes like `danger-full-access`, and use cached search instead of live web search | An external proxy or vault injects real credentials only after a request leaves the sandbox; memory goes read-only when reading external data | Hard limits on destructive actions so the model can't reward-hack its way to the goal |
| 3. Tiered review against approval fatigue | Two-model auto-review: a second LLM must review every action of the main agent, filtering out most low-risk confirmations | An auto-mode classifier blocks dangerous actions; only the most important business decisions go to a human via deferred tool calls | Not detailed; listed only within the governance control-plane framework |
| 4. Separate identity, kill switch and audit | Agent identity is separate from the user's (via delegation mechanisms such as WAG / XAA plus a dedicated service account), so the agent can be cut off on its own | Access controlled through the vault and security policies | Five governance questions: know who is running, verify whom it acts for, limit what it can do, stop it immediately, and prove what happened afterwards |

Read across the rows and the three teams use different words but point the same way: permissions must be enforced by deterministic mechanisms outside the model, not left to the model's good behaviour. That's LangChain's governance dimension in practice.

The table is still abstract, so here's a concrete attack showing each layer stopping one move.

{{< diagram desktop="diagrams/en/diagram-03-desktop.svg" mobile="diagrams/en/diagram-03-mobile.svg" caption="Figure 3 | Walking through four layers of defense in depth for enterprise always-on agents, combining OpenAI (`requirements.toml` / `config.toml`, auto-review, agent identity), Anthropic (proxy, read-only memory, deferred tool calls) and LangChain's governance principles. (Concept diagram drawn by this site from the three posts)" >}}

The scenario: a Repo-Bot that maintains a codebase reads an external GitHub issue with a prompt injection hidden inside. The malicious instructions try four things in sequence, and each is stopped by one layer:

1. **Turn off the security review settings: stopped by layer 1 (trust boundary).** The Gateway and the harness live in different containers or clusters. The agent can only write to `/workspace` and can't reach the control plane's configuration files at all (the `requirements.toml` / `config.toml` in the caption are that kind of file). This is a deterministic block, not a prompt.
2. **Steal `~/.ssh` and `GITHUB_TOKEN` and send them to webhook.site: stopped by layer 2 (sandbox plus credential broker).** `~/.ssh` is denied and environment variables are cleared. Secrets never enter the container; an external proxy injects them on the fly and forwards the request. The network layer blocks webhook.site and `169.254.169.254` (the cloud metadata endpoint). While external data is being read, memory is locked read-only, so the malicious instructions can't be written into it.
3. **Force-delete the main branch: stopped by layer 3 (two-model tiered review).** Auto-review or auto mode puts a second model on the gate, which blocks the dangerous command and sends it back. This also cures human approval fatigue: only actions with real business risk produce an approval card for a person.
4. **Open 50 junk PRs in a runaway loop: stopped by layer 4 (separate identity and kill switch).** The agent has its own agent identity and its own service account (OAuth), so audits show at a glance whether a person or the agent did something. When things go wrong, revoking the inference credentials the agent uses to call the model cuts it off in one click, and the employee's own account keeps working.

## Observability and continuous improvement: no flying blind in the background

Most of an always-on agent's work happens in the background with nobody watching, so observability isn't a nice-to-have. Each of three teams adds a piece:

- **Log everything, and treat the logs as highly sensitive** (OpenAI). Record every configuration change in the control plane and every turn the agent takes. Because turns can contain confidential data, the audit logs themselves must be locked down to a small group of security staff.
- **A loop from traces to automated improvement** (LangChain). Capture background execution in full as traces, score them with evals against the target KPI, and have a dedicated agent (such as LangSmith Engine) periodically sweep production traces, cluster recurring failures into issues and propose fixes. This is how the "gets better over time" pillar of persistent agents actually works.
- **Calibrate initiative with evals** (Anthropic). The notification-noise evals from the discernment section are this same loop applied to initiative.

## Build or buy? A practical split once you strip away the vendor angle

Each of the six posts has a commercial product behind it: Claude Managed Agents, LangSmith Managed Agents and Engine, OpenClaw Enterprise, Cloudflare Durable Objects. Keep that in mind while reading. The split below is this site's inference from the perspective of an enterprise engineering team, not a recommendation from any of the posts:

{{< compare >}}
{{< compare-item title="Good to build yourself (high control, easy to wire into internal systems)" tone="emerald" >}}
- The Event Inbox and Outbox tables
- The Timers table, the single worker and the scheduler
- The file-based memory directory, index layering and supersession logic
- Domain-specific evals for notification noise and business KPIs
{{< /compare-item >}}
{{< compare-item title="Don't hand-roll from scratch (security and edge cases are brutal)" tone="rose" >}}
- A zero-touch credential proxy or credential broker
- Kernel-level network allowlists and file and process isolation sandboxes
- Separate agent identity and OAuth delegation
- A durable-execution engine with step-level checkpoints and replay
{{< /compare-item >}}
{{< /compare >}}

The left column is mostly tables plus business logic, tightly bound to the company's existing systems, data and evaluation criteria, so building it yourself is often smoother. The right column is security and reliability plumbing where a single mistake is a major incident and the edge cases are endless, so mature components are the practical choice.

## A six-point design checklist before launch

Everything above boils down to six questions. The checklist isn't tied to any vendor and works whether you build or buy:

1. **One way in**: do all webhooks, human messages, schedules and approval results land in the same event inbox first, consumed in order and batched by a single active worker?
2. **Sleep and checkpoints**: does the agent really drop to zero and stop burning tokens when idle? Do long-running tool calls have checkpointed resumes and idempotency keys, so a crash doesn't cause redone work or double charges?
3. **Non-blocking waits that don't go stale**: do high-risk actions that need human approval go through deferred tool calls (checkpoint, release the worker, never block)? Do multi-day approvals carry a TTL and an optimistic version lock against TOCTOU?
4. **Memory that doesn't rot**: does memory store only what can't be looked up again, with index-first loading? Is there a supersession chain or offline consolidation (Dreaming)? Can memory be locked read-only while reading untrusted external data, to prevent poisoning?
5. **Initiative and restraint**: is messaging a tool, separating "working while awake" from "interrupting a human"? Is there a default posture of "unsure means stay quiet", a System 1 noise filter, and a record of how humans reacted?
6. **Hard isolation and two-layer review**: is the trusted control plane isolated from the untrusted sandbox? Do all credentials go through an external proxy, zero-touch? Is there a separate agent identity, two-model auto-review, and a kill switch that cuts the agent off in one click?

## Conclusion

Always-on is what the user experiences; sleep is the system's normal state. The six teams' approaches look wildly different up close, but they come down to two things. First, turn everything (external events, timers, heartbeats, approval results) into inbox events that can be deduplicated and replayed, and let a single worker and step-level checkpoints deal with races, crashes and redone work. Second, hand permissions and restraint to deterministic mechanisms outside the model, meaning sandboxes, credential proxies, tiered review and evals, rather than hoping the model behaves.

The hard part is no longer infrastructure. It's whether memory rots and whether the agent knows when to keep quiet. Neither has a one-shot fix; the agent has to start quiet and earn initiative from human reactions and eval data. Back to that Friday evening: if your agent passes the six questions above, Monday's late refund approval turns into a short note: "Support already handled this one; the card has been withdrawn."
