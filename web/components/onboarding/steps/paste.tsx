"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/shared/button";
import { Field, Textarea } from "@/components/shared/field";
import { useOnboarding } from "@/hooks/use-onboarding";
import { forgetPendingBase } from "@/lib/onboarding/session";
import { useWizard, type StepProps } from "../wizard";
import { failureOf, Reading, savedOr, useImportCheck } from "./upload";

const MIN = 200; // the server's minimum for pasted text

/** O1 side link: pasted text goes through the same import as a file (POST /profile/imports as JSON); Continue on the 202. */
export const PasteStep = savedOr(PasteForm);

function PasteForm({ onReady }: StepProps) {
  const { setImportId } = useWizard();
  const { startImport } = useOnboarding();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const check = useImportCheck(onReady);
  const n = text.trim().length;

  const read = (e: FormEvent) => {
    e.preventDefault();
    if (n < MIN) return setError(`Paste the whole resume: at least ${MIN} characters, and this has ${n}.`);
    setError(null);
    forgetPendingBase();
    startImport.mutate(
      { text, name: "Main resume" },
      {
        onSuccess: ({ importId }) => setImportId(importId),
        onError: (x) => setError(failureOf(x, "Could not send the text. Check your connection and try again.")),
      },
    );
  };

  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Paste your resume
      </h1>
      <p className="ob-sub">Copy all the text from your resume and paste it here. Kairos reads it while you answer the next questions.</p>
      {startImport.isPending || (check.live && !check.failed) ? (
        <Reading phase={startImport.isPending ? "Sending your text" : check.phase} done={check.parsed} />
      ) : (
        <form onSubmit={read} className="ob-paste">
          <Field
            label="Resume text"
            htmlFor="ob-paste"
            hint={n < MIN ? `${n} of ${MIN} characters. Paste the whole resume, not a summary.` : `${n.toLocaleString("en")} characters. Ready to read.`}
            error={error ?? check.failed ?? undefined}
          >
            <Textarea
              id="ob-paste"
              value={text}
              maxLength={60_000}
              onChange={(e) => setText(e.target.value)}
              className="min-h-72 leading-relaxed"
              placeholder="Paste everything: roles, projects, skills, education and certifications."
            />
          </Field>
          <Button type="submit" variant="secondary" className="h-12 self-start px-6 text-base">
            Read this text
          </Button>
        </form>
      )}
    </>
  );
}
