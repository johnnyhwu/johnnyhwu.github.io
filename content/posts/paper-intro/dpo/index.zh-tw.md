---
# weight: 1
title: "[論文介紹] DPO：Direct Preference Optimization"
date: 2024-02-27
lastmod: 2026-12-06
draft: false
difficulty: 4
description: "DPO（Direct Preference Optimization）是什麼？本文完整解析 DPO 原理、Loss 函數直覺、DPO vs PPO（RLHF）vs GRPO 差異比較表，並附上 Hugging Face TRL DPOTrainer 實戰範例與常見 FAQ。"
featuredImage: "featured-image.jpg"

tags: ["Large Language Model", "Fine-Tuning", "LLM Alignment"]
categories: ["paper-intro"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "paper-intro/:contentbasename"
---

<!--more-->

## 前言

**DPO（Direct Preference Optimization，直接偏好優化）** 是一種用來對齊大型語言模型（LLM）人類偏好的微調演算法。它把傳統 RLHF 拆解成單一的二元交叉熵（Binary Cross-Entropy）風格損失函數，**無需獨立訓練 Reward Model、也不需執行不穩定的 PPO 強化學習**，即可直接用 `(prompt, chosen, rejected)` 偏好資料對完成對齊訓練。

在 [LLM Fine-Tuning: Reinforcement Learning from Human Feedback](../../ai-concept/llm-fine-tuning-rlhf/) 一文中，我們介紹了大型語言模型 (Large Language Model, LLM) 訓練的三個步驟： Self-Supervised Pre-Training、Supervised Fine-Tuning 和 Reinforcement Learning from Human Feedback (RLHF)。

本篇文章所要分享的論文 [DPO (Direct Preference Optimization)](https://arxiv.org/abs/2305.18290) 是一篇被收錄於 NeurIPS 2023 的論文，主要針對第三階段 RLHF 的訓練流程進行改善，提出一個更有效率的訓練方法。

小提醒：在閱讀本篇文章之前，請先務必完全了解 [RLHF 的概念](../../ai-concept/llm-fine-tuning-rlhf/)！

## 為什麼需要 RLHF？

在說明 RLHF 的問題之前，我們先複習一下，為什麼 LLM 的訓練還需要經過 RLHF 呢？

主要是因為 LLM 經過 Self-Supervised Pre-Training 之後，他成為了一個名副其實的「接龍大師」，給定一個 Prompt 它的輸出會有千千萬萬種。當我們問 LLM 一個問題時，即使他知道所有可能的答案，他也不知道人類 Prefer 的是哪一種。

換句話說，根據不同的情境我們會希望 LLM 輸出其中一種滿足人類偏好 (Preference) 的答案，因此我們會需要對 Pre-trained LLM 進行 Preference Learning！

目前主流的 LLM Preference Learning 主要是第二階段的 Supervised Fine-Tuning 再加上第三階段的 RLHF，然而 RLHF 訓練的複雜性與不穩定性，使得一般人很難有效率的對 LLM 進行 RLHF 訓練。因此，本篇論文主要是針對 RLHF 訓練階段的問題，提出一種新的訓練方法「DPO」。

## RLHF 有什麼問題？

{{< image src="rlhf-equation.png" alt="RLHF 目標函數公式，最大化策略模型回應的期望獎勵，並減去以 beta 加權的策略模型與參考模型之間的 KL 散度" caption="RLHF 中的最佳化問題" >}}

接著，我們來聊聊 RLHF 訓練階段中的問題。上圖呈現的是 RLHF 階段，需要處理的最佳化問題。在這個階段其實就是要訓練 LLM「最大化 Reward」且同時受到「KL Divergence 的限制」。可以發現兩個問題：

1.  我需要透過事先收集好的 Preference Dataset 訓練一個 Reward Model
2.  我們需要透過 RL 演算法（例如：Proximal Policy Optimization, PPO）讓 LLM 透過最大化 Reward 的過程來學習正確的輸出

## DPO：Direct Preference Optimization

在 DPO 的方法中其實就是試圖解決上述兩個問題：

1.  我們可不可以省去建立 Reward Model 的步驟，直接利用 Preference Dataset 訓練 LLM，讓訓練過程更有效率？
2.  我們可不可以使用 Supervised Learning 方法而非 Reinforcement Learning，來降低模型訓練過程的不穩定性？

而提出了一個新的 Loss Function：

{{< image src="dpo-equation.png" alt="DPO 損失函數公式：對「beta 乘以策略模型與參考模型在獲勝回應上的對數比值」減去「同樣在落敗回應上的對數比值」取 log-sigmoid 後的負期望值" caption="DPO Loss Function" >}}

從 DPO Loss Function 可以發現，給定一個 Preference Dataset 並抽樣出一個 Sample 包含 Prompt (\(x\))、Winning Response (\(y_{w}\)) 與 Losing Response (\(y_{l}\))；基於 Prompt (\(x\))，模型 (\(\pi_{\theta}\)) 必須學習讓 Winning Response (\(y_{w}\)) 出現的機率愈高，並讓 Losing Response (\(y_{l}\)) 出現的機率愈小。

這個過程其實就相當於在原來的 RLHF 中，模型要學習輸出 Winning Response 來得到比較大的 Reward（避免輸出 Losing Response 因為得到的 Reward 也會比較小）。

此外，你還可以看到減號的前項與後項都分別除以參考模型 (\(\pi_{ref}\)) 生成相對應的 Response 的機率，這呼應了原來的 RLHF 中的 KL-Divergence 限制（不希望模型（\(\pi_{\theta}\)）在學習的過程中，和原來的自己（\(\pi_{ref}\)）差異太大）。

最後，也可以發現在 DPO 的訓練過程，模型做的是 Supervised Learning 而非 Reinforcement Learning，也不需要 Reward Model 的輔助，這不僅能夠提升模型訓練時的穩定性，也能夠降低訓練過程所需要的算力。

在 DPO 的原始論文中，作者有清楚的說明如何從原來的 RLHF 最佳化過程推導出 DPO 的最佳化方式，有興趣的讀者務必讀一讀這篇論文。此外，從論文的實驗上以及 [Hugging Face](https://huggingface.co/blog/alvarobartt/notus-7b-v1) 中都可以看到 DPO 方法的有效性，這邊也就不再贅述。

## DPO vs PPO（RLHF）vs GRPO 比較

**簡短結論**：如果手上已有靜態的人類／LLM 偏好資料對 `(chosen, rejected)` 且算力有限，優先選 **DPO**；若需要線上互動探索或複雜獎勵函數，選 **PPO**；若任務有可自動驗證的客觀對錯（如數學、程式碼推理），**GRPO** 以群組相對優勢省去 Critic 模型，是 2025–2026 推理模型的主流選擇。

| 比較維度 | PPO（傳統 RLHF） | DPO（Direct Preference Optimization） | GRPO（Group Relative Policy Optimization） |
|---|---|---|---|
| **是否需要 Reward Model** | 需要（獨立訓練與推論） | **不需要**（隱式獎勵直接內嵌於策略機率比） | 可選（多搭配規則／可驗證獎勵 Verifier） |
| **是否需要 Critic / Value Model** | 需要（記憶體額外負擔大） | **不需要** | **不需要**（改用同 Prompt 多組輸出的平均當基線） |
| **訓練範式** | Online RL（需即時取樣生成） | **Offline Supervised-style**（直接吃靜態偏好資料） | Online RL（每個 Prompt 取樣一組回應比較） |
| **GPU 記憶體需求** | 最高（Policy + Ref + Reward + Critic） | **最低**（僅 Policy + Ref，搭配 LoRA 可更省） | 中等（Policy + Ref + 輕量 Verifier） |
| **訓練穩定度與調參難度** | 較不穩定、超參數敏感 | **高**，收斂曲線類似監督式微調 | 中高，依賴取樣群組大小與獎勵設計 |
| **主要適用場景** | 開放式對話、需線上探索的複雜對齊 | 風格調整、安全對齊、算力受限的偏好微調 | 數學推導、程式生成等有客觀驗證標準的推理訓練 |

## DPO 實戰：使用 TRL `DPOTrainer` 與 \(\beta\) 調參重點

在實務上，透過 Hugging Face 的 `trl` 套件即可用不到 20 行程式碼啟動 DPO 訓練。資料集只需包含 `prompt`、`chosen`（較佳回應）與 `rejected`（較差回應）三個欄位：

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
    beta=0.1,                   # 控制偏離 Reference Model 的懲罰強度，常見範圍 0.1 ~ 0.5
    learning_rate=5e-7,         # DPO 學習率通常比 SFT 小 1~2 個數量級
    per_device_train_batch_size=4,
    gradient_accumulation_steps=4,
    num_train_epochs=1,
    bf16=True,
)

trainer = DPOTrainer(
    model=model,
    ref_model=None,             # 搭配 LoRA 或未指定時，TRL 會自動以初始權重作為參考模型
    args=training_args,
    processing_class=tokenizer,
    train_dataset=train_dataset,
)
trainer.train()
```

實作時有三個最常影響效果的細節：
1. **先做 SFT 再做 DPO**：原始論文假設參考模型 \(\pi_{\text{ref}}\) 已在目標任務分佈內，直接對 Base Model 跑 DPO 容易因分佈落差導致輸出退化。
2. **\(\beta\) 的直覺意義**：\(\beta\) 越大，模型被綁在 \(\pi_{\text{ref}}\) 附近的約束越強（較保守、不易亂講話但風格改變較小）；\(\beta\) 越小，模型會更激進拉開 \(y_w\) 與 \(y_l\) 的差距，過小時容易過擬合偏好資料。實務多從 `0.1` 開始測試。
3. **監控 `rewards/margins` 與 `chosen` log-prob**：DPO 常見陷阱是 `chosen` 和 `rejected` 的機率**同時下降**（只是 `rejected` 掉得更快，margin 看似上升但生成品質崩壞）；若遇到此現象，應降低學習率或檢查資料品質。

## 常見問題（FAQ）

### 1. DPO 和 SFT（監督式微調）可以互相取代嗎？
不行，兩者互補。SFT 教模型「學會任務格式與領域知識」（正向示範），DPO 則透過「好回應 vs 壞回應」的對比訊號抑制幻覺、冗長或不符合偏好的回答。標準管線通常是 **Pre-training → SFT → DPO**。

### 2. 什麼情況下 DPO 會輸給 PPO 或 GRPO？
DPO 屬於 **Offline** 方法，只能從預先準備好的固定資料對學習，無法在訓練中「自己生成新解法並即時拿到環境回饋」。因此遇到需要多步試錯與驗證的任務（如數學競賽題、單元測試驅動的寫程式），Online RL（PPO／GRPO）通常能達到更高的上限；此外若偏好資料集分佈與 SFT 模型差異過大（Out-of-Distribution），DPO 也容易過擬合。

## 結語

在本篇文章中，我們簡單介紹了 [DPO：Direct Preference Optimization](https://arxiv.org/abs/2305.18290) 的概念，說明他如何兼顧 RLHF 的優勢，並且改善了 RLHF 訓練的不穩定性與低效率的問題。理解了 DPO 後，不知道你心中有沒有這樣的疑問：雖然 DPO 不用建立 Reward Model，也可以透過 Supervised Learning 方式來直接優化模型，但是仍然需事先建立 Preference Dataset。

我們都知道 RLHF 中用來訓練 Reward Model 的 Preference Dataset 是需要投入很多人力與時間來建立的高成本資料集，我們有沒有可能進一步改善 DPO，避免 Preference Dataset 的建立呢？

是的！在 2024 年 1 月份，就有許多論文（[Self-Play Fine-Tuning Converts Weak Language Models to Strong Language Models](https://arxiv.org/abs/2401.01335)、[Self-Rewarding Language Models](https://arxiv.org/abs/2401.10020)）被上傳到 Arxiv 上，正是希望透過一些技巧避免 Preference Dataset 的建立。[SENSE](../sense/) 就是這個想法很好的應用案例，它利用強弱 LLM 合成 Text-to-SQL 的 Preference Dataset，而不是依賴人工標注。
