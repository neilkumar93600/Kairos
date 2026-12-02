"use client";

import { useId, useState } from "react";
import { CaretLineLeft, CaretLineRight, Check, ListChecks, SquaresFour, Target } from "@phosphor-icons/react";
import type { JobFit } from "@auto-career/shared";
import type { Fact } from "@/hooks/use-profile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Button } from "../shared/button";
import { EmptyEm, EmptyState } from "../shared/empty-state";
import { Textarea } from "../shared/field";
import { StatusWord, type StatusTone } from "../shared/status";
import { ConfirmFacts, FactChips, HIT, IconButton, InlineError, NewFactNote, Rail, tabList, tabTrigger } from "./bits";
import { ResumeDocument } from "./document";
import { ACCENTS, DEFAULT_TEMPLATE, TEMPLATES, addKeyword, keywordPlan, unconfirmedIds, visibleLines, type FactMap } from "./model";
import { useWs } from "./workspace";

const NO_FACTS: FactMap = new Map();
const numeral = "font-display text-[48px] leading-none tracking-[-0.045em] text-ink tabular-nums slashed-zero";

/** Right panel: the Resume check and Job match. From 1280 it folds to a rail that still shows both numbers. */
export function RightPanel() {
  const ws = useWs();
  const show = (t: typeof ws.rightTab) => {
    ws.setRightTab(t);
    ws.setSide("right", true);
  };
  const matchScore = ws.mode === "tailor" && ws.fit ? ws.fit.score : undefined;
  if (ws.folded.right)
    return (
      <Rail
        label="Check and job match panel"
        items={[
          { label: "Open the side panel", short: "Open", icon: <CaretLineLeft size={20} weight="light" />, onClick: () => ws.setSide("right", true) },
          { label: "Templates", short: "Styles", icon: <SquaresFour size={20} weight="light" />, onClick: () => show("templates") },
          { label: ws.check.score === null ? "Score, none yet" : `Score, ${ws.check.score} of 100`, short: "Score", icon: <ListChecks size={20} weight="light" />, note: ws.check.score ?? "…", onClick: () => show("check") },
          { label: matchScore === undefined ? "Job match" : `Job match, ${matchScore} of 100`, short: "Match", icon: <Target size={20} weight="light" />, note: matchScore, onClick: () => show("match") },
        ]}
      />
    );
  return (
    <section aria-labelledby="right-title" className="flex min-h-0 flex-1 flex-col glass-panel rounded-card">
      <h2 id="right-title" className="sr-only">
        Templates, score and job match
      </h2>
      <Tabs value={ws.rightTab} onValueChange={(v) => ws.setRightTab(v as typeof ws.rightTab)} className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="flex items-center gap-1 border-b border-line p-3">
          <IconButton label="Fold the side panel" className="max-xl:hidden" onClick={() => ws.setSide("right", false)}>
            <CaretLineRight size={20} weight="light" />
          </IconButton>
          <TabsList className={tabList}>
            <TabsTrigger value="templates" className={tabTrigger}>
              Templates
            </TabsTrigger>
            <TabsTrigger value="check" className={tabTrigger}>
              Score
            </TabsTrigger>
            <TabsTrigger value="match" className={tabTrigger}>
              Job match
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="templates" className="relative min-h-0 flex-1 overflow-y-auto p-4">
          <TemplatesTab />
        </TabsContent>
        <TabsContent value="check" className="relative min-h-0 flex-1 overflow-y-auto p-4">
          <CheckTab />
        </TabsContent>
        <TabsContent value="match" className="relative min-h-0 flex-1 overflow-y-auto p-4">
          <MatchTab />
        </TabsContent>
      </Tabs>
    </section>
  );
}

/**
 * Templates (shared TEMPLATE_IDS): each a one-column page of real text, so all read the same to a tracking system. The
 * applier sends the Classic layout whatever is picked here (PRD 7.1); the pick shapes the PDF you download.
 */
function TemplatesTab() {
  const { doc, commit } = useWs();
  const current = doc.templateId ?? DEFAULT_TEMPLATE;
  const accent = doc.accent ?? null;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-body">Every template is one column of plain text. Applications Kairos sends use Classic; your pick here changes the PDF you download.</p>
      <fieldset>
        <legend className="pb-3 text-[15px] font-medium text-ink">Template</legend>
        <div className="grid grid-cols-2 gap-3">
          {TEMPLATES.map((t) => (
            <label key={t.id} className="group flex cursor-pointer flex-col gap-2">
              <input
                type="radio"
                name="template"
                value={t.id}
                checked={current === t.id}
                onChange={() => commit((d) => ({ ...d, templateId: t.id }))}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className="relative aspect-[8.5/11] overflow-hidden rounded-[6px] bg-surface shadow-edge transition-shadow duration-300 ease-out group-hover:shadow-[inset_0_0_0_1px_var(--rule)] peer-checked:shadow-[inset_0_0_0_2px_var(--ink)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink"
              >
                <span className="absolute top-0 left-0 block origin-top-left [zoom:0.19]" style={{ width: 816, padding: "0.6in" }}>
                  <ResumeDocument doc={{ ...doc, templateId: t.id }} />
                </span>
              </span>
              <span className="flex flex-col">
                <span className="text-sm font-medium text-ink">{t.name}</span>
                <span className="text-xs text-faint">{t.note}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={current === "minimal"} className="disabled:opacity-60">
        <legend className="pb-1 text-[15px] font-medium text-ink">Heading colour</legend>
        <p className="pb-3 text-sm text-faint">{current === "minimal" ? "Minimal prints in ink only." : "Colours the name and section headings on the page."}</p>
        <div className="flex flex-wrap gap-1">
          {ACCENTS.map((a) => (
            <label key={a.name} title={a.name} className="relative flex size-11 cursor-pointer items-center justify-center rounded-pill">
              <input
                type="radio"
                name="accent"
                value={a.value ?? ""}
                checked={accent === a.value}
                onChange={() => commit((d) => ({ ...d, accent: a.value }))}
                aria-label={a.name}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className="size-7 rounded-pill shadow-edge peer-checked:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--ink)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ink"
                style={{ background: a.value ?? "var(--ink)" }}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/** One headline number of the Score tab. */
function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-input bg-sunk/70 p-3">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="text-[17px] font-medium text-ink tabular-nums">{value}</dd>
      <dd className="text-xs text-body">{note}</dd>
    </div>
  );
}

/** Score (truth rule 5): plain checks computed here from the document, each named with what it flags. */
function CheckTab() {
  const { check, jump } = useWs();
  const s = check.stats;
  const pct = (x: { done: number; of: number }) => (x.of ? `${Math.round((x.done / x.of) * 100)}%` : "None yet");
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Completion" value={pct(s.completion)} note={`${s.completion.done} of ${s.completion.of} contact fields and sections filled`} />
        <Stat label="Cited lines" value={s.cited ? `${s.cited.done} of ${s.cited.of}` : "…"} note="Lines resting on facts you confirmed" />
        <Stat label="Length" value={s.pages === null ? "…" : s.pages === 1 ? "1 page" : `${s.pages} pages`} note="At US Letter, as it prints" />
        <Stat label="With a number" value={`${s.metrics.done} of ${s.metrics.of}`} note="Experience and project lines" />
      </dl>
      <div className="flex flex-col gap-2">
        <h3 className="text-[15px] font-medium text-ink">Resume check</h3>
        {check.score === null ? (
          <p className="text-sm text-body">{check.basis}.</p>
        ) : (
          <>
            <p className="flex items-baseline gap-2">
              <span className={numeral}>{check.score}</span>
              <span className="text-sm text-faint">of 100</span>
            </p>
            <p className="text-sm text-body">{check.basis}. The same document always gets the same result.</p>
          </>
        )}
      </div>
      <ul className="flex flex-col">
        {check.checks.map((c) => {
          const tone: StatusTone = c.status === "pass" ? "positive" : c.status === "fail" ? "warn" : "neutral";
          return (
            <li key={c.id} className="flex flex-col gap-1.5 border-t border-line py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[15px] text-ink">{c.label}</p>
                <StatusWord tone={tone} className="pt-0.5">
                  {c.status === "pass" ? "Passes" : c.status === "fail" ? "To fix" : c.status === "pending" ? "Checking" : "Not yet"}
                </StatusWord>
              </div>
              <p className="text-sm text-body">{c.detail}</p>
              {c.status === "fail" && c.targets.length ? (
                <ul className="flex flex-col" aria-label={`Flagged by: ${c.label}`}>
                  {c.targets.slice(0, 8).map((t) => (
                    <li key={t.label}>
                      {t.lineId || t.sectionId || t.contact ? (
                        <button
                          type="button"
                          onClick={() => jump(t)}
                          className="min-h-11 cursor-pointer py-2 text-left text-sm text-ink underline decoration-1 underline-offset-3 transition-colors duration-300 ease-out hover:no-underline"
                        >
                          {t.label}
                        </button>
                      ) : (
                        <p className="py-1 text-sm text-faint">{t.label}</p>
                      )}
                    </li>
                  ))}
                  {c.targets.length > 8 ? <li className="py-1 text-sm text-faint">and {c.targets.length - 8} more</li> : null}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const BAND: Record<NonNullable<JobFit["band"]>, { label: string; tone: StatusTone }> = {
  great: { label: "Great match", tone: "positive" },
  fair: { label: "Fair match", tone: "open" },
  poor: { label: "Poor match", tone: "warn" },
};
const REQ: Record<JobFit["requirements"][number]["status"], { label: string; tone: StatusTone }> = {
  covered: { label: "Covered", tone: "positive" },
  unconfirmed: { label: "Unconfirmed", tone: "open" },
  missing: { label: "Missing", tone: "neutral" },
};

/**
 * Job match (truth rule 5): the backend's deterministic coverage score with its band and four categories, then the
 * posting's requirements and keywords. It counts confirmed facts only and is never presented as a forecast.
 */
function MatchTab() {
  const ws = useWs();
  if (ws.mode === "base" || !ws.fit)
    return (
      <EmptyState
        flat
        icon={Target}
        title={<>Pick a <EmptyEm>target job</EmptyEm></>}
        body="Job match compares this resume with one posting, using confirmed facts only. Choose a match or paste a job link."
        action={
          <Button
            size="sm"
            variant="secondary"
            className={HIT}
            onClick={() => {
              ws.openLeft("editor");
              ws.setOpenItems([...new Set([...ws.openItems, "target"])]);
            }}
          >
            Pick a target job
          </Button>
        }
      />
    );
  const fit = ws.fit;
  const facts = ws.facts ?? NO_FACTS;
  const lines = visibleLines(ws.doc);
  const text = lines.map((l) => l.line.text.toLowerCase()).join("\n");
  const linesCiting = (ids: string[]) => lines.filter((l) => l.line.factIds.some((f) => ids.includes(f))).map((l) => l.line.id);
  const skills = ws.doc.sections.find((s) => s.kind === "skills");
  const plans = fit.keywords.map((k) => ({ k, plan: keywordPlan(k, text, facts) }));
  const covered = plans.filter((p) => p.plan.kind === "in_resume").length;

  return (
    <div className="flex flex-col gap-7">
      <section aria-labelledby="fit-score" className="flex flex-col gap-2">
        <h3 id="fit-score" className="text-[15px] font-medium text-ink">
          Job match
        </h3>
        <p className="text-sm text-body">
          {fit.title} at {fit.company}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className={numeral}>{fit.score}</span>
          <span className="text-sm text-faint">of 100</span>
          {fit.band ? <StatusWord tone={BAND[fit.band].tone}>{BAND[fit.band].label}</StatusWord> : null}
        </div>
        {fit.categories?.length ? (
          <>
            <dl className="mt-2 flex flex-col">
              {fit.categories.map((c) => {
                // The backend leaves a category it could not evaluate out of the total: points 0 with a reason.
                const excluded = c.points === 0 && c.reason !== null;
                return (
                  <div key={c.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-line py-2.5">
                    <dt className="text-sm text-ink">{c.name}</dt>
                    <dd className={cn("text-sm tabular-nums", excluded ? "text-faint" : "text-ink")}>{excluded ? "Not scored" : `${c.points} of ${c.max}`}</dd>
                    {c.reason ? <dd className="col-span-2 text-sm text-faint">{c.reason}</dd> : null}
                  </div>
                );
              })}
            </dl>
            {fit.categories.some((c) => c.points === 0 && c.reason !== null) ? (
              <p className="text-sm text-faint">A category that is not scored leaves the total. It does not count against you.</p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-body">{fit.basis}</p>
        )}
        <p className="text-sm text-faint">Counts your confirmed facts and this resume. An unconfirmed fact counts for nothing until you confirm it.</p>
      </section>

      <section aria-labelledby="fit-reqs" className="flex flex-col gap-4">
        <h3 id="fit-reqs" className="text-[15px] font-medium text-ink">
          Requirements
        </h3>
        {[true, false].map((required) => {
          const list = fit.requirements.filter((r) => r.required === required);
          if (!list.length) return null;
          return (
            <div key={String(required)} className="flex flex-col">
              <h4 className="pb-2 text-sm font-medium text-ink">
                {required ? "Required" : "Preferred"}{" "}
                <span className="font-normal text-faint">
                  {list.filter((r) => r.status === "covered").length} of {list.length} covered
                </span>
              </h4>
              <ul className="flex flex-col">
                {list.map((r) => {
                  const cited = linesCiting(r.factIds);
                  return (
                    <li key={r.id} className="flex flex-col gap-2 border-t border-line py-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-[15px] text-ink">{r.text}</p>
                        <StatusWord tone={REQ[r.status].tone} className="pt-0.5">
                          {REQ[r.status].label}
                        </StatusWord>
                      </div>
                      {r.factIds.length ? <FactChips ids={r.factIds} /> : null}
                      {r.status === "covered" ? (
                        cited.length ? (
                          <Button size="sm" variant="ghost" className={cn(HIT, "-ml-4 self-start")} onClick={() => ws.showLines(cited)}>
                            Show {cited.length === 1 ? "the line" : `${cited.length} lines`} in the preview
                          </Button>
                        ) : (
                          <p className="text-sm text-faint">No line cites it yet. Add one in Editor.</p>
                        )
                      ) : r.status === "unconfirmed" ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <ConfirmFacts ids={unconfirmedIds(r.factIds, facts)} label="Confirm" />
                          <p className="text-sm text-faint">A fact exists; it counts once you confirm it.</p>
                        </div>
                      ) : (
                        <NoteFact cta="If this is true, add it as a fact" placeholder={r.text} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      <section aria-labelledby="fit-kw" className="flex flex-col gap-2">
        <h3 id="fit-kw" className="text-[15px] font-medium text-ink">
          Keywords from the posting
        </h3>
        <p className="text-sm text-body">
          <span className="font-medium text-ink tabular-nums">
            {covered} of {plans.length}
          </span>{" "}
          in this resume. Kairos adds a keyword only when a fact you confirmed backs it.
        </p>
        <ul className="flex flex-col">
          {plans.map(({ k, plan }) => {
            const inResume = plan.kind === "in_resume";
            return (
              <li key={k.term} className="flex flex-col gap-2 border-t border-line py-3">
                <div className="flex items-center gap-3">
                  <span aria-hidden className={cn("flex size-5 shrink-0 items-center justify-center border", inResume ? "border-ink bg-ink text-on-action" : "border-rule")}>
                    {inResume ? <Check size={12} weight="bold" /> : null}
                  </span>
                  <p className="min-w-0 flex-1 text-[15px] text-ink">{k.term}</p>
                  {inResume ? <StatusWord tone="positive">In resume</StatusWord> : plan.kind === "not_in_facts" ? <StatusWord tone="neutral">Not in your facts</StatusWord> : null}
                </div>
                {plan.kind === "add" ? (
                  <div className="flex flex-col gap-2">
                    <FactChips ids={plan.factIds} />
                    <Button size="sm" variant="secondary" className={cn(HIT, "self-start")} disabled={!skills} onClick={() => skills && ws.commit((d) => addKeyword(d, skills.id, k.term, plan))}>
                      Add to skills<span className="sr-only">: {k.term}</span>
                    </Button>
                  </div>
                ) : plan.kind === "confirm" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <ConfirmFacts ids={unconfirmedIds(plan.factIds, facts)} label="Confirm the fact" />
                    <p className="text-sm text-faint">Then you can add it to skills.</p>
                  </div>
                ) : plan.kind === "not_in_facts" ? (
                  <NoteFact cta="Add it as a fact, if it is true" placeholder={`Where you have used ${k.term}`} />
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** Adds a fact in the user's words (POST /profile/facts), unconfirmed until they confirm it. */
function NoteFact({ cta, placeholder }: { cta: string; placeholder: string }) {
  const ws = useWs();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [made, setMade] = useState<Fact | null>(null);
  if (made) return <NewFactNote fact={made} />;
  if (!open)
    return (
      <Button size="sm" variant="ghost" className={cn(HIT, "-ml-4 self-start")} onClick={() => setOpen(true)}>
        {cta}
      </Button>
    );
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setMade(await ws.newFact("skill", text.trim()));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        In your words
      </label>
      <Textarea id={id} rows={2} maxLength={500} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} className="min-h-16 field-sizing-content" autoFocus />
      <p className="text-sm text-faint">Saved as a fact, unconfirmed until you confirm it.</p>
      {error ? <InlineError error={error} onRetry={submit} /> : null}
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" className={HIT} disabled={busy || text.trim().length < 3} onClick={submit}>
          {busy ? "Adding…" : "Add fact"}
        </Button>
        <Button size="sm" variant="ghost" className={HIT} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
