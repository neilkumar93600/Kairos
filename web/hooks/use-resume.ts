"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { JobFit, Resume, ResumeDetail, ResumeInput, ResumeSuggestion, ResumeSummary, SuggestionRequest } from "@auto-career/shared";
import { useApiQuery } from "@/lib/use-api-query";
import { ApiError, api, patch, post, put } from "@/lib/api";
import type { Fact } from "./use-profile";

/** The structured default base resume, by the legacy route (spec 2026-10-23-resume-workspace, section 6). */
export function useResume() {
  return useApiQuery({ queryKey: ["resume"], queryFn: () => api<{ resume: Resume }>("/resume").then((r) => r.resume) });
}

/** One resume of the library, base or tailored (GET /resumes/:id). Pass null to skip. */
export function useResumeDetail(id: string | null) {
  return useApiQuery({
    queryKey: ["resumes", "detail", id],
    queryFn: () => api<{ resume: ResumeDetail }>(`/resumes/${encodeURIComponent(id ?? "")}`).then((r) => r.resume),
    enabled: id !== null,
  });
}

/** POST /profile/facts/confirm: the user's facts in one call, with the roles they sit under (T-017.3 "Confirm all"). */
export const confirmFacts = (ids: string[]) => post<{ facts: Fact[] }>("/profile/facts/confirm", { ids });

/** POST /resumes/:id/new-facts: the facts confirmed since this resume was made, appended; the user's lines stay. */
export const addNewFacts = (resumeId: string) => post<{ resume: Resume }>(`/resumes/${encodeURIComponent(resumeId)}/new-facts`).then((r) => r.resume);

/** GET /resumes/:id/new-facts: ids of the confirmed facts "Add" would place on this resume. Pass null to skip. */
export function useNewFacts(id: string | null) {
  return useApiQuery({
    queryKey: ["resumes", "new-facts", id],
    queryFn: () => api<{ factIds: string[] }>(`/resumes/${encodeURIComponent(id ?? "")}/new-facts`).then((r) => r.factIds),
    enabled: id !== null,
  });
}

/**
 * Save and suggest for the resume being edited. With a library id they go to /resumes/:id and /resumes/suggestions;
 * without one, to the legacy default-base routes.
 */
export function useResumeActions(resumeId: string | null = null) {
  const qc = useQueryClient();
  return {
    /** 422 truth_lock lists the uncited lines in error.details.lineIds. */
    save: useMutation({
      mutationFn: (input: ResumeInput) =>
        (resumeId ? put<{ resume: Resume }>(`/resumes/${encodeURIComponent(resumeId)}`, input) : put<{ resume: Resume }>("/resume", input)).then((r) => r.resume),
      onSuccess: (resume) => {
        if (resumeId) {
          qc.setQueryData(["resumes", "detail", resumeId], resume);
          qc.invalidateQueries({ queryKey: ["resumes"], exact: false, predicate: (q) => q.queryKey[1] !== "detail" });
        } else qc.setQueryData(["resume"], resume);
      },
    }),
    /** Proposals only; nothing changes until the user accepts. A `note` comes back as a new unconfirmed fact. */
    suggest: useMutation({
      mutationFn: (input: SuggestionRequest) =>
        post<{ suggestions: ResumeSuggestion[]; factCreated: Fact | null }>(resumeId ? "/resumes/suggestions" : "/resume/suggestions", resumeId ? { ...input, resumeId } : input),
      onSuccess: (r) => (r.factCreated ? qc.invalidateQueries({ queryKey: ["facts"] }) : undefined),
    }),
  };
}

/** One tab of the library: base resumes or job-tailored copies, newest edit first. */
export function useResumes(kind: ResumeSummary["kind"]) {
  return useApiQuery({ queryKey: ["resumes", kind], queryFn: () => api<{ resumes: ResumeSummary[] }>(`/resumes?kind=${kind}`).then((r) => r.resumes) });
}

/** The library's base resumes: one row per resume, grouped by profile in the Profiles screen. */
export const useBaseResumes = () => useResumes("base");

export function useResumeLibraryActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["resumes"] });
  return {
    /** POST /profile/resumes: a new profile from pasted text, plan-gated (403 over the limit). */
    create: useMutation({ mutationFn: (v: { name: string; text: string }) => post("/profile/resumes", v), onSuccess: done }),
    /** POST /resumes from facts: lines are only confirmed facts in your own words. 409 limit_reached. */
    createBase: useMutation({
      mutationFn: (v: { name: string; targetRoles: string[] }) => post<{ resume: ResumeDetail }>("/resumes", { from: "facts", ...v }).then((r) => r.resume),
      onSuccess: done,
    }),
    /** POST /resumes as a duplicate: always a base resume, so a sent copy can be edited again. 409 limit_reached. */
    duplicate: useMutation({
      mutationFn: (v: { sourceId: string; name: string }) => post<{ resume: ResumeDetail }>("/resumes", { from: "duplicate", ...v }).then((r) => r.resume),
      onSuccess: done,
    }),
    rename: useMutation({ mutationFn: (v: { id: string; name: string }) => patch(`/resumes/${encodeURIComponent(v.id)}`, { name: v.name }), onSuccess: done }),
    setDefault: useMutation({ mutationFn: (id: string) => post(`/resumes/${encodeURIComponent(id)}/default`), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => api(`/resumes/${encodeURIComponent(id)}`, { method: "DELETE" }), onSuccess: done }),
  };
}

type Tailored = { resume: ResumeDetail; suggestions: ResumeSuggestion[]; fit: JobFit };

/**
 * A tailored copy of one base for one job (POST /resumes/tailor). A copy for the job already exists (409 exists): the
 * job's alias route reuses it, so the user lands on the copy they have rather than an error.
 */
export function useTailorFrom(jobId: string, baseResumeId: string | null) {
  return useApiQuery({
    queryKey: ["tailor", jobId, baseResumeId],
    queryFn: async () => {
      try {
        return await post<Tailored>("/resumes/tailor", { jobId, ...(baseResumeId ? { baseResumeId } : {}) });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.code === "exists") return post<Tailored>(`/jobs/${jobId}/tailor`);
        throw e;
      }
    },
    staleTime: Infinity, // one tailoring run per visit; the user's accepted edits live in component state
  });
}
