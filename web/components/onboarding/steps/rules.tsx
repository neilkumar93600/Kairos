"use client";

import { useEffect, useState } from "react";
import { DEFAULT_PREFERENCES, preferencesSchema, type Preferences } from "@auto-career/shared";
import { Field, Input } from "@/components/shared/field";
import { useMe } from "@/hooks/use-me";
import { useProfile, useProfileActions } from "@/hooks/use-profile";
import { mergeRoles } from "@/lib/onboarding/flow";
import { StepError, useWizard, type StepProps } from "../wizard";

/** preferencesSchema.fitThreshold's bounds; a test holds them to the schema. */
export const FIT_RANGE = { min: 50, max: 95 } as const;

/** An O2 to O4 answer lost before this step (a cleared session): which screen to go back to. */
const MISSING: Partial<Record<keyof Preferences, string>> = {
  roles: "Go back to Which jobs do you want? and add a job title.",
  seniority: "Go back to Which jobs do you want? and pick a level.",
  locations: "Go back to Where are you based? and check your places.",
  remoteOk: "Go back to Where are you based? and say whether remote jobs are fine.",
  workAuthorization: "Go back to Where can you work? and pick one.",
};
const SALARY_BAD = "Enter a whole number from 0 to 1,000,000, or leave it empty.";

/**
 * O5: the user's O2 to O4 answers (wizard state) plus a salary floor and the fit bar, saved as the preferences on
 * Continue. Excluded lists and the per-company cap are not asked here: they stay as saved, else the defaults. Nothing
 * here turns on Autopilot (INV-3). A refused save throws, so the wizard sends no step "rules" (AC-O5-3).
 */
export function RulesStep({ onReady }: StepProps) {
  const { state, onNext } = useWizard();
  const { savePreferences } = useProfileActions();
  const autopilotCap = useMe().data?.plan.autopilotDailySendCap ?? 0;
  // Loaded before any step renders (wizard.tsx). Read once: the refetch after the save must not reset what is on screen.
  const saved = useProfile().data?.preferences;
  const [start] = useState(() => ({ ...DEFAULT_PREFERENCES, ...saved }));
  const [salary, setSalary] = useState(start.salaryFloorUsd == null ? "" : String(start.salaryFloorUsd));
  const [fit, setFit] = useState(start.fitThreshold);
  const [salaryError, setSalaryError] = useState<string | undefined>();
  const [focusSalary, setFocusSalary] = useState(0);

  useEffect(() => {
    onReady(true);
  }, [onReady]);

  // The stage is inert until the refused Continue settles, so focus waits a frame.
  useEffect(() => {
    if (!focusSalary) return;
    const frame = requestAnimationFrame(() => document.getElementById("ob-salary")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusSalary]);

  // Re-registered every render so Continue sends what is on screen.
  useEffect(() => {
    onNext(async () => {
      const amount = salary.replace(/[\s,]/g, "");
      const parsed = preferencesSchema.safeParse({
        ...start,
        roles: mergeRoles(state.targetRoles, start.roles ?? []),
        locations: state.locations,
        remoteOk: state.remoteOk,
        workAuthorization: state.workAuthorization,
        seniority: state.seniority,
        salaryFloorUsd: amount ? Number(amount) : null,
        fitThreshold: fit,
      } satisfies Record<keyof Preferences, unknown>);
      if (!parsed.success) {
        const keys = parsed.error.issues.map((i) => String(i.path[0]) as keyof Preferences);
        if (keys.includes("salaryFloorUsd")) {
          setSalaryError(SALARY_BAD);
          setFocusSalary((n) => n + 1);
          throw new StepError("Fix the rules marked above.");
        }
        const lost = keys.map((k) => MISSING[k]).find(Boolean);
        // ponytail: a saved rule this step does not show (excluded lists, cap) can only be fixed in Preferences.
        throw new StepError(lost ?? "One of your saved rules is not valid. Fix it in Preferences.");
      }
      await savePreferences.mutateAsync(parsed.data);
    });
    return () => onNext(null);
  });

  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Your rules
      </h1>
      <p className="ob-sub">You approve every application before it is sent.</p>
      {autopilotCap > 0 ? <p className="ob-help -mt-2 mb-6">Autopilot is off. You can turn it on later, within a daily limit of {autopilotCap}.</p> : null}
      <div className="ob-field">
        <Field label="Lowest yearly pay (USD)" htmlFor="ob-salary" hint="Drops jobs whose posted pay tops out below this. Jobs with no salary listed still pass." error={salaryError}>
          <Input
            id="ob-salary"
            className="sm:max-w-60"
            inputMode="numeric"
            autoComplete="off"
            placeholder="No floor"
            value={salary}
            onChange={(e) => {
              setSalary(e.target.value);
              setSalaryError(undefined);
            }}
          />
        </Field>
      </div>
      <div className="ob-field">
        <label htmlFor="ob-fit" className="ob-label">
          How close a job must fit: <span className="tabular-nums">{fit}</span>
        </label>
        <input
          id="ob-fit"
          type="range"
          min={FIT_RANGE.min}
          max={FIT_RANGE.max}
          step={1}
          value={fit}
          onChange={(e) => setFit(Number(e.target.value))}
          aria-describedby="ob-fit-help ob-fit-why"
          className="ob-range"
        />
        <p id="ob-fit-help" className="ob-help">
          Lower means more matches; higher means closer fits. It starts at {DEFAULT_PREFERENCES.fitThreshold}.
        </p>
        <p id="ob-fit-why" className="ob-help">
          A job under this bar is skipped before any model reads it, so it never reaches you.
        </p>
      </div>
    </>
  );
}
