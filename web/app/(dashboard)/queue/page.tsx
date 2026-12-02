import type { Metadata } from "next";
import { QueueList } from "@/components/dashboard/queue/queue-list";
import { PageTitle } from "@/components/shared/page-title";

export const metadata: Metadata = { title: "Review queue" };

export default function QueuePage() {
  return (
    <>
      <PageTitle title="Review queue" body="Check each draft, edit anything, then approve it." />
      <QueueList />
    </>
  );
}
