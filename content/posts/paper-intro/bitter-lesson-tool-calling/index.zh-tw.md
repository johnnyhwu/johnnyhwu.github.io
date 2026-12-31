---
title: "JSON Tool Calling vs. 程式碼呼叫工具：一篇評測論文教我們的，是怎麼測而不是誰贏"
subtitle: "拆解 14 個模型、BFCL v4 與三個消融實驗：看穿 \\n 逃逸 Bug、Echo-Return 盲點與 6 條可遷移的 Agent 評測設計原則"
date: 2026-12-31
lastmod: 2026-12-31
draft: false
difficulty: 3
url: "paper-intro/:contentbasename"
description: "深度審計《The Bitter Lesson of Tool Calling》（arXiv:2608.06370v1）：14 模型 BFCL v4 與連鎖、高扇出、上下文汙染消融實測。附互動式 14 模型 Bug 過濾器、高扇出成本交叉點模擬器與 6 條 Agent 評測與選型準則。"
categories: ["paper-intro"]
tags: ["Agent Harness", "Evaluation", "Benchmark", "Coding Agent"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

> **論文資訊**：*The Bitter Lesson of Tool Calling*（[arXiv:2608.06370](https://arxiv.org/abs/2608.06370)）· 14 模型跨 20 個月世代、BFCL v4 子集與三個消融實驗

如果你的 Agent 系統需要呼叫外部工具，現行業界標準做法幾乎都是同一套：讓模型輸出結構化的 JSON，描述要呼叫哪個函式、帶什麼參數。但這幾年另一派做法也逐漸成形：讓模型直接寫一段 Python script 去呼叫工具，也就是 **Programmatic Tool Calling（PTC）**，CodeAct、smolagents 與 Cloudflare Code Mode 都是這個路線的代表。

《The Bitter Lesson of Tool Calling》這篇論文（arXiv:2608.06370v1）想把這兩種介面拿去正面對打：找來 14 個模型、跑 BFCL v4 這個業界常用的 function-calling benchmark，外加三個消融實驗。聽起來很像一篇扎實的系統性實測，但仔細拆開數據會發現，好幾個 headline 結論其實是**同一個 `\n` 逃逸字元軟體 bug 造成的假訊號**，摘要宣稱的關鍵數字在正文裡也找不到支撐資料。

這篇文章前半段會照論文順序走一遍實驗設計與數據，把哪裡站得住腳、哪裡站不住腳講清楚（附上可親手過濾 Bug 模型的互動瀏覽器與高扇出成本模擬器）；後半段則抽出 **6 個獨立於這篇論文對錯之外、單獨拿出來都值得學的 Agent 評測與選型觀念**。

{{< kpi-grid cols="4" >}}
{{< kpi label="受 \\n 逃逸 Bug 拖累的模型" value="3 / 14" tone="rose" >}}
GPT-4o、GPT-4.1、GPT-5.4-mini 的 PTC 準確率各重挫 19.8–26.9 pp，屬同一軟體 bug 假訊號。
{{< /kpi >}}
{{< kpi label="高扇出 Token 損益平衡點" value="N ≈ 26" tone="blue" >}}
並行呼叫少於 26 次時 JSON 較省；超過 26 次後 PTC 反超（N=48 時 3,535 vs 5,097 tokens）。
{{< /kpi >}}
{{< kpi label="Sonnet 5 JSON 結構性斷崖" value="N = 70 → 72" tone="amber" >}}
單一模型實測：N≤70 為 100%，N=72 跌至 75%，N=100 直接歸零；PTC 維持 100%。
{{< /kpi >}}
{{< kpi label="摘要 18.8% 連鎖優勢" value="正文缺數據" tone="emerald" >}}
摘要宣稱鏈長 ≥12 差距達 18.8%，但 §4.2 僅呈現聚合表，無按鏈長分組的支撐資料。
{{< /kpi >}}
{{< /kpi-grid >}}

## 兩種工具呼叫範式：JSON vs. 程式碼（PTC）

{{< image src="fig1-paradigm-comparison.png" alt="JSON tool calling 與 Programmatic Tool Calling（PTC）兩種主要範式的流程對照，右側另有檔案系統探索作為次要對照組。" caption="圖 1｜JSON tool calling 與 Programmatic Tool Calling（PTC）的流程對照。（來源：原始論文 Figure 1）" >}}

**JSON tool calling**（現行標準做法）每一輪只能往前推一步：

1. System prompt 內嵌所有工具的 JSON schema。
2. LLM 第一輪輸出呼叫 `f1` 的 JSON 物件。
3. Tool runtime 執行 `f1`，把結果塞回對話歷史。
4. LLM 第二輪讀到 `f1` 回傳值，再輸出呼叫 `f2` 的 JSON 物件。
5. 每多一次函式呼叫，就多花一次 LLM 推論往返——這是此範式天生的延遲與成本結構。

**Programmatic Tool Calling（PTC）** 則是把多步操作壓進單次腳本：

1. System prompt 內嵌一份帶型別註記的 Python stub module，每個工具對應一支簽名一致的 stub 函式。
2. LLM 只寫「一次」Python script，import 該 module 並在同一支腳本內把所有需要的函式呼叫寫完。
3. Agent loop 將腳本丟進 shell subprocess 執行，Scorer 解析 stdout 抽出函式名稱與參數。
4. **Stop middleware** 攔截下一次模型呼叫，強制終止整個 agent loop（後面會解釋它為何是公平比較的關鍵）。

以論文 Appendix B.1「求底 10、高 5 的三角形面積」為例，工具 stub 與模型輸出的腳本分別長這樣：

```python
# System prompt 內嵌的 typed stub
def calculate_triangle_area(
    base: int, height: int,
    unit: str | None = None) -> dict:
    return _rpc.call('calculate_triangle_area',
        base=base, height=height, unit=unit)
```

```python
# 模型輸出的 PTC script
from stubs import calculate_triangle_area
result = calculate_triangle_area(base=10, height=5)
print(__import__('json').dumps(result))
```

Subprocess 印出 `{"calculate_triangle_area": {"base": 10, "height": 5}}`，評分程式只核對函式名稱與參數是否符合 ground truth——這個評分機制本身藏著一個關鍵前提，後面〈真正值得帶走的六個觀念〉會拆開談。

## 讀懂數據前必知的三件事

- **BFCL v4（Berkeley Function-Calling Leaderboard）**：業界常用的 tool-calling 準確度基準，本文抽取 309 筆跨 8 類別的代表性子集。
- **95% Wilson 信賴區間（Wilson CI）**：在小樣本或接近 0%／100% 時比常態近似更準的比例信賴區間。這篇的三個消融實驗各自只有 31 到 52 筆樣本，半寬可高達 ±16.6%，單一模型的些微小幅勝負其實都在誤差範圍內。
- **`\n` 逃逸字元 Bug**：部分模型在輸出多行 Python 腳本時，把換行寫成字面上的兩個字元 `\` 與 `n`，而不是真正的斷行符號。這種腳本送進 shell subprocess 直接報語法錯誤、整題算 0 分。受影響的三個模型是 **GPT-4o、GPT-4.1、GPT-5.4-mini**——記住這三個名字，後面幾乎每張表都會再撞見它們。

## 實驗設計與主要結果：世代演進還是軟體 Bug？

論文評估了 14 個模型，橫跨 2024 年 11 月至 2026 年 7 月共 20 個月，全部以 temperature 0 執行：Anthropic 5 個（Haiku 4.5、Sonnet 4.5、Sonnet 4.6、Opus 4.8、Sonnet 5）與 OpenAI 9 個（GPT-4o、GPT-4.1、GPT-5-nano、GPT-5、GPT-5.4-mini、GPT-5.4、GPT-5.6-Luna/Sol/Terra）。

{{< image src="table2-bfcl-main-results.png" alt="14 個模型在 309 筆 BFCL v4 子集上，JSON tool calling 與 PTC 準確率及 95% Wilson 信賴區間對照表。" caption="表 1｜主要結果：14 模型在 309 筆 BFCL v4 子集上的準確率（%）。（來源：原始論文 Table 2）" >}}

你可以直接用下面的互動瀏覽器勾選「排除 3 個受 `\n` 逃逸 Bug 影響的模型」，親眼看看整體平均差距怎麼在一秒內反轉，並切換分頁測試高扇出下的 Token 損益平衡點：

{{< widget name="tool-calling-explorer" title="14 模型 BFCL 數據過濾器與高扇出成本模擬器" hint="勾選排除 \\n Bug 模型觀察平均翻轉；切至第二頁拖動並行數 N 看交叉點與斷崖" >}}

拆開來看，原本崩盤的三個模型（GPT-4o −26.9 pp、GPT-4.1 −19.8 pp、GPT-5.4-mini −24.3 pp）全都是 `\n` 逃逸字元 bug 受害者。這不是「PTC 範式對這些模型無效」，而是單一編碼 bug 讓整題直接吃鴨蛋。排除這三個之後，**Anthropic 全世代打平或小贏；OpenAI 則是最新三個 GPT-5.6 全面大贏（+4.2 到 +10.6 pp），其餘持平或小贏**。

{{< image src="fig2-accuracy-by-generation.png" alt="OpenAI 與 Anthropic 兩大陣營的 JSON tool calling 與 PTC 準確率隨模型世代變化的並排折線圖。" caption="圖 2｜準確率隨模型世代變化：OpenAI 歷經數代才追上並反超，Anthropic 從早期即維持齊平。（來源：原始論文 Figure 2）" >}}

## 三個消融實驗：連鎖呼叫、高扇出與上下文汙染

### 消融一：連鎖呼叫（\(n=52\)，鏈長 2–20）

{{< image src="table3-chaining-ablation.png" alt="連鎖呼叫消融實驗（n=52，鏈長 2 到 20）各模型 JSON 與 PTC 準確率對照表，GPT-4.1 標記逃逸字元崩盤。" caption="表 2｜連鎖呼叫消融：JSON tool calling vs. PTC 準確率（%）。（來源：原始論文 Table 3）" >}}

排除 GPT-4.1 的 `\n` bug 異常值（40.4%）後，其餘 13 個模型是 **6 勝 6 敗 1 平**，且多數 95% CI 互相重疊，完全看不出哪種範式在連鎖呼叫上有系統性準確率優勢。

{{< admonition type="warning" title="摘要與正文之間的數據落差" >}}
論文摘要與 Introduction 宣稱「PTC 在連鎖呼叫上的優勢隨鏈長增加擴大，鏈長 \(\ge 12\) 時達到 18.8% 的絕對差距」，但全文找不到任何按鏈長分組的表格或圖表去支撐這個數字；§4.2 只呈現把鏈長 2 到 20 混在一起的聚合表。讀這類論文時，凡是摘要有精確數字卻在正文找不到對應表格的宣稱，都應視為未驗證。
{{< /admonition >}}

延遲面倒是有個扎實發現（§5.3）：14 個模型中有 13 個在 PTC 下完成時間約為 JSON baseline 的一半（省掉逐輪等回傳的網路與推論往返）；唯一例外是 GPT-5，其 PTC 延遲反而是 baseline 的 2.8 倍，論文歸因於其 reasoning 輸出大幅拉長、吃掉了省下的回合數。

### 消融二：高扇出下的結構性崩潰（\(n=32\)，扇出 7–48）

{{< image src="table4-parallelism-ablation.png" alt="高扇出消融實驗（n=32）各模型準確率對照表，多數模型兩邊皆達 100%。" caption="表 3｜高扇出消融：\(n=32\)，扇出數 7 至 48。（來源：原始論文 Table 4）" >}}

在 7 到 48 的主表裡，多數模型兩邊都接近滿分。真正有價值的發現藏在 §5.2 的極端探測：作者只對 **Claude Sonnet 5 一個模型**，把扇出數推高到 \(N = 60, 70, 72, 75, 100\)：

- **JSON tool calling**：enumeration accuracy 在 \(N \le 70\) 維持 100%，到 \(N = 72\) 驟降至 75%，\(N = 100\) 直接歸零——這是**結構性斷崖**，而非平滑衰退。
- **PTC**：在 \(N = 72\) 與 \(N = 100\) 依然維持 100%，因為迴圈或 `asyncio.gather` 不受單次回應列出 \(N\) 個 JSON 物件的長度限制。

這是整篇論文最站得住腳的發現，但務必守住邊界：**它只在 Sonnet 5 單一模型上量到**（論文自己也註記 GPT-5.6-Sol 在 \(N=100\) 並未崩潰），因此只能算「已觀察到的結構性風險」，不能外推成所有模型通則。

另一個實用的工程數字是 **Token 成本損益平衡點 \(N \approx 26\)**：當 \(N < 26\)，PTC 因為 System prompt 必須夾帶整份 Python stub 原始碼（固定開銷），反而較貴；當 \(N > 26\)，JSON 的總 token 消耗反超（例如 \(N=30\) 時 JSON 3,559 vs. PTC 3,380 tokens；\(N=48\) 時 JSON 5,097 vs. PTC 3,535 tokens）。

### 消融三：上下文汙染（\(n=31\)，Filtered vs. Flood）

{{< image src="table5-context-rot-ablation.png" alt="上下文汙染消融實驗（n=31）比較 JSON、PTC 與 Arg 三種範式從 Filtered 到 Flood 128 工具的準確率變化。" caption="表 4｜上下文汙染消融：僅放相關工具（Filtered）vs. 塞滿 128 工具（Flood）。（來源：原始論文 Table 5）" >}}

在 128 個工具（含大量無關誘餌）的 Flood 情境下，JSON 平均小跌 2.3 pp，論文自創的第三對照組 **Arg（filesystem-discovery）** 暴跌 32.0 pp，而 PTC 平均竟然反升 +5.5 pp。但仔細看數字會冒出兩個問號：

1. **Arg 基準線本身就不公允**：在零雜訊的 Filtered 條件下，Arg 就已經落後 JSON 約 30 個百分點，而且全文沒交代 Arg 的具體實作細節，很難把它的失敗單純歸因於「雜訊導航困難」。
2. **PTC 的 +5.5 pp 進步由 Bug 模型主導**：漲幅最大的三個模型恰好是 **GPT-5.4-mini（+35.5）、GPT-4o（+22.6）、GPT-4.1（+12.9）**——正是受 `\n` 逃逸 bug 影響的那三顆。論文並未排除「Flood 提示長度改變了換行輸出機率」的混淆因素。

{{< fold "論文 §7 自陳的四項限制" "info" >}}
1. **Echo-return stub**：BFCL v4 測的是參數序列化正確性，不是端到端工具執行結果。
2. **消融樣本數小**：三個消融各只有 31–52 筆，95% CI 很寬，僅能觀察跨模型整體趨勢。
3. **標籤雜訊**：獨立審計（Vaghasiya et al., 2026）曾指出 BFCL v4 的 LLM-judge 與人類有 20% 分歧；本文改採確定性字串比對繞過 LLM-judge，但 ground-truth 標籤本身仍可能有雜訊。
4. **固定輸入開銷**：連鎖消融中 PTC 消耗了 1.5 倍 input tokens，這個劣勢要到高扇出才反轉。
{{< /fold >}}

## 真正值得帶走的六個觀念

老實說，如果只問「PTC 到底贏沒贏 JSON」，這篇論文因為 bug 混雜與數據缺口，給不了一個乾淨答案。但它的實驗設計與失誤留下的 **6 個評測與架構觀念**，完全獨立於這篇論文的可信度，非常值得帶回自家系統：

### A. Benchmark 測的是「格式對不對」，不是「任務做完了沒」

BFCL 這類基準的 ground truth 是預先定義好的「函式名稱＋參數」配對，評分靠字串或結構比對，**完全不驗證工具真的執行後算出什麼**。這能讓基準便宜、可重現，但也意味著所有 BFCL 分數量的都是「呼叫格式正確性」，不是端到端解題能力。

### B. Echo-Return Stub 讓連鎖呼叫其實在考「模型心算」

論文用的工具 stub 不做真正運算，只把傳進來的參數原封不動包回來（例如傳 `radius=7`，只回 `{"circumference": {"radius": 7}}`，不會回 43.98）。在「用 `f1` 結果當 `f2` 參數」的連鎖任務裡，既然 `f1` 沒算給它，模型唯一能過關的方式就是靠自己心算中繼值再填入 `f2`。這讓「多跳工具串接」測試悄悄變質成「模型數學＋簽名填充」測試。

*(註：論文對 JSON baseline 的中間回傳值是否同樣為 echo-return 並未用一句話寫死，但 Figure 1 圖說與 Appendix C 的跨範式共用工具描述均強烈指向兩邊共用同一套 stub。)*

### C. Stop Middleware：比較兩個系統前，先鎖死隱性資源

JSON 跑長度 \(n\) 的鏈需要 \(n\) 次 LLM turn；PTC 理論上 1 次 turn 就寫完。如果不加 **stop middleware**，讓 agent loop 在 subprocess 跑完後再問模型一次，PTC 就會多賺一次「看到真實 stdout 後自我修正」的免費機會，準確率提升就無法歸因於介面本身。比較任何兩個 Agent 架構時，都要先確認推論次數、時間、token 與修正機會是否已對齊——否則贏的往往只是「多花資源的那一邊」。

### D. Enumeration Accuracy vs. Aggregation Accuracy

在高扇出任務（「從 \(N\) 筆資料裡找出符合條件的 3 筆」）中，部分模型會偷懶跳過呼叫工具，直接用參數記憶吐出答案。如果只看最終答案對不對（aggregation accuracy），這種違規行為會拿滿分。論文改採 **enumeration accuracy**（是否真的發出全部 \(N\) 次工具呼叫）作為主指標——這是極好的設計：凡是模型能靠記憶繞過工具的場景，必須把「行為合規」與「結果正確」拆成兩個指標。

### E. 程式碼介面的武斷性，與可遷移的選型規則

像本文這種一次性 commit 的 PTC，強迫模型在看到真實結果之前，就把所有邏輯寫死成 `if/else` 與布林門檻。對於封閉、決定性的任務這是優勢；但遇到需要依真實回傳值做模糊權衡的開放任務，自然語言的多輪判斷反而更安全（若改用允許多輪反思的 code-agent，則會犧牲單次 turn 的效率紅利）。如果你想對照「給模型 8 個結構化工具 vs. 只給一個 Bash」在不同模型能力下的翻轉，可以搭配本站的 [Coding Agent Harness 設計實證](../harness-design-coding-agents/) 一起看。

| 任務性質 | 建議範式 | 原因 |
|---|---|---|
| 封閉式、明確對錯（數學、資料轉換、確定性 API 串接） | PTC（可一次性 commit） | 不需中途反思，程式碼的決定性是優勢 |
| 開放式、需權衡模糊標準、依賴真實中繼結果調整策略 | JSON tool calling 或多輪 PTC | 需在步驟間插入自然語言判斷，避免武斷二元化 |
| 高扇出、大量獨立且確定性的查詢或批次呼叫 | PTC | 迴圈不受單次回應長度上限限制（目前為單一模型證據） |

### F. 讀 Benchmark 論文的三個防雷習慣

1. **先拆解聚合數字，再相信 Headline**：看到「11/14 模型打平或超車」先問變異從哪裡來，別讓 3 個共吃同一個軟體 bug 的異常值左右判讀。
2. **區分「世代效應」與「廠牌效應」**：若差距沿著發布時間軸收斂（如圖 2 的 OpenAI 曲線），背後多半是訓練資料演進或特定編碼 bug，而不是某廠牌天生不適合某架構。
3. **把「結構性斷崖」當作預設風險去測**：像 \(N=70 \to 72\) 突然崩盤的斷崖，往往代表系統撞上某個硬上限（回應長度或長列表注意力）。上線任何高並行 Agent 前，主動掃出自己的斷崖門檻，不要假設效能會平滑衰退。

## 結語

《The Bitter Lesson of Tool Calling》本身因為 `\n` bug 與正文數據缺口，無法給出「PTC 全面勝過 JSON」的乾淨結論。但把它當成一份實驗設計解剖教材來讀，卻能一口氣帶走 Echo-return 盲點、Stop middleware 控制變因、Enumeration vs. Aggregation 拆指標、以及程式碼介面選型矩陣這六把實戰尺規——下次再看到任何一篇「新介面碾壓舊標準」的 benchmark 論文，先拿這幾把尺量一遍，通常會看到完全不同的真相。
