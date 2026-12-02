import type { Metadata } from "next";
import { Suspense } from "react";
import { BackToSettings } from "@/components/dashboard/settings/back-link";
import { SignInMethods, SignInMethodsSkeleton } from "@/components/dashboard/settings/sign-in-methods";
import { PageTitle } from "@/components/shared/page-title";

export const metadata: Metadata = { title: "Sign-in methods" };

export default function SignInPage() {
  return (
    <>
      <BackToSettings />
      <PageTitle title="Sign-in methods" body="Link another way to sign in, or remove one while another stays linked." />
      <div className="max-w-3xl">
        {/* Suspense: the callout reads ?error from a failed OAuth link (useSearchParams). */}
        <Suspense fallback={<SignInMethodsSkeleton />}>
          <SignInMethods />
        </Suspense>
      </div>
    </>
  );
}
