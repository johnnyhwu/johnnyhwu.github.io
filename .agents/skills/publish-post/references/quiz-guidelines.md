# Quiz Guidelines (`quiz.json`)

Referenced from `publish-post/SKILL.md` step 5b. The only validator is `scripts/validate_quiz.py`; the contract
comment at the top of that script is the schema of record.

## Where it lives and what renders it

Every new post ships a single `quiz.json` in its bundle (`content/posts/<section>/<slug>/quiz.json`); `layouts/_partials/article-quiz.html` renders it after the article and `assets/js/learning.js` grades it (soft amber review state, "back to the section" jump, confetti, auto Mark as Done, share, next post: the learning track's next stop from `data/roadmaps.yaml`, else a `data/clusters.yaml` sibling).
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

## Quick self-check before running the validator

1. Could a reader who finished the post a month ago still answer every question without reopening it?
2. Does each question test a different idea, and is the count driven by the post's core ideas rather than by "5"?
3. Is the correct option's position varied and its length comparable to the distractors?
4. Does each explanation say why the answer is right **and** why the tempting wrong option is wrong?
5. Do both languages carry the same questions, options and answer index?
