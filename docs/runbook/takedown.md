# Takedown: a job board or employer asks us to stop

Public page: `/bot` (the User-Agent links to it). Mailbox: not yet named by the founder (placeholder until then; set once as `BOT_CONTACT_EMAIL` in `web/lib/site.ts`; the page shows "contact address coming soon" while it is null).

## Who
- **Founder (owner of the mailbox):** reads the takedown inbox, once named, at least every business day; makes the call on anything unclear.
- **ats-integration-engineer:** adds the board to the blocklist and removes stored postings.
- **General counsel / platform-terms-counsel:** consulted if the sender claims legal grounds or the request is not a plain "stop".

## Steps (confirm to the sender within 2 business days)
1. **Verify the sender.** The email must come from the board's own domain (or the employer's careers domain). If it does not, reply asking them to resend from that domain; do nothing else yet.
2. **Block the board.** Add it to the board blocklist (mechanism built in T-007.6: honoured by the poller, scan-form and the applier). Blocking must survive a catalog re-import; never only flip `companies.active`.
3. **Remove stored postings.** Delete that board's stored postings and any matches built only on them. Applications already approved or sent by users are the users' own records; leave them and say so if asked.
4. **Confirm by reply** within 2 business days: which board was blocked, that fetching stopped, that postings were removed, and the date.
5. **Log it** in `company/` via the CEO (board, sender, dates). Do not invent a retention promise beyond this.

## Do not
- Argue the point or ask for proof of ownership beyond the domain check.
- Re-enable a blocked board without the board owner asking in writing.
