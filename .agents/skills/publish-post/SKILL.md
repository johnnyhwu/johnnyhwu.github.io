---
name: publish-post
description: Unified bilingual Hugo blog publishing workflow for DataSci Ocean (johnnyhwu.github.io). Handles all article types from AI-Research/done/unpublished/<Topic>/ — visual interactive paper walkthroughs (with conceptual SVGs in assets/diagrams/ and 1-2 custom interactive JS widgets), AI concept explainers, cross-paper synthesis posts (synthesis: true), Python tutorials, and future news posts. Covers pre-publish SEO check, bilingual authoring, difficulty (1-5) and tags, the required bilingual end-of-article quiz.json, editorial cover generation, dynamic 1200x630 OG image generation, cluster and learning-roadmap registration (data/clusters.yaml, data/roadmaps.yaml), and full automated verification (Hugo build, validate_roadmaps, check_links, check_post_quality, validate_quiz, check_fold, check_layout, check_learning_e2e).
---

# Unified Bilingual Blog Publisher (`publish-post`)

This is the **single official publishing skill** for `johnnyhwu.github.io`. Use it for every new post, normally from `AI-Research/done/unpublished/<Topic>/`; an author-approved concept page may have no upstream topic. To refresh an existing post, start from the Blog Refresher in the `seo` skill; the Hard Rules below still apply.

- **Paper / visual topics** (with `assets/diagrams/*.svg` or complex mechanisms): include conceptual SVG diagrams + original empirical figures + 1–2 bilingual interactive JS widgets (`widgets/*.js`).
- **Pure concept, cross-paper synthesis (`synthesis: true`), Python tutorial, or news topics**: conceptual SVGs and interactive JS widgets are **optional** — keep clean visual hierarchy with `kpi-grid`, `compare`, `admonition`, `fold`, and tables where helpful.

This file is the orchestrator: follow the steps in order. Detailed rules live in `references/` and are loaded at the step that needs them:

| Reference | Read at | Covers |
|---|---|---|
| `references/taxonomy-and-roadmap.md` | steps 5 and 7 | `difficulty` 1–5 rubric, tag rules, `data/roadmaps.yaml` vs `data/clusters.yaml` and the add / new track / leave out decision |
| `references/answer-blocks.md` | steps 5 and 8 | 40–60 word (zh about 60–90 characters) answer blocks: where, how, example, what is checked |
| `references/quiz-guidelines.md` | step 5b | `quiz.json` contract, 1–5 questions, anti-overfit red lines, anchors |
| `.agents/skills/seo/SKILL.md` | steps 1 and 7 | keyword / slug checks, `seo/followups.md`, `link_graph.py` |

## Hard Rules

1. **Clean Markdown body + isolated visual/interactive shortcodes**: Never paste raw Tailwind/HTML study notes into `index.*.md`. Keep headings, paragraphs, tables, and `{{< image ... >}}` in clean Markdown so downstream consumers parse `index.zh-tw.md` cleanly.
2. **Math delimiters**: Inline math MUST use `\(...\)`, display math `$$...$$`. Never use single `$...$` (disabled in `config/_default/markup.toml` to protect currency strings like `"$50"`). A `<` inside math (`\(\mathcal{I}_{<t}\)`) is safe: `layouts/_markup/render-passthrough.html` escapes it. Never remove that hook; without it the formula breaks and the reading time is truncated.
3. **Avoid unclosed CJK bold `**`**: Never end `**...**` with full-width punctuation (`）`, `」`, `。`) immediately followed by a CJK character, and never put a space before the closing `**` (`**標題: **`). `scripts/check_post_quality.py` checks built HTML for literal `**`.
4. **Required front matter**:
   - Always include `url: "<section>/:contentbasename"`, `featuredImage: "cover.png"`, `featuredImagePreview: "cover.png"`, `toc: true`, `math: true` (when math is present), and an integer `difficulty: 1`–`5` (same in both languages; rubric in `references/taxonomy-and-roadmap.md`).
   - Keep English `title` **≤ 52 characters** with key search terms front-loaded.
   - For cross-paper synthesis posts (source `article.md` line 1 has `<!-- SYNTHESIS-ARTICLE: ... -->`), place under `ai-concept` and set **`synthesis: true`** in both `index.zh-tw.md` and `index.en.md`.
5. **Human Taiwanese engineer voice — never thin or AI-sounding**:
   - Right after the opening answer block (Hard Rule 10), continue with a concrete, relatable engineering scenario hook.
   - Keep full explanatory depth (intuition before math, concrete numerical walkthroughs, honest caveats). Avoid AI clichés (「本文將深入探討」、「總而言之」、「值得關注的是」、「賦能」).
   - Main prose must remain self-contained even if a reader skips clicking interactive widgets.
   - Keep `zh-TW` and `en` information density balanced (both native, never a thin summary for English).
6. **Never leak layout implementation details in captions**: Never write "(桌面橫版／手機豎版自動切換)" in figure captions.
7. **Cover & Dynamic OG Image**:
   - Render `cover.png` at `1280×720` (2× DPR) using Playwright with the fixed DataSci Ocean brand palette (`#F4F0E8` / `#0A2229` / `#076876` / `#B57F1F`).
   - Generate the bilingual `1200×630` share cards (step 6); `layouts/_partials/seo.html` prioritizes them for `og:image`.
   - Visually inspect `cover.png`, `og-zh-tw.png`, `og-en.png`, and widget screenshots (desktop + 390px mobile, light + dark) via a subagent; filter out third-party AdSense `[Report Only]` CSP messages during Playwright checks.
8. **Stay inside this repo and stop at the PR**: roles, worktree isolation, build output dir and delivery steps are in `AGENTS.md` §1 and §5. Never edit inside the `AI-Research` submodule or run downstream repo code from here.
9. **Faithful to the source**: every number, claim and caveat must be traceable to the upstream `article.md` or a cited source. Label illustrative values as illustrative.
10. **Answer blocks (GEO)**: every new post, in both languages, opens with a self-contained answer block and has one directly under each key H2 (question, definition, comparison, main result): 40–60 English words / about 60–90 Chinese characters, answer first, with concrete numbers and their conditions, no warm-up. Spec and example: `references/answer-blocks.md`.

## Step-by-Step Procedure

### 1. Pre-Publish SEO & Upstream Check
- Run `.agents/skills/seo/SKILL.md` pre-publish check (outside demand, site vocabulary, slug / query collisions, title); its results feed the title, H2s, first paragraph and description.
- When the post comes from `AI-Research`, pull the latest submodule pointer inside the worktree (do not edit its files; the pointer bump is committed with the post):
  ```bash
  git submodule update --init --remote AI-Research
  ```
- Decide the target section (`AGENTS.md` §1). Create `content/posts/<section>/<slug>/`.

### 2. Gather Upstream Assets (When Present)
- If `AI-Research/done/unpublished/<Topic>/assets/diagrams/*.svg` exists, copy conceptual SVGs into `diagrams/`.
- If `assets/image-manifest.json` exists, select 4–6 key empirical paper figures and copy their PNGs into the post bundle with readable filenames (`fig1-*.png`, etc.).

### 3. Design & Render Editorial Cover (`cover.png`)
Generate a minimal editorial geometric cover to the spec in Hard Rule 7 (background `#F4F0E8`, primary ink `#0A2229`, accents `#076876` and `#B57F1F` / `#E5B354`), then visually inspect the rendered `cover.png`.

### 4. Build Interactive Widgets (`widgets/*.js`, Optional for Non-Paper Posts)
For paper/mechanism posts, build 1–2 bilingual interactive JS widgets:
- Module signature (matches `layouts/_shortcodes/widget.html`):
  ```js
  export default function initWidget(rootEl, { lang }) { ... }
  ```
- Support both `lang === 'en'` and `zh-tw`, style strictly with site CSS tokens (`var(--bg-page)`, `var(--bg-surface)`, `var(--border)`, `var(--accent)`, `var(--text-heading)`, `var(--text-primary)`, `var(--emerald)`, `var(--amber)`, `var(--rose)`), and escape `<` / `>` in `innerHTML`.

### 5. Write Bilingual `index.zh-tw.md` and `index.en.md`
Set `difficulty` and `tags` per `references/taxonomy-and-roadmap.md` §1–2. Write the answer blocks per `references/answer-blocks.md`. Skeleton of each language file:

```markdown
> **論文資訊**：… (paper posts only)

<opening answer block: what it is + main finding + number + condition>

<scenario hook, then kpi-grid or other visuals>

## <question / definition / comparison H2>

<answer block>

<explanation, figures, tables>
```

Use the theme's visual shortcodes naturally:
- `{{< kpi-grid cols="4" >}}` + `{{< kpi label="..." value="..." tone="blue|emerald|amber|rose" >}}...{{< /kpi >}}`
- `{{< widget name="<widget-name>" title="..." hint="..." >}}`
- `{{< diagram desktop="diagrams/...-desktop.svg" mobile="diagrams/...-mobile.svg" caption="..." >}}`
- `{{< image src="fig1-....png" caption="..." >}}`
- `{{< compare >}}` + `{{< compare-item title="..." tone="emerald|rose" >}}...{{< /compare-item >}}`
- `{{< admonition type="tip|warning|info" title="..." >}}...{{< /admonition >}}`
- `{{< fold "Title" "info|warning|abstract" >}}...{{< /fold >}}`

### 5b. Write the Bilingual End-of-Article Quiz (`quiz.json`, Required)
Every new post ships one `quiz.json` in its bundle. Read `references/quiz-guidelines.md` first: 1–5 questions sized to the post's core ideas (never padded to 5), anti-overfit red lines (no experiment numbers, no author-local examples or section references, no trivial parameters), and per-language `sectionAnchor` heading ids copied from the built page. Validated in step 8.

### 6. Generate Dynamic OG Images (`og-zh-tw.png` & `og-en.png`)
```bash
bash scripts/node.sh scripts/generate_og_images.js --post <section>/<slug>
```
Visually verify both generated `1200×630` share cards.

### 7. Register Cluster, Evaluate Learning Roadmap & SEO Follow-up
- Add `<section>/<slug>` to the matching cluster(s) in `data/clusters.yaml` (every post; drives SEO internal links).
- Evaluate `data/roadmaps.yaml` with the decision tree in `references/taxonomy-and-roadmap.md` §3 (a new track needs the user's agreement).
- Run `.agents/skills/seo/SKILL.md` post-publish registration (`seo/followups.md` + `link_graph.py`).

### 8. Full Automated Verification (All Must Exit 0)
Run block **A** of `AGENTS.md` §5.3 with this post's `<section>/<slug>` (`check_fold.js` only when the post uses `{{< fold >}}`), plus block **B** when the post adds or changes tags. Resolve answer-block `WARN` lines from `check_post_quality.py`, or explain them in the PR. What each check proves: `docs/testing-and-ops.md` §2.

If interactive widgets are present, run a Playwright check clicking through every widget in `zh-tw` + `en` at `1440px` and `390px` (0 JS `pageerror`, 0 horizontal overflow).

### 9. Open the PR & Hand Off
Follow `AGENTS.md` §5.2 (stage explicit paths and commit, merge `origin/main`, clean up, open the PR, do not merge it). The PR description also carries:
- the **SEO** block required by the `seo` skill;
- **Hand-off** items: the search-index refresh after merge (`AGENTS.md` §5.4) and, when the post came from `AI-Research/done/unpublished/<Topic>/`, the bucket move, which the root Main Agent can start once this PR is open (`distribute`, Flow C). Repeat both in the final report.
