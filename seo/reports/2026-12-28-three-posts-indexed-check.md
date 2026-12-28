# +7 day indexed check for three posts published 2026-12-21, 2026-12-28

Posts: `ai-concept/agent-permissions-pre-execution-gate`, `ai-concept/agent-self-evolution-blind-gate`, `paper-intro/harness-tax`.

Read-only. URL Inspection on `https://datasciocean.com/`; performance on `sc-domain:datasciocean.com`, search type web. The
`gsc` MCP tools were not loaded in the session, so the server configured in `.agents/plugins/gsc/mcp_config.json` was started
over stdio and only `batch_url_inspection` and `get_advanced_search_analytics` were called.

## Result

All six URLs are indexed, so nobody needs to press Request indexing. Performance cells are clicks / impressions / CTR /
position for **2026-12-21 to 2026-12-26** (six days including publish day, the last settled day), summed from `page,date`
rows with position weighted by impressions.

| Page | Coverage | Last crawl | Performance |
|---|---|---|---|
| zh `ai-concept/agent-permissions-pre-execution-gate` | Submitted and indexed | 2026-12-21 | 1 / 47 / 2.1% / 5.8 |
| en `ai-concept/agent-permissions-pre-execution-gate` | Submitted and indexed | 2026-12-22 | 0 / 98 / 0.0% / 18.9 |
| zh `ai-concept/agent-self-evolution-blind-gate` | Submitted and indexed | 2026-12-22 | 1 / 33 / 3.0% / 5.5 |
| en `ai-concept/agent-self-evolution-blind-gate` | Submitted and indexed | 2026-12-21 | 0 / 47 / 0.0% / 6.6 |
| zh `paper-intro/harness-tax` | Submitted and indexed | 2026-12-21 | 1 / 20 / 5.0% / 6.4 |
| en `paper-intro/harness-tax` | Submitted and indexed | 2026-12-21 | 0 / 126 / 0.0% / 6.4 |

The inspection also reports a passing Breadcrumbs rich result, without issues, on all six.

## Early signals (not a verdict)

Three clicks in total over six days that include Christmas. The performance check is the 2027-01-11 row of each post.

- **`agent-permissions-pre-execution-gate`:** zh is on page one. en averages about 19; its visible queries for the target
  concept rank far down (`ai agent broad permissions` 6 impressions at 67.2, `ai agent approval gates` 2 at 58.5).
- **`agent-self-evolution-blind-gate`:** both languages are on page one, but no `self-evolving agent` query is visible yet.
  The visible ones are `self-evolving_trader` (4 at 5.5, probably another intent; inference) and `acceptance gate` (1 at 5.0).
- **`harness-tax`:** the name query already finds the post (`harness tax` en 2 at 1.0, zh 3 at 4.7; `harnesstax` zh 2 at 8.0).
  en is over 100 impressions at a top-10 position with 0 clicks. If that holds on 2027-01-11 it meets the one-time title rule;
  six days is too early to use it.

**Decision:** no page or title change. The three 2027-01-11 rows stay open.

## Limits

- Query examples cover 2026-12-21 to 2026-12-28 and include unsettled days. They carry only 6 to 9% of each post's
  impressions, so they are examples, not the demand mix.
- `Submitted and indexed` is the state of Google's stored copy. All copies date from 2026-12-21 or 12-22, so later edits
  (for `harness-tax`, the 2026-12-25 video front matter) had not been crawled yet.
