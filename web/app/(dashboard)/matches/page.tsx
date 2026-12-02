import type { Metadata } from "next";
import { MatchList } from "@/components/dashboard/matches/match-list";
import { PageTitle } from "@/components/shared/page-title";

export const metadata: Metadata = { title: "Matches" };

export default function MatchesPage() {
  return (
    <>
      <PageTitle title="Matches" body="Jobs that cleared every rule and your fit bar, best fit first. Prepare one and it waits in your review queue; nothing is sent until you approve it." />
      <MatchList />
    </>
  );
}
