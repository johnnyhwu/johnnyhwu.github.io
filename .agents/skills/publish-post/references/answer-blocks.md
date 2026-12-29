# Answer Blocks (GEO)

AI search (ChatGPT Search, Perplexity, Google AI Overviews) fans one question out into several sub-queries and quotes the
passage that answers each one. An answer block is that passage: a short paragraph that still makes sense when quoted alone.
This file is the only spec; the `seo` skill points here.

## Where

| Position | Rule |
|---|---|
| **Opening** (required) | First plain paragraph of the post, before the scenario hook. Only the paper-info blockquote may precede it. It says what the subject is and its main finding. |
| **Key H2s** (required, at least one per post) | First paragraph under every H2 that asks a question, defines a term or compares options (`X 是什麼`, `X vs Y`, "Why X Works"), and under the main-result H2. No image, table, list, quote or shortcode between the heading and the block. |
| Other H2s (background, setup, limitations, conclusion) | Not needed. Do not pad them. |

Phrase key H2s the way readers search (the SEO pre-publish check supplies the wording), each covering a different sub-question.

## What

1. **Length**: English 40–60 words; Chinese about 60–90 characters (each CJK character counts 1, each English word or number
   counts 1, punctuation 0). One plain Markdown paragraph, no label such as "TL;DR".
2. **Answer first**: the first sentence names the subject and answers the heading. No warm-up (「本文將介紹」、「隨著 AI 發展」,
   "In this post", "Let's look at") and no "it" / 「它」 pointing to earlier text.
3. **Concrete**: include a specific number and the condition it holds under (benchmark, model, sample size, comparison).
   The opening block always needs a number when the source has one. If the source gives none for a definition, state the
   scope or the exception instead; **never invent a number** (Hard Rule 9).
4. **Honest**: keep the caveat inside the block when the claim is false without it (not significant, one benchmark only).
5. **Bilingual**: the same blocks in both languages with the same facts, each written natively.
6. **No repetition**: the text after the block explains or qualifies it; it does not restate it. Blocks do not copy each other
   or `description`.

## Example (from `paper-intro/demystifying-agent-skills`)

Under `## Skill 真的贏過什麼都不給嗎？` / `## Do Skills Really Beat Having Nothing?`:

> 不一定。Agent Skill 的成功率比什麼都不給高 2.8 個百分點，但 95% 信賴區間是 −2.3 到 +8.0，統計上不顯著；比直接塞執行紀錄高 6.1 個百分點，區間是 +0.8 到 +11.4，這項才顯著。

> Not conclusively. Agent Skills beat having no prior experience by 2.8 percentage points, but the 95% confidence interval runs
> from −2.3 to +8.0, so the gain is not significant. Against raw execution traces, the gain is 6.1 points, and that result is
> statistically significant.

Avoid: 「在這一節，我們將深入探討 skill 是否真的有效。這是一個值得關注的問題。」 (warm-up, no answer, no number).

## Check

`scripts/check_post_quality.py` prints `WARN` (never a failure) for posts dated 2026-12-29 or later: a missing block, a length
more than 10 outside the range, a warm-up opening, or no number in the opening block. It recognises key H2s by their wording
only, so the main-result H2, accuracy and self-containment are yours to check. Fix each warning, or explain in the PR why it
does not apply.
