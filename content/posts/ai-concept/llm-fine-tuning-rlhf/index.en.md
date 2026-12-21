---
# weight: 1
title: "SFT vs RLHF vs DPO: LLM Fine-Tuning Explained"
date: 2024-02-27
lastmod: 2026-12-21
draft: false
difficulty: 2
description: "What is SFT, and how does it differ from RLHF, DPO, GRPO and RLAIF? See where each method fits in the 3 stages of LLM training, how the RLHF reward model works, and which method to use for your data."
featuredImage: "featured-image.jpg"

tags: ["Large Language Model", "Fine-Tuning", "LLM Alignment"]
categories: ["ai-concept"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true
license: '<a rel="license external nofollow noopener noreffer" href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank">CC BY-NC 4.0</a>'

url: "ai-concept/:contentbasename"
---

<!--more-->

## What Is SFT (Supervised Fine-Tuning)?

**Supervised fine-tuning (SFT) trains a pre-trained large language model (LLM) on example pairs of prompts and good responses, so that it learns to answer instructions instead of merely continuing text.** It is the second stage of LLM training, after pre-training. Preference methods such as RLHF and DPO usually come next and teach the model which of several plausible answers people like better.

Put simply, SFT shows the model a correct answer, and RLHF tells it how good its own answer was. This post walks through the three training stages, spends most of its time on Reinforcement Learning from Human Feedback (RLHF), and then compares SFT, RLHF, DPO, GRPO and RLAIF side by side. If you only want the comparison, jump to [the table](#sft-vs-rlhf-vs-dpo-vs-grpo-vs-rlaif).

It assumes you already have a basic idea of what an LLM is.

## The 3 Stages of LLM Training

{{< image src="llm-training-stages.png" alt="Flowchart of the three LLM training stages: self-supervised pre-training on internet text, supervised fine-tuning on demonstration data, and RLHF using a reward model trained on human comparison data, with the data scale and example models listed under each stage" caption="The three steps of LLM training: Self-Supervised Pre-Training, Supervised Fine-Tuning, and Reinforcement Learning from Human Feedback" >}}

As shown in the diagram above, the complete training pipeline for a chat-based LLM typically involves these three steps: Self-Supervised Pre-Training, Supervised Fine-Tuning, and Reinforcement Learning from Human Feedback. There are specific terms to note in each stage:

*   **Stage 1 (Self-Supervised Pre-Training):** Pre-trained LLM
*   **Stage 2 (Supervised Fine-Tuning):** SFT LLM
*   **Stage 3 (Reinforcement Learning from Human Feedback):** Reward Model and Final Model

## Stage 1: **Self-Supervised Pre-Training**

The first stage of training is **Self-Supervised Pre-Training**, which aims to train the LLM on a vast amount of unlabeled data (typically text found across the internet). There are usually two training methods: one is called Masked Language Modeling (MLM), and the other is Causal Language Modeling (CLM).

The MLM task is essentially "fill-in-the-blanks." We mask some tokens in a sentence, feed the sentence to the LLM, and have it predict what the masked tokens are. During the MLM process, the LLM learns to understand the meaning of the unmasked tokens in the sentence to predict the masked ones.

On the other hand, the CLM task is "next-token prediction." We show the LLM the first N tokens of a sentence and want it to predict the (N+1)-th token. In this process, the LLM learns the meaning of the first N tokens to predict what the most suitable (N+1)-th token should be.

In the Self-Supervised Pre-Training step shown in the diagram, the LLM learns "next-token prediction" (CLM) from a massive amount of text data. The model after this first stage of training is called a **Pre-trained LLM**.

## Stage 2: Supervised Fine-Tuning

The second stage of training is **Supervised Fine-Tuning**. Since it's "Supervised," we know that this stage requires "labels." The dataset used here is often called Instruction-Following Data or Demonstration Data, and its format is typically [Prompt, Response].

We input a Prompt into the LLM and train it to output the corresponding Response. Sometimes, this [Prompt, Response] training data cannot be simply scraped from the web and requires humans to label it, making the dataset cost relatively higher than in the first stage.

Why does a Pre-trained LLM need to be Supervised Fine-Tuned on this [Prompt, Response] data? The main reason is that a Pre-trained LLM is a master of "next-token prediction." Given a prompt, its response can have many possibilities because, from a next-token prediction perspective, all these responses could plausibly follow the given prompt.

For example, if we give a Pre-trained LLM the prompt "How to make a pizza," its response could be "for a birthday party," "and a cake," or "Step 1: You will need...". We can clearly see that the third response is the one we "prefer"!

Therefore, in this stage of training, we use a lot of [Prompt, Response] data to teach the Pre-trained LLM what kind of response we "prefer" for a given prompt.

I emphasize "prefer" here because the primary goal of this stage and the next (Reinforcement Learning from Human Feedback) is more akin to Preference Learning—training the LLM to output a human-preferred response, rather than teaching it new knowledge (you can think of the necessary knowledge as already having been learned during the pre-training stage). The LLM that has gone through this stage of training is usually called an **SFT LLM**.

In code, SFT is the simplest stage to try. With Hugging Face [TRL](https://huggingface.co/docs/trl/sft_trainer), a minimal run looks like this:

```python
from datasets import load_dataset
from trl import SFTTrainer

trainer = SFTTrainer(
    model="Qwen/Qwen3-0.6B",
    train_dataset=load_dataset("trl-lib/Capybara", split="train"),
)
trainer.train()
```

The loss is the same next-token cross-entropy as in pre-training. What changes is the data: curated conversations instead of raw web text. In practice, how clean and consistent those examples are matters more than how many you have.

## Stage 3: Reinforcement Learning from Human Feedback

The third stage of training is **Reinforcement Learning from Human Feedback**, abbreviated as RLHF.

{{< image src="instructgpt-sft.png" alt="Line chart of human quality Likert scores versus model size from 1.5B to 175B parameters, showing InstructGPT scoring highest, above supervised fine-tuning, prompted GPT, and plain GPT" caption="InstructGPT (SFT+RLHF) outperforms the SFT Model" >}}

As the figure above shows, from an experimental results perspective, a model trained with RLHF (InstructGPT) performs better than models that have only undergone Supervised Fine-Tuning or Self-Supervised Pre-training.

{{< image src="rlhf.png" alt="Diagram where a prompt is fed to a base model that produces Response A and Response B, which a preference model scores, preferring A at 61 percent over B at 39 percent, with feedback looping back to the base model" caption="The concept of RLHF" >}}

The diagram above illustrates the process of training an LLM with RLHF: the Base Model is the SFT LLM obtained from the second stage, and the Preference Model is the Reward Model. We give the SFT LLM a prompt and generate multiple different responses through sampling. These responses are then fed into the Reward Model to be scored (each response is given a reward).

In RLHF, we aim to use an RL algorithm (e.g., Proximal Policy Optimization, PPO) to train the SFT Model to maximize the reward it receives. You can see that the Reward Model plays a crucial role in this process, as it scores the SFT LLM's responses, and the SFT LLM, in turn, updates itself based on these scores to achieve the best possible score.

In other words, if the Reward Model is of poor quality, one can imagine that the final trained LLM will inevitably be poor as well. So, how is the Reward Model trained? First, let's clarify the Reward Model's Input, Output, and Objective:

*   **Input:** A piece of text (composed of a Prompt and a Response)
*   **Output:** A single number (the Reward given to the LLM, which is the score for the response)
*   **Objective:** Better (Human-Preferred) responses should receive a higher reward; conversely, worse (Human-Dispreferred) responses should receive a lower reward.

To train such a Reward Model, we need to create a Preference Dataset:

{{< image src="preference-dataset.png" alt="Example preference dataset table with prompt, winning_response, and losing_response columns, illustrated with one sample row" caption="An example of a Preference Dataset" >}}

The image above shows a sample from the Preference Dataset:

For a given prompt, we prepare a good (Human-Preferred) response (winning_response) and a bad (Human-Dispreferred) response (losing_response).

We feed data into the Reward Model twice: the first input is the text composed of the Prompt and the winning_response, and we get a reward (winning_reward); the second input is the text composed of the Prompt and the losing_response, and we get another reward (losing_reward).

We want the Reward Model to output a winning_reward that is as high as possible and a losing_reward that is as low as possible!

Specifically, we want to minimize the following Loss Function:

{{< image src="reward-loss-function.png" alt="Equation of the reward model loss as the negative expected log-sigmoid of the reward difference between the winning and losing responses" caption="The Loss Function for the Reward Model" >}}

Because of the negative sign at the beginning, when the Reward Model minimizes this Loss Function, it is actually maximizing the difference between winning_reward and losing_reward within the Sigmoid function, thereby making winning_reward larger and losing_reward smaller.

Finally, since the quality of the Reward Model is extremely important, we must ensure it has at least the same level of text comprehension as the SFT LLM. Therefore, it is common practice to copy the original SFT LLM to serve as the initial parameters for the Reward Model.

At this point, you should have a general understanding of the role of the Reward Model and how it is trained! With the Reward Model, we can then proceed to train the SFT LLM using RLHF. In RLHF training, we aim to solve the following optimization problem:

{{< image src="rlhf-optimization.png" alt="Mathematical formula for the RLHF optimization objective, which maximizes the reward model score for the model's responses while keeping the policy close to the reference model via a KL-divergence penalty" caption="The optimization problem in RLHF" >}}

From this mathematical expression, we can understand that this optimization problem aims to find a set of LLM parameters, \(\pi_{\theta}\), such that given a prompt \(x\) sampled from a dataset \(D\), the LLM \(\pi_{\theta}\) will output a response \(y\):

*   **First Term:** The [Prompt \(x\), Response \(y\)] pair should make the Reward Model's output \(r_{\phi}(x, y)\) as large as possible.
*   **Second Term:** Additionally, the KL Divergence between the outputs of the LLM \(\pi_{\theta}\) and those of a Reference LLM \(\pi_{ref}\) should be as small as possible.

The first term should be straightforward—it's about maximizing the received reward. But what does the second term mean?

In fact, the KL Divergence term in the second part plays a very important role in the RLHF stage!

Through KL Divergence, we measure how far the output distribution of the LLM being trained, \(\pi_{\theta}\), has drifted from that of the Reference LLM, \(\pi_{ref}\). The negative sign in front of the KL Divergence term means we want the distance between \(\pi_{\theta}\) and \(\pi_{ref}\) to not be too large. The so-called Reference LLM \(\pi_{ref}\) is simply the SFT LLM obtained after the second stage of Supervised Fine-Tuning.

In other words, the introduction of KL Divergence is precisely to prevent the LLM \(\pi_{\theta}\) from learning "Reward Hacking" tricks to maximize its reward (e.g., consistently outputting a certain pattern of response that yields a high reward from the Reward Model without genuinely understanding what a human-preferred response is). This keeps \(\pi_{\theta}\) from being updated so drastically that it no longer behaves like the original model \(\pi_{ref}\).

## Why Can Reinforcement Learning from Human Feedback Improve the Performance of a Supervised Fine-tuned LLM?

Why does RLHF lead to better LLM performance? While there may not yet be a theoretical proof, from a more intuitive perspective, you can see a significant difference between the third stage (RLHF) and the second stage (SFT):

*   **SFT:** Tells the LLM, given this prompt, this response "is the correct one," using demonstration data.
*   **RLHF:** Tells the LLM, given this prompt, "how correct" this response is, using a reward model.

Furthermore, in RLHF, the LLM has the opportunity to generate suboptimal responses and receive a lower reward from the Reward Model, teaching it how poor those responses are. This allows the LLM to learn what constitutes a good response and what does not.

Finally, to clarify the HF (Human Feedback) in RLHF, it signifies that the feedback, or reward, that the LLM receives ultimately comes from humans. This is because the Preference Dataset used to train the Reward Model is built based on human preferences.

## SFT vs RLHF vs DPO vs GRPO vs RLAIF

**SFT learns from example answers, RLHF and DPO learn from human preferences between answers, and GRPO learns from scores on the model's own answers. RLAIF is different in kind: it replaces the human judge with an AI model, and it can be combined with either RLHF or DPO.** Most pipelines start with SFT and add one of the others.

| | SFT | RLHF (with PPO) | DPO | GRPO | RLAIF |
|---|---|---|---|---|---|
| **What it learns from** | Prompt and a good response | Reward Model scores, trained on human preference pairs | Prompt, a chosen and a rejected response | A reward for each of several sampled responses | Preference labels written by an AI |
| **Separate Reward Model** | No | Yes | No | Optional; often a rule or a checker | Depends on the training method it feeds |
| **Generates new responses during training** | No | Yes | No, uses a fixed dataset | Yes, a group per prompt | Depends on the training method it feeds |
| **Models involved** | One | Up to four: policy, reference, reward, value | Two: policy and reference | Policy and reward, often a reference; no value model | Adds an AI labeler |
| **Main cost** | Writing good answers | Human labels, plus a hard-to-tune RL loop | Collecting preference pairs | Sampling many responses | Checking that the AI judge isn't biased |
| **Good at** | Format, tone, following instructions | Open-ended helpfulness and safety | Style and preference tuning on a budget | Math, code and other checkable tasks | Scaling up preference data |

### DPO: Preferences Without the Reward Model

[DPO (Direct Preference Optimization)](../../paper-intro/dpo/) uses the same kind of preference dataset as RLHF, but trains the LLM on it directly with a supervised-style loss. There is no Reward Model and no RL loop, so it is much easier to run. The price is that the model only learns from pairs you collected in advance and never gets feedback on what it writes now. Our [DPO walkthrough](../../paper-intro/dpo/) covers the loss function, how to pick \(\beta\), and a working `DPOTrainer` example.

### GRPO: When the Answer Can Be Checked

GRPO (Group Relative Policy Optimization) comes from the [DeepSeekMath paper](https://arxiv.org/abs/2402.03300) and was later used to train [DeepSeek-R1](https://arxiv.org/abs/2501.12948). It samples a group of responses to the same prompt, scores each one, and pushes the model toward those that beat the group's average. The average stands in for the extra value model that PPO needs, which saves memory.

For math or code, the score can come from a checker: is the final number right, do the unit tests pass? You will see this setup called RLVR, reinforcement learning with verifiable rewards.

### RLAIF: Changing the Judge, Not the Algorithm

RLAIF (Reinforcement Learning from AI Feedback) swaps the "HF" in RLHF for an AI model that decides which response is better. [Constitutional AI](https://arxiv.org/abs/2212.08073) introduced the idea with a written list of principles, and [a later comparison](https://arxiv.org/abs/2309.00267) found it performed about as well as RLHF on summarization and dialogue tasks. It makes labels far cheaper, but the trained model also inherits the judge's blind spots, such as a taste for longer answers.

### Which One Should You Use?

1. **You have good example answers:** start with SFT. If the result is good enough, stop there.
2. **The model follows instructions, but the tone or judgment is off:** collect preference pairs and use DPO.
3. **A program can check the answer:** use GRPO on top of an SFT model.
4. **You need open-ended quality and have a team to run it:** RLHF with PPO is the most flexible and the most demanding.
5. **You can't afford enough human labels:** use RLAIF to produce them, and have people audit a sample.

## FAQ

### Is SFT the same as fine-tuning?

SFT is one kind of fine-tuning. "Fine-tuning" covers any further training of a pre-trained model, including DPO and RLHF. In everyday use, though, people who say "I fine-tuned an LLM" usually mean SFT.

### What is the difference between SFT and LoRA?

They answer different questions. SFT describes what the model learns from, while LoRA describes which weights are updated: a small set of added ones rather than the whole model. You can run SFT with LoRA, and DPO or GRPO with LoRA as well.

### Can you skip SFT and go straight to RLHF or DPO?

It is possible but rarely a good idea with a base model. RLHF and DPO refine behavior the model can already produce. If it doesn't yet answer questions in the right format, there are few good responses to reward. If you start from an instruction-tuned model, the SFT stage has already been done for you.

## References

*   [Training language models to follow instructions with human feedback](https://arxiv.org/abs/2203.02155) (the InstructGPT paper)

*   [RLHF: Reinforcement Learning from Human Feedback](https://huyenchip.com/2023/05/02/rlhf.html) (A highly recommended read!)
*   [How RLHF Preference Model Tuning Works (And How Things May Go Wrong)](https://www.assemblyai.com/blog/how-rlhf-preference-model-tuning-works-and-how-things-may-go-wrong/)
*   [RLHF Reward Model Training](https://medium.com/towards-generative-ai/reward-model-training-2209d1befb5f)
