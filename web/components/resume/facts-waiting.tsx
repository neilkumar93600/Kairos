"use client";

import Link from "next/link";
import type { Fact } from "@/hooks/use-profile";
import { Button } from "../shared/button";
import { HIT } from "./bits";

const SHOWN = 3;

/**
 * T-017.3: what stands between the user's upload and this resume. Facts from the upload that are not confirmed yet
 * (lines cite only confirmed facts, INV-2), and confirmed facts this resume does not carry yet. Renders nothing when
 * there are neither.
 */
export function FactsWaiting({
  waiting,
  addable,
  busy,
  saving = false,
  onConfirmAll,
  onAdd,
}: {
  /** Unconfirmed facts read from the user's resume that this resume does not cite. */
  waiting: Pick<Fact, "id" | "text">[];
  /** How many confirmed facts "Add" would place here. */
  addable: number;
  busy: "confirm" | "add" | null;
  /** An edit is not saved yet: Add waits, since it appends to the saved resume. */
  saving?: boolean;
  onConfirmAll: () => void;
  onAdd: () => void;
}) {
  if (!waiting.length && !addable) return null;
  const n = waiting.length;
  return (
    <section aria-label="Facts not on this resume yet" className="flex flex-col gap-4 glass-panel rounded-card px-4 py-3">
      {n ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <p id="waiting-note" className="text-sm text-ink">
              {n === 1 ? "1 fact from your resume is waiting." : `${n} facts from your resume are waiting.`} Confirm {n === 1 ? "it" : "them"} to add{" "}
              {n === 1 ? "it" : "them"} here.
            </p>
            <ul className="flex flex-col gap-1 text-sm text-body">
              {waiting.slice(0, SHOWN).map((f) => (
                <li key={f.id} title={f.text} className="truncate">
                  {f.text}
                </li>
              ))}
            </ul>
            <p className="text-sm text-body">
              {n > SHOWN ? `And ${n - SHOWN} more. ` : ""}
              <Link href="/profile#facts" className="font-medium text-ink underline underline-offset-3 hover:no-underline">
                Review them one by one
              </Link>
            </p>
          </div>
          <Button size="sm" variant="secondary" className={HIT} disabled={busy !== null} aria-describedby="waiting-note" onClick={onConfirmAll}>
            {busy === "confirm" ? "Confirming…" : n === 1 ? "Confirm it" : `Confirm all ${n}`}
          </Button>
        </div>
      ) : null}
      {addable ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p id="add-note" className="text-sm text-ink">
            {addable === 1 ? "1 fact you confirmed is" : `${addable} facts you confirmed are`} not on this resume yet. Your own edits stay as they are.
          </p>
          <Button size="sm" variant="secondary" className={HIT} disabled={busy !== null || saving} aria-describedby="add-note" onClick={onAdd}>
            {busy === "add" ? "Adding…" : addable === 1 ? "Add 1 newly confirmed fact" : `Add ${addable} newly confirmed facts`}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
