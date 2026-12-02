import type { WorkAuthorization } from "@auto-career/shared";

/** The four WORK_AUTHORIZATIONS in plain words (copy O3.opt.*), shared by onboarding and Preferences. */
export const AUTH_LABEL: Record<WorkAuthorization, string> = {
  citizen_or_pr: "Citizen or permanent resident",
  needs_sponsorship_now: "Need visa sponsorship now",
  needs_sponsorship_later: "Will need sponsorship later",
  opt_stem_opt: "On OPT or STEM OPT",
};
