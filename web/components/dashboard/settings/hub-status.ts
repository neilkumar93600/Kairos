import type { Preferences, PublicPlan } from "@auto-career/shared";

/**
 * One-line statuses for the settings hub rows (T-014). Pure, so the wording is tested (test/settings-hub.test.ts).
 * Every number comes from the API: plan limits from /api/me (INV-10), never a constant here.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function rulesStatus(prefs: Preferences | null): string {
  if (!prefs) return "Not set yet";
  return [`Fit bar ${prefs.fitThreshold}`, prefs.remoteOk ? "remote OK" : null, plural(prefs.roles.length, "role")].filter(Boolean).join(" · ");
}

/** Autopilot has no on switch in the app yet, so on a plan that allows it, it is off. */
export function approvalStatus(plan: Pick<PublicPlan, "autopilotDailySendCap">): string {
  const base = "You approve every application before it sends";
  const cap = plan.autopilotDailySendCap;
  return cap > 0 ? `${base} · Autopilot off, your plan allows up to ${cap} a day` : base;
}

export function resumesStatus(used: number, limit: number): string {
  return `${used} of ${plural(limit, "resume profile")} used`;
}

export function factsStatus(facts: { confirmed: boolean }[]): string {
  if (facts.length === 0) return "No facts yet, upload a resume to start";
  const confirmed = facts.filter((f) => f.confirmed).length;
  return `${confirmed} of ${plural(facts.length, "fact")} confirmed`;
}

type Contact = { phone: string | null; city: string | null; country: string | null; linkedinUrl: string | null; githubUrl: string | null; portfolioUrl: string | null };

/** The five fields the profile's contact panel shows; location counts once (city or country). */
export function contactStatus(p: Contact): string {
  const filled = [p.phone, p.city || p.country, p.linkedinUrl, p.githubUrl, p.portfolioUrl].filter(Boolean).length;
  return filled === 0 ? "Nothing added yet" : `${filled} of 5 added`;
}

export function planStatus(plan: Pick<PublicPlan, "name">, available: number): string {
  return `${plan.name} · ${plural(available, "credit")} left`;
}

const METHOD_NAMES: Record<string, string> = { credential: "Email", google: "Google", apple: "Apple", github: "GitHub", linkedin: "LinkedIn" };

export function signInStatus(accounts: { providerId: string }[]): string {
  const names = [...new Set(accounts.map((a) => METHOD_NAMES[a.providerId] ?? a.providerId))];
  return names.length ? names.join(" · ") : "None linked";
}

export function forwardingStatus(address: string | null): string {
  return address ? "Your private address is ready" : "Not set up yet";
}

/** Only what this browser can tell: whether the extension answers. Whether it is signed in is not knowable here. */
export function extensionStatus(installed: boolean): string {
  return installed ? "Installed in this browser" : "Extension not found in this browser";
}
