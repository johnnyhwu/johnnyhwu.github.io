# GSC recipes

All calls use `site_url: "sc-domain:datasciocean.com"` unless noted. Dates are `YYYY-MM-DD`; compute
them from today's date. Post URLs: zh-TW `https://datasciocean.com/<section>/<slug>/`, English
`https://datasciocean.com/en/<section>/<slug>/`.

## Site vocabulary for a new topic

`get_advanced_search_analytics`: `dimensions: "query,page"`, `filter_dimension: "query"`,
`filter_operator: "contains"`, `filter_expression: "<term>"`, `start_date`: 90 days ago, `end_date`:
today, `row_limit: 100`. Run once per term (concept name, the paper's short name, obvious spelling
variants). Look at: which phrasings have impressions, which of our pages rank, their position.
Skip rows whose page contains `#`: those are section sitelinks.

## Who already covers the topic (cannibalisation and link targets)

`get_advanced_search_analytics`: `dimensions: "page"`, `filter_dimension: "page"`,
`filter_operator: "contains"`, `filter_expression: "<tag or slug fragment>"`, 90 days, sorted by
impressions. Pages with impressions are the link targets; two pages ranking for the same query is a
conflict worth reporting.

## Outside demand (autocomplete, no key)

`python3 .agents/skills/seo/scripts/suggest.py --expand "<paper name>" "<concept>"` (Taiwan, zh-TW),
then `--lang en` for the English title. The script's docstring says how to read the output. Exit 2
means the endpoint failed: skip the check and say so. Suggestions show phrasing and collisions, not
volume; GSC impressions are still the only volume number we have.

## Results page (optional, Chrome)

Only when a Chrome tool is already connected: `navigate` to
`https://www.google.com/search?q=<url-encoded query>&gl=tw&hl=zh-TW`, then `get_page_text`. Read: top
results, AI Overview. Close the tab afterwards. At most two searches per post.

## Indexed? (post row at +7 days)

`batch_url_inspection` with `site_url: "https://datasciocean.com/"` (the URL-prefix property) and both
language URLs, one per line. Report `coverageState` and last crawl time. "Discovered, currently not
indexed" after a week is worth telling the user.

## Performance of one post (post row at +21 days)

`get_advanced_search_analytics`: `dimensions: "query"`, `filter_dimension: "page"`,
`filter_operator: "contains"`, `filter_expression: "/<slug>/"` (matches both languages; split by
`/en/`), `start_date`: publish date, `end_date`: today. Also run it with `dimensions: "page"` for the
totals. Report impressions, clicks, CTR, position, top queries.

## Site baseline and period comparison

`compare_search_periods`: `period1` the latest 90 days ending 3 days ago, `period2` the 90 before,
`dimensions: "page"` or `"query"`, `limit: 50`. `get_performance_overview` (`days: 90`) for the
headline numbers. For Taiwan add `filters: [{"dimension":"country","operator":"equals",
"expression":"twn"}]`. Compare against the baseline in `seo/plan.md`.

## Experiment readout (`experiment` rows)

Use the pages, queries, baseline and windows written in the `followups.md` row and its `seo/log.md` entry, with an
"after" window of the same length. Compare clicks, CTR and position in aggregate, and extend the window instead of
judging on fewer than about 60 clicks. Record the verdict in `seo/plan.md`.
