---
title: "Self-Evolving Agents Need a Blind Acceptance Gate"
date: 2026-12-21
lastmod: 2026-12-21
draft: false
difficulty: 4
description: "Letting an agent rewrite its own prompts is easy; knowing the edit helped is not. Six papers and engineering write-ups on the blind acceptance gate: four pass conditions, winner's curse and rollout order."
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
synthesis: true
toc: true
math: true
tags: ["Recursive Self-Improvement", "Evaluation", "Agent Harness", "Prompting"]
categories: ["ai-concept"]
url: "ai-concept/:contentbasename"
---

<!--more-->

## Introduction

Getting an LLM to read its failure logs and rewrite its own prompt is easy. Hand it a trajectory (the full record of how an agent worked through one task) and it will return an edit that sounds perfectly reasonable. The hard part comes next: **how do you know the edit actually made things better?** Many teams answer "it looks sensible, ship it," and then discover the task they fixed now passes while tasks that used to pass are broken.

This post reads six papers and engineering write-ups side by side. What they change differs a lot: a procedure graph, a skill file, a domain knowledge layer, instructions for context management, a task harness, even a whole multi-agent architecture. But each has to answer the same question: what earns a change its place in the system? Our conclusion: if you can do only one thing well first, build a **Blind Acceptance Gate**. Run the old and new versions under the same conditions on tasks the proposer has never seen, and switch only if the new one wins.

Below, "our walkthrough" means one of this site's earlier single-paper posts, and "the original" means the paper or engineering article it covers. We start with three typical ways self-improvement goes wrong, line up the six approaches on one map, then take apart how to collect evidence before proposing, how much to change at once, and what a passing gate looks like. We finish with a rollout order and the places where this method stops working.

## Three Crash Sites: How Edits Break a System

### Crash site 1: fix one task, lose a dozen

The agent fails a task. The optimizer reads that one trajectory, adds a rule, and the task now passes. The trouble is that the failure may have been a fluke. This is exactly the risk SkillOpt is built to avoid: an optimizer reacting to a single failed trajectory tends to overfit to whatever noise caused that particular failure. Rules pile up one by one. Each looks reasonable on its own, but together they may add nothing except noise and a fatter document.

### Crash site 2: player and referee at once

The second one is subtler: the edit is proposed by looking at the training tasks, and accepted by scoring on the same tasks. Procedural Graphs (PG below, a Google paper) left a clean example.

Its environment, EnterpriseArena, has the agent act as a CFO managing a company's cash, with the goal of surviving 132 months without going bankrupt. In round 3 of evolution, the optimizer lowered the "cash threshold that triggers fundraising." The change worked on the training seeds (think of them as the simulation's random starting points), but on an independent validation set it caused premature equity dilution and cash shortfalls, and the survival rate fell from 80.0% to 65.0%. Because a validation set existed, the change was thrown away. Judged on training tasks alone, it would have been filed as progress.

### Crash site 3: three edits at once, credit to the wrong one

The third one happens when an edit works. Say you change the system prompt, add a script and rewrite the tool descriptions in one go. The score goes up, and the team knowledge base gains an entry: "adding this script helps." What actually helped may have been the other two changes. The script might even be harmful, just masked by the others.

Our HARNESS² walkthrough put it bluntly: honestly admitting you cannot attribute an effect is valuable, because a guessed, false causal claim poisons every task that comes after. A false cause is worse than one bad edit, because it gets treated as experience and reused again and again.

## The Big Picture: Six Approaches, One Skeleton

### Five stages from a failed trajectory to a live version

Strip away each paper's vocabulary and self-evolution breaks into five stages: **Run** (run the current version on a batch of tasks, keeping trajectories and scores), **Diagnose** (find recurring problems and decide what to fix), **Propose** (produce a candidate edit of limited size), **Gate** (compare old and new versions on tasks the proposer has not seen), and **Record** (log rejected edits so the next proposal can learn from them). Figure 1 answers one question: which information may flow to the proposer, and which may not?

{{< diagram desktop="diagrams/evolution-loop-en-desktop.svg" mobile="diagrams/evolution-loop-en-mobile.svg" caption="Figure 1 — The common skeleton of a self-evolution loop. (Source: DataSci Ocean, distilled from the six source articles.)" >}}

Watch the wall in the middle of the figure. Trajectories from training tasks may be shown to the proposer; the content of validation tasks may not. At most, the proposer learns "the last candidate was rejected, with this score." The test set sits even further out and is used once, after the whole process ends. This is an idealised skeleton distilled from the sources; not every paper has every part.

### The six approaches side by side

Each approach makes its own trade-offs on this skeleton. The differences concentrate on "what gets changed" and "what earns acceptance":

| Approach | What gets edited | How it diagnoses and proposes | What earns acceptance |
| --- | --- | --- | --- |
| **PG** | A graph describing the execution procedure | An LLM reads training trajectories and lists node and edge additions and removals | **No worse than the old version** on an independent validation set (ties pass) |
| **SkillOpt** | The skill file of a frozen model | Collects trajectories 40 tasks per batch, diagnoses them in parallel groups of 8, then throttles with an edit budget | **Strictly better** than the old version on a selection set the optimizer cannot see (ties are dropped) |
| **EvoOntology** | The domain knowledge layer of a data agent | Diagnose, attribute to one layer, patch only that layer | Paired comparison with the parent version, **winning by at least a threshold \(\tau\)** |
| **CLM** (Context Language Models) | Text instructions that guide how a model manages its context | Another model reads successful and failed trajectories and writes several candidates | Selected on a dev set, **scored once on an independent test set** |
| **HARNESS²** | The task harness wrapped around the model | Separate proposal tracks for process and domain issues, then real probe runs | No ground truth, so it checks **trajectory evidence** instead; with too little evidence it keeps the original harness |
| **Subagent Fold** | A multi-agent architecture | Human-led, one change at a time | **No regression** on a fixed task set, plus a per-task look at flips |

Figure 2 sorts the six approaches into three groups by what the gate decides on: PG, SkillOpt and EvoOntology use **held-out validation tasks plus an explicit threshold**; CLM and Subagent Fold use a **fixed task set**, the former focused on separating selection from reporting, the latter on per-task flips; HARNESS² has **no ground truth**, so it can only weigh evidence.

{{< diagram desktop="diagrams/gate-comparison-en-desktop.svg" mobile="diagrams/gate-comparison-en-mobile.svg" caption="Figure 2 — What each of the six approaches evolves, and how its acceptance gate decides. (Source: DataSci Ocean, distilled from the six source articles.)" >}}

Two of them need a separate reading. HARNESS² handles a live stream of tasks with no answer key at test time, so its "gate" is really an evidence review, not scoring on a validation set. Subagent Fold comes from an Anthropic article about architecture migration, and the one making changes is an engineer, not the agent itself. The "fold" it discusses means taking a subagent that used to run independently (an agent that a higher-level agent calls to handle a subtask) and merging it back into another agent, or turning it into the main agent's own skill or tool. It is on this list because its discipline for accepting a change is exactly the same.

### Why the gate comes first

There is direct quantitative evidence for "the gate matters most." On the DDR-Bench benchmark, EvoOntology removed the steps of its evolution loop one at a time and measured how much the score dropped:

| Step removed | Score drop |
| --- | --- |
| **Gate (acceptance gate)** | **11.2** |
| Attribution (which layer to blame) | 6.3 |
| Diagnose (find recurring problems) | 4.8 |
| Patch (local patch replaced with free rewrite) | 1.7 |

*Table 1 — EvoOntology's evolution-loop ablation. (Source: original paper, Table 5.)*

The source does not give the full system's total score, so read this table for relative size, not for what 11.2 points means in absolute terms. Removing the gate causes the biggest drop, while swapping disciplined patching for free rewriting costs only 1.7 points. A reasonable explanation: without a gate, bad patches get in and never leave, because nothing in the system can undo them.

SkillOpt offers supporting evidence from another angle. Its pipeline, which ends with a strict gate, came out best or tied for best on every one of 52 (model, benchmark, execution environment) combinations. That is the score of the whole pipeline, though, not something to credit to the gate alone.

Its downgrade experiment is more interesting. SkillOpt splits the work between two models: one does the tasks, the other reads trajectories and proposes edits, and the latter is usually a stronger frontier model. The paper swapped the proposing model for the same small model that does the tasks, in effect letting the small model teach itself. With a cap on each edit and a validation gate in place, it still kept 56% to 74% of the gain the frontier model achieved. Put another way: if a strong teacher gets you 10 points, the small model teaching itself still gets 5.6 to 7.4. A stronger proposer does help, but with a weak one the discipline still works.

Each piece of evidence comes from one paper's setup and does not extrapolate to "a gate is worth 11.2 points in any system." What it supports is a priority: **get a rigorous gate first, then refine the diagnosis**. A gate can only block bad proposals, though. It cannot produce good ones. So we start on the proposal side.

## First Line of Defense: Don't React to a Single Failure

### Collect a batch, then diagnose by comparing across tasks

The most direct way to tell a systematic weakness from a one-off accident is to look at many tasks at once. SkillOpt splits the work between two models. The **target model** does the tasks; its weights and native system prompt stay frozen throughout, and the only thing that changes is a skill file, `best_skill.md`, typically 300 to 2,000 tokens long. The **optimizer model** never touches the tasks; it reads trajectories and proposes edits offline.

Each training step goes like this:

1. The target model, using the current skill file, runs a batch of 40 training tasks.
2. Trajectories are split by score into a **failure pool** and a **success pool**. The failure pool is for finding "what broke and how to patch it." The success pool is for finding good habits the agent already shows but the skill file has not written down, since otherwise the agent may not get lucky again next time.
3. Each pool is cut into minibatches of 8 trajectories, each analysed by its own API call in parallel, up to 16 at a time.
4. Each analyst returns the common patterns plus a list of precisely targeted small edits (append, insert, replace, delete).

Why 8? With 1 per group you are back to overfitting a single trajectory. Stuff roughly 20 failures in at once and you exceed the useful context range and risk lost-in-the-middle (key information buried in the middle of a long input gets ignored). Eight is small enough to fit and large enough to force the model to ask what these tasks actually got wrong in common.

There is also a practical safeguard. Edits are applied by exact string matching. If the optimizer hallucinates target text that does not exist in the document, that edit is marked `skip` and logged, the other edits go through, and the pipeline does not crash.

### Classify first, then fix

Once you know a problem recurs, you still need to decide what kind of problem it is, or you will reach for the wrong tool.

EvoOntology puts a queryable ontology between the data agent and the data. Think of it for now as structured domain knowledge, split into three layers: Schema (rules), Content (knowledge) and Tool (tools). Take financial data as an example:

- Asked to "break down costs by channel," the knowledge layer has no concept of a "channel," so the problem is assigned to **Content**.
- Asked for "costs at constant exchange rates," the agent has no currency-conversion tool, so the problem goes to **Tool**.

Without classification, the second question could easily be misread as "just add a new concept." The concept gets added and the agent still cannot convert currencies. After attribution, **each candidate patch may touch only one layer**. Interdependent content within a layer can be updated together, but "add a channel concept" and "add a currency tool" must be two separate candidates, each checked on its own.

Touching one layer per patch does not mean only one layer is worth changing. In another experiment, allowing edits only to Tool gained 13.2 points, only Content 8.7, only Schema 3.6, and all three layers together 20.0 (averaged over four base models). The layers complement each other, so what you limit is the scope of each edit, not the scope of what can change over time.

HARNESS² slices differently. The "harness" it edits is the whole layer wrapped around a frozen model: the system prompt, guardrails, Skills, scripts, subagent orchestration and so on. It proposes on two tracks:

- **The generalist track (INV)**: process and tool problems, such as never reopening a file to verify the output.
- **The domain track (DOM)**: domain-knowledge problems, such as reconciliation rules and currency formats.

It ran an ablation on two benchmarks, WorkBuddy-Bench and JobBench: replacing the two tracks with one generic editor cost 2.9 and 3.7 points respectively. This experiment used Gemini 3.5 Flash with the OpenCode harness and an exploration budget of \(k = 1\). Here \(k\) is how much test-time compute you are willing to spend exploring each task; the larger it is, the more candidates get run.

### Not enough evidence? Change nothing

After classifying, HARNESS² does not just apply the proposals. It runs a small controlled experiment: **Propose** (each track proposes), **Probe** (the proposals run for real on the same frozen model) and **Compose** (only edits backed by trajectory evidence are merged). The composer rejects vague justifications like "this looks like a good habit." An edit that produces a blank submission is thrown away outright. And when evidence is thin, it is actively encouraged to keep the original harness, which the paper calls **KEEP_BASE**.

A JobBench reconciliation task for a film production shows the whole flow. The base harness scored only 43.1, and the trajectory showed it never cross-checked the files and never reopened them to verify. The generalist track added hard guardrails and a script that checks for empty formulas; the domain track added a reconciliation procedure and a reminder to clean amounts stored as strings. After the probe runs, the composer kept only the 4 edits with evidence behind them, and the score reached 77.8. That is a single-task case, not an average gain. On average, skipping composition and simply picking one of the candidates cost 1.6 points on WorkBuddy-Bench and 1.9 on JobBench.

What happens the other way round, when you edit the harness without probing and with no past experience to consult?

| WorkBuddy-Bench domain | Original harness | After blind edit | Change |
| --- | --- | --- | --- |
| Code | 73.4 | 63.2 | −10.2 |
| Web | 69.9 | 65.0 | −4.9 |
| Office | 74.0 | 77.1 | +3.1 |

Blind editing does not always lose; Office improved. That is exactly what makes it dangerous: it wins now and then, which convinces you the process is fine. Do the same direct editing but attach an accumulated experience library first (a store of harness components and lessons proven to work in the past, for later tasks to consult), and all three domains end up above the baseline (same setting, Gemini 3.5 Flash with OpenCode).

Other online approaches without contrastive probes or an experience library also tend to crash. In the HARNESS² comparison, Harness Scaling, which has neither separate tracks nor a library, lost to the untouched harness in 7 of 12 configurations; ReasoningBank, which only retrieves memories and never edits the harness, lost up to 6.6 points on coding tasks.

## Second Line of Defense: Limit How Much Changes at Once

### The edit budget: a learning rate for text

Even when every suggestion has evidence behind it, applying them all at once is still risky. When training a neural network, too large a learning rate makes the parameters oscillate. Editing a document works the same way: change too much in one step and the document can become unstable, throwing away lessons it had already learned. So SkillOpt gives each step an **edit budget** \(L_t\), the maximum number of edits that step \(t\) may apply.

You may be thinking of the earlier ablation: switching EvoOntology to free rewriting cost only 1.7 points, so why limit the step size? Our reading is that the gate was still there in that experiment, so most bad versions were blocked anyway. The value of small edits is that candidates pass the gate more easily, and when something does go wrong it is easier to see which edit caused it.

The budget decays along a cosine curve, typically starting at \(L_t = 4\) and gradually falling to \(L_t = 2\).

The reason for the decay is intuitive: early on the document is nearly empty and big structural changes are safe; later it holds real content, and big changes can tear out parts that were working.

After a step runs, several analysts each hand back a list of proposed edits, which must be squeezed into the budget. Suppose the current \(L_t = 4\) (the edit counts below are illustrative):

1. **Merge within a pool**: if a pool returns too many proposals (more than 8 in one pool), they are merged in batches into one list. Duplicates collapse into the most general wording, with a `support_count` recording how many analysts proposed an equivalent edit independently; conflicting edits to the same spot are resolved here too. Say the failure pool ends up with 5 edits and the success pool with 2, 7 in total.
2. **Merge across pools**: when the failure and success pools compete for the same spot, **fixing failures always wins, no exceptions**. Say this removes 1 more, leaving 6.
3. **Rank and take the top \(L_t\)**: rank by how many trajectories an edit fixes, whether it fills a real gap, whether it reads like a general rule rather than a hard-coded detail from one task, and whether it is concrete and actionable. Only 4 make it into the candidate; the other 2 are not applied this round.

A written candidate has still not passed: it must go through the blind test that follows. The result is a system that changes very sparingly: across the paper's six benchmarks, every final skill file went through only one to four accepted edits, and the vast majority of proposals were blocked.

Step-by-step editing has one blind spot: each step only reacts to the latest batch and cannot see slow, long-term regression. SkillOpt therefore adds a slower control loop that runs once per epoch (one full pass over the training data), dedicated to catching long-term regressions.

### Tell the proposer what was rejected

If the proposer does not know why its last edit was rejected, it may well propose the same bad idea again next round. Three of the approaches record rejected edits, but they record different things and use them differently:

| Approach | What it records | How the next round uses it |
| --- | --- | --- |
| **SkillOpt** | The failure pattern it tried to fix and how much the score dropped | Injected into the next step's analysis and ranking, as a reminder that "this was tried and it hurt" |
| **PG** | Rejected candidates, validation scores or structural errors, plus the training trajectories that prompted the edit | Given to the proposer as negative evidence |
| **EvoOntology** | The trigger signal, the intervention and the evaluation result | Used to avoid repeating useless updates, though the paper does not say exactly how it is read |

PG has a detail worth copying: the trajectories a candidate produces on the validation set are **not kept, only the score is**. The proposer learns "this approach doesn't work" without ever seeing what the validation tasks look like, so the feedback log never becomes a channel for leaking the test.

{{< fold "Implementation note: two pitfalls in the rejection log" "warning" >}}
There are two pitfalls in practice. PG's rejection log only grows, with no cap, summarisation or eviction. And the paper describes in two inconsistent ways whether the proposer receives the full record or just the candidate graph plus its score. If you build your own, settle both of these up front.
{{< /fold >}}

### Keep "a patch for this task" apart from "a general lesson"

There is another kind of oscillation, between tasks: a patch hard-coded for one field name or one regulation becomes noise on the next task; yet if every task starts from zero, every lesson is lost.

HARNESS² handles this dilemma with **two levels of recursion**:

- **Task level**: at the start of each task the harness is reset to a clean initial state, then customised on the spot for that task.
- **Harness-editing level**: after submission, components and lessons proven to work go into an experience library for later tasks to consult. Model weights, prompts and rules stay frozen throughout; the library is the only thing that grows.

Each entry in the library is not a paragraph of reflections but an actual executable harness file, plus an `EXPERIENCE.md` stating the situations it applies to, the transferable practice, the evidence and a confidence level. Borrowing follows two hard rules: components are physically copied into the current workspace, and "processes can be borrowed, but workspace facts must be re-verified," so field mappings or thresholds inside an old component are treated only as hypotheses to check.

Removing the experience library cost 3.1 points on WorkBuddy-Bench and 1.8 on JobBench (same setting as the ablation above). For now it is still an append-only filing cabinet: deduplication, retiring stale content and large-scale retrieval remain unsolved.

## The Core Step: Four Pass Conditions for a Blind Gate

However careful the proposal side is, what it produces is still only a hypothesis. Putting the six sources together, we think a passing gate must meet four conditions: data isolation, a clearly stated threshold, paired comparison with a per-task check, and honest labelling when credit cannot be assigned.

### Condition 1: the proposer never sees the exam

The "blind" in a blind gate refers to the proposer. SkillOpt uses the standard machine learning split, dividing the data into three parts:

- **Training set** \(D_{tr}\): the optimizer may read these trajectories to find what to change.
- **Selection set** \(D_{sel}\): completely hidden from the optimizer, used only to decide whether a candidate is accepted.
- **Test set** \(D_{test}\): held back until the end, used to report results.

The names differ between papers: PG's and EvoOntology's validation set and CLM's dev set all play the role of the selection set here.

A common question: if you already have a selection set, why also keep a test set? Because the selection set is reused. The more candidates you try, the more likely you are to pick one that just happened to get lucky on those particular tasks. This is the selection effect, also called the winner's curse.

A hypothetical example gives a feel for the size. You have 100 candidates, all with a true accuracy of 70%, and you pick among them using 102 tasks. The measurement noise (standard error) is \(\sqrt{0.7 \times 0.3 / 102}\), about 4.5 percentage points, and the expected best of 100 sits about 2.5 standard errors above the mean. So you will see an "81%" champion whose real accuracy is still 70%.

{{< widget name="selection-overfit" title="Interactive demo: how lucky is your selection-set champion?" hint="Change the number of candidates and selection tasks, then draw again and compare the champion's selection score with its fresh test score" >}}

CLM provides a real case. This paper lets a model edit its own context directly, with the editing strategy guided by a text instruction. During evolution, neither the model weights nor the harness code change; only this text is rewritten by another model. Candidates are first screened on 6 training tasks, then run on 12 if they pass, and finally scored on a 102-task dev set (playing the role of the selection set). Evolution stops after 5 proposals in a row fail to improve, and only the final version is scored once on the test set. Take the KV Store task, with a 32K-token context budget, Qwen3.6-27B doing the task and Claude Fable 5.1 proposing:

| Data | No instruction | Evolved instruction | Gain |
| --- | --- | --- | --- |
| dev (used for selection) | 22.3% | 83.8% | +61.5 points |
| test (not used for selection) | 38.3% | 74.2% | +35.9 points |

With the same instruction, the gain on dev is far larger than on test. However, even without any instruction the two sets start 16 points apart, which suggests they may simply differ in difficulty, so the gap in gains cannot be blamed entirely on selection bias. The conclusion stands: the improvement is real, but the number to report is the 35.9 from tasks that took no part in selection, not 61.5. By the same logic, when you see a best-of-three number (run three times, report the top score), discount it.

When isolation is done well, a selection set really does pick versions that generalise: on three benchmarks in SkillOpt, the peak of the selection score lines up closely with the peak of the test score.

If you have too few tasks to split three ways, look at EvoOntology's split-and-swap. Split the tasks into two disjoint halves: one half is used to build and evolve (the gate's validation tasks also come from this half), and the other half is scored only after the knowledge layer is frozen. Then swap the halves, run again and average. Every task gets used for scoring, but never as both study material and exam in the same direction.

### Condition 2: say exactly how much a win must be

Three approaches give three answers to "what about a tie":

| Rule | Who uses it | Benefit | Cost |
| --- | --- | --- | --- |
| Accept if not worse (\(\ge\)) | PG | Allows walking along a plateau, so more room to explore | Noise can also push the version forward |
| Accept only if strictly better (\(>\)) | SkillOpt | Blocks bloat that adds nothing | A tiny win may still be noise |
| Accept only if better by at least \(\tau\) | EvoOntology | More resistant to small fluctuations | You set \(\tau\) yourself; the paper does not publish its value |

Part of the benefits and costs in this table is our own inference from the rules themselves; the three papers never compared these thresholds against each other.

PG's ten-round evolution log makes the difference concrete. It scores by survival rate over 20 episodes (one episode is one full simulation), starting from an empty graph:

| Round | Validation survival | Current version's score | Result |
| --- | --- | --- | --- |
| R1 | 45.0% | 0.0% (empty graph) | Accept |
| R2 | 80.0% | 45.0% | Accept |
| R3 | 65.0% | 80.0% | Reject |
| R4, R6 | Lower | 80.0% | Reject |
| R5 | Failed structural check, not validated | 80.0% | Reject |
| R7 | 80.0% | 80.0% | **Tie, accept** |
| R8 | 90.0% | 80.0% | Accept |
| R9 | 90.0% | 90.0% | **Tie, accept** |
| R10 | 85.0% (training 90.0%) | 90.0% | Reject |

*Table 2 — PG's ten rounds of self-evolution on EnterpriseArena, using Gemini 3.5 Flash. (Source: original paper, Table 11.)*

Look at R7 and R9 first: under SkillOpt's strict rule, both would have been dropped. R8 reached 90.0% building on R7; had R7 been rejected, where the search would have gone next is something this log cannot tell us. Now look at R10: 90.0% on training tasks but only 85.0% on validation. The gate blocked exactly the kind of edit that "only works on the training batch."

But with 20 episodes, one episode is 5 percentage points, and R10 differs from the current version by exactly one episode. The paper itself notes that an accept or reject often comes down to one or two episodes, so it should be read as a record of the search, not as a test of statistical significance. Also, the paper does not say outright which metric the gate uses; "it looks at survival rate" is something our walkthrough inferred from the accept and reject decisions.

So which threshold should you pick? Our advice: when the text asset keeps getting longer, **drop ties by default**, because a rule that does not help still takes up context and adds maintenance. When you have few tasks and noisy scores, add a minimum margin as well. If you really want to accept a tie, have another reason, such as a shorter file or a lower cost.

### Condition 3: pair the comparison, then check flips task by task

Old and new versions must be compared under the same conditions before a score difference can be credited to the edit. EvoOntology's paired validation locks down the variables thoroughly: the same validation tasks, the same sampling settings, the same cap on interaction turns, and an explicit base model, because the same candidate can behave differently on a different model. The parent version is also updated as it goes: in round two, the comparison is against the version that already absorbed round one's patch, not the original.

Next, look at what happens underneath the total score. Say your eval (the fixed task set used to score the agent) has 20 tasks, and both versions pass 15:

| Task | Before | After |
| --- | --- | --- |
| 3, 7 | Pass | **Fail** |
| 11, 18 | Fail | Pass |
| The other 16 | Unchanged | Unchanged |

The total is identical. But if tasks 3 and 7 are flows that must never break, this release is a regression, hidden by the average. That is why Subagent Fold asks you to list **flips** task by task: which went from pass to fail, and which from fail to pass.

This is not a theoretical worry. The original mentions a demo customer-service agent: after one subagent was folded into another, latency went down, but a flow that used to pass broke. In that flow the main agent should have asked the subagent responsible for shipping for the actual delivery date. But the main agent already had an order-lookup tool, felt it had enough information, and answered on its own. Worse, the error **appeared in only one of two runs**, so a single run could easily miss it.

Three rules follow for writing and running the tasks: run each task several times (the original does not say how many is enough); every chain of agents that runs together in production needs tasks; and every rule the agent must never break needs tasks too. Beyond the final answer, check the process as well, such as whether the right skill was loaded, the right tools were called and the required steps were all completed, and record latency and cost alongside.

### Condition 4: if you can't split the credit, label it confounded

Passing the gate only means "the whole bundle of changes is better," not that every item in it helped. Writing experience into a knowledge base needs a stricter standard.

After submission, HARNESS² compares each candidate's file diffs and execution trajectories and gives each component one of four labels: `helped`, `hurt`, `no observed effect`, or `confounded` (can't be separated). Whenever several components changed at once and their credit cannot be isolated, the label is forced to `confounded`. Only when the attribution rests on solid behavioural contrasts does it write at most one lesson; otherwise it outputs `NO_ENTRY`, meaning nothing gets recorded.

Back to the opening example: the system prompt changed, a script was added, the tool descriptions were rewritten, and the score went up. That bundle can still ship, but under HARNESS²'s rules the components get `confounded` and the lesson field is `NO_ENTRY`. If the team still wants a note, we suggest at most "these three together helped; individual contributions unknown," never "adding this script helps."

{{< widget name="gate-simulator" title="Interactive simulator: would six gates accept this edit?" hint="Pick a scenario or set your own scores, flips and edit count, and see each approach's verdict and what it would record" >}}

### Without ground truth, the gate goes soft

All of the conditions above assume tasks can be scored cheaply and reliably. The open-ended tasks HARNESS² faces do not meet that assumption. Its substitute: when the exploration budget \(k\) is greater than 1, a **blind judge** picks one of several outputs to submit. The judge sees only the task description, the raw materials and the anonymised, shuffled outputs. It cannot see the harnesses, the trajectories or the scores, and it may pick the unedited version.

This "blind" is different from SkillOpt's. In SkillOpt the proposer cannot see the exam; in HARNESS² the judge cannot see who produced what or how. The latter reduces favouritism but cannot plug the hole of "there is no right answer." The paper's failure cases are clear: in one task, five candidates had true scores of 95, 85, 85, 80 and 55, and the judge picked the 55, because it looked the most clean and complete. In another, four of five candidates had perfect scores, yet the judge picked a 70-point version that skipped a global-state check. The judge can only look at rendered outputs, truncated when too long, and cannot run hidden tests; candidates produced by the same model also tend to share the same wrong premise.

So if any part of a task can be verified by code, turn that part into a hard check first and let the judge handle only the rest.

## Rollout Roadmap: Build the Gate, Then Let the Agent In

Based on the six sources, the order we recommend is gate first, automated proposals last. Putting the gate first rests mainly on EvoOntology's ablation; the rest of the order is our own inference.

### Step 1: build a re-runnable blind eval

1. **Start with 10 tasks, but don't stop at 10**. Subagent Fold suggests 10 golden examples (examples with human-verified answers) are enough to begin. At this stage don't split them; treat them all as a fixed task set and compare task by task by hand.
2. **Before plugging in automated proposals, add tasks and split three ways**. With 10 tasks, one task is 10 percentage points, too coarse to support automatic accept or reject decisions. Once you have enough, split into training, selection and test, and make sure through permissions that the proposer cannot read the latter two. If there still aren't enough to split, use the split-and-swap described above.
3. **Output a per-task flip report**, not just a total. Run each task several times, and make sure a regression on a critical flow can block a release on its own.
4. **Write constraints as code checks**. PG's prompt requires action nodes in the graph to be real tool names, yet its structural checker only looks at edge endpoints, type validity and whether the end can be reached, never at tool names. If the proposer invents a tool that doesn't exist, only luck on the validation score can stop it. A constraint that lives only in the prompt, with no code check, is no constraint.

With this step done, even if edits are still proposed by hand, you already avoid most "found out it regressed after shipping" moments.

### Step 2: pick one text asset and change it in small steps

Choose one skill file or prompt with a clear impact and freeze everything else. Address one class of problem at a time, cap the number of edits, and prioritise fixing failures over reinforcing successes. Every edit goes through the gate from step 1; if it doesn't win, roll it back.

Also work out whether it pays off. Once deployed, SkillOpt is just one more static text file, with no extra inference steps; but training costs tens of millions to over a hundred million tokens. Depending on the task, each point of improvement costs about 0.6M to 1.1M training tokens for short tool-use tasks and 38M to 46M for long-context tasks. High-frequency, structurally stable production work where mistakes are expensive pays back more easily; one-off or low-frequency tasks usually don't.

### Step 3: add automated diagnosis and the rejection log

Only once the gate runs reliably should the optimizer read trajectories automatically, diagnose in batches, propose candidates and get the rejection log fed back. Keep only scores and edits in the log, never validation task content. Cross-task experience should carry its evidence and the situations it applies to, and anything whose credit cannot be split gets `confounded`.

If things go well, what you learn may even travel. SkillOpt had a skill trained in the Codex environment for spreadsheet tasks; moved directly to Claude Code, it lifted the score from 22.1 to 81.8, slightly above the 80.4 of a skill trained directly in Claude Code. That is one transfer of one skill, and after moving it you still need to retest on tasks from the target environment.

### The same rules apply to architecture changes

Folding several subagents back into a single agent loop follows the same small-step acceptance process. The original mentions three practices: first wrap the subagents as tool calls, which gives a baseline without rewriting anything; then merge tightly coupled subagents, such as two that often run back to back in production traffic; finally rewrite each subagent's prompt as a skill and its API as an MCP tool, one at a time, running the eval once with it and once without. Reading these three as sequential phases is our walkthrough's inference; the original does not say so explicitly.

The main rule for what stays: keep a subagent only if the folded version scores worse. The original lists three situations side by side where a subagent should still stay: context bloat causes measurable degradation; tasks need to run in parallel, each with its own clean context; or the agent picks the wrong tools or its instructions conflict. Our walkthrough further reasons that the first and third show up in eval metrics, while the second is an architectural need that scores won't reflect and has to be judged separately.

## Where This Method Breaks Down

### Hill climbing gets stuck on small hills

Accepting only versions that are no worse than the current one is hill climbing: every step goes uphill and the score only rises, but if a better design requires passing through a stretch where things get worse first, it will never get there. Common fixes are to allow occasionally accepting a worse version, or to keep several candidates alive at once. That is general engineering advice, not something from the papers. In practice, start with a simple greedy gate, and consider these only once the validation score has been flat for several rounds and your validation data is large enough.

### Without reliable scoring, the gate is empty

SkillOpt's whole system depends on the validation gate, and the gate depends entirely on cheap, reliable, automated scoring. Whether code passes its tests or a spreadsheet converts correctly is easy to check. Creative writing or open-ended customer-service conversations may need an LLM-as-judge, which brings back the very cost and noise you were trying to avoid. The blind judge's mistakes above show what that price looks like.

### "Improved" is not "better than a human-written version"

CLM's evolution starts from **no instruction at all**, so the 35.9-point gain proves that "an instruction beats no instruction," not that "the evolved instruction beats a hand-written one." In what we read, we did not find that comparison. Nor does the paper check whether the evolved version does better on long-running tasks like EdgeBench. For the other three context-management tasks in the same experiment, we only have dev numbers, which are optimistic too: Needle Retention from 97.6% to 100.0%, Sudoku Sketchpad from 45.3% to 65.8%, Log Triage from 0.0% to 100.0%.

The same paper also has three steering experiments showing that models change behaviour when told to in text. For example, when asked to "back up before every edit," the rate of complete backups rose from 0.00 to 0.68. What this proves is **controllability**, since the experiments did not report task accuracy. The model following an instruction does not mean it scores better afterwards, and the gate is there to measure the latter.

### Some problems shouldn't be solved by editing text

If the agent lacks a currency-conversion tool, no amount of explanation will conjure one. If a rule must never be broken, write it as a code check instead of stressing it once more in the prompt. A single skill file also has a scale limit: covering hundreds of business scenarios, it may hit the context limit, and rules start contradicting each other. Our walkthrough speculates that the next step may be splitting into several skills, optimising each, and letting a dispatcher choose among them, but no experiment supports that yet.

## Conclusion

The most visible part of agent self-evolution is "the AI rewrites itself." What actually decides whether it can ship is the unglamorous acceptance checkpoint:

- **Evidence comes in batches, attribution comes with categories**: a single failure is not enough to justify a new rule, and when evidence is thin, changing nothing is also a correct answer.
- **Steps stay small, failures leave a record**: cap the edits per step and let the proposer know which roads have been tried, without leaking the exam.
- **The gate is blind, paired and checks flips**: compare under the same conditions on tasks the proposer has never seen, check task by task even when the total is flat, and label credit you can't split as confounded.
- **Report results on tasks that took no part in selection**: scores used for selection are inflated by construction.

If you can do only one thing this week, hold off on the automated optimizer. Carve out a set of your existing tasks that the proposer can't see, and produce your first per-task flip table. Without that table, you don't actually know whether your agent is evolving or just changing.

### Further reading: where to dig into each source

| Topic to explore | Post on this site |
| --- | --- |
| The full propose, validate and reject-feedback loop, plus the ten-round evolution log | [Procedural Graphs: Can a Flowchart Guide AI Agents?](/en/paper-intro/procedural-graphs/) |
| Batch diagnosis of skill files, edit budgets and strict blind testing | [SkillOpt: Treating an Agent's Skill File as a Trainable Weight](/en/paper-intro/skillopt/) |
| The four-step evolution loop, gate ablation and split-and-swap | [EvoOntology: Self-Evolving Ontology for Data Agents](/en/paper-intro/evoontology/) |
| Steering context management with text, and the dev-versus-test gap | [Context Language Models: LLMs Edit Their Own Context](/en/paper-intro/context-language-models/) |
| Separate proposal tracks, probe runs and an experience library without ground truth | [HARNESS²: Recursive Agent Harnessing for Open Worlds](/en/paper-intro/harness2/) |
| Eval design for architecture migration and per-task flips | [When to Fold Subagents Into One Agent Loop](/en/ai-concept/subagent-fold/) |
