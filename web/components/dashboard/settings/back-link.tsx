import Link from "next/link";
import { CaretLeft } from "@phosphor-icons/react/ssr";

/** "Settings" back link above a page the settings hub opens (T-014). 44px hit area, quiet until hovered. */
export function BackToSettings() {
  return (
    <Link
      href="/settings"
      className="-ml-2 mb-3 inline-flex min-h-11 items-center gap-1.5 rounded-pill px-2 text-sm text-faint transition-colors duration-300 ease-out hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
    >
      <CaretLeft aria-hidden size={16} weight="light" />
      Settings
    </Link>
  );
}
