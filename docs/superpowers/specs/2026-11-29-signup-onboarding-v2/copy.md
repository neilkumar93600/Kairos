# Sign-up and onboarding v2: copy

T-009.2. Every in-product string for the new flow, in screen order: S1, S2, /login, O1 to O7, Skip setup, and the approval refusal.

Source: CEO decisions 2026-11-29 (final order and answers), CPO plan (flow, Q9 trust lines), CLAUDE.md banned claims, DESIGN.md. Strings marked "reuse" exist today in `web/components/auth/` or `web/components/onboarding/`; the rest are new.

## Rules for these strings

- Sentence case. Plain words. No em dashes. No hype.
- Never: "guaranteed", "ATS-proof", "undetectable", "beats the ATS", user counts, logos, "hired at", anything implying LinkedIn automation, promises of interviews.
- No plan number is typed in copy (INV-10). It is written as a placeholder and filled at render from `shared/src/plans.ts`: `{freeCredits}`, `{autopilotCap}`, `{planName}`. The fit bar start value is `DEFAULT_PREFERENCES.fitThreshold` in `shared/src/schemas.ts`, shown as `{fitBar}`.
- A credit is never said to be spent before `submitted` (INV-5). No string below says a credit was used.
- Nothing is preselected on O2 (remote), O3 (work authorization) or O4 (seniority).
- `{x}` is a runtime value. `[Button]` is a button label. `(sr)` is screen reader only.

## S1 Sign-up (`/sign-up`)

| ID | String | Shows |
|---|---|---|
| S1.title | Create your account | Heading |
| S1.sub | Free to start. {freeCredits} applications to try, no card. | Under heading, from plans.ts Free. Drop the line if the plan changes. |
| S1.google | [Continue with Google] | Button above the email field |
| S1.or | or | Divider |
| S1.email.label | Email | Field label |
| S1.email.placeholder | you@example.com | Placeholder |
| S1.email.empty | Enter your email. | Inline error, empty (reuse) |
| S1.email.bad | Enter an email like name@example.com. | Inline error, bad format (reuse) |
| S1.send | [Send code] | Submit |
| S1.send.pending | Sending… | Submit while pending |
| S1.terms | By continuing, you agree to the Terms of Service and have read the Privacy Policy. | Under the button. Links on "Terms of Service" (/terms) and "Privacy Policy" (/privacy). Keep as is (reuse). |
| S1.switch | Already have an account? [Sign in] | Footer link to /login (reuse) |
| S1.plan | You picked {planName}. Choose it after setup. | PlanNote when `?plan=` is set. No price here. |
| S1.google.fail | Could not sign in with Google. Try again or use your email. | Google error |
| S1.send.fail | Could not send the code. Check your connection and try again. | Network or 5xx |
| S1.undeliverable | We cannot deliver email to this address. Check it, or use another. | 422 `email_undeliverable`, under the email field. Same text as the API message in `server/src/lib/auth.ts:74`. |
| S1.rate | Too many codes for now. Wait a few minutes, then try again. | 429 on Send code |
| S1.cap | Too many accounts were made from this network today. Try again tomorrow, or continue with Google. | 429 sign-up cap per IP (3 a day for email code, 10 for Google). Does not state the number. For the Google cap, drop "or continue with Google". |

## S2 Enter code (`/verify-otp`)

| ID | String | Shows |
|---|---|---|
| S2.title | Check your email | Heading |
| S2.sent | We sent a 6-digit code to {email}. It expires in 10 minutes. | Under heading (reuse) |
| S2.change | Change email | Link, back to S1 with the field filled (reuse) |
| S2.code.label (sr) | 6-digit code | Label for the six boxes (reuse) |
| S2.submit | [Continue] | Submit. The code is checked on press or Enter, no auto-submit (reuse behaviour). |
| S2.submit.pending | Checking… | Pending (reuse) |
| S2.short | Enter the 6-digit code from the email. | Fewer than 6 digits (reuse) |
| S2.wrong | That code did not work. Check it or send a new one. | `INVALID_OTP`, and `USER_NOT_FOUND`, so this step never says whether an account exists (reuse) |
| S2.expired | That code has expired. Send a new one. | `OTP_EXPIRED` (reuse) |
| S2.tries | Too many tries with this code. Send a new one. | `TOO_MANY_ATTEMPTS` (reuse) |
| S2.resend.wait | Did not get it? Resend in {n} s | Counting down from 30 (reuse) |
| S2.resend | Did not get it? [Resend code] | Button after the count (reuse) |
| S2.resend.ok | A new code is on its way. | After resend (reuse) |
| S2.spam | Nothing yet? Look in spam or promotions. | After the first resend |
| S2.rate | Too many codes for now. Wait a few minutes, then try again. | 429 on resend |
| S2.rate.verify | Too many tries for now. Wait a minute, then try again. | 429 on code check (reuse) |
| S2.generic | Could not check the code right now. Try again in a moment. | 5xx or network (reuse) |

## /login

Code first. Password only for existing password accounts (Q1). New accounts have no password, so the fallback is a quiet text link.

| ID | String | Shows |
|---|---|---|
| L.title | Sign in | Heading |
| L.google | [Continue with Google] | Button |
| L.email.label | Email | Label |
| L.send | [Send code] | Submit. Opens S2 with the sign-in purpose. |
| L.password.link | Use a password instead | Text link under the button |
| L.password.label | Password | Label after the link is chosen (reuse) |
| L.password.empty | Enter your password. | Inline error (reuse) |
| L.password.submit | [Sign in] | Submit in password mode (reuse) |
| L.password.pending | Signing in… | Pending (reuse) |
| L.password.bad | Email or password is wrong. | Wrong pair, and also an account with no password, so existence is not leaked (reuse) |
| L.code.link | Use a code instead | Link back from password mode |
| L.forgot | Forgot password? | Link in password mode only (reuse) |
| L.noaccount | New here? [Create an account] | Footer link to /sign-up |
| L.reset.ok | Password updated. Sign in with the new one. | After a reset (reuse) |

No terms line on sign-in. Sign-in by code never creates an account (commit ae04e79): an address with no account gets S2.wrong after the code is entered, never "no account".

## O1 Upload your resume

| ID | String | Shows |
|---|---|---|
| O1.step | Step 1 of 6 | Progress. O1 to O6 are numbered. O7 has no number. |
| O1.title | Upload your resume | Heading (reuse) |
| O1.sub | PDF or DOCX, up to 5 MB. We read it while you answer the next questions. | Under heading |
| O1.drop | Drop your file here or choose one | Drop zone (reuse) |
| O1.eta | Usually under a minute. | Under the drop zone while reading. Holds against the 45 s p95 in the resume-parser spec. |
| O1.linkedin | A LinkedIn "Save to PDF" works too. Scanned images do not. | Hint (reuse, shortened). Says a file works; implies no LinkedIn automation. |
| O1.uploading | Uploading your file | Status (reuse) |
| O1.reading | Reading your resume | Status while the parse runs |
| O1.continue | [Continue] | Enabled as soon as the upload returns 202. The parse continues in the background. |
| O1.link.fill | No resume? Fill it in with us | Side link, opens the existing 11-section form |
| O1.link.paste | Paste the text instead | Side link (reuse) |
| O1.link.build | Only need a resume? Open the builder | Side link, opens the builder. First save writes goals `["find"]`. |
| O1.bad.type | Upload a PDF or DOCX, or paste the text. | Wrong type (reuse) |
| O1.bad.size | This file is over 5 MB. Upload a smaller one or paste the text. | Too big (reuse) |
| O1.bad.upload | Could not upload the file. Check your connection and try again. | Upload failed (reuse) |
| O1.fail.scan | This PDF is a scanned image. Paste the text instead. | Parse failed, scanned (reuse) |
| O1.fail.read | Kairos could not read this resume. Try another file or paste the text. | Parse failed (reuse) |
| O1.fail.check | Kairos could not check on this resume. Try again or paste the text. | Status poll failed (reuse) |
| O1.fail.gone | Kairos could not find that upload. Choose the file again or paste the text. | Import id lost (reuse) |
| O1.fail.continue | You can still continue. Type your answers on the next screens. | Under any parse failure, so no one is stuck |
| O1.paste.title | Paste your resume | Paste view heading |
| O1.paste.label | Resume text | Label |
| O1.paste.submit | [Read this text] | Submit |

## O2 Location

| ID | String | Shows |
|---|---|---|
| O2.step | Step 2 of 6 | Progress |
| O2.title | Where are you based? | Heading |
| O2.sub | Employers ask for this on the form. Kairos also uses it to match places. | Under heading |
| O2.city.label | City | Field |
| O2.city.suggest | Found in your resume: {city} | Suggestion chip when the parse has one. Never prefilled; tap to use. |
| O2.country.label | Country | Field |
| O2.city.empty | Enter your city. | Inline error |
| O2.country.empty | Choose your country. | Inline error |
| O2.work.label | Where would you work? | Chips field |
| O2.work.placeholder | Type a city and press Enter | Placeholder (reuse) |
| O2.work.help | Leave empty for anywhere. | Help (reuse) |
| O2.remote.label | Are remote jobs fine? | Radio pair |
| O2.remote.yes | Yes | Option, nothing preselected |
| O2.remote.no | No | Option |
| O2.remote.empty | Choose whether remote roles are fine. | Inline error (reuse) |
| O2.privacy | We do not ask for your street address or ZIP code. | Under the fields (Q4: city and country only) |
| O2.continue | [Continue] | Submit |

## O3 Work authorization

Values are `WORK_AUTHORIZATIONS` in `shared/src/types.ts`. Labels reuse `AUTH_LABEL` in `web/components/dashboard/preferences/preferences-form.tsx`.

| ID | String | Value | Shows |
|---|---|---|---|
| O3.step | Step 3 of 6 | | Progress |
| O3.title | Where can you work? | | Heading |
| O3.sub | Pick the closest match. You answer this yourself; no model does. | | Under heading |
| O3.opt.citizen | Citizen or permanent resident | `citizen_or_pr` | Radio, nothing preselected |
| O3.opt.now | Need visa sponsorship now | `needs_sponsorship_now` | Radio |
| O3.opt.later | Will need sponsorship later | `needs_sponsorship_later` | Radio |
| O3.opt.opt | On OPT or STEM OPT | `opt_stem_opt` | Radio |
| O3.hint | If you need sponsorship or are on OPT, postings that say they will not sponsor are dropped. | | Under radios (reuse) |
| O3.reuse | Forms ask this too. Kairos fills it from your answer here. | | Under hint |
| O3.empty | Choose where you can work. | | Required, no skip on this screen (reuse) |
| O3.continue | [Continue] | | Submit |

You can change this later in Preferences.

## O4 Target roles and seniority

| ID | String | Shows |
|---|---|---|
| O4.step | Step 4 of 6 | Progress |
| O4.title | Which jobs do you want? | Heading |
| O4.sub | Kairos matches jobs to these titles. | Under heading |
| O4.roles.label | Job titles | Chips field |
| O4.roles.placeholder | Type a title and press Enter | Placeholder (reuse) |
| O4.roles.help | Add up to 5. A job title must contain every word of one of them. | Help (reuse) |
| O4.roles.empty | Add at least one title. | Inline error |
| O4.roles.suggest | From your resume: | Label before suggested chips |
| O4.parse.running | Still reading your resume. You can type now; suggestions will appear. | Parse running. Typing allowed; suggestions are added without overwriting. |
| O4.parse.failed | We could not read your resume. Type the titles you want. | Parse failed, field empty |
| O4.level.label | Levels you would take | Chips |
| O4.level.help | Pick every level you would take. Only intern or entry drops senior and lead titles. | Help (reuse) |
| O4.level.intern | Intern | `intern`, none preselected |
| O4.level.entry | Entry | `entry` |
| O4.level.mid | Mid | `mid` |
| O4.level.senior | Senior | `senior` |
| O4.level.lead | Lead | `lead` |
| O4.level.empty | Pick at least one level. | Inline error (reuse) |
| O4.continue | [Continue] | Submit |

## O5 Your rules

The wizard writes no server step before this one. Continue saves preferences and moves to `rules`.

| ID | String | Shows |
|---|---|---|
| O5.step | Step 5 of 6 | Progress |
| O5.title | Your rules | Heading |
| O5.fixed | You approve every application before it is sent. | Fixed statement, not a toggle. Always shown. |
| O5.auto | Autopilot is off. You can turn it on later, within a daily limit of {autopilotCap}. | Only where `plans.ts` gives the plan an `autopilotDailySendCap` above 0. Hidden on Free (cap 0). |
| O5.salary.label | Lowest yearly pay (USD) | Optional field |
| O5.salary.hint | Drops jobs whose posted pay tops out below this. Jobs with no salary listed still pass. | Hint (reuse) |
| O5.salary.bad | Enter a whole number from 0 to 1,000,000, or leave it empty. | Inline error (reuse). The bound is a form rule, not a plan number. |
| O5.fit.label | How close a job must fit | Slider. Nobody types the number. |
| O5.fit.help | Lower means more matches; higher means closer fits. It starts at {fitBar}. | Help (reuse, plus the start value) |
| O5.fit.why | A job under this bar is skipped before any model reads it, so it never reaches you. | Under the slider |
| O5.rules.bad | Fix the rules marked above. | Summary error (reuse) |
| O5.rules.saved | One of your saved rules is not valid. Fix it in Preferences. | Bad stored value (reuse) |
| O5.continue | [Save and continue] | Submit |

## O6 Check what we read

The first confirm fires one backfill with the final rules.

| ID | String | Shows |
|---|---|---|
| O6.step | Step 6 of 6 | Progress |
| O6.title | Check what we read | Heading |
| O6.sub | Only facts you confirm go into anything sent under your name. | Under heading (trust line T4) |
| O6.name.label | Your name | Field, prefilled from resume or Google, editable |
| O6.name.hint | As it should appear on applications. | Hint (reuse) |
| O6.name.empty | Enter your full name. | Inline error (reuse) |
| O6.group.jobs | Jobs | Group heading |
| O6.group.edu | Education | Group heading |
| O6.group.skills | Skills | Group heading |
| O6.group.projects | Projects | Group heading |
| O6.count | {n} facts found. Check each one. | Summary (reuse) |
| O6.item.edit | [Edit] | Per item, one tap |
| O6.item.remove | [Remove] | Per item |
| O6.confirm | [Everything here is right] | Primary. Confirms all, writes the name, fires the backfill once. |
| O6.later | [Check later] | Quiet button. Moves on without confirming. |
| O6.later.note | Nothing is scored until you confirm at least one fact. | Under Check later |
| O6.none | No facts found. Add them below or paste the text instead. | Empty (reuse) |
| O6.fail | Could not save your answers. Check your connection and try again. | Save failed |

## O7 Done

| ID | String | Shows |
|---|---|---|
| O7.title.scoring | Checking recent jobs against your rules | Heading while scoring |
| O7.sub.scoring | This takes a few minutes. You can leave this page. Matches will wait on the Matches page. | Under heading |
| O7.title.found | Your first matches | When at least one match is at or above the fit bar |
| O7.match.reason | {reason} | Per card, with the score. Reasons come from the scorer. |
| O7.match.cta | [Prepare an application for {title}] | Primary. Makes a draft in the queue and sends nothing. |
| O7.match.note | You review it before anything is sent. | Under the button |
| O7.matches.link | [Go to matches] | Secondary (reuse) |
| O7.title.none | No match yet | When scoring finished and nothing passed |
| O7.none.body | Nothing recent fits your rules yet. We keep checking new jobs. | No cadence named: `matchCadenceMinutes` is not in `PUBLIC_PLAN_KEYS` (CEO 2026-11-29) |
| O7.none.widen | [Widen your rules] | Primary, opens Preferences |
| O7.title.later | Matching starts once you confirm your facts | When O6 was "Check later" |
| O7.later.cta | [Check your facts] | Primary, back to O6 |
| O7.ext.title | Connect the browser extension | Optional card (reuse) |
| O7.ext.body | Connect it once so it can fill applications you approved. | Body (reuse) |
| O7.fwd.title | Set up reply forwarding | Optional card (reuse) |
| O7.fwd.body | Forward employer replies to your private address so they land in Replies. | Body (reuse) |
| O7.fail | Could not finish setup. Check your connection and try again. | Error (reuse) |

No credits are mentioned on this screen. A credit is charged only on a submitted application. The "N passed, M skipped" counts are cut for v1.

## Skip setup

| ID | String | Shows |
|---|---|---|
| SK.link | Skip setup | Quiet link on every wizard screen |
| SK.confirm.title | Skip setup for now? | Dialog |
| SK.confirm.body | Nothing is matched until you add your resume, location and rules. You can finish from Overview. | Dialog body |
| SK.confirm.yes | [Skip setup] | Confirm |
| SK.confirm.no | [Keep going] | Cancel |
| SK.overview | Finish setting up | Overview checklist title after a skip |

## Approval refusal when the name is blank

The server answers 422 `name_required` on approve while `user.name` is blank (E4).

| ID | String | Shows |
|---|---|---|
| NR.title | Add your name first | Dialog or notice on the approve action |
| NR.body | Employers need your name on the application. Add it, then approve again. | Body |
| NR.cta | [Add your name] | Opens Profile with the name field focused |
| NR.toast | Add your name in Profile before approving. | Short form for the queue toast |

Nothing is sent and no credit is used while this shows.

## Trust lines (CPO Q9, approved as written)

Show a line only while the cited code holds. If one stops being true, remove it; do not soften it.

| ID | String | Shows | What makes it true |
|---|---|---|---|
| T1 | We never store your employer-site passwords. | S1 under the form, O7 extension card | INV-6. The cloud applier and the extension take no employer credentials (`CLAUDE.md` invariants; INV-6 in `02-database.md`). |
| T2 | Nothing is sent until you approve it. Autopilot is off unless you turn it on. | O5 (full), S1 footer (full) | INV-3 approval before send, enforced in `server/src/routes/applications.ts`. Autopilot is capped by `autopilotDailySendCap` in `shared/src/plans.ts` (0 on Free). |
| T3 | We never automate LinkedIn or read your mailbox. | S1 footer, O7 forwarding card | INV-6. Replies arrive only through the forwarding address; no mailbox access is requested. |
| T4 | Every line comes from facts you confirmed. | O6 (long form: "Only facts you confirm go into anything sent under your name."), landing | INV-2 truth lock and INV-7 independent verifier. A violation stores nothing (422 `truth_lock`, `applications.ts`). |

Not used anywhere: logos, "hired at", user counts.

## Banned-claims check

No string promises an interview or offer, uses "guaranteed", "ATS-proof", "undetectable" or "beats the ATS", gives a user count, or implies LinkedIn automation. No string says a credit was spent. No plan number is typed. No em dashes.

## Open items for other agents

- The placeholders `{freeCredits}`, `{autopilotCap}`, `{fitBar}`, `{planName}` need a plans.ts lookup in the web components (frontend-developer).
- S1.cap needs a distinct API code to tell the sign-up cap from the code-send limit; today both are a generic 429 (auth-engineer).
- O7 matches and the "no match yet" state need an endpoint that says scoring is finished (CTO plan item 7).
