"use client";

import { useState } from "react";
import { X } from "@phosphor-icons/react";
import { PLANS, type Plan } from "@auto-career/shared/plans"; // not the barrel: it pulls in zod
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCredits } from "@/hooks/use-credits";
import { ButtonLink } from "./button";

/**
 * Checkout stays closed while Stripe is off (founder, LEDGER 2026-12-02). While false, nothing in the app starts a
 * checkout and the "Checkout is not open yet" footnote shows.
 * ponytail: a constant, not an env flag; flip it in the change that turns Stripe on and wires checkout here.
 */
export const CHECKOUT_OPEN = false;

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Title and body for the dialog (copy deck U-01 to U-04). `available` comes from GET /credits, never computed here. */
export function upgradeCopy(available: number, needed: number) {
  if (available <= 0)
    return {
      title: "You are out of credits",
      body: "Approving needs one credit for each application that goes through. Choose a plan to add more.",
    };
  return {
    title: `Not enough credits for ${plural(needed, "application", "applications")}`,
    body: `You have ${plural(available, "credit", "credits")}. Approve ${available.toLocaleString("en-US")} now, or choose a plan to add more.`,
  };
}

const yesNo = (on: boolean) => (on ? "Yes" : "No");

/** Comparison rows (U-06 to U-10). Every value is read from PLANS (INV-10); no plan number is typed here. */
export const COMPARE_ROWS: { label: string; cell: (p: Plan) => string }[] = [
  { label: "Price", cell: (p) => (p.id === "free" ? "Free" : `$${p.priceUsd.month} per month`) },
  { label: "Applications per 30 days", cell: (p) => p.applicationsPerCycle.toLocaleString("en-US") },
  { label: "Resume profiles", cell: (p) => p.resumeProfiles.toLocaleString("en-US") },
  { label: "Cloud applier", cell: (p) => yesNo(p.cloudApplier) },
  { label: "Faster job checks", cell: (p) => yesNo(p.priorityPolling) },
];

/** Plans side by side. Free's allowance carries "One-time grant" (U-11): it is granted once, not every 30 days. */
export function PlanCompare() {
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full table-fixed border-collapse text-left text-[13px] sm:text-sm">
        <caption className="sr-only">Plans compared</caption>
        <thead>
          <tr>
            <td className="w-[33%] sm:w-[30%]" />
            {PLANS.map((p) => (
              <th key={p.id} scope="col" className="px-1 pb-2 align-bottom font-medium text-ink sm:px-2">
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARE_ROWS.map((row) => (
            <tr key={row.label} className="border-t border-line">
              <th scope="row" className="py-2.5 pr-1 align-top font-normal text-body hyphens-auto sm:pr-2">
                {row.label}
              </th>
              {PLANS.map((p) => (
                <td key={p.id} className="px-1 py-2.5 align-top break-words text-ink tabular-nums sm:px-2">
                  {row.cell(p)}
                  {p.id === "free" && row.label === "Applications per 30 days" ? (
                    <span className="block text-xs text-faint">One-time grant</span>
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Out-of-credits dialog (audit #5, copy U-01 to U-16). Base UI Dialog: focus trap, Escape and outside click close,
 * the title labels it and the body describes it. The only way forward is "See plans" to /pricing; no checkout call.
 * `needed` is how many applications the user tried to approve.
 */
export function UpgradeDialog({ open, onClose, needed = 1 }: { open: boolean; onClose: () => void; needed?: number }) {
  const { data } = useCredits();
  const copy = upgradeCopy(data?.available ?? 0, needed);
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-5 sm:max-w-xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <DialogTitle className="font-display text-[22px] leading-tight font-normal tracking-[-0.02em] text-ink">{copy.title}</DialogTitle>
          <DialogClose
            aria-label="Close"
            className="relative -mt-1 -mr-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink hover:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink after:absolute after:-inset-1"
          >
            <X size={18} weight="light" aria-hidden="true" />
          </DialogClose>
        </div>
        <div className="flex flex-col gap-1.5">
          <DialogDescription className="text-sm text-body">{copy.body}</DialogDescription>
          <p className="text-sm text-body">Nothing is charged for a failed submit.</p>
        </div>
        <PlanCompare />
        {CHECKOUT_OPEN ? null : <p className="text-xs text-faint">Plans are listed for comparison. Checkout is not open yet.</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose className="h-11 cursor-pointer rounded-pill px-5 text-[15px] font-medium text-ink hover:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink">
            Not now
          </DialogClose>
          <ButtonLink href="/pricing">See plans</ButtonLink>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * For callers such as the queue's send controls (T-016.7): `const upgrade = useUpgradeDialog();` render
 * `{upgrade.dialog}` once, then `upgrade.open(selected)` on a 402 or when the selection is more than the balance.
 */
export function useUpgradeDialog() {
  const [state, setState] = useState({ open: false, needed: 1 });
  return {
    open: (needed = 1) => setState({ open: true, needed }),
    // `needed` is kept while the dialog animates out, so the title does not change as it closes.
    dialog: <UpgradeDialog open={state.open} needed={state.needed} onClose={() => setState((s) => ({ ...s, open: false }))} />,
  };
}
