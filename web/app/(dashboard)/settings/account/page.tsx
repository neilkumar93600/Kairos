import type { Metadata } from "next";
import { BackToSettings } from "@/components/dashboard/settings/back-link";
import { DeleteAccount } from "@/components/dashboard/settings/delete-account";
import { SignOutButton } from "@/components/dashboard/settings/sign-out-button";
import { PageTitle } from "@/components/shared/page-title";
import { Panel } from "@/components/shared/panel";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage() {
  return (
    <>
      <BackToSettings />
      <PageTitle title="Account" body="Sign out of this browser, or close your account and remove what it holds." />
      <div className="flex max-w-3xl flex-col gap-6">
        <Panel title="Sign out" description="Ends your session in this browser. The extension keeps its own until you sign out there.">
          <SignOutButton />
        </Panel>
        <Panel title="Delete account" className="mt-6 border border-danger-fill/50!">
          <DeleteAccount />
        </Panel>
      </div>
    </>
  );
}
