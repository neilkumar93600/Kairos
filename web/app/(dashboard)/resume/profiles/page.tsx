import type { Metadata } from "next";
import { PageTitle } from "@/components/shared/page-title";
import { ResumeProfiles } from "@/components/resume/profiles";

export const metadata: Metadata = { title: "Resume profiles" };

export default function ResumeProfilesPage() {
  return (
    <>
      <PageTitle title="Resume profiles" body="Keep a resume per kind of role. Your plan sets how many." />
      <ResumeProfiles />
    </>
  );
}
