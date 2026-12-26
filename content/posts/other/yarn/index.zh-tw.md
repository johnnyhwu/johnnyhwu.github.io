---
# weight: 1
title: "Yarn 安裝教學：Corepack／npm 安裝、Yarn vs npm 與 v1 vs Berry 差異"
date: 2023-06-07
lastmod: 2026-12-26
draft: false
difficulty: 1
description: "Yarn 怎麼安裝？2026 年推薦用 Corepack，也整理 npm、Homebrew 與 Windows 安裝方式、Yarn 1 Classic 與 Yarn 4 Berry 怎麼選、Yarn vs npm 指令對照表，以及 yarn: command not found 等常見報錯解法。"
featuredImage: "featured-image.png"

tags: ["Developer Tools", "Node.js"]
categories: ["other"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "other/:contentbasename"
---

<!--more-->

## Yarn 怎麼安裝？（快速答案）

**2026 年最推薦的 Yarn 安裝方式是 Corepack：它是 Node.js 內建（到 v24 為止）的套件管理工具代理程式。** 先執行一次 `corepack enable`，再到專案資料夾執行 `corepack use yarn@stable` 就完成了。如果你用的是 Node.js 25 以上，要先用 `npm install -g corepack` 把 Corepack 裝回來。`npm install -g yarn` 和 `brew install yarn` 仍然可以用，但裝到的都是舊版的 Yarn 1 Classic。

```bash
# Node.js 14.19 到 24 已內建 Corepack
corepack enable

# Node.js 25 以後不再內建，先自己安裝
npm install -g corepack
corepack enable

# 在專案資料夾內：鎖定最新穩定版 Yarn（會寫入 package.json 的 "packageManager"）
corepack use yarn@stable
yarn --version
```

這篇文章的第一版寫於 2023 年 6 月，當時的作法是 `sudo npm install -g yarn`，再用 `yarn set version berry` 切到新版。這條路現在還走得通，但已經不是 Yarn 官方推薦的方式，所以我在 2026 年 12 月把整篇改寫。以下所有指令都在 Node.js 22.23.4、Corepack 0.36.0 實際跑過，當時 `yarn@stable` 對應到 **Yarn 4.19.0**，Yarn Classic 則是 **1.22.22**。

## Yarn 是什麼？

**Yarn 是 JavaScript／Node.js 專案的套件管理工具，定位是 Node.js 內建的 npm 的替代品。** 兩者讀的是同一份 `package.json`，也都從同一個 npm registry 下載套件。Yarn 的特色是更嚴格的 lock 檔（`yarn.lock`）、內建 monorepo 用的 workspaces，以及從 Yarn 2 開始的 Plug'n'Play 安裝模式，可以完全不產生 `node_modules`。

Yarn 由 Meta（當時還叫 Facebook）在 2016 年推出，目的是補足 npm 當年缺少的可重現安裝、離線快取與速度。之後 npm 在這幾點上大多追上了，所以今天選 Yarn 比較是工作流程的偏好，而不只是速度（見下方 [Yarn vs npm vs pnpm](#yarn-vs-npm-vs-pnpm該用哪一個)）。

## 安裝前：先確認 Node.js

Yarn 跑在 Node.js 上，所以先確認電腦有沒有 Node：

```bash
node -v
```

出現像 `v22.23.4` 這樣的版本號就沒問題。如果出現 `command not found`，請先從 [nodejs.org](https://nodejs.org/) 或透過 `nvm`、`fnm` 等版本管理工具安裝 Node.js。建議選偶數版號的 LTS（22 或 24），因為它們還內建 Corepack，後面的步驟只要一行指令。

## 4 種 Yarn 安裝方式比較

常見的 Yarn 安裝方式有 4 種，最大的差別在於**你會拿到哪個版本**，以及**能不能每個專案各自鎖定版本**：

| 安裝方式 | 指令 | 拿到的版本 | 能否依專案鎖版本 | 適合誰 |
|---|---|---|---|---|
| **Corepack**（推薦） | `corepack enable` | 依 `package.json` 的 `packageManager`（用 `corepack use yarn@stable` 就是 Yarn 4） | 可以 | 新專案、團隊、CI |
| **npm 全域安裝** | `npm install -g yarn` | Yarn 1 Classic（1.22.x） | 只能靠 `yarnPath`（見下文） | 舊電腦臨時用、維護 Yarn 1 舊專案 |
| **Homebrew（macOS／Linux）** | `brew install yarn` | Yarn 1 Classic | 只能靠 `yarnPath` | 所有工具都用 Homebrew 管的 Mac 使用者 |
| **Yarn 6 安裝腳本（預覽）** | `curl -sS https://repo.yarnpkg.com/install \| bash` | Yarn 6（Rust 重寫版），自帶「Yarn Switch」 | 可以 | 想試下一代版本，不適合正式專案 |

這張表背後的關鍵是：npm 和 Homebrew 上叫做 `yarn` 的套件是 **Yarn 1 Classic**，而它已經進入維護模式好幾年了。新一代 Yarn（2、3、4，暱稱 Berry）是以「每個專案各自一份」的方式發佈，不再靠全域安裝，而 Corepack 就是幫你完成這件事的工具。

## 方法一：用 Corepack 安裝 Yarn（推薦）

Corepack 是 Node.js 官方的一個小工具。啟用後，它會在 `PATH` 上放 `yarn` 與 `pnpm` 兩個代理指令（shim）；每次你輸入 `yarn`，shim 會讀取最近的 `package.json`，依照 `packageManager` 欄位下載對應的 Yarn 版本（只下載一次，之後走快取），再交給它執行。

**步驟 1：啟用 Corepack。**

```bash
corepack enable          # 在 node 旁邊加上 yarn 與 pnpm 的 shim
# 只想加 yarn 的話：
corepack enable yarn
```

如果你用的是 **Node.js 25 以上**，這一步會出現 `corepack: command not found`，因為 Node.js 技術指導委員會（TSC）已表決從 v25 起不再隨 Node 發佈 Corepack。先從 npm 安裝：`npm install -g corepack`，再執行 `corepack enable`。

**步驟 2：在專案裡鎖定 Yarn 版本。**

```bash
mkdir my-project && cd my-project
corepack use yarn@stable
```

這會在 `package.json` 加上 `"packageManager": "yarn@4.19.0"`（實際數字是你執行當下的最新版），並跑第一次安裝。記得把這個欄位 commit 進 Git：之後任何人 clone 這個 repo、任何啟用了 Corepack 的 CI，都會自動用到同一版 Yarn，不必另外安裝。

**步驟 3（選用）：設定沒有 `packageManager` 的資料夾要用哪一版。**

```bash
corepack install --global yarn@stable
```

## 方法二：用 npm 安裝 Yarn

如果沒辦法用 Corepack，也可以透過 npm 全域安裝 Yarn 1：

```bash
npm install -g yarn
yarn --version    # 1.22.22
```

這裡有兩點要修正舊版文章的寫法：

- **不要加 `sudo`。** 出現 `EACCES: permission denied` 代表 npm 的全域資料夾屬於 root。比較好的作法是用 `nvm` 或 `fnm` 安裝 Node.js（全域套件會放在你的家目錄），或修改 npm 的 prefix，而不是用 root 執行 npm。
- **如果已經啟用 Corepack**，`npm install -g yarn` 可能會因為 `yarn` shim 已存在而出現 `EEXIST`。兩者擇一即可：保留 Corepack，或先執行 `corepack disable yarn`。

## 方法三：Mac 用 Homebrew 安裝 Yarn

在 macOS 上也是同樣兩種選擇。用 Homebrew 的話：

```bash
brew install yarn
```

這會把 Yarn 1 Classic 裝成全域執行檔，並和 Corepack 的 `yarn` shim 搶同一個指令名稱：`PATH` 上誰排前面就用誰。如果你已經用 `nvm` 或 `fnm` 管理 Node，在 Mac 上直接 `corepack enable` 比較乾淨。如果你的終端機還是 macOS 預設的樣子，可以先看我的 [macOS 終端機美化教學](/other/beautify-terminal-on-macos/)，裡面有 Homebrew 與 zsh 的設定。

## Windows 與 Linux 安裝 Yarn

**Windows：** 先用官方安裝程式裝好 Node.js LTS，再以**系統管理員身分開啟 PowerShell**（Corepack 要把 shim 寫進 `C:\Program Files\nodejs`，需要管理員權限），執行：

```powershell
corepack enable
yarn --version
```

如果 PowerShell 回應 `yarn.ps1 cannot be loaded because running scripts is disabled on this system`，替目前使用者允許本機簽署的腳本一次即可：

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

**Linux（Ubuntu、Debian、Fedora）：** 發行版套件庫裡的 `yarn` 常常版本很舊，甚至是另一個程式（Debian／Ubuntu 的 `cmdtest` 套件也提供一個叫 `yarn` 的指令）。建議用 `nvm`、`fnm` 或 NodeSource 安裝 Node.js，再 `corepack enable`，步驟和 macOS 一樣。

## Yarn 1 Classic vs Yarn Berry（2、3、4）：該選哪個版本？

**新專案一律用 Yarn 4（Berry）；Yarn 1 Classic 只留給已經在用它的舊專案。** Yarn 1 停在 1.22.x，只會收到重大修正；Yarn 4 才是持續開發中的版本，它預設用 Plug'n'Play 安裝套件，但只要一行設定就能改回一般的 `node_modules`。

| | Yarn 1 Classic | Yarn Berry（2、3、4） |
|---|---|---|
| 狀態 | 僅維護（1.22.x） | 持續開發，Yarn 4 是目前的穩定版 |
| 安裝方式 | 全域（`npm i -g yarn`、Homebrew） | 每個專案各自一份：Corepack 或 `yarnPath` |
| 安裝策略 | `node_modules` | 預設 Plug'n'Play（`.pnp.cjs`），可設 `nodeLinker: node-modules` |
| 設定檔 | `.yarnrc` | `.yarnrc.yml` |
| 全域套件 | `yarn global add` | 已移除，一次性工具改用 `yarn dlx` |
| CI 參數 | `--frozen-lockfile` | `--immutable` |
| Workspaces、patch、constraints | 基本 workspaces | 內建，另有 `yarn patch` 與 constraints |

Yarn 4 之後呢？Yarn 團隊正在用 Rust 重寫 **Yarn 6**，並內建名為 Yarn Switch 的版本管理工具。截至 2026 年 12 月，官方文件仍標示為預覽版，所以正式專案請繼續用 Yarn 4，上表的 curl 安裝腳本當作嘗鮮就好。

### Plug'n'Play 出錯？改回 node_modules

升級到 Yarn 4 後，如果某個工具或編輯器找不到模組，通常是 Plug'n'Play 造成的。你可以保留 Yarn 4，同時改回傳統的 `node_modules`：

```yaml
# .yarnrc.yml
nodeLinker: node-modules
```

改完後再執行一次 `yarn install`。如果想保留 Plug'n'Play，又要讓 VS Code 正常運作，可以改用 `yarn dlx @yarnpkg/sdks vscode` 產生編輯器整合設定。

## Global Yarn vs Local Yarn：Yarn 怎麼決定用哪個版本？

輸入 `yarn` 時實際執行的是哪一版，取決於你所在的資料夾：

1. **有啟用 Corepack**：shim 讀取最近的 `package.json` 的 `packageManager`，執行剛好那一版；沒有這個欄位的資料夾，則用 Corepack 的預設版本。
2. **沒有 Corepack**：全域的 Yarn 1 會在目前目錄尋找含有 `yarnPath` 的 `.yarnrc.yml`。找到的話，就把指令交給該路徑下的 Yarn 執行檔（例如 `.yarn/releases/yarn-4.19.0.cjs`）；找不到才由 Yarn 1 自己執行。

用全域 Yarn 1、不啟用 Corepack，就能親眼看到第二種機制：

```bash
cd my-project
yarn set version stable
# ➤ You don't seem to have Corepack enabled; we'll have to rely on yarnPath instead
# ➤ Saving the new release in .yarn/releases/yarn-4.19.0.cjs
yarn --version   # 專案內：4.19.0
cd ..
yarn --version   # 專案外：1.22.22
```

這正是舊版文章用 `yarn set version berry`、版本 3.6.0 與 1.22.19 示範的行為。這個機制到今天仍然有效，對無法依賴 Corepack 的團隊來說，把 `.yarn/releases/` commit 進 repo 也是合理的選擇；不過有了 Corepack，只靠 `packageManager` 欄位就夠了。

## Yarn vs npm 指令對照表

Yarn 的 `package.json` 與 `yarn.lock`，關係就像 npm 的 `package.json` 與 `package-lock.json`：前者寫的是版本範圍，lock 檔則鎖住實際解析出來的確切版本，兩個都要 commit。日常指令大多可以一對一換過去：

| 動作 | npm | Yarn 1 Classic | Yarn 4 |
|---|---|---|---|
| 建立 `package.json` | `npm init` | `yarn init` | `yarn init` |
| 安裝全部套件 | `npm install` | `yarn` | `yarn` |
| 新增套件 | `npm install lodash` | `yarn add lodash` | `yarn add lodash` |
| 新增開發用套件 | `npm install -D typescript` | `yarn add -D typescript` | `yarn add -D typescript` |
| 移除套件 | `npm uninstall lodash` | `yarn remove lodash` | `yarn remove lodash` |
| 升級套件 | `npm update lodash` | `yarn upgrade lodash` | `yarn up lodash` |
| 執行 script | `npm run build` | `yarn build` | `yarn build` |
| 一次性執行工具 | `npx cowsay hi` | `npx cowsay hi` | `yarn dlx cowsay hi` |
| 查為什麼裝了某套件 | `npm explain lodash` | `yarn why lodash` | `yarn why lodash` |
| CI 依 lock 檔安裝 | `npm ci` | `yarn install --frozen-lockfile` | `yarn install --immutable` |
| 全域安裝 | `npm install -g pkg` | `yarn global add pkg` | 不支援 |

最後一列最容易踩雷：在 Yarn 4 執行 `yarn global add` 會直接報 `Usage Error: The 'yarn global' commands have been removed in 2.x - consider using 'yarn dlx'`。

## Yarn vs npm vs pnpm：該用哪一個？

**2026 年在 npm、Yarn 4、pnpm 之間沒有錯誤答案：三者都夠快、都有 lock 檔、都支援 workspaces。** 想零設定就用 npm；大型 monorepo 想省硬碟空間選 pnpm；需要 Plug'n'Play、zero-installs，或專案本來就用 Yarn，就選 Yarn 4。不要只為了速度去換掉既有 repo 的套件管理工具。

| | npm | Yarn 4 | pnpm |
|---|---|---|---|
| 是否隨 Node.js 附帶 | 是 | 透過 Corepack（Node ≤ 24） | 透過 Corepack（Node ≤ 24） |
| 安裝結構 | 扁平的 `node_modules` | Plug'n'Play 或 `node_modules` | 符號連結的 `node_modules`＋共用 store |
| Lock 檔 | `package-lock.json` | `yarn.lock` | `pnpm-lock.yaml` |
| Monorepo workspaces | 支援 | 支援，另有 constraints | 支援，另有 filtering |
| 主要優勢 | 到處都是預設 | 嚴格、可重現、外掛系統 | 省空間、依賴關係嚴格 |

比選哪一個更重要的規則是：**一個 repo 只用一種套件管理工具。** 同一個專案混用 `npm install` 與 `yarn add`，會產生兩份互相矛盾的 lock 檔。

## Yarn 常見報錯與解法

**`yarn: command not found`**：`PATH` 上找不到 Yarn。執行 `corepack enable`（Node.js 25 以上要先 `npm install -g corepack`）。如果你用 `nvm`，每個 Node 版本的全域套件是分開的，`nvm use 24` 之後也要替那個版本啟用 Corepack 或重裝 Yarn。

**`This project's package.json defines "packageManager": "yarn@4.x". However the current global version of Yarn is 1.22.22.`**：專案預期你用 Corepack，但 shell 實際跑的是全域 Yarn 1。執行 `corepack enable` 並開一個新的終端機；如果 `which yarn` 還是指向 npm 或 Homebrew 裝的那份，就把它移除（`npm uninstall -g yarn` 或 `brew uninstall yarn`）。

**`npm install -g yarn` 出現 `EACCES: permission denied`**：npm 的全域資料夾屬於 root。改用 Node 版本管理工具，不要用 `sudo`。

**`EEXIST: file already exists ... yarn`**：Corepack 的 shim 已經在了。直接用它，或先 `corepack disable yarn` 再用 npm 安裝。

**Corepack 出現 `Cannot find matching keyid`**：Corepack 版本太舊，不認得 npm registry 新的簽章金鑰。用 `npm install -g corepack@latest` 更新即可。

**Windows 出現 `yarn.ps1 cannot be loaded because running scripts is disabled`**：執行一次 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`。

**升級到 Yarn 4 後找不到模組**：Plug'n'Play 開著。在 `.yarnrc.yml` 設定 `nodeLinker: node-modules`，再執行 `yarn install`。

## 哪些檔案要 commit 進 Git？

沒有使用 zero-installs 的 Yarn 4 專案，`yarn init` 會自動寫好下面這份 `.gitignore`，這也是[官方建議](https://yarnpkg.com/getting-started/qa#which-files-should-be-gitignored)的寫法：

```gitignore
.yarn/*
!.yarn/patches
!.yarn/plugins
!.yarn/releases
!.yarn/sdks
!.yarn/versions
.pnp.*
node_modules
```

`package.json`（含 `packageManager` 欄位）、`yarn.lock`，以及 `.yarnrc.yml`（如果有的話）都一定要 commit。

## 常見問題（FAQ）

**2026 年還有人用 Yarn 嗎？** 有。Yarn 4 仍在積極維護，許多大型 monorepo 都在用，大量舊專案也還跑在 Yarn 1 Classic 上。新專案選 npm 或 pnpm 也同樣合理。

**Yarn 需要全域安裝嗎？** 用 Corepack 的話完全不用安裝 Yarn：只要啟用 Corepack 一次，每個專案會自帶自己的版本。只有在沒有 Corepack 的電腦上維護 Yarn 1 舊專案時，才值得全域安裝 Yarn 1。

**怎麼把專案從 Yarn 1 升級到 Yarn 4？** 執行 `corepack use yarn@stable`（或 `yarn set version stable`），再執行 `yarn install`。想讓遷移的變動最小，可以先在 `.yarnrc.yml` 加上 `nodeLinker: node-modules`，並確認 CI 已把 `--frozen-lockfile` 換成 `--immutable`。

**`yarn install` 和 `npm install` 有什麼不同？** 兩者都會安裝 `package.json` 列出的套件。差別是 Yarn 寫的是 `yarn.lock` 而不是 `package-lock.json`，而 Yarn 4 預設使用 Plug'n'Play。

其他指令與參數，可以參考 [Yarn 官方 CLI 文件](https://yarnpkg.com/cli)。
