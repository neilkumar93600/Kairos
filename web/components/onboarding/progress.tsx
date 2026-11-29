import { STEP_COUNT, stepNumber, type WizardStep } from "@/lib/onboarding/flow";

export const STEP_NAMES: Record<WizardStep, string> = {
  upload: "Your resume",
  form: "Your details",
  paste: "Paste text",
  location: "Location",
  "work-auth": "Work authorization",
  target: "Target jobs",
  rules: "Your rules",
  check: "Check",
  done: "Ready",
};

/** Segmented bar over O1 to O6 (copy O1.step "Step 1 of 6"); done has no number and a full bar. The text is the equivalent. */
export function Progress({ step }: { step: WizardStep }) {
  const n = stepNumber(step);
  return (
    <div className="ob-progress">
      <p className="ob-progress__meta">
        {n ? (
          <span>
            Step <b>{n}</b> of <b>{STEP_COUNT}</b>
            <span className="sr-only">, </span>
          </span>
        ) : null}
        <span>{STEP_NAMES[step]}</span>
      </p>
      <div className="ob-bars" aria-hidden>
        {Array.from({ length: STEP_COUNT }, (_, i) => (
          <span key={i} className={i < (n ?? STEP_COUNT) ? "is-done" : undefined} />
        ))}
      </div>
    </div>
  );
}
