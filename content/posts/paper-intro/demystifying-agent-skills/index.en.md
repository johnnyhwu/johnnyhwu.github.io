---
title: "Do Agent Skills Actually Work? What 8,135 Runs Say"
subtitle: "Skills mostly lock in the steps rather than add knowledge. They fix slips, not judgment, and a skill built from the wrong examples is worse than no skill at all"
date: 2026-12-28T00:00:00+08:00
lastmod: 2026-12-28T00:00:00+08:00
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "A critical read of Demystifying Agent Skills: 65.7% of skill effects are procedural anchoring, 4.5% are added knowledge, and the edge over no skill is not significant. With two interactive charts and a SKILL.md checklist."
categories: ["paper-intro"]
tags: ["Agent Memory", "Coding Agent", "Evaluation", "Single-Agent"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **Paper**: *Demystifying Agent Skills: Why They Work—Until They Don't* ([arXiv:2608.14036](https://arxiv.org/abs/2608.14036)) · Zhiyuan Jiang, Fangrui Huang, Hanwen Xing, Xander Wu, Yipeng Gao, Rui Cao, Mengdi Wang, Shilong Liu, Yijiang Li (Princeton, UC San Diego, Stanford, USC, Johns Hopkins) · August 2026 · Preprint

You spend an afternoon writing your team's deployment routine into a `SKILL.md`. The next day the agent deploys cleanly and everyone agrees it helped. The day after, it gets a task that looks almost the same, follows the same skill, carries over an assumption that no longer holds, and goes completely off track.

Now you want to know three things. Which behavior did the skill actually change? Why does it help on task A and hurt on task B? And when it works, is that because it taught the agent something new, or because it fixed the order in which things get done? "Did the success rate go up?" answers none of them.

This paper sets out to answer them. The authors run agents on the same tasks under three conditions (nothing extra, past execution traces pasted in, or a skill distilled from those same traces) and compare the runs side by side, 8,135 trial records in total.

{{< kpi-grid cols="4" >}}
{{< kpi label="Skills that work by giving steps" value="65.7%" tone="blue" >}}
Share labeled as procedural anchoring. Only 4.5% work by adding knowledge.
{{< /kpi >}}
{{< kpi label="Skill vs pasted-in traces" value="+6.1 pp" tone="emerald" >}}
95% confidence interval [+0.8, +11.4]: statistically significant.
{{< /kpi >}}
{{< kpi label="Skill vs nothing at all" value="+2.8 pp" tone="amber" >}}
95% confidence interval [−2.3, +8.0]: it crosses 0, so this test is not significant.
{{< /kpi >}}
{{< kpi label="Distilled from failures only" value="0 of 6" tone="rose" >}}
Two agents × three benchmarks, and not one combination beats giving nothing.
{{< /kpi >}}
{{< /kpi-grid >}}

One point is easy to miss from the title. The best-supported conclusion is that a skill beats pasting in raw traces, not that a skill always beats having none. We will get to why, and flag the places where the paper is unclear or its evidence is weaker than its wording.

## What Is an Agent Skill, and How Does It Differ from Raw Traces?

An agent skill is a reusable way of doing something, written down as a document (usually `SKILL.md`) that sits in the agent's environment and is opened when needed. It does not record what happened last time. It records what to do, what to check, and which traps to avoid.

There is a lazier alternative: clean up past execution traces and append them to the instruction. The paper calls this **workflow memory**. Both can be made from exactly the same raw material; only the packaging differs. That is how the three conditions are set up:

| Condition | What the agent gets | What it tests |
| --- | --- | --- |
| Raw | No prior experience | The baseline |
| Workflow memory | Cleaned execution traces, appended to the instruction | Does handing over past traces help? |
| Skill | The same traces distilled into a standard `SKILL.md` | Does the packaging matter? |

{{< diagram desktop="diagrams/en/diagram-01-desktop.svg" mobile="diagrams/en/diagram-01-mobile.svg" caption="Figure 1 | One pool of traces, three treatments. The raw material is fixed; only the packaging changes. (Concept diagram drawn for this post from §3.3 of the paper)" >}}

The neat part is that workflow memory and the skill come from the **same** traces. If the skill does better, "it saw more experience" is not an available explanation. What is left is how the experience is expressed.

{{< image src="fig1-pipelines.png" alt="The paper's two experimental pipelines. Top: tasks run in Docker, successful and failed traces are collected and mixed in six ratios from 5s0f to 0s5f, then turned into workflows or a SKILL.md for the agent. Bottom: each task gets a candidate skill pool, evaluated in three independent experiments: embedding ranking, agent selection and real execution." caption="Figure 2 | The two pipelines: skill versus workflow memory (top) and skill retrieval (bottom). (Source: Figure 1 of the paper)" >}}

The labels `5s0f` to `0s5f` describe the source traces: `s` for successful, `f` for failed, so `3s2f` means three successes and two failures. This ratio turns out to matter a lot.

Tasks come from three benchmarks, Terminal-Bench 2.0, SkillsBench and Terminal-Bench-Pro, all about operating a terminal, debugging and running services. A **verifier** (an automated checker) decides success. The agent's own "I'm done" does not count.

## How to See What a Skill Changed: Matched Runs, Two Layers of Labels

An ordinary benchmark gives you a score. This paper wants the reason behind it. Its analysis boils down to three steps, and they are the part most worth copying into your own evals:

1. **Let the data speak first.** Sample 240 of the 8,135 records across all conditions, and ask an LLM to write a short free-form label for why each run succeeded or failed, with no preset categories. 238 valid labels remain. This is open coding, borrowed from qualitative social science.
2. **Merge into fixed categories in two rounds.** Labels are first grouped in batches of about 60. The second round sees only each batch's category names, definitions and counts, and merges them into 12 behavior modes. Because it never rereads the raw data, the approach scales.
3. **Compare triplets.** For each task, line up a Raw, a Workflow and a Skill run. There are 528 such triplets. An LLM judge reads all three, assigns each a mode, and names the **mechanism** by which the skill affected the run.

The 12 modes fall into three groups: success, execution and verification failures, and invocation and boundary failures. Every mechanism number below comes from here.

{{< fold "Can you trust these labels? What was validated and what was not" "info" >}}
**The taxonomy itself was validated.** One human annotator checked three traces for each of the 238 labels (714 checks) and confirmed all of them were grounded in the record, then independently mapped the labels to the 12 modes. Exact agreement with the LLM was 95.8%, with Cohen's \(\kappa = 0.952\) (agreement after removing chance; 1 is perfect).

**The labels on the 528 triplets were not checked one by one.** The appendix says this part remains LLM-assisted rather than exhaustively human-coded.

Two more things affect how you read it. The judge can see which condition each run belongs to, so it is not blind. And each trace is cut to its first 4,000 and last 8,000 characters, so whatever happened in the middle is invisible.

Finally, working backwards from the sample sizes (186, 144 and 198 triplets, which divided by six ratios match the task counts of the Codex setup), all 528 triplets appear to come from Codex with GPT-5.3-Codex. The paper only says "a fixed agent-model configuration". Treat figures like 65.7% as one setup's result, not a cross-model law.
{{< /fold >}}

## Why Skills Work: They Fix the Steps, Not the Knowledge

The direct answer: on these tasks, a skill mostly acts as a **procedural anchor**. It tells the agent what to do first, in which order to call tools, and what to check along the way. The judge put 65.7% of skill cases in this category and only 4.5% in "supplied missing domain knowledge", a ratio of about 14.6 to 1.

| Mechanism label | Meaning | Share |
| --- | --- | --- |
| `procedural_anchor` | Gives usable steps, an order, a checklist or a verification plan | 65.7% |
| `knowledge_injection` | Supplies concrete knowledge the agent lacked | 4.5% |
| `failure_warning` | Warns about a trap that the agent then avoids | About 29.8% |
| `none` | The skill was not used in any meaningful way | for these three |
| `counterproductive` | Misled the agent and made things worse | combined |

The paper does not break down the last three, which is a pity. "Never used" and "made it worse" are very different problems, and here they share one 29.8%.

### An example: everyone knows `Promise.all`, the order is what counts

The appendix has a very clear case. The task is to speed up a React site whose checkout API calls three services: user, config and profile. The profile lookup needs the user id first.

- **Raw** fails: checkout returns in 7 milliseconds, suspiciously fast, and the test flags that the external service may have been bypassed.
- **Workflow memory** fails: it fetches user and config in parallel, but waits for **both** before asking for the profile. That takes 915 ms, over the 800 ms limit.
- **Skill** passes: the skill says *Start promises early, await late*, and to trigger a dependent request as soon as its prerequisite resolves. The agent does that, averages about 712 ms, and passes all 11 tests.

```javascript
// Guided by the skill: ask for the profile as soon as the user arrives, without waiting for config
const userPromise = fetchUserFromService();
const configPromise = fetchConfigFromService();
const user = await userPromise;
const profilePromise = fetchProfileFromService(user.id);
const [config, profile] = await Promise.all([configPromise, profilePromise]);
```

The failing version used `Promise.all` too. What it lacked was not syntax but the right launch order for a partly dependent flow, which is exactly what a procedural anchor provides. (The paper does not state this example's mechanism label; that reading is ours, based on its definitions.)

### Would any hint have done the job?

A fair suspicion. On 26 Terminal-Bench 2.0 tasks with Gemini CLI, the authors tried two lightweight hints as well:

| Condition | Success rate |
| --- | --- |
| Raw | 50.0% |
| Short plan of 3 to 5 steps written from the task description | 47.7% |
| Test-first template derived from the traces | 59.2% |
| Workflow memory | 62.3% |
| Skill | 79.2% |

The short plan did not even beat Raw. Steps written without real execution experience may look like a skill, but they do not work like one.

### 4.5% does not mean company knowledge is optional

It is tempting to conclude that skills do not need knowledge. That goes too far. These benchmarks test terminal work and debugging, where most of the required knowledge is public and probably in the training data. When the agent gets stuck, it usually knows what to do but does not do it reliably in order. There was little missing knowledge to add in the first place.

Inside a company it is different. The model cannot know your system codenames, business rules or proprietary thresholds. However well the steps are written, it will still guess when it reaches the one that needs a number. The paper does not test this. The safer reading is that **steps are the skeleton and private knowledge is a separate, necessary ingredient**; how much of each you need depends on what your task lacks.

## Skills Fix Slips, Not Judgment

Lay the failure modes side by side and the limits of a skill become very clear.

{{< image src="fig2-mode-distribution.png" alt="Stacked bar charts in three panels, Raw, Workflow Memory and Skill, across six source mixtures. The green success area is tallest for Skill in most mixtures but shrinks clearly at 0s5f. Red timeouts concentrate in Workflow Memory and orange skill misapplication concentrates in Skill." caption="Figure 3 | Behavior modes for each condition across six source mixtures, 88 runs per bar. Green is success, blue is execution and verification failure, red and orange are invocation and boundary failures. (Source: Figure 2 of the paper)" >}}

| Failure mode | Raw | Workflow | Skill | Change |
| --- | --- | --- | --- | --- |
| Environment or infrastructure not set up | 5.3% | 1.7% | 0.2% | Almost gone |
| Wrong output format | 7.4% | 3.8% | 3.2% | More than halved |
| Background service mishandled | 2.7% | 2.5% | 0.8% | Clearly lower |
| Wrong algorithm | 8.3% | 11.0% | 7.4% | Barely moves |
| Static check only, never ran it | 12.5% | 12.5% | 11.7% | Barely moves |

The first three are things the agent knows but easily misses: install order, path conventions, output fields. Once someone has found the right routine, it can be written down and repeated.

The last two need judgment in the moment: is this algorithm right, is this test strict enough? Fixing the steps does not make a wrong algorithm right.

### Does writing "remember to verify" help?

The obvious patch is to add "always verify when done". But the template that generated these skills **already had** a `## Verify` section, and the share of runs that never executed their result still only went from 12.5% to 11.7%.

Our guess is that it depends on whether the reminder can be carried out mechanically. "Run `npm install`, then `npm run build`" leaves almost nothing to interpret. "Confirm the result is correct" leaves the agent to decide what to test and how much is enough. The paper does not analyze how specific each `## Verify` section was, so this stays open. A practical place to start: **write verification as a command that clearly passes or fails**, not as a reminder.

## The New Failure Skills Bring: Right Guidance, Wrong Use

Skills cause problems too. Invocation and boundary failures make up 3.6% of Raw runs (19 of 528) but 14.8% of Skill runs (78 of 528). Each packaging breaks in its own way:

{{< compare >}}
{{< compare-item title="Skill: clean content, misapplied" tone="rose" >}}
"Skill guidance misapplied or ignored" accounts for **10.0%** of runs (Raw 0.8%, Workflow 0.4%). The guidance is reasonable, but the agent follows it mechanically, misses a condition, or keeps an assumption that no longer holds.
{{< /compare-item >}}
{{< compare-item title="Workflow memory: too noisy to finish" tone="amber" >}}
"Timeout or budget exhausted" accounts for **10.6%** (Raw 1.7%, Skill 4.4%). Long explorations, failed attempts and low-level debugging all get handed to the agent.
{{< /compare-item >}}
{{< /compare >}}

Take that 10.0% with some caution. The mode is literally called `skill_guidance_misapplied_or_ignored`. It is tied to skills by definition, and Raw runs have no skill to misapply. Stranger still, the paper's own table labels 10.4% of Raw runs as `skill_guided_success`, and the paper does not say why.

In other words, this ruler does not measure all three conditions evenly. The concentration in Skill is real, but the data cannot tell how much is a new failure caused by skills and how much is a tilt built into the label.

## Do Skills Really Beat Having Nothing?

Back to the two numbers from the top. The authors resampled the 528 triplets 1,000 times (a bootstrap) to estimate how much of each gap could be luck. A gap is significant only if its interval excludes 0:

| Comparison | Mean gap | 95% confidence interval | Significant? |
| --- | --- | --- | --- |
| Skill vs workflow memory | +6.06 pp | [+0.76, +11.36] | Yes |
| Skill vs Raw | +2.84 pp | [−2.27, +7.95] | No |
| Workflow memory vs Raw | −3.22 pp | [−8.14, +2.08] | No |

The abstract does report the 6.06 as skill versus workflow memory, which is honest. It is the reader who tends to round it up to "skills significantly raise success rates".

But do not flip to "skills are useless" either. This test uses only **one** run per condition in each triplet, and averages over all six source mixtures, including skills built purely from failures. Table 1 of the paper uses the full five runs per task, and there, for the same Codex setup weighted by task count, Skill reaches about 66% against about 55% for Raw. That is a much bigger gap. (We computed those weighted averages from Table 1; the paper gives no interval for them.)

A balanced version: **skills probably do beat Raw, but by how much depends heavily on the examples you build them from**.

## Should You Write Skills from Successes or Failures?

This is the most directly usable result in the paper. The chart below holds every number from Tables 1 and 16. Drag the mixture and watch the three lines:

{{< widget name="experience-mix-explorer" title="Which source examples make a skill work?" hint="Switch agent and benchmark, then drag the ratio of successes to failures" >}}

Three things stand out:

- **Mostly successes is the safe choice.** With `5s0f` or `4s1f` sources, Skill beats Raw in all 12 cells (two agents, three benchmarks, two mixtures).
- **Failures only is worse than no skill.** At `0s5f`, all six cells lose to Raw, by about 7 points on average (our simple average over Table 1). Knowing which roads are closed does not give you one that is open.
- **Workflow memory depends on the setting.** For Codex on Terminal-Bench 2.0, pasted-in traces lose to Raw at every mixture (27% to 45%, against 59%). Everywhere else they beat Raw in 26 of 30 cells.

### Telling it which runs succeeded matters

The paper also ran an ablation: same traces, but the skill writer is **not told** which ones succeeded (the dashed red line in the chart).

{{< image src="fig5-outcome-labels.png" alt="Bar charts in six panels: Codex on top, Gemini CLI below, for Terminal-Bench 2.0, SkillsBench and Terminal-Bench-Pro. Blue bars are skills written with outcome labels visible, orange with labels hidden, and the dashed line is Raw. Blue is higher in most mixtures that include failures; Gemini on Terminal-Bench-Pro is the exception." caption="Figure 4 | Success rate of skills written with outcome labels visible (blue) and hidden (orange). (Source: Figure 5 of the paper)" >}}

Once failures are in the mix, labeled skills win in 24 of 30 cells. The most extreme case is Gemini CLI on Terminal-Bench 2.0 at `3s2f`: 74.6% with labels, 40.0% without. That makes sense. If you cannot tell the demonstration from the cautionary tale, you may write the mistake down as a step.

The pattern is not perfect. For Gemini CLI on Terminal-Bench-Pro, hiding the labels does better in three cells. And while the paper says labels matter little when every source run succeeded, Gemini CLI on Terminal-Bench 2.0 shows a gap of about 37 points at `5s0f`, which it does not explain. Trust the direction, not any single cell.

## Do Skills Transfer to Another Agent Framework?

The authors took skills and workflow memories produced with Codex and ran them, unchanged, in Gemini CLI. The experience stays fixed while the prompting style, tool interface and execution loop all change.

{{< image src="fig4-cross-framework.png" alt="Bar chart over six source mixtures with two bars each. From 0s5f to 5s0f, workflow memory scores 60, 58, 60, 56, 70, 54 and Skill scores 62, 76, 76, 76, 74, 84, against a Raw baseline of 56." caption="Figure 5 | Success rate (%) of Codex-built experience used in Gemini CLI. The dashed line is Gemini CLI's own Raw baseline, 56%. (Source: Figure 4 of the paper)" >}}

| Source mixture | 0s5f | 1s4f | 2s3f | 3s2f | 4s1f | 5s0f |
| --- | --- | --- | --- | --- | --- | --- |
| Workflow memory | 60 | 58 | 60 | 56 | 70 | 54 |
| Skill | 62 | 76 | 76 | 76 | 74 | 84 |

Skill stays above the 56% baseline at every mixture. Workflow memory ties it once and falls below it once, and the drop comes at `5s0f`, where every source run succeeded and where Skill has its best score, 84%. The paper offers no explanation. One plausible guess is that raw traces carry the original framework's tool habits, which distillation filters out, but that needs an experiment.

If your team uses several coding agents, this supports sharing experience as skills rather than passing chat logs around.

## Can the Agent Still Find the Right Skill in a Big Library?

As a library grows from 5 skills to 100, you would expect the agent to start picking wrong ones. On SkillsBench, the paper ran three **independent** experiments. Each task's pool holds one correct skill, and the rest are distractors:

| Experiment | What happens | What precision means |
| --- | --- | --- |
| Embedding retrieval | Rank skills by semantic similarity to the task, take the top one | How often the top one is correct |
| Agent selection | Show the agent the list and ask which it would use; the task is not run | What share of its picks is correct |
| Real execution | Put the whole library in the environment, let it work, parse the trace afterwards | What share of the skills it touched is correct |

{{< image src="fig3-retrieval-vs-success.png" alt="Two line charts. Left: as the pool grows from 5 to 100, embedding precision falls from about 88% to 77%, agent selection from about 70% to 64%, and actual use from about 30% to 3%. Right: actual-use precision falls steeply for both Gemini and Codex while the dashed task success lines stay between 35% and 42%." caption="Figure 6 | Left: precision in the three experiments. Right: precision (solid) and task success (dashed) in real execution. (Source: Figure 3 of the paper)" >}}

The result is counterintuitive. In real execution, precision falls from 29.6% to 3.3%, while task success goes from 36.4% to 39.3%. It barely moves.

The reason is that **recall holds up**. With 100 skills in the library, the correct one is still touched 54.3% to 73.6% of the time, just surrounded by irrelevant ones. In the paper's words, calling the exact ground-truth skill is neither sufficient nor strictly necessary for success. The agent can open the right skill and still fail, and a related skill sometimes helps too.

Try it, and watch which lines move and which do not:

{{< widget name="skill-pool-explorer" title="What breaks as the skill library grows, and what does not" hint="Switch agent and distractor type, then pull k from 5 to 100" >}}

### Part of the "collapse" is arithmetic

The detailed table shows something the paper does not mention. Gemini CLI's precision is almost inversely proportional to library size (18.6%, 7.1%, 3.6%, 1.4%, 0.7%) while its recall stays around 66%. That is what you would get if the agent swept through **the entire library** in about two thirds of its runs (66% ÷ 100 ≈ 0.7%).

This is our inference from the numbers; the paper does not analyze how the agent browses. But it is a reminder that the drop here looks more like a growing denominator than an agent getting worse at choosing.

### Finding suffers from lookalikes, using suffers from volume

- **Offline search is hurt by similarity.** With distractors that resemble the right skill, the embedding hit rate falls from 70.5% to 53.4%. With distractors unlike it, only from 96.6% to 93.2%.
- **Real execution is hurt by quantity.** Averaged over both agents, actual-use precision ends below 5% at \(k = 100\) no matter what the distractors look like.

If you maintain a skill library, that suggests an order of work: first merge or separate skills whose **descriptions are too close**, then worry about the total. The cost of a larger total does not show up in success rates here, but the paper does not report how many tokens those extra skill reads consumed.

## Cost: Skills Are Not the Cheapest Option

On the 83 tasks with complete token records for all three conditions:

| Condition | Success rate | Average total tokens per task |
| --- | --- | --- |
| Raw | 64.1% | 555.7K |
| Workflow memory | 64.8% | 426.2K |
| Skill | 69.6% | 521.5K |

Skill uses about 6% fewer tokens than Raw but about 22% more than workflow memory. The paper frames it as skills being more effective and workflow memory being more economical. The 5.5-point gap here comes without a significance test, so treat it as indicative.

## What to Take Home: How to Write a SKILL.md

Here are the results turned into practice, marked by whether the paper's data supports them or we are extrapolating.

1. **Start from runs that worked; let failures play a supporting role.** (Supported) Have successes as the base, mark clearly which runs succeeded, and let tests or a verifier decide that, not the agent's own report.
2. **Turn easily missed things into concrete steps.** (Supported) Environment setup, output formats, and starting and stopping background services are where skills pay off most.
3. **Say when to use it and when not to.** (Our inference) Much of that 10% misuse is a missed condition or a stale assumption. The paper's template has "use this skill when" and "preconditions" sections; consider adding "do not use when".
4. **Write verification as a command, not a reminder.** (Our inference) Give one command that clearly passes or fails. Leave checks that need judgment to tests or a separate gate.
5. **Make the description distinct from its neighbors.** (Supported) Similar skills hurt retrieval most, not unrelated ones.
6. **Place knowledge according to its nature.** (Our inference) See the figure below.

{{< diagram desktop="diagrams/en/diagram-02-desktop.svg" mobile="diagrams/en/diagram-02-mobile.svg" caption="Figure 7 | Should this knowledge live in the skill or in retrieval? (Our extension of the paper's mechanism definitions, not content from the paper)" >}}

The third branch is the one people forget. Large, changing rule sets go stale inside a skill and flood the context. A better split is to let retrieval own the content, while the skill teaches the agent when to look something up, where, and what to do with the answer.

If you want skills that improve on their own, a few other posts here pick up where this one ends: [SkillOpt](../skillopt/) optimizes skill documents as if they were trainable weights, [WikiSkill](../wikiskill/) compiles traces into a wiki before editing skills, and [SkillZip](../skillzip/) deals with skills that keep getting longer. For checking that an improved skill is not just memorizing the test, see [the blind acceptance gate for self-evolving agents](../../ai-concept/agent-self-evolution-blind-gate/).

## Limitations to Keep in Mind

{{< compare >}}
{{< compare-item title="Acknowledged by the paper" tone="amber" >}}
- Only terminal and tool-use tasks; no long web sessions or open-ended collaboration.
- A small number of agent and model combinations.
- The taxonomy comes from a sample of about 3%, so rare behaviors may be missing.
{{< /compare-item >}}
{{< compare-item title="Added by us" tone="rose" >}}
- Skills are distilled from past runs of the **same tasks** they are then tested on. That measures doing a task again, not transfer to new tasks.
- Only tasks where Raw both succeeded and failed were kept, so very easy and very hard ones are excluded.
- The retrieval study switched Codex to GPT-5.4, so its numbers cannot be compared with the earlier ones.
{{< /compare-item >}}
{{< /compare >}}

The first of our additions matters most. The opening scenario, where a skill goes wrong on a similar but different task, is not something this paper tests directly.

## Conclusion

- **A skill's value is stability, not teaching.** It locks in steps the agent already knows but performs unreliably. That holds for terminal tasks at least; settings heavy on private knowledge need their own test.
- **It has a clear ceiling.** Setup mistakes almost disappear. Wrong algorithms and weak verification barely change.
- **The source material decides more than the format.** Skills built mostly from labeled successes consistently beat Raw. Skills built only from failures lost every time.
- **Do not stare at retrieval accuracy alone.** Precision fell almost ninefold and success hardly moved. Ask first whether your metric measures choosing well or finishing the job.
- **The method is the best thing to take away.** Compare matched runs of the same task, let an external check decide success, then ask where behavior changed. You can do that with your own skills today.
