# data/companies.json

The production company catalog, in the shape `npm run db:seed -- data/companies.json` takes (`scripts/seed-companies.ts`, `seedRow`).
Each row is `{ ats, boardToken, name }`; the seed defaults the rest (`region: us`, `priority: false`, no domains, no careers URL).
No sponsorship, size or priority facts are recorded: none were verified, so none are set.

## Criteria
- Public Greenhouse, Lever or Ashby boards only. No LinkedIn, Workday or iCIMS; the test checks apply hosts against the `companies_hosts_ck` allowlist.
- Tech, software, data, product and analytics employers likely to interest US OPT / new-grad, laid-off US tech and India-to-US applicants. The candidate tokens came from the engineer's own knowledge of public boards (2,408 guesses over two passes), not from a vendor list.
- Each candidate was fetched once through the real adapters (`services/ats/*` `fetchBoard`, no DB writes) at no more than 1 request/second.
  Validation ran on 2026-11-22 and 2026-11-27 (fetch times are not kept in the catalog; the runs were interrupted by usage limits and resumed).
- Kept: board answered, at least one open posting, and at least one posting whose location text names the United States, "US", or remote (a crude filter).
- Dropped: 404, zero open postings, no US/remote posting, any fetch error. Where one company was on two ATSs the larger board was kept (none occurred).

## Counts (2026-11-27 catalog)
| ATS | boards |
|---|---|
| greenhouse | 243 |
| ashby | 115 |
| lever | 28 |
| **total** | **386** |

Pass 1 (2026-11-22 to 2026-11-27): 910 candidates, 240 kept. Pass 2 (2026-11-27): 1,500 more candidates, biased to US tech, data, product and analytics employers and tried on all three ATSs, plus one retry each of lever zoox and ashby liveblocks. Both passes together: 2,408 distinct board fetches, one each: 1,824 not found, 59 empty, 132 with no US/remote posting, 5 fetch errors, 386 kept (2 duplicate companies across ATSs dropped to the larger board).
The 5 errors are excluded: greenhouse anduril and spacex, lever veeva and ashby openai answered response_too_large (over the adapter cap, so every poll would fail; the cap fix is T-007.6); lever clarity timed out.
This is below the CTO target of 500 boards. More boards need a better source of tokens than guessing.

## Polling volume
386 boards x 48 polls/day (30-minute cadence) = 18,528 requests/day. Max-plan 5-minute priority polling is 288/day per board.
