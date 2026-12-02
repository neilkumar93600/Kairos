"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { forgetOnboarding } from "@/lib/onboarding/session";
import { Button } from "../../shared/button";

export function SignOutButton() {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await authClient.signOut();
        forgetOnboarding();
        router.push("/login");
      }}
    >
      Sign out
    </Button>
  );
}
