"use client";

import { useState } from "react";
import type { ResumeSummary } from "@auto-career/shared";
import { useMe } from "@/hooks/use-me";
import { useBaseResumes, useResumeLibraryActions } from "@/hooks/use-resume";
import { Button, ButtonLink } from "../shared/button";
import { DataRow, Panel } from "../shared/panel";
import { Skeleton } from "../shared/skeleton";
import { actionError, atLimit, limitText, profileCount } from "./profiles-model";

const field = "min-h-11 rounded-card border border-rule bg-surface px-3 text-sm text-ink";

function Row({ r, only, onError }: { r: ResumeSummary; only: boolean; onError: (e: unknown) => void }) {
  const a = useResumeLibraryActions();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(r.name);
  return (
    <DataRow className="flex-wrap gap-3">
      {editing ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) a.rename.mutate({ id: r.id, name: name.trim() }, { onSuccess: () => setEditing(false), onError });
          }}
        >
          <label className="sr-only" htmlFor={`n-${r.id}`}>
            Resume name
          </label>
          <input id={`n-${r.id}`} className={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <Button size="sm" type="submit">
            Save
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <span className="min-w-0 text-ink">
          {r.name}
          {r.isDefault ? <span className="ml-2 text-sm text-body">Default</span> : null}
        </span>
      )}
      {editing ? null : (
        <span className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Rename
          </Button>
          {r.isDefault ? null : (
            <Button size="sm" variant="ghost" onClick={() => a.setDefault.mutate(r.id, { onError })}>
              Make default
            </Button>
          )}
          {r.isDefault || only ? null : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (window.confirm(`Delete "${r.name}"? Copies tailored from it stay.`)) a.remove.mutate(r.id, { onError });
              }}
            >
              Delete
            </Button>
          )}
        </span>
      )}
    </DataRow>
  );
}

/** /resume/profiles: the resume list against the plan's profile limit (from /api/me). */
export function ResumeProfiles() {
  const me = useMe();
  const list = useBaseResumes();
  const { create } = useResumeLibraryActions();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (me.isPending || list.isPending) return <Skeleton className="h-48 w-full" />;
  if (me.isError || list.isError || !me.data || !list.data)
    return (
      <p role="alert" className="text-sm text-bad">
        Could not load your resumes. Reload to try again.
      </p>
    );

  const limit = me.data.plan.resumeProfiles;
  const rows = list.data;
  const full = atLimit(rows, limit);
  const fail = (e: unknown) => setError(actionError(e, limit));

  return (
    <div className="grid max-w-3xl gap-6">
      <Panel title="Your resumes" description={`${profileCount(rows)} of ${limit} resume profile${limit === 1 ? "" : "s"} used.`} flush>
        {rows.map((r) => (
          <Row key={r.id} r={r} only={rows.length === 1} onError={fail} />
        ))}
      </Panel>
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
      <Panel title="Add a resume profile" description="Paste the text of another resume. Kairos reads it into facts you confirm before anything uses them.">
        {full ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-body">{limitText(limit)}</p>
            <ButtonLink href="/pricing" variant="secondary" className="self-start">
              See plans
            </ButtonLink>
          </div>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              create.mutate(
                { name: name.trim(), text },
                {
                  onSuccess: () => {
                    setName("");
                    setText("");
                  },
                  onError: fail,
                },
              );
            }}
          >
            <label className="flex flex-col gap-1 text-sm text-ink">
              Name
              <input className={field} value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm text-ink">
              Resume text
              <textarea className={`${field} min-h-40 py-2`} value={text} minLength={200} maxLength={60000} required onChange={(e) => setText(e.target.value)} />
            </label>
            <Button type="submit" className="self-start" disabled={create.isPending}>
              {create.isPending ? "Adding" : "Add profile"}
            </Button>
          </form>
        )}
      </Panel>
    </div>
  );
}
