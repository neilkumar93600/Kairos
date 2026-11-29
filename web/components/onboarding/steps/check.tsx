"use client";

import { useEffect } from "react";
import type { StepProps } from "../wizard";

// ponytail: shell stub for T-009.E8, which builds the name field, the FactList over the import in
// useWizard().state.importId, confirm-all and the base resume (useOnboarding().createBase) here. Until then Continue
// moves on like "Check later": nothing is confirmed.
export function CheckStep({ onReady }: StepProps) {
  useEffect(() => {
    onReady(true);
  }, [onReady]);
  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Check what we read
      </h1>
      <p className="ob-sub">Only facts you confirm go into anything sent under your name.</p>
    </>
  );
}
