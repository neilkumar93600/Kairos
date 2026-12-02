import type { Metadata } from "next";
import { BackToSettings } from "@/components/dashboard/settings/back-link";
import { ExtensionConnect } from "@/components/dashboard/settings/extension-connect";
import { PageTitle } from "@/components/shared/page-title";
import { Panel } from "@/components/shared/panel";

export const metadata: Metadata = { title: "Chrome extension" };

export default function ExtensionPage() {
  return (
    <>
      <BackToSettings />
      <PageTitle title="Chrome extension" body="The extension fills the employer's own form for applications you approved." />
      <Panel title="Connect" description="Connect it once so it can fill applications you approved." className="max-w-3xl">
        <ExtensionConnect />
      </Panel>
    </>
  );
}
