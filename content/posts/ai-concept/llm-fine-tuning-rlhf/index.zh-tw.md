---
# weight: 1
title: "SFT 是什麼？SFT、RLHF、DPO、GRPO 差異與 LLM 訓練三階段"
date: 2024-02-27
lastmod: 2026-12-21
draft: false
difficulty: 2
description: "SFT（監督式微調）是什麼？和 RLHF、DPO、GRPO、RLAIF 差在哪？本文從 LLM 訓練的三個階段講起，說明 RLHF 的 Reward Model 如何運作，並用一張比較表幫你依手上的資料選擇方法。"
featuredImage: "featured-image.jpg"

tags: ["Large Language Model", "Fine-Tuning", "LLM Alignment"]
categories: ["ai-concept"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "ai-concept/:contentbasename"
---

<!--more-->

## SFT 是什麼？

**SFT（Supervised Fine-Tuning，監督式微調）是拿「問題＋理想回答」的成對範例，繼續訓練已經預訓練好的大型語言模型（LLM），讓它從只會文字接龍，變成會照著指示回答。** 它是 LLM 訓練的第二階段，接在預訓練之後；後面通常再接 RLHF 或 DPO 這類偏好訓練，教模型在好幾個都說得通的回答裡，選出人類比較喜歡的那一個。

簡單來說，SFT 是直接給模型看正確答案，RLHF 則是告訴模型「你剛剛的回答有多好」。本篇文章會依序介紹 LLM 訓練的三個階段，把重點放在第三階段的 Reinforcement Learning from Human Feedback (RLHF)，最後再把 SFT、RLHF、DPO、GRPO 與 RLAIF 放在一起比較。只想看比較的話，可以直接跳到[比較表](#sft-vs-rlhf-vs-dpo-vs-grpo-vs-rlaif-比較)。

閱讀之前，建議先對 LLM 有基本的概念。

## LLM 訓練的 3 個階段

{{< image src="llm-training-stages.png" alt="LLM 訓練三階段流程圖：以網路文字進行自監督預訓練、以示範資料進行監督式微調，以及使用由人類比較資料訓練出的獎勵模型進行 RLHF，每個階段下方標註資料規模與代表模型" caption="LLM 訓練的三個步驟：Self-Supervised Pre-Training、Supervised Fine-Tuning 與 Reinforcement Learning from Human Feedback" >}}

如上圖所示，一個 Chat-Based LLM 的完整訓練流程通常會經過以上 3 個步驟：Self-Supervised Pre-Training、Supervised Fine-Tuning 與 Reinforcement Learning from Human Feedback。在每一個階段中都有一些需要特別留意的名詞：

*   第一階段 (Self-Supervised Pre-Training)：Pre-trained LLM
*   第二階段 (Supervised Fine-Tuning)：SFT LLM
*   第三階段 (Reinforcement Learning from Human Feedback)：Reward Model 與 Final Model

## 第一階段訓練：**Self-Supervised Pre-Training**

第一階段的訓練是 **Self-Supervised Pre-Training**，目的在於透過大量的 Unlabeled Data（通常是散播在網路上的這些文字）來訓練 LLM。訓練方式通常有兩種，一種稱為 Masked Language Modeling (MLM)，另一種稱為 Causal Language Modeling (CLM)。

MLM 任務其實就是「填空題」，我們會將一段句子中的某些 Token 遮蓋 (Mask) 掉，然後把這個句子輸入到 LLM 中，讓他去預測這些被遮蓋掉的 Token 是什麼。在 MLM 的過程中，LLM 將會學習理解句子中其他沒有被遮蓋的 Token 的意義，來預測被遮蓋掉的 Token。
 
另一方面，CLM 任務其實是「文字接龍」，我們給 LLM 看一段句子中的前 N 個 Token，然後希望他去預測第 N+1 個 Token。在這過程中，LLM 將會學習前 N 個 Token 的意義，然後預測第 N+1 個 Token 應該是什麼比較適合。
 
在上圖的 Self-Supervised Pre-Training 中，其實就是讓 LLM 透過大量的文本資料學習「文字接龍」(CLM)，經過第一階段訓練後的模型我們稱為 **Pre-trained LLM**。

## 第二階段訓練：Supervised Fine-Tuning

第二階段的訓練是 **Supervised Fine-Tuning**，既然是「Supervised」就可以知道這個階段的訓練需要用到「標籤」。在這個階段所使用的資料集，通常稱為 Instruction-Following Data 或是 Demonstration Data，格式通常為 [Prompt, Response]。

我們輸入 Prompt 到 LLM 中，訓練 LLM 輸出 Response。有些時候，這些 [Prompt, Response] 的訓練資料並沒有辦法單純從網路上爬取，就需要聘請人類來做標記，因此資料集的成本相對第一階段來得更高。 

為什麼 Pre-trained LLM 需要 Supervised Fine-Tune 在這些 [Prompt, Response] 的資料上呢？ 主要是因為 Pre-trained LLM 是一個「文字接龍」大師，給定一個 Prompt，它的回答可以有非常多種可能，因為以文字接龍的角度，這些 Response 都可以接在我們所給定的 Prompt 後面。

舉例來說，假設我們給 Pre-trained LLM 看的 Prompt 是「如何製作一塊披薩」，它的 Response 可能是「for 生日宴會」、「以及一份蛋糕」或是「第一步：你需要...」。 我們可以清楚地發現第三種回答方式才是我們「Prefer」的！

因此，在這個階段的訓練中，我們就是透過很多 [Prompt, Response] 的資料，來告訴 Pre-trained LLM 在這種 Prompt 底下，我們會比較「Prefer」什麼樣的 Response。 

這邊特別強調「Prefer」是因為在這個階段以及下一個階段 (Reinforcement Learning from Human Feedback) 的初衷都比較像是 Preference Learning，訓練 LLM 輸出一個人類 Preferred 的 Response，而不是要讓它學習新的 Knowledge（可以想成 LLM 該有的 Knowledge 在 Pre-training 階段已經學到了）。 經過這個階段訓練過後的 LLM，我們通常稱其為 **SFT LLM**。

SFT 也是最容易動手試的階段。用 Hugging Face 的 [TRL](https://huggingface.co/docs/trl/sft_trainer) 套件，最精簡的寫法如下：

```python
from datasets import load_dataset
from trl import SFTTrainer

trainer = SFTTrainer(
    model="Qwen/Qwen3-0.6B",
    train_dataset=load_dataset("trl-lib/Capybara", split="train"),
)
trainer.train()
```

它的 Loss 和預訓練一樣，都是預測下一個 Token 的 Cross-Entropy，不同的是資料：從網路上的原始文字，換成整理過的對話。實務上，這些範例夠不夠乾淨、風格一不一致，往往比數量更重要。

## 第三階段訓練：Reinforcement Learning from Human Feedback

第三階段的訓練是 **Reinforcement Learning from Human Feedback** 簡稱 RLHF。

{{< image src="instructgpt-sft.png" alt="人類品質評分 (Likert score) 對模型大小的折線圖，橫軸從 1.5B 到 175B 參數，顯示 InstructGPT 得分最高，依序高於監督式微調、加上提示的 GPT 與原始 GPT" caption="InstructGPT (SFT+RLHF) 的表現勝過 SFT Model" >}}

由上圖可以發現，若單從實驗結果來說的話，有經過的 RLHF 訓練的模型 (InstructGPT) 會比只有經過 Supervised Fine-Tuning 或 Self-Supervised Pre-training 的模型有更好的表現。

{{< image src="rlhf.png" alt="RLHF 概念示意圖：將提示輸入基礎模型產生 Response A 與 Response B，再由偏好模型評分，偏好 A 佔 61%、B 佔 39%，並將回饋迴圈回傳給基礎模型" caption="RLHF 概念" >}}

上圖呈現的是用 RLHF 來訓練 LLM 的示意圖：Base Model 就是經過第二階段訓練得到的 SFT LLM，而 Preference Model 就是 Reward Model。給予 SFT LLM 一個 Prompt，透過 Sampling 的方式得到多個不同的 Response。將這些 Response 輸入到 Reward Model，來為每一個 Response 評分（給予每一個 Response 一個 Reward）。

在 RLHF 中，我們希望透過 RL 演算法 (例如：Proximal Policy Optimization, PPO) 訓練 SFT Model 最大化其所獲得的 Reward。 你可以發現，在這個過程中 Reward Model 可以說是扮演著一個非常重要的角色，因為他會替 SFT LLM 的 Response 進行評分，而 SFT LLM 又會根據這些評分來更新自己，讓自己能夠得到最好的分數。

換句話說，如果 Reward Model 品質不好，那可以想像最後訓練出來的 LLM 勢必也會很糟。 所以說，Reward Model 是怎麼訓練的呢？我們首先釐清 Reward Model 的 Input、Output 與 Objective：

*   Input：一段文字（Prompt 和 Response 組成）
*   Output：一個數字（給予 LLM 的 Reward，就是這個 Response 的評分）
*   Objective：愈好的（Human Preferred） Response 就要給予愈大的 Reward；相反的，愈差的（Human Dispreferred） Response 就要給予愈小的 Reward

為了訓練出這樣的 Reward Model，我們需要建立一個 Preference Dataset:

{{< image src="preference-dataset.png" alt="Preference Dataset 範例表格，包含 prompt、winning_response、losing_response 三個欄位，並以一筆樣本示範" caption="Preference Dataset 範例" >}}

上圖呈現的 Preference Dataset 中的一個樣本：

根據一個 Prompt，我們會準備一個好的（Human Preferred 的） Response（winning\_response）與差的（Human Dispreferred 的） Response（losing\_response）。

我們會對 Reward Model 進行兩次輸入：第一次輸入是 Prompt 與 winning\_response 組成的文字，而我們得到一個 Reward (winning\_reward)；第二次輸入是 Prompt 與 losing\_response 組成的文字，而我們得到另一個 Reward (losing\_reward)。

我們希望 Reward Model 輸出的 winning\_reward 愈大愈好，而 losing\_reward 愈小愈好！

具體來說，就是希望 Minimize 以下這個 Loss Function：

{{< image src="reward-loss-function.png" alt="Reward Model 損失函數公式，等於獲勝回應與落敗回應之獎勵差值取 log-sigmoid 後的負期望值" caption="Reward Model 的 Loss Function" >}}

因為最前面有一個負號的關係，當 Reward Model 在 Minimize 這個 Loss Function 時，其實就是在 Maximize Sigmoid Function 中 winning\_reward 與 losing\_reward 的差值，進而讓 winning\_reward 更大、讓 losing\_reward 更小。

最後，因為 Reward Model 的品質相當重要，我們必須確保他至少有和 SFT LLM 一樣對文字的理解能力，因此通常會把原來的 SFT LLM 複製一份作為 Reward Model 的初始參數。

到這裡，相信你已經大致上明白 Reward Model 所扮演的角色以及他是如何被訓練出來的！有了 Reward Model，我們才可以對 SFT LLM 進行 RLHF 的訓練。在 RLHF 的訓練中，我們希望解決以下最佳化的問題：

{{< image src="rlhf-optimization.png" alt="RLHF 最佳化目標的數學公式，在最大化模型回應之獎勵模型分數的同時，透過 KL 散度懲罰項讓策略模型與參考模型保持接近" caption="RLHF 中的最佳化問題" >}}

從這個數學式子中，我們可以知道這個最佳化問題是希望找到一組 LLM 的參數 \(\pi_{\theta}\)，給定一個從 Dataset \(D\) 抽樣出來的 Prompt \(x\)，LLM \(\pi_{\theta}\) 會輸出一個 Response \(y\)：

*   第一項：而這組 [Prompt \(x\), Response \(y\)] 能夠讓 Reward Model 的輸出 \(r_{\phi}(x, y)\) 愈大愈好
*   第二項：此外，這個 LLM \(\pi_{\theta}\) 的輸出還要與 Reference LLM \(\pi_{ref}\) 的輸出保持接近，兩者的 KL Divergence 愈小愈好

第一項應該沒什麼問題，就是最大化所獲得的 Reward，然而第二項是什麼意思呢？

實際上，第二項的 KL Divergence 在 RLHF 這個階段扮演很重要的功能！

透過 KL Divergence，計算正在被訓練的 LLM \(\pi_{\theta}\) 與 Reference LLM \(\pi_{ref}\) 兩者輸出機率分佈的差距，而在 KL Divergence 前面加上一個負號，就是希望 \(\pi_{\theta}\) 與 \(\pi_{ref}\) 的距離不能差得太遠。所謂的 Reference LLM\(\pi_{ref}\) 其實就是經過第二階段 Supervised Fine-Tuning 後得到的 SFT LLM。

換句話說，KL Divergence 的引入正是為了避免 LLM\(\pi_{\theta}\) 為了 Maximize Reward 而去學到 Reward Hacking 的技巧 (例如：固定輸出某一種模式的 Response 都可以讓 Reward Model 輸出較大的 Reward，而沒有真的了解 Human Preferred 的 Response 是什麼)，使得 \(\pi_{\theta}\) 不斷地被大幅度更新，最後和原來的 \(\pi_{ref}\) 有了太大的差異。

## Reinforcement Learning from Human Feedback 為什麼能夠提升 Supervised Fine-tuned LLM 的表現？

為什麼 RLHF 能夠讓 LLM 有更好的表現？目前可能還沒有一個理論上的證明，但是從一個比較直觀的角度來解釋的話，你可以發現第三階段的 RLHF 和第二階段的 SFT 有一個很大的差異：

*   SFT：透過 Demonstration Data 告訴 LLM，看到目前這個 Prompt，輸出這個 Response 「才是正確」
*   RLHF：透過 Reward Model 告訴 LLM，看到目前這個 Prompt，輸出這個 Response「有多正確」

此外，在 RLHF 中，LLM 還會有機會輸出比較差的 Response，然後透過 Reward Model 得到比較差的 Reward，告訴 LLM 這個 Response 有多差。藉此，讓 LLM 有機會去學習什麼樣的 Response 是好的什麼樣是不好的。 最後，再補充說明 RLHF 中的 HF (Human Feedback)，正是用來表示 LLM 所得到的 Feedback 也就是 Reward 其實是來自 Human 的！因為訓練 Reward Model 的 Preference Dataset，正是根據 Human 的 Preference 而建立的。

## SFT vs RLHF vs DPO vs GRPO vs RLAIF 比較

**SFT 從示範答案學習；RLHF 與 DPO 從人類對不同回答的偏好學習；GRPO 則是替模型自己產生的回答打分數，再從分數學習。RLAIF 屬於另一個層次：它把評審從人換成 AI，可以搭配 RLHF，也可以搭配 DPO。** 多數訓練流程都是先做 SFT，再接其中一種。

| | SFT | RLHF（搭配 PPO） | DPO | GRPO | RLAIF |
|---|---|---|---|---|---|
| **從什麼資料學** | Prompt＋理想回答 | Reward Model 的分數（用人類偏好資料訓練而來） | Prompt＋一個較好與一個較差的回答 | 同一題取樣多個回答，各自得到分數 | 由 AI 標註的偏好資料 |
| **需要獨立的 Reward Model** | 不需要 | 需要 | 不需要 | 不一定，常用規則或檢查程式代替 | 看後面接哪種訓練方法 |
| **訓練時會產生新的回答** | 不會 | 會 | 不會，只用固定資料集 | 會，每題產生一組 | 看後面接哪種訓練方法 |
| **會用到的模型** | 1 個 | 最多 4 個：Policy、Reference、Reward、Value | 2 個：Policy、Reference | Policy 與獎勵來源，常再加 Reference；不需要 Value | 多一個負責標註的 AI |
| **主要成本** | 撰寫高品質回答 | 人工標註，加上不好調的 RL 訓練 | 收集偏好資料 | 大量取樣回答 | 確認 AI 評審沒有偏誤 |
| **擅長** | 格式、語氣、遵循指示 | 開放式問答的品質與安全性 | 低成本調整風格與偏好 | 數學、程式等能驗證對錯的任務 | 快速擴大偏好資料量 |

### DPO：不需要 Reward Model 的偏好訓練

[DPO（Direct Preference Optimization）](../../paper-intro/dpo/)用的偏好資料和 RLHF 同一種，但它直接拿這些資料訓練 LLM，Loss 的形式接近監督式學習。少了 Reward Model 與 RL 訓練，執行起來簡單很多。代價是模型只能從事先收集好的資料學習，沒辦法針對自己現在寫出來的回答得到回饋。Loss 的推導直覺、\(\beta\) 怎麼選，以及 `DPOTrainer` 的實作範例，都整理在 [DPO 論文介紹](../../paper-intro/dpo/)裡。

### GRPO：答案可以驗證時的選擇

GRPO（Group Relative Policy Optimization）出自 [DeepSeekMath 論文](https://arxiv.org/abs/2402.03300)，後來也用在 [DeepSeek-R1](https://arxiv.org/abs/2501.12948) 的訓練上。它會針對同一個 Prompt 取樣一組回答，分別打分數，再讓模型往「高於這組平均」的回答靠近。這個平均值取代了 PPO 需要的 Value Model，因此比較省記憶體。

遇到數學或程式題，分數可以直接由程式判斷：最後的數字對不對？單元測試有沒有通過？這種做法也常被稱為 RLVR（Reinforcement Learning with Verifiable Rewards）。

### RLAIF：換掉的是評審，不是演算法

RLAIF（Reinforcement Learning from AI Feedback）把 RLHF 裡的「HF」換成 AI，由另一個模型判斷哪個回答比較好。[Constitutional AI](https://arxiv.org/abs/2212.08073) 用一份明文寫下的原則實現了這個想法，[後續的比較研究](https://arxiv.org/abs/2309.00267)則發現，在摘要與對話任務上，它的效果和 RLHF 差不多。標註成本因此大幅下降，但評審的盲點也會一併傳給模型，例如偏好比較長的回答。

### 該選哪一種？

1. **手上有品質不錯的示範回答**：先做 SFT。如果效果已經夠用，就不必再往下做。
2. **模型會照指示回答，但語氣或判斷不對**：收集偏好資料，用 DPO。
3. **答案可以用程式驗證對錯**：在 SFT 模型上接 GRPO。
4. **追求開放式問答的品質，也有團隊能維護**：RLHF 搭配 PPO 彈性最大，門檻也最高。
5. **沒有預算做足夠的人工標註**：用 RLAIF 產生偏好資料，再由人抽查。

## 常見問題（FAQ）

### SFT 就是 Fine-Tuning 嗎？

SFT 是 Fine-Tuning 的其中一種。只要是在預訓練模型上繼續訓練，都可以叫 Fine-Tuning，DPO 與 RLHF 也算在內。不過平常大家說「我微調了一個 LLM」，指的多半就是 SFT。

### SFT 和 LoRA 有什麼不同？

兩者回答的是不同的問題。SFT 說的是「模型從什麼資料學」，LoRA 說的是「更新哪些參數」：只訓練額外加上去的一小部分，而不是整個模型。所以可以用 LoRA 做 SFT，也可以用 LoRA 做 DPO 或 GRPO。

### 可以跳過 SFT，直接做 RLHF 或 DPO 嗎？

技術上可以，但從 Base Model 開始的話通常不建議。RLHF 與 DPO 是在修整模型已經做得到的行為；如果它還不會用正確的格式回答問題，就很難有好的回答可以獎勵。要是你一開始用的就是 Instruct 版模型，SFT 這一步等於別人已經幫你做完了。

## 參考資料

*   [Training language models to follow instructions with human feedback](https://arxiv.org/abs/2203.02155)（InstructGPT 論文）

*   [RLHF: Reinforcement Learning from Human Feedback](https://huyenchip.com/2023/05/02/rlhf.html) （非常推薦閱讀的好文！）
*   [How RLHF Preference Model Tuning Works (And How Things May Go Wrong)](https://www.assemblyai.com/blog/how-rlhf-preference-model-tuning-works-and-how-things-may-go-wrong/)
*   [RLHF Reward Model Training](https://medium.com/towards-generative-ai/reward-model-training-2209d1befb5f)
