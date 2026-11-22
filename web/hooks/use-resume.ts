"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Resume, ResumeInput, ResumeSuggestion, ResumeSummary, SuggestionRequest } from "@auto-career/shared";
import { useApiQuery } from "@/lib/use-api-query";
import { api, patch, post, put } from "@/lib/api";
import type { Fact } from "./use-profile";

/** The structured base resume (spec 2026-10-23-resume-workspace, section 6). */
export function useResume() {
  return useApiQuery({ queryKey: ["resume"], queryFn: () => api<{ resume: Resume }>("/resume").then((r) => r.resume) });
}

export function useResumeActions() {
  const qc = useQueryClient();
  return {
    /** 422 truth_lock lists the uncited lines in error.details.lineIds. */
    save: useMutation({
      mutationFn: (input: ResumeInput) => put<{ resume: Resume }>("/resume", input).then((r) => r.resume),
      onSuccess: (resume) => qc.setQueryData(["resume"], resume),
    }),
    /** Proposals only; nothing changes until the user accepts. A `note` comes back as a new unconfirmed fact. */
    suggest: useMutation({
      mutationFn: (input: SuggestionRequest) => post<{ suggestions: ResumeSuggestion[]; factCreated: Fact | null }>("/resume/suggestions", input),
      onSuccess: (r) => (r.factCreated ? qc.invalidateQueries({ queryKey: ["facts"] }) : undefined),
    }),
  };
}

/** The library's base resumes: one row per resume, grouped by profile in the Profiles screen. */
export function useBaseResumes() {
  return useApiQuery({ queryKey: ["resumes", "base"], queryFn: () => api<{ resumes: ResumeSummary[] }>("/resumes?kind=base").then((r) => r.resumes) });
}

export function useResumeLibraryActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["resumes"] });
  return {
    /** POST /profile/resumes: a new profile from pasted text, plan-gated (403 over the limit). */
    create: useMutation({ mutationFn: (v: { name: string; text: string }) => post("/profile/resumes", v), onSuccess: done }),
    rename: useMutation({ mutationFn: (v: { id: string; name: string }) => patch(`/resumes/${v.id}`, { name: v.name }), onSuccess: done }),
    setDefault: useMutation({ mutationFn: (id: string) => post(`/resumes/${id}/default`), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => api(`/resumes/${id}`, { method: "DELETE" }), onSuccess: done }),
  };
}
