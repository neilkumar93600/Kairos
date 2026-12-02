-- applier_job_company (T-007.6 appsec rework M1): the cloud applier checks the takedown blocklist (ops_flags block_board /
-- block_domain, lib/flags.ts) against the job's own company row, not a token re-parsed from the apply URL. It has no
-- SELECT on companies, so this reads the three fields it needs, for the same rows applier_job serves: a pending cloud
-- send. No user data. ops/provision-roles.sql grants EXECUTE to kairos_applier only.
CREATE FUNCTION applier_job_company(p_application_id uuid)
RETURNS TABLE (ats text, board_token text, domains text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.ats::text, c.board_token, c.domains
    FROM applications a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
   WHERE a.id = p_application_id AND a.channel = 'cloud' AND a.status IN ('approved', 'submitting');
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION applier_job_company(uuid) FROM PUBLIC;--> statement-breakpoint
-- Default privileges grant new functions to the api and worker until provision-roles.sql runs again; take it back now.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kairos_api') THEN REVOKE ALL ON FUNCTION applier_job_company(uuid) FROM kairos_api; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kairos_worker') THEN REVOKE ALL ON FUNCTION applier_job_company(uuid) FROM kairos_worker; END IF;
END $$;
