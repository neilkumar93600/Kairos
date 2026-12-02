"use client";

import { WORK_AUTHORIZATIONS, type WorkAuthorization } from "@auto-career/shared";
import { Field, Select } from "@/components/shared/field";
import { draftKey } from "@/lib/onboarding/form-facts";
import { readSession } from "@/lib/onboarding/session";
import { AUTH_LABEL } from "@/lib/work-authorization";
import { useWizard } from "../wizard";

/** Kept for the rules step across a reload: the choice lives in wizard state (setWorkAuthorization writes this key), and only the rules step saves it. */
export function storedWorkAuthorization(userId: string): WorkAuthorization | null {
  const v = readSession(draftKey(userId, "work-auth"));
  return WORK_AUTHORIZATIONS.find((w) => w === v) ?? null;
}

/** The four WORK_AUTHORIZATIONS in plain words. Nothing to save here: the rules step sends it with the preferences. */
export function WorkAuthSection() {
  const { state, setWorkAuthorization } = useWizard();
  return (
    <div className="ob-fields">
      <div className="ob-wide">
        <Field label="Where you can work" htmlFor="ob-work-auth" hint="Kairos uses this to skip jobs you could not take.">
          <Select
            id="ob-work-auth"
            value={state.workAuthorization ?? ""}
            onChange={(e) => setWorkAuthorization(WORK_AUTHORIZATIONS.find((w) => w === e.target.value) ?? null)}
          >
            <option value="">Choose one</option>
            {WORK_AUTHORIZATIONS.map((w) => (
              <option key={w} value={w}>
                {AUTH_LABEL[w]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </div>
  );
}
