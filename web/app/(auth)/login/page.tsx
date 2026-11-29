import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthHeading } from "@/components/auth/auth-heading";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Kairos to review your matches, drafts and receipts.",
  alternates: { canonical: "/login" },
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <>
      {/* LoginForm reads ?next and ?reset; until it can, the heading holds the page. */}
      <Suspense fallback={<AuthHeading title="Sign in" />}>
        <LoginForm />
      </Suspense>
    </>
  );
}
