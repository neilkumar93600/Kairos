"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useApiQuery } from "@/lib/use-api-query";
import { api, post } from "@/lib/api";
import type { QueueResult } from "@/lib/queue-outcome";

export interface Match {
  id: string;
  score: number | null;
  reasons: string[];
  status: string;
  createdAt: string;
  job: {
    id: string;
    title: string;
    location: string | null;
    remote: boolean;
    applyUrl: string;
    firstSeenAt: string;
    // Not in GET /matches today (T-012 FOUND). The jobs page turns its Level, Pay and visa filters on when they arrive.
    seniorityHint?: string | null;
    salaryMinUsd?: number | null;
    salaryMaxUsd?: number | null;
    sponsorshipHint?: "no_sponsorship" | "sponsors" | null;
    department?: string | null;
  };
  company: { name: string; ats: string };
}

export function useMatches() {
  return useApiQuery({ queryKey: ["matches"], queryFn: () => api<{ matches: Match[] }>("/matches").then((r) => r.matches) });
}

/**
 * "Prepare application": makes a draft for the review queue and starts tailoring (05-api 10.1). It never approves or
 * sends; approval is a separate user action in the queue (INV-3).
 */
export const prepareApplication = (matchId: string) => post<QueueResult>(`/matches/${matchId}/queue`);

export function useMatchActions() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["matches"] }), qc.invalidateQueries({ queryKey: ["applications"] })]);
  return {
    queue: useMutation({ mutationFn: prepareApplication, onSuccess: refresh }),
    skip: useMutation({ mutationFn: (id: string) => post(`/matches/${id}/skip`), onSuccess: refresh }),
    /** Saves the match's job to the tracker (POST /api/tracker { matchId }); saving twice is the same card server-side. */
    save: useMutation({ mutationFn: (matchId: string) => post("/tracker", { matchId }), onSuccess: () => qc.invalidateQueries({ queryKey: ["tracker", "saved"] }) }),
  };
}

/** Job ids the user saved (tracker stage "saved"). Used to mark cards and to fill the Saved tab from the feed. */
export function useSavedJobIds() {
  return useApiQuery({
    queryKey: ["tracker", "saved"],
    queryFn: () => api<{ items: { jobId: string | null }[] }>("/tracker?stage=saved&limit=200").then((r) => new Set(r.items.flatMap((i) => (i.jobId ? [i.jobId] : [])))),
  });
}
