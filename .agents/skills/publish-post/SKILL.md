---
name: publish-post
description: Unified bilingual Hugo blog publishing workflow for DataSci Ocean (johnnyhwu.github.io). Handles all article types from AI-Research/done/unpublished/<Topic>/ — visual interactive paper walkthroughs (with conceptual SVGs in assets/diagrams/ and 1-2 custom interactive JS widgets), AI concept explainers, cross-paper synthesis posts (synthesis: true), Python tutorials, and future news posts. Covers pre-publish SEO check, bilingual authoring, the required bilingual end-of-article quiz.json, editorial cover generation, dynamic 1200x630 OG image generation, cluster registration, and full automated verification (Hugo build, check_links, check_post_quality, validate_quiz, check_fold, check_layout, check_learning_e2e).
---

# Unified Bilingual Blog Publisher (`publish-post`)

This is the **single official publishing skill** for `johnnyhwu.github.io`. Use it for every post published from `AI-Research/done/unpublished/<Topic>/` (or when updating an existing post).

- **Paper / visual topics** (with `assets/diagrams/*.svg` or complex mechanisms): include conceptual SVG diagrams + original empirical figures + 1–2 bilingual interactive JS widgets (`widgets/*.js`).
- **Pure concept, cross-paper synthesis (`synthesis: true`), Python tutorial, or news topics**: conceptual SVGs and interactive JS widgets are **optional** — keep clean visual hierarchy with `kpi-grid`, `compare`, `admonition`, `fold`, and tables where helpful.

## Hard Rules

1. **Clean Markdown body + isolated visual/interactive shortcodes**: Never paste raw Tailwind/HTML study notes into `index.*.md`. Keep headings, paragraphs, tables, and `{{< image ... >}}` in clean Markdown so downstream consumers parse `index.zh-tw.md` cleanly.
2. **Math delimiters**: Inline math MUST use `\(...\)`, display math `$$...$$`. Never use single `$...$` (disabled in `config/_default/markup.toml` to protect currency strings like `"$50"`).
3. **Avoid unclosed CJK bold `**`**: Never end `**...**` with full-width punctuation (`）`, `」`, `。`) immediately followed by a CJK character. `scripts/check_post_quality.py` checks built HTML for literal `**`.
4. **Required front matter**:
   - Always include `url: "<section>/:contentbasename"`, `featuredImage: "cover.png"`, `featuredImagePreview: "cover.png"`, `toc: true`, `math: true` (when math is present).
   - Keep English `title` **≤ 52 characters** with key search terms front-loaded.
   - For cross-paper synthesis posts (source `article.md` line 1 has `<!-- SYNTHESIS-ARTICLE: ... -->`), place under `ai-concept` and set **`synthesis: true`** in both `index.zh-tw.md` and `index.en.md`.
5. **Human Taiwanese engineer voice — never thin or AI-sounding**:
   - Open with a concrete, relatable engineering scenario hook.
   - Keep full explanatory depth (intuition before math, concrete numerical walkthroughs, honest caveats). Avoid AI clichés (「本文將深入探討」、「總而言之」、「值得關注的是」、「賦能」).
   - Main prose must remain self-contained even if a reader skips clicking interactive widgets.
   - Keep `zh-TW` and `en` information density balanced (both native, never a thin summary for English).
6. **Never leak layout implementation details in captions**: Never write "(桌面橫版／手機豎版自動切換)" in figure captions.
7. **Cover & Dynamic OG Image**:
   - Render `cover.png` at `1280×720` (2× DPR) using Playwright with the fixed DataSci Ocean brand palette (`#F4F0E8` / `#0A2229` / `#076876` / `#B57F1F`).
   - Run `scripts/node.sh scripts/generate_og_images.js --post <section>/<slug>` to generate bilingual `1200×630` share cards (`og-zh-tw.png` & `og-en.png`), which `layouts/_partials/seo.html` automatically prioritizes for `og:image`.
   - Visually inspect `cover.png`, `og-zh-tw.png`, `og-en.png`, and widget screenshots (desktop + 390px mobile, light + dark) via a subagent; filter out third-party AdSense `[Report Only]` CSP messages during Playwright checks.
8. **Worktree & concurrency isolation**:
   - Always build in a worktree (`repos/johnnyhwu.github.io/.worktrees/<slug>`), symlink `.tools` from the main clone during local builds/tests, build into a **worktree-local output dir** (`-d public`, never the shared `.tools/public`), and **`rm -f .tools` and `rm -rf public` before `git add`**.
9. **Zero cross-repo edits**:
   - **Never `cd AI-Research` to create branches or `git mv` inside the submodule**, and never run downstream repo code from here. After opening/merging the blog PR, hand off the `AI-Research` bucket move (`done/unpublished` → `done/published`) to the root Main Agent (`distribute` skill).

## Step-by-Step Procedure

### 1. Pre-Publish SEO & Upstream Check
- Run `.agents/skills/seo/SKILL.md` pre-publish check (target keyword, slug collision, English title ≤ 52 chars).
- Pull latest `AI-Research` submodule pointer inside the worktree:
  ```bash
  git submodule update --init --remote AI-Research
  ```
- Decide the target section (`paper-intro`, `ai-concept`, `python-tutorial`, or `other`). Create `content/posts/<section>/<slug>/`.

### 2. Gather Upstream Assets (When Present)
- If `AI-Research/done/unpublished/<Topic>/assets/diagrams/*.svg` exists, copy conceptual SVGs into `diagrams/`.
- If `assets/image-manifest.json` exists, select 4–6 key empirical paper figures and copy their PNGs into the post bundle with readable filenames (`fig1-*.png`, etc.).

### 3. Design & Render Editorial Cover (`cover.png`)
Generate a `1280×720` (2× DPR) minimal editorial geometric cover via Playwright matching the DataSci Ocean palette:
- Background `#F4F0E8`, primary ink `#0A2229`, brand accent `#076876` and `#B57F1F` / `#E5B354`.
- Visually inspect the rendered `cover.png`.

### 4. Build Interactive Widgets (`widgets/*.js`, Optional for Non-Paper Posts)
For paper/mechanism posts, build 1–2 bilingual interactive JS widgets:
- Module signature (matches `layouts/_shortcodes/widget.html`):
  ```js
  export default function initWidget(rootEl, { lang }) { ... }
  ```
- Support both `lang === 'en'` and `zh-tw`, style strictly with site CSS tokens (`var(--bg-page)`, `var(--bg-surface)`, `var(--border)`, `var(--accent)`, `var(--text-heading)`, `var(--text-primary)`, `var(--emerald)`, `var(--amber)`, `var(--rose)`), and escape `<` / `>` in `innerHTML`.

### 5. Write Bilingual `index.zh-tw.md` and `index.en.md`
Use the theme's visual shortcodes naturally:
- `{{< kpi-grid cols="4" >}}` + `{{< kpi label="..." value="..." tone="blue|emerald|amber|rose" >}}...{{< /kpi >}}`
- `{{< widget name="<widget-name>" title="..." hint="..." >}}`
- `{{< diagram desktop="diagrams/...-desktop.svg" mobile="diagrams/...-mobile.svg" caption="..." >}}`
- `{{< image src="fig1-....png" caption="..." >}}`
- `{{< compare >}}` + `{{< compare-item title="..." tone="emerald|rose" >}}...{{< /compare-item >}}`
- `{{< admonition type="tip|warning|info" title="..." >}}...{{< /admonition >}}`
- `{{< fold "Title" "info|warning|abstract" >}}...{{< /fold >}}`

### 5b. Write the Bilingual End-of-Article Quiz (`quiz.json`, Required)
Every new post ships a single `quiz.json` in its bundle (`content/posts/<section>/<slug>/quiz.json`); `layouts/_partials/article-quiz.html` renders it after the article and `assets/js/learning.js` grades it (soft amber review state, "back to the section" jump, confetti, auto Mark as Done, share, next post from `data/clusters.yaml`).
```json
{ "version": 1, "questions": [ {
  "id": "kebab-case-id", "type": "mc",
  "sectionAnchor": { "zh-tw": "<zh heading id>", "en": "<en heading id>" },
  "question":      { "zh-tw": "...", "en": "..." },
  "options":       { "zh-tw": ["...", "...", "..."], "en": ["...", "...", "..."] },
  "answer": 0,
  "explanation":   { "zh-tw": "...", "en": "..." }
} ] }
```
- **1–5 questions, sized to the post's density of core ideas — fewer beats padding.** A short single-technique post usually needs 1–3; a deep mechanism or engineering post 3–5. Never invent trivial questions to reach 5. `type` is `mc` (3–5 options) or `tf` (exactly 2 options, `正確／錯誤` · `True／False`); `answer` is the 0-based index. Vary the position of the correct option and keep option lengths comparable (the right answer should not be the only long one).
- **Anti-overfit red lines.** Each question must still be worth answering a month later, without the article open:
  - ✅ Ask about what a reader should take away: the core concept, the intuition behind a mechanism, the *why* and the trade-off, common real-world mistakes and misconceptions, and transferable engineering judgement (when to pick A over B, what to check first when X breaks).
  - ❌ No specific experiment numbers, scores or speed-ups (e.g. "about 37% faster", "won within 4 epochs"); no hyper-specific constants or tiny parameters that do not change the reader's judgement (default pool sizes, version numbers, error codes, field names, keyboard shortcuts, which button saves the form).
  - ❌ No questions about the author's local examples or document structure ("which three labels did the author's example use", "in section 3 of this post", "which way does the article fix it", "line 7 of the code"); rephrase the idea so it stands on its own.
  - ❌ No fill-in-the-blank recall of exact wording, and no two questions testing the same idea.
- Distractors should be plausible misreadings (e.g. a neighbouring concept), never trick wording. The explanation is warm and teaches: why the answer is right **and** why the tempting wrong one is wrong.
- `sectionAnchor` is the **built heading id** of the section that answers the question, per language (zh ids keep CJK, e.g. `mem0-的記憶管理方式`; copy them from `public/<section>/<slug>/index.html` after a build).
- Same text rules as the article: inline math only as `\\(...\\)` in JSON, no single `$` math, balanced `**` without full-width punctuation before CJK.
- Run `python3 scripts/validate_quiz.py --post <section>/<slug> --public public` after the build (included in step 8).

### 6. Generate Dynamic OG Images (`og-zh-tw.png` & `og-en.png`)
```bash
bash scripts/node.sh scripts/generate_og_images.js --post <section>/<slug>
```
Visually verify both generated `1200×630` share cards.

### 7. Register Topic Cluster & SEO Follow-up
- Add `<section>/<slug>` to the matching cluster(s) in `data/clusters.yaml`.
- Run `.agents/skills/seo/SKILL.md` post-publish registration (`seo/followups.md` + `link_graph.py`).

### 8. Full Automated Verification (All Must Exit 0)
```bash
bash scripts/hugo.sh --gc --minify -d public
python3 scripts/check_links.py public
python3 scripts/check_post_quality.py <section>/<slug> --public public
python3 scripts/validate_quiz.py --post <section>/<slug> --public public
bash scripts/node.sh tests/check_fold.js <section>/<slug> --root public
bash scripts/node.sh scripts/check_layout.js <section>/<slug> --root public
bash scripts/node.sh tests/check_learning_e2e.js --root public
```
`validate_quiz.py` proves the schema and that every `sectionAnchor` is a real heading in both built pages; `check_learning_e2e.js` answers every quiz in the site (zh-TW + en, 1440px + 390px) and must stay green.
If interactive widgets are present, run a Playwright check clicking through every widget in `zh-tw` + `en` at `1440px` and `390px` (0 JS `pageerror`, 0 horizontal overflow).

### 9. Clean Up & Open PR
- Remove temporary build output and symlink: `rm -rf public && rm -f .tools`.
- Merge latest `origin/main` into the branch before pushing; verify `AI-Research` submodule pointer points to a commit on `AI-Research`'s `main`.
- Commit, push, and open the PR. Notify the root Main Agent to run `distribute` (Flow C) for the `AI-Research` bucket move companion PR.
