import type { Metadata } from "next";
import { BOT_CONTACT_EMAIL, BOT_USER_AGENT, siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Kairos crawler",
  description: "What the Kairos job crawler fetches, how fast, how to identify it and how to ask us to stop.",
  alternates: { canonical: "/bot" },
};

/** Linked from the User-Agent every Kairos fetch sends, so it must always say what the crawler really does. */
export default function BotPage() {
  return (
    <main className="lp-wrap lp-wrap--narrow" style={{ paddingBlock: "clamp(6rem, 12vw, 9rem) 4rem" }}>
      <h1 className="lp-page-h1">The Kairos crawler</h1>
      <p className="lp-lead">
        {siteConfig.name}, run by {siteConfig.company}, reads public job postings so we can tell our users which jobs fit them.
      </p>

      <h2 className="lp-h4">What it fetches</h2>
      <ul>
        <li>Public job postings on employers&rsquo; public Greenhouse, Lever and Ashby job boards, and nothing else.</li>
        <li>No logins, no accounts, no LinkedIn, and no personal data about candidates or employees.</li>
        <li>Kairos does not use job postings to train AI models.</li>
      </ul>

      <h2 className="lp-h4">How often and how fast</h2>
      <p>At most one request per second per job site.</p>

      <h2 className="lp-h4">How to recognise it</h2>
      <p>
        Every request carries this User-Agent: <code>{BOT_USER_AGENT}</code>
      </p>

      <h2 className="lp-h4">Ask us to stop</h2>
      <p>
        If you run a job board or are an employer and want us to stop reading your postings, or to delete ones we stored, email{" "}
        {BOT_CONTACT_EMAIL ? <a href={`mailto:${BOT_CONTACT_EMAIL}`}>{BOT_CONTACT_EMAIL}</a> : <em>contact address coming soon</em>}
        . Write from an address on the board&rsquo;s domain and name the board.
      </p>
    </main>
  );
}
