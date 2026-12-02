import type { ResumeSummary } from "@auto-career/shared";
import { ApiError } from "@/lib/api";

/*
 * Pure rules for the resume library cards (/resume). The server enforces the same rules (409 is_default, last_base,
 * read_only, limit_reached); these only say why a button is off before anyone presses it.
 */

/** A card action: where it goes or what it does, or the plain reason it cannot run. */
export type Action = { ok: true; href?: string } | { ok: false; reason: string };

export interface CardActions {
  edit: Action;
  /** Base resumes only. */
  tailor: Action | null;
  download: Action;
  duplicate: Action;
  remove: Action;
}

const SENT = "Sent with an application, so it stays as it was sent. Duplicate it to keep editing.";

export const editHref = (r: Pick<ResumeSummary, "id" | "kind" | "jobId">) =>
  r.kind === "tailored" && r.jobId ? `/resume?job=${encodeURIComponent(r.jobId)}` : `/resume?id=${encodeURIComponent(r.id)}`;

/** `bases` is the number of base resumes in the same profile, so the last one cannot go. */
export function cardActions(r: ResumeSummary, bases: number): CardActions {
  const base = r.kind === "base";
  return {
    edit: r.readOnly ? { ok: false, reason: SENT } : { ok: true, href: editHref(r) },
    tailor: base ? { ok: true } : null,
    download: { ok: true },
    duplicate: { ok: true },
    remove:
      base && r.isDefault
        ? { ok: false, reason: "This is your default resume. Make another one the default first." }
        : base && bases <= 1
          ? { ok: false, reason: "You need at least one base resume." }
          : { ok: true },
  };
}

/** Bases in the same profile as `r`. */
export const basesLike = (rows: ResumeSummary[], r: ResumeSummary) => rows.filter((x) => x.kind === "base" && x.resumeProfileId === r.resumeProfileId).length;

/** The duplicate's name: "Copy of …", inside the 80-character library name. */
export const copyName = (name: string) => `Copy of ${name}`.slice(0, 80).trimEnd();

/** The second line of a card: the role a base targets, or the job a copy was tailored for. */
export function subtitle(r: ResumeSummary) {
  if (r.kind === "tailored") {
    const job = r.jobTitle ? `${r.jobTitle}${r.company ? ` at ${r.company}` : ""}` : "Job no longer listed";
    // A copy is named after its job by default; then the line says where it started instead of repeating the name.
    return job === r.name ? (r.baseName ? `From ${r.baseName}` : "Its base resume was deleted") : job;
  }
  return r.targetRoles.length ? r.targetRoles.join(", ") : "No target role yet";
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "Edited 3 days ago", "Edited just now". */
export function editedAgo(iso: string, now = Date.now()) {
  const diff = new Date(iso).getTime() - now;
  const fmt = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, ms] of UNITS) if (Math.abs(diff) >= ms) return `Edited ${fmt.format(Math.round(diff / ms), unit)}`;
  return "Edited just now";
}

/** Plain words for a failed library action. A 409 carries the server's own sentence (is_default, last_base, limit_reached). */
export function libraryError(e: unknown) {
  if (e instanceof ApiError && (e.status === 409 || e.status === 403)) return e.message;
  if (e instanceof ApiError && e.status === 404) return "That resume is gone. Reload to see your library.";
  return "That did not work. Check your connection and try again.";
}

/** The editor for one job's tailored copy, started from `base` when given (else the server's best base). */
export const tailorHref = (jobId: string, base: string | null) =>
  `/resume?job=${encodeURIComponent(jobId)}${base ? `&base=${encodeURIComponent(base)}` : ""}`;
