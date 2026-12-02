"use client";

import { useEffect, useMemo } from "react";
import { SENIORITY_LEVELS } from "@auto-career/shared";
import { usePollImport } from "@/hooks/use-onboarding";
import { ApiError } from "@/lib/api";
import { prefillRoles, ROLE_LIMITS, titlesFrom } from "@/lib/onboarding/flow";
import { cn } from "@/lib/utils";
import { ChipsInput } from "@/components/shared/chips-input";
import { useWizard, type StepProps } from "../wizard";

// ponytail: a static list of common titles; swap for a server list when one exists.
export const TITLES = [
  "Software Engineer",
  "Frontend Developer",
  "Backend Developer",
  "Full Stack Developer",
  "Data Analyst",
  "Data Scientist",
  "Product Manager",
  "Product Designer",
  "Project Manager",
  "Marketing Manager",
  "Sales Executive",
  "Customer Support Specialist",
] as const;

/**
 * O4: target roles and seniority, both required. Once the import is parsed its job titles fill the roles only while the
 * field is untouched and empty (prefillRoles); no model call. No seniority is preselected: DEFAULT_PREFERENCES.seniority
 * is a save default, never a UI one.
 */
export function TargetStep({ onReady }: StepProps) {
  const { state, setRoles, setSeniority } = useWizard();
  const poll = usePollImport(state.importId);
  const gone = poll.error instanceof ApiError && poll.error.status === 404;
  const parse = state.importId && !gone ? (poll.data?.parseStatus ?? "pending") : null;
  const employments = parse === "parsed" ? poll.data?.employments : undefined;
  const titles = useMemo(() => (employments ? titlesFrom(employments) : []), [employments]);
  const { targetRoles, rolesTouched, seniority } = state;

  useEffect(() => {
    const next = prefillRoles(targetRoles, rolesTouched, titles);
    if (titles.length && next !== targetRoles) setRoles(next, false);
  }, [titles, targetRoles, rolesTouched, setRoles]);

  useEffect(() => {
    onReady(targetRoles.length > 0 && seniority.length > 0);
  }, [targetRoles, seniority, onReady]);

  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Which jobs do you want?
      </h1>
      <p className="ob-sub">Kairos matches jobs to these titles.</p>
      {parse === "pending" || parse === "parsing" ? (
        <p className="ob-help" role="status">
          Still reading your resume. You can type now; suggestions will appear.
        </p>
      ) : parse === "failed" ? (
        <p className="ob-help" role="status">
          We could not read your resume. Type the titles you want.
        </p>
      ) : null}
      <ChipsInput
        id="ob-roles"
        label="Job titles"
        placeholder="Type a title and press Enter"
        autoComplete="organization-title"
        values={targetRoles}
        onChange={(v) => setRoles(v)}
        {...ROLE_LIMITS}
        options={[...new Set([...titles, ...TITLES])]}
        help="Add up to 5. A job title must contain every word of one of them."
      />
      <div className="ob-field" role="group" aria-labelledby="ob-level-label" aria-describedby="ob-level-help">
        <p id="ob-level-label" className="ob-label">
          Levels you would take
        </p>
        <div className="ob-chips">
          {SENIORITY_LEVELS.map((s) => {
            const on = seniority.includes(s);
            return (
              <button
                key={s}
                type="button"
                className={cn("ob-chip", on && "ob-chip--on")}
                aria-pressed={on}
                onClick={() => setSeniority(SENIORITY_LEVELS.filter((x) => (x === s ? !on : seniority.includes(x))))}
              >
                {s[0].toUpperCase() + s.slice(1)}
              </button>
            );
          })}
        </div>
        <p id="ob-level-help" className="ob-help">
          Pick every level you would take. Only intern or entry drops senior and lead titles.
        </p>
      </div>
    </>
  );
}
