import type { Icon } from "@phosphor-icons/react";
import Image from "next/image";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import type { PostFan } from "@/content/blog-meta";
import { cn } from "@/lib/utils";
import "./empty-state.css";

/** The one phrase of an empty state's title set in full Ink; the rest of the title is Deep Ash. */
export function EmptyEm({ children }: { children: ReactNode }) {
  return <span className="text-ink">{children}</span>;
}

/**
 * A picture of the real product in its filled state, under a visible SAMPLE chip. `sample` is real UI (a draft row, a
 * status line) fed sample data. It renders `inert`, so its buttons and links are never focusable or clickable and screen
 * readers skip it; `caption` is what they get instead, so it says what the sample shows.
 */
export interface EmptyPreview {
  caption: string;
  sample: ReactNode;
}

/**
 * Designed empty state: what is missing, why, and the next action. Centred. The boxed form is a Bone panel framed by four
 * dashed guide lines that run past its corners; `flat` drops the frame for use inside a Panel, so it never reads as a card
 * in a card. `icon` is an optional Phosphor glyph in a circle; `large` draws it at 40px in a 72px circle, for line
 * illustrations. Below the actions, boxed form only, one picture: `preview` (a SAMPLE-labelled product preview) or `fan`
 * (three real blog posts, Matches only: docs/DESIGN.md D16). Pass one; `preview` wins if both are set. The title is a
 * paragraph, not a heading, so it never breaks heading order wherever it is placed.
 */
export function EmptyState({
  title,
  body,
  action,
  icon: IconComponent,
  flat,
  large,
  fan,
  preview,
}: {
  title: ReactNode;
  body: string;
  action?: ReactNode;
  icon?: Icon;
  flat?: boolean;
  large?: boolean;
  fan?: PostFan;
  preview?: EmptyPreview;
}) {
  return (
    <div
      className={cn(
        "es flex flex-col items-center gap-4 text-center",
        flat ? "py-2" : "es--frame gap-5 bg-sunk px-5 py-12 sm:px-8 sm:py-16",
      )}
    >
      {flat ? null : (
        <>
          <span aria-hidden className="es-guide es-guide--x es-guide--top" />
          <span aria-hidden className="es-guide es-guide--x es-guide--bottom" />
          <span aria-hidden className="es-guide es-guide--y es-guide--left" />
          <span aria-hidden className="es-guide es-guide--y es-guide--right" />
        </>
      )}
      {IconComponent ? (
        <span
          aria-hidden
          className={cn("flex items-center justify-center rounded-pill text-icon", large ? "size-18" : "size-12", flat ? "bg-sunk" : "bg-surface")}
        >
          <IconComponent size={large ? 40 : 24} weight="light" />
        </span>
      ) : null}
      <div className="flex flex-col items-center gap-2">
        <p className={cn("font-medium tracking-[-0.015em] text-balance text-faint", flat ? "text-lg" : "text-2xl")}>{title}</p>
        <p className="max-w-[52ch] text-base leading-relaxed text-balance text-body">{body}</p>
      </div>
      {action ? <div className="es-actions flex w-full flex-col items-stretch justify-center gap-3 pt-1 sm:w-auto sm:flex-row sm:items-center">{action}</div> : null}
      {flat ? null : preview ? <Preview {...preview} /> : fan ? <Fan {...fan} /> : null}
    </div>
  );
}

/** One Paper White card: the SAMPLE chip top right, the inert sample below it. */
function Preview({ caption, sample }: EmptyPreview) {
  return (
    <figure className="es-preview">
      <figcaption className="text-sm text-faint">{caption}</figcaption>
      <div className="es-preview__card">
        <span className="es-sample">
          <span aria-hidden>Sample</span>
          <span className="sr-only">Sample data</span>
        </span>
        <div inert className="es-preview__body">
          {sample}
        </div>
      </div>
    </figure>
  );
}

/** Three overlapping cards where there is room, a plain list of rows where there is not. Static in the app: see empty-state.css. */
function Fan({ caption, posts }: PostFan) {
  const id = useId();
  return (
    <div className="es-fan-box">
      <p id={id} className="text-sm text-faint">
        {caption}
      </p>
      <ul aria-labelledby={id} className="es-fan">
        {posts.map((post) => (
          <li key={post.slug} className="es-fan__item">
            <Link href={`/blog/${post.slug}`} className="es-card">
              <span className="es-card__art">
                <Image src={post.image.src} alt="" fill sizes="220px" style={{ objectPosition: post.image.position }} />
              </span>
              <span className="es-card__title">{post.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
