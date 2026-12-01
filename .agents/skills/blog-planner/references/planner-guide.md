# Planner guide: from a complete note to a post people read

`article.md` is organised the way the *discussion* went and the way a careful note is: setup, then details, then
results, with every caveat attached where it was discussed. A reader does not read like that. This guide is how to
re-shape it. It changes structure and expression; it never changes substance (`SKILL.md`, rule 2). What to keep
out of the sentences themselves (scaffolding, recap loops, label clutter) is in `style.md`.

## 1. The reader

This site's readers are **newcomers to AI**. Explain concepts in detail, with plain words before symbols and a
concrete example for every abstract mechanism. Do **not** explain what a general audience already knows. The
site-wide "no need to explain" list starts as: **AI, LLM, RL, ML, GPU, API**. Everything else is explained on
first use, in the main line, in a sentence or two (a longer explanation goes in a `callout` of tone `info`, or a
fold if it is optional). A post can add terms to its own list in `meta.reader.assumes`. The Reader Reviewer uses the
same profile, so an unexplained term outside the list will be flagged.

Write the persona and promise in `meta.reader`: who this is for, and what they will be able to say or do afterwards.
Every later decision is checked against that promise.

## 2. The four goals, as concrete moves

### Click (title and description)

- **Plain subject first**, in the words a reader would search; the paper's or method's name inside the first 52
  characters of the English title (`hugo-publisher/references/hugo-conventions.md`, "SEO checklist for front
  matter", has the title self-test: cover the post, read only the title; can you say what it is about and why you'd
  care?). Each language gets its own native title and description.
- **Keep tension in the title; put caveats on the first screen.** Do not deflate a title into a defensive peer-review
  footnote ("Method X: Claims Y, Though Actually Z"). Honesty belongs in the opening screen and caveat callout; the
  title's job is to create a truthful curiosity gap that matches the reader's intent without overclaiming.
- **Three-axis `title_alts` + simulated SERP pick.** Write 3 genuinely different candidates into `title_alts`:
  1. **Search-direct**: matches exact lookup intent ("X 是什麼", "X 論文解析", "X vs Y").
  2. **Counter-intuitive tension**: highlights a surprising before/after or overturned assumption.
  3. **Practitioner value**: states what problem it solves or what trade-off an engineer actually cares about.
  In P2 (skeleton), you may run a quick simulated SERP pick (placing the 3 candidates next to the paper's arXiv title
  and 2 generic blog titles) to verify which one actually wins the click.
- **Description = second headline, not a compressed abstract.** State the concrete value of clicking *this* page over
  reading the arXiv abstract (e.g., worked example, honest benchmark breakdown, or code/intuition). Avoid repeating
  the title's exact nouns verbatim.
- Use the vocabulary readers actually type (from the GSC / `suggest.py` check) where it reads naturally.
- **Every number in the title, description and first screen must make sense to a stranger who has read nothing
  else.** A bare "chance is 25%" next to "a two-way choice" reads as a contradiction; say what the number counts.

### Stay (the opening)

- The first screen gives a **reason to read before it asks for effort**: a scenario, a tension, or the verdict plus
  what is surprising about it. No definitions, symbols or setup before that reason exists.
- **Keep the first screen nearly jargon-free.** Do not pile up `**術語**（長括號解釋）` in paragraph 1 just to satisfy
  the glossary rule—say the idea in plain words first ("每題要算 144.9 秒", not "每題平均**前向**（把輸入送進模型算一遍）時間要 144.9 秒") and introduce the technical term only when the mechanism section actually needs it (`style.md` §2).
- If `article.md` opens with the conclusion, keep it, but dress it: say why it matters.
- No route paragraph that lists the sections ("先看…，再看…，最後…"): the headings and the TOC already do that. If
  the order needs justifying, give the reason for it in one sentence (`style.md` §1).

### Follow (the mindmap)

- **Pick one through-line matched to the story** (don't default to the same textbook template every time):
  - *Detective audit*: headline claim -> why you might doubt it -> peeling back the layers -> what actually holds up.
  - *Problem-vs-solution showdown*: where existing systems break -> the core mechanism -> side-by-side proof -> trade-offs.
  - *Decision guide*: when to use this vs. alternatives -> how it works under the hood -> failure modes -> what to adopt.
  - *Classic walkthrough*: problem -> idea -> mechanism -> evidence -> where it breaks -> what to take away.
- **Concrete-first walkthrough before any formula or general architecture.** Before introducing symbols or equations in
  a mechanism section, trace ONE concrete input end-to-end in 3–5 plain sentences (zero Greek letters) so the reader
  has a mental movie first. Then zoom into the math and thread that same running example through the rest of the post.
- **Cognitive-load budget (`validate_plan.py` checks this).** Aim for **at most 3 new glossary terms in any single
  block** and **at most 3 new terms on the first screen (`s1`)**. Keep `main + support` crisp (~2,000–3,000 zh chars)
  and push derivations, config tables, and tangents into `fold` or `appendix`.
- **Signposts**: open each major section with its point, tied to the question it answers. A closing recap
  (`purpose: recap`) only where the section is long or turns on a subtle point, and only if it adds the
  consequence or the link onward; never a 「小結：」 label, never a restatement (`style.md` §1).
- **One clean schematic when the paper's diagram is dense.** A `mindmap` or `flow` diagram (4–6 nodes, `direction: TD`
  for phone legibility) near the top is high-value whenever the paper's architecture figure is cluttered or missing;
  do not draw a diagram of a flat list.
- **Informative headings** that state the point ("整張圖會傷害，局部子圖才有效") rather than label it ("實驗二").
  No numbers (the theme numbers headings). Keep hierarchy contiguous; a section past about five paragraphs or two
  sub-ideas gets H3s.
- **Define a term right before it is first needed, once**, and list it in `glossary` so the validator can check
  order. When a term returns after a long gap, re-anchor it in a few words; do not define it again (no glossary
  table that repeats definitions the prose already gave).
- **Intuition before formula.** Every `formula` block has an `intuition` block before it: what the formula says
  in words, with the symbols named. The symbol list can follow as a short `list`.

### Keep (the takeaways)

- Decide **three takeaways** in the skeleton (`meta.takeaways`), each in a form a reader could repeat to a
  colleague, and at least one **memory hook**: a named idea, a one-line analogy, or one number.
- Every section declares which takeaway it serves (`outline[].serves`); the validator warns on an orphan.
- The closing section repeats the three in new words and ends with what the reader can do with them (try it, watch
  for it, doubt it). It is not a rerun of the introduction. Between the first screen and the close, the verdict
  is built on, not restated (`style.md` §1).

## 3. Layers: how to keep every detail and still have a clear line

Give every ledger item a layer.

| Layer | Put here | Rendered as |
|---|---|---|
| `main` | the conclusion, the key mechanism, the numbers that carry the argument, any limitation that changes how a result should be read | the reading line |
| `support` | detail that backs the main line and is cheap to read: an example, a definition, a setup row | inline, kept short |
| `fold` | worth having, not needed to follow: derivations, exact prompt details, alternative readings, a full config table, the "how exactly does X work" asides | a `fold` block the reader can open |
| `appendix` | standalone deep-dives that stand on their own | a `deep-dive` section after the conclusion, with its own heading (folds inside are fine) |

Rules of thumb:

- **When in doubt, `support`, not `fold`.** Folded content is read much less often. Fold what a reader loses
  nothing by skipping.
- **Never fold the answer to the post's own question.** A caveat that qualifies the headline result stays in the
  main line.
- A caveat or inference you fold needs a `folded` decision with `needs_human: true`; the author is told.
- Move, don't summarise: the folded text is the Writer's content (reworded for flow), not a gist of it.
- Put the conclusion **before** the deep-dives, so a reader who stops there still has the whole argument.
- The Writer's "我的推測" paragraphs are substance. Gather related ones into one clearly labelled callout rather than
  scattering blockquotes through the argument, but keep the label and the strength of each. Name the voice
  unambiguously: 「論文作者」 for the paper's claims, 「我的推論」 for the Writer's; a bare 「作者」 reads as either. Label
  once per block, not once per sentence (`style.md` §4).

## 4. Expression: what you may do to the sentences

- **Preserve what already reads well in `article.md`.** Newer Step 2 articles may already open with a vivid scenario,
  a clear analogy, or a clean running example. Keep and polish those instead of flattening their human voice or
  inventing a competing example; focus Step 3's energy on layering, pacing, jargon budget, and bilingual transcreation.
- Rewrite for flow and plain words; split long paragraphs (one idea each, point first); merge duplicates (one home
  per explanation); add transitions. Keep the Taiwan Traditional Chinese voice, full-width punctuation and the
  Writer's house style (`AI-Research/.agents/skills/blog-writer/references/writing-style.md`).
- Turn a before/after or A/B comparison in prose into a `table`; a loop or a flow in prose into a `diagram`
  (flow / tree / mindmap); a sequence of steps into an ordered `list`.
- Add **analogies and examples** where an abstract mechanism has none; mark them `editorial`. An example with
  invented numbers is `illustrative: true` and reads as an example.
- Do not change what is claimed, how strongly, or any number. "可能" stays "可能"; "論文沒有說" stays.
- Callouts are for a genuine TL;DR, caveat, aside or example; not decoration. Never two of the same tone back to
  back; most posts need only a handful.
- The sentence-level rules (scaffolding phrases, manufactured contrast, count-announced and bold-lead lists, dashes,
  label density) are in `style.md`; `style_scan.py` warns on the countable ones.

## 5. Figures and tables

Every image `article.md` references is shown **once**: as a `figure` block, or as a `table` block that transcribes
it in full (`source_figure`, `extent: "full"`). Place it **right after the sentence that makes the reader want
it**, say what to look at in the text before it, and write alt text that describes what the figure shows.

**One home per piece of data.** `article.md` often carries a paper table twice: the image, and a markdown table
the Writer typed from it. The post never shows both in the reading line. Pick by size:

| The paper table | Main line | The image |
|---|---|---|
| small (fits the column as markdown, roughly 6 columns or fewer) and every number is in `article.md` | a `table` with `source_figure: <id>`, `extent: "full"`, and a caption | dropped (the transcription covers it) |
| large, and the argument needs only some cells | a `table` with `source_figure`, `extent: "excerpt"`, and a caption saying what was kept | in a `fold` ("原始表格"), or dropped if the excerpt is the whole point |
| a chart, a diagram, or a table whose layout is the point | the `figure` | (it is the figure) |

The validator fails a `table` with `source_figure` whose image also appears in the reading line, and warns on a
hand-written table right next to a table image. A transcription is `origin: source` and cites the same ledger items
the figure did; its numbers are checked like any other. Folding the image of a table you transcribed is not a
`folded` decision (nothing was hidden).

**Numbering.** In a paper-intro post, captions and text use **the paper's own numbers** (「表 6 —」 for Table 6, even
if it is the post's fifth table), so 「表 6」 means one thing and matches the source note the renderer appends. The
Writer's own numbering in `article.md` is expression and is replaced. Other sections number in reading order.

**Legibility.** Before the skeleton, have a subagent look at every figure the post will use at column width (about
800 px) and name any that are unreadable there (many panels, tiny text). This is the only look before publishing;
Step 4 re-checks only crops with `parser_confidence: low`. An unreadable table becomes a transcription or an
excerpt (above); an unreadable chart goes into a fold with the sentence that carries its point in the main line,
and is listed in the brief and the PR as a re-crop candidate (a re-crop is a Step 1 job in `AI-Research`).

**The paper link.** A paper's `article.md` opens with a `**來源**：` line (title, link, institutions). It is a
ledger item like any other: put it as a short `support` paragraph at the end of the opening section, after the hook
(「論文：[title](link)（…）」 / "Paper: [title](link) (…)"). If that line has no link, use an arXiv id the
article states, or else the id in the source PDF's **file name** in the topic directory (`2608.11079v2.pdf`;
`ls` it, never open it): link `https://arxiv.org/abs/<id without version>` (an ACL Anthology id such as
`2024.eacl-long.163` links `https://aclanthology.org/<id>/`) and record in `decisions[]` where the id came from.
Only if there is no id at all, set `meta.paper_link_missing` to the reason and say so in the brief. The validator
fails a paper-intro plan with neither a link nor that reason: nothing else in the pipeline links the paper, and
a walkthrough that does not cite its paper reads as thin to readers and to search engines.

## 6. Decisions to record

Record in `decisions[]`: anything folded that is a caveat or inference; anything dropped or reworded because the
source looked doubtful (with the reason); a Writer claim you could not reconcile with another (do not choose
between them from outside knowledge: keep both, flag it). Everything with `needs_human: true` is shown to the author
in the skeleton brief and again in the PR.

## 7. Cover brief

`meta.cover_brief`: the single mechanism the post spends most of its length on, as a flow or a structure (a stream
converging, a loop closing, a gate splitting traffic); the labels it may use, each tied to a ledger item (a term or
number the article contains). Step 4 draws it (`hugo-publisher/references/featured-image.md`).

## 8. Self-check before the first Reviewer

- Cover the body: do the title, description and first paragraph make you want to read on?
- Read only the headings: can you tell the route?
- Is there any symbol, term or acronym used before it is explained? Check the closing sections and takeaways too:
  the glossary check sees only the terms you listed, and a recap is where an unintroduced idea slips in.
- Does every number say, where it first appears, what was counted and out of what?
- Does every formula have its words first? Every abstract mechanism an example?
- Is any limitation that changes the headline hidden in a fold?
- Is any data shown twice (an image and a table of it), or any term defined twice?
- Read the first sentence of every section, then the last: do they all have the same shape? Does any section end
  by restating itself? (`style.md` §7 has the rest of the pass.)
- Could the main line be read in one sitting without the folds, and still be true?
