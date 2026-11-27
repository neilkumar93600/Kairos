# data/companies.json

The production company catalog, in the shape `npm run db:seed -- data/companies.json` takes (`scripts/seed-companies.ts`, `seedRow`).
Each row is `{ ats, boardToken, name }`; the seed defaults the rest (`region: us`, `priority: false`, no domains, no careers URL).
No sponsorship, size or priority facts are recorded: none were verified, so none are set.

## Criteria
- Public Greenhouse, Lever or Ashby boards only. No LinkedIn, Workday or iCIMS; the test checks apply hosts against the `companies_hosts_ck` allowlist.
- Tech, software, data, product and analytics employers likely to interest US OPT / new-grad, laid-off US tech and India-to-US applicants. The candidate tokens came from the engineer's own knowledge of public boards (910 guesses), not from a vendor list.
- Each candidate was fetched once through the real adapters (`services/ats/*` `fetchBoard`, no DB writes) at no more than 1 request/second.
  Validation ran 2026-11-22 to 2026-11-27 (the time of each fetch is not kept in the catalog; the run was interrupted once by a usage limit and resumed).
- Kept: board answered, at least one open posting, and at least one posting whose location text names the United States, "US", or remote (a crude filter).
- Dropped: 404, zero open postings, no US/remote posting, any fetch error. Where one company was on two ATSs the larger board was kept (none occurred).

## Counts (2026-11-27 catalog)
| ATS | boards |
|---|---|
| greenhouse | 167 |
| ashby | 62 |
| lever | 11 |
| **total** | **240** |

Candidates tried 910: 566 not found, 23 empty, 75 with no US/remote posting, 6 fetch errors, 240 kept.
The 6 errors are not in the catalog: greenhouse anduril and spacex, lever veeva and ashby openai answered `response_too_large` (over the adapter's cap, so every poll would fail); lever zoox timed out and ashby liveblocks had a connection error (not retried).
This is below the CTO's 500-board target. More boards need a better source of tokens than guessing.

## Polling volume
240 boards x 48 polls/day (30-minute cadence) = 11,520 requests/day. Max-plan 5-minute priority polling is 288/day per board.
