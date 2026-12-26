---
# weight: 1
title: "How to Install Yarn: Corepack, npm, Mac & Windows"
date: 2023-06-07
lastmod: 2026-12-26
draft: false
difficulty: 1
description: "Install Yarn the modern way with Corepack, or with npm or Homebrew on macOS, Windows and Linux. Choose between Yarn 1 Classic and Yarn 4 Berry, compare yarn vs npm commands, and fix yarn: command not found."
featuredImage: "featured-image.png"

tags: ["Developer Tools", "Node.js"]
categories: ["other"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "other/:contentbasename"
---

<!--more-->

## How to Install Yarn (Quick Answer)

**The recommended way to install Yarn in 2026 is Corepack, the package-manager shim that ships with Node.js up to version 24.** Run `corepack enable` once, then `corepack use yarn@stable` inside your project. On Node.js 25 or newer, install Corepack first with `npm install -g corepack`. `npm install -g yarn` and `brew install yarn` still work, but both give you the old Yarn 1 Classic.

```bash
# Node.js 14.19 to 24 already include Corepack
corepack enable

# Node.js 25+ no longer bundle it, so install it first
npm install -g corepack
corepack enable

# Inside your project: pin the latest stable Yarn (writes "packageManager" to package.json)
corepack use yarn@stable
yarn --version
```

The first version of this post, from June 2023, installed Yarn with `sudo npm install -g yarn` and then switched to Berry with `yarn set version berry`. That still works, but it is no longer the route the Yarn team recommends, so I rewrote the post in December 2026. Every command below was run with Node.js 22.23.4 and Corepack 0.36.0, where `yarn@stable` resolved to **Yarn 4.19.0** and Yarn Classic to **1.22.22**.

## What Is Yarn?

**Yarn is a package manager for JavaScript and Node.js projects, an alternative to npm, the manager that comes with Node.js.** Both read the same `package.json` and download from the same npm registry. Yarn adds a stricter lockfile (`yarn.lock`), built-in workspaces for monorepos, and, since Yarn 2, Plug'n'Play installs that can skip `node_modules` entirely.

Meta (then Facebook) released Yarn in 2016 to fix what npm lacked at the time: reproducible installs, offline caching and speed. npm has since caught up on most of those points, so the choice today is more about workflow than raw speed (see [Yarn vs npm vs pnpm](#yarn-vs-npm-vs-pnpm-which-should-you-use) below).

## Before You Start: Check Node.js

Yarn runs on Node.js, so check that Node is installed first:

```bash
node -v
```

A version number such as `v22.23.4` means you are ready. If you see `command not found`, install Node.js from [nodejs.org](https://nodejs.org/) or through a version manager such as `nvm` or `fnm`. Prefer an even-numbered LTS release (22 or 24): it still ships Corepack, which keeps the rest of this guide to a single command.

## Ways to Install Yarn Compared

There are four common ways to install Yarn. They differ mainly in **which Yarn version you get** and **whether the version is pinned per project**:

| Method | Command | Version you get | Pins a version per project? | Best for |
|---|---|---|---|---|
| **Corepack** (recommended) | `corepack enable` | Whatever `packageManager` in `package.json` says (Yarn 4 by default with `corepack use yarn@stable`) | Yes | New projects, teams, CI |
| **npm global install** | `npm install -g yarn` | Yarn 1 Classic (1.22.x) | Only through `yarnPath` (see below) | Quick fix on an old machine, legacy Yarn 1 projects |
| **Homebrew (macOS/Linux)** | `brew install yarn` | Yarn 1 Classic | Only through `yarnPath` | Mac users who manage every tool with Homebrew |
| **Yarn 6 installer (preview)** | `curl -sS https://repo.yarnpkg.com/install \| bash` | Yarn 6 (Rust rewrite) with its own "Yarn Switch" | Yes | Trying the next major version, not production |

The key fact behind this table: the package named `yarn` on npm and Homebrew is **Yarn 1 Classic**, which has been in maintenance mode for years. The modern Yarn (2, 3, 4, nicknamed "Berry") is distributed per project, not as a global install, and Corepack is the tool that does that distribution for you.

## Install Yarn with Corepack (Recommended)

Corepack is a small binary from the Node.js project. Once enabled, it puts `yarn` and `pnpm` shims on your `PATH`; each time you type `yarn`, the shim reads the nearest `package.json`, downloads the exact Yarn version listed in its `packageManager` field (once, then from cache), and runs it.

**Step 1: enable Corepack.**

```bash
corepack enable          # adds yarn and pnpm shims next to node
# or, to add only the yarn shim:
corepack enable yarn
```

On **Node.js 25 or newer** this fails with `corepack: command not found`, because the Node.js Technical Steering Committee voted to stop bundling Corepack from v25 on. Install it from npm first: `npm install -g corepack`, then run `corepack enable`.

**Step 2: pin Yarn in your project.**

```bash
mkdir my-project && cd my-project
corepack use yarn@stable
```

This adds `"packageManager": "yarn@4.19.0"` to `package.json` (the exact number will be whatever is current when you run it) and runs the first install. Commit that field: everyone who clones the repo, and every CI job with Corepack enabled, now gets the same Yarn version without installing anything.

**Step 3 (optional): set a default for folders with no `packageManager`.**

```bash
corepack install --global yarn@stable
```

## Install Yarn with npm

If you cannot use Corepack, npm can install Yarn 1 globally:

```bash
npm install -g yarn
yarn --version    # 1.22.22
```

Two things the original version of this post got wrong for today's setups:

- **Do not use `sudo`.** An `EACCES: permission denied` error means npm's global folder belongs to root. Install Node.js through `nvm` or `fnm` (globals then live in your home directory) or change npm's prefix, rather than running npm as root.
- **If Corepack is already enabled**, `npm install -g yarn` can fail with `EEXIST` because the `yarn` shim already exists. You do not need both: keep Corepack, or run `corepack disable yarn` first.

## Install Yarn on Mac (Homebrew)

On macOS you have the same two choices. With Homebrew:

```bash
brew install yarn
```

This installs Yarn 1 Classic as a global binary, which then competes with Corepack's `yarn` shim for the same command name: whichever comes first on your `PATH` wins. If you already use `nvm` or `fnm`, `corepack enable` is the cleaner route on a Mac. If your terminal setup is still the macOS default, my [macOS terminal guide](/en/other/beautify-terminal-on-macos/) covers Homebrew and zsh first.

## Install Yarn on Windows and Linux

**Windows:** install Node.js LTS from the official installer, then open **PowerShell as Administrator** (Corepack writes its shims into `C:\Program Files\nodejs`, which needs admin rights) and run:

```powershell
corepack enable
yarn --version
```

If PowerShell answers `yarn.ps1 cannot be loaded because running scripts is disabled on this system`, allow locally signed scripts for your user once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

**Linux (Ubuntu, Debian, Fedora):** the distribution's `yarn` package is often unrelated or outdated (on Debian/Ubuntu, `cmdtest` provides a different program called `yarn`). Install Node.js with `nvm`, `fnm` or NodeSource, then `corepack enable`, exactly as on macOS.

## Yarn 1 Classic vs Yarn Berry (2, 3, 4): Which Version?

**Use Yarn 4 (Berry) for every new project, and keep Yarn 1 Classic only for existing projects that already depend on it.** Yarn 1 is frozen at 1.22.x and receives only critical fixes. Yarn 4 is the actively developed line; it installs packages with Plug'n'Play by default but can produce a normal `node_modules` folder with one setting.

| | Yarn 1 Classic | Yarn Berry (2, 3, 4) |
|---|---|---|
| Status | Maintenance only (1.22.x) | Active; Yarn 4 is the current stable line |
| How you install it | Global (`npm i -g yarn`, Homebrew) | Per project via Corepack, or `yarnPath` |
| Install strategy | `node_modules` | Plug'n'Play (`.pnp.cjs`) by default; `nodeLinker: node-modules` available |
| Config file | `.yarnrc` | `.yarnrc.yml` |
| Global packages | `yarn global add` | Removed; use `yarn dlx` for one-off tools |
| CI flag | `--frozen-lockfile` | `--immutable` |
| Workspaces, patches, constraints | Basic workspaces | Built in, plus `yarn patch` and constraints |

What comes after Yarn 4: the Yarn team is rewriting Yarn in Rust as **Yarn 6**, which ships its own version manager called Yarn Switch. As of December 2026 its documentation still calls it a preview, so stay on Yarn 4 for real projects and treat the curl installer in the table above as something to try, not to deploy.

### Plug'n'Play errors? Switch to node_modules

If a tool or editor cannot find modules after you move to Yarn 4, Plug'n'Play is the usual reason. You can keep Yarn 4 and go back to a classic `node_modules` folder:

```yaml
# .yarnrc.yml
nodeLinker: node-modules
```

Run `yarn install` again afterwards. For VS Code with Plug'n'Play kept on, `yarn dlx @yarnpkg/sdks vscode` generates the editor integration instead.

## Global Yarn vs Local Yarn: How Yarn Picks a Version

When you type `yarn`, which version runs depends on the folder you are in:

1. **With Corepack enabled**, the shim reads `packageManager` from the nearest `package.json` and runs exactly that version. Folders without the field get Corepack's default.
2. **Without Corepack**, the global Yarn 1 binary looks for a `.yarnrc.yml` containing `yarnPath`. If it finds one, it hands the command to the Yarn release stored at that path (for example `.yarn/releases/yarn-4.19.0.cjs`); if not, Yarn 1 runs the command itself.

You can see the second mechanism with a global Yarn 1 and no Corepack:

```bash
cd my-project
yarn set version stable
# ➤ You don't seem to have Corepack enabled; we'll have to rely on yarnPath instead
# ➤ Saving the new release in .yarn/releases/yarn-4.19.0.cjs
yarn --version   # 4.19.0 inside the project
cd ..
yarn --version   # 1.22.22 outside it
```

This is the behaviour the original post described with `yarn set version berry` and versions 3.6.0 and 1.22.19. It still works, and committing `.yarn/releases/` is a valid choice for teams that cannot rely on Corepack, but with Corepack the `packageManager` field alone is enough.

## Yarn vs npm Commands (Cheat Sheet)

`package.json` and `yarn.lock` relate the same way `package.json` and `package-lock.json` do in npm: the first lists version ranges, the lock file pins the exact versions that were resolved, so commit both. Most daily commands map one to one:

| Task | npm | Yarn 1 Classic | Yarn 4 |
|---|---|---|---|
| Create `package.json` | `npm init` | `yarn init` | `yarn init` |
| Install everything | `npm install` | `yarn` | `yarn` |
| Add a dependency | `npm install lodash` | `yarn add lodash` | `yarn add lodash` |
| Add a dev dependency | `npm install -D typescript` | `yarn add -D typescript` | `yarn add -D typescript` |
| Remove a dependency | `npm uninstall lodash` | `yarn remove lodash` | `yarn remove lodash` |
| Upgrade a dependency | `npm update lodash` | `yarn upgrade lodash` | `yarn up lodash` |
| Run a script | `npm run build` | `yarn build` | `yarn build` |
| Run a tool once | `npx cowsay hi` | `npx cowsay hi` | `yarn dlx cowsay hi` |
| Why is this installed? | `npm explain lodash` | `yarn why lodash` | `yarn why lodash` |
| Install in CI from lockfile | `npm ci` | `yarn install --frozen-lockfile` | `yarn install --immutable` |
| Global install | `npm install -g pkg` | `yarn global add pkg` | not available |

The last row is the one that trips people up: in Yarn 4, `yarn global add` stops with `Usage Error: The 'yarn global' commands have been removed in 2.x - consider using 'yarn dlx'`.

## Yarn vs npm vs pnpm: Which Should You Use?

**There is no wrong answer between npm, Yarn 4 and pnpm in 2026: all three are fast, use lock files and support workspaces.** Pick npm for zero setup, pnpm for the smallest disk use in large monorepos, and Yarn 4 when you want Plug'n'Play, zero-installs, or a project that already uses Yarn. Do not switch an existing repo just for speed.

| | npm | Yarn 4 | pnpm |
|---|---|---|---|
| Comes with Node.js | Yes | Via Corepack (Node ≤ 24) | Via Corepack (Node ≤ 24) |
| Install layout | Flat `node_modules` | Plug'n'Play or `node_modules` | Symlinked `node_modules` + shared store |
| Lock file | `package-lock.json` | `yarn.lock` | `pnpm-lock.yaml` |
| Monorepo workspaces | Yes | Yes, with constraints | Yes, with filtering |
| Main strength | Default everywhere | Strict, reproducible, plugin system | Disk space and strictness |

One rule matters more than the choice itself: use **one** package manager per repository. Mixing `npm install` and `yarn add` in the same project produces two lock files that disagree.

## Common Yarn Errors and Fixes

**`yarn: command not found`**: Yarn is not on your `PATH`. Run `corepack enable` (or `npm install -g corepack` first on Node.js 25+). With `nvm`, every Node version has its own globals, so after `nvm use 24` you need to enable Corepack or reinstall Yarn for that version too.

**`This project's package.json defines "packageManager": "yarn@4.x". However the current global version of Yarn is 1.22.22.`**: the project expects Corepack, but your shell is running a global Yarn 1. Run `corepack enable` and open a new terminal; if `which yarn` still points at the npm or Homebrew copy, uninstall it (`npm uninstall -g yarn` or `brew uninstall yarn`).

**`EACCES: permission denied` during `npm install -g yarn`**: npm's global folder is owned by root. Use a Node version manager instead of `sudo`.

**`EEXIST: file already exists ... yarn`**: Corepack's shim is already there. Use it, or run `corepack disable yarn` before installing through npm.

**`Cannot find matching keyid` from Corepack**: an old Corepack version that does not know the npm registry's newer signing keys. Update it with `npm install -g corepack@latest`.

**`yarn.ps1 cannot be loaded because running scripts is disabled`** on Windows: run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

**Modules not found after upgrading to Yarn 4**: Plug'n'Play is on. Set `nodeLinker: node-modules` in `.yarnrc.yml` and run `yarn install`.

## What to Commit to Git

For a Yarn 4 project that does not use zero-installs, `yarn init` writes this `.gitignore` for you, and it is the [official recommendation](https://yarnpkg.com/getting-started/qa#which-files-should-be-gitignored):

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

Always commit `package.json` (with its `packageManager` field), `yarn.lock` and `.yarnrc.yml` if you have one.

## FAQ

**Is Yarn still used in 2026?** Yes. Yarn 4 is actively maintained and used in many large monorepos, and Yarn 1 Classic still runs countless older projects. npm and pnpm are equally valid choices for new work.

**Should I install Yarn globally?** With Corepack you do not install Yarn at all; you enable Corepack once and each project brings its own version. A global Yarn 1 is only worth it for legacy Yarn 1 projects on machines without Corepack.

**How do I upgrade a project from Yarn 1 to Yarn 4?** Run `corepack use yarn@stable` (or `yarn set version stable`), then `yarn install`. Add `nodeLinker: node-modules` to `.yarnrc.yml` first if you want the migration to change as little as possible, and check that your CI uses `--immutable` instead of `--frozen-lockfile`.

**What does `yarn install` do differently from `npm install`?** Both install what `package.json` lists. Yarn writes `yarn.lock` instead of `package-lock.json`, and Yarn 4 uses Plug'n'Play unless told otherwise.

For everything else, the [official Yarn CLI documentation](https://yarnpkg.com/cli) lists every command and flag.
