"use client";

import { useEffect, useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Certificate, ChartLineUp, FolderSimple, GraduationCap, WarningCircle, Wrench, type Icon } from "@phosphor-icons/react";
import { Detail, HIT, TruthChip } from "@/components/dashboard/profile/fact-list";
import { Button } from "@/components/shared/button";
import { DeleteConfirm } from "@/components/shared/delete-confirm";
import { Field, Input, Textarea } from "@/components/shared/field";
import { useMe } from "@/hooks/use-me";
import { useOnboarding, usePollImport } from "@/hooks/use-onboarding";
import { useFacts, useProfileActions, type Fact } from "@/hooks/use-profile";
import { ApiError, post } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { nextAction } from "@/lib/onboarding/flow";
import { CheckRefusal, groupFacts, prefillName, runCheck, type CheckDeps } from "@/lib/onboarding/finish";
import { basis, forgetPendingBase, keepPendingBase, pendingBase } from "@/lib/onboarding/session";
import { importFailure, phaseLabel } from "@/lib/onboarding/upload-phase";
import { StepError, useWizard, type StepProps } from "../wizard";
import { failureOf, Reading } from "./upload";

const FAIL = "Could not save your answers. Check your connection and try again.";

/**
 * O6 (spec 3): the name and the facts read from the resume. Nothing is confirmed without a click (INV-2). "Everything
 * here is right" writes the name, then confirms the unconfirmed facts on screen; the rows stay, each with Edit and
 * Remove. Continue (once a fact is confirmed) writes a changed name and makes the base resume. Check later writes nothing.
 */
export function CheckStep({ onReady }: StepProps) {
  const { state, onNext, next, switchTo, setImportId, setBaseResumeId } = useWizard();
  const me = useMe().data;
  const facts = useFacts();
  const { createBase } = useOnboarding();
  const qc = useQueryClient();
  const poll = usePollImport(state.importId);
  const gone = !!state.importId && poll.error instanceof ApiError && poll.error.status === 404;
  const live = gone ? null : state.importId;
  const data = live ? poll.data : undefined;
  const failed = importFailure(data, !!live && !!poll.error, gone);
  const parsed = data?.parseStatus === "parsed";
  const reading = !!live && !parsed && !failed;

  const savedName = me?.user.name ?? "";
  // The prefill until the user types; the import's name can arrive after this screen opens.
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? prefillName(savedName, data?.contact?.name ?? null);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    if (gone) setImportId(null);
  }, [gone, setImportId]);
  // The parse writes its facts to the bank; read them once it is done.
  useEffect(() => {
    if (parsed) void qc.invalidateQueries({ queryKey: ["facts"] });
  }, [parsed, qc]);

  const list = facts.data ?? [];
  const unconfirmed = list.filter((f) => !f.confirmed);
  const confirmedAny = list.some((f) => f.confirmed);

  const confirm = useMutation({
    mutationFn: (ids: string[]) => post("/profile/facts/confirm", { ids }),
    onSuccess: () => Promise.all(["facts", "me", "profile"].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });

  const deps: CheckDeps = {
    updateName: async (n) => {
      const { error } = await authClient.updateUser({ name: n });
      if (error) throw new ApiError(error.status, "name", error.message ?? "Could not save your name. Try again.");
      await qc.invalidateQueries({ queryKey: ["me"] });
    },
    confirm: async (ids) => void (await confirm.mutateAsync(ids)),
    createBase: async () => {
      const from = basis(live, state.targetRoles);
      const { id } = await createBase.mutateAsync({
        name: data?.fileName?.replace(/\.[^.]+$/, "").trim().slice(0, 80) || "Main resume",
        targetRoles: state.targetRoles,
        importId: live ?? undefined,
        resumeId: pendingBase(from),
        onCreated: (resumeId) => keepPendingBase(resumeId, from),
      });
      setBaseResumeId(id);
      forgetPendingBase();
      setImportId(null);
    },
  };
  const input = { name, savedName, ids: unconfirmed.map((f) => f.id), confirmedAny, base: nextAction(state) };

  const ready = confirmedAny && !!name.trim() && !reading;
  useEffect(() => {
    onReady(ready);
  }, [ready, onReady]);

  // Re-registered every render so Continue sends what is on screen. Continue never confirms (runCheck "continue").
  useEffect(() => {
    onNext(async () => {
      try {
        await runCheck("continue", input, deps);
      } catch (e) {
        throw e instanceof CheckRefusal ? new StepError(e.message) : e;
      }
    });
    return () => onNext(null);
  });

  const [allError, setAllError] = useState<string | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  async function confirmAll() {
    if (!name.trim()) return setNameError("Enter your full name.");
    setAllBusy(true);
    setAllError(null);
    try {
      await runCheck("all", input, deps);
    } catch (e) {
      if (e instanceof CheckRefusal) setNameError(e.message);
      else setAllError(failureOf(e, FAIL));
    } finally {
      setAllBusy(false);
    }
  }

  function later() {
    void runCheck("later", input, deps);
    onNext(null);
    void next();
  }

  const groups = groupFacts(list, data ?? undefined);
  const nameId = "ob-check-name";

  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Check what we read
      </h1>
      <p className="ob-sub">Only facts you confirm go into anything sent under your name.</p>

      <div className="ob-field">
        <Field label="Your name" htmlFor={nameId} hint="As it should appear on applications." error={nameError ?? undefined}>
          <Input
            id={nameId}
            autoComplete="name"
            maxLength={120}
            aria-required
            value={name}
            onChange={(e) => {
              setTyped(e.currentTarget.value);
              if (e.currentTarget.value.trim()) setNameError(null);
            }}
          />
        </Field>
      </div>

      <div className="ob-check">
        {reading ? (
          <Reading phase={phaseLabel(data?.progressText ?? null, 0)} done={false} />
        ) : failed ? (
          <div className="ob-note">
            <p role="alert" className="ob-note__text">
              <WarningCircle size={18} aria-hidden />
              {failed}
            </p>
            <SideLinks onSwitch={switchTo} />
          </div>
        ) : null}

        {!reading && facts.isError ? (
          <div className="ob-note">
            <p role="alert" className="ob-note__text">
              <WarningCircle size={18} aria-hidden />
              {failureOf(facts.error, "Could not load your facts. Check your connection and try again.")}
            </p>
            <button type="button" className="ob-link" onClick={() => void facts.refetch()}>
              Try again
            </button>
          </div>
        ) : !reading && !failed && facts.data && !list.length ? (
          <div className="ob-note ob-note--plain">
            <p className="ob-note__text">No facts found. Add them below or paste the text instead.</p>
            <SideLinks onSwitch={switchTo} />
          </div>
        ) : null}

        {!reading && list.length ? (
          <>
            {unconfirmed.length ? <p className="ob-check__count">{list.length} facts found. Check each one.</p> : null}
            {groups.map((g) => (
              <FactGroup key={g.key} title={g.title} facts={g.facts} />
            ))}
          </>
        ) : null}

        {unconfirmed.length && !reading ? (
          <div className="ob-check__all">
            <Button className="h-12 px-6 text-base" disabled={!name.trim() || allBusy || confirm.isPending} onClick={() => void confirmAll()}>
              {allBusy ? "Confirming…" : "Everything here is right"}
            </Button>
            {/* Says why the button is off (AC-O6-3 keeps it disabled while the name is blank). */}
            {name.trim() ? null : <p className="ob-help">Enter your full name.</p>}
            {allError ? (
              <p role="alert" className="ob-note__text">
                <WarningCircle size={18} aria-hidden />
                {allError}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="ob-check__later">
          <button type="button" className="ob-text-btn" onClick={later}>
            Check later
          </button>
          {confirmedAny ? null : <p className="ob-help">Nothing is scored until you confirm at least one fact.</p>}
        </div>
      </div>
    </>
  );
}

function SideLinks({ onSwitch }: { onSwitch: (to: "form" | "paste") => void }) {
  return (
    <>
      <button type="button" className="ob-link" onClick={() => onSwitch("paste")}>
        Paste the text instead
      </button>
      <button type="button" className="ob-link" onClick={() => onSwitch("form")}>
        Fill it in with us
      </button>
    </>
  );
}

/** One group: a heading, then each fact with Confirm (until confirmed), Edit and Remove, one tap each. */
function FactGroup({ title, facts }: { title: string; facts: Fact[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="ob-check__group">
      <h2 id={id} className="ob-check__title">
        {title}
      </h2>
      <ul className="ob-check__list">
        {facts.map((f) => (
          <FactRow key={f.id} fact={f} />
        ))}
      </ul>
    </section>
  );
}

// Same labels and icons as the Profile fact list (its map is not exported).
const KIND: Record<Fact["kind"], { label: string; icon: Icon }> = {
  role: { label: "Role", icon: Briefcase },
  project: { label: "Project", icon: FolderSimple },
  skill: { label: "Skills", icon: Wrench },
  metric: { label: "Metric", icon: ChartLineUp },
  education: { label: "Education", icon: GraduationCap },
  certification: { label: "Certification", icon: Certificate },
};

function FactRow({ fact }: { fact: Fact }) {
  const qc = useQueryClient();
  const { updateFact, deleteFact } = useProfileActions();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(fact.text);
  const confirmOne = useMutation({
    mutationFn: () => post("/profile/facts/confirm", { ids: [fact.id] }),
    onSuccess: () => Promise.all(["facts", "me", "profile"].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });
  const save = useMutation({
    // Text only: an edit never sends `confirmed` (spec O6), so the user's confirm stays theirs to give.
    mutationFn: (t: string) => updateFact.mutateAsync({ id: fact.id, text: t }),
    onSuccess: () => setEditing(false),
  });
  const textId = `ob-fact-${fact.id}`;
  const busy = confirmOne.isPending || save.isPending || deleteFact.isPending;
  const error = confirmOne.error ?? save.error ?? (deleteFact.variables === fact.id ? deleteFact.error : null);
  const ok = text.trim().length >= 3;

  return (
    <Detail
      icon={KIND[fact.kind].icon}
      label={KIND[fact.kind].label}
      chip={<TruthChip confirmed={fact.confirmed} />}
      actions={
        editing ? null : (
          <>
            {fact.confirmed ? null : (
              <Button size="sm" variant="secondary" className={HIT} disabled={busy} aria-describedby={textId} onClick={() => confirmOne.mutate()}>
                {confirmOne.isPending ? "Confirming…" : "Confirm"}
              </Button>
            )}
            <Button size="sm" variant="ghost" className={`${HIT} first:-ml-4`} disabled={busy} aria-describedby={textId} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteConfirm thing="fact" describedBy={textId} pending={deleteFact.isPending} disabled={busy} onConfirm={() => deleteFact.mutateAsync(fact.id)} />
          </>
        )
      }
    >
      {editing ? (
        <form
          className="mt-1 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) save.mutate(text.trim());
          }}
        >
          <label htmlFor={`${textId}-edit`} className="sr-only">
            Edit this fact
          </label>
          <Textarea
            id={`${textId}-edit`}
            autoFocus
            value={text}
            maxLength={400}
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => (e.key === "Escape" ? setEditing(false) : undefined)}
            className="min-h-24"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" variant="secondary" className={HIT} disabled={!ok || save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
            <Button type="button" size="sm" variant="ghost" className={HIT} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <p id={textId} className="text-base text-pretty text-ink">
          {fact.text}
        </p>
      )}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {failureOf(error, FAIL)}
        </p>
      ) : null}
    </Detail>
  );
}
