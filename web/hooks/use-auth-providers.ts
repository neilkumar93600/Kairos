"use client";

import { useQuery } from "@tanstack/react-query";
import type { AuthProvider } from "@auto-career/shared";
import { api } from "@/lib/api";

export type SocialProvider = Exclude<AuthProvider, "email">;

/** Social providers among the configured ones; email is always available and never a button. */
export function socialProviders(configured: readonly string[] | undefined): SocialProvider[] {
  return (configured ?? []).filter((p): p is SocialProvider => p !== "email");
}

/**
 * Sign-in methods this deployment serves (GET /api/auth-providers -> { providers: AuthProvider[] }).
 * `social` is undefined while loading; a failed request resolves to [] so no dead button is ever shown.
 */
export function useAuthProviders() {
  const q = useQuery({
    queryKey: ["auth-providers"],
    queryFn: () => api<{ providers: AuthProvider[] }>("/auth-providers"),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const social = q.isError ? [] : q.data ? socialProviders(q.data.providers) : undefined;
  return { social, isLoading: social === undefined };
}
