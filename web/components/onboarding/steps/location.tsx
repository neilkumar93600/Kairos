"use client";

import { useEffect } from "react";
import type { StepProps } from "../wizard";

// ponytail: shell stub for T-009.E7, which builds city and country (PUT /profile/contact), work locations and the
// remote Yes/No here through useWizard().setLocation. Until then the rules step still asks for locations.
export function LocationStep({ onReady }: StepProps) {
  useEffect(() => {
    onReady(true);
  }, [onReady]);
  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Where are you based?
      </h1>
      <p className="ob-sub">Employers ask for this on the form. Kairos also uses it to match places.</p>
    </>
  );
}
