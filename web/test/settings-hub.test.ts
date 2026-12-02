import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, PLANS } from "@auto-career/shared";
import {
  approvalStatus,
  contactStatus,
  extensionStatus,
  factsStatus,
  forwardingStatus,
  planStatus,
  resumesStatus,
  rulesStatus,
  signInStatus,
} from "@/components/dashboard/settings/hub-status";
import { SIDEBAR_GROUPS, isSectionActive } from "@/components/layout/sidebar-nav";
import { railShown } from "@/components/dashboard/rail/app-rail";

const plan = (id: string) => PLANS.find((p) => p.id === id)!;

describe("settings hub statuses (T-014)", () => {
  it("sums up the rules, or says they are missing", () => {
    expect(rulesStatus({ ...DEFAULT_PREFERENCES, roles: ["Data analyst", "BI analyst"], workAuthorization: "opt_stem_opt", fitThreshold: 85 })).toBe(
      "Fit bar 85 · remote OK · 2 roles",
    );
    expect(rulesStatus({ ...DEFAULT_PREFERENCES, roles: ["SWE"], workAuthorization: "opt_stem_opt", remoteOk: false })).toBe("Fit bar 75 · 1 role");
    expect(rulesStatus(null)).toBe("Not set yet");
  });

  it("mentions Autopilot only when the plan allows it, with the cap from plans.ts (INV-10)", () => {
    expect(approvalStatus(plan("free"))).not.toMatch(/Autopilot/);
    const starter = plan("starter");
    expect(starter.autopilotDailySendCap).toBeGreaterThan(0);
    expect(approvalStatus(starter)).toContain(`up to ${starter.autopilotDailySendCap} a day`);
    expect(approvalStatus(starter)).toMatch(/^You approve every application/);
  });

  it("counts resume profiles, facts and contact fields", () => {
    expect(resumesStatus(1, plan("free").resumeProfiles)).toBe("1 of 1 resume profile used");
    expect(resumesStatus(2, 3)).toBe("2 of 3 resume profiles used");
    expect(factsStatus([])).toMatch(/^No facts yet/);
    expect(factsStatus([{ confirmed: true }, { confirmed: false }, { confirmed: true }])).toBe("2 of 3 facts confirmed");
    const empty = { phone: null, city: null, country: null, linkedinUrl: null, githubUrl: null, portfolioUrl: null };
    expect(contactStatus(empty)).toBe("Nothing added yet");
    expect(contactStatus({ ...empty, phone: "1", city: "Austin", country: "US", linkedinUrl: "x" })).toBe("3 of 5 added");
  });

  it("shows plan and credits from /me, and never claims a connection it cannot see", () => {
    expect(planStatus(plan("free"), 24)).toBe("Free · 24 credits left");
    expect(planStatus(plan("pro"), 1143)).toBe("Pro · 1,143 credits left");
    expect(planStatus(plan("pro"), 1)).toBe("Pro · 1 credit left");
    expect(signInStatus([{ providerId: "credential" }, { providerId: "google" }])).toBe("Email · Google");
    expect(signInStatus([])).toBe("None linked");
    expect(forwardingStatus(null)).toBe("Not set up yet");
    expect(extensionStatus(true)).toBe("Installed in this browser");
    expect(extensionStatus(false)).not.toMatch(/connected/i);
    expect(extensionStatus(false)).toBe("Extension not found in this browser");
  });
});

describe("sidebar after the hub (T-014)", () => {
  const hrefs = SIDEBAR_GROUPS.flatMap((g) => g.items.map((i) => i.href));

  it("keeps the work pages, Resume and one Settings entry; hub pages leave the sidebar", () => {
    expect(hrefs).toEqual(["/dashboard", "/matches", "/queue", "/applications", "/inbox", "/resume", "/settings"]);
  });

  it("marks Settings on the pages the hub opens", () => {
    for (const p of ["/settings", "/settings/account", "/profile", "/preferences", "/billing"]) expect(isSectionActive(p, "/settings")).toBe(true);
    expect(isSectionActive("/matches", "/settings")).toBe(false);
    expect(isSectionActive("/resume", "/settings")).toBe(false);
  });
});

describe("app rail (T-014)", () => {
  it("sits beside every page except the queue and resume workspaces", () => {
    for (const p of ["/dashboard", "/matches", "/settings", "/applications/app-1", "/inbox"]) expect(railShown(p)).toBe(true);
    for (const p of ["/queue", "/resume", "/resume/profiles"]) expect(railShown(p)).toBe(false);
    expect(railShown("/resumes-other")).toBe(true);
  });
});
