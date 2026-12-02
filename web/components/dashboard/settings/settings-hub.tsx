"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CaretRight } from "@phosphor-icons/react";
import { useLinkedAccounts } from "@/hooks/use-linked-accounts";
import { useMe } from "@/hooks/use-me";
import { useFacts, useProfile } from "@/hooks/use-profile";
import { useBaseResumes } from "@/hooks/use-resume";
import { isExtensionInstalled } from "@/lib/extension";
import { profileCount } from "../../resume/profiles-model";
import { PageTitle } from "../../shared/page-title";
import { Skeleton } from "../../shared/skeleton";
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
} from "./hub-status";

/** A row's status: the line, `undefined` while loading, `null` when its query failed. */
type Status = string | undefined | null;
type Row = { title: string; href: string; status: Status };
type Section = { label: string; rows: Row[] };

/** Status from a query: loading, failed, or the line. */
function from<T>(q: { data: T | undefined; error: unknown }, line: (d: T) => string): Status {
  return q.error ? null : q.data === undefined ? undefined : line(q.data);
}

function useExtensionInstalled() {
  const [installed, setInstalled] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let live = true;
    isExtensionInstalled().then((ok) => live && setInstalled(ok));
    return () => {
      live = false;
    };
  }, []);
  return installed;
}

/**
 * /settings (T-014): one page that lists every account setting with its live status, each row opening the page that
 * changes it. Pattern borrowed from Tsenta's settings (grouped rows, a status line, an arrow); look and words are ours.
 */
export function SettingsHub() {
  const me = useMe();
  const profile = useProfile();
  const facts = useFacts();
  const bases = useBaseResumes();
  const accounts = useLinkedAccounts();
  const installed = useExtensionInstalled();

  const left: Section[] = [
    {
      label: "How Kairos applies",
      rows: [
        { title: "Rules and preferences", href: "/preferences", status: from(profile, (p) => rulesStatus(p.preferences)) },
        { title: "Approval", href: "/queue", status: from(me, (m) => approvalStatus(m.plan)) },
        {
          title: "Resumes",
          href: "/resume",
          status: me.error || bases.error ? null : me.data && bases.data ? resumesStatus(profileCount(bases.data), me.data.plan.resumeProfiles) : undefined,
        },
      ],
    },
    {
      label: "About you",
      rows: [
        { title: "Profile and facts", href: "/profile#facts", status: from(facts, factsStatus) },
        { title: "Contact details", href: "/profile", status: from(profile, contactStatus) },
      ],
    },
  ];
  const right: Section[] = [
    {
      label: "Connections",
      rows: [
        { title: "Chrome extension", href: "/settings/extension", status: installed === undefined ? undefined : extensionStatus(installed) },
        { title: "Reply forwarding", href: "/settings/forwarding", status: from(me, (m) => forwardingStatus(m.forwardingAddress)) },
        { title: "Sign-in methods", href: "/settings/sign-in", status: from(accounts, signInStatus) },
      ],
    },
    { label: "Plan", rows: [{ title: "Plan and billing", href: "/billing", status: from(me, (m) => planStatus(m.plan, m.credits.available)) }] },
    { label: "Account", rows: [{ title: "Sign out or delete account", href: "/settings/account", status: from(me, (m) => `Signed in as ${m.user.email}`) }] },
  ];

  return (
    <>
      <PageTitle title="Settings" body={me.data ? `${me.data.user.name} · ${me.data.user.email}` : undefined} />
      {/* Container query: two columns only when the content area (not the viewport) has room beside the rail. */}
      <div className="@container max-w-5xl">
        <div className="grid items-start gap-8 @2xl:grid-cols-2 @2xl:gap-6">
          {[left, right].map((col, i) => (
            <div key={i} className="flex flex-col gap-8">
              {col.map((s) => (
                <SectionList key={s.label} section={s} />
              ))}
            </div>
          ))}
        </div>
        <p className="mt-10 flex gap-2 text-sm text-faint">
          <Link href="/privacy" className="underline-offset-4 hover:text-ink hover:underline">
            Privacy
          </Link>
          <span aria-hidden>·</span>
          <Link href="/terms" className="underline-offset-4 hover:text-ink hover:underline">
            Terms
          </Link>
        </p>
      </div>
    </>
  );
}

function SectionList({ section }: { section: Section }) {
  const id = `settings-${section.label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="px-1 text-[13px] leading-5 text-faint">
        {section.label}
      </h2>
      <ul className="glass-panel flex flex-col rounded-card p-2">
        {section.rows.map((r) => (
          <li key={r.title} className="not-first:border-t not-first:border-line">
            <Link
              href={r.href}
              className="flex min-h-16 items-center gap-4 rounded-input px-4 py-3 transition-colors duration-300 ease-out hover:bg-sunk/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-medium text-ink">{r.title}</span>
                {r.status === undefined ? (
                  <Skeleton className="my-0.5 h-4 w-40 max-w-full" />
                ) : (
                  <span className="text-sm text-pretty text-body">{r.status ?? "Could not load, open it to see"}</span>
                )}
              </span>
              <CaretRight aria-hidden size={16} weight="light" className="shrink-0 text-icon" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
