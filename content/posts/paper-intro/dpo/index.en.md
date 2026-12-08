---
# weight: 1
title: "DPO：Direct Preference Optimization"
date: 2024-02-27
lastmod: 2026-12-06
draft: false
difficulty: 4
description: "What is Direct Preference Optimization (DPO)? Learn how the DPO loss replaces RLHF reward models, compare DPO vs PPO vs GRPO, and see a practical Hugging Face TRL DPOTrainer example."
featuredImage: "featured-image.jpg"

tags: ["Large Language Model", "Fine-Tuning", "LLM Alignment"]
categories: ["paper-intro"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true
license: '<a rel="license external nofollow noopener noreffer" href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank">CC BY-NC 4.0</a>'

url: "paper-intro/:contentbasename"
---

<!--more-->

## Introduction

**Direct Preference Optimization (DPO)** is an LLM alignment algorithm that replaces the multi-stage RLHF pipeline with a single binary cross-entropy-style loss. Instead of training a separate reward model and running unstable PPO reinforcement learning, DPO optimizes the policy directly on `(prompt, chosen, rejected)` preference pairs—cutting memory usage and stabilizing training.

In the article [LLM Fine-Tuning: Reinforcement Learning from Human Feedback](../../ai-concept/llm-fine-tuning-rlhf/), we introduced the three steps of Large Language Model (LLM) training: Self-Supervised Pre-Training, Supervised Fine-Tuning, and Reinforcement Learning from Human Feedback (RLHF).

The paper we are sharing in this article, [DPO (Direct Preference Optimization)](https://arxiv.org/abs/2305.18290), was accepted at NeurIPS 2023. It primarily focuses on improving the third stage of the training process, RLHF, by proposing a more efficient training method.

Quick reminder: Before reading this article, please make sure you fully understand the [concept of RLHF](../../ai-concept/llm-fine-tuning-rlhf/)!

## Why is RLHF Necessary?

Before explaining the problems with RLHF, let's first review why LLM training needs to go through the RLHF stage.

This is mainly because after Self-Supervised Pre-Training, an LLM becomes a veritable "master of text completion." Given a prompt, it can generate countless possible outputs. When we ask an LLM a question, even if it knows all the possible answers, it doesn't know which one humans prefer.

In other words, depending on the context, we want the LLM to produce an answer that satisfies human preference. Therefore, we need to perform Preference Learning on the pre-trained LLM!

Currently, the mainstream approach to LLM Preference Learning involves the second stage, Supervised Fine-Tuning, followed by the third stage, RLHF. However, the complexity and instability of RLHF training make it difficult for the average person to efficiently train an LLM with it. Therefore, this paper specifically addresses the problems in the RLHF training stage by proposing a new training method: "DPO".

## What are the Problems with RLHF?

{{< image src="rlhf-equation.png" alt="RLHF objective equation that maximizes the expected reward of the policy's responses minus a beta-weighted KL divergence between the policy and the reference model" caption="The Optimization Problem in RLHF" >}}

Next, let's talk about the problems within the RLHF training stage. The image above shows the optimization problem that needs to be addressed during the RLHF stage. At this stage, the goal is to train the LLM to "maximize the reward" while being constrained by "KL Divergence." We can identify two problems here:

1.  We need to train a Reward Model using a pre-collected Preference Dataset.
2.  We need to use an RL algorithm (e.g., Proximal Policy Optimization, PPO) to enable the LLM to learn the correct output by maximizing the reward.

## DPO: Direct Preference Optimization

The DPO method attempts to solve the two problems mentioned above:

1.  Can we skip the step of building a Reward Model and directly train the LLM using the Preference Dataset to make the training process more efficient?
2.  Can we use a Supervised Learning method instead of Reinforcement Learning to reduce the instability of the model training process?

And it proposes a new Loss Function:

{{< image src="dpo-equation.png" alt="DPO loss equation: the negative expected log-sigmoid of the difference between beta times the log-ratio of the policy to the reference model on the winning response and the same log-ratio on the losing response" caption="DPO Loss Function" >}}

From the DPO Loss Function, we can see that given a Preference Dataset, we sample a data point containing a prompt (\(x\)), a winning response (\(y_{w}\)), and a losing response (\(y_{l}\)). Based on the prompt (\(x\)), the model (\(\pi_{\theta}\)) must learn to increase the probability of generating the winning response (\(y_{w}\)) and decrease the probability of generating the losing response (\(y_{l}\)).

This process is essentially equivalent to the original RLHF, where the model learns to output the winning response to get a higher reward (and avoid outputting the losing response, which yields a smaller reward).

Furthermore, you can see that both the first and second terms of the subtraction are divided by the probability of the reference model (\(\pi_{ref}\)) generating the corresponding response. This echoes the KL-Divergence constraint in the original RLHF (to prevent the model being trained, \(\pi_{\theta}\), from deviating too much from its original self, \(\pi_{ref}\)).

Finally, we can also see that in the DPO training process, the model undergoes Supervised Learning rather than Reinforcement Learning, and it doesn't require the assistance of a Reward Model. This not only enhances the stability of model training but also reduces the required computational resources.

In the original DPO paper, the authors clearly explain how to derive the DPO optimization method from the original RLHF optimization process. Interested readers should definitely read the paper. Additionally, the effectiveness of the DPO method can be seen in the paper's experiments as well as on [Hugging Face](https://huggingface.co/blog/alvarobartt/notus-7b-v1), so we won't elaborate further here.

## DPO vs PPO (RLHF) vs GRPO

**Quick answer**: choose **DPO** when you already have static `(chosen, rejected)` preference pairs and want low-overhead alignment; choose **PPO** when online exploration with a learned reward model is required; choose **GRPO** for verifiable reasoning tasks (math, code) where group-relative rewards remove the need for a separate critic model.

| Dimension | PPO (Classic RLHF) | DPO (Direct Preference Optimization) | GRPO (Group Relative Policy Optimization) |
|---|---|---|---|
| **Separate Reward Model** | Required | **Not required** (implicit reward via log-probability ratio) | Optional (often rule/verifier-based rewards) |
| **Critic / Value Model** | Required (high VRAM overhead) | **Not required** | **Not required** (uses group mean reward as baseline) |
| **Training Paradigm** | Online RL (generates rollouts) | **Offline supervised-style** (fixed preference pairs) | Online RL (samples a group of completions per prompt) |
| **GPU Memory Footprint** | Highest (Policy + Ref + Reward + Critic) | **Lowest** (Policy + Ref only; even lighter with LoRA) | Medium (Policy + Ref + lightweight verifier) |
| **Training Stability** | Sensitive to hyperparameters | **High**, converges smoothly like SFT | Medium–High, depends on group size & reward design |
| **Best Use Cases** | Open-ended dialogue with online exploration | Tone/style alignment, safety tuning under tight compute | Math, coding, and verifiable multi-step reasoning |

## Practical Example: Hugging Face TRL `DPOTrainer` & Tuning \(\beta\)

In practice, Hugging Face `trl` runs DPO directly on any dataset with `prompt`, `chosen`, and `rejected` columns:

```python
from datasets import load_dataset
from transformers import AutoModelForCausalLM, AutoTokenizer
from trl import DPOConfig, DPOTrainer

model_id = "your-sft-checkpoint"
tokenizer = AutoTokenizer.from_pretrained(model_id)
model = AutoModelForCausalLM.from_pretrained(model_id)
train_dataset = load_dataset("json", data_files="preferences.jsonl", split="train")

training_args = DPOConfig(
    output_dir="./dpo-out",
    beta=0.1,                   # KL penalty strength relative to reference model (typical: 0.1–0.5)
    learning_rate=5e-7,         # Usually 1–2 orders of magnitude lower than SFT
    per_device_train_batch_size=4,
    gradient_accumulation_steps=4,
    num_train_epochs=1,
    bf16=True,
)

trainer = DPOTrainer(
    model=model,
    ref_model=None,             # With LoRA or None, TRL uses the initial weights as reference
    args=training_args,
    processing_class=tokenizer,
    train_dataset=train_dataset,
)
trainer.train()
```

Three practical tips that prevent most DPO failures:
1. **Run SFT before DPO**: DPO assumes the reference policy \(\pi_{\text{ref}}\) is already in-distribution for the target task; running DPO directly on a raw base model often degrades fluency.
2. **How to pick \(\beta\)**: larger \(\beta\) keeps \(\pi_{\theta}\) closer to \(\pi_{\text{ref}}\) (safer, smaller behavioral shift); smaller \(\beta\) pushes harder to separate \(y_w\) from \(y_l\) but risks overfitting. Start with `0.1`.
3. **Watch `chosen` log-probabilities, not just `rewards/margins`**: a classic DPO failure mode is both `chosen` and `rejected` log-probs dropping simultaneously while the margin rises. Lower the learning rate or inspect data quality if `chosen` probability steadily falls.

## FAQ

### 1. Does DPO replace Supervised Fine-Tuning (SFT)?
No—they solve different problems. SFT teaches task format and domain knowledge via positive demonstrations, while DPO uses contrastive `(chosen, rejected)` pairs to suppress unwanted behaviors. The standard pipeline remains **Pre-training → SFT → DPO**.

### 2. When does PPO or GRPO outperform DPO?
Because DPO is **offline**, it cannot generate new candidate solutions and learn from live verifier feedback during training. For tasks with objective verification (unit-tested code, math proofs) or significant distribution shift between the SFT model and preference dataset, online RL methods like PPO and GRPO typically reach a higher performance ceiling.

## Conclusion

In this article, we briefly introduced the concept of [DPO: Direct Preference Optimization](https://arxiv.org/abs/2305.18290), explaining how it retains the advantages of RLHF while improving upon its instability and inefficiency during training. After understanding DPO, you might have this question in mind: Although DPO eliminates the need for a Reward Model and can directly optimize the model via Supervised Learning, it still requires a pre-existing Preference Dataset.

We all know that the Preference Dataset used to train the Reward Model in RLHF is a high-cost dataset that requires significant human effort and time to create. Is it possible to further improve DPO to avoid the need for creating a Preference Dataset?

Yes! In January 2024, several papers (such as [Self-Play Fine-Tuning Converts Weak Language Models to Strong Language Models](https://arxiv.org/abs/2401.01335) and [Self-Rewarding Language Models](https://arxiv.org/abs/2401.10020)) were uploaded to Arxiv, aiming to eliminate the need for creating a Preference Dataset through various techniques. [SENSE](../sense/) is a great applied example of this idea, synthesizing a Text-to-SQL preference dataset from weak and strong LLMs instead of relying on human annotation.
