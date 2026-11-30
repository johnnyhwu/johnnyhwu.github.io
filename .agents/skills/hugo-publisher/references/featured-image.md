# Featured images: generate one per post with `canvas-design`

Every post needs a `featuredImage`, and the default way to get one is to **design an original cover with the
`canvas-design` skill** (`.agents/skills/canvas-design/`, vendored verbatim from
`ComposioHQ/awesome-claude-skills`). Don't reuse a paper figure as the cover and don't go looking for stock
photos. The order of preference is in `hugo-conventions.md`, "Featured image"; this file is the how-to for
the generated case.

`canvas-design` is a generic "make art" skill: it asks for a written design philosophy, then an expression of
it on a canvas. **Each post's cover gets its own visual style.** Two covers that share a palette, typeface and
layout read as one template, which is the opposite of what a cover is for. So only the technical contract
is fixed; the look is not.

Two worked examples live in `featured-image-example/`: `render.py` (Resource2Skill: dark ink background,
ember and ice-blue line work, a stream converging on an aperture) and `render-rrsi.py` (RRSI: light paper
background, flat vermilion and ink, a condensed poster title, a plot). They are deliberately unlike each other.
A third, `render-ctx2skill.py` (Ctx2Skill: cobalt blueprint, serif display face with a mono, large type), is the
reference for **sizes**: the first two draw their annotation labels at 10 to 11.5px, which is below the minimum
in the table below, so copy their mechanics (supersampling, margins, text helpers, preview) but not their font
sizes. Write a new script and never reuse any of the three's palette, type pairing or composition for another post.

## What is fixed (the technical contract)

| | |
|---|---|
| Canvas | Design on a **1200x630 logical** canvas, draw at **3x** and downsample (LANCZOS) to **1800x945** (PNG or WebP). Link previews want about 1.9:1, and 1.5x keeps lines crisp on high-DPI screens. Keep file weight under **250 KB** (use `check_cover.py --webp` when a PNG is heavy) to protect mobile LCP. |
| Output | `featured-image.png` (or `featured-image.webp` if both language files set `featuredImage: "featured-image.webp"`) in the post's page bundle. Never put the philosophy `.md` in the bundle: Hugo would treat it as a content file. |
| Text language | **English only.** One image serves both `index.en.md` and `index.zh-tw.md`, and the bundled fonts have no CJK glyphs. |
| Legibility & minimalism | 60px margin on all four sides (bottom edge too: text baselines stay above y=570 on the 630px canvas); nothing touches, overlaps or leaves the canvas. **Poster, not Figure 2:** at most 1 central metaphor and 3–5 large visual elements—avoid dense multi-panel diagrams, micro-labels, and `SCHEMATIC` fine print. The leftmost 40% stays calm near the top because list pages crop covers. |
| Minimum sizes (logical px, 1200x630) | Title **100px or larger** (wide display faces); every label a reader is meant to read **15px or larger** (so it survives a 300px feed thumbnail). Hairlines 2px or thicker, shapes big enough that a node or bar is still recognisable at 300px wide. |
| Fonts | Only the files in `canvas-design/canvas-fonts/`. |
| Honesty | Labels use only terms and numbers the article contains. Never invent a statistic, logo, or venue. |

## Cohesive Visual System by Topic Cluster (instead of random palette roulette)

Every hue and font in `canvas-fonts/` has already been used at least once (`generated-covers.md`). Rather than forcing
awkward random colour pairings just to avoid repeating, pick a **cohesive editorial palette family matched to the post's
topic cluster**, and vary the **visual metaphor and composition** per post so covers feel like one recognizable publication:

| Topic Cluster | Recommended Palette Family | Display + Mono Pairing Ideas |
|---|---|---|
| Agent Memory & Context | Warm dark slate / charcoal + amber or electric cyan accent | `Instrument Sans` / `IBM Plex Serif` + `JetBrains Mono` |
| Agent Execution & Skills | Warm ivory / limestone + deep ink + vermilion or forest teal accent | `Lora Bold` / `Bricolage Grotesque` + `Red Hat Mono` |
| Video & Multimodal (VLM) | Sunlit warm paper or deep midnight indigo + saturated teal / coral accent | `Young Serif` / `Lora Bold` + `DM Mono` |
| RAG & Retrieval | Deep olive or warm kraft + chalk ink + tangerine accent | `Crimson Pro Bold` / `Outfit Bold` + `IBM Plex Mono` |
| Training, Alignment & Systems | Cool off-white / pale slate + navy ink + signal orange or emerald accent | `Work Sans Bold` / `Geist Mono Bold` + `DM Mono` |

Still check `generated-covers.md` on `origin/main` so two adjacent posts don't share the exact same layout and add your
row when done.

## How to find the idea

1. **Find the one mechanism.** Start from the plan's `meta.cover_brief` (the Planner already named the central
   mechanism and the labels it allows, each tied to a ledger item); read the plan or `article.md`, never the PDF,
   if you need more. Pick the single idea the post spends most of its length on. Express it as a *flow* or a *structure*: a stream converging on a point, a
   tree branching, layers stacking, a loop closing, a gate splitting traffic. Resource2Skill is "a dense
   stream of video distilled through one aperture into a hierarchical skill tree".
2. **Write the design philosophy** (4 to 6 paragraphs, per `canvas-design`) and keep it in the scratchpad.
   Keep it generic, as the skill says, with no mention of the post's topic. Reusing the example's movement
   name is fine only if the picture is genuinely the same kind of thing.
3. **Embed one subtle reference.** The skill's "deduce the subtle reference" step is where the post's real
   finding goes: in Resource2Skill the three non-video sources are drawn as thin dashed lines, so "video beats
   the other three combined" is visible without a caption.
4. **Annotations are data, not decoration.** Headers, labels and any values line may only use
   terms and numbers that appear in the article (Resource2Skill's 66.8 / 59.4 come from its Table 3, and
   11.9 pp from its intro). If the post has no number worth showing, leave the line out. Never invent a
   statistic, a logo or a venue.
5. **Title text** is the method or concept name as the post uses it. Size it to the layout you chose (scale
   down rather than wrap if it is long) and keep it clear of the drawing.

## Workflow

```bash
uv sync                                  # once: creates .venv/ from pyproject.toml (Pillow, numpy)
uv run python render.py <scratch dir>    # writes featured-image.png and a 1000px preview.jpg
```

1. Draw it. Use supersampled `PIL.ImageDraw` as the examples do. It is dependency-light and runs in the
   sandbox.
2. **Look at `preview.jpg`** (1000px wide, about 40KB), not the 1800px original. Viewing your own draft yourself
   is fine here, since you need the pixels for the next edit; for a second opinion on a finished draft, a
   subagent can review it and report back in text (`SKILL.md` hard rule 2). Check, in this order: no
   overlap, nothing past the margins, the title isn't cramped, the one lit element is obvious, and every
   label is legible. Then **judge it at feed size**: imagine the same picture 300px wide (list pages and link
   previews show it that small). If a label or shape you care about would not survive that, it is too small:
   enlarge it or remove it, because fewer, bigger elements beat many small ones.
3. Refine instead of adding. If it feels unfinished, make what is already there crisper (spacing, opacity,
   alignment) rather than adding shapes. `canvas-design`'s own final step says the same.
4. Run `uv run python .agents/skills/hugo-publisher/scripts/check_cover.py <png> --thumb <scratch>/thumb-300.jpg` for
   size, margins, file weight (< 250 KB), and a real **300px feed thumbnail**. Glance at `thumb-300.jpg` for 2 seconds
   (squint test): if the single focal metaphor or title isn't immediately legible, simplify before shipping. Pass
   `--webp` if the PNG exceeds 250 KB.
5. Copy the PNG into the bundle as `featured-image.png`, set `featuredImage: "featured-image.png"` in both
   language files, and re-run `verify_post.py`.

## What to say in the PR

Say it is a **generated original illustration**, not a sourced photo and not a figure from the paper. State
what it depicts in a sentence, list every number or label that appears in it with where in the article it
comes from, and give the output size. A human may swap it later; the PR note makes that easy.

## Fallbacks

- **Source ships a real cover**: use it and skip generation; see `hugo-conventions.md`.
- **Pillow cannot be installed** (no network, blocked index): reuse the article's most representative
  figure as `featured-image.png` and say in the PR that generation was
  skipped and why. Don't hand-edit a figure.
- **No honest metaphor comes to mind** (a pure how-to with no mechanism): draw the abstract skeleton of the
  steps (a simple pipeline of nodes) rather than decorating. Say so in the PR.
