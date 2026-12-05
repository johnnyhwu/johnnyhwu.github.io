# johnnyhwu.github.io

This repo is the **Hugo repo** (`HUGO_REPO`) — the published blog — and runs Steps 3 and 4 of a 4-step blog
pipeline. Step 1 (Parser) and Step 2 (Writer) run in a *separate* repo, `johnnyhwu/AI-Research`
(`CONTENT_REPO`), and produce the material the next steps turn into a real post. Nothing in `AI-Research` talks
to Hugo directly — that wiring only happens here.

Step 2's `article.md` is built for **correctness and completeness**: every detail of the discussion, logically
right. That makes it a faithful record, not a good read. Step 3 turns it into a post a newcomer will click, stay
with, follow and remember, **without dropping any detail**; Step 4 publishes it.

| Step | Role | Runs in this repo? | Skill |
|---|---|---|---|
| 1 | Parser — extracts figures/tables from the PDF into an image manifest | No (`AI-Research`) | n/a |
| 2 | Writer + Reviewer — turns discussion notes + an image manifest into `article.md` | No (`AI-Research`) | n/a |
| 3 | Planner + Reviewers — turns `article.md` into a reader-friendly **plan** (a zh and an en JSON in `plans/<slug>/`): hook, through-line, layers, signposts, takeaways. A ledger proves no detail was lost; an independent Reader and an independent Fidelity Reviewer check it, up to 5 rounds | **Yes** | `.agents/skills/blog-planner/` |
| 4 | Publisher — renders the plan into the bilingual Hugo bundle, makes the cover and internal links, verifies, opens the PR, moves the topic to `done/published/` | **Yes** | `.agents/skills/hugo-publisher/` (cover: `.agents/skills/canvas-design/`) |

If you're publishing anything in this repo from an `AI-Research` topic directory, you are doing Steps 3 and 4.
They run as one task. At the Step 3 skeleton the author sees a brief, but the work goes on without waiting
unless a serious issue needs their decision.

## What to do when the user says...

| User says (roughly) | Do this |
|---|---|
| "發佈 `<Topic>`" / "產生 `<Topic>` 文章" / "publish `<Topic>`" / "把 `<Topic>` 發布成 Hugo post" | Run Step 3 then Step 4 as one task on `done/unpublished/<Topic>/` in `johnnyhwu/AI-Research`: **`blog-planner`** through the skeleton, **show the author the brief and continue on your own recommendations without waiting** (draft, Reviewers, English plan), then **`hugo-publisher`**. Stop and ask only for a serious issue the author must decide (`blog-planner` P2 lists them) or a Reviewer deadlock (the skill lists the triggers). |
| "有哪些文章可以發布？" / "what's ready to publish?" | List `done/unpublished/` in `AI-Research`. That directory *is* the publishing queue — every topic in it has an `article.md` and no Hugo post yet. |
| "讓 `<Topic>` 更好讀" / "redo `<Topic>` for readability", or any change to what an *existing* post says or how it is organised | Step 3 on `done/published/<Topic>/` (the plan is regenerated; the live post keeps its URL and `date`), then Step 4. |
| Fixing an existing post's images, front matter, layout, links or translation typos (no change to what it says) | `hugo-publisher` only. The plan JSON is the source: fix a typo there (both languages) and re-render; never edit `index.*.md` by hand. |
| "幫 `<Topic>` 做 / 換 feature image" / "redo the cover for `<Topic>`" | `hugo-publisher`, `references/featured-image.md`: generate the cover with the vendored **`canvas-design`** skill, in a visual style distinct from the site's other generated covers. Works on a post being published or on one already live. |

Both skills serve **every** kind of `AI-Research` topic, not just academic papers — see "Which section does it
belong in?" below.

## How Steps 3 and 4 divide the work

- **Step 3 decides content and reading experience**: what the post says, in what order, in which layer (main line,
  inline support, folded, appendix), with which signposts and takeaways, in both languages. Its authority over
  `article.md` has three levels: *structure* (change freely), *expression* (change, but mark what it adds as
  editorial), *substance* — claims, numbers, limitations, the Writer's "我的推測" labels (never change or delete;
  only move or demote). Details are demoted, never deleted; the only reason to leave something out or reword it
  is genuine doubt about the source, recorded and shown to the author. `article.md` is the single source of
  truth: Step 3 never edits it.
- **Step 4 decides form**: markup, shortcodes, image wiring and widths, cover, internal links, verification, PRs.
  It renders the plan with `render_post.py` and never changes content; rendered files are generated.
- The plan describes intent (a warning, a fold, a comparison), not markup, so a theme change never touches it.
- Reviewers are fresh subagents with fixed prompts that read files by path. A Reviewer that keeps rejecting does
  not trap the work: at most 5 rounds, with earlier escalation to the author (`blog-planner/references/review-loop.md`).

## Which section does it belong in? (decide this first)

**Most `AI-Research` topic directories are not papers.** Run
`ls done/unpublished/` in `AI-Research` to see the current queue — only a
minority have historically been paper walkthroughs; the rest are concept
explainers, machine-learning fundamentals, language tutorials, and
infra/how-to write-ups (LINE bots, Heroku deploys, terminal setup). Picking
the wrong section
is not cosmetic — it changes the post's URL, and this site's posts
cross-link each other by relative path (`../<slug>/` within a section,
`../../<section>/<slug>/` across sections), so a misfiled post silently
breaks those links.

Route by what the article *is*, not by which repo it came from:

| Section | For | Examples |
|---|---|---|
| `paper-intro` | A walkthrough of a specific published paper — has authors, a venue/arXiv link, and figures extracted from that paper | `skillopt`, `agentopt`, `persona-aware-d2s` |
| `ai-concept` | An explainer of an ML/AI *concept* or technique that isn't tied to one paper, including reading notes on a talk or blog post | `dropout`, `backpropagation`, `context-engineering` |
| `python-tutorial` | Python language teaching material | `python-module`, `python-exception` |
| `other` | Infra, tooling, web, and everything else | `yarn`, `wordpress-https-ssl` |

A useful tie-breaker: if the article's own references section points at
*one* paper it is walking through, it's `paper-intro`; if it cites several
sources as background for a concept, it's `ai-concept`. A post citing a
famous paper in passing (e.g. the 1986 backpropagation paper) is still
`ai-concept` — the article is teaching the idea, not reviewing the paper.

**Cross-paper synthesis posts (`SYNTHESIS-ARTICLE`)**: articles assembled from
`datasciocean-concept-wiki` (marked with `<!-- SYNTHESIS-ARTICLE: ... -->` on
line 1, no PDF or image manifest) always go under **`ai-concept`**, register in
the matching cluster in `data/clusters.yaml`, set `source.manifest: null` and
`meta.synthesis: true` in both plan JSONs so `render_post.py` emits
`synthesis: true` in front matter (preventing `datasciocean-concept-wiki` from
re-distilling them). Step 8 bucket move only runs `git mv` and updates
`source.article` in the plan JSONs (no manifest rewrite or `verify_manifest.py`).

When it is genuinely ambiguous, say which way you're leaning and why, and
ask — a wrong section is expensive to move after publication (the URL is
already indexed and other posts may already link to it).

## Where the source material actually lives

`johnnyhwu/AI-Research` is a **git submodule of this repo**, checked out at
`AI-Research/` (see `.gitmodules`). It is still its own repo with its own
history; the submodule just pins a commit of it next to the post that was
built from it.

**Before starting any new post (and before answering "what's ready to
publish?"), pull the latest content:**

```bash
git submodule update --init --remote AI-Research   # --init only matters on a fresh clone
git -C AI-Research log -1 --oneline                # note the commit you are publishing from
```

Then:

- Every path below is under `AI-Research/`, e.g.
  `AI-Research/done/unpublished/<Topic>/`. Manifest `file` paths are relative
  to `AI-Research/` itself, not to the topic directory.
- Read `AI-Research/AGENTS.md` once. It documents that repo's layout and any
  per-topic path exceptions — check it for the current exception list rather
  than assuming the canonical path (e.g. `SkillOpt` keeps its manifest at
  `done/published/SkillOpt/parsed/assets/image-manifest.json`).
- `--remote` moves the submodule pointer to the tip of `AI-Research`'s `main`.
  Commit that pointer bump with the Hugo PR: it records which content commit
  the post was built from.
- **The pointer must always name a commit that exists on `AI-Research`'s
  `main`.** The bucket-move commit (below) lives on an unmerged branch, so
  never `git add AI-Research` while the submodule is checked out on it — a
  teammate's `git submodule update` would fail to find that commit. After
  pushing the branch, re-run the update command above before staging
  anything here (not `checkout main`: the local branch can be stale).
- The site uses a custom editorial Hugo theme directly in `layouts/` and `assets/` (the legacy `themes/DoIt` submodule has been removed).
- **Theme rendering invariants**:
  - **Next-Gen Visual & Interactive Paper Posts**: For topics with conceptual SVGs (`assets/diagrams/*.svg`) or visual HTML study notes from `AI-Research`, use the **`.agents/skills/interactive-paper-post/SKILL.md`** skill (combines scenario-hook narrative, diagram convergence, 1–2 bilingual `widgets/*.js`, editorial `cover.png`, `data/clusters.yaml` registration, and `scripts/check_post_quality.py`). Legacy Markdown-only topics continue to use `blog-planner` + `hugo-publisher`.
  - Inline math MUST use `\(...\)` and display math `$$...$$` (single `$` is intentionally disabled in `config/_default/markup.toml` so currency literals like `"$50"` never break rendering).
  - Avoid closing CJK bold `**` right after full-width punctuation (`）`, `」`) when immediately followed by a CJK character (Goldmark/CommonMark won't close it); place parenthetical notes outside `**...**` or add spacing.
  - **Cross-Platform Companion Media (Optional Front Matter)**: Posts that have matching YouTube explainers or Podcast episodes can declare `youtubeVideos` (list of `{ title, url, duration }` — supports 1 or multiple videos derived from the same post via `concept-wiki`, collapsing into a clean dropdown when ≥ 2; also accepts legacy single `youtubeUrl`/`youtubeDuration`) and/or `podcastUrl` + `podcastDuration` (also supports `podcastEpisodes` list). Only backfill `index.zh-tw.md` for Traditional Chinese episodes/videos unless an English episode also exists. `layouts/posts/single.html` automatically renders the companion bar under the article header.
  - Every post front matter MUST include `url: "<section>/:contentbasename"` so URLs resolve at `/<section>/<slug>/` (not `/posts/<section>/<slug>/`).
  - Technical SEO & AdSense live in `layouts/_partials/seo.html`, `layouts/robots.txt`, `layouts/baseof.html`, `content/privacy/`, and `config/_default/params.toml` (`[adsense]` + `[metrics]`). Taxonomy/term/offline pages carry `noindex, follow`; bilingual posts emit reciprocal `hreflang` + `x-default`, `BlogPosting` + `BreadcrumbList` JSON-LD. Historical GSC view baselines live in `data/gsc_hits.json` (updated via `scripts/import_gsc_hits.py` or GSC API).

### External Services & Integrations

Keep `content/privacy/index.*.md` in sync whenever adding or changing external services below (never commit secrets or API keys):

| Service | Purpose | Config / Code Location |
|---|---|---|
| **Cloudflare Workers + D1** | Cookie-free cross-visitor article hit & heart counters | `cloudflare-worker/` (`metrics-worker.js`, `schema.sql`, `wrangler.toml`) + `config/_default/params.toml` (`[metrics]`) |
| **Kit** (`kit.com`) | Bilingual email newsletter subscription (separate `zh-TW` and `en` forms, double opt-in, AJAX submit with native fallback) | `config/_default/params.zh-tw.toml` & `params.en.toml` (`[newsletter]`), `layouts/_partials/newsletter-card.html`, `assets/js/site.js` |
| **Google AdSense** | Display ads | `config/_default/params.toml` (`[adsense]`), `static/ads.txt`, `layouts/baseof.html` |
| **Google Search Console (GSC)** | SEO performance tracking & historical view baselines | `.agents/plugins/gsc/mcp_config.json`, `seo/`, `data/gsc_hits.json` |
| **Buy Me a Coffee** | Optional article-bottom sponsor link | `config/_default/params.zh-tw.toml` & `params.en.toml` (`[sponsor]`), `layouts/posts/single.html` |

### The three buckets, and which one you want

Topic directories live **two** levels down under `done/`, one under
`in-progress/`:

| Bucket | Means | Steps 3 and 4's interest |
|---|---|---|
| `in-progress/<Topic>/` | Step 2 hasn't written `article.md` yet | **Nothing to publish.** If asked to publish one of these, say so — don't write the article yourself; that's the other repo's job. |
| `done/unpublished/<Topic>/` | `article.md` exists, no Hugo post yet | **This is the publishing queue.** Every normal task starts here. |
| `done/published/<Topic>/` | A Hugo post already exists here in `content/posts/<section>/<slug>/` | Only for touch-ups to an already-published post. |

### Finish the loop: mark the topic published

A publish task produces **two** PRs: the post here, and a bucket move in `AI-Research`
(`done/unpublished/<Topic>` -> `done/published/<Topic>`, manifest paths rewritten), each linking the other.
`hugo-publisher` step 8 has the procedure; `AI-Research/AGENTS.md` is the authority on the move. If you can't
open the `AI-Research` PR, say so: a topic left in `done/unpublished/` gets offered for publishing again.

## Global rules for anything touching a published post

Each skill's "hard rules" section has the detail; these are the ones that hold everywhere.

- **Tools live in this repo, never on the machine.** Python goes through `uv`, never `pip` (`uv sync`, then
  `uv run python ...`; `uv add` for anything new). Hugo and Node (with Playwright and Chromium) are downloaded on
  first use into the gitignored `.tools/` by `hugo-publisher/scripts/hugo.sh` and `node.sh`. Never `brew install`,
  `npm i -g`, `pip install`, or `go install` outside `.tools/`. If a tool is missing, install it into `.tools/` the
  same way and say so; don't skip the check it was for. Run `uv` from this repo's root, except `verify_manifest.py`,
  which runs inside `AI-Research/` with `env -u VIRTUAL_ENV uv run ...` (only that repo has `pymupdf`).
- **Never read the source PDF** (it sits next to `article.md`, easy to open by accident). Work from `article.md`,
  the manifest and the extracted images.
- **Delegate looking at images** to a subagent that answers in text; resolve images by manifest id first.
- **Never invent** a manifest id, a number, or metadata the article doesn't supply. The cover is generated with
  `canvas-design`; any other gap (a missing paper link) is flagged in the PR.
- **Fail loud**: anything that does not resolve fails `validate_plan.py` or `render_post.py` and is fixed in the
  plan or reported in the PR, never guessed.
- **Bilingual (`zh-TW` + `en`) every time**: a one-language bundle breaks the other language's images too
  (`hugo-publisher/references/bilingual-bundle-gotcha.md`).
- **Readable, not generated-sounding**: one home per piece of data and per definition (a paper table is shown as an
  image *or* a table, never both), no recap-every-section scaffolding. `blog-planner/references/style.md` and
  `planner-guide.md` §5 have the rules; `validate_plan.py` enforces or warns on them.
- **On-page SEO**: the theme handles canonical, hreflang, Open Graph and JSON-LD. Step 3 owns title, description,
  headings and alt text; Step 4 owns contextual internal links.

## SEO is part of publishing, without being asked

Any session that publishes, retitles or fixes a post runs the **`seo`** skill (`.agents/skills/seo/`):
checks before writing (Step 3, phase P1), cluster registration (`data/clusters.yaml`) and follow-up rows after publishing (Step 4). Its state lives in `seo/` (committed; start at
`seo/followups.md`). A `SessionStart` hook (`.agents/hooks.json`) injects follow-ups that are due; mention them to the user,
and let the skill say when to run them. Use `.agents/skills/seo/scripts/link_graph.py` to audit orphan pages and cluster coverage.

The GSC checks need the owner's local `gsc` MCP server (`.agents/plugins/gsc/mcp_config.json`, using either a durable
Service Account JSON at `~/.config/gsc/service-account.json` or OAuth client in `~/.config/gsc/client_secrets.json`).
The skill's preflight says how to tell whether it is there. In a cloud VM it is not:
skip those steps, still do the tool-free ones, and tell the user at the end what you skipped.

When a paper post's `appendix` covers a standalone evergreen concept with search demand (`spinoff_candidate: true`),
record it in `seo/plan.md` G1 as a future `ai-concept` post instead of letting valuable concept explainers stay buried.

## Working with PRs

- Merge `origin/main` into the branch before opening the PR: parallel posts collide on
  `hugo-publisher/references/generated-covers.md` and on the `AI-Research` pointer. Re-read the cover register from `origin/main`
  before designing a cover, so two posts don't pick the same fonts and colours.
- The author merges and deletes branches whenever they like. Before pushing again to an existing PR branch, run
  `gh pr view <n> --json state`; if it is merged, a push recreates the branch, so open a new PR instead.
- Edits to `AGENTS.md` and the skills themselves can go straight to `main` when the author says so; post content
  still goes through a PR.
