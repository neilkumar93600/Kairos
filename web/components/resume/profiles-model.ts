import type { ResumeSummary } from "@auto-career/shared";
import { ApiError } from "@/lib/api";

/** Distinct resume profiles in a base-resume list; the count the plan limit applies to. */
export const profileCount = (rows: ResumeSummary[]) => new Set(rows.map((r) => r.resumeProfileId)).size;

/** The plan's limit comes from /api/me (INV-10), never a constant here. */
export const atLimit = (rows: ResumeSummary[], limit: number) => profileCount(rows) >= limit;

export const limitText = (limit: number) =>
  `Your plan keeps ${limit} resume profile${limit === 1 ? "" : "s"}. Paid plans are not open yet, so you cannot add more right now. See the pricing page for what each plan includes.`;

/** Plain words for a failed action; a 403 gets the plan wording, a 409 keeps the server's own sentence. */
export function actionError(err: unknown, limit: number): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return limitText(limit);
    if (err.status === 409) return err.message;
  }
  return "That did not work. Try again in a moment.";
}
