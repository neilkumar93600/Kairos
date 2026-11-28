# Sign-up and onboarding v2: build spec

T-009.1 · product-manager · 2026-11-29 · status: **ready for build (wave 1)**, pending CTO ack of section 9 items

- **MRR lever:** activation (first user-approved application). Secondary: cost (closes free-credit farming).
- **Invariants touched:** INV-1, INV-2, INV-3, INV-5, INV-6, INV-7 (unchanged path), INV-9, INV-10, INV-11, INV-14/15, INV-21 (no migration). Table in section 7.
- **Sources (in priority order):** `company/inbox/2026-11-29/T-009-ceo-decisions.md` (final), T-009-cto-plan.md, T-009-cpo-plan.md, T-009-critic.md, `CLAUDE.md`, code at `4fa94cd` (feat/t009 base).
- **Supersedes** the step order and open logic of `../2026-11-10-onboarding-wizard-design.md` (goals, target, source, rules, done). That spec still holds for the fill-in form, paste and FactList behaviour this spec reuses.
- **Copy:** every user-facing string lives in `copy.md` (T-009.2, ux-writer). This spec names string groups by ID prefix (`S1.*`, `O5.auto`, ...) and never sets final wording.
- **No migration, no new endpoint, no queue change** (CTO). Everything below maps to routes that exist today.

## Numbers rule

No limit or price is typed here or in UI code. Plan numbers come from `shared/src/plans.ts` keys (`applicationsPerCycle`, `autopilotDailySendCap`, `dailyScoringCap`, `matchCadenceMinutes`, `priorityPolling`). Form bounds come from schema keys (`preferencesSchema`, `onboardingUpdateSchema`, `DEFAULT_PREFERENCES.fitThreshold`). Server limits come from their constants (`IMPORT_MAX_BYTES`, `otpLength`, the sign-up caps set in E1 per the CEO decision "Sign-up caps"). Display counts (how many match cards O7 shows) are named constants in the component.

## 1. Scope

| In | Out (v1) |
|---|---|
| S1 sign-up, S2 code, `/login` code-first with password fallback | Phone (asked at first approval, later task) |
| O1 upload to O7 done, in the final order | Goals question (implicit `["find"]`) |
| Existing-user routing (done, mid-wizard, legacy password) | O7 "N passed, M skipped" counts (cut) |
| Server: sign-up closure + farming cap (E1), parse redaction fallback (E2), `redactEmailBody` blank-name guard (E3), `name_required` at approval (E4) | HTML prototypes, research script (cut) |
| | State, street, ZIP, per-country work auth, citizenship (needs 0033) |
| | Adding a password later in Settings |
| | Never, any version: employer-site passwords, LinkedIn automation or import by login, mailbox reading, EEO or demographic questions in onboarding, auto-submit default |

## 2. Flow and server step writes

```
S1 sign-up ──Google──────────────┐
   └─email → Send code → S2 code ┤
                                 ▼
O1 upload (Continue on 202, parse runs) → O2 location → O3 work auth → O4 target roles + seniority
 → O5 rules [PUT preferences, step=rules] → O6 check what we read [confirm facts, name, base resume]
 → O7 done [step=done on open]
```

| When | `PUT /api/profile/onboarding` body | Other writes |
|---|---|---|
| O1 Continue | none | `POST /api/profile/imports` already sent on file choose |
| O2 Continue | none | `PUT /api/profile/contact` (city, country, rest merged from stored profile) |
| O3 Continue | none | none (sessionStorage draft only) |
| O4 Continue | `{ targetRoles }` plus `goals: ["find"]` only if stored `goals` is empty. **No `step`.** | none |
| O5 Continue | `{ step: "rules" }` sent **after** `PUT /api/profile/preferences` returns 200 | `PUT /api/profile/preferences` (queues a backfill; it scores nothing until a fact is confirmed) |
| O6 confirm | none | `POST /api/auth/update-user {name}`, `POST /api/profile/facts/confirm`, `POST /api/resumes` + `POST /api/resumes/:id/default` |
| O7 open | `{ step: "done" }` | none |
| Skip setup (any screen) | `{ step: "done" }` plus `goals: ["find"]` if stored goals empty | none |
| "Only need a resume?" (O1 side link) | `{ goals: ["build"], step: "done" }` | then navigate `/resume` |

Why: `onboarding_rank` (0030) ranks `target` below `resume`, and `profiles_guard` silently keeps the higher step. Writing no step before `rules` avoids any backwards write. The parse job's own `confirm-facts` write only fires while the step is `goals`/`target`/`resume` (parse-resume.ts:78-82), so it cannot revert `rules`. Back is client-side only (D-30).

**AC-FLOW-1** Unit test over the wizard's save calls for a full run: the only `step` values sent are `rules` then `done`, in that order; no request carries `step` of `goals`, `target`, `resume` or `confirm-facts`.
**AC-FLOW-2** Every screen except O7 shows Skip setup; it writes the row above and lands on `/dashboard`.
**AC-FLOW-3** Back from any O-screen returns to the previous O-screen with its answers still on screen and sends no request.

## 3. Screens

Each screen: what it asks, required or skippable, input to endpoint mapping, states, acceptance criteria. Copy group in brackets.

### S1 Sign-up `/sign-up` [`S1.*`]

| Input | Required | Maps to |
|---|---|---|
| Continue with Google (shown only if `GET /api/auth-providers` lists `google`) | one of the two | `authClient.signIn.social({ provider: "google", callbackURL: "/onboarding" })` |
| Email, then Send code | one of the two | `POST /api/auth/email-otp/send-verification-otp { email, type: "sign-in" }` |
| "By continuing…" terms line, `?plan=` PlanNote | display | links to `/terms`, `/privacy`; `?plan=&interval=` carried as today |

No name field, no password field, no checkbox.

| State | Behaviour |
|---|---|
| Sending | Button disabled, busy label |
| Sent | Go to S2 with the email kept in state |
| 429 (send limit or sign-up cap) | Inline message [`S1.err.limit`]; Google button stays usable |
| 422 `email_undeliverable` | Inline message [`S1.err.undeliverable`] |
| Network / 5xx | Inline retry message; Google offered |
| Signed-in visitor | `proxy.ts` redirects as today |

- **AC-S1-1** The page renders exactly one text input (email) and no password input.
- **AC-S1-2** Send code for a known and an unknown address produce the same request, the same UI and the same next screen (enumeration).
- **AC-S1-3** Google button absent when `/api/auth-providers` omits `google` or fails (existing hook rule).
- **AC-S1-4** A 429 shows `S1.err.limit` and never a stack, code or count.
- **AC-S1-5** `?plan=pro&interval=month` survives S1 → S2 → `/onboarding` exactly as today.

### S2 Enter code [`S2.*`]

| Input | Required | Maps to |
|---|---|---|
| Code (length `otpLength`) | yes | `authClient.signIn.emailOtp({ email, otp })` → `POST /api/auth/sign-in/email-otp` |
| Resend | — | same send call as S1 |
| Change email | — | back to S1, email prefilled |

| State | Behaviour |
|---|---|
| Wrong or expired code | Same message for both [`S2.err.code`], field cleared, Resend offered |
| Too many attempts | [`S2.err.attempts`], Resend offered |
| Success | Session set → routing rule R1 (section 4) |

- **AC-S2-1** A new email + correct code creates a user with `emailVerified = true`, `name = ""`, and lands on `/onboarding` at O1.
- **AC-S2-2** An existing user (code or password account) + correct code signs in and follows R1; no second account is created.
- **AC-S2-3** Wrong-code response is identical for known and unknown addresses.
- **AC-S2-4** Code proof on an unverified password row removes that row's password and sessions (Better Auth `revokeUnprovenAccountAccess`; E1 int test, CI only).

### Login `/login` [`L.*`]

| Input | Maps to |
|---|---|
| Google | as S1 (callback: `next` or `/dashboard`, see R1) |
| Email → Send code → code | as S1/S2. Code sign-in on an unknown address creates an account, so the terms line shows here too |
| "Use a password instead" → email + password | `authClient.signIn.email` → `POST /api/auth/sign-in/email` |
| Forgot password (password view only) | `/forgot-password` → `/reset-password` (unchanged) |

| State | Behaviour |
|---|---|
| Password user, unverified | → `/verify-otp?email=` (unchanged) |
| Wrong password | Existing message |
| Rollback flag on (section 6, E1) | `/sign-up` shows the kept password sign-up form instead of S1 |

- **AC-L-1** Default view is code-first; the password form appears only after "Use a password instead".
- **AC-L-2** An existing password account signs in by password and by code (E1 test).
- **AC-L-3** No UI on `/login`, `/sign-up` or Settings offers to create or add a password (Q1, Q2).

### O1 Upload your resume [`O1.*`]

| Input | Required | Maps to |
|---|---|---|
| File (PDF or DOCX, client check against `IMPORT_MAX_BYTES` mirror) | upload **or** a side link | `POST /api/profile/imports` multipart `file` → 202 `{ importId }`; id stored in sessionStorage `kairos.onboarding.importId` |
| Side link: paste the text | — | existing PasteStep → `POST /api/profile/imports { text, name }` → 202 |
| Side link: fill it in with us | — | existing FormStep (unchanged; its facts are saved `confirmed: true`, kit.tsx) |
| Side link: only need a resume? | — | `PUT /api/profile/onboarding { goals: ["build"], step: "done" }` → `/resume` |

**Continue enables on the 202**, not on `parsed`. The base resume is **not** made here any more (moves to O6). The facts list is **not** shown here (moves to O6).

| State | Behaviour |
|---|---|
| Uploading | Progress line, Continue disabled |
| 202 received | Continue enabled; small background status in the brief pane [`O1.status.*`] driven by `GET /api/profile/imports/:id` polling (`usePollImport`) |
| Client refusal (type, size) | Inline [`O1.err.type`/`O1.err.size`], paste link |
| 413 / 422 / 429 from server | Server message shown, paste link |
| Parse fails later (on O2–O4) | Brief pane shows failed status; nothing blocks; O6 handles it |
| No resume (form path) | Form facts are user-typed (confirmed per form spec); O6 shows only what is unconfirmed |

- **AC-O1-1** Continue is enabled within one render of the 202, while `parseStatus` is `pending` or `parsing`.
- **AC-O1-2** O1 never calls `POST /api/resumes` and never calls `/facts/confirm`.
- **AC-O1-3** Each side link works without uploading and lands on its target (paste, form, `/resume`).
- **AC-O1-4** The build-only link writes `goals:["build"]` and `step:"done"` in one request; the user never sees O2.

### O2 Where you are [`O2.*`]

| Input | Required | Maps to |
|---|---|---|
| Home city | yes | `PUT /api/profile/contact` `city` |
| Country | yes | `PUT /api/profile/contact` `country` |
| Work locations (chips, empty = anywhere) | no | held → O5 `preferences.locations` (bounds from `preferencesSchema.locations`) |
| Remote jobs fine? Yes / No | yes, **no default** | held → O5 `preferences.remoteOk` |

`contactSchema` replaces all six fields: the call sends stored `phone`, `linkedinUrl`, `githubUrl`, `portfolioUrl` back unchanged (`contactOf(profile)`). Prefill city/country only from the stored profile; the resume parse gives no location (`contactIn` returns `location: null`), so no resume suggestion in v1. No state, street or ZIP (Q4).

- **AC-O2-1** Neither Yes nor No is selected on first render, including when `DEFAULT_PREFERENCES.remoteOk` exists; Continue stays disabled until one is picked and city and country are non-blank.
- **AC-O2-2** With a stored phone and links, Continue sends them back byte-identical (unit test on the request body).
- **AC-O2-3** Locations and the remote answer survive a reload (sessionStorage under `kairos.onboarding.`).

### O3 Work authorization [`O3.*`]

| Input | Required | Maps to |
|---|---|---|
| One choice of the four `WORK_AUTHORIZATIONS` | yes, no skip, **no default** | held (existing `storedWorkAuthorization` session key) → O5 `preferences.workAuthorization` |

Single source of truth: `preferences.workAuthorization`. T-009 writes nothing to `profiles.sensitive_answers_enc` for it (critic: doubled storage drifts).

- **AC-O3-1** First render has no option selected, even when the parse has finished; Continue disabled until the user picks.
- **AC-O3-2** No code path sets this value from import data, a model output or a default (grep test: the only writer is the user's change handler).
- **AC-O3-3** No screen from S1 to O7 asks an EEO, demographic, disability, veteran, citizenship-country or visa-type question.

### O4 Which jobs [`O4.*`]

| Input | Required | Maps to |
|---|---|---|
| Target roles (chips, max `onboardingUpdateSchema.targetRoles`) | at least one | O4 Continue: `PUT /api/profile/onboarding { targetRoles }` (+ `goals:["find"]` if empty), then O5 `preferences.roles` via `mergeRoles` |
| Seniority (chips over `SENIORITY_LEVELS`) | at least one, **no preselect** | held → O5 `preferences.seniority` |

Prefill: once `GET /api/profile/imports/:id` is `parsed`, unique `employments[].title` values fill the role chips **only if the user has not touched the field**; otherwise nothing changes. No model call. No date-based seniority suggestion (CEO). Target companies move to Preferences (not on this screen).

| State | Behaviour |
|---|---|
| Parse running | Status line [`O4.parsing`]; typing allowed; prefill lands later only on an untouched field |
| Parse ready | Chips filled from titles, user can remove any |
| Parse failed / no import | Empty field, user types |

- **AC-O4-1** No seniority chip is `aria-pressed=true` on first render for a new user, even though `DEFAULT_PREFERENCES.seniority` exists.
- **AC-O4-2** A role the user typed before the parse finished is never replaced or reordered by the prefill.
- **AC-O4-3** The Continue request body has `targetRoles` and no `step`.

### O5 Your rules [`O5.*`]

| Input | Required | Maps to |
|---|---|---|
| Fixed statement: every application waits for your approval | display, not a control | — |
| Autopilot line [`O5.auto`] | display only if `me.plan.autopilotDailySendCap > 0` | — |
| Salary floor | optional | `preferences.salaryFloorUsd` |
| Fit bar slider | starts at `DEFAULT_PREFERENCES.fitThreshold` (or stored value), bounds from `preferencesSchema.fitThreshold` | `preferences.fitThreshold` |
| (hidden) excluded lists, per-company cap | kept from stored prefs, else `DEFAULT_PREFERENCES` | same keys |

Continue: build the full object from O2–O5 and stored prefs, `preferencesSchema.safeParse`, then `PUT /api/profile/preferences`, then `PUT /api/profile/onboarding { step: "rules" }`. A missing O2–O4 answer (e.g. session lost) sends the user back to that screen with its field focused instead of failing silently.

- **AC-O5-1** O5 renders no Autopilot toggle and the onboarding bundle makes no request to any Autopilot route (grep: no `autopilot` request in `web/components/onboarding/`).
- **AC-O5-2** On a plan whose `autopilotDailySendCap` is not above zero (Free today) `O5.auto` is absent; otherwise it shows the value read from `me.plan`, never a literal.
- **AC-O5-3** `step:"rules"` is sent only after the preferences PUT returns 200; a refused PUT sends no step and shows the error in the footer.
- **AC-O5-4** The saved `preferences` equal the user's O2–O5 answers exactly (remoteOk, workAuthorization, seniority as picked, not defaults).

### O6 Check what we read [`O6.*`]

| Input | Required | Maps to |
|---|---|---|
| Full name, prefilled: `user.name` (Google) else import `contact.name` (deterministic `contactIn`) | yes for confirm | `authClient.updateUser({ name })` → `POST /api/auth/update-user`, sent **only on confirm** and only if changed |
| Facts grouped by role (existing `FactList` over `GET /api/profile/facts`) | ≥1 confirmed for confirm | per item: Confirm → `POST /api/profile/facts/confirm { ids:[id] }`; Edit → `PATCH /api/profile/facts/:id` (never sends `confirmed` unless the user confirms); Remove → `DELETE /api/profile/facts/:id` |
| "Everything here is right" | — | `POST /api/profile/facts/confirm { ids: <every unconfirmed fact id on screen> }` |
| Continue (after confirm) | — | `POST /api/resumes { from: "facts", name, targetRoles, importId? }` then `POST /api/resumes/:id/default` (existing `createBase` with pending-base retry) |
| Check later | skip | nothing written; go to O7 |

Order on "Everything here is right": name → confirm → base resume. The first confirmed fact queues the backfill (profile.ts `requestBackfill(...,"facts")`) with the final preferences from O5.

| State | Behaviour |
|---|---|
| Parse running | [`O6.parsing`] with the live dot; confirm controls disabled until `parsed` |
| Parse ready, facts found | FactList + confirm-all |
| Parse ready, zero facts | [`O6.empty`] + paste / form links; Check later available |
| Parse failed | [`O6.failed`] with failure-specific text (`no_text_layer` vs other), links: another file (Back to O1), paste, form |
| Import id lost (reload, other tab) | Read `GET /api/profile/facts` directly; unconfirmed facts still listed |
| All facts already confirmed (form path) | Name field + Continue only |
| Base resume create fails | Footer error, Try again repeats only the failed call (existing pending-base guard) |

- **AC-O6-1** No `facts/confirm` request is sent without a click on Confirm or "Everything here is right" (test: mount, wait for `parsed`, assert zero confirm calls).
- **AC-O6-2** The confirm-all request carries exactly the unconfirmed fact ids rendered, no more (a fact added after render is not included).
- **AC-O6-3** Confirm is disabled while the name is blank; the name is written before the confirm call and not at all on Check later.
- **AC-O6-4** Every fact row has Edit and Remove one tap away after confirm-all (Q6).
- **AC-O6-5** `POST /api/resumes` is called only after at least one confirm succeeded, with `from: "facts"`.

### O7 Done: your first matches [`O7.*`]

On open: `PUT /api/profile/onboarding { step: "done" }` (existing, retry on failure). Then poll `GET /api/matches` (invalidate `["matches"]` on an interval; stop after a named poll budget in `done.tsx`).

| State | Condition | Shows |
|---|---|---|
| Scoring | prefs saved, ≥1 confirmed fact, `me.credits.available > 0`, no `new` match yet, polling | [`O7.*.scoring`] |
| Found | `GET /api/matches` returns ≥1 row | top rows (count = display constant) with `score` and `reasons`; primary [`O7.match.cta`] on the top row |
| No match | poll budget ends with zero rows | [`O7.*.none`] + "Widen your rules" → `/preferences`. No cadence number (see section 9, item 2) |
| Facts not confirmed | Check later used | [`O7.*.unconfirmed`] + link back to O6 or `/profile` |
| No credits | `me.credits.available <= 0` | [`O7.*.nocredits`] + `/billing`; scoring is not started for this user (score-matches.ts `candidates`) |
| Step save failed | PUT error | footer error + Try again; no navigation |

Always below: Connect the extension, Set up reply forwarding (→ `/settings`), Go to matches.

Primary action: `POST /api/matches/:id/queue` → draft in `/queue` (`reason: "already_queued"` shows the existing draft link). It never approves.

- **AC-O7-1** O7 renders only rows from `GET /api/matches` (status `new`, score not null); no `below_bar` or unscored row can appear.
- **AC-O7-2** The primary action calls `/matches/:id/queue` only; no approve request is ever sent from onboarding.
- **AC-O7-3** Polling stops at the poll budget and on unmount; no request after that.
- **AC-O7-4** Each state above is reachable in a component test with the listed condition.
- **AC-O7-5** O7 never lowers `fitThreshold` or offers a control that does; "Widen your rules" only links to `/preferences`.

## 4. Existing users and routing

| Rule | Behaviour |
|---|---|
| R1 after any sign-in | `onboardingStep !== "done"` → `/onboarding`; `done` → `safeNext(next)` or `/dashboard` |
| R2 done users | Never routed to `/onboarding`. `/onboarding` for a done user redirects to `/dashboard`. The "Run setup again" link in `profile-header.tsx` is removed (TO dashboard owner) |
| R3 legacy password accounts | Keep password sign-in and forgot-password; code sign-in also works; no new password accounts |
| R4 mid-wizard (new or legacy) | Opens by data, first match wins (table below). Stored `goals` are never overwritten except empty → `["find"]` |

Mid-wizard open (`openAt`, rewritten in `web/lib/onboarding/flow.ts`):

| # | Data condition | Opens at |
|---|---|---|
| 1 | `onboardingStep = done` | R2 redirect |
| 2 | Fill-in form draft in progress | O1 form |
| 3 | No stored import id **and** `GET /api/profile/facts` empty | O1 |
| 4 | `preferences` null **and** (city or country null, or no remote draft) | O2 |
| 5 | `preferences` null **and** no work-auth draft | O3 |
| 6 | `preferences` null **and** (`targetRoles` empty or no seniority draft) | O4 |
| 7 | `preferences` null | O5 |
| 8 | No confirmed fact **or** `user.name` blank | O6 |
| 9 | otherwise | O7 |

Legacy server steps (`goals`, `target`, `resume`, `confirm-facts`, `rules`, `template`) are not read except `done`. A legacy account that already saved preferences (old rules step) skips O2–O5 by rule 4–7. Production has no real users yet (critic), so legacy means dev and staging accounts.

- **AC-R-1** `openAt` table test: one case per row, plus: legacy `confirm-facts` with facts and no prefs → O2; legacy `rules` with prefs and no confirmed fact → O6; Google user with name and everything done but step not `done` → O7.
- **AC-R-2** Reload on each of O1–O7 reopens the same screen with its unsaved answers (sessionStorage drafts) or a later one; never an earlier screen whose answers were saved.
- **AC-R-3** Sign-out clears every `kairos.onboarding.*` key (existing `forgetOnboarding`).
- **AC-R-4** A done user opening `/onboarding` gets `/dashboard` with no PUT sent.

## 5. Skip setup and the Overview

Skip setup before O5 leaves `preferences` null, so no matches will come. The Overview setup checklist (`setup-checklist.tsx`) already shows "Save your fit rules" pointing to `/preferences` for `step = done`; with `goals:["find"]` written by skip, that row shows. **AC-SK-1** After Skip setup on O2, `/dashboard` shows the fit-rules checklist row as not done.

## 6. Server acceptance criteria (E1–E4)

| ID | Task | AC |
|---|---|---|
| AC-E1-1 | E1 | `POST /api/auth/sign-up/email` is refused while the rollback flag is off; with the flag on (env var validated in `server/src/lib/env.ts`, plus a public web flag that swaps S1 for the kept password form) it works with no code change |
| AC-E1-2 | E1 | emailOTP `disableSignUp` (hotfix ae04e79) is lifted only together with the cap below |
| AC-E1-3 | E1 | Sign-ups are counted per client IP in `databaseHooks.user.create.before`; the cap differs for email-code and Google per CEO decision "Sign-up caps"; over the cap it **throws `APIError` 429** (never returns false) and no user row, account row or credit grant exists after |
| AC-E1-4 | E1 | Code verify is rate-limited per email and per IP on `/sign-in/email-otp` (CTO E1 + critic daily verify limit) |
| AC-E1-5 | E1 | A code-created user gets the Free grant exactly once (bootstrap runs), amount read from `applicationsPerCycle` |
| AC-E2-1 | E2 | With `user.name = ""` and a resume whose first line is a name, the parser's model input contains no copy of that name (`contactIn(source).name` used for redaction only, never stored) |
| AC-E3-1 | E3 | `redactEmailBody(body, { name: "" })` returns the body unchanged (kept: 03-agent-runtime declares it for the reply classifier). Done in ca763be |
| AC-E4-1 | E4 | `approveCore` with blank `user.name` returns 422 `name_required` before any state change: no status change, no `credit_ledger` row, no event |

## 7. Invariant → acceptance criteria

| Invariant | AC that proves it |
|---|---|
| INV-1 fit gate before any model call | AC-O7-1, AC-O7-5; onboarding adds no scoring path (backfill unchanged: prefilter → hard filters → F1 floor → `scoreFit`) |
| INV-2 truth lock | AC-O6-1, AC-O6-2, AC-O6-5, AC-O1-2 |
| INV-3 approval before send | AC-O5-1, AC-O7-2, AC-E4-1 |
| INV-5 credit only on `submitted` | AC-E4-1 (no ledger row on refusal); no onboarding call touches credits |
| INV-6 no LinkedIn automation, no employer passwords, no mailbox | **AC-INV6-1** No input on S1–O7 or `/login` asks for an employer-site password; Google scope is openid/email/profile only; no LinkedIn sign-in or import; reply tracking is only the forwarding link to `/settings` |
| INV-9 sensitive answers never from a model | AC-O3-1, AC-O3-2, AC-O3-3 |
| INV-10 numbers only from plans.ts | AC-O5-2, AC-E1-5; **AC-INV10-1** grep of the new onboarding and auth components finds no literal plan number (credit counts, caps, cadence) |
| INV-11 user-scoped queries | **AC-INV11-1** Existing IDOR tests stay green; the E1 hook reads only IP and email hash; E11 staging check on imports and facts |
| INV-14/15 minimum data to providers | AC-E2-1, AC-E3-1 |
| INV-21 migrations never edited | **AC-INV21-1** `git diff` of T-009 touches no file in `server/drizzle/` |

## 8. Success metrics

Definitions and SQL: `metrics.md` (T-009.4). No baseline (production not live). Targets below are product goals from STATE and the CPO plan, not plan limits.

| Metric | Target |
|---|---|
| Activation: new accounts with ≥1 application approved by the user within 24 h | ≥40% (STATE) |
| Time from account creation to first match shown | proposed median ≤5 min, p90 ≤15 min; measured in E9 first |
| Parse `parsed` before O4 opens | proposed ≥80% |
| Guardrails | 0 sends without approval; 0 model-answered sensitive questions; work auth user-picked for 100% of finishers |

## 9. Open items and found problems

| # | Item | Owner |
|---|---|---|
| 1 | `matchCadenceMinutes` is not in `PUBLIC_PLAN_KEYS`, so the web cannot read it; copy.md uses `{pollCadence}`. Spec decision: O7 no-match states no cadence. If copy needs it, `PUBLIC_PLAN_KEYS` must add it (shared/, outside T-009 OWNS) | ux-writer, CTO |
| 2 | Rollback needs a web flag too (S1 shows the kept password form); confirm the env var pair | CTO / E1 + E5 |
| 3 | R2 removes "Run setup again" in `web/components/dashboard/profile/profile-header.tsx`, outside E6 OWNS | CEO to route (dashboard-engineer) |
| 4 | Parse tier-up cost vs Free `dailyModelSpendCapUsd` can leave O7 empty on day one (CTO FOUND 5, critic risk); unmeasured | ai-engineer, E9 |
| 5 | `CLAUDE.md` names `GatePassed`/`admit()`, which do not exist (T-008 A2 F6); INV-1 AC here rests on the backfill path, not the brand | CTO, separate task |
| 6 | E6/E7/E8 file split in the CTO plan predates the final order (it lists target before location); `check.tsx` and `location.tsx` stubs still fit | CTO |

## 10. docs/03-app-flow.md drift (for tech-writer, E14)

| Line(s) | Says | Should say |
|---|---|---|
| header | last updated 2026-10-13 | update date |
| screen table `/login` | Email + password, Google | Email code first, password fallback, Google |
| screen table `/sign-up` | Create account | Google or email code; no name, no password |
| screen table `/verify-otp` | Enter the 6-digit email code | Legacy unverified password accounts only; code length from `otpLength` |
| screen table `/onboarding` | group (dashboard); "Resume, confirm facts, fit rules" | group (onboarding); O1–O7 order from this spec |
| Primary journey | `/sign-up` → submit → `/verify-otp` → paste resume → confirm → rules → `/matches` | S1 → S2 → O1 upload → O2 → O3 → O4 → O5 rules → O6 check → O7 done → Prepare → `/queue` |
| Alternate: Forgot password | fine | add: only for existing password accounts |
| Alternate: Unverified sign-in | fine | keep, legacy only |
| Actions: Sign up | name, email, password 10+ | email; Send code; 429 and undeliverable errors |
| Actions: Verify email | 6 digits | code sign-in (`/sign-in/email-otp`) |
| Actions: Save resume | "Read my resume", 200+ characters, paste | upload (PDF/DOCX) or paste, Continue on 202 |
| Actions: Save preferences | next screen `/matches` | next screen O6 check; `step=rules` |
| First-use journey 1–4 | paste only, upload "comes in the implementation plan", saving rules marks done | upload exists; done is set when O7 opens |
| Empty states | none for onboarding | add O7 states (scoring, none, unconfirmed, no credits) |
| Navigation rules | auth pages with session → `/dashboard` | add R1/R2 routing |
