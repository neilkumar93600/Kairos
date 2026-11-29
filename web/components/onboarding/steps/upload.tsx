"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { UploadSimple, WarningCircle } from "@phosphor-icons/react";
import { useOnboarding, usePollImport } from "@/hooks/use-onboarding";
import { useFacts } from "@/hooks/use-profile";
import { ApiError } from "@/lib/api";
import { forgetPendingBase } from "@/lib/onboarding/session";
import { importFailure, phaseLabel, refuseFile, TYPES } from "@/lib/onboarding/upload-phase";
import { cn } from "@/lib/utils";
import { useWizard, type StepProps } from "../wizard";

const ACCEPT = [".pdf", ".docx", ...TYPES].join(",");

export const failureOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/**
 * Shared by upload and paste. Continue is ready as soon as the import exists (the 202), while the parse runs on; a
 * failed parse blocks nothing (O6 deals with it). Facts already in the bank (Back from a later step, the form) are ready
 * too. A stale or foreign id (404) is forgotten so the drop zone comes back.
 */
export function useImportCheck(onReady: StepProps["onReady"]) {
  const { state, setImportId } = useWizard();
  const facts = useFacts();
  const qc = useQueryClient();
  const poll = usePollImport(state.importId);
  const gone = !!state.importId && poll.error instanceof ApiError && poll.error.status === 404;
  const live = gone ? null : state.importId;
  const data = live ? poll.data : undefined;
  const failed = importFailure(data, !!live && !!poll.error, gone);

  useEffect(() => {
    if (gone) setImportId(null);
  }, [gone, setImportId]);

  const ready = !!live || !!facts.data?.length;
  useEffect(() => {
    onReady(ready);
  }, [ready, onReady]);

  // dataUpdatedAt changes on every poll, even when the body does not, so reading it re-renders the slow note in time.
  const polls = poll.dataUpdatedAt ? (qc.getQueryState(["import", live])?.dataUpdateCount ?? 0) : 0;
  const parsed = data?.parseStatus === "parsed";
  const phase = parsed ? "Your resume is read. You check what Kairos found in step 6." : phaseLabel(data?.progressText ?? null, polls);
  return { live, parsed, failed, phase, fileName: data?.fileName ?? null };
}

/** Progress in words; the parse keeps going after Continue. */
export function Reading({ phase, done, line }: { phase: string; done: boolean; line?: string | null }) {
  return (
    <div className="ob-reading">
      <p className="ob-phase" role="status">
        <span aria-hidden className={cn("ob-dot", !done && "ob-dot--live")} />
        {phase}
      </p>
      {line ? <p className="ob-reading__line">{line}</p> : null}
      {done ? null : <p className="ob-reading__line">Usually under a minute.</p>}
    </div>
  );
}

/**
 * Upload, paste and the fill-in form once a base resume exists (made by the form, or on O6): edits there would never
 * reach it (the base is reused, not rebuilt), so they point to the resume builder. Continue only moves on.
 */
function ResumeSaved({ onReady }: StepProps) {
  useEffect(() => {
    onReady(true);
  }, [onReady]);
  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Your resume is saved
      </h1>
      <p className="ob-sub">Change it in the resume builder.</p>
      <Link href="/resume" className="ob-link inline-flex items-center">
        Open the resume builder
      </Link>
    </>
  );
}

/** The resume steps' gate: their own inputs while no base resume exists in this run, the saved note once one does. */
export function savedOr(Editor: (props: StepProps) => ReactNode) {
  return function ResumeStep(props: StepProps) {
    const { state } = useWizard();
    // Read once, so making the base on the form's Continue does not swap the screen during the save.
    const [saved] = useState(state.baseResumeId !== null);
    return saved ? <ResumeSaved {...props} /> : <Editor {...props} />;
  };
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** O1: drop or choose a PDF or DOCX (checked here first); Continue on the 202. Side links: form, paste, builder only. */
export const UploadStep = savedOr(UploadForm);

function UploadForm({ onReady }: StepProps) {
  const { setImportId, switchTo, buildOnly } = useWizard();
  const { startImport } = useOnboarding();
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const check = useImportCheck(onReady);
  const message = error ?? check.failed;

  // The way out of an error must not sit under the sticky footer on a phone (.ob-note keeps a scroll margin for it).
  useEffect(() => {
    if (message) note.current?.scrollIntoView({ block: "nearest" });
  }, [message]);

  const send = (f: File | undefined) => {
    if (!f) return;
    const refused = refuseFile(f);
    if (refused) return setError(refused);
    setError(null);
    setFile({ name: f.name, size: f.size });
    forgetPendingBase();
    startImport.mutate(
      { file: f, name: f.name },
      {
        onSuccess: ({ importId }) => setImportId(importId),
        onError: (e) => setError(failureOf(e, "Could not upload the file. Check your connection and try again.")),
      },
    );
  };

  // A failed parse shows the drop zone again for another file; Continue stays open (copy O1.fail.continue).
  const reading = startImport.isPending || (!!check.live && !check.failed);
  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Upload your resume
      </h1>
      <p className="ob-sub">PDF or DOCX, up to 5 MB. We read it while you answer the next questions.</p>
      {reading ? (
        <Reading
          phase={startImport.isPending ? "Uploading your file" : check.phase}
          done={check.parsed}
          line={file ? `${file.name}, ${kb(file.size)}` : check.fileName}
        />
      ) : (
        <>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            hidden
            tabIndex={-1}
            onChange={(e) => {
              send(e.currentTarget.files?.[0]);
              e.currentTarget.value = ""; // choosing the same file again still fires
            }}
          />
          <button
            type="button"
            className="ob-drop"
            data-over={over || undefined}
            aria-describedby={message ? "ob-drop-error" : "ob-drop-hint"}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              send(e.dataTransfer.files[0]);
            }}
          >
            <UploadSimple size={28} aria-hidden />
            <span className="ob-drop__title">Drop your file here or choose one</span>
            <span id="ob-drop-hint" className="ob-drop__line">
              A LinkedIn “Save to PDF” works too. Scanned images do not.
            </span>
          </button>
          {message ? (
            <div ref={note} className="ob-note">
              <p id="ob-drop-error" role="alert" className="ob-note__text">
                <WarningCircle size={18} aria-hidden />
                {message}
              </p>
              {check.failed ? <p className="ob-help">You can still continue. Type your answers on the next screens.</p> : null}
            </div>
          ) : null}
          <ul className="mt-4 flex flex-col">
            <li>
              <button type="button" className="ob-link" onClick={() => switchTo("form")}>
                No resume? Fill it in with us
              </button>
            </li>
            <li>
              <button
                type="button"
                className="ob-link"
                onClick={() => {
                  setImportId(null);
                  switchTo("paste");
                }}
              >
                Paste the text instead
              </button>
            </li>
            <li>
              <button type="button" className="ob-link" onClick={() => void buildOnly()}>
                Only need a resume? Open the builder
              </button>
            </li>
          </ul>
        </>
      )}
    </>
  );
}
