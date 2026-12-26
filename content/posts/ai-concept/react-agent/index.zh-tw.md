---
title: "ReAct Agent 是什麼？Thought、Action、Observation 迴圈與 CoT 差異、常見失敗模式"
subtitle: "從 Yao et al. 原論文的推理＋行動迴圈，一路講到 Function Calling、Coding Agent Harness，以及卡迴圈、幻覺觀察與上下文膨脹三種失敗"
date: 2026-12-26
lastmod: 2026-12-26
draft: false
difficulty: 2
url: "ai-concept/:contentbasename"
description: "ReAct Agent 是什麼？用 Yao et al.（ICLR 2023）原論文拆解 Thought → Action → Observation 迴圈、ReAct vs Chain-of-Thought 的差別，再看它如何演進成 Function Calling 與 Claude Code 這類 Coding Agent Harness，以及卡迴圈、幻覺觀察、上下文膨脹三種失敗模式與對策，附 ReAct 迴圈逐步模擬器。"
categories: ["ai-concept"]
tags: ["ReAct", "Single-Agent", "Agent Harness", "Prompting"]
featuredImage: "cover.png"
featuredImagePreview: "cover.png"
toc: true
math: true
---

接手一個陌生的 repo，你問聊天機器人：「這個專案的 Pydantic 是 v1 還是 v2？」它會很有自信地回答「現在大多數專案都用 v2，請改用 `model_validate()`」。聽起來很合理，但它從頭到尾沒打開過 `pyproject.toml`。換成 Claude Code 這類 coding agent，第一個反應通常是：先讀檔，看到 `pydantic>=1.10,<2`，再告訴你維持 v1 寫法。

這兩種反應的差別，就是 2022 年一篇論文的核心主張：**讓語言模型「一邊想、一邊查」，推理才會有東西可以抓**。這篇論文叫 ReAct，今天幾乎所有 AI Agent 的骨架都是它的後代。這篇從原論文的迴圈講起，看它和 Chain-of-Thought 差在哪、如何長成今天的 Function Calling 與 Coding Agent Harness，最後拆三個你一定會遇到的失敗模式。

{{< kpi-grid cols="4" >}}
{{< kpi label="純 CoT 失敗案例中屬於幻覺" value="56%" tone="rose" >}}
原論文 HotpotQA 人工分析：ReAct 失敗案例中的幻覺是 0%。
{{< /kpi >}}
{{< kpi label="ALFWorld 成功率（最佳一次）" value="71% vs 45%" tone="emerald" >}}
ReAct 對照只行動、不推理的 Act，同一組提示例子。
{{< /kpi >}}
{{< kpi label="ReAct 失敗中屬於推理錯誤" value="47%" tone="amber" >}}
包含重複先前想法與動作、跳不出來的迴圈。
{{< /kpi >}}
{{< kpi label="迴圈的三個欄位" value="T → A → O" tone="blue" >}}
Thought 與 Action 由模型寫，Observation 必須由環境寫。
{{< /kpi >}}
{{< /kpi-grid >}}

---

## ReAct Agent 是什麼？

**ReAct（Reasoning + Acting）是一種讓大型語言模型交錯產生「推理」與「行動」的 Agent 設計：模型先寫一段 Thought 決定下一步，再發出 Action 呼叫工具，環境把結果當作 Observation 貼回來，模型據此繼續推理，直到給出答案。** 它來自 Yao 等人 2022 年的論文〈ReAct: Synergizing Reasoning and Acting in Language Models〉（ICLR 2023），是今天多數 AI Agent 迴圈的原型。

這裡的 ReAct 和前端框架 React 沒有關係。名字裡的大寫 A 就是在提醒你：Re 是 Reasoning，Act 是 Acting。

一句話記住它的分工：

- **Thought**：模型的內心話，用自然語言拆解問題、決定下一步要查什麼、讀到結果後更新判斷。
- **Action**：模型發出的工具呼叫，例如搜尋、讀檔、執行指令。
- **Observation**：工具或環境回傳的真實結果，由程式貼進上下文，不是模型寫的。

## ReAct 想解決什麼：只會想的模型，和只會做的模型

在 ReAct 之前，研究者讓語言模型處理需要外部知識或多步操作的任務，大致有兩條路，而兩條都缺一角。

**第一條是只推理。** Chain-of-Thought（CoT）讓模型先寫出逐步推理再回答，在數學與常識推理上效果很好。問題是這些推理全都發生在模型腦中：它用的知識來自訓練資料，沒辦法查證，也沒辦法更新。推理鏈越長，前面一個錯誤的事實就會被後面的步驟越放越大。論文把這叫做推理過程沒有「接地」（grounded），結果就是事實幻覺。

**第二條是只行動。** 另一派工作讓模型直接輸出動作序列，例如在網頁或文字遊戲裡點擊、搜尋、移動。這種做法有和環境互動，但模型沒有空間停下來想：它不會先拆解目標、不會追蹤自己做到哪一步、也不會在結果不如預期時改變計畫。任務一長，就容易做一做忘了目標。

ReAct 的觀察是：人類做事時這兩件事本來就交錯發生。你在廚房做菜，會想「洋蔥切好了，下一步要熱鍋」，打開櫃子發現沒有醬油，再想「那改用鹽」。**推理幫行動訂計畫、處理例外；行動幫推理取得新資訊。** 把兩者交錯放進同一條軌跡，就是 ReAct。

## Thought → Action → Observation 迴圈怎麼運作

### 一條 ReAct 軌跡長什麼樣

原論文在知識型任務上只給模型三個動作，背後是一個簡單的 Wikipedia API：

| 動作 | 作用 |
|---|---|
| `search[entity]` | 回傳該條目頁面的前 5 句；找不到時回傳最相近的 5 個條目名稱 |
| `lookup[string]` | 在目前頁面找下一句包含該字串的句子，類似瀏覽器的 Ctrl+F |
| `finish[answer]` | 結束任務並送出答案 |

用一個多跳問題來看迴圈怎麼跑（以下是依論文格式寫的示意軌跡，Observation 經過簡化）。問題是「主演電影《全面啟動》的男主角，出生在哪一座城市？」：

```text
Question: 主演電影《全面啟動》的男主角，出生在哪一座城市？
Thought 1: 我要先知道《全面啟動》的男主角是誰，再查他的出生地。
Action 1: search[全面啟動]
Observation 1: 《全面啟動》是 2010 年由克里斯多福·諾蘭編導的科幻電影，由李奧納多·狄卡皮歐主演……
Thought 2: 男主角是李奧納多·狄卡皮歐，接著查他的出生地。
Action 2: search[李奧納多·狄卡皮歐]
Observation 2: 李奧納多·狄卡皮歐……出生於美國加州洛杉磯……
Thought 3: 他出生在洛杉磯，可以回答了。
Action 3: finish[洛杉磯]
```

三件事值得注意：

1. **Thought 不是裝飾。** 它把大問題拆成「先找男主角、再找出生地」兩步，也在每次讀到結果後決定下一步。拿掉 Thought，模型就只能靠動作本身「猜」下一步，這正是 Act-only 的弱點。
2. **Observation 才是事實的來源。** 答案「洛杉磯」來自 Observation 2，不是模型的記憶。就算模型記錯，這條軌跡也會被環境拉回來。
3. **每一步都可以被人讀懂。** 你能一行一行看出模型為什麼這樣查、在哪一步走偏。這個可解釋性在除錯時非常值錢。

### 誰寫哪一行：Observation 必須由程式寫

原版 ReAct 只靠 few-shot prompt：在提示裡放幾條像上面那樣的人工示範軌跡，再接上新問題，讓模型照格式續寫。實作上有一個很容易忽略的細節：**模型只該寫到 Action 為止，接下來的 Observation 要由程式填。**

做法是在呼叫模型時設定停止序列（stop sequence），讓生成在遇到 `Observation:` 時停下。程式解析模型寫的 Action，真的去執行工具，把結果接成 `Observation: ...` 貼回 prompt，再呼叫下一輪。用 Python 寫出來大概是這樣：

```python
def react(question, tools, llm, max_steps=8):
    prompt = FEW_SHOT_EXAMPLES + f"Question: {question}\n"
    for step in range(1, max_steps + 1):
        # 模型只寫 Thought 與 Action，看到 Observation 就停
        out = llm(prompt + f"Thought {step}:", stop=[f"\nObservation {step}:"])
        thought, action = parse(out)            # 例如 search[全面啟動]
        if action.name == "finish":
            return action.arg
        obs = tools[action.name](action.arg)    # 真的去執行
        prompt += f"Thought {step}:{out}\nObservation {step}: {obs}\n"
    return None                                 # 步數用完，沒有答案
```

忘了設停止序列，模型會很自然地「順著格式」把 Observation 也一起寫完，而且寫得像模像樣。這就是後面要談的第一個失敗模式：幻覺觀察。

## ReAct vs Chain-of-Thought：差在推理有沒有接地

**ReAct 和 Chain-of-Thought 都會讓模型寫出推理，差別在推理的事實從哪來：CoT 全部靠模型記憶，推理流暢但無法查證；ReAct 每一步都可以呼叫工具取得 Observation，事實由環境提供，代價是更多步驟、更多 token，以及「工具回傳沒用的結果時被帶偏」的新風險。** 兩者不是互斥，原論文最好的結果正是把兩者組合起來。

| 面向 | Chain-of-Thought | ReAct |
|---|---|---|
| 事實來源 | 模型參數裡的記憶 | 工具與環境的 Observation |
| 主要失敗 | 事實幻覺、錯誤一路放大 | 推理迴圈、被沒用的搜尋結果帶偏 |
| 可查證性 | 低，推理鏈本身無法核對 | 高，每個事實都能追到某一次 Observation |
| 成本 | 一次生成 | 多輪呼叫，每輪重送歷史 |
| 適合 | 推理密集、知識已在模型內的題目 | 需要最新、私有或可驗證資訊，或要操作環境的任務 |

原論文用 PaLM-540B 在兩個知識型任務上比較了幾種提示方式，結果很誠實，並不是 ReAct 全面勝出：

| 提示方式 | HotpotQA（EM） | FEVER（Acc） |
|---|---|---|
| Standard（直接回答） | 28.7 | 57.1 |
| CoT | 29.4 | 56.3 |
| CoT-SC（多次取樣投票） | 33.4 | 60.4 |
| Act（只行動） | 25.7 | 58.9 |
| ReAct | 27.4 | 60.9 |
| CoT-SC → ReAct | 34.2 | 64.6 |
| ReAct → CoT-SC | **35.1** | 62.0 |

讀這張表有三個重點：

1. **ReAct 一定贏 Act。** 同樣能用工具，有 Thought 的版本在兩個任務都更好，證明「想」本身有價值。
2. **在 HotpotQA 上，單獨的 ReAct 輸給 CoT-SC。** 原因是搜尋結果常常沒用，而 ReAct 的推理比較受限於格式，被帶偏時不容易救回來。這是 ReAct 的真實弱點，不是表格雜訊。
3. **組合最好。** 論文試了兩種切換規則：ReAct 在限定步數內沒給出答案（HotpotQA 7 步、FEVER 5 步）就改用 CoT-SC；或者 CoT-SC 多數決的票數不到一半，表示模型自己也沒把握，就改用 ReAct 去查。**內部知識和外部查證互補，比任何一邊單打都好。**

{{< fold "延伸細節：論文的幾個實作參數，以及為什麼步數上限不必設很大" "info" >}}

- **CoT-SC 怎麼投票**：每題取樣 21 條推理（temperature 0.7），以多數決當答案。「票數不到一半」就是 ReAct 介入的訊號，等於拿模型自己的不一致當作信心指標。
- **步數上限的依據**：HotpotQA 設 7 步、FEVER 設 5 步。論文檢查答對的軌跡，用到這麼多步的只有約 1% 左右，再放寬也不太會多答對幾題，只會多燒 token。這個觀察到今天仍然適用：Agent 一旦超過正常步數還沒收斂，多半已經迷路了。
- **迴圈和解碼方式有關**：論文推測，推理迴圈部分來自貪婪解碼（每一步都取機率最高的 token），讓模型在相同 context 下總是寫出相同的下一步。
- **Thought 寫在哪裡也有差**：ALFWorld 另有一組 ReAct-IM（仿 Inner Monologue 的寫法），Thought 只能描述環境回饋與眼前要完成的事，成功率明顯低於讓模型自由拆解目標、追蹤進度、運用常識的 ReAct。推理的內容越有彈性，越幫得上忙。

{{< /fold >}}

{{< widget name="react-loop-sim" title="ReAct 迴圈逐步模擬器：純 CoT 幻覺、ReAct 查證、失控重試" hint="選一種解題方式，按「下一步」逐行播放；工具失敗情境可開關卡死偵測" >}}

模擬器裡的四個情境各對應一個重點：純 CoT 推理通順卻答錯；ReAct 讀了設定檔所以答對；沒設停止點時，模型會自己把 Observation 也寫完；工具一直失敗時，沒有防護的 Agent 會重複同一個動作直到步數用完，而 context 與累計 token 一路疊上去。

## 原論文的實驗告訴我們什麼

### 決策型任務：ReAct 的優勢更明顯

知識問答之外，論文也測了兩個需要長序列操作的環境：文字版家務遊戲 ALFWorld（例如「把乾淨的杯子放進咖啡機」），以及模擬購物網站 WebShop（依需求搜尋、篩選、下單）。這類任務要追蹤子目標、記得做到哪裡，正是只行動的做法最弱的地方。

- **ALFWorld**：ReAct 最好的一次成功率 71%，只行動的 Act 最好一次是 45%，傳統模仿學習方法 BUTLER 是 37%。論文特別指出，ReAct 最差的一次（48%）都贏過另外兩者最好的一次。
- **WebShop**：ReAct 的成功率 40.0%，比先前最好的模仿學習加強化學習方法（28.7%）高出約 10 個百分點，而且只用了一個提示範例。

在這些任務裡，Thought 的角色從「查證事實」變成「管理進度」：拆解子目標（先找杯子、再洗、再放）、追蹤現在做到哪、遇到例外時調整計畫。這就是今天 coding agent 每一輪都在做的事。

### 失敗分析：幻覺換成了迴圈

最有啟發的是論文的人工分析。作者從 HotpotQA 各抽 50 條 ReAct 與 CoT 的軌跡，逐條判斷成功與失敗的原因：

| 類型 | 定義 | ReAct | CoT |
|---|---|---|---|
| 成功：真陽性 | 推理與事實都正確 | 94% | 86% |
| 成功：假陽性 | 答對了，但推理或事實是幻覺 | 6% | 14% |
| 失敗：推理錯誤 | 推理錯誤，包含困在重複步驟出不來 | 47% | 16% |
| 失敗：搜尋結果錯誤 | 搜尋回傳空白或沒有用的資訊 | 23% | － |
| 失敗：幻覺 | 推理或事實是捏造的 | 0% | 56% |
| 失敗：標註模糊 | 預測其實對，但和標準答案字面不一致 | 29% | 28% |

這張表把 ReAct 的取捨說得很清楚：**它幾乎消滅了幻覺，但把失敗的重心轉移到「推理卡住」與「被沒用的觀察帶偏」。** 論文描述最常見的推理錯誤是模型重複產生先前的想法與動作，跳不出來；並推測和貪婪解碼有關。搜尋結果沒有用，則佔了失敗案例的 23%。

這兩個失敗模式，到了今天的 coding agent 依然存在，只是換了名字：卡迴圈，以及工具回傳一大坨無關內容讓 context 膨脹。

## 從 Prompt 範本到 Function Calling：ReAct 在現代 Agent 長什麼樣

ReAct 原本是一種 prompting 技巧：靠範例教模型照 `Thought / Action / Observation` 的格式寫字，再用正規表示式把動作解析出來。這套做法很脆弱：模型可能寫錯格式、把參數寫成程式解析不了的樣子，或乾脆自己寫 Observation。

2023 年起，主流模型 API 陸續把工具呼叫做成結構化介面，也就是 Function Calling（OpenAI）或 Tool Use（Anthropic）。迴圈的形狀沒變，但每一個欄位都換了更穩的實作：

| 原版 ReAct（文字範本） | 現代 Function Calling Agent |
|---|---|
| `Thought:` 一段自然語言 | 模型的推理文字、可選的 extended thinking，或推理模型內部的思考 |
| `Action: search[entity]`，靠字串解析 | 結構化的工具呼叫物件：工具名稱＋符合 JSON Schema 的參數 |
| 工具清單寫在 few-shot 範例裡 | 工具的名稱、描述與參數 schema 每次請求一起送給 API |
| 停止序列擋住 `Observation:` | 模型回傳工具呼叫後，這一輪生成就結束，由程式執行 |
| `Observation:` 接回 prompt | 工具結果以專屬的訊息角色（tool result）送回 |
| 一次一個動作 | 可以一次發出多個平行的工具呼叫 |
| 範例寫死格式 | 模型在訓練時就學過工具呼叫，幾乎不需要範例 |

很多框架乾脆把名字留下來，例如 LangGraph 的 `create_react_agent`，做的就是「模型 → 工具 → 模型」這個迴圈。所以當你看到某個框架說它是「ReAct Agent」，通常意思就是：**一個模型、一組工具、一個 while 迴圈，模型決定什麼時候停。**

Thought 也有了新樣貌。原論文把推理寫成明文，是因為那時的模型需要靠寫出來才能想清楚；今天的推理模型會在內部先想，再輸出工具呼叫，明文的 Thought 變短，甚至省略。但它的功能沒有消失：決定下一步、解讀結果、修正計畫，仍然是每一輪都在發生的事。

## Coding Agent Harness：ReAct 迴圈外面多了什麼

把 Claude Code、Codex CLI 這類 coding agent 打開來看，核心仍是 ReAct 迴圈。[拆解 Claude Code](../claude-code/) 那篇整理過它的 Agentic Loop：模型呼叫、檢查工具呼叫要不要確認、執行、把結果當觀察接回去，直到模型說完成。差別在於迴圈外面多了一整層程式，也就是 **Harness（執行外殼）**：

| Harness 元件 | 補 ReAct 的哪個洞 | 延伸閱讀 |
|---|---|---|
| 權限模式與執行前閘門 | 原版 ReAct 提出動作就執行，中間沒有任何檢查 | [JevAct 執行前閘門](../../paper-intro/jevact/)、[AI Agent 權限管理的五層防線](../agent-permissions-pre-execution-gate/) |
| 卡死偵測與步數上限 | 推理迴圈跳不出來 | [Coding Agent Harness 設計的 176 組實驗](../../paper-intro/harness-design-coding-agents/) |
| Context 壓縮、存檔與截斷 | 每輪都把整段歷史接上去，越跑越長 | [AI Agent Context 管理：保留、存檔、壓縮還是刪](../context-management/) |
| 工具集設計（typed tools 或純 Bash） | 動作空間太小或太雜 | [Is Bash All You Need](../../paper-intro/is-bash-all-you-need/) |
| 錯誤即觀察、自我驗證 | 失敗時整條管線中止 | [Harness Engineering 與 Ralph Loop](../harness-engineering/) |

[Harness Tax](../../paper-intro/harness-tax/) 的研究更點出一件事：同一個模型換不同的外殼，成功率幾乎一樣，帳單卻能差到數倍。原因正是 ReAct 迴圈的成本結構：外殼每一輪都要重送指令、工具定義與累積歷史。**迴圈本身很簡單，貴的是迴圈外面那層怎麼設計。**

## ReAct Agent 的三種常見失敗模式與對策

### 卡迴圈：重複同一個動作，跳不出來

**症狀**：工具回了錯誤或沒用的結果，模型下一輪換個說法、發出幾乎一樣的呼叫，再拿到一樣的錯誤，直到步數用完。原論文人工分析裡，這類重複步驟被歸在推理錯誤，是 ReAct 失敗的大宗。

**為什麼會發生**：模型每一輪看到的 context 幾乎一樣，最自然的續寫就是「再試一次」。它沒有一個外部訊號告訴它「你已經試過三次了」，除非你給它。

**對策**：

- **設定步數或預算上限**。原論文本身就有最大步數（HotpotQA 7 步），到了上限就改用別的方法，而不是無限重試。
- **偵測重複並注入提醒**。用「工具名稱＋完全相同的參數」判斷連續重複，次數到了就在下一個 Observation 裡加一句「同樣的呼叫已失敗多次，請換方法」。[Harness 設計研究](../../paper-intro/harness-design-coding-agents/)裡的實作還特別防誤殺：分頁讀取換了 offset 就重新計數，權限被拒絕不算失敗。
- **讓錯誤訊息有用**。`No such file` 比 `Error` 好，`No such file; did you mean backend/pyproject.toml?` 更好。工具回傳的錯誤，就是模型下一步唯一的線索。

### 幻覺觀察：模型自己寫了工具結果

**症狀**：軌跡裡出現一段看起來像工具輸出的內容，但工具根本沒執行；或者模型在回覆裡宣稱「我已經跑過測試，全部通過」，實際上從沒呼叫過測試指令。

**為什麼會發生**：對語言模型來說，Observation 只是另一段文字。在文字範本版的 ReAct 裡，只要沒有停止序列擋住，模型就會順著格式把它寫完。結構化的 Function Calling 解決了大半，因為工具結果有專屬的訊息角色，模型無法偽造；但「口頭宣稱做過某事」這種形式依然存在。

**對策**：

- 文字版實作一定要在 `Observation:` 前停止生成，並且只接受程式填入的 Observation。
- 用結構化工具呼叫取代字串解析。
- 對「完成了」「測試通過了」這類宣稱做外部驗證：Harness 自己跑一次測試，或要求最後一輪必須附上測試指令的真實輸出。這也是 [Harness Engineering](../harness-engineering/) 主張由外殼做自我驗證的理由。

### 上下文膨脹：越跑越慢、越跑越貴、越跑越笨

**症狀**：任務跑到後段，每一輪回應變慢、帳單暴增，模型開始忘記早先讀過的內容或重做做過的事。

**為什麼會發生**：ReAct 每一輪都把 Thought、Action、Observation 接到歷史後面，下一輪整段重送。如果第 \( t \) 步的 context 長度大約是 \( c_0 + k \cdot t \)，跑 \( T \) 步的總輸入量就是

$$
\sum_{t=1}^{T} (c_0 + k \cdot t) \approx c_0 T + \frac{k T^2}{2}
$$

也就是說，**任務長度加倍，歷史那一項的成本接近變成四倍**。如果 Observation 是整份檔案或幾千行 log，\( k \) 會非常大。[Context 管理](../context-management/)那篇整理過，長歷史不只貴，還會讓模型的準確率下降、表現變得不穩定。

**對策**：

- **截斷與摘要工具輸出**：只回傳相關片段，或在超過門檻時截斷並告知模型「已截斷，可用 offset 繼續讀」。
- **壓縮或折疊歷史**：在 context 接近上限前，把舊的對話壓縮成摘要，或把完成的子任務結果存檔，只留指標。
- **善用 Prompt Caching**：不變的前綴（系統指令、工具定義）快取起來，降低重送成本。
- **把中間結果留在環境裡**：讓 Agent 寫小程式處理資料，只把結論印回來，而不是把整份資料讀進 context。

## ReAct vs Plan-and-Execute、Reflection、Workflow：什麼時候不用 ReAct

ReAct 是預設選項，但不是唯一選項。Google 搜尋「react agent vs」時最常出現的比較，大致可以這樣分：

| 架構 | 怎麼運作 | 比 ReAct 好的時候 | 代價 |
|---|---|---|---|
| ReAct | 每一步想一下、做一下、看結果 | 下一步取決於上一步結果的探索型任務，例如除錯、查資料 | 長任務容易迷路，成本隨步數平方成長 |
| Plan-and-Execute | 先產生完整計畫，再逐步執行 | 長任務、步驟大致可預期；規劃與執行可用不同模型 | 計畫一開始就錯，執行端照錯 |
| Reflection（如 Reflexion） | 失敗後回頭檢討，把教訓帶進下一次嘗試 | 可以多次嘗試、有明確成敗訊號的任務 | 需要重跑，延遲與成本增加 |
| 固定 Workflow | 由程式寫死步驟，模型只做每一步的子任務 | 流程穩定、要求可預期與可稽核的業務 | 遇到例外就沒有彈性 |

站內的 [Plan-and-Act](../../paper-intro/plan-and-act/) 與 [Pre-Act](../../paper-intro/pre-act/) 兩篇，都是在 ReAct 前面加一層明確規劃，處理長任務容易迷路的問題。[Coding Agent Harness 設計研究](../../paper-intro/harness-design-coding-agents/)則發現，規劃對弱模型像鷹架，對強模型反而可能是煞車。實務上很少是二選一：常見的做法是外層用 Workflow 或計畫控制大方向，內層每一步用 ReAct 處理細節。

## 自己寫一個 ReAct Agent 前的檢核表

1. **工具描述寫給模型看**：名稱、用途、參數意義、什麼時候不該用，都寫在工具描述裡；錯誤訊息要能指出下一步。
2. **Observation 一定來自程式**：文字版設停止序列，結構化版不要讓模型的文字被當成工具結果。
3. **設步數與預算上限**：到了上限要有退路，例如改用其他策略、回報部分結果或轉給人。
4. **偵測重複呼叫**：相同工具＋相同參數連續出現就提醒，並避免把正常的分頁讀取誤判為卡住。
5. **控制工具輸出大小**：截斷、分頁、只回摘要，別讓單次 Observation 吃掉大半個 context。
6. **難挽回的動作要過閘門**：寫入、刪除、付款、對外發送前，加權限確認或[執行前閘門](../../paper-intro/jevact/)。
7. **完成宣稱要驗證**：測試、建置或檢查腳本由外殼實際執行，不只聽模型說。
8. **保留完整軌跡**：每一輪的 Thought、Action、Observation 都記下來，這是除錯與評估最有價值的資料。

## 結語：迴圈很簡單，難的是迴圈外面

ReAct 的貢獻不是發明了工具呼叫，而是指出一件今天看來理所當然的事：**推理需要行動來取得事實，行動需要推理來決定方向。** 把兩者交錯成 Thought → Action → Observation，模型就從「憑記憶回答」變成「邊查邊做」，幻覺大幅減少，過程也看得懂。

但這篇 2022 年的論文也誠實記下了它的代價：推理會卡在迴圈裡，沒用的觀察會把模型帶偏，而每一步都讓歷史變得更長。四年後的 coding agent 換上了 function calling、平行工具呼叫和推理模型，這三個問題卻都還在，只是改由 Harness 用步數上限、卡死偵測、context 壓縮與執行前閘門去處理。理解 ReAct，就是理解今天每一個 Agent 的骨架，以及它為什麼需要一層外殼。

## 參考資料

- Shunyu Yao, Jeffrey Zhao, Dian Yu, Nan Du, Izhak Shafran, Karthik Narasimhan, Yuan Cao. [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629). ICLR 2023.
- Jason Wei et al. [Chain-of-Thought Prompting Elicits Reasoning in Large Language Models](https://arxiv.org/abs/2201.11903). NeurIPS 2022.
- Noah Shinn et al. [Reflexion: Language Agents with Verbal Reinforcement Learning](https://arxiv.org/abs/2303.11366). NeurIPS 2023.
