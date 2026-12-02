import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PLANS } from "@auto-career/shared/plans";
import { CHECKOUT_OPEN, COMPARE_ROWS, PlanCompare, upgradeCopy } from "@/components/shared/upgrade-dialog";
import { balanceView } from "@/components/dashboard/billing/credit-ledger";

describe("upgrade dialog (T-016.8)", () => {
  it("says out of credits at zero, and not enough with the balance when some are left (U-01 to U-04)", () => {
    expect(upgradeCopy(0, 3).title).toBe("You are out of credits");
    expect(upgradeCopy(0, 3).body).toMatch(/^Approving needs one credit for each application that goes through\./);
    expect(upgradeCopy(2, 5)).toEqual({
      title: "Not enough credits for 5 applications",
      body: "You have 2 credits. Approve 2 now, or choose a plan to add more.",
    });
    expect(upgradeCopy(1, 1).title).toBe("Not enough credits for 1 application");
    expect(upgradeCopy(1, 4).body).toMatch(/^You have 1 credit\./);
  });

  it("reads every compared value from PLANS (INV-10)", () => {
    const out = renderToStaticMarkup(h(PlanCompare));
    for (const p of PLANS) {
      expect(out).toMatch(new RegExp(`<th scope="col" class="[^"]*">${p.name}</th>`));
      expect(out).toContain(p.applicationsPerCycle.toLocaleString("en-US"));
      if (p.id !== "free") expect(out).toContain(`$${p.priceUsd.month} per month`);
    }
    expect(out).toContain("One-time grant");
    const pro = PLANS.find((p) => p.id === "pro")!;
    expect(COMPARE_ROWS.find((r) => r.label === "Cloud applier")!.cell(pro)).toBe(pro.cloudApplier ? "Yes" : "No");
    expect(COMPARE_ROWS.find((r) => r.label === "Price")!.cell(PLANS[0])).toBe("Free");
  });

  it("never starts a checkout and types no price", () => {
    const src = readFileSync(new URL("../components/shared/upgrade-dialog.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/useBilling|checkout\.mutate|\/billing\/checkout/);
    expect(src).not.toMatch(/\$\d/);
    expect(src).toContain('href="/pricing"');
    expect(CHECKOUT_OPEN).toBe(false); // Stripe is off (LEDGER 2026-12-02); flipping this is a founder-approved change
  });
});

describe("billing balance view (T-016.8)", () => {
  it("shows one line and no chart for an account with no activity", () => {
    expect(balanceView({ inFlight: 0, entries: [{ reason: "free_grant" }] })).toEqual({ figures: false, chart: false });
  });
  it("shows the three figures only while credits are held, and the chart once anything was submitted", () => {
    expect(balanceView({ inFlight: 2, entries: [{ reason: "free_grant" }] })).toEqual({ figures: true, chart: false });
    expect(balanceView({ inFlight: 0, entries: [{ reason: "free_grant" }, { reason: "submission" }] })).toEqual({ figures: false, chart: true });
  });
});
