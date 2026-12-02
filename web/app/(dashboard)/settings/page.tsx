import type { Metadata } from "next";
import { SettingsHub } from "@/components/dashboard/settings/settings-hub";

export const metadata: Metadata = { title: "Settings" };

/** The settings hub (T-014): every setting with its live status; each row opens the page that changes it. */
export default function SettingsPage() {
  return <SettingsHub />;
}
