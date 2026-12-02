"use client";

import { useState } from "react";
import { ResumeUpload } from "../../shared/resume-upload";
import { ResumeForm } from "./resume-form";

/** Upload first (T-013); the textarea only for someone who asks for it, and it closes once the text is sent. */
export function AddResume() {
  const [paste, setPaste] = useState(false);
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <ResumeUpload />
      {paste ? (
        <ResumeForm onSent={() => setPaste(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setPaste(true)}
          className="inline-flex min-h-11 cursor-pointer items-center self-start text-sm text-ink underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
        >
          Paste the text instead
        </button>
      )}
    </div>
  );
}
