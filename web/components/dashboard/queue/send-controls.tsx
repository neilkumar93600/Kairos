"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import type { SubmitChannel } from "@auto-career/shared";
import { useApplicationActions } from "@/hooks/use-applications";
import { ApiError } from "@/lib/api";
import { useUpgradeDialog } from "../../shared/upgrade-dialog";
import { Button } from "../../shared/button";
import { Select } from "../../shared/field";

/** Inline text link (DESIGN.md: ink, 1px underline at 3px offset, never coloured). */
export const inlineLink =
  "text-ink underline decoration-1 underline-offset-[3px] hover:decoration-2 active:text-body focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink";

/** Sticky action bars sit above the phone tab bar; the dashboard layout sets --app-tabbar-h (0 from lg). */
export const stickyAboveTabBar = "bottom-[var(--app-tabbar-h,0px)]";

export const CHANNEL_LABEL: Record<SubmitChannel, string> = { extension: "the extension", cloud: "the cloud" };

export function apiMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

/** Who sends approved drafts. The cloud applier is Pro and Max only; the API enforces it as well (403). */
export function ChannelSelect({
  id,
  value,
  onChange,
  cloudAllowed,
  disabled,
}: {
  id: string;
  value: SubmitChannel;
  onChange: (c: SubmitChannel) => void;
  cloudAllowed: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <label htmlFor={id} className="shrink-0 text-sm text-body">
        Send with
      </label>
      <Select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as SubmitChannel)} className="h-11 w-auto min-w-0 flex-1">
        <option value="extension">Extension</option>
        <option value="cloud" disabled={!cloudAllowed}>
          {cloudAllowed ? "Cloud" : "Cloud (Pro and Max)"}
        </option>
      </Select>
    </div>
  );
}

/** 402 not enough credits: the plan comparison opens on request (UpgradeDialog, never checkout); Billing stays linked. */
function OutOfCredits({ message }: { message: string }) {
  const upgrade = useUpgradeDialog();
  return (
    <p role="alert" className="text-sm text-bad">
      Not approved. {message}.{" "}
      <button type="button" className={inlineLink} onClick={() => upgrade.open()}>
        Compare plans
      </button>{" "}
      or{" "}
      <Link href="/billing" className={inlineLink}>
        open Billing
      </Link>
      {upgrade.dialog}
    </p>
  );
}

/** Approve failures said plainly, with the way out: 402 not enough credits, 403 cloud plan. */
export function ApproveError({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  if (e?.status === 402) return <OutOfCredits message={e.message} />;
  if (e?.status === 403 && e.code === "forbidden") {
    return (
      <p role="alert" className="text-sm text-bad">
        Not approved. {e.message}.{" "}
        <Link href="/billing" className={inlineLink}>
          Upgrade your plan
        </Link>
      </p>
    );
  }
  return (
    <p role="alert" className="text-sm text-bad">
      {apiMessage(error, "Could not approve. Try again.")}
    </p>
  );
}

/**
 * Success toast for an approve. Pass what the server moved (`approved.length`), not what was asked for; drafts it
 * left behind are still being prepared, so 0 shows nothing. Errors stay inline in ApproveError.
 */
export function toastApproved(count: number, channel: SubmitChannel) {
  if (!count) return;
  const one = count === 1;
  toast.success(one ? "Draft approved" : `${count} drafts approved`, {
    description:
      channel === "cloud"
        ? one
          ? "The cloud applier sends it, and the receipt appears in Applications."
          : "The cloud applier sends them, and each receipt appears in Applications."
        : one
          ? "It waits in the extension side panel until you press Send."
          : "They wait in the extension side panel until you press Send.",
  });
}

/** Withdraw with a second press to confirm. Drafts and approved applications can be withdrawn until they are sent. */
export function WithdrawButton({ id, noun }: { id: string; noun: string }) {
  const { withdraw } = useApplicationActions();
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <Button variant="ghost" className="-ml-5 text-bad" onClick={() => setAsking(true)}>
        Withdraw this {noun}
      </Button>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-ink">Withdraw this {noun}? It will not be sent, and no credit is used.</p>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          className="text-bad"
          disabled={withdraw.isPending}
          // mutateAsync, not mutate callbacks: the refetch after a withdraw can unmount this button first, and
          // per-call callbacks then never run. A failure is ignored here because withdraw.error shows it below.
          onClick={() =>
            withdraw.mutateAsync(id).then(
              () => toast.success("Withdrawn", { description: `This ${noun} will not be sent, and no credit is used.` }),
              () => {},
            )
          }
        >
          {withdraw.isPending ? "Withdrawing…" : "Yes, withdraw"}
        </Button>
        <Button variant="ghost" disabled={withdraw.isPending} onClick={() => setAsking(false)}>
          Keep it
        </Button>
      </div>
      {withdraw.error ? (
        <p role="alert" className="text-sm text-bad">
          {apiMessage(withdraw.error, "Could not withdraw. Try again.")}
        </p>
      ) : null}
    </div>
  );
}
