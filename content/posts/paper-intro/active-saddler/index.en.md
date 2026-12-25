---
title: "ActiveSaddler: Curriculum for Harness Optimization"
subtitle: "Every patch changes what each training task is worth: failure-pattern arms, four-axis LLM scoring and a PULL/DRAW controller make task selection evolve with the harness"
date: 2026-12-26T00:00:00+08:00
lastmod: 2026-12-26T00:00:00+08:00
draft: false
difficulty: 4
url: "paper-intro/:contentbasename"
description: "A practical breakdown of ActiveSaddler: automated curriculum learning for agent harness optimization, modeled as a bandit whose arms are discovered failure patterns. Same optimizer, same rollout budget: +4.4 pp on GAIA2 and +7.5 pp on Terminal-Bench 2.0. Includes an arm sampler and a rollout-budget simulator."
categories: ["paper-intro"]
tags: ["Agent Harness", "Recursive Self-Improvement", "Curriculum Learning", "Evaluation"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *ActiveSaddler: Automated Curriculum Learning for Agent Harness Optimization* ([arXiv:2610.00906](https://arxiv.org/abs/2610.00906)) · Sungho Park, Wonjoong Kim, Jue Zhang, Wook-Shin Han, Pengfei Gao, Chanyoung Park, Yongqiang Yao, Rao Fu, Elsie Nallipogu, Qingwei Lin, Victor Rühle (POSTECH, KAIST, Microsoft) · October 2026. The first two authors did the work as Microsoft interns; Jue Zhang and Wook-Shin Han are the corresponding authors.

If you maintain an eval suite for an agent, this will sound familiar. The prompt fix you shipped on Monday breaks on Wednesday because of a different patch. A task that failed yesterday passes on a re-run today, and you cannot tell whether it is actually fixed or the model just got lucky. And every re-run costs tokens, so you keep facing the same budget question: spend the next batch on the weaknesses you already know about, or on tasks you have never run, to find the ones you do not?

Making an LLM agent better does not have to mean touching weights. The **harness** around the model (its prompts, tool interfaces and runtime control logic) moves results a lot on its own (for a primer on the harness itself, see [Harness Engineering](../../ai-concept/harness-engineering/)). **Automated harness optimization** (AHO) hands that job to another LLM: run training tasks, read the traces, diagnose what went wrong, patch the harness. Almost all the work in this line so far has gone into the second half, how to turn failure traces into a better harness. Which training tasks to run in each round is usually settled before optimization starts: either everything, or a mini-batch order shuffled up front.

**What is ActiveSaddler?** It is an automated curriculum that wraps an existing harness optimizer. It models task selection as a non-stationary bandit whose arms appear during optimization: recurring failures are abstracted into reusable **failure-pattern arms**, and each round an LLM decides whether to keep repairing a known weakness (PULL) or to sample unseen tasks to discover new ones (DRAW). The underlying optimizer and the rollout budget stay the same; only the selection policy changes.

{{< kpi-grid cols="4" >}}
{{< kpi label="GAIA2 test Pass@1" value="+4.4 pp" tone="blue" >}}
Same AutoSaddler optimizer, same rollout budget: 55.4% with a fixed order becomes 59.8% (300 tasks, out-of-distribution split).
{{< /kpi >}}
{{< kpi label="Terminal-Bench 2.0 test Pass@1" value="+7.5 pp" tone="emerald" >}}
72.5% → 80.0%, ahead of the hand-built Terminus-KIRA (69.2%), though the test set has only 40 tasks.
{{< /kpi >}}
{{< kpi label="Training failures eventually fixed" value="50% vs 21.7%" tone="amber" >}}
On GAIA2, half of the failures seen during training pass under the final harness; with a fixed order, about one in five.
{{< /kpi >}}
{{< kpi label="Optimizer cost per patch" value="+45% to +68%" tone="rose" >}}
The price of three extra LLM sessions; yet reaching the same dev accuracy costs far less in total.
{{< /kpi >}}
{{< /kpi-grid >}}

Below we first look at why fixed schedules waste budget in harness optimization, then take apart ActiveSaddler's per-round loop and its three components (failure-pattern extractor, arm prioritizer, exploration controller), go through the main results, ablations, cost ledger and open questions, and end with engineering principles that hold even without the paper. Two interactive simulators sit along the way: one lets you tune arm scores and the softmax temperature, the other compares task-selection policies on a toy task pool under a fixed rollout budget.

## A Task's Value Changes; a Fixed Schedule Cannot See It

### Two separate modules: how to patch, and which tasks to patch on

The paper splits offline harness optimization into two orthogonal modules. The **harness optimizer** \(\mathcal{O}\) decides how to update the harness given execution records; the **curriculum policy** \(\pi\) decides which batch of training tasks \(X_t \subseteq D_{\text{train}}\) to run in each round to collect evidence.

In symbols, the harness is parameterized by \(\theta\) (prompts, tool interfaces, control logic), and the harness at round \(t\) is \(H_t\). Running the selected tasks \(X_t\) with \(H_t\) yields execution records \(\mathcal{E}_t\), from which the optimizer produces the next harness:

$$
\theta_{t+1} \sim \mathcal{O}\left(\theta_t, \mathcal{E}_t, D_{\text{dev}}\right)
$$

The dev set \(D_{\text{dev}}\) is used during optimization to select candidates and check for regressions and generalization; the test set \(D_{\text{test}}\) is held out for the final evaluation. The curriculum policy selects tasks based on everything known before round \(t\), written \(\mathcal{I}_{<t}\) (the current harness plus the history of executions and updates):

$$
X_t \sim \pi\left(\cdot \mid \mathcal{I}_{<t}\right), \quad X_t \subseteq D_{\text{train}}
$$

The goal: with every curriculum sharing the same rollout budget, find the policy whose final harness, chosen on the dev set, has the highest expected performance over the whole task distribution (the population, statistically). The paper explicitly fixes \(\mathcal{O}\) and its candidate-evaluation procedure and studies only \(\pi\). Put simply, \(X_t\) decides which evidence gets collected, and \(\mathcal{O}\) decides how it is used.

On the map of related work, AHO splits roughly into search-based methods (evolutionary or Bayesian search over harness implementations) and learning-based ones (treat the harness state as the thing being learned and update it repeatedly on training mini-batches, like training a model without touching its weights). GEPA sits between the two, combining reflective updates on mini-batches with evolutionary Pareto search on the dev set. This paper targets **offline, learning-based** AHO. Recent work such as Task-CoEvolve and HarnessLens also selects tasks, but they choose the tasks used to validate candidate harnesses **after** a patch exists (evaluation-side); ActiveSaddler chooses the **training-side** tasks that produce the evidence for a patch. The two are complementary. [HARNESS²](../../paper-intro/harness2/), covered earlier on this site, takes yet another route: recursive harness edits at test time in an open world, with no reference answers.

### Two kinds of waste under a limited budget

Existing AHO methods (AutoSaddler, Meta-Harness, GEPA) almost all improve \(\mathcal{O}\) and fix the order of training tasks before optimization starts. But the harness changes every round, and the value of each task changes with it, so a fixed schedule leaks budget in two places:

1. **It moves on before a fix lands, and keeps spending on tasks already fixed.** Many harness defects cannot be patched in one go and need a second attempt; conversely, tasks that are already fixed need little further effort. A fixed schedule reacts to neither, so it may drop unresolved failures too early or spend rollouts on tasks with little value left. The paper's number: under fixed-order AutoSaddler, only 21.7% of the tasks that failed during training on GAIA2 pass under the final harness, a ratio the paper calls the failure-to-success conversion rate.
2. **It misses the switch between repairing and discovering.** While several clear, fixable weaknesses are on the table, revisiting known failures (exploitation) pays best; once most are resolved or repeated attempts stall, it is time to run unseen tasks to find new weaknesses (exploration). A schedule written in advance cannot track that balance.

Both kinds of waste get expensive when the rollout budget is tight, because every optimization step has to count.

### Why classic automated curriculum learning does not transfer directly

**Automated curriculum learning** (ACL) in deep learning and RL has done something similar for years; Graves et al. (2017) and Matiisen et al. (2017), for example, pick tasks dynamically with non-stationary bandits. Moving that straight into harness optimization runs into two basic differences:

- **The optimization targets are implicit and many-to-many.** In the classic setup, a task category is a fixed target. In harness optimization, a training task does not tell you which weakness it exposes until you run it; as the harness evolves, the same task may fail for entirely different reasons at different stages; and one underlying defect (for example, aggregating numbers across apps before enumerating every source) can show up in several tasks at once.
- **There is no numeric progress signal to read off.** Classic ACL estimates a task's value from learner-side signals such as loss reduction, competence progress or TD error. LLM agent runs are highly stochastic: when a task passes on a re-run, was the weakness actually fixed, did the run just get lucky, or was no patch applied at all? When a patch fixes the mini-batch but is rolled back for hurting \(D_{\text{dev}}\), is the weakness fixed? None of this can be read from a single number; it has to be inferred from the current harness, past patches and validation records together.

ActiveSaddler answers each point in turn: arms grow out of observed failures, and the value of each arm is re-estimated by an LLM that weighs the evidence.

## The Big Picture: a Curriculum Wrapped Around the Optimizer

### Division of labor with AutoSaddler

Before ActiveSaddler, separate it from its predecessor AutoSaddler. AutoSaddler (published August 2026, with a largely overlapping author list) is the underlying harness optimizer \(\mathcal{O}\): it diagnoses failures, generates candidate patches, validates them on the mini-batch and on \(D_{\text{dev}}\), reflects and updates an internal evolution graph called **EvoDAG**, and finally composes the next harness \(H_{t+1}\) from EvoDAG. Judging by the name, EvoDAG is a directed acyclic graph of candidate harnesses over generations, but what it stores and how nodes merge or branch is not defined in this paper; that belongs to the earlier work.

ActiveSaddler leaves that repair engine untouched and replaces only the outermost curriculum policy \(\pi\). On top of AutoSaddler it adds three curriculum components, the **Failure-Pattern Extractor**, the **Arm Prioritizer** and the **Exploration Controller**, all implemented with the GitHub Copilot SDK and sharing a **Pattern Registry** that records every failure-pattern arm. Because only the outer layer changes, the curriculum can plug into other offline optimizers too; the paper tests it on GEPA (see "Does it work with a different optimizer?").

### Six steps per round

At the start of each round \(t\) the system holds four pieces of state: the current harness \(H_t\), the accumulated optimization history \(\mathcal{I}_{<t}\), the set of failure-pattern arms discovered so far \(\mathcal{A}_t\), and the pool of training tasks not yet run, \(U_t\). Each round goes through six steps:

1. The **Exploration Controller** decides whether this round explores unseen tasks (DRAW) or repairs a known arm (PULL).
2. On DRAW, sample tasks from \(U_t\) without replacement to form the batch \(X_t\), and remove them from \(U_t\).
3. On PULL, the **Arm Prioritizer** reads \(H_t\) and \(\mathcal{I}_{<t}\), scores every arm in \(\mathcal{A}_t\), samples a target arm \(a_t\) with a softmax, and draws the batch \(X_t\) from that arm's supporting tasks.
4. Run \(X_t\) with \(H_t\) and pass the records \(\mathcal{E}_t\) to the fixed optimizer \(\mathcal{O}\), which produces \(H_{t+1}\) and a failure record \(\mathcal{F}_t\).
5. The **Failure-Pattern Extractor** abstracts and normalizes \(\mathcal{F}_t\) into the registry, giving \(\mathcal{A}_{t+1}\).
6. Carry the new \((H_{t+1}, \mathcal{I}_{<t+1}, \mathcal{A}_{t+1}, U_{t+1})\) into the next round.

The loop runs until the rollout budget is spent, and the final harness is chosen on \(D_{\text{dev}}\). Every method runs at most 3 tasks per round (as in AutoSaddler).

{{< diagram desktop="diagrams/en/diagram-01-desktop.svg" mobile="diagrams/en/diagram-01-mobile.svg" caption="Figure 1 | ActiveSaddler's per-round loop: the harness optimizer itself is unchanged; the Exploration Controller, Arm Prioritizer and Failure-Pattern Extractor form a dynamic task-selection loop around it. (Concept diagram redrawn from Figure 2 and Algorithms 1–2 of the paper; arm scores are the illustrative values from the paper's Figure 2.)" >}}

Two things to take from the diagram. First, the DRAW and PULL paths merge into the same batch of at most 3 tasks, handled by the same optimizer; the only difference is where the tasks come from. Second, step 5 is where the curriculum grows: every round's failures become arms, so the prioritizer has more targets to choose from next round.

{{< fold "Easy-to-miss loop details (read before implementing)" "info" >}}
The algorithms in the appendix add a few boundary rules:

- **Not every round is an LLM decision.** With no arms but unseen tasks left (\(\mathcal{A}_t = \emptyset\) and \(U_t \neq \emptyset\)), DRAW is forced; with no unseen tasks but arms left (\(U_t = \emptyset\) and \(\mathcal{A}_t \neq \emptyset\)), PULL is forced; when both are empty, the loop ends. The arm set is always empty in round 1, so round 1 is always a DRAW that seeds the pool.
- **Not every candidate goes to \(D_{\text{dev}}\).** In AutoSaddler, a candidate harness is evaluated on \(D_{\text{dev}}\) only if it beats \(H_t\) on the batch \(X_t\); if a round has no failures, the harness stays as it is and the failure record is empty.
- **The failure record covers both sides of a patch.** \(\mathcal{F}_t\) holds failures diagnosed before patching, plus those still failing or newly failing (regressed) when the patched harness is evaluated.
- **What the budget counts.** Every task-level execution during optimization, including the runs the optimizer uses to evaluate candidate harnesses, comes out of the same rollout budget.
{{< /fold >}}

## Component 1: Failure-Pattern Arms and Two-Stage Extraction

### How fine should an arm be: category, single task, or failure pattern?

A quick bandit refresher. In a bandit problem each "arm" is an option you can choose repeatedly, and you only learn its reward by pulling it; "non-stationary" means each arm's reward distribution drifts over time. Here, pulling an arm means picking a batch of tasks to run, and the reward is how many harness weaknesses that batch helps fix. The harness keeps changing, so the reward does too.

So the first question in treating task selection as a bandit is what an arm stands for. The two obvious choices are **task categories** (category arms) and **single tasks** (scenario arms). The appendix uses two case studies to show that these predefined granularities each fail in one direction.

**Category arms are too coarse: different weaknesses blur into one state.** The GAIA2 task tnxtee (email friends to confirm party attendance, and tell anyone who replies positively when it starts) sits, in the category-arm variant, under a broad category-time arm with 10 other tasks. After the first time-related tasks that were sampled passed, the arm's severity (one of the 0-to-1 scores the prioritizer assigns, meaning how active the weakness still is under the current harness; details in "Component 2: the Arm Prioritizer") dropped from 0.62 to 0.12, and its median rank among the 5 category arms was only fourth. The arm was selected 3 times, yet tnxtee itself was never drawn. Successes on other time tasks pulled the whole category's estimated value down before the weakness that still existed was ever observed, so the optimizer never got the chance to fix it.

**Scenario arms are too fine: one weakness is scattered across isolated arms.** The scenario-arm variant keeps 75 separate arms on GAIA2, more than twice the peak number of failure-pattern arms (35), so each task gets far fewer revisits under the same budget. Worse, a scenario arm only stands for "one runnable task"; it records nothing about which weakness or which fix in the current harness that task relates to. In this variant, case 4bytkx (bulk-cancel and replace calendar events) was actually fixed at iteration 31, but the fix was lost in later accumulated harness updates. Once it was gone, 4bytkx was not re-run for more than 10 rounds; with no fresh evidence, the prioritizer concluded "This arm was recently fixed", its severity fell from 0.80 to 0.15 and its rank from 6th to 52nd, and it was never selected again before optimization ended.

**Failure-pattern arms sit at the symptom level.** One failure pattern can pool evidence across tasks. GAIA2's P8 ("sources not fully enumerated before cross-app aggregation, producing a wrong numeric answer") and TB2's P13 ("an oversized inline configuration payload exceeds the exec argument-length limit before the task loop starts") each span 4 tasks, and a complex task can hang under several patterns at once. Over a full run, GAIA2 grows 35 failure-pattern arms and TB2 grows 15; the full lists are in the paper's Table 9 and Table 10. This granularity is fine enough to isolate concrete repair opportunities and compact enough that every arm's state stays trackable.

The gap between the three can be measured with the **failure hit rate**: the fraction of optimization rounds whose sampled mini-batch contains at least one task that is currently unresolved. "Unresolved" means the task's most recent run failed, or the fix that made it pass is no longer in the current harness.

{{< image src="fig8-failure-hit-rate.png" alt="Bar chart of failure hit rate by arm definition: on GAIA2, failure-pattern arms 52.9%, category arms 36.4%, scenario arms 17.6%; on TB2, failure-pattern arms 60.4%, category arms 30.5%, scenario arms 36.6%." caption="Figure 2 | Failure hit rate by arm definition, at budgets of 1,400 rollouts for GAIA2 and 490 for TB2. (Paper Figure 8)" >}}

Failure-pattern arms lead clearly on both benchmarks: 16.5 and 35.3 pp above category and scenario arms on GAIA2, and 29.9 and 23.8 pp on TB2. The runner-up flips between benchmarks (category arms on GAIA2, scenario arms on TB2), which matches the case studies: too coarse and too fine both break. The paper does not explain the flip; our guess is that it has to do with how each task pool is structured. Because failure-pattern arms grow directly from observed failures, every PULL goes after a weakness the harness has already shown; category arms blend many tasks under one label, and scenario arms spread optimization across the whole training set.

### The same arm can be repaired again: tnxtee and 4bytkx under ActiveSaddler

Another benefit of failure-pattern arms is that a patch that misses can be retargeted later. Both cases above were fixed under the full ActiveSaddler, and they happen to show two different kinds of second attempt.

The tnxtee task: email two friends to confirm whether they are coming to a party, and if either replies positively within 4 minutes, immediately reply that the party starts at 10 PM. The agent completed the flow, but its reply left out the required closing and the user's real-name signature (the reference reply ends with "Best, Rohan Kumar"). That failure created arm P3: "affirmative event-start email reply content is not canonicalized to the required acknowledgement structure".

{{< image src="fig6-case-tnxtee.png" alt="tnxtee case study: the three golden steps of the task, the expected email beside the agent's email, which lacks the user's name signature; the first patch at iteration 3 adds an executor hook that detects such replies and appends the closing and signature, but its rule only accepts single-line drafts and the model writes a multiline reply, so the hook never fires and the task still fails; the second patch at iteration 5 recognizes multiline affirmative replies and rewrites them in the canonical format, and the task passes." caption="Figure 3 | The tnxtee case: a failure-pattern arm lets an unsuccessful repair be retargeted and refined in a later round. (Paper Figure 6)" >}}

The two columns are the two attempts. The first fix, at iteration 3, adds an executor hook that detects this kind of reply and appends the closing and signature, but the hook only triggers on single-line drafts. The model writes multiline replies, so the hook never fires and the task still fails. Because the weakness is still in the pool as an arm, it is targeted again at iteration 5: the second fix widens the trigger to multiline affirmative replies and rewrites the content into the canonical format, and the task passes. The direction was right and a detail was off; a near miss like this is exactly what you want to revisit right away.

4bytkx is a different case: the direction was right, but the hook was inserted too late.

{{< image src="fig7-case-4bytkx.png" alt="4bytkx case study: the task asks to cancel events tagged Social or Personal, create a same-time replacement only on dates where exactly one event was cancelled, and ask the user about dates with several cancellations; the agent created 8 replacement events; the patch at iteration 24 adds a hook before the clarification message is sent, but the wrong replacements were already registered when the calendar was built, so the hook runs too late and the task still fails; at iteration 25 the intervention moves to the calendar pre-registration stage, only the 3 correct events remain, and the task passes." caption="Figure 4 | The 4bytkx case: retargeting the same failure-pattern arm corrects an executor hook that was first inserted too late. (Paper Figure 7)" >}}

The task is to cancel every event tagged Social or Personal, create replacements only on dates where exactly one event was cancelled, and ask the user first about dates with several cancellations. The agent created replacements for all 8 cancelled events, ambiguous dates included. That failure created P17: "bulk event replacement does not separate ambiguous from unambiguous dates". The fix at iteration 24 adds a hook before the clarification message goes out, but the wrong replacements were registered back when the calendar was built, so the hook comes too late. At iteration 25 the intervention moves to the calendar's pre-registration stage, blocking invalid replacements and keeping the 3 correct ones, and the task passes.

Put these next to the scenario-arm variant that lost the 4bytkx fix, and the point is clear: failure-pattern arms make an observed harness weakness an explicit optimization target, so a repair that fails, or a fix that is later lost, stays in the pool waiting to be retargeted.

### Two-stage extraction: blind first, normalize second

Arms grow out of failure records through the Failure-Pattern Extractor. Each round it receives the failure record \(\mathcal{F}_t\) and the diagnostic evidence \(\delta_t(e)\) for each failure \(e\), and it is forced to work in two stages.

The obvious approach is to hand the LLM the existing arm list and ask which category a new failure belongs to. The trouble is **anchoring bias**: shown a ready-made taxonomy, an LLM tends to squeeze new problems into old categories. So ActiveSaddler splits the process:

1. **Stage 1: blind symptom extraction (symptom-extract).** Read the diagnosis and reflection reports task by task and extract one candidate symptom per failure independently, written \(c_t(e) = g_{\text{ext}}(e, \delta_t(e))\). In this stage the agent is **not allowed to look at the existing arm list**. Each failure is written to `symptom_candidates.md` as a pair: an abstract candidate-symptom label plus concrete root-cause evidence. The paper does not list the file's exact fields; given the parameters the next stage's `pattern tag` command needs, it presumably also records the task ID and the trace paths before and after the patch.
2. **Stage 2: three-way normalization (symptom-normalize) and tagging.** Only after every candidate has been extracted blind does the agent call `pattern list` to compare against existing arms, making one of three calls per candidate: (a) **Same**, matching root cause and behavior, linked to an existing arm; (b) **Composition**, a combination of several existing atomic arms, tagged with all their IDs; (c) **New**, a new failure type, registered with `pattern register`. Finally `pattern tag` writes (harness version, trace, task) and the root cause into the registry.

In symbols:

$$
\mathcal{A}_{t+1} = g_{\text{norm}}\left(\mathcal{A}_t, \{c_t(e)\}_{e \in \mathcal{F}_t}\right)
$$

where \(g_{\text{norm}}\) performs the three-way call above. Each arm \(a\) keeps a pattern description, a set of supporting tasks \(S_{t+1}(a) \subseteq D_{\text{train}}\), and the harness, execution and diagnostic evidence from when the pattern was observed; when the arm is selected, its supporting tasks are the candidate pool for the next batch.

Keeping root-cause evidence during blind extraction has a second purpose: errors with similar surface symptoms but different root causes can be told apart and are not over-merged. The prompt also requires patterns to be **atomic** (one patch should be able to fix one pattern) without being split too finely.

### The pattern CLI: query on demand, permissions by role

The longer optimization runs, the bigger the registry gets (35 arms on GAIA2 by the end). Instead of serializing the whole registry into the prompt, which would blow up the context and scatter the model's attention, ActiveSaddler wraps it in a dedicated pattern CLI the agent queries on demand. This is progressive disclosure: a lightweight overview first, then a deep dive into a single arm when needed.

| Type | Command | Purpose |
| --- | --- | --- |
| Read | `pattern list` | Arm overview: scores, observation history, task count, last observation, labels |
| Read | `pattern show <id>` | Details of one arm |
| Read | `pattern score [-top-k <n>]` | Arms ranked by score |
| Read | `pattern scenarios -pattern-id <id>` | Tasks tagged to an arm, and patterns that co-occur with it |
| Read | `pattern history [-pattern-id <ids>] [-last-k <K>]` | Patch attempts, skipped-all-passed, failed attempts, diagnoses, patch intent, dev-set impact, per-task reflections |
| Write | `pattern register -label` | Register a new arm (extraction session) |
| Write | `pattern tag -pattern-id <ids> -harness <idx> -trace <dir> -scenario <sid> [-root-cause]` | Bind a task and root cause to arms (extraction session) |
| Write | `pattern rate -pattern-id -severity -fixability -breadth -side-effect [-rationale]` | Score an arm, once per arm; unscored arms default to lowest priority (scoring session) |
| Write | `pattern decide -action pull\|draw [-rationale]` | Make the PULL or DRAW decision, exactly once per round (exploration session) |

*Table 1 | The pattern CLI, split into read-only queries and session-specific writes. (Paper Table 2)*

Each write command is marked with the session allowed to use it; that is the permission-isolation design. The outer loop installs a **capability manifest** in the CLI for whichever session type the sampling strategy calls for, and any command outside the manifest is refused. The paper does not list each session's manifest, but the prompt explicitly tells the exploration session "do not call `pattern rate`"; from the purpose column in Table 1, the exploration controller presumably cannot reach `pattern register` either.

## Component 2: the Arm Prioritizer

### Why not just check whether it passed last round?

Once the controller chooses PULL, the prioritizer decides which known arm gets the investment. The cheap approach is to track the residual failure rate: if an arm's tasks passed last round, lower its priority. The stochasticity described above breaks that:

- An arm's tasks pass on a re-run, but no patch ever targeted it. That is luck; the weakness is still there.
- A patch fixes the mini-batch but is rolled back for hurting \(D_{\text{dev}}\). The task looks repaired, but the harness does not contain the fix.

Going by numbers alone, both cases are misread as "no further repair needed". So ActiveSaddler has an LLM read the full evidence and judge for itself.

### Four-axis scoring and softmax sampling

The prioritizer is a read-only analysis session. It uses `evo-dag show` and `git diff` to understand what changed in the latest harness \(H_t\), pulls each arm's history with `pattern history` and `pattern show`, and runs `evo-dag show scenario <sid>` on each arm's supporting tasks. Then it scores every arm in the pool on four axes in \([0, 1]\):

- **Severity** (\(s\)): is this failure pattern still active under the current harness?
- **Fixability** (\(f\)): does it look fixable through a harness intervention?
- **Breadth** (\(b\)): how widely might a fix pay off?
- **Side-effect risk** (\(e\)): how likely the intervention is to cause regressions; higher is worse.

The four are averaged with equal weight (risk inverted) into the arm's **learning-progress score** \(\phi_t(a)\):

$$
\phi_t(a) = \frac{s + f + b + (1 - e)}{4}
$$

The ideal target would be how much selecting this arm improves the harness's expected performance over the whole task distribution, but that is not observable during optimization, so the LLM's estimate \(\phi_t(a)\) stands in for it: a higher score means a larger expected benefit from investing the next optimization step in this arm. The prioritizer does not then pick the top arm greedily; it samples with a softmax at temperature \(\tau_{sel} = 0.15\):

$$
q_t(a) = \frac{\exp\left(\phi_t(a)/\tau_{sel}\right)}{\sum_{a' \in \mathcal{A}_t} \exp\left(\phi_t(a')/\tau_{sel}\right)}, \quad a_t \sim \text{Categorical}(q_t)
$$

The batch \(X_t\) is then drawn from the selected arm's supporting tasks \(S_t(a_t)\). A lower temperature concentrates sampling on high-scoring arms; as long as \(\tau_{sel}\) is above zero, low-scoring arms always keep some chance. Note also that arm scores are **recomputed only in PULL rounds**; DRAW rounds skip the prioritizer entirely and save the scoring cost.

To get a feel for how concentrated this temperature is, work one simplified example (the axis values here are purely illustrative; the paper does not publish per-axis scores for any arm). Suppose the pool has two arms. Arm X is still active, easy to fix, broad and low-risk: \(s = 0.8\), \(f = 0.8\), \(b = 0.8\), \(e = 0.2\). Arm Y was just fixed and is mostly quiet: \(s = 0.1\), \(f = 0.3\), \(b = 0.4\), \(e = 0.4\).

$$
\begin{aligned}
\phi_X &= \frac{0.8 + 0.8 + 0.8 + (1 - 0.2)}{4} = 0.80, \qquad \phi_Y = \frac{0.1 + 0.3 + 0.4 + (1 - 0.4)}{4} = 0.35 \\
\frac{q_X}{q_Y} &= \exp\left(\frac{0.80 - 0.35}{0.15}\right) = e^{3} \approx 20.1 \;\Rightarrow\; q_X \approx 95.3\%, \; q_Y \approx 4.7\%
\end{aligned}
$$

A score gap of 0.45 at \(\tau_{sel} = 0.15\) becomes a probability ratio of about 20. Most of the budget goes to arm X, but arm Y keeps almost a 5% chance of being pulled back for a check. That is what the paper means by "focused but non-greedy". The simulator below lets you set the four axes and the temperature yourself and watch the probability move:

{{< widget name="arm-priority-sampler" title="Arm prioritizer: four-axis scores × softmax temperature" hint="Drag any arm's axis scores or the temperature, then press Sample 34 pulls" >}}

A few things worth trying: push the temperature to 1.0 and the four arms come out nearly level, so the prioritizer is barely prioritizing; switch to greedy and the just-fixed arm is never rechecked, so a fix that a later patch breaks goes unseen. Raise the just-fixed arm's severity (as if it failed again) and its probability climbs right back, which is exactly the P8 behavior below.

### Key rules in the scoring prompt

A few rules in the scoring prompt directly shape the prioritizer's behavior:

- **Never force an already-passing arm to 0.** This keeps the softmax's low-probability tail, so fixed arms are occasionally drawn again to check whether a later patch broke them.
- **Unscored arms count as low priority (0.0).**
- **A rolled-back fix does not count as fixed.** If an earlier patch fixed the task but was rejected for lowering the dev score, the progress score may stay high; the score should be low only when the task is genuinely resolved, or cannot be fixed without hurting the dev set.
- The prompt also provides an "Activity" field, an EMA (exponential moving average) of raw observations, starting at 1.00 for new arms. The paper stresses that this is only a mechanical severity reference, not \(\phi\) itself.

{{< admonition type="warning" title="A mismatch in the paper: the minimum-probability floor" >}}
The scoring prompt says the sampler has a "minimum-probability floor" that revisits low-scoring arms, but neither the softmax formula in the main text nor the algorithm has any floor. Going by the formula, a low-scoring arm's chance comes entirely from the softmax tail. Anyone reproducing the method has to decide whether to add one.
{{< /admonition >}}

### Two contrasting cases: P3 drops once fixed, P8 stays until fixed

To show what LLM scoring adds over a plain pass rate, the paper contrasts two GAIA2 arms. P3 is the tnxtee arm from earlier (affirmative reply not canonicalized), and its trajectory is simple:

{{< image src="fig9-p3-resolved.png" alt="Priority trajectory of arm P3: optimization iteration on the x-axis, the arm's priority φ as a line, dev accuracy and best-so-far dev accuracy shaded behind it; the first pull at iteration 5 produces an accepted patch and the priority drops sharply; a later pull finds all supporting tasks passing, produces no patch, and the priority stays low." caption="Figure 5 | A resolved weakness: arm P3 on GAIA2. (Paper Figure 9)" >}}

The first pull, at iteration 5, produces an accepted patch and the priority drops at once. A later recheck finds every supporting task passing and needs no new patch, which adds evidence that it really is fixed, so the priority stays low and the budget moves to other weaknesses.

P8 (sources not fully enumerated before cross-app aggregation) takes the opposite path:

{{< image src="fig10-p8-recurring.png" alt="Priority trajectory of arm P8: in the first three pulls the supporting tasks pass on re-run and no patch is produced, yet the priority stays high; cross markers show when new tasks joined the pattern; a later pull produces an accepted patch and the best dev accuracy rises." caption="Figure 6 | A recurring weakness: arm P8 on GAIA2; cross markers are tasks newly associated with the pattern. (Paper Figure 10)" >}}

In P8's first three pulls the related tasks happened to pass on re-run, so no patch was produced. But the prioritizer understood that this temporary success was weak evidence: agent runs are stochastic, and no patch had ever addressed this failure pattern directly. So it kept P8's priority fairly high. Then the same pattern showed up in more tasks (the crosses in the figure), proving the weakness was not limited to the first few. P8 was eventually selected again, and the resulting patch was accepted, lifting the best dev accuracy from 61.5% to 63.1%.

In one line: weaknesses that are genuinely fixed get down-weighted, and recurring ones keep or regain priority as new evidence arrives.

### Zooming out to the whole pool: how probability flows

Beyond the two cases, the paper checks this evidence-driven reallocation globally. The next figure plots the PULL probability across arms for an entire GAIA2 run, and also answers the question of whether the scoring actually ends up fixing broken tasks:

{{< image src="fig3-adaptive-arm-scoring.png" alt="Two panels: (a) a stacked area chart of PULL probability mass across failure-pattern arms during GAIA2 optimization, with probability flowing among P5, P2, P4, P8, P10, P12, P15, P24, P23, P26 and others rather than settling on a few arms; (b) a bar chart of failure-to-success conversion rate comparing ActiveSaddler, the variant without the arm prioritizer, and AutoSaddler on GAIA2 and TB2." caption="Figure 7 | Effect of adaptive arm scoring: (a) evolution of PULL probability mass on GAIA2; (b) share of failures observed in training that are converted to successes. (Paper Figure 3)" >}}

The left panel's point is that probability mass keeps moving instead of sticking to a few arms: the curriculum really is reallocating budget as the harness and the evidence change. The right panel measures the share of tasks that failed during training and pass under the final optimized harness:

| Method | GAIA2 | TB2 |
| --- | --- | --- |
| ActiveSaddler | 50.0% | 75.0% |
| Without the arm prioritizer | 30.0% | 36.4% |
| AutoSaddler (fixed order) | 21.7% | 33.3% |

ActiveSaddler converts half (GAIA2) to three quarters (TB2) of the failures it saw; a fixed order manages a fifth to a third. The variant without the prioritizer lands in between: failure-pattern arms sampled uniformly already beat a fixed order, but the scoring is what opens the gap.

The appendix statistics make the flow concrete. On GAIA2 the number of arms grows from 6 to 35, and scores are recomputed only in arm-selection rounds; the paper counts 34 selections up to iteration 51 (the paper says "between iterations 1 and 51"; since iteration 1 is the seeding round, read the start as the beginning of the run). At iteration 51 the 35 arms split into two groups: 24 arms whose supporting tasks were all re-evaluated after being tagged to the arm and whose latest runs all succeeded ("resolved"), and 11 arms with at least one supporting task that has not succeeded since ("unresolved"). Their sampling probabilities:

| Arm group | Arms | Uniform share | Actual sampling probability | Actual ÷ uniform |
| --- | --- | --- | --- | --- |
| Resolved | 24 (68.6%) | 68.6% | 26.2% | 0.38× |
| Unresolved | 11 (31.4%) | 31.4% | 73.8% | 2.35× |

Resolved arms make up more than two thirds of the pool but receive only about a quarter of the probability: the budget really does concentrate on weaknesses not yet fixed. There is evidence in the other direction too. When existing arms P8 and P10 were observed again on new tasks and their support sets grew, P8's sampling probability rose by 4.8 pp on average and P10's by 9.4 pp.

One last question: how spread out is the softmax sampling?

{{< image src="fig12-pull-probability-heatmap.png" alt="Heat map with the 35 failure-pattern arms as rows ordered by creation time and the 34 arm-selection iterations as columns; cell shade is the sampling probability, orange markers are the arm actually drawn in that round, and gray cells mean the arm had not yet entered the pool, forming a staircase from top left to bottom right." caption="Figure 8 | Sampling probability and actual draws for every failure-pattern arm at each selection. (Paper Figure 12)" >}}

The 34 PULLs drew 19 of the 35 arms. The median priority rank of the drawn arm was third, 62% of PULLs landed in the top three, and the furthest draw was rank 20. The gray staircase is a reminder that every ranking is relative to the weaknesses known at the time, not a target list fixed in advance.

## Component 3: the Exploration Controller and Regression Rediscovery

### Repair a known weakness, or look for a new one?

The topmost decision each round is PULL or DRAW. The Exploration Controller is also a read-only session. It takes the current harness \(H_t\), the arm set \(\mathcal{A}_t\), the unseen pool \(U_t\) and the history \(\mathcal{I}_{<t}\), and outputs a binary decision:

$$
d_t = g_{\text{explore}}\left(H_t, \mathcal{A}_t, U_t, \mathcal{I}_{<t}\right) \in \{\text{unseen}, \text{arm}\}
$$

It inspects `git diff`, `pattern history` and the key arms, and weighs two questions: (1) are there clearly worthwhile, unresolved known patterns left to repair? (2) is the current picture of the failure surface good enough? Then it commits with `pattern decide`. The prompt deliberately gives no formula: "there is no fixed formula or threshold"; do not decide mechanically from arm count, unseen count, Activity or any single statistic. It also warns: "do not over-explore late when strong repairs are available, and do not over-exploit early while the failure surface is still unmapped".

The paper shows how it changes pace with a real GAIA2 trajectory:

{{< image src="fig4-adaptive-exploration.png" alt="GAIA2 optimization trajectory: a line for best-so-far dev accuracy, the number of discovered failure patterns rising below it, and markers distinguishing the seeding round, DRAW and PULL; four representative decisions are annotated with excerpts of their rationale: DRAW at iteration 2, PULL at iteration 7, DRAW at iteration 24 and PULL at iteration 30." caption="Figure 9 | Adaptive decisions of the Exploration Controller during GAIA2 optimization. (Paper Figure 4)" >}}

The four annotated decisions are four moments where the two questions take turns in charge:

| Iteration | Decision | State | Rationale | Best dev accuracy |
| --- | --- | --- | --- | --- |
| 2 | DRAW | 2 arms, 72 unseen tasks | Both arms come from the same task; the failure surface is barely mapped, so exploration is worth the most | 55.4% → 56.9% |
| 7 | PULL | 8 arms, 60 unseen | Several severe, apparently fixable, broad weaknesses have piled up; another DRAW would only delay well-diagnosed fixes | 56.9% → 58.5% |
| 24 | DRAW | 16 arms, 45 unseen | Earlier validated executor fixes cover most arms already pulled; the arm pool is nearly exhausted, so look for new tasks | 58.5% → 61.5% |
| 30 | PULL | 24 arms, 33 unseen | A new, severe arm with complete traces just appeared; most old arms are resolved, and a severe timeout arm without traces is hard to diagnose | 61.5% → 63.1% |

The global statistics match this rhythm. On GAIA2 the DRAW share is 44% in the first half (few arms) and falls to 20% in the second half (larger pool) on its own. The paper also compares the average number of unresolved arms in the pool at PULL decisions versus DRAW decisions:

| Method | Benchmark | Unresolved arms at PULL | Unresolved arms at DRAW | Ratio |
| --- | --- | --- | --- | --- |
| ActiveSaddler | GAIA2 | 1.62 | 0.81 | 2.0× |
| ActiveSaddler | TB2 | 0.76 | 0.11 | 6.9× |
| Fixed: explore every 5 rounds | GAIA2 | 0.21 | 0.25 | 0.8× |
| Fixed: explore every 5 rounds | TB2 | 1.14 | 0.86 | 1.3× |

The fixed schedule's ratio is close to 1, meaning its PULLs and DRAWs have almost nothing to do with how many weaknesses remain; ActiveSaddler leans toward repair when weaknesses are plentiful and toward exploration when they are scarce.

### Regression rediscovery: look back at tasks that never failed

One more gap remains: tasks that passed on their first run and never grew an arm. They sit under no arm, so PULL can never reach them; DRAW samples the unseen pool without replacement, so once run they are gone from it. If a later patch breaks them, the system cannot see it.

ActiveSaddler's answer is **regression rediscovery**. The rule lives in the Exploration Controller and only changes which tasks are eligible for the DRAW branch; it adds no new curriculum action. Once every offline training task has been explored (\(U_t = \emptyset\)) and every existing arm has since been revisited at least once, the tasks that "passed before but never grew an arm" become eligible for exploration again, much like running another epoch over seen data in classic offline training. If one of them now fails, it goes to the extractor as usual. Regressions get found without re-running every past success after each patch. The paper positions the mechanism as a complement to the optimizer's own regression and generalization checks, not a replacement.

Put this next to the prioritizer's "never zero out a fixed arm" rule and you get two complementary spot-check paths: tasks that failed and were later fixed are rechecked at low frequency through the softmax tail in the arm pool; tasks that never failed are re-sampled at the DRAW stage through regression rediscovery. The diagram below brings the two-stage extraction and these two paths together:

{{< diagram desktop="diagrams/en/diagram-02-desktop.svg" mobile="diagrams/en/diagram-02-mobile.svg" caption="Figure 10 | Anchoring-resistant two-stage failure-pattern extraction, and two backup spot-check paths for silent regressions. (Concept diagram redrawn from Section 4, Algorithm 1 and Figure 14 of the paper; the two paths are our synthesis.)" >}}

Both paths are probabilistic. The softmax tail does not guarantee that every fixed arm gets drawn again, and regression rediscovery only kicks in after every task has been explored and every arm revisited. They raise the odds of catching silent regressions; the paper does not claim full coverage.

### Try it: one budget, three selection policies

Tables alone do not make it obvious where a curriculum saves money. The simulator below builds a toy task pool: a set of training tasks hides a number of weaknesses, a task fails only when one of its weaknesses triggers (so lucky passes happen), a first patch does not always land, and a patch occasionally breaks an earlier fix. All three policies share the same repair engine and differ only in task selection:

{{< widget name="rollout-budget-sim" title="Rollout-budget simulator: fixed order vs uniform arms vs adaptive curriculum" hint="Adjust budget, patch success, lucky-pass and regression rates, and compare the three curves" >}}

The numbers here are not measurements from the paper; the simulator shows the shape of the mechanisms. Things to watch: when patches almost always land the first time (push the rate to 90%), the three curves nearly overlap and task selection hardly matters; when patches often need a second attempt, the adaptive curriculum pulls ahead, because an arm stays open until a patch for it is actually accepted, so it goes back for weaknesses that are not fixed yet, while the fixed order only meets the same task again next epoch. With a generous budget the three slowly converge too: the curriculum pays off mainly when the budget is tight. Raise the regression rate and all three slow down, which is where regression rediscovery and the softmax tail's spot checks earn their keep.

## Experimental Setup: Two Very Different Benchmarks

The experiments use two very different benchmarks:

- **GAIA2**: general assistant ability in a simulated phone environment, spanning 10 user environments (called Universes); the base harness is its default ReAct-style agent.
- **Terminal-Bench 2.0 (TB2)**: 89 real command-line tasks across system administration, machine learning and security; the base harness is Terminus 2.

The splits follow AutoSaddler, using disjoint task groups for train, dev and test to measure how well the harness generalizes:

| Benchmark | Split by | Train | Dev | Test | Rollout budget |
| --- | --- | --- | --- | --- | --- |
| GAIA2 | Universe (user persona) | Universe 29, 75 tasks | Universe 30, 65 tasks | Universes 21, 22, 27: 300 tasks (107, 112, 81) | 1,400 |
| TB2 | Random | 30 tasks | 19 tasks | 40 tasks | 490 |

*Table 2 | Data splits for the two benchmarks. (Paper Table 3; budgets from Appendix A)*

GAIA2's test set comes from Universes never seen during optimization, so it is an out-of-distribution (OOD) evaluation; TB2 has only 89 tasks across heterogeneous domains and no natural grouping axis, so it is split at random. The budget is \(K = 10 \cdot (|D_{\text{train}}| + |D_{\text{dev}}|)\), matching "10 full passes over Meta-Harness's training set" (Meta-Harness merges train and dev into its training set and runs 10 iterations), so GAIA2 gets \(10 \times 140 = 1{,}400\) and TB2 gets \(10 \times 49 = 490\).

Both the task agent and the optimizer use gpt-5.5: the task agent at medium reasoning effort, the optimizer (each Copilot SDK session) at xhigh. Each optimized harness runs three times on the test set, and the mean and standard deviation of Pass@1 are reported.

Baselines fall into three groups:

- **Existing AHO methods**: GEPA, Meta-Harness and AutoSaddler, none with an explicit curriculum. AutoSaddler uses a fixed random shuffle and is the cleanest control, since its optimizer is identical to ActiveSaddler's.
- **Fixed easy-to-hard curricula built by the authors**: run the base harness 5 times on the training set to measure accuracy, then order by category or by task. The cost of those 5 full evaluations counts against both the rollout budget and the cumulative spend.
- **Reference**: Terminus-KIRA, a TB2 harness hand-built by KRAFTON AI and Ludo Robotics.

## Main Results and Ablations: Is Every Component Needed?

### Headline numbers

| Method | GAIA2 test (300 tasks) | TB2 test (40 tasks) |
| --- | --- | --- |
| Base harness (hand-built; GAIA2 default agent, TB2 Terminus 2) | 53.6 ± 1.1 | 64.2 ± 2.9 |
| Terminus-KIRA (hand-built) | — | 69.2 ± 3.8 |
| GEPA | 54.2 ± 2.2 | 65.8 ± 5.2 |
| Meta-Harness | 54.2 ± 1.2 | 66.7 ± 5.2 |
| AutoSaddler (fixed random order) | 55.4 ± 1.2 | 72.5 ± 0.0 |
| AutoSaddler + category-accuracy order | 55.9 ± 1.3 | 70.8 ± 1.4 |
| AutoSaddler + task-accuracy order | 55.7 ± 1.2 | 73.3 ± 1.4 |
| **ActiveSaddler** | **59.8 ± 1.0** | **80.0 ± 2.5** |
| Ablation: category arms | 56.8 ± 0.8 | 69.2 ± 2.9 |
| Ablation: scenario arms | 56.2 ± 0.2 | 73.3 ± 3.8 |
| Ablation: no arm prioritizer | 55.3 ± 2.1 | 72.5 ± 2.5 |
| Ablation: no exploration controller | 55.3 ± 0.9 | 71.7 ± 1.4 |

*Table 3 | Test Pass@1 on GAIA2 and TB2 (%, mean ± std over three test runs). (Paper Table 1)*

Start with the top half. With the same AutoSaddler optimizer, ActiveSaddler beats the fixed random order by 4.4 pp (GAIA2) and 7.5 pp (TB2), and the two easy-to-hard curricula by 3.9 and 4.1 pp on GAIA2 and 9.2 and 6.7 pp on TB2. More telling, the easy-to-hard curricula, which cost 5 full evaluations to build, barely beat a random order (55.9 and 55.7 vs 55.4 on GAIA2; on TB2 the category order's 70.8 actually loses to random's 72.5). That supports the paper's premise directly: once the harness evolves, difficulty measured up front goes stale.

Now the ablations in the bottom half, removing one component at a time:

- **No arm prioritizer** (every arm gets the same score, the rest unchanged, which under the softmax means uniform sampling): −4.5 pp on GAIA2, −7.5 pp on TB2, almost back to AutoSaddler.
- **No exploration controller** (explore every 5 rounds instead): −4.5 pp on GAIA2, −8.3 pp on TB2, also back to fixed-schedule level.
- **Category or scenario arms instead of failure-pattern arms**: −3.0 and −3.6 pp on GAIA2, −10.8 and −6.7 pp on TB2. This group is more mixed: on GAIA2 the category- and scenario-arm variants (56.8, 56.2) still edge out AutoSaddler's 55.4; on TB2 the category-arm variant (69.2) is 3.3 pp below AutoSaddler (72.5).

So the precise reading is: all three components are needed. Dropping the prioritizer or the controller brings you nearly back to a fixed schedule; changing the arm granularity depends on the benchmark and may keep a little gain or end up worse than a fixed schedule.

{{< admonition type="info" title="A discount factor for the TB2 numbers" >}}
TB2's test set has only 40 tasks, so each task is worth 2.5 pp, and GEPA and Meta-Harness have standard deviations as high as 5.2. GAIA2 has 300 tasks on an OOD split, so the conclusions should rest mainly on GAIA2.
{{< /admonition >}}

### Does it hold on a second run?

AHO is noisy, and one good optimization run could be luck. The paper ran a second, independent optimization on GAIA2 and reports each test Universe separately:

| Method | U21 (107) | U22 (112) | U27 (81) | Mean |
| --- | --- | --- | --- | --- |
| Default agent (hand-built) | 54.5 ± 0.5 | 50.0 ± 1.5 | 57.2 ± 1.4 | 53.6 ± 1.1 |
| AutoSaddler (run 1) | 57.0 ± 0.9 | 51.5 ± 2.2 | 58.8 ± 0.7 | 55.4 ± 1.2 |
| AutoSaddler (run 2) | 57.6 ± 1.4 | 53.0 ± 1.0 | 60.1 ± 2.9 | 56.6 ± 1.0 |
| + category-accuracy order (run 1) | 56.1 ± 3.4 | 53.9 ± 1.0 | 58.4 ± 1.9 | 55.9 ± 1.3 |
| + category-accuracy order (run 2) | 57.0 ± 3.4 | 53.6 ± 0.9 | 58.4 ± 0.7 | 56.1 ± 1.0 |
| + task-accuracy order (run 1) | 57.0 ± 1.9 | 53.3 ± 1.0 | 57.2 ± 3.8 | 55.7 ± 1.2 |
| + task-accuracy order (run 2) | 56.1 ± 3.7 | 52.7 ± 2.4 | 60.1 ± 1.9 | 55.9 ± 0.7 |
| ActiveSaddler (run 1) | 60.4 ± 1.4 | 57.7 ± 2.6 | 61.7 ± 1.2 | 59.8 ± 1.0 |
| ActiveSaddler (run 2) | 62.0 ± 4.4 | 60.4 ± 1.9 | 62.6 ± 2.6 | 61.6 ± 2.9 |

*Table 4 | Test results from two independent optimization runs on GAIA2 (%). (Paper Table 4)*

The second ActiveSaddler run averages 61.6%, and both runs beat every fixed-order baseline on every test Universe; the lead over the fixed-order baselines is 3.9 to 4.4 pp in run 1 and 5.0 to 5.7 pp in run 2. This robustness check was done only on GAIA2; TB2 has no second run.

### Can a non-LLM curriculum do the job?

A fair challenge: are two extra LLM sessions per round for scoring and deciding really necessary? Would classic statistics do? The paper tests two non-LLM replacements on GAIA2:

- **EMA scoring** replaces the arm prioritizer, tracking each arm's residual failure rate with an exponential moving average (smoothing \(\eta = 0.1\), following TSCL, the Teacher-Student Curriculum Learning of Matiisen et al. (2017) mentioned earlier; new arms start at 1). The residual failure rate is the share of an arm's tasks still showing the pattern after patching.
- **UCB-AIR controller** replaces the exploration controller with a counting rule from UCB-AIR (Wang et al., 2008, a bandit algorithm for infinitely many arms): explore when \(N_t^{0.6} \ge |\mathcal{A}_t|\), where \(N_t\) is the cumulative number of task executions and the exponent \(\alpha = 0.6\) follows the setting used in HGM (Wang et al., 2025). Intuitively, the more executions so far, the more arms you can afford to maintain; when the arm count falls behind the execution count, go explore. It looks only at counts and never at the current optimization state.

| Method | U21 | U22 | U27 | Mean |
| --- | --- | --- | --- | --- |
| Default agent (hand-built) | 54.5 ± 0.5 | 50.0 ± 1.5 | 57.2 ± 1.4 | 53.6 ± 1.1 |
| AutoSaddler | 57.0 ± 0.9 | 51.5 ± 2.2 | 58.8 ± 0.7 | 55.4 ± 1.2 |
| ActiveSaddler | 60.4 ± 1.4 | 57.7 ± 2.6 | 61.7 ± 1.2 | 59.8 ± 1.0 |
| ActiveSaddler + EMA scoring | 57.9 ± 2.5 | 53.0 ± 3.4 | 60.1 ± 0.7 | 56.7 ± 1.5 |
| ActiveSaddler + UCB-AIR controller | 57.9 ± 3.4 | 50.9 ± 1.5 | 58.8 ± 3.1 | 55.6 ± 1.4 |
| No arm prioritizer | 57.3 ± 1.4 | 51.2 ± 3.1 | 58.4 ± 4.3 | 55.3 ± 2.1 |
| No exploration controller | 56.4 ± 2.2 | 51.5 ± 0.5 | 59.3 ± 3.3 | 55.3 ± 0.9 |

*Table 5 | GAIA2 test results when curriculum components are replaced by non-LLM methods (%). (Paper Table 5)*

EMA scoring is 1.4 pp better than no prioritizer at all but still 3.1 pp behind the full version; UCB-AIR is only 0.3 pp better than "no exploration controller (explore every 5 rounds)" and 4.2 pp behind the full version. The reasonable reading is the same lesson as the P8 case: EMA only sees pass or fail, so it cannot tell a lucky pass with no patch from a real fix; a counting rule sees quantities, not the quality of the arms.

### Does it work with a different optimizer?

The last question is whether ActiveSaddler only helps AutoSaddler. The paper plugs the same curriculum into GEPA:

| Method | U21 | U22 | U27 | Mean |
| --- | --- | --- | --- | --- |
| Default agent (hand-built) | 54.5 ± 0.5 | 50.0 ± 1.5 | 57.2 ± 1.4 | 53.6 ± 1.1 |
| GEPA | 56.4 ± 1.4 | 50.0 ± 2.4 | 57.2 ± 3.6 | 54.2 ± 2.2 |
| GEPA + ActiveSaddler | 58.6 ± 0.5 | 54.2 ± 1.0 | 59.7 ± 0.7 | 57.2 ± 0.4 |

*Table 6 | GAIA2 test results with ActiveSaddler applied to GEPA (%). (Paper Table 6)*

Mean Pass@1 rises from 54.2% to 57.2% (+3.0 pp), every Universe improves, and the standard deviation shrinks from 2.2 to 0.4. That supports training-side dynamic task selection as an axis of improvement independent of the optimizer, though again this was tested only on GAIA2.

## The Cost Ledger: Are Three Extra LLM Sessions Worth It?

### Each patch gets more expensive

ActiveSaddler runs extra LLM sessions each round for extraction, scoring and exploration, so optimizer-side cost has to rise. The paper breaks down the average cost per generated patch:

| Benchmark | Method | Patches | Rejected | Accepted | Time (s) | Cost (USD) | LLM calls | Output tokens | Cache-read input tokens |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GAIA2 | AutoSaddler | 32 | 14 | 18 | 943 | 7.87 | 95.4 | 57,751 | 5,956,240 |
| GAIA2 | + category-accuracy order | 20 | 7 | 13 | 889 | 6.71 | 91.7 | 59,945 | 5,717,811 |
| GAIA2 | + task-accuracy order | 30 | 18 | 12 | 1,142 | 7.75 | 100.3 | 61,791 | 6,087,970 |
| GAIA2 | ActiveSaddler | 37 | 18 | 19 | 1,581 | 11.44 | 142.2 | 89,525 | 8,704,858 |
| TB2 | AutoSaddler | 26 | 12 | 14 | 977 | 6.77 | 79.2 | 47,389 | 4,513,280 |
| TB2 | + category-accuracy order | 20 | 12 | 8 | 801 | 6.71 | 80.2 | 49,387 | 4,641,920 |
| TB2 | + task-accuracy order | 14 | 5 | 9 | 875 | 7.21 | 82.9 | 52,445 | 4,796,855 |
| TB2 | ActiveSaddler | 35 | 17 | 18 | 1,438 | 11.37 | 121.5 | 75,257 | 6,873,936 |

*Table 7 | Average optimizer-side cost per generated patch (patch counts are run totals; the other columns are per-patch averages). (Paper Table 7)*

Per patch, GAIA2 costs USD 11.44 against AutoSaddler's 7.87 (about 45% more), and TB2 costs 11.37 against 6.77 (about 68% more); LLM calls and token usage are clearly higher too. ActiveSaddler also produces the most patches (37 on GAIA2, 35 on TB2).

The task-execution side is a different story. Average cost per rollout:

| Benchmark | Method | LLM calls | Input tokens | Output tokens | Time (s) |
| --- | --- | --- | --- | --- | --- |
| GAIA2 | AutoSaddler | 18.9 | 467,996 | 13,678 | 231.6 |
| GAIA2 | + category-accuracy order | 16.5 | 381,948 | 11,629 | 201.4 |
| GAIA2 | + task-accuracy order | 16.4 | 410,934 | 11,948 | 199.8 |
| GAIA2 | ActiveSaddler | 17.5 | 410,960 | 12,340 | 212.0 |
| TB2 | AutoSaddler | 11.8 | 204,258 | 10,689 | 305.4 |
| TB2 | + category-accuracy order | 14.8 | 331,167 | 12,124 | 365.5 |
| TB2 | + task-accuracy order | 14.9 | 321,888 | 12,198 | 369.6 |
| TB2 | ActiveSaddler | 13.4 | 307,070 | 11,553 | 322.6 |

*Table 8 | Average task-agent evaluation cost per rollout. (Paper Table 8)*

The paper concludes that per-rollout cost is roughly the same across methods, and that the difference in total cost comes from where rollouts are allocated rather than cheaper individual runs. That holds on GAIA2; on TB2 it needs a caveat: ActiveSaddler's rollouts average about 307k input tokens, roughly half again as many as AutoSaddler's 204k (though fewer than the two ordering variants' 320k to 330k), and the paper does not explain the gap.

### What does it cost to reach the same accuracy?

Since every method runs until the same rollout budget is spent, comparing total spend says little; the paper compares the **cost–accuracy trade-off** instead: along the optimization trajectory, how high a dev accuracy each dollar buys. First the version that counts only rollouts:

{{< image src="fig1-rollout-efficiency.png" alt="Two line charts, for GAIA2 and TB2, of best-so-far dev accuracy against cumulative task-agent rollouts, comparing ActiveSaddler, GEPA, Meta-Harness, AutoSaddler and the two accuracy-ordering variants; ActiveSaddler's curve rises earlier and ends higher on both benchmarks." caption="Figure 11 | Optimization efficiency: best-so-far dev accuracy against cumulative rollouts. (Paper Figure 1)" >}}

On both benchmarks ActiveSaddler reaches higher dev accuracy with fewer rollouts. But this chart counts only task-side executions and leaves out the extra optimizer-side LLM cost, so the paper adds both sides together:

{{< image src="fig5-end-to-end-cost.png" alt="Eight line charts: GAIA2 on top, TB2 below; the four columns use cumulative dollar cost, LLM calls, input tokens and output tokens as the x-axis, with best-so-far dev accuracy on the y-axis, comparing ActiveSaddler, AutoSaddler and the two accuracy-ordering variants; cumulative usage includes both optimizer-side and task-agent computation." caption="Figure 12 | End-to-end optimization efficiency, counting cumulative optimizer-side and task-side cost. (Paper Figure 5)" >}}

The dollar column is enough; the other three show the same trend:

- **GAIA2**: ActiveSaddler reaches 58.5% at USD 298, 61.5% at 730 and 63.1% at 1,178. AutoSaddler needs USD 1,360 to reach 58.5% (about 4.6×) and is still stuck there at 1,838; the category order needs 673 to reach 58.5% and is still there at 1,479; the task order never gets past 56.9% even after 1,698.
- **TB2**: ActiveSaddler reaches 78.9% at USD 128 and 84.2% at 181. AutoSaddler and the task order need USD 220 and 363 to reach their best of 78.9%; the category order never gets past 73.7% even after 548.

So the ledger reads like this: the curriculum makes each patch more expensive, but it steers expensive task rollouts toward more useful targets, and overall cost efficiency improves. Note what the paper shows: reaching the same accuracy costs less. It does not report a full-run total-spend comparison, and it does not claim that overall spend always falls.

## Limitations and Open Questions

{{< compare >}}
{{< compare-item title="Where the paper is solid" tone="emerald" >}}
- **A cleanly decoupled question**: with the optimizer and rollout budget locked, swapping only the selection policy brings a clear gain, replicated on GEPA, which shows training-side dynamic task selection is a neglected axis of optimization.
- **Transparent engineering**: the pattern CLI command table, full prompt templates for all three sessions (including anchoring-resistant two-stage extraction), a dollar ledger for both the optimizer and task sides, and a two-run robustness check (GAIA2 only).
{{< /compare-item >}}
{{< compare-item title="Scope the paper admits (Appendix L)" tone="rose" >}}
- **Benchmarks only**: public and synthetic task data; the results reflect optimization under controlled conditions, not deployment readiness on safety, security, privacy or governance.
- **No separate safety mechanism**: no evaluation of unsafe deployment scenarios such as agent misuse, and no detection of reward hacking or specification gaming (pushing the score up without meeting the task's real intent).
- **Security and privacy not evaluated**: harness updates can change prompts, tool interfaces, command assembly or control flow, so unsafe command execution, permission abuse and privilege escalation through tools remain risks even with frozen weights; diagnostic traces can contain personal data, credentials or proprietary content.
{{< /compare-item >}}
{{< /compare >}}

The paper's deployment recommendations: least-privilege tool access, sandboxing, isolation of sensitive resources, adversarial testing of tool and command execution; detection of personal data and secrets, access control, anonymization and masking, with explicit, purpose-limited retention; human review for high-impact or security-sensitive changes, auditability for every update generated, evaluated, accepted or rejected, plus staged evaluation and rollback procedures. The key sentence: ActiveSaddler automatically accepting or promoting an update is not, by itself, approval to deploy it.

### Blind spots we would add

- **Heavy reliance on a frontier model.** All three curriculum components lean on gpt-5.5 (xhigh). Whether four-axis scoring and PULL/DRAW judgments fall apart on a smaller or open model is untested.
- **TB2 is small.** As noted, each of the 40 test tasks is worth 2.5 pp, and the robustness and cross-optimizer checks were done only on GAIA2.
- **What specification gaming looks like in practice.** The tnxtee fix in Figure 3 is an executor hook that detects affirmative replies and rewrites them into a canonical format. The paper treats it as a successful iterative repair; from an engineering standpoint, a highly specific hook written to match the benchmark's reference answer can make a harness brittle in real use. That is our view, not the paper's conclusion, but it lines up with Appendix L's admission that there is no specification-gaming detection.
- **Reproducibility is incomplete.** The paper provides the CLI table and full prompt templates for the three sessions, but the code is marked "to be released"; the appendix says the SKILL.md files are in "an anonymous repo linked in the reproducibility statement", yet the statement contains no link. The fields of `symptom_candidates.md` and EvoDAG's internal structure are not described either.
- **Prompt and formula disagree.** The "minimum-probability floor" in the scoring prompt exists in neither the formula nor the algorithm (see "Key rules in the scoring prompt"); anyone reproducing it has to decide whether to add one.

## Engineering Principles That Hold Without the Paper

Even if you never deploy a full automatic harness-patching loop, ActiveSaddler offers patterns you can lift directly for defect tracking, LLM-assisted classification, long-running state interfaces and safety governance.

### Replace raw pass rates with a failure-pattern registry

When maintaining an agent eval suite, category-level pass rates hide long-tail defects (the way the category arm hid tnxtee), and reading every trace does not scale. Keep a symptom-level, atomic pattern registry with a many-to-many mapping between tasks and patterns, and you can tell "actually fixed" from "drifted through by luck". Add two cheap anti-regression habits: keep fixed patterns in the pool for low-frequency spot checks, and rotate through cases that have never failed on a schedule, so you do not need a full re-run after every change.

### Extract blind, then normalize: a cheap fix for anchoring in LLM classification

For automatic trace summaries, support-ticket or bug triage, and knowledge-base ingestion, putting the existing taxonomy straight into the prompt invites the LLM to file new problems under old categories. Split it into two steps: first, with the old list hidden, extract an abstract label plus concrete root cause; then compare with the list and choose Same, Composition or New. It costs almost nothing to build and keeps category boundaries clean.

### Serve long-running state through a progressive-query CLI with capability manifests

For history that accumulates over many rounds (patch logs, traces, eval results), do not serialize it all into the prompt and burn tokens. Wrap it in an on-demand interface: list for the overview, show for one item, history with last-k to dig back. Then lock read and write permissions per sub-task role with a capability manifest, so the interface itself stops an agent from changing state it should not touch.

### Guarding against specification gaming and separate safety regressions are prerequisites for automatic optimization

As long as the objective is tied only to task pass rate, an automatic optimizer will tend to produce opportunistic local patches. Any update that touches tool interfaces, command assembly, permission boundaries or runtime control flow should not ship on eval scores alone; it needs separate safety and policy regression tests, sensitive-data masking and a human review gate, which is exactly what Appendix L recommends. For how to design an acceptance gate that an optimizer cannot simply learn to pass, see our piece on [blind acceptance gates for self-evolving agents](../../ai-concept/agent-self-evolution-blind-gate/).

## Conclusion

- **Task selection is an optimization axis in its own right.** Once the harness evolves, the value of each task changes; fixed orders (including easy-to-hard curricula measured up front) barely beat a random order, and ActiveSaddler, changing only task selection, gains 4.4 pp (GAIA2) and 7.5 pp (TB2) with the same optimizer and budget.
- **Each component solves one problem.** Failure-pattern arms turn implicit, many-to-many weaknesses into trackable targets; four-axis LLM scoring with a low-temperature softmax tells a real fix from a lucky pass and stays focused without being greedy; the exploration controller switches between PULL and DRAW based on how many weaknesses remain unresolved, and regression rediscovery goes back to check tasks that never failed.
- **Pay more to schedule, save more on execution.** Each patch costs 45% to 68% more, but reaching the same dev accuracy costs far less in total (58.5% on GAIA2 for USD 298, versus 1,360 for AutoSaddler).
- **Read the numbers with some caution.** TB2's test set has only 40 tasks, the robustness and cross-optimizer checks cover only GAIA2, all three components rely on gpt-5.5 at xhigh, the code is not yet released, and there is no evaluation of safety or specification-gaming defenses.
