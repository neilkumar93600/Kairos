"use client";

import { useEffect } from "react";
import type { StepProps } from "../wizard";

// ponytail: shell stub for T-009.E7, which builds the four WORK_AUTHORIZATIONS radios here (required, no default)
// through useWizard().setWorkAuthorization. Until then the rules step still asks for it.
export function WorkAuthStep({ onReady }: StepProps) {
  useEffect(() => {
    onReady(true);
  }, [onReady]);
  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Where can you work?
      </h1>
      <p className="ob-sub">Pick the closest match. You answer this yourself; no model does.</p>
    </>
  );
}
