"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, WarningCircle } from "@phosphor-icons/react";
import { SENIORITY_LEVELS, WORK_AUTHORIZATIONS, type Goal, type OnboardingUpdate, type Seniority, type WorkAuthorization } from "@auto-career/shared";
import { Button } from "@/components/shared/button";
import { ErrorNote } from "@/components/shared/error-note";
import { Logo } from "@/components/shared/logo";
import { ListSkeleton } from "@/components/shared/skeleton";
import { useMe, type Me } from "@/hooks/use-me";
import { useOnboarding, usePollImport } from "@/hooks/use-onboarding";
import { useFacts, useProfile, type Fact, type Profile } from "@/hooks/use-profile";
import { ApiError } from "@/lib/api";
import { BUILD_ONLY, openAt, saveFor, skipBody, stepsFor, type Source, type WizardStep } from "@/lib/onboarding/flow";
import { draftKey } from "@/lib/onboarding/form-facts";
import { readDraft, storeBase, storedBase, storedImport, storeImport, writeDraft, writeSession } from "@/lib/onboarding/session";
import { safeNext } from "@/lib/safe-next";
import { cn } from "@/lib/utils";
import { ArtPane, briefRows, type BriefRow } from "./art-pane";
import { storedWorkAuthorization } from "./form/work-auth";
import { Progress } from "./progress";
import { CheckStep } from "./steps/check";
import { DoneStep } from "./steps/done";
import { formInProgress, FormStep } from "./steps/form";
import { LocationStep } from "./steps/location";
import { PasteStep } from "./steps/paste";
import { RulesStep } from "./steps/rules";
import { TargetStep } from "./steps/target";
import { UploadStep } from "./steps/upload";
import { WorkAuthStep } from "./steps/work-auth";

export interface WizardState {
  /** As stored; empty means the implicit Find, written with the O4 save (saveFor). */
  goals: Goal[];
  targetRoles: string[];
  targetCompanies: string[];
  /** The user changed the roles field: the O4 prefill from the import fills only an untouched one. */
  rolesTouched: boolean;
  /** O2 to O4 answers, held in this tab for the rules save. Nothing is preselected: null or empty until the user picks. */
  locations: string[];
  remoteOk: boolean | null;
  workAuthorization: WorkAuthorization | null;
  seniority: Seniority[];
  source: Source;
  /** The import O1 started, read in the background through O4 and checked on O6. */
  importId: string | null;
  baseResumeId: string | null;
  step: WizardStep;
}

export interface WizardApi {
  state: WizardState;
  setRoles: (targetRoles: string[], touched?: boolean) => void;
  setSeniority: (seniority: Seniority[]) => void;
  setLocation: (place: Partial<Pick<WizardState, "locations" | "remoteOk">>) => void;
  setWorkAuthorization: (value: WorkAuthorization | null) => void;
  setImportId: (id: string | null) => void;
  setBaseResumeId: (id: string | null) => void;
  /** Runs the step's onNext work, sends the step's save (saveFor), then advances. A failure stays put and shows why. */
  next: () => Promise<void>;
  /**
   * Work a step needs done when Continue is pressed, before the save (rules saves the preferences here).
   * It runs inside next(): Continue stays disabled while it runs, and its failure shows in the footer like a failed save.
   */
  onNext: (work: (() => Promise<void>) | null) => void;
  /** O1's side links: the fill-in form or paste. Nothing is saved. */
  switchTo: (source: "form" | "paste") => void;
  /** Client side only, no request (AC-FLOW-3). */
  back: () => void;
  /** "Only need a resume?": goals build, step done, then the builder. */
  buildOnly: () => Promise<void>;
}

/** Every step component takes this; Continue stays disabled until the step calls onReady(true). */
export type StepProps = { onReady: (ready: boolean) => void };

const WizardContext = createContext<WizardApi | null>(null);

export function useWizard(): WizardApi {
  const api = useContext(WizardContext);
  if (!api) throw new Error("useWizard outside <Wizard>");
  return api;
}

/** A step's own refusal from onNext work (a required answer is missing): its message shows in the footer as it is. */
export class StepError extends Error {}
const failure = (e: unknown) =>
  e instanceof ApiError || e instanceof StepError ? e.message : "Could not save your answers. Check your connection and try again.";

/** /onboarding: opens where the data says (openAt, spec 4). A done user goes to /dashboard and nothing is sent. */
export function Wizard() {
  const me = useMe();
  const profile = useProfile();
  const facts = useFacts();

  if (me.data && profile.data && facts.data) return <Open me={me.data} profile={profile.data} facts={facts.data} />;

  const error = me.error ?? profile.error ?? facts.error;
  return (
    <Frame>
      <div className="ob-stage">
        {error ? (
          <ErrorNote
            error={error}
            onRetry={() => {
              void me.refetch();
              void profile.refetch();
              void facts.refetch();
            }}
          />
        ) : (
          <ListSkeleton rows={4} />
        )}
      </div>
    </Frame>
  );
}

const asList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null);

/** Reads the data once: the refetch after each save must not move the wizard or reset answers in progress. */
function Open({ me, profile, facts }: { me: Me; profile: Profile; facts: Fact[] }) {
  const router = useRouter();
  const [initial] = useState(() => {
    const uid = me.user.id;
    const prefs = profile.preferences;
    const seniority = asList(readDraft(uid, "seniority"));
    const remote = readDraft(uid, "remote");
    const drafts = {
      locations: asList(readDraft(uid, "locations")),
      remoteOk: typeof remote === "boolean" ? remote : null,
      workAuthorization: storedWorkAuthorization(uid),
      seniority: seniority && SENIORITY_LEVELS.filter((s) => seniority.includes(s)),
    };
    const importId = storedImport();
    const opened = openAt({
      onboardingStep: me.onboardingStep,
      formDraft: formInProgress(uid),
      hasImport: !!importId,
      factCount: facts.length,
      hasConfirmedFacts: facts.some((f) => f.confirmed),
      hasPreferences: prefs != null,
      city: profile.city,
      country: profile.country,
      remoteDraft: drafts.remoteOk !== null,
      workAuthDraft: drafts.workAuthorization !== null,
      seniorityDraft: !!drafts.seniority?.length,
      targetRoles: me.targetRoles,
      name: me.user.name,
    });
    if (!opened) return null;
    // Saved preferences are the user's own earlier answers (Back from O6 shows them); defaults never fill a field.
    return {
      ...opened,
      goals: me.goals,
      targetRoles: me.targetRoles,
      targetCompanies: me.targetCompanies,
      rolesTouched: me.targetRoles.length > 0,
      locations: drafts.locations ?? prefs?.locations ?? [],
      remoteOk: drafts.remoteOk ?? prefs?.remoteOk ?? null,
      workAuthorization: drafts.workAuthorization ?? prefs?.workAuthorization ?? null,
      seniority: drafts.seniority?.length ? drafts.seniority : (prefs?.seniority ?? []),
      importId,
      baseResumeId: storedBase(),
    } satisfies WizardState;
  });

  useEffect(() => {
    // Google from /login lands here with ?next (R1); done users go there, same-site only.
    if (!initial) router.replace(doneTarget(window.location.search));
  }, [initial, router]);

  if (!initial)
    return (
      <Frame>
        <div className="ob-stage">
          <ListSkeleton rows={4} />
        </div>
      </Frame>
    );
  return <Shell initial={initial} userId={me.user.id} />;
}

/** Painting beside the column; the column reads first. The main landmark lives here, beside the brief's aside. */
function Frame({ scene = 0, rows = [], action, children }: { scene?: number; rows?: BriefRow[]; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="ob">
      <div className="ob-col">
        <header className="ob-top">
          <Logo href="/dashboard" className="h-11" />
          {action}
        </header>
        <main id="main" tabIndex={-1} className="ob-main">
          {children}
        </main>
      </div>
      <ArtPane scene={scene} rows={rows} />
    </div>
  );
}

function Shell({ initial, userId }: { initial: WizardState; userId: string }) {
  const router = useRouter();
  const { save } = useOnboarding();
  const [state, setState] = useState(initial);
  const [dir, setDir] = useState<0 | 1 | -1>(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false); // a double click lands before the disabled Continue renders
  const work = useRef<(() => Promise<void>) | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const parse = usePollImport(state.importId).data?.parseStatus;

  const steps = stepsFor(state.source);
  const index = Math.max(0, steps.indexOf(state.step));
  const step = steps[index];
  const following = steps[index + 1];
  const pending = busy || save.isPending;

  // Focus follows the step (not on first load): the heading, with the page back at the top.
  useEffect(() => {
    if (dir === 0) return;
    window.scrollTo(0, 0);
    stage.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [step, dir]);

  const go = (to: WizardStep, d: 1 | -1, source = state.source) => {
    setState((s) => ({ ...s, step: to, source }));
    setDir(d);
    setReady(false);
    setError(null);
  };

  /** One request at a time; a failure shows in the footer and nothing moves. */
  const once = async (fn: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(failure(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const send = async (body: OnboardingUpdate) => {
    await save.mutateAsync(body);
    if (body.goals) setState((s) => ({ ...s, goals: body.goals ?? s.goals }));
  };

  const api: WizardApi = {
    state,
    setRoles: (targetRoles, touched = true) => setState((s) => ({ ...s, targetRoles, rolesTouched: s.rolesTouched || touched })),
    setSeniority: (seniority) => {
      writeDraft(userId, "seniority", seniority.length ? seniority : null);
      setState((s) => ({ ...s, seniority }));
    },
    setLocation: (place) => {
      if (place.locations) writeDraft(userId, "locations", place.locations);
      if (place.remoteOk !== undefined) writeDraft(userId, "remote", place.remoteOk);
      setState((s) => ({ ...s, ...place }));
    },
    setWorkAuthorization: (workAuthorization) => {
      writeSession(draftKey(userId, "work-auth"), WORK_AUTHORIZATIONS.find((w) => w === workAuthorization) ?? null);
      setState((s) => ({ ...s, workAuthorization }));
    },
    setImportId: (importId) => {
      storeImport(importId);
      setState((s) => ({ ...s, importId }));
    },
    setBaseResumeId: (baseResumeId) => {
      storeBase(baseResumeId);
      setState((s) => ({ ...s, baseResumeId }));
    },
    next: () =>
      once(async () => {
        if (!following) return;
        await work.current?.();
        const body = saveFor(step, state);
        if (body) await send(body);
        go(following, 1);
      }),
    onNext: (fn) => {
      work.current = fn;
    },
    switchTo: (source) => go(source, 1, source),
    back: () => {
      if (step === "form" || step === "paste") go("upload", -1, "upload");
      else if (index > 0) go(steps[index - 1], -1);
    },
    buildOnly: () =>
      once(async () => {
        await send(BUILD_ONLY);
        router.push("/resume");
      }),
  };

  const skipSetup = () =>
    once(async () => {
      await send(skipBody(state.goals));
      router.push("/dashboard");
    });

  const rows = briefRows(state, parse);
  const scene = Math.min(2, Math.round((index / (steps.length - 1)) * 2));

  return (
    <WizardContext value={api}>
      <Frame scene={scene} rows={rows} action={step === "done" ? null : <SkipSetup disabled={pending} onSkip={skipSetup} />}>
        <Progress step={step} />
        {rows.length ? <p className="ob-phone-brief">Your brief: {rows.map((r) => r[1]).join(" · ")}</p> : null}
        {/* inert while saving: next() already captured this step's answers, so they must not change under it. */}
        <div ref={stage} key={step} className="ob-stage" inert={pending} data-dir={dir === 0 ? undefined : dir > 0 ? "next" : "back"}>
          <StepBody step={step} onReady={setReady} />
        </div>
        <div className="ob-foot">
          {/* In the sticky footer, beside Continue, so a phone shows it without scrolling. */}
          {error ? (
            <p role="alert" className="ob-error">
              <WarningCircle size={18} aria-hidden />
              {error}
            </p>
          ) : null}
          <Button variant="secondary" className={cn("ob-back h-12 px-6 text-base", index === 0 && "invisible")} disabled={pending} onClick={api.back}>
            <ArrowLeft size={18} aria-hidden className="ob-arrow" />
            Back
          </Button>
          <div className="ob-foot__end">
            {step !== "done" ? (
              <Button className="ob-next h-12 px-6 text-base" disabled={!ready || pending} onClick={api.next}>
                Continue
                <ArrowRight size={18} aria-hidden className="ob-arrow" />
              </Button>
            ) : null}
          </div>
        </div>
      </Frame>
    </WizardContext>
  );
}

/** Copy SK.*: a native modal dialog (focus trap, Escape, inert page); focus starts on Keep going, the safe choice. */
function SkipSetup({ disabled, onSkip }: { disabled: boolean; onSkip: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="ob-text-btn" disabled={disabled} onClick={() => dialog.current?.showModal()}>
        Skip setup
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="ob-skip-title"
        aria-describedby="ob-skip-body"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
        className="m-auto w-[min(28rem,calc(100vw-32px))] rounded-card bg-surface p-6 text-ink shadow-edge backdrop:bg-ink/40"
      >
        <h2 id="ob-skip-title" className="font-display text-[22px] leading-tight tracking-[-0.02em]">
          Skip setup for now?
        </h2>
        <p id="ob-skip-body" className="mt-2 text-[15px] leading-relaxed text-body">
          Nothing is matched until you add your resume, location and rules. You can finish from Overview.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Keep going
          </Button>
          <Button
            onClick={() => {
              dialog.current?.close();
              onSkip();
            }}
          >
            Skip setup
          </Button>
        </div>
      </dialog>
    </>
  );
}

function StepBody({ step, onReady }: StepProps & { step: WizardStep }) {
  if (step === "upload") return <UploadStep onReady={onReady} />;
  if (step === "form") return <FormStep onReady={onReady} />;
  if (step === "paste") return <PasteStep onReady={onReady} />;
  if (step === "location") return <LocationStep onReady={onReady} />;
  if (step === "work-auth") return <WorkAuthStep onReady={onReady} />;
  if (step === "target") return <TargetStep onReady={onReady} />;
  if (step === "rules") return <RulesStep onReady={onReady} />;
  if (step === "check") return <CheckStep onReady={onReady} />;
  return <DoneStep />;
}

/** Where a user whose setup is done goes from /onboarding: ?next if it stays on this site, else the dashboard. */
export function doneTarget(search: string) {
  const to = safeNext(new URLSearchParams(search).get("next"));
  // ?next=/onboarding (proxy → /login → Google) would replace this page with itself and leave the skeleton up.
  return to.startsWith("/onboarding") ? "/dashboard" : to;
}
