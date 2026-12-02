import Link from "next/link";
import type { Preferences } from "@auto-career/shared";
import { ButtonLink } from "../../shared/button";
import { DataRow, Panel } from "../../shared/panel";

const inlineLink =
  "inline-flex min-h-11 items-center text-ink underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink sm:min-h-0";

/**
 * What Kairos is doing for an account with nothing submitted yet (T-016.4 S-01..S-12), in place of an empty chart and
 * an empty activity list. `undefined` means not known yet (loading or failed): a line that needs it is left out, never
 * guessed. `prefs` null means no fit rules saved. ponytail: no "last checked" time or "postings read / dropped" counts
 * (S-05, S-07) — the API exposes neither; add the lines when it does.
 */
export function SearchStatus({ prefs, newMatches }: { prefs: Preferences | null | undefined; newMatches: number | null | undefined }) {
  const next =
    newMatches ? (
      { text: `${newMatches} ${newMatches === 1 ? "match" : "matches"} ready. Prepare one to start a draft.`, href: "/matches", cta: "See matches" }
    ) : prefs === null ? (
      { text: "Add your roles and places so Kairos knows what to look for.", href: "/preferences", cta: "Set preferences" }
    ) : prefs && newMatches === 0 ? (
      { text: "Nothing has cleared your bar yet. Kairos keeps checking.", href: null, cta: null }
    ) : null;

  return (
    <Panel title="Search status" flush>
      <DataRow className="text-body">Kairos is reading new postings on Greenhouse, Lever and Ashby.</DataRow>
      {prefs ? (
        <DataRow className="block text-body">
          Matching your confirmed facts against <span className="text-ink">{prefs.roles.join(", ")}</span> in{" "}
          <span className="text-ink">{prefs.locations.length ? prefs.locations.join(", ") : "any location"}</span>, fit bar{" "}
          <span className="text-ink tabular-nums">{prefs.fitThreshold}</span>.{" "}
          <Link href="/preferences" className={inlineLink}>
            Change
          </Link>
        </DataRow>
      ) : null}
      <DataRow className="text-body">Matches appear on the Matches page when a job clears your bar.</DataRow>
      {next ? (
        <DataRow className="flex-wrap justify-between gap-y-3 pb-5">
          <span className="text-ink">{next.text}</span>
          {next.href ? (
            <ButtonLink href={next.href} variant="secondary" size="sm">
              {next.cta}
            </ButtonLink>
          ) : null}
        </DataRow>
      ) : null}
    </Panel>
  );
}
