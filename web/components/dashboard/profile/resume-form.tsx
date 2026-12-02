"use client";

import { useState, type FormEvent } from "react";
import { useMe } from "@/hooks/use-me";
import { useOnboarding } from "@/hooks/use-onboarding";
import { ApiError } from "@/lib/api";
import { Button } from "../../shared/button";
import { Field, Input, Textarea } from "../../shared/field";
import { rememberImport } from "../../shared/resume-upload";

const MIN = 200;

/**
 * The paste fallback behind "Paste the text instead". It sends the text as an import (POST /profile/imports, like the
 * wizard's paste step) into the default resume profile, so it is never refused by the plan's profile count the way the
 * old POST /profile/resumes was. The import's progress shows in ResumeUpload above; `onSent` closes this form.
 */
export function ResumeForm({ onSent }: { onSent: () => void }) {
  const me = useMe();
  const { startImport } = useOnboarding();
  const [error, setError] = useState<string | null>(null);
  const [length, setLength] = useState(0);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const userId = me.data?.user.id;
    if (!userId) return;
    const form = new FormData(e.currentTarget);
    const text = String(form.get("text"));
    const n = text.trim().length;
    if (n < MIN) return setError(`Paste the full resume text: at least ${MIN} characters, and this has ${n}.`);
    setError(null);
    startImport.mutate(
      { name: String(form.get("name")).trim() || "Main resume", text },
      {
        onSuccess: ({ importId }) => {
          rememberImport(userId, importId);
          onSent();
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not send the text. Try again."),
      },
    );
  }

  const hint =
    length < MIN
      ? `${length} of ${MIN} characters. Paste the whole resume, not a summary.`
      : `${length.toLocaleString("en")} characters. Ready to read.`;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <Field label="Name this resume" htmlFor="resume-name" hint="Useful when you keep one per role type.">
        <Input id="resume-name" name="name" defaultValue="Main resume" maxLength={80} />
      </Field>
      <Field label="Resume text" htmlFor="resume-text" hint={hint} error={error ?? undefined}>
        <Textarea
          id="resume-text"
          name="text"
          maxLength={60_000}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            const n = e.currentTarget.value.trim().length;
            setLength(n);
            if (error && n >= MIN) setError(null);
          }}
          className="min-h-72 leading-relaxed"
          placeholder="Paste everything: roles, projects, skills, education and certifications."
        />
      </Field>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={startImport.isPending || !me.data}>
          {startImport.isPending ? "Sending…" : "Read my resume"}
        </Button>
        <span className="text-sm text-faint">Nothing goes to an employer from here.</span>
      </div>
    </form>
  );
}
