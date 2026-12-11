# 標籤規則與 `/tags/` 知識圖譜

> 適用：新增／修改文章 tags、`data/tag_groups.yaml`、圖譜模板／JS／CSS。
> 必跑：`bash scripts/node.sh tests/check_tags_graph_e2e.js --root public`（見 [testing-and-ops.md](testing-and-ops.md)）。

## 1. Tag 硬規則

- 中英 front matter `tags` **完全一致**（英文、同大小寫），每篇至少 1 個。
- 優先沿用核心詞彙，**不新增近義詞**（如 `LLM Agent`、`Neural Network`）；具辨識度的單篇專有詞（`SWE-bench`、`ONNX`、`OpenHands`…）保留不刪。
- 詞彙表與原則：`.agents/skills/publish-post/references/taxonomy-and-roadmap.md` §2。

## 2. 主題色群（`data/tag_groups.yaml`）

6 個色群：`agent`、`memory`、`rag`、`llm`、`eval`、`foundations`；未列入的專有詞自動歸中性色（`other`）。顏色全走 CSS 變數 `--tg-c-<group>`（`assets/css/tag-graph.css` 的 `.tg-page`），亮暗主題即時生效。

## 3. 架構與資料流

| 檔案 | 職責 |
|---|---|
| `layouts/tags/taxonomy.html` | 只覆蓋 `/tags/`、`/en/tags/`（`/categories/` 仍用 `layouts/taxonomy.html` pill 列表）；伺服器端渲染的分群標籤清單同時是無 JS／手機版預設檢視與可爬連結 |
| `layouts/_partials/tag-graph-data.html` | 建置時計算圖譜資料（posts／nodes／共現 edges＋平滑 Jaccard 權重），`/tags/` 頁與 `/api-data/graph.json`（`layouts/home.agentgraph.json`，AI 助教 `explore_knowledge_graph` 工具）**共用同一份來源** |
| `assets/css/tag-graph.css` | 圖譜頁全部樣式（色群變數、畫布、抽屜、分組清單） |
| `assets/js/tag-graph.js` | 前端 Top-3 剪枝、預先穩定化的決定性力導向佈局、互動；選取標籤時派發 `dso:tag-select`（AI 助教 `page_context.selected_tag` 來源） |
| `content/tags/_index.{zh-tw,en}.md` | 頁首文案 |

## 4. 防毛線球設計

- 預設只顯示 **≥ 2 篇**的核心節點；工具列「顯示全部專有標籤」可切換，搜尋永遠涵蓋全部（含 1 篇專有詞）。
- 每節點最多 **3 條**最強關聯（孤點 +1 fallback；高連結 hub 也 ≤ 3）。
- 標籤感知碰撞避免重疊；首次繪製前同步算完佈局（不抖動）。

## 5. 版面

- **桌機 ≥ 900px**：Full-Bleed 無框原生畫布，100% 視窗寬、高 `clamp(640px, 100vh - 280px, 840px)`，上下淡出細線＋低對比點陣；佈局依畫布長寬比水平舒展（≥ 75% 寬且不裁切）；工具列維持 hero 欄寬、群組 pill 單列。
- **毛玻璃抽屜**：只在選取標籤（點節點或搜尋）時從右側滑出，1-hop 高亮、文章清單（Lv.N＋日期）、相關標籤跳轉；×／Esc／點畫布空白處收合。開啟時 Zoom 控制項左移、被遮住的節點自動平移避讓。支援拖曳平移＋縮放／重置、色群篩選。
- **< 900px**：預設「標籤列表」分頁（點標籤行內展開文章），可切「關聯圖譜」分頁（左右貼齊螢幕，點節點於畫布下方顯示附關閉鈕的精簡文章卡片）。
- 驗收：zh-TW／en × 1440／390px × Light／Dark，0 pageerror、0 水平溢位、標籤 0 重疊。
