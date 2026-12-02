"use client";

import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import type { ApplicationStatus } from "@auto-career/shared";
import { useApplications, type ApplicationRow } from "@/hooks/use-applications";
import { Skeleton } from "../../shared/skeleton";

const GROUPS: { title: string; note: string; href: string; statuses: ApplicationStatus[] }[] = [
  { title: "Waiting for your review", note: "Drafts you have not approved. Nothing is sent until you do.", href: "/queue", statuses: ["draft"] },
  { title: "Up next", note: "Approved and on their way to the employer's form.", href: "/applications?status=approved", statuses: ["approved", "submitting"] },
  { title: "Applied", note: "Sent, with a receipt.", href: "/applications?status=submitted", statuses: ["submitted"] },
];

const SHOWN = 2;

/** Where prepared applications stand, each group linking to where it is handled (T-012; in the app rail since T-014). */
export function JobsRail() {
  const { data, isLoading } = useApplications();
  return (
    <section aria-label="Your applications" className="glass-panel flex flex-col rounded-card p-2">
      {GROUPS.map((g) => {
        const rows = (data ?? []).filter((a) => g.statuses.includes(a.status));
        return (
          <Link
            key={g.title}
            href={g.href}
            className="group flex flex-col gap-1.5 rounded-input p-3 transition-colors duration-300 ease-out hover:bg-sunk/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink not-first:rounded-t-none not-first:border-t not-first:border-line"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-ink">{g.title}</span>
              <span className="flex items-center gap-1 text-sm text-faint tabular-nums">
                {isLoading ? <Skeleton className="h-4 w-5" /> : rows.length}
                <CaretRight aria-hidden size={14} weight="light" className="text-icon" />
              </span>
            </span>
            {rows.length ? <Titles rows={rows} /> : <span className="text-sm text-faint">{g.note}</span>}
          </Link>
        );
      })}
    </section>
  );
}

function Titles({ rows }: { rows: ApplicationRow[] }) {
  const more = rows.length - SHOWN;
  return (
    <span className="flex flex-col gap-0.5">
      {rows.slice(0, SHOWN).map((a) => (
        <span key={a.id} className="truncate text-sm text-body">
          {a.job.title} <span className="text-faint">· {a.company.name}</span>
        </span>
      ))}
      {more > 0 ? <span className="text-sm text-faint">and {more} more</span> : null}
    </span>
  );
}
