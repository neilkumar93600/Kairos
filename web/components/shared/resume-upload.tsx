"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { UploadSimple, WarningCircle } from "@phosphor-icons/react";
import { useMe } from "@/hooks/use-me";
import { useOnboarding, usePollImport } from "@/hooks/use-onboarding";
import { ApiError } from "@/lib/api";
import { storedImport } from "@/lib/onboarding/session";
import { importFailure, phaseLabel, refuseFile, TYPES } from "@/lib/onboarding/upload-phase";
import { cn } from "@/lib/utils";
import { StatusWord } from "./status";

const ACCEPT = [".pdf", ".docx", ...TYPES].join(",");
const key = (userId: string) => `kairos.lastImport.${userId}`;
const CHANGED = "kairos:last-import";

// ponytail: the server has no "list my imports" endpoint, so the latest import is the one this browser started (here, or
// the wizard's in this tab). Another device sees no import until GET /profile/imports lists them; then read it from there.
function lastImport(userId: string | undefined): string | null {
  if (!userId) return null;
  try {
    return localStorage.getItem(key(userId)) ?? storedImport();
  } catch {
    return storedImport();
  }
}

export function rememberImport(userId: string, importId: string) {
  try {
    localStorage.setItem(key(userId), importId);
  } catch {
    // no storage: the status shows until the page is left
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

/**
 * The latest resume import and how its parse stands, polled until parsed or failed. `pending` holds while the first read
 * is out, so a caller can wait instead of flashing the wrong state. Facts refresh when it turns parsed. A 404 (another
 * account's id, or one the server dropped) counts as no import.
 */
export function useLatestImport() {
  const me = useMe();
  const userId = me.data?.user.id;
  const id = useSyncExternalStore(subscribe, () => lastImport(userId), () => null);
  const poll = usePollImport(id);
  const qc = useQueryClient();
  const gone = poll.error instanceof ApiError && poll.error.status === 404;
  const data = gone ? undefined : poll.data;
  const parse = data?.parseStatus;
  useEffect(() => {
    if (parse === "parsed") void qc.invalidateQueries({ queryKey: ["facts"] });
  }, [parse, qc]);
  const polls = qc.getQueryState(["import", id])?.dataUpdateCount ?? 0;
  return {
    userId,
    id: gone ? null : id,
    data,
    parse,
    pending: !!id && poll.isPending && !poll.error,
    failure: parse === "failed" ? importFailure(data, false, false) : null,
    phase: phaseLabel(data?.progressText ?? null, polls),
  };
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Upload a PDF or DOCX into new facts (POST /profile/imports, the wizard's call), with the latest import's state above
 * the drop zone: reading, failed with its reason (the drop zone is the retry), or read. Same checks and copy as the
 * wizard's upload step (lib/onboarding/upload-phase.ts).
 */
export function ResumeUpload() {
  const latest = useLatestImport();
  const { startImport } = useOnboarding();
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const send = (f: File | undefined) => {
    if (!f || !latest.userId) return;
    const refused = refuseFile(f);
    if (refused) return setError(refused);
    setError(null);
    setFile({ name: f.name, size: f.size });
    const userId = latest.userId;
    startImport.mutate(
      { file: f, name: f.name },
      {
        onSuccess: ({ importId }) => rememberImport(userId, importId),
        onError: (e) => setError(e instanceof ApiError ? e.message : "Could not upload the file. Check your connection and try again."),
      },
    );
  };

  const reading = startImport.isPending || latest.parse === "pending" || latest.parse === "parsing";
  const name = file ? `${file.name}, ${kb(file.size)}` : latest.data?.fileName;

  if (reading)
    return (
      <div role="status" className="flex flex-col gap-1 rounded-input border border-line bg-surface/60 px-6 py-5">
        <StatusWord tone="open" className="text-base font-medium">
          {startImport.isPending ? "Uploading your file" : latest.phase}
        </StatusWord>
        {name ? <p className="truncate text-sm text-body">{name}</p> : null}
        <p className="text-sm text-faint">Usually under a minute. You can leave this page; the facts wait for you, unconfirmed.</p>
      </div>
    );

  const message = error ?? latest.failure;
  return (
    <div className="flex flex-col gap-3">
      {latest.parse === "parsed" && !error ? (
        <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-body">
          <StatusWord tone="positive">Resume read</StatusWord>
          {latest.data?.fileName ? `${latest.data.fileName}: its` : "Its"} facts are in your list above, unconfirmed.
        </p>
      ) : null}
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
        disabled={!latest.userId}
        aria-describedby={message ? "resume-upload-error" : "resume-upload-hint"}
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
        className={cn(
          "flex w-full cursor-pointer flex-col items-center gap-1 rounded-input border-[1.5px] border-dashed border-rule bg-surface/60 px-6 py-10 text-center text-ink transition-colors duration-300 ease-out hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink disabled:cursor-default",
          over && "border-ink bg-sunk",
        )}
      >
        <UploadSimple size={28} weight="light" aria-hidden className="text-icon" />
        <span className="mt-2 text-lg font-medium">{latest.failure ? "Choose a file to try again" : "Drop your resume here or choose a file"}</span>
        <span id="resume-upload-hint" className="text-sm text-faint">
          PDF or DOCX, up to 5 MB. A LinkedIn “Save to PDF” works too; scanned images do not.
        </span>
      </button>
      {message ? (
        <p id="resume-upload-error" role="alert" className="flex items-start gap-2 text-sm text-bad">
          <WarningCircle size={18} aria-hidden className="mt-0.5 shrink-0" />
          {message}
        </p>
      ) : null}
    </div>
  );
}
