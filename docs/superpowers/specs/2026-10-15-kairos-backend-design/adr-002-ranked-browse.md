# ADR-002: Rank every job cheaply, spend AI scores best-first

Status: **Accepted 2026-12-02** (T-017.2, under the owner's delegation of product and design calls; the owner may revisit). Amends `04-matching.md` 5.4, 7.1 and 7.4 and adds 5.6; `02-database.md` 7.2.9.

## Context

Before T-017.2 a Free or Starter user saw only what the model had scored, and the model scored only what happened to arrive: each new posting fanned out to every eligible user it passed, and the preference-save backfill read the newest `min(4 x K, 400)` postings. The daily cap was spent on whatever came first, not on the best jobs, and the many jobs that passed a user's filters but were never scored were invisible. F1, the free deterministic score, also put postings that could be judged only on their title and seniority at the top (F1 100 with nothing to cover).

## Decision

1. **Rank everything, without a model.** A `rank-user` BullMQ job ranks every job that passes a user's prefilter and hard filters (the newest 5,000 open jobs of the 30-day window, plus the user's own imports) on confirmed facts only, and stores the best 1,000 (`server/src/services/ranking.ts`). It runs nightly for every scoring-eligible user and right after a preference save or the first confirmed facts.
2. **Order by evidence.** The key is requirement points plus keyword points as earned (unscaled), then F1, then the newest, then the id. A title-only posting no longer tops the list. The F1 floor that decides what may be scored is unchanged.
3. **Spend scores best-first.** The pick walks the ranked list and queues up to the day's remaining `dailyScoringCap` for the model. Free and Starter (cadence 60 in `plans.ts`) no longer get the fan-out of new postings; their scores come only from the pick. Pro and Max (cadence 15 or less) keep the fan-out, and their daily pick takes at most half the cap.
4. **Show the score now (product call).** The confirmed-only F1 may be shown in browse as coverage counts ("covers 4 of 6"), since every point of it comes from a confirmed fact. Cold-start credit for unconfirmed facts, if it is ever built, stays pre-rank only and is never shown. The browse API (T-017.2.4) and its screens (T-017.2.5) are later tasks.

## Choices inside the decision

- **Arrays, not a row per job.** `user_job_ranks` is one row per user with parallel arrays (`job_ids`, `f1`, `covered`, `total`), at most 1,000 long. The list is always written whole (one upsert per rank) and read whole or as a prefix, so a row per job would only add 1,000 inserts and deletes a rank and an index to keep. Cost: no foreign key from an array element to `jobs` (readers skip a closed or deleted job), and no SQL filter inside the list. About 20 KB a row.
- **Half the cap for the fast plans' daily pick (`ceil(cap / 2)`).** Pro and Max pay for speed on new postings: half the day's cap stays for the fan-out, half goes to the best of the backlog at 00:10. A judgment call, not a measurement; revisit once `user_daily_usage` shows how much of a Pro day the fan-out actually uses.
- **One rank at a time per worker process.** A rank is CPU only (about 1 s for 2,000 postings x 60 facts, so about 2.5 s for a full 5,000), yields every 250 postings, and never runs in the maintenance queue. At 10,000 eligible users that is several hours of serial ranking a night; raise `QUEUE_CONCURRENCY` for `rank-user` or add worker replicas before then. The tick orders Max, Pro, Starter, Free, so the paying plans are picked first if the shed level later drops the fit scorer.

## Spend

The pick never adds to a cap; it decides which pairs the existing cap buys. The bound per eligible user per day is the plan's `dailyModelSpendCapUsd` in `shared/src/plans.ts`: Free at most $0.05, Starter at most $0.20. Free and Starter users will now tend to use their whole cap each day, where the fan-out spent it only when enough new postings passed their gate, so pipeline spend for those plans is expected to rise toward the bound. The baseline (spend per eligible user per plan per day, from `user_daily_usage.pipeline_usd`) is to be measured over the week before the switch and compared after it; no "no extra spend" claim is made.

## Rollback: `RANKED_PICK`

`RANKED_PICK` (worker env, default `1`) gates the fan-out cut and every pick. `0` restores the pre-T-017.2 backfill and the fan-out to every plan exactly. The nightly rank still runs and writes `user_job_ranks` (it spends nothing), so browse keeps working.

1. Railway, project kairos, the **worker** service, Variables: set `RANKED_PICK=0`.
2. Restart (or redeploy) the worker: env is read once at boot. The api does not read it.
3. Check: the next new posting's fan-out reaches Free users again (`score-matches` job results, `queued` up), and `rank-user` results show `queued: 0`.
4. Members a pick already put in a lane are still scored; they were inside the cap. To stop all scoring at once use the `pause_scoring` flag instead.

To return to the ranked pick, set `RANKED_PICK=1` and restart the worker.

## Consequences

- New: table `user_job_ranks` (migration 0035; api SELECT, worker SIUD; erased by cascade, not exported, `privacy-registry.ts`), queue `rank-user`, maintenance task `rank-users` at 00:10 UTC, env `RANKED_PICK`, match selection `rebalance` in use.
- `matches.selection` now reads `backfill` (activation pick) or `rebalance` (daily pick) for picked pairs, so the weekly evaluation can tell pick-scored pairs from fan-out ones (`ranked`).
- The design's lexical recall stage (`04-matching.md` 5.4 step 2) is deferred until about 20,000 open jobs, when the newest 5,000 stop covering the window.
