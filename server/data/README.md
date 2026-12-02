# data/companies.json

The production company catalog, in the shape `npm run db:seed -- data/companies.json` takes (a dry run; add `--apply` to write) (`scripts/seed-companies.ts`, `seedRow`).
Each row is `{ ats, boardToken, name }`; the seed defaults the rest (`region: us`, `priority: false`, no domains, no careers URL).
No sponsorship, size or priority facts are recorded: none were verified, so none are set.

## Criteria
- Public Greenhouse, Lever or Ashby boards only. No LinkedIn, Workday or iCIMS; the test checks apply hosts against the `companies_hosts_ck` allowlist.
- Tech, software, data, product and analytics employers likely to interest US OPT / new-grad, laid-off US tech and India-to-US applicants. The candidate tokens came from the engineer's own knowledge of public boards (2,408 guesses over two passes), not from a vendor list.
- Each candidate was fetched once through the real adapters (`services/ats/*` `fetchBoard`, no DB writes) at no more than 1 request/second.
  Validation ran on 2026-11-22 and 2026-11-27 (fetch times are not kept in the catalog; the runs were interrupted by usage limits and resumed).
- Kept: board answered, at least one open posting, and at least one posting whose location text names the United States, "US", or remote (a crude filter).
- Dropped: 404, zero open postings, no US/remote posting, any fetch error. Where one company was on two ATSs the larger board was kept (none occurred).

## Counts (2026-12-02 catalog)
| ATS | boards |
|---|---|
| greenhouse | 245 |
| ashby | 116 |
| lever | 29 |
| **total** | **390** |

Pass 1 (2026-11-22 to 2026-11-27): 910 candidates, 240 kept. Pass 2 (2026-11-27): 1,500 more candidates, biased to US tech, data, product and analytics employers and tried on all three ATSs, plus one retry each of lever zoox and ashby liveblocks. Both passes together: 2,408 distinct board fetches, one each: 1,824 not found, 59 empty, 132 with no US/remote posting, 5 fetch errors, 386 kept (2 duplicate companies across ATSs dropped to the larger board).
The 5 errors are excluded: greenhouse anduril and spacex, lever veeva and ashby openai answered response_too_large (over the adapter cap, so every poll would fail; the cap fix is T-007.6); lever clarity timed out.
T-007.6 (2026-12-02) added the four oversize boards once the adapters could read them: greenhouse spacex (3,271 postings) and andurilindustries (2,621; the token `anduril` now answers 404), lever veeva (876) and ashby openai (863). Each was fetched through the new adapter paths on 2026-12-02 and has US postings (location text). Lever clarity was not retried.
This is below the CTO target of 500 boards. More boards need a better source of tokens than guessing.

## Polling volume (T-007.6 adapters, 30-minute cadence, priority off as the seed sets it)
Every request goes through the per-provider cap: at most one request per 1.1 s to each of Greenhouse, Lever and Ashby, shared by every worker (`services/ats/rate-cap.ts`), so no provider can see more than ~78,500 requests/day from us whatever the poll schedule.
- Floor: 390 boards x 48 polls = 18,720 requests/day (every unchanged board costs one conditional request).
- Greenhouse: one request for its listing; a changed board of up to 1,500 postings costs a second (the descriptions), so 11,760 to 23,520/day for 245 boards. SpaceX and Anduril read only new or changed postings, one request each.
- Lever: one request per 100 postings (Veeva: 9 pages, 432/day). Ashby: one request per board, 5,568/day.
- Ceiling, if every Greenhouse board changed every poll: about 31,000/day, ~0.27 requests/s for Greenhouse, under a third of its cap (0.91/s). The real change rate is not measured yet.
- First poll after the seed: first polls spread over 30 minutes (seed), about 490 Greenhouse, ~40 Lever and 116 Ashby requests, about 9 minutes of Greenhouse cap time, so every board is listed within ~30 minutes. The two giant boards then read their ~5,900 postings at up to 150 per poll, re-polling every 2-3 minutes: about 3 hours until both are fully stored.
Max-plan 5-minute priority polling is 288 polls/day per board (up to 576 requests for a Greenhouse board that changes every time).
