"use client";

import { useEffect } from "react";
import { WORK_AUTHORIZATIONS } from "@auto-career/shared";
import { AUTH_LABEL } from "@/lib/work-authorization";
import { cn } from "@/lib/utils";
import { useWizard, type StepProps } from "../wizard";

const AUTH_OPTIONS = WORK_AUTHORIZATIONS.map((value) => ({ value, label: AUTH_LABEL[value] }));

/**
 * O3: one required answer, nothing preselected. Only the user's own pick sets it (INV-9): no import, model or default
 * writes it. Held in the wizard (and this tab's session) until the rules step saves it with the preferences.
 */
export function WorkAuthStep({ onReady }: StepProps) {
  const { state, setWorkAuthorization } = useWizard();

  useEffect(() => {
    onReady(state.workAuthorization !== null);
  }, [state.workAuthorization, onReady]);

  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Where can you work?
      </h1>
      <p className="ob-sub">Pick the closest match. You answer this yourself; no model does.</p>
      <Choice
        name="ob-work-auth"
        legend="Where can you work?"
        hideLegend
        options={AUTH_OPTIONS}
        value={state.workAuthorization}
        onChange={(v) => setWorkAuthorization(WORK_AUTHORIZATIONS.find((w) => w === v) ?? null)}
        help={[
          "If you need sponsorship or are on OPT, postings that say they will not sponsor are dropped.",
          "Forms ask this too. Kairos fills it from your answer here.",
        ]}
      />
    </>
  );
}

/** Native radios as cards: arrow keys move the pick, and nothing is checked until the user picks. */
export function Choice<V extends string>({
  name,
  legend,
  hideLegend,
  options,
  value,
  onChange,
  help = [],
  inline,
}: {
  name: string;
  legend: string;
  hideLegend?: boolean;
  options: readonly { value: V; label: string }[];
  value: V | null;
  onChange: (value: V) => void;
  help?: string[];
  inline?: boolean;
}) {
  return (
    <fieldset className="ob-field m-0 mt-6 min-w-0 border-0 p-0" aria-describedby={help.length ? `${name}-help` : undefined}>
      <legend className={cn("ob-label", hideLegend && "sr-only")}>{legend}</legend>
      <div className={cn("grid gap-2.5", inline && "grid-cols-2 sm:max-w-80")}>
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-[16px] bg-surface px-4 py-3 text-[17px] text-ink shadow-[inset_0_0_0_1px_var(--ob-line)] transition-shadow duration-200 ease-out has-checked:shadow-[inset_0_0_0_1.5px_var(--ink)] has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-ink has-focus-visible:outline-solid"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="m-0 size-5 shrink-0 cursor-pointer accent-[var(--ink)] focus-visible:outline-none"
            />
            {o.label}
          </label>
        ))}
      </div>
      {help.length ? (
        <div id={`${name}-help`}>
          {help.map((line) => (
            <p key={line} className="ob-help">
              {line}
            </p>
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}
