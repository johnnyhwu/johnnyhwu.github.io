---
name: interactive-paper-post
description: Publish a next-generation bilingual visual & interactive paper post from an upstream AI-Research topic (especially those created from Gemini visual HTML notes with extracted SVGs in assets/diagrams/ plus PDF empirical figures in assets/image-manifest.json). Handles blog narrative adaptation (scenario hook, bilingual parity, <=52-char EN title), diagram convergence (SVG diagrams + original paper figures), 1-2 custom interactive JS widgets, editorial cover generation, topic cluster registration, and full automated verification (Hugo build, check_links, check_post_quality, check_fold, check_layout, and Playwright widget tests).
---

# Interactive Paper Post Publisher (Next-Gen Visual + Interactive Workflow)

Use this skill when publishing a topic from `AI-Research/done/unpublished/<Topic>/` that includes visual conceptual SVGs (`assets/diagrams/*.svg`) or when the user asks for an **interactive / visual paper post**. (For legacy Markdown-only topics without SVGs/widgets, `blog-planner` + `hugo-publisher` remains fully supported.)

## Hard Rules

1. **Clean Markdown body + isolated visual/interactive shortcodes**: Never paste raw Tailwind/HTML study notes into `index.*.md`. Keep headings, paragraphs, tables, and `{{< image ... >}}` in clean Markdown so downstream repos (`datasciocean-concept-wiki`, `datasciocean-podcast`) parse `index.zh-tw.md` with zero breakage.
2. **Inline math MUST use `\(...\)`**, display math `$$...$$`. Never use single `$...$` (disabled in `config/_default/markup.toml` to protect currency strings like `"$50"`).
3. **Avoid unclosed CJK bold `**`**: Never end `**...**` with full-width punctuation (`）`, `」`, `。`) immediately followed by a CJK character (put parentheses/punctuation outside `**...**` or add a space). `scripts/check_post_quality.py` checks built HTML for any literal `**`.
4. **Required front matter**: Always include `url: "<section>/:contentbasename"`, `featuredImage: "cover.png"`, `featuredImagePreview: "cover.png"`, `toc: true`, `math: true`, and keep English `title` **≤ 52 characters** with key search terms front-loaded.
5. **Human Taiwanese engineer voice — never thin or AI-sounding**:
   - Open with a concrete, relatable engineering scenario hook before introducing the paper's architecture.
   - Keep full explanatory depth (intuition before math, concrete numerical walkthroughs, honest caveats). Do **not** over-compress into terse bullet summaries or use AI clichés (「本文將深入探討」、「總而言之」、「值得關注的是」、「賦能」).
   - Main prose must remain self-contained even if a reader skips clicking the interactive widgets; widgets extend intuition through hands-on exploration.
   - Keep `zh-TW` and `en` information density balanced (both native, never a thin summary for English).
6. **Never leak layout implementation details in captions**: Never write "(桌面橫版／手機豎版自動切換)" in figure captions.
7. **Cover spec overrides legacy `check_cover.py`**: Use `1280×720` (2× DPR) with the fixed DataSci Ocean brand palette (`#F4F0E8` / `#0A2229` / `#076876` / `#B57F1F`). Visually inspect `cover.png` and widget screenshots (desktop + 390px mobile, light + dark) via a subagent; filter out third-party AdSense `[Report Only]` CSP console messages during Playwright checks.
8. **Always build in a worktree** (`repos/johnnyhwu.github.io/.worktrees/<slug>`), symlink `.tools` during local builds/tests (use `-d public` or a worktree-local dir to avoid overwriting the main clone's `.tools/public` if running in parallel), and **remove `.tools` symlink before `git add`**.

## Step-by-Step Procedure

### 1. Gather Upstream Assets (Diagram Convergence)
Create `content/posts/<section>/<slug>/` with `diagrams/` and `widgets/`:
- Copy conceptual SVGs from `AI-Research/done/unpublished/<Topic>/assets/diagrams/*.svg` into `diagrams/`.
- Select 4–6 key empirical paper figures from `AI-Research/done/unpublished/<Topic>/assets/image-manifest.json` (main benchmark results, ablations, scaling/trade-off plots, failure analyses) and copy their PNGs into the post bundle with readable filenames (`fig1-*.png`, etc.).

### 2. Design & Render Editorial Cover (`cover.png`)
Generate a `1280×720` (2x DPR) minimal editorial geometric cover using Playwright HTML rendering matching the DataSci Ocean brand palette:
- Background: warm paper `#F4F0E8`
- Primary ink: deep sea `#0A2229`
- Brand accent: deep teal `#076876` and brass gold `#B57F1F` / `#E5B354`
- 1 clear geometric metaphor representing the paper's core mechanism + clean serif/display paper name. Visually inspect the rendered `cover.png`.

### 3. Build 1–2 Custom Interactive Widgets (`widgets/*.js`)
Choose 1–2 mechanisms in the paper that readers truly understand better by clicking, filtering, or stepping through (e.g., component cost explorer, step-by-step algorithm/routing simulator, interactive trade-off slider).
- Module signature (matches `layouts/_shortcodes/widget.html`):
  ```js
  export default function initWidget(rootEl, { lang }) { ... }
  ```
- Support both `lang === 'en'` and `zh-tw`.
- Style strictly with site CSS tokens (`var(--bg-page)`, `var(--bg-surface)`, `var(--border)`, `var(--accent)`, `var(--text-heading)`, `var(--text-primary)`, `var(--emerald)`, `var(--amber)`, `var(--rose)`) so light mode, dark mode, and mobile (`390px`) work automatically with 0 overflow.
- Escape `<` and `>` when interpolating file paths or tags into `innerHTML`.

### 4. Write Bilingual `index.zh-tw.md` and `index.en.md`
Use the theme's visual shortcodes naturally:
- `{{< kpi-grid cols="4" >}}` + `{{< kpi label="..." value="..." tone="blue|emerald|amber|rose" >}}...{{< /kpi >}}`
- `{{< widget name="<widget-name>" title="..." hint="..." >}}`
- `{{< diagram desktop="diagrams/...-desktop.svg" mobile="diagrams/...-mobile.svg" caption="..." >}}` (automatically gets click-to-zoom Lightbox!)
- `{{< image src="fig1-....png" caption="..." >}}` (for original PDF empirical figures)
- `{{< compare >}}` + `{{< compare-item title="..." tone="emerald|rose" >}}...{{< /compare-item >}}`
- `{{< admonition type="tip|warning|info" title="..." >}}...{{< /admonition >}}`
- `{{< fold "Title" "info|warning|abstract" >}}...{{< /fold >}}`

### 5. Register Topic Cluster (`data/clusters.yaml`)
Add `<section>/<slug>` to the matching cluster(s) in `data/clusters.yaml` (so `layouts/_partials/related.html` generates bidirectional cluster links and hides redundant tag cards).

### 6. Full Automated Verification (All Must Exit 0)
```bash
bash .agents/skills/hugo-publisher/scripts/hugo.sh --gc --minify -d .tools/public
python3 .agents/skills/hugo-publisher/scripts/check_links.py .tools/public
python3 scripts/check_post_quality.py <section>/<slug> --public .tools/public
NODE_PATH="$PWD/.tools/node_modules" PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" \
  PATH="$PWD/.tools/node/node-v22.23.5-darwin-arm64/bin:$PATH" \
  node tests/check_fold.js <section>/<slug>
NODE_PATH="$PWD/.tools/node_modules" PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" \
  PATH="$PWD/.tools/node/node-v22.23.5-darwin-arm64/bin:$PATH" \
  node .agents/skills/hugo-publisher/scripts/check_layout.js <section>/<slug>
```
Also run a quick Playwright check clicking through every interactive widget in `zh-tw` + `en` and `1440px` + `390px` (confirming 0 JS `pageerror` and 0 horizontal overflow), and confirm `datasciocean-concept-wiki`'s `wikilib.load_blog("<slug>", ...)` parses `index.zh-tw.md` cleanly.

### 7. Publish & Sync `AI-Research`
- Remove `.tools` symlink before staging (`rm -f .tools`), commit, and push/open PR.
- In `AI-Research`, move `done/unpublished/<Topic>` → `done/published/<Topic>`, rewrite `assets/image-manifest.json` bucket prefix, and pass `verify_manifest.py`.
