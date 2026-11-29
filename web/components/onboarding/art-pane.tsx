import Image from "next/image";
import type { ParseStatus, Seniority, WorkAuthorization } from "@auto-career/shared";
import { AUTH_LABEL } from "@/components/dashboard/preferences/preferences-form";
import type { Source } from "@/lib/onboarding/flow";

const SCENES = [
  { src: "/landing/art/scene-a-dawn-valley.png", hour: "Dawn" },
  { src: "/landing/art/scene-b-footbridge.png", hour: "Morning" },
  { src: "/landing/art/scene-c-noon-meadow.png", hour: "Noon" },
] as const;

const SOURCE_LABEL: Record<Source, string> = { upload: "Uploaded file", form: "Filled in with Kairos", paste: "Pasted text" };
/** The background parse, so O2 to O4 show how the read is going without blocking (spec O1). */
const PARSE_LABEL: Record<ParseStatus, string> = { pending: "reading", parsing: "reading", parsed: "read", failed: "could not read it" };
const level = (s: Seniority) => s[0].toUpperCase() + s.slice(1);

export type BriefRow = [label: string, value: string];

type Brief = {
  source: Source;
  importId: string | null;
  locations: string[];
  remoteOk: boolean | null;
  workAuthorization: WorkAuthorization | null;
  targetRoles: string[];
  seniority: Seniority[];
  targetCompanies: string[];
};

/** The answers so far, in the order the wizard asks for them. */
export function briefRows(s: Brief, parse: ParseStatus | undefined): BriefRow[] {
  const rows: BriefRow[] = [];
  if (s.importId || s.source !== "upload") {
    const status = s.importId ? PARSE_LABEL[parse ?? "pending"] : null;
    rows.push(["Resume", status ? `${SOURCE_LABEL[s.source]}, ${status}` : SOURCE_LABEL[s.source]]);
  }
  if (s.locations.length || s.remoteOk !== null) {
    const remote = s.remoteOk === null ? [] : [s.remoteOk ? "remote fine" : "no remote"];
    rows.push(["Places", [s.locations.length ? s.locations.join(", ") : "Anywhere", ...remote].join(", ")]);
  }
  if (s.workAuthorization) rows.push(["Work authorization", AUTH_LABEL[s.workAuthorization]]);
  if (s.targetRoles.length) rows.push(["Roles", s.targetRoles.join(", ")]);
  if (s.seniority.length) rows.push(["Levels", s.seniority.map(level).join(", ")]);
  if (s.targetCompanies.length) rows.push(["Companies", s.targetCompanies.join(", ")]);
  return rows;
}

/**
 * The painting advances dawn, morning, noon as the user moves through their steps (900ms cross-fade). The paintings
 * are decorative; the brief card is strong glass because its text is 14px. Rows are keyed by label, so only a new row
 * mounts and settles in.
 */
export function ArtPane({ scene, rows }: { scene: number; rows: BriefRow[] }) {
  return (
    <aside className="ob-art" aria-labelledby="ob-brief-title">
      {/* next/image `fill` needs a positioned parent, and the pane itself is sticky from 900px. */}
      <div className="ob-art__paint">
        {SCENES.map((s, i) => (
          // preload is Next 16's name for the deprecated `priority`: only the painting on show is fetched early (a
          // reload mid-flow, say on the upload step, opens on a later one).
          <Image key={s.src} src={s.src} alt="" fill preload={i === scene} sizes="(min-width: 900px) 42vw, 100vw" className={i === scene ? "is-on" : undefined} />
        ))}
      </div>
      <span className="ob-hour glass-soft" aria-hidden>
        {SCENES[scene].hour}
      </span>
      <div className="ob-brief glass-panel">
        <h2 id="ob-brief-title">Your brief</h2>
        <p className="ob-brief__lede">What Kairos will work from. Change any of it later.</p>
        {rows.length ? (
          <dl>
            {rows.map(([label, value]) => (
              <div key={label} className="ob-brief__row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="ob-brief__empty">Answers appear here as you go.</p>
        )}
      </div>
    </aside>
  );
}
