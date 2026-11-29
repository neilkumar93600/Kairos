import type { Goal, OnboardingUpdate } from "@auto-career/shared";

/** O1 is the upload screen; the form and paste are its side links. */
export type Source = "upload" | "form" | "paste";
export type WizardStep = "upload" | "form" | "paste" | "location" | "work-auth" | "target" | "rules" | "check" | "done";

/** Spec 2, final order: O1 upload (or form, paste), O2 location, O3 work auth, O4 target, O5 rules, O6 check, O7 done. */
export function stepsFor(source: Source): WizardStep[] {
  return ["upload", ...(source === "upload" ? [] : [source]), "location", "work-auth", "target", "rules", "check", "done"];
}

const NUMBERED: WizardStep[] = ["upload", "location", "work-auth", "target", "rules", "check"];
export const STEP_COUNT = NUMBERED.length;
/** "Step n of 6": the O1 variants are step 1; done has no number (copy O1.step). */
export function stepNumber(step: WizardStep): number | null {
  if (step === "form" || step === "paste") return 1;
  const i = NUMBERED.indexOf(step);
  return i < 0 ? null : i + 1;
}

/** What the wizard reads to choose where it opens (spec 4). Drafts are this tab's sessionStorage answers. */
export interface OpenData {
  onboardingStep: string;
  formDraft: boolean;
  hasImport: boolean;
  factCount: number;
  hasConfirmedFacts: boolean;
  hasPreferences: boolean;
  city: string | null;
  country: string | null;
  remoteDraft: boolean;
  workAuthDraft: boolean;
  seniorityDraft: boolean;
  targetRoles: string[];
  name: string;
}

const blank = (s: string | null) => !s?.trim();

/**
 * Spec 4 table, first match wins. Null: setup is done and the wizard does not open (R2). Legacy server steps other than
 * done are not read: a legacy account that saved preferences skips O2 to O5 by data.
 */
export function openAt(d: OpenData): { step: WizardStep; source: Source } | null {
  if (d.onboardingStep === "done") return null;
  if (d.formDraft) return { step: "form", source: "form" };
  const at = (step: WizardStep) => ({ step, source: "upload" as const });
  if (!d.hasImport && d.factCount === 0) return at("upload");
  if (!d.hasPreferences) {
    if (blank(d.city) || blank(d.country) || !d.remoteDraft) return at("location");
    if (!d.workAuthDraft) return at("work-auth");
    if (d.targetRoles.length === 0 || !d.seniorityDraft) return at("target");
    return at("rules");
  }
  if (!d.hasConfirmedFacts || blank(d.name)) return at("check");
  return at("done");
}

/** Stored goals are never overwritten, except empty, which becomes the implicit Find (spec R4). */
const findIfEmpty = (goals: Goal[]): Pick<OnboardingUpdate, "goals"> => (goals.length ? {} : { goals: ["find"] });

/**
 * The PUT /profile/onboarding body sent when a step is left forward, or null for none (spec 2). No step is written
 * before rules: 0030 ranks `target` below `resume` and profiles_guard keeps the higher one. Done writes its own on open.
 */
export function saveFor(step: WizardStep, d: { goals: Goal[]; targetRoles: string[] }): OnboardingUpdate | null {
  if (step === "target") return { targetRoles: d.targetRoles, ...findIfEmpty(d.goals) };
  if (step === "rules") return { step: "rules" };
  return null;
}

export const skipBody = (goals: Goal[]): OnboardingUpdate => ({ step: "done", ...findIfEmpty(goals) });
/** "Only need a resume?" on O1: one request, then /resume. */
export const BUILD_ONLY: OnboardingUpdate = { goals: ["build"], step: "done" };

export function endFor(goals: Goal[]): { href: "/resume" | "/matches" | "/dashboard"; others: Goal[] } {
  const primary: Goal | undefined = (["build", "find", "interview"] as const).find((g) => goals.includes(g));
  const href = primary === "build" ? "/resume" : primary === "find" ? "/matches" : "/dashboard";
  // ponytail: "interview" alone lands on /dashboard until it has its own surface
  return { href, others: goals.filter((g) => g !== primary && g !== "look") };
}

/** Adds the trimmed, single-spaced text unless it is too short or long, already there (any case) or past the cap. */
export function addChip(list: string[], raw: string, max: number, minLen: number, maxLen: number): string[] {
  const text = raw.trim().replace(/\s+/g, " ");
  const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  if (list.length >= max || text.length < minLen || text.length > maxLen) return list;
  if (list.some((x) => key(x) === key(text))) return list;
  return [...list, text];
}

/** Preference roles from several lists, first list first: addChip's spacing, case dedupe and the schema's cap of 10. */
export const mergeRoles = (...lists: string[][]): string[] => lists.flat().reduce<string[]>((list, r) => addChip(list, r, 10, 2, 80), []);

/** onboardingUpdateSchema.targetRoles' bounds for the O4 chips; a test holds them to the schema. */
export const ROLE_LIMITS = { max: 5, minLen: 2, maxLen: 80 } as const;

/** Unique job titles from a parsed import, in resume order, within the O4 chip bounds. No model call (spec O4). */
export const titlesFrom = (employments: Array<{ title: string }>): string[] =>
  employments.reduce<string[]>((list, e) => addChip(list, e.title, ROLE_LIMITS.max, ROLE_LIMITS.minLen, ROLE_LIMITS.maxLen), []);

/** O4 prefill: parsed titles fill the field only while it is untouched and empty; anything there stays as it is. */
export const prefillRoles = (current: string[], touched: boolean, titles: string[]): string[] =>
  touched || current.length ? current : titles;

export function nextAction(state: { baseResumeId: string | null }): "create" | "reuse" {
  return state.baseResumeId ? "reuse" : "create";
}
