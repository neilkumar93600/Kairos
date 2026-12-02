"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, Copy, DownloadSimple, FileText, PencilSimpleLine, Target, Trash } from "@phosphor-icons/react";
import type { ResumeDetail, ResumeSummary } from "@auto-career/shared";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMatches } from "@/hooks/use-matches";
import { useMe } from "@/hooks/use-me";
import { useResumeDetail, useResumeLibraryActions, useResumes } from "@/hooks/use-resume";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { RetryNote } from "../dashboard/profile/fact-list";
import { Button } from "../shared/button";
import { EmptyEm, EmptyState } from "../shared/empty-state";
import { Field, Input, Select } from "../shared/field";
import { PageTitle } from "../shared/page-title";
import { Skeleton } from "../shared/skeleton";
import { tabList, tabTrigger } from "./bits";
import { ResumeDocument } from "./document";
import { PasteJob } from "./editor";
import { basesLike, cardActions, copyName, editedAgo, libraryError, subtitle, tailorHref, type Action } from "./library-model";
import { profileCount } from "./profiles-model";
import { BaseLoader, PrintCopy, TailorLoader } from "./workspace";
import "./resume.css";

/** `/resume` is the library; `?id=<resumeId>` edits one resume; `?job=<jobId>[&base=<resumeId>]` tailors for a job. */
export function ResumeHome() {
  const sp = useSearchParams();
  const job = sp.get("job");
  const id = sp.get("id");
  if (job) return <TailorLoader jobId={job} baseId={sp.get("base")} />;
  if (id) return <BaseLoader id={id} />;
  return <ResumeLibrary />;
}

type Tab = "base" | "tailored";

export function ResumeLibrary() {
  const base = useResumes("base");
  const tailored = useResumes("tailored");
  const me = useMe();
  const [tab, setTab] = useState<Tab>("base");
  const [tailorFrom, setTailorFrom] = useState<string | null | undefined>(undefined); // undefined: closed; null: no base picked
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printing, setPrinting] = useState<ResumeDetail | null>(null);

  // Download prints the same document the editor shows, under the browser's PDF save: one render path, so what you see
  // prints. flushSync puts the print copy in the page before the print dialog reads it.
  const print = (doc: ResumeDetail) => {
    const title = document.title;
    flushSync(() => setPrinting(doc));
    document.title = `${doc.contact.name || "Resume"} resume`;
    window.print();
    document.title = title;
    setPrinting(null);
  };

  const limit = me.data?.plan.resumeProfiles;
  const bases = base.data ?? [];

  return (
    <>
      <PageTitle
        title="Resumes"
        body="Base resumes hold your confirmed facts for one kind of role. A tailored copy rewords a base for one posting, and still cites only what you confirmed."
        action={
          limit !== undefined && base.data ? (
            <p className="text-sm text-body">
              {profileCount(bases)} of {limit} resume profile{limit === 1 ? "" : "s"} used.{" "}
              <Link href="/resume/profiles" className="font-medium whitespace-nowrap text-ink underline underline-offset-3 hover:no-underline">
                Manage profiles
              </Link>
            </p>
          ) : null
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        <StartCard
          icon={<FileText size={22} weight="light" />}
          title="Base resume"
          body="One per kind of role and level you are after. Most people need one or two. Kairos builds it from your confirmed facts, in your words."
          cta="New base resume"
          onClick={() => setCreating(true)}
        />
        <StartCard
          icon={<Target size={22} weight="light" />}
          title="Job-tailored resume"
          body="A copy of a base, reworded for one posting. Suggestions only rephrase facts you confirmed; nothing is added for you."
          cta="Tailor for a job"
          onClick={() => setTailorFrom(null)}
        />
      </div>

      {notice ? (
        <p role="alert" className="mt-6 text-sm text-bad">
          {notice}
        </p>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="mt-10 flex flex-col gap-6">
        <TabsList className={cn(tabList, "w-full sm:w-auto sm:self-start")}>
          <TabsTrigger value="base" className={cn(tabTrigger, "px-4")}>
            Base resumes
            {base.data ? <span className="text-faint tabular-nums">{base.data.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="tailored" className={cn(tabTrigger, "px-4")}>
            Job-tailored
            {tailored.data ? <span className="text-faint tabular-nums">{tailored.data.length}</span> : null}
          </TabsTrigger>
        </TabsList>
        {(["base", "tailored"] as const).map((k) => {
          const q = k === "base" ? base : tailored;
          return (
            <TabsContent key={k} value={k}>
              {q.isPending ? (
                <CardSkeletons />
              ) : q.error ? (
                <RetryNote error={q.error} onRetry={() => q.refetch()} />
              ) : !q.data.length ? (
                <EmptyState
                  icon={k === "base" ? FileText : Target}
                  title={k === "base" ? <>No <EmptyEm>base resume</EmptyEm> yet</> : <>No <EmptyEm>tailored copies</EmptyEm> yet</>}
                  body={
                    k === "base"
                      ? "Start one from your confirmed facts. You can add, reorder and reword every line after."
                      : "Pick a match or paste a posting, and Kairos makes a copy of a base resume for that job."
                  }
                  action={
                    <Button variant="secondary" onClick={() => (k === "base" ? setCreating(true) : setTailorFrom(null))}>
                      {k === "base" ? "New base resume" : "Tailor for a job"}
                    </Button>
                  }
                />
              ) : (
                <ul className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                  {q.data.map((r) => (
                    <ResumeCard
                      key={r.id}
                      r={r}
                      actions={cardActions(r, basesLike(bases, r))}
                      onTailor={() => setTailorFrom(r.id)}
                      onPrint={print}
                      onError={(e) => setNotice(libraryError(e))}
                    />
                  ))}
                </ul>
              )}
            </TabsContent>
          );
        })}
      </Tabs>

      <NewBaseDialog open={creating} onClose={() => setCreating(false)} />
      <TailorDialog bases={bases} from={tailorFrom} onClose={() => setTailorFrom(undefined)} />
      {printing ? <PrintCopy doc={printing} /> : null}
    </>
  );
}

function StartCard({ icon, title, body, cta, onClick }: { icon: ReactNode; title: string; body: string; cta: string; onClick: () => void }) {
  return (
    <section className="flex gap-4 rounded-card bg-surface p-5 shadow-edge sm:p-6">
      <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-pill bg-sunk text-icon">
        {icon}
      </span>
      <div className="flex min-w-0 flex-col items-start gap-2">
        <h2 className="text-[17px] font-medium text-ink">{title}</h2>
        <p className="max-w-[52ch] text-sm leading-relaxed text-body">{body}</p>
        <Button size="sm" variant="ghost" className="-ml-4 mt-1" onClick={onClick}>
          {cta}
          <ArrowRight size={16} weight="light" aria-hidden />
        </Button>
      </div>
    </section>
  );
}


/** The first page at card size. Decorative: the card's text says what it is. */
function Thumb({ id }: { id: string }) {
  const q = useResumeDetail(id);
  return (
    <div aria-hidden inert className="relative aspect-[8.5/11] w-[104px] shrink-0 overflow-hidden rounded-[6px] bg-surface shadow-edge sm:w-[132px]">
      {q.data ? (
        <div className="origin-top-left" style={{ width: 816, padding: "0.6in", transform: `scale(var(--thumb-scale))` }}>
          <ResumeDocument doc={q.data} />
        </div>
      ) : (
        <div className="flex flex-col gap-2 p-3">
          <Skeleton className="h-2 w-2/3" />
          <Skeleton className="h-1.5 w-full" />
          <Skeleton className="h-1.5 w-5/6" />
        </div>
      )}
    </div>
  );
}

function ResumeCard({
  r,
  actions,
  onTailor,
  onPrint,
  onError,
}: {
  r: ResumeSummary;
  actions: ReturnType<typeof cardActions>;
  onTailor: () => void;
  onPrint: (doc: ResumeDetail) => void;
  onError: (e: unknown) => void;
}) {
  const router = useRouter();
  const lib = useResumeLibraryActions();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<"download" | "duplicate" | null>(null);
  const titleId = useId();

  const download = async () => {
    setBusy("download");
    try {
      onPrint((await api<{ resume: ResumeDetail }>(`/resumes/${r.id}`)).resume);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };
  const duplicate = () => {
    setBusy("duplicate");
    lib.duplicate.mutate({ sourceId: r.id, name: copyName(r.name) }, { onSuccess: (made) => router.push(`/resume?id=${encodeURIComponent(made.id)}`), onError, onSettled: () => setBusy(null) });
  };

  return (
    <li aria-labelledby={titleId} className="flex gap-4 rounded-card bg-surface p-4 shadow-edge sm:gap-5 sm:p-5 [--thumb-scale:calc(104/816)] sm:[--thumb-scale:calc(132/816)]">
      <div className="flex shrink-0 flex-col gap-2">
        <Thumb id={r.id} />
        <p className="text-xs text-faint">{editedAgo(r.updatedAt)}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 id={titleId} className="text-[17px] leading-snug font-medium text-pretty text-ink">
            {r.name}
          </h3>
          <p className="text-sm text-body">{subtitle(r)}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-faint">
            {r.isDefault ? <span className="text-ink">Default</span> : null}
            {r.readOnly ? <span className="text-ink">Sent</span> : null}
            {r.matchScore !== null ? <span className="tabular-nums">Job match {r.matchScore}</span> : null}
            {r.checkScore !== null ? <span className="tabular-nums">Check {r.checkScore}</span> : null}
            {r.kind === "tailored" && r.baseName ? <span>From {r.baseName}</span> : null}
          </p>
        </div>
        <ul aria-label={`Actions for ${r.name}`} className="-ml-3 flex flex-col border-t border-line pt-2">
          <ActionRow a={actions.edit} icon={<PencilSimpleLine size={18} weight="light" />} label={r.kind === "tailored" ? "Edit copy" : "Edit"} />
          {actions.tailor ? <ActionRow a={actions.tailor} icon={<Target size={18} weight="light" />} label="Tailor to a job" onClick={onTailor} /> : null}
          <ActionRow a={actions.download} icon={<DownloadSimple size={18} weight="light" />} label={busy === "download" ? "Preparing…" : "Download PDF"} onClick={download} busy={busy !== null} />
          <ActionRow
            a={actions.duplicate}
            icon={<Copy size={18} weight="light" />}
            label={busy === "duplicate" ? "Duplicating…" : r.kind === "tailored" ? "Duplicate as base" : "Duplicate"}
            onClick={duplicate}
            busy={busy !== null}
          />
          <ActionRow a={actions.remove} icon={<Trash size={18} weight="light" />} label="Delete" onClick={() => setConfirmDelete(true)} />
        </ul>
      </div>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="gap-5 p-6 sm:max-w-md">
          <DialogTitle className="font-display text-[22px] leading-tight font-normal tracking-[-0.02em] text-ink">Delete “{r.name}”?</DialogTitle>
          <DialogDescription className="text-sm text-body">
            {r.kind === "base"
              ? "Copies tailored from it stay, and so do your facts. The resume itself cannot be brought back."
              : "Your base resume and your facts stay. Applications already sent keep the copy they were sent with."}
          </DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose render={<Button variant="ghost">Keep it</Button>} />
            <Button
              variant="danger"
              disabled={lib.remove.isPending}
              onClick={() => lib.remove.mutate(r.id, { onSuccess: () => setConfirmDelete(false), onError: (e) => (setConfirmDelete(false), onError(e)) })}
            >
              {lib.remove.isPending ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </li>
  );
}

const row =
  "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-input px-3 text-left text-[15px] text-ink transition-colors duration-300 ease-out hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:text-faint disabled:hover:bg-transparent";

/** One card action: a link, a button, or a switched-off button that says why. */
function ActionRow({ a, icon, label, onClick, busy }: { a: Action; icon: ReactNode; label: string; onClick?: () => void; busy?: boolean }) {
  const reasonId = useId();
  const glyph = <span aria-hidden className="text-icon">{icon}</span>;
  if (!a.ok)
    return (
      <li className="flex flex-col">
        <button type="button" disabled aria-describedby={reasonId} className={row}>
          {glyph}
          {label}
        </button>
        <p id={reasonId} className="px-3 pb-2 text-xs text-faint">
          {a.reason}
        </p>
      </li>
    );
  return (
    <li>
      {a.href ? (
        <Link href={a.href} className={row}>
          {glyph}
          {label}
        </Link>
      ) : (
        <button type="button" onClick={onClick} disabled={busy} className={row}>
          {glyph}
          {label}
        </button>
      )}
    </li>
  );
}

function CardSkeletons() {
  return (
    <div aria-busy="true" className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      <span role="status" className="sr-only">
        Loading your resumes
      </span>
      {[0, 1].map((i) => (
        <div key={i} className="flex gap-5 rounded-card bg-surface p-5 shadow-edge">
          <Skeleton className="aspect-[8.5/11] w-[104px] rounded-[6px] sm:w-[132px]" />
          <div className="flex flex-1 flex-col gap-3">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            {[0, 1, 2, 3].map((j) => (
              <Skeleton key={j} className="h-9 w-32" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const dialogTitle = "font-display text-[22px] leading-tight font-normal tracking-[-0.02em] text-ink";

/** A base resume from confirmed facts (POST /resumes from facts). Lines are the facts in the user's own words. */
function NewBaseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { createBase } = useResumeLibraryActions();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="gap-5 p-6 sm:max-w-md">
        <DialogTitle className={dialogTitle}>New base resume</DialogTitle>
        <DialogDescription className="text-sm text-body">Kairos lays out your confirmed facts as lines. Reword, reorder or hide any of them after.</DialogDescription>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            createBase.mutate(
              { name: name.trim(), targetRoles: role.trim() ? [role.trim()] : [] },
              { onSuccess: (made) => router.push(`/resume?id=${encodeURIComponent(made.id)}`) },
            );
          }}
        >
          <Field label="Name" htmlFor="nb-name" hint="For you only, for example “Backend, mid-level”.">
            <Input id="nb-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="Target role" htmlFor="nb-role" hint="Optional. The kind of job this resume is for.">
            <Input id="nb-role" maxLength={80} value={role} onChange={(e) => setRole(e.target.value)} />
          </Field>
          {createBase.error ? (
            <p role="alert" className="text-sm text-bad">
              {libraryError(createBase.error)}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose render={<Button variant="ghost" type="button">Cancel</Button>} />
            <Button type="submit" disabled={!name.trim() || createBase.isPending}>
              {createBase.isPending ? "Creating…" : "Create resume"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Pick the base, then a match or a posting link. The copy is made when the editor opens (POST /resumes/tailor). */
function TailorDialog({ bases, from, onClose }: { bases: ResumeSummary[]; from: string | null | undefined; onClose: () => void }) {
  const matches = useMatches();
  const [picked, setPicked] = useState<string>("");
  const open = from !== undefined;
  const baseId = picked || from || bases.find((b) => b.isDefault)?.id || bases[0]?.id || "";
  const withBase = (job: string) => tailorHref(job, baseId || null);
  const top = matches.data?.slice(0, 5);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setPicked("");
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-6 sm:max-w-lg">
        <DialogTitle className={dialogTitle}>Tailor for a job</DialogTitle>
        <DialogDescription className="text-sm text-body">Kairos copies the base, then suggests rewordings from your confirmed facts. Your base stays as it is.</DialogDescription>
        {bases.length > 1 ? (
          <Field label="Start from" htmlFor="tl-base">
            <Select id="tl-base" value={baseId} onChange={(e) => setPicked(e.target.value)}>
              {bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.isDefault ? " (default)" : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-ink">From your matches</h3>
          {top === undefined ? (
            <Skeleton className="h-14 w-full" />
          ) : top.length ? (
            <ul className="-mx-2 flex flex-col">
              {top.map((m) => (
                <li key={m.id}>
                  <Link href={withBase(m.job.id)} className="flex min-h-14 items-center justify-between gap-3 rounded-input px-2 py-2 transition-colors duration-300 ease-out hover:bg-sunk">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium text-ink">{m.job.title}</span>
                      <span className="block truncate text-sm text-faint">{m.company.name}</span>
                    </span>
                    {m.score !== null ? <span className="shrink-0 text-sm text-ink tabular-nums">Fit {m.score}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-body">No matches yet. Paste a posting link instead.</p>
          )}
        </div>
        <PasteJob base={baseId || null} />
        <div className="flex justify-end">
          <DialogClose render={<Button variant="ghost">Close</Button>} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

