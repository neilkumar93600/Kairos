import type { ImportDetail } from "@auto-career/shared";

/** The server's IMPORT_MAX_BYTES, mirrored for the check before upload. */
export const MAX_BYTES = 5 * 1024 * 1024;
export const TYPES = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];

/** The client's refusal before upload (copy O1.bad.type, O1.bad.size), or null to send it. */
export function refuseFile(f: { name: string; type: string; size: number }): string | null {
  if (!/\.(pdf|docx)$/i.test(f.name) && !TYPES.includes(f.type)) return "Upload a PDF or DOCX, or paste the text.";
  if (f.size > MAX_BYTES) return "This file is over 5 MB. Upload a smaller one or paste the text.";
  return null;
}

/** Why an import cannot be used (copy O1.fail.*), or null while it is fine. `gone`: the server no longer knows the id. */
export function importFailure(data: Pick<ImportDetail, "parseStatus" | "failureCode"> | undefined, pollFailed: boolean, gone: boolean): string | null {
  if (gone) return "Kairos could not find that upload. Choose the file again or paste the text.";
  if (data?.parseStatus === "failed")
    return data.failureCode === "no_text_layer"
      ? "This PDF is a scanned image. Paste the text instead."
      : "Kairos could not read this resume. Try another file or paste the text.";
  if (pollFailed) return "Kairos could not check on this resume. Try again or paste the text.";
  return null;
}

/** The import's progress in words: the server's label ("Reading your resume", "Finding your roles"), or a slow note after 40 polls (about a minute). */
export function phaseLabel(progress: string | null, polls: number): string {
  if (polls > 40) return "This is taking longer than usual. You can leave and come back.";
  return progress ?? "Reading your resume";
}
