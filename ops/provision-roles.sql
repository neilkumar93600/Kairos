-- Database roles and grants (02-database 4.1, 4.2), run by the owner as the Railway Postgres superuser, never by a
-- migration or a service. Re-runnable: every statement is idempotent, each run resets every runtime role to no
-- privileges and grants the matrix below again, and a role's password changes only when its variable is passed.
--
--   psql "$DATABASE_PUBLIC_URL" -v ON_ERROR_STOP=1 \
--     -v migrator_password="$(openssl rand -hex 24)" -v api_password="$(openssl rand -hex 24)" ... \
--     -f ops/provision-roles.sql
--
-- Variables (each optional): migrator_password, api_password, worker_password, applier_password, readonly_password,
-- metrics_password, backup_password. owner-actions/WP-12.md is the cutover runbook; WP-04.md set up kairos_applier.
-- Run it after migrations, and again after a migration that adds a table: it names tables the migrations create.
-- ponytail: grants live here, not in the creating migration as 02-database 4.1 plans, because development and test
-- databases have no roles. Move them into migrations once every test database is provisioned first (14.1 step 5).

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['kairos_migrator', 'kairos_api', 'kairos_worker', 'kairos_applier', 'kairos_readonly', 'kairos_metrics', 'kairos_backup'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I', r);
    END IF;
    EXECUTE format('ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
  END LOOP;
END $$;

\if :{?migrator_password}
ALTER ROLE kairos_migrator PASSWORD :'migrator_password';
\endif
\if :{?api_password}
ALTER ROLE kairos_api PASSWORD :'api_password';
\endif
\if :{?worker_password}
ALTER ROLE kairos_worker PASSWORD :'worker_password';
\endif
\if :{?applier_password}
ALTER ROLE kairos_applier PASSWORD :'applier_password';
\endif
\if :{?readonly_password}
ALTER ROLE kairos_readonly PASSWORD :'readonly_password';
\endif
\if :{?metrics_password}
ALTER ROLE kairos_metrics PASSWORD :'metrics_password';
\endif
\if :{?backup_password}
ALTER ROLE kairos_backup PASSWORD :'backup_password';
\endif

-- Per-role timeouts (4.1). The migrator has none: the runner sets lock_timeout itself and the deploy has its own budget.
ALTER ROLE kairos_readonly CONNECTION LIMIT 3;
ALTER ROLE kairos_metrics CONNECTION LIMIT 3;
ALTER ROLE kairos_api SET statement_timeout = '10s';
ALTER ROLE kairos_worker SET statement_timeout = '120s';
ALTER ROLE kairos_applier SET statement_timeout = '5s';
ALTER ROLE kairos_readonly SET statement_timeout = '60s';
ALTER ROLE kairos_metrics SET statement_timeout = '10s';
ALTER ROLE kairos_backup SET statement_timeout = 0;
ALTER ROLE kairos_api SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE kairos_worker SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE kairos_applier SET idle_in_transaction_session_timeout = '30s';
-- A runtime statement fails after 5 s behind a lock (a migration's DDL) instead of queueing (06-infrastructure 1.7).
ALTER ROLE kairos_api SET lock_timeout = '5s';
ALTER ROLE kairos_worker SET lock_timeout = '5s';
ALTER ROLE kairos_applier SET lock_timeout = '5s';
ALTER ROLE kairos_readonly SET default_transaction_read_only = on;
ALTER ROLE kairos_metrics SET default_transaction_read_only = on;
GRANT pg_read_all_data TO kairos_backup;

-- kairos_migrator owns the database and every object in it, so migrations run as it and never as the superuser.
-- Each llm_calls partition is its own table (the definer functions drop them as their owner). A sequence owned by a
-- column (llm_calls_id_seq, serials) moves with its table; extension members stay with their extension.
DO $$
DECLARE o record;
BEGIN
  EXECUTE format('ALTER DATABASE %I OWNER TO kairos_migrator', current_database());
  ALTER SCHEMA public OWNER TO kairos_migrator;
  FOR o IN
    SELECT c.oid::regclass AS name, c.relkind FROM pg_class c
     WHERE c.relnamespace IN ('public'::regnamespace, to_regnamespace('drizzle'))
       AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
       AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
                          AND (d.deptype = 'e' OR (c.relkind = 'S' AND d.deptype IN ('a', 'i'))))
  LOOP
    EXECUTE format(CASE o.relkind WHEN 'S' THEN 'ALTER SEQUENCE %s OWNER TO kairos_migrator'
                                  WHEN 'v' THEN 'ALTER VIEW %s OWNER TO kairos_migrator'
                                  WHEN 'm' THEN 'ALTER MATERIALIZED VIEW %s OWNER TO kairos_migrator'
                                  ELSE 'ALTER TABLE %s OWNER TO kairos_migrator' END, o.name);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure AS name FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e') LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO kairos_migrator', o.name);
  END LOOP;
  FOR o IN SELECT t.oid::regtype AS name FROM pg_type t
            WHERE t.typnamespace = 'public'::regnamespace AND t.typtype IN ('e', 'd')
              AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e') LOOP
    EXECUTE format('ALTER TYPE %s OWNER TO kairos_migrator', o.name);
  END LOOP;
  IF to_regnamespace('drizzle') IS NOT NULL THEN
    ALTER SCHEMA drizzle OWNER TO kairos_migrator;
  END IF;
END $$;

-- Tables the migrator creates from now on: rows for the api and worker, narrowed below; functions run by them only
-- (a validator a CHECK calls is granted to PUBLIC by its migration). Functions already here keep PUBLIC's EXECUTE:
-- they run with the caller's table privileges, except the three definer functions handled below.
ALTER DEFAULT PRIVILEGES FOR ROLE kairos_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kairos_api, kairos_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE kairos_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO kairos_api, kairos_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE kairos_migrator REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE kairos_migrator IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO kairos_api, kairos_worker;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO kairos_api, kairos_worker, kairos_applier, kairos_readonly, kairos_metrics;

-- Reset: revoking a table's privileges also revokes its column privileges.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM kairos_api, kairos_worker, kairos_applier, kairos_readonly, kairos_metrics;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM kairos_api, kairos_worker, kairos_applier, kairos_readonly, kairos_metrics;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM kairos_applier, kairos_readonly, kairos_metrics;

-- The three SECURITY DEFINER partition functions of 0002 run as their owner: any login could create or drop
-- llm_calls partitions. Only the worker's maintenance schedule calls them.
REVOKE EXECUTE ON FUNCTION llm_calls_ensure_partitions(int), llm_calls_partition_rolled_up(text), llm_calls_drop_old_partitions(int) FROM PUBLIC, kairos_api;
GRANT EXECUTE ON FUNCTION llm_calls_ensure_partitions(int), llm_calls_partition_rolled_up(text), llm_calls_drop_old_partitions(int) TO kairos_worker;

-- The privilege matrix of 02-database 4.2 for the tables that exist (asserted by test T-12, roles.int.test.ts).
-- credit_ledger: no runtime role may UPDATE or DELETE it (INV-13); its trigger blocks the owner too (migration 0005).
-- inbound_emails: the internet-facing api cannot rewrite the evidence that feeds billing pauses (messaging-40).
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", session, account, verification, auth_rate_limit, resume_profiles, facts,
  saved_answers, resumes, resume_revisions, applications, rate_limits TO kairos_api;
GRANT SELECT, INSERT, UPDATE ON profiles, companies, jobs, matches, subscriptions, stripe_events, user_daily_usage, ai_usage TO kairos_api;
GRANT SELECT, INSERT ON credit_ledger, inbound_emails, contact_messages TO kairos_api;
GRANT SELECT ON llm_cost_daily TO kairos_api;
GRANT INSERT ON llm_calls TO kairos_api;
GRANT SELECT (id) ON llm_calls TO kairos_api;
GRANT USAGE ON SEQUENCE llm_calls_id_seq TO kairos_api;

GRANT SELECT, DELETE ON "user", session, verification, ai_usage TO kairos_worker;
GRANT SELECT ON account TO kairos_worker;
GRANT SELECT, UPDATE ON resume_profiles TO kairos_worker;
GRANT SELECT, INSERT, UPDATE ON profiles, saved_answers, resumes, resume_revisions, subscriptions, llm_cost_daily TO kairos_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON facts, companies, jobs, matches, applications, stripe_events, inbound_emails,
  contact_messages, user_daily_usage TO kairos_worker;
GRANT SELECT, INSERT ON credit_ledger, llm_calls TO kairos_worker;
GRANT UPDATE (user_hash) ON llm_calls TO kairos_worker;
GRANT USAGE ON SEQUENCE llm_calls_id_seq TO kairos_worker;

-- kairos_applier: the cloud applier (CISO mustFix 1(4), WP-04; WP-29 replaced the interim table grants). It reaches
-- applications, jobs and submission_attempts only through the definer functions of migration 0027 (_db/applications.md
-- 5.7): read a pending send's URL and owner, claim it, read the content of the attempt it holds, move the phase and record
-- the result. It never writes a status after the claim and never writes the ledger: settlement does, in the worker.
-- It keeps the owner's effective plan (planFor reads these three columns, and the flags below) for the claim precheck.
-- Nothing else: no user, session, account, profiles, facts, resumes, inbound_emails or llm_* table, no credit_ledger,
-- no DELETE anywhere.
GRANT SELECT (user_id, plan, status, past_due_since) ON subscriptions TO kairos_applier;
REVOKE EXECUTE ON FUNCTION applier_job(uuid), claim_cloud_attempt(uuid, int, text), get_applier_payload(uuid, text), mark_browser_launched(uuid, text),
  mark_attempt_phase(uuid, text), record_attempt_result(uuid, text, text, jsonb), applier_needs_render(uuid, text), applier_job_company(uuid)
  FROM PUBLIC, kairos_api, kairos_worker;
GRANT EXECUTE ON FUNCTION applier_job(uuid), claim_cloud_attempt(uuid, int, text), get_applier_payload(uuid, text), mark_browser_launched(uuid, text),
  mark_attempt_phase(uuid, text), record_attempt_result(uuid, text, text, jsonb), applier_needs_render(uuid, text), applier_job_company(uuid)
  TO kairos_applier;

-- kairos_readonly (analytics and support, 06 H3): no message bodies, answers, tokens or free text; column lists are
-- filtered by what exists, so the script runs before and after the columns later migrations add.
GRANT SELECT ON companies, jobs, matches, credit_ledger, llm_cost_daily, user_daily_usage TO kairos_readonly;
DO $$
DECLARE g record;
BEGIN
  FOR g IN
    SELECT c.table_name, c.column_name FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND (
           (c.table_name = 'profiles' AND c.column_name IN ('user_id', 'onboarding_step', 'timezone', 'applications_paused_at', 'forwarding_state', 'created_at'))
        OR (c.table_name = 'resume_profiles' AND c.column_name IN ('id', 'user_id', 'name', 'is_default', 'source_kind', 'parse_status', 'created_at'))
        OR (c.table_name = 'subscriptions' AND c.column_name IN ('user_id', 'plan', 'interval', 'status', 'current_period_end', 'cancel_at_period_end', 'collection_paused', 'created_at'))
        -- A new applications column holding the user's content (resume text, answers, verdict details) joins this list.
        OR (c.table_name = 'applications' AND c.column_name NOT IN ('resume_lines', 'answers', 'cover_letter', 'receipt', 'questions',
                                                                    'resume_line_entries', 'failure_reason', 'lease_session_id',
                                                                    'resume_snapshot', 'verification')))
  LOOP
    EXECUTE format('GRANT SELECT (%I) ON %I TO kairos_readonly', g.column_name, g.table_name);
  END LOOP;
END $$;

-- kairos_metrics (Grafana): aggregates only, never a user id or free text. metrics_minute joins it below (WP-27).
GRANT SELECT ON llm_cost_daily TO kairos_metrics;

-- WP-17: resume imports, employments and the revision writer. The parse job (worker) writes imports, employments and
-- facts; snapshot_resume() (SECURITY DEFINER, owned by kairos_migrator) is the only writer of resume_revisions, so the
-- runtime roles keep SELECT there and lose INSERT, UPDATE and DELETE.
GRANT SELECT, INSERT, UPDATE, DELETE ON resume_imports, employments TO kairos_api;
-- 02-database 7.7: the worker claims, parses and backfills imports (S/I/U, no DELETE); it deletes unconfirmed imported roles.
GRANT SELECT, INSERT, UPDATE ON resume_imports TO kairos_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON employments TO kairos_worker;
REVOKE INSERT, UPDATE, DELETE ON resume_revisions FROM kairos_api, kairos_worker;
GRANT EXECUTE ON FUNCTION snapshot_resume(uuid, text, text, text, text) TO kairos_api, kairos_worker;
-- Operator flags, audit and metrics (WP-27, 0009). ops_audit is insert-only for every runtime role (and a trigger blocks
-- the owner). Nothing writes feature_flags yet, so it is read-only. The applier reads the flags and writes no table of
-- its own metrics: it counts into Redis and the worker folds the counts into metrics_minute (jobs/alerts.ts), so the
-- internet-facing process cannot overwrite invariant_violations or an slo counter.
-- Deviation from the 02-database 4.2 matrix: the api holds SELECT, INSERT, UPDATE on metrics_minute for its own request
-- counters (lib/metrics.ts); it still cannot delete, and only the worker prunes.
GRANT SELECT, INSERT, UPDATE ON ops_flags TO kairos_api, kairos_worker;
GRANT SELECT ON feature_flags TO kairos_api, kairos_worker, kairos_applier;
GRANT SELECT, INSERT ON ops_audit TO kairos_api, kairos_worker;
-- Erasure (WP-25) pseudonymises the actor column only, as a worker step after the user row is deleted; the trigger allows
-- nothing else and only rows whose actor is no longer a user. The api holds no UPDATE here.
GRANT UPDATE (actor) ON ops_audit TO kairos_worker;
GRANT SELECT, INSERT, UPDATE ON metrics_minute TO kairos_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON metrics_minute TO kairos_worker;
GRANT SELECT ON ops_flags TO kairos_applier;
GRANT SELECT ON metrics_minute TO kairos_metrics;
-- WP-23: the review queue of unreadable pasted links (02-database 4.2: api S/I/U, worker S/D for retention).
GRANT SELECT, INSERT, UPDATE ON board_requests TO kairos_api;
GRANT SELECT, DELETE ON board_requests TO kairos_worker;
-- WP-42: the lifecycle tables (_db/applications.md 2.3, 02-database 7.7). No runtime role updates or deletes
-- application_events (its trigger stops the owner too) or deletes submission_attempts. The worker holds INSERT and
-- UPDATE of the link and stage columns on tracker_items, not 7.7's SELECT: recordEvent creates or links an
-- application's item when a worker records its first event, and WP-21's projector moves stages. Never the user's notes,
-- salary text or saved posting. The applier gets nothing here; the attempt functions of 0027 give it its rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracker_items TO kairos_api;
GRANT INSERT ON tracker_items TO kairos_worker;
-- WP-21, rule 12: the role that runs agents cannot read notes, salary_text or job_snapshot at all. recordEvent's conflict target, the
-- retention check on job_id and the projector read these columns; the projector writes the floor beside the stage.
GRANT SELECT (id, user_id, job_id, application_id, stage, stage_set_by, closed_reason, user_moved_at, created_at, updated_at) ON tracker_items TO kairos_worker;
GRANT UPDATE (application_id, stage, stage_set_by, closed_reason, user_moved_at, updated_at) ON tracker_items TO kairos_worker;
GRANT SELECT, INSERT, UPDATE ON tracker_projector_state TO kairos_worker;
-- WP-21: contacts and interviews are the api's. The worker holds what erasure's zero-row check reads (jobs/erasure.ts), nothing else; readonly nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON contacts, contact_jobs, interviews, interview_contacts TO kairos_api;
GRANT SELECT (id, user_id) ON contacts, interviews TO kairos_worker;
GRANT SELECT, INSERT ON application_events TO kairos_api, kairos_worker;
GRANT SELECT, INSERT, UPDATE ON submission_attempts TO kairos_api, kairos_worker;
GRANT SELECT ON application_events TO kairos_readonly;
GRANT SELECT (id, application_id, user_id, attempt_no, channel, ats, approved_by, phase, state, failure_code, lease_conflict,
  duplicate_reports, late_confirmation, worker_identity, browser_launched_at, submit_seen_at, heartbeat_at, started_at,
  finished_at, settled_at) ON submission_attempts TO kairos_readonly;

-- Outbound mail and signed links (WP-44, 02-database 4.2). The api reads and marks notifications read, verifies and
-- consumes signed links and records Postmark's bounce and complaint events; the worker claims and sends mail, mints
-- links, writes notifications and runs the retention deletes. The api can change only read_at on a notification.
-- The api sends no notify mail (the worker does), so it has no email_sends grant; on action_tokens it can mint a link
-- and mark one used, nothing else.
GRANT SELECT, INSERT ON action_tokens TO kairos_api;
GRANT UPDATE (used_at) ON action_tokens TO kairos_api;
GRANT SELECT, INSERT ON notifications TO kairos_api;
GRANT UPDATE (read_at) ON notifications TO kairos_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON email_suppressions TO kairos_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON email_sends, notifications, action_tokens TO kairos_worker;
GRANT SELECT, INSERT ON email_suppressions TO kairos_worker;
-- Inbound mail v2 (WP-24, _db/messaging.md 7). The api stores a Gmail forwarding code at ingest and marks it acknowledged
-- (POST /api/forwarding/confirm); the worker reads it to send the forwarding_code email and deletes it when the first
-- real mail arrives or it expires. No runtime role but these two, and the readonly role sees nothing of it.
GRANT SELECT, INSERT, UPDATE ON forwarding_verifications TO kairos_api;
GRANT SELECT, DELETE ON forwarding_verifications TO kairos_worker;
-- Offer pause (WP-33, 02-database 4.2). Only the worker creates a candidate (classify-email, the rule path) and applies it;
-- the api reads one and cancels it (the undo link, POST /api/billing/offer-pause/resume). The api never inserts one, so a
-- request can never start a pause.
GRANT SELECT, UPDATE ON offer_pause_candidates TO kairos_api;
GRANT SELECT, INSERT, UPDATE ON offer_pause_candidates TO kairos_worker;
GRANT SELECT ON offer_pause_candidates TO kairos_readonly;
-- The user's undo of a mail-set stage (POST /api/applications/:id/stage/clear) detaches the replies that set it: these two
-- columns only, so the api still cannot rewrite what a mail said, its tag or when it arrived.
GRANT UPDATE (application_id, linked_by) ON inbound_emails TO kairos_api;

-- Privacy (WP-25, migration 0015). The api runs the erasure transaction of Settings > Delete account
-- (services/erasure.ts): it writes the task, the ledger archive and the erased-address hash, deletes the user's contact
-- messages and the user row; it reads erased_emails and writes consent at sign-up. The worker finishes each task
-- (jobs/erasure.ts), archives the ledger of unverified accounts it purges, and runs the operator scripts. Neither
-- may rewrite or delete the archive or the erased-address list; kairos_readonly reads none of the four tables.
GRANT SELECT, INSERT, UPDATE ON deletion_tasks, consent_records TO kairos_api, kairos_worker;
GRANT SELECT, INSERT ON credit_ledger_archive, erased_emails TO kairos_api, kairos_worker;
-- A deviation from 02-database 4.2 (the api never deletes contact rows): only the erasure transaction holds the account's
-- address, so it deletes that address's messages by contact_messages.email_hash, and by the address for older rows. No
-- other api path deletes them.
GRANT DELETE ON contact_messages TO kairos_api;
-- The erasure worker pseudonymises an erased admin's id in feature_flags.updated_by too (WP-25); nothing else changes.
GRANT UPDATE (updated_by) ON feature_flags TO kairos_worker;

-- Unsubscribe, digests and reminders (WP-35, migration 0023). The api serves the saved-search routes and the signed
-- unsubscribe link, so it reads and writes saved_searches (the person's own rows, by the route's WHERE) and keeps
-- mail_opt_outs, the objection to optional mail by address hash, which outlives the account on purpose (the api writes
-- and deletes it; the worker only reads it, in bootstrapUser). The worker claims searches for the digest tick (SELECT
-- and UPDATE) and inserts the default "My matches" when its bootstrap-users reconciler creates a profile (INSERT); it
-- never deletes one. Reminders are the worker's alone: it creates them, cancels or marks them as the digest decides,
-- and deletes the finished ones after 90 days. The api has no grant on reminders (the cascades from "user" and
-- applications need none); kairos_readonly sees none of the three tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON saved_searches TO kairos_api;
GRANT SELECT, INSERT, UPDATE ON saved_searches TO kairos_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON reminders TO kairos_worker;
GRANT SELECT, INSERT, DELETE ON mail_opt_outs TO kairos_api;
GRANT SELECT ON mail_opt_outs TO kairos_worker;
-- A time-zone change (api, PUT /api/profile/contact) fires profiles_timezone_digest, which updates saved_searches as the
-- caller; saved_searches_guard locks the owner's profiles row, which both roles may update.

-- WP-26 (migration 0019, 02-database 4.2): the verified_claims memo holds hashes and verdicts, no text and no user id.
-- Both processes run the verifier (the routes on the api, prepare's tailor job on the worker) and read and write it;
-- only the worker's retention job deletes expired rows. kairos_readonly and kairos_metrics read nothing here.
GRANT SELECT, INSERT, UPDATE ON verified_claims TO kairos_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON verified_claims TO kairos_worker;

-- Newsletter sign-ups (WP-50, migration 0018). The api takes a sign-up (insert or the upsert's update), confirms and
-- unsubscribes by token hash, and deletes an erased account's rows in the erasure transaction. The worker sets the token
-- hashes when it renders the confirm email and runs the 30-day retention delete; it never inserts a sign-up.
-- kairos_readonly gets nothing: the table is addresses.
GRANT SELECT, INSERT, UPDATE, DELETE ON newsletter_subscribers TO kairos_api;
GRANT SELECT, UPDATE, DELETE ON newsletter_subscribers TO kairos_worker;

-- The durable seam (WP-22, migration 0026). The api writes a row in the approval's transaction and resumes dead rows from
-- /api/admin/outbox, so it reads and updates too. The worker drains and sweeps (S, U), runs the retention delete and, since
-- WP-32, reopens a stored Stripe event's row (I, as retention may have taken it). The applier has no grant at all: the
-- sweep reads completion from BullMQ, so the process that opens hostile pages cannot touch a row. Nobody else reads it.
GRANT SELECT, INSERT, UPDATE ON outbox TO kairos_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON outbox TO kairos_worker;

-- The credit balance cache (WP-32, migration 0028; _db/billing.md 2.3). Only its definer triggers write it. UPDATE (updated_at)
-- is what SELECT ... FOR UPDATE asks for: lockCreditBalance runs in the api and the worker. kairos_readonly reads it, as it
-- reads the ledger. ensure_credit_balance creates the row a lock needs; REVOKE ALL above took it from the applier's side.
GRANT SELECT ON credit_balances TO kairos_api, kairos_worker, kairos_readonly;
GRANT UPDATE (updated_at) ON credit_balances TO kairos_api, kairos_worker;
GRANT EXECUTE ON FUNCTION ensure_credit_balance(text) TO kairos_api, kairos_worker;

-- Ranked jobs per user (T-017.2, migration 0035): derived from jobs, preferences and confirmed facts, rewritten whole by the
-- worker's rank job (services/ranking.ts). The api only reads it for browse; the erasure cascade from "user" needs no grant.
-- kairos_readonly and kairos_metrics read nothing here.
GRANT SELECT ON user_job_ranks TO kairos_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_job_ranks TO kairos_worker;
