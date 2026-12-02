"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Check } from "@phosphor-icons/react";
import { preferencesSchema, SENIORITY_LEVELS, WORK_AUTHORIZATIONS, type Preferences } from "@auto-career/shared";
import { useProfileActions } from "@/hooks/use-profile";
import { AUTH_LABEL } from "@/lib/work-authorization";
import { Button } from "../../shared/button";
import { ChipsInput } from "../../shared/chips-input";
import { ErrorNote } from "../../shared/error-note";
import { Input, Select } from "../../shared/field";
import { Panel } from "../../shared/panel";
import { StatusWord } from "../../shared/status";
import { EMPTY_PREFERENCES, isDirty, PREF_LIMITS, toDraft, type Draft } from "./draft";

/** Control id per schema key (focus goes to the first invalid one) and the message a person reads; zod's own are for developers. */
const FIELD: Record<keyof Preferences, { id: string; error: string }> = {
  roles: { id: "roles", error: "Add 1 to 10 roles, each 2 to 80 characters." },
  seniority: { id: `seniority-${SENIORITY_LEVELS[0]}`, error: "Pick at least one level." },
  locations: { id: "locations", error: "Up to 20 places, each 2 to 80 characters." },
  remoteOk: { id: "remoteOk", error: "Choose whether remote roles are fine." },
  workAuthorization: { id: "workAuthorization", error: "Pick the option closest to your status." },
  salaryFloorUsd: { id: "salaryFloorUsd", error: "Enter a whole number from 0 to 1,000,000, or leave it empty." },
  excludedCompanies: { id: "excludedCompanies", error: "Up to 200 names, each up to 120 characters." },
  excludedKeywords: { id: "excludedKeywords", error: "Up to 100 keywords, each up to 60 characters." },
  fitThreshold: { id: "fitThreshold", error: "Pick a bar from 50 to 95." },
  maxApplicationsPerCompanyPer30Days: { id: "cap-1", error: "Pick a number from 1 to 5." },
};

/** One rule per row: what it is and what it does on the left, the control on the right (stacked in the two-column layout). Shared with the skeleton. */
export const RULE_ROW = "grid gap-3 border-t border-line px-6 py-5 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-8 xl:grid-cols-1 xl:gap-3";

const PILL =
  "inline-flex h-11 cursor-pointer select-none items-center gap-2 rounded-pill border border-rule bg-surface px-4 text-[15px] text-ink transition-colors duration-300 ease-out hover:bg-sunk active:bg-sunk aria-pressed:border-ink aria-pressed:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink";

/** An option pill: one button, pressed or not, with a tick when on (no checkbox inside). */
function OptionPill({ id, on, onToggle, children }: { id: string; on: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button id={id} type="button" aria-pressed={on} onClick={onToggle} className={PILL}>
      <Check size={16} weight="bold" aria-hidden className={on ? "flex-none" : "hidden"} />
      {children}
    </button>
  );
}

function Rule({ id, label, help, error, group, children }: { id: string; label: string; help: string; error?: string; group?: boolean; children: ReactNode }) {
  const labelClass = "text-[15px] font-medium text-ink";
  return (
    <div className={RULE_ROW} role={group ? "group" : undefined} aria-labelledby={group ? `${id}-label` : undefined} aria-describedby={group ? `${id}-help` : undefined}>
      <div className="flex flex-col gap-1">
        {group ? (
          <p id={`${id}-label`} className={labelClass}>
            {label}
          </p>
        ) : (
          <label htmlFor={id} className={labelClass}>
            {label}
          </label>
        )}
        <p id={`${id}-help`} className="text-sm text-body">
          {help}
        </p>
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-2">
        {children}
        {error ? (
          <p role="alert" id={`${id}-error`} className="text-sm text-bad">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Bottom bar for a step or form: sticky so the main action stays in reach on long pages and on phones.
 * It sits on top of the phone tab bar (`--app-tabbar-h`, set by the dashboard layout, 0 from lg).
 */
export function ActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`sticky bottom-[var(--app-tabbar-h,0px)] z-10 flex flex-wrap items-center gap-3 glass-panel rounded-card px-4 py-3 ${className ?? ""}`}>
      {children}
    </div>
  );
}

/** The rules the fit gate enforces before any model call. */
export function PreferencesForm({ initial, onSaved, onBack }: { initial: Preferences | null; onSaved?: () => void; onBack?: () => void }) {
  const { savePreferences } = useProfileActions();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Draft>(() => toDraft(initial ?? EMPTY_PREFERENCES));
  const [v, setV] = useState<Draft>(saved);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setV((p) => ({ ...p, [key]: value }));

  const describe = (key: keyof Preferences, id = FIELD[key].id) => (errors[key] ? `${id}-help ${id}-error` : `${id}-help`);
  const invalid = (key: keyof Preferences) => (errors[key] ? true : undefined);
  const dirty = isDirty(v, saved);
  const errorCount = Object.keys(errors).length;

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = preferencesSchema.safeParse({ ...v, salaryFloorUsd: v.salaryFloorUsd.trim() ? Number(v.salaryFloorUsd) : null });
    if (!parsed.success) {
      const next: Record<string, string> = Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), FIELD[i.path[0] as keyof Preferences]?.error ?? i.message]),
      );
      setErrors(next);
      const first = (Object.keys(FIELD) as (keyof Preferences)[]).find((k) => next[k]);
      if (first) document.getElementById(FIELD[first].id)?.focus();
      return;
    }
    setErrors({});
    const sent = v;
    savePreferences.mutate(parsed.data, {
      onSuccess: () => {
        setSaved(sent);
        onSaved?.();
      },
    });
  }

  const chips = (key: "roles" | "locations" | "excludedCompanies" | "excludedKeywords", placeholder: string) => (
    <ChipsInput
      bare
      id={FIELD[key].id}
      label={key}
      placeholder={placeholder}
      values={v[key]}
      onChange={(list) => set(key, list)}
      {...PREF_LIMITS[key]}
      error={errors[key]}
    />
  );

  return (
    <form
      onSubmit={onSubmit}
      onChange={() => (savePreferences.isSuccess ? savePreferences.reset() : undefined)}
      className="flex max-w-4xl flex-col gap-6 xl:max-w-6xl"
      noValidate
    >
      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel flush title="Roles and level">
            <Rule id="roles" label="Roles" help="Type a role and press Enter, up to 10. A job title must contain every word of one role." error={errors.roles}>
              {chips("roles", "Software engineer")}
            </Rule>
            <Rule id="seniority" group label="Seniority" help="Pick every level you would take. Only intern or entry drops senior and lead titles." error={errors.seniority}>
              <div className="flex flex-wrap gap-2">
                {SENIORITY_LEVELS.map((s) => (
                  <OptionPill
                    key={s}
                    id={`seniority-${s}`}
                    on={v.seniority.includes(s)}
                    onToggle={() => set("seniority", SENIORITY_LEVELS.filter((x) => (x === s ? !v.seniority.includes(s) : v.seniority.includes(x))))}
                  >
                    <span className="capitalize">{s}</span>
                  </OptionPill>
                ))}
              </div>
            </Rule>
          </Panel>

          <Panel flush title="Location and visa">
            <Rule id="locations" label="Locations" help="Type a place and press Enter. A job must be in one of them; leave empty for anywhere." error={errors.locations}>
              {chips("locations", "Austin, TX")}
            </Rule>
            <Rule id="remote" group label="Remote" help="Remote jobs pass even when they are outside your locations.">
              <div className="flex">
                <OptionPill id="remoteOk" on={v.remoteOk} onToggle={() => set("remoteOk", !v.remoteOk)}>
                  Remote roles are fine
                </OptionPill>
              </div>
            </Rule>
            <Rule
              id="workAuthorization"
              label="Work authorization"
              help="If you need sponsorship or are on OPT, postings that say they will not sponsor are dropped."
              error={errors.workAuthorization}
            >
              <Select
                id="workAuthorization"
                name="workAuthorization"
                value={v.workAuthorization}
                onChange={(e) => set("workAuthorization", e.currentTarget.value as Draft["workAuthorization"])}
                aria-describedby={describe("workAuthorization")}
                aria-invalid={invalid("workAuthorization")}
                className="h-11"
              >
                {WORK_AUTHORIZATIONS.map((w) => (
                  <option key={w} value={w}>
                    {AUTH_LABEL[w]}
                  </option>
                ))}
              </Select>
            </Rule>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel flush title="Deal breakers">
            <Rule id="salaryFloorUsd" label="Salary floor (USD per year)" help="Drops jobs whose posted pay tops out below this. Jobs with no salary listed still pass." error={errors.salaryFloorUsd}>
              <Input
                id="salaryFloorUsd"
                name="salaryFloorUsd"
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={v.salaryFloorUsd}
                onChange={(e) => set("salaryFloorUsd", e.currentTarget.value)}
                placeholder="No floor"
                aria-describedby={describe("salaryFloorUsd")}
                aria-invalid={invalid("salaryFloorUsd")}
                className="sm:max-w-60"
              />
            </Rule>
            <Rule id="excludedCompanies" label="Exclude companies" help="Type a company name, exact, and press Enter. These are never matched." error={errors.excludedCompanies}>
              {chips("excludedCompanies", "Company name")}
            </Rule>
            <Rule id="excludedKeywords" label="Exclude keywords" help="Drops a job whose title or description mentions any of them." error={errors.excludedKeywords}>
              {chips("excludedKeywords", "clearance")}
            </Rule>
          </Panel>

          <Panel flush title="How strict">
            <Rule
              id="fitThreshold"
              label="Fit bar"
              help="Jobs that pass every rule above get a fit score against your facts. A higher bar means fewer matches, each a closer fit."
              error={errors.fitThreshold}
            >
              <div className="flex items-baseline gap-3">
                <output htmlFor="fitThreshold" className="font-display text-[32px] leading-none tracking-[-0.03em] text-ink tabular-nums">
                  {v.fitThreshold}
                </output>
                <span className="text-sm text-body">Matches scored below {v.fitThreshold} never reach your queue.</span>
              </div>
              <input
                id="fitThreshold"
                name="fitThreshold"
                type="range"
                min={50}
                max={95}
                step={1}
                value={v.fitThreshold}
                onChange={(e) => set("fitThreshold", Number(e.currentTarget.value))}
                aria-describedby={describe("fitThreshold")}
                aria-invalid={invalid("fitThreshold")}
                className="h-11 w-full cursor-pointer accent-action"
              />
              <div aria-hidden className="flex justify-between text-sm text-faint tabular-nums">
                <span>50: more matches</span>
                <span>95: closer fits</span>
              </div>
            </Rule>
            <Rule
              id="maxPerCompany"
              group
              label="Per-company cap"
              help="At most this many applications to one company in any 30 days."
              error={errors.maxApplicationsPerCompanyPer30Days}
            >
              <div className="inline-flex w-fit gap-1 rounded-pill bg-sunk p-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n}>
                    <input
                      id={`cap-${n}`}
                      type="radio"
                      name="maxPerCompany"
                      value={n}
                      checked={v.maxApplicationsPerCompanyPer30Days === n}
                      onChange={() => set("maxApplicationsPerCompanyPer30Days", n)}
                      className="peer sr-only"
                    />
                    <span className="grid h-11 min-w-11 cursor-pointer place-items-center rounded-pill px-3 text-[15px] text-body tabular-nums transition-colors duration-300 ease-out hover:text-ink active:bg-surface peer-checked:bg-surface peer-checked:text-ink peer-checked:shadow-edge peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ink">
                      {n}
                    </span>
                  </label>
                ))}
              </div>
            </Rule>
          </Panel>
        </div>
      </div>

      {savePreferences.isError ? <ErrorNote error={savePreferences.error} /> : null}

      {/* Announced even while the bar is hidden. */}
      <span role="status" className="sr-only">
        {savePreferences.isSuccess && !dirty ? "Preferences saved" : ""}
      </span>
      {dirty || onBack || errorCount || savePreferences.isSuccess ? (
        <ActionBar>
          {onBack ? (
            <Button type="button" variant="ghost" onClick={onBack}>
              Back
            </Button>
          ) : null}
          <div className="ml-auto flex items-center gap-4">
            <span className="text-sm">
              {errorCount ? (
                <span className="text-bad">{errorCount === 1 ? "Fix the rule marked above." : `Fix the ${errorCount} rules marked above.`}</span>
              ) : dirty ? (
                <span className="text-body">Unsaved changes</span>
              ) : savePreferences.isSuccess ? (
                <StatusWord tone="positive">Saved</StatusWord>
              ) : null}
            </span>
            {dirty || onBack ? (
              <Button type="submit" disabled={savePreferences.isPending}>
                {savePreferences.isPending ? "Saving…" : "Save preferences"}
              </Button>
            ) : null}
          </div>
        </ActionBar>
      ) : null}
    </form>
  );
}
