import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { FREE_CREDITS, credentialSignUp } from "@/components/auth/auth-messages";
import { PasswordSignUpForm } from "@/components/auth/password-sign-up-form";
import { SIGN_UP_LEAD, SIGN_UP_TITLE, SignUpForm } from "@/components/auth/sign-up-form";

export const metadata: Metadata = {
  title: "Create account",
  description: `Create a Kairos account. ${FREE_CREDITS} free applications, no card, and nothing is sent until you approve it.`,
  alternates: { canonical: "/sign-up" },
  robots: { index: false, follow: true },
};

export default function SignUpPage() {
  if (!credentialSignUp()) return <SignUpForm />;
  return (
    <>
      <AuthHeading title={SIGN_UP_TITLE} body={SIGN_UP_LEAD} />
      <PasswordSignUpForm />
    </>
  );
}
