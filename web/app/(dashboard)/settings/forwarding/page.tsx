import type { Metadata } from "next";
import { BackToSettings } from "@/components/dashboard/settings/back-link";
import { ForwardingAddress } from "@/components/dashboard/settings/forwarding-address";
import { PageTitle } from "@/components/shared/page-title";
import { Panel } from "@/components/shared/panel";

export const metadata: Metadata = { title: "Reply forwarding" };

export default function ForwardingPage() {
  return (
    <>
      <BackToSettings />
      <PageTitle title="Reply forwarding" body="Kairos never reads your mailbox. Replies reach it only when you forward them here." />
      <Panel title="Your private address" description="Forward employer replies to this address so they land in Replies." className="max-w-3xl">
        <ForwardingAddress />
      </Panel>
    </>
  );
}
