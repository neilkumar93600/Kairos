-- user_job_ranks (T-017.2): one row per user, every open job they could want ranked best-first on confirmed evidence
-- (services/ranking.ts). Derived data, rewritten whole by the worker's rank job; the api only reads it (browse, T-017.2.4).
-- ops/provision-roles.sql grants api SELECT and worker SELECT, INSERT, UPDATE, DELETE.
CREATE TABLE "user_job_ranks" (
	"user_id" text PRIMARY KEY NOT NULL,
	"job_ids" uuid[] NOT NULL,
	"f1" smallint[] NOT NULL,
	"covered" smallint[] NOT NULL,
	"total" smallint[] NOT NULL,
	"passing" integer NOT NULL,
	"facts_count" smallint NOT NULL,
	"ranked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_job_ranks_arrays_ck" CHECK (cardinality(job_ids) <= 1000 AND cardinality(f1) = cardinality(job_ids) AND cardinality(covered) = cardinality(job_ids) AND cardinality(total) = cardinality(job_ids)),
	CONSTRAINT "user_job_ranks_counts_ck" CHECK (passing >= cardinality(job_ids) AND facts_count >= 0)
);
--> statement-breakpoint
ALTER TABLE "user_job_ranks" ADD CONSTRAINT "user_job_ranks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Default privileges give the api and worker full CRUD until provision-roles.sql runs again; the api only reads.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kairos_api') THEN REVOKE INSERT, UPDATE, DELETE ON user_job_ranks FROM kairos_api; END IF;
END $$;
