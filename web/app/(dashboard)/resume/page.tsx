import type { Metadata } from "next";
import { Suspense } from "react";
import { ResumeHome } from "@/components/resume/library";
import { Skeleton } from "@/components/shared/skeleton";

export const metadata: Metadata = { title: "Resumes" };

/**
 * `/resume` is the library, `/resume?id=<resumeId>` edits one resume and `/resume?job=<jobId>` tailors for a job. The
 * query is read in the browser, so the page renders inside Suspense.
 */
export default function ResumePage() {
  return (
    <Suspense fallback={<Skeleton className="h-48 w-full" />}>
      <ResumeHome />
    </Suspense>
  );
}
