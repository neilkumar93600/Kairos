import type { ImportDetail } from "@auto-career/shared";

export type Item = { key: string; title: string; hint: string; done: boolean; href: string; cta: string };

/** Where the resume stands, in the order the checklist cares about: confirmed facts end it, whatever the latest import says. */
export type ResumeState = "done" | "check" | "reading" | "failed" | "add";

export function resumeState(facts: { confirmed: boolean }[], parse: ImportDetail["parseStatus"] | undefined): ResumeState {
  if (facts.some((f) => f.confirmed)) return "done";
  if (facts.length) return "check";
  if (parse === "pending" || parse === "parsing") return "reading";
  if (parse === "failed") return "failed";
  return "add";
}

const plural = (n: number) => `${n} ${n === 1 ? "fact" : "facts"}`;

/**
 * The checklist's resume row from the real state (T-013): reading, failed (with the import's own reason), read but not
 * checked, done. Before setup is done the add link goes back to the wizard; after, everything goes to Profile, where the
 * upload and the facts live.
 */
export function resumeItem({
  facts,
  parse,
  failure,
  setupDone,
}: {
  facts: { confirmed: boolean }[];
  parse: ImportDetail["parseStatus"] | undefined;
  failure: string | null;
  setupDone: boolean;
}): Item {
  const state = resumeState(facts, parse);
  const base = { key: "resume", done: state === "done", href: "/profile#add-resume" };
  switch (state) {
    case "check":
      return { ...base, title: "Check what we read", hint: `Kairos found ${plural(facts.length)} in your resume. Confirm the true ones: tailoring only uses those.`, href: "/profile#facts", cta: "Check facts" };
    case "reading":
      return { ...base, title: "Reading your resume…", hint: "Usually under a minute. The facts wait for you on Profile, unconfirmed.", cta: "See progress" };
    case "failed":
      return { ...base, title: "We could not read your resume", hint: failure ?? "Try another file or paste the text.", cta: "Try again" };
    default:
      return {
        ...base,
        title: "Add your resume",
        hint: "Upload a PDF or DOCX. Tailoring only uses facts you confirmed.",
        href: setupDone || state === "done" ? base.href : "/onboarding",
        cta: "Upload resume",
      };
  }
}
