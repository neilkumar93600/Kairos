"use client";

import { useEffect, useState } from "react";
import { Field, Input } from "@/components/shared/field";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useProfile } from "@/hooks/use-profile";
import { ChipsInput } from "@/components/shared/chips-input";
import { contactOf } from "../form/contact";
import { useWizard, type StepProps } from "../wizard";
import { Choice } from "./work-auth";

/** preferencesSchema.locations' bounds; a test holds them to the schema. */
export const LOCATION_LIMITS = { max: 20, minLen: 2, maxLen: 80 } as const;

const REMOTE = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
] as const;

/**
 * O2: home city and country (saved to the profile on Continue), where they would work, and whether remote is fine.
 * City and country start from the stored profile only. Remote has no default: DEFAULT_PREFERENCES.remoteOk is a save
 * default, never a UI one. Locations and remote are held in the wizard for the rules save.
 */
export function LocationStep({ onReady }: StepProps) {
  const { state, setLocation, onNext } = useWizard();
  const { saveContact } = useOnboarding();
  // Loaded: the wizard renders no step until the profile is in. Read once, so the refetch after the save keeps what is typed.
  const profile = useProfile().data;
  const [city, setCity] = useState(profile?.city ?? "");
  const [country, setCountry] = useState(profile?.country ?? "");
  const [left, setLeft] = useState({ city: false, country: false });
  const { locations, remoteOk } = state;

  useEffect(() => {
    onReady(!!city.trim() && !!country.trim() && remoteOk !== null);
  }, [city, country, remoteOk, onReady]);

  // Re-registered every render so Continue sends what is on screen. PUT /profile/contact replaces all six fields, so
  // the stored phone and links go back as they are.
  useEffect(() => {
    onNext(async () => {
      await saveContact.mutateAsync({ ...contactOf(profile), city: city.trim(), country: country.trim() });
    });
    return () => onNext(null);
  });

  return (
    <>
      <h1 tabIndex={-1} className="ob-h1">
        Where are you based?
      </h1>
      <p className="ob-sub">Employers ask for this on the form. Kairos also uses it to match places.</p>
      <div className="ob-fields">
        <Field label="City" htmlFor="ob-city" error={left.city && !city.trim() ? "Enter your city." : undefined}>
          <Input
            id="ob-city"
            autoComplete="address-level2"
            maxLength={120}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onBlur={() => setLeft((l) => ({ ...l, city: true }))}
          />
        </Field>
        <Field label="Country" htmlFor="ob-country" error={left.country && !country.trim() ? "Choose your country." : undefined}>
          <Input
            id="ob-country"
            autoComplete="country-name"
            maxLength={120}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            onBlur={() => setLeft((l) => ({ ...l, country: true }))}
          />
        </Field>
      </div>
      <p className="ob-help">We do not ask for your street address or ZIP code.</p>
      <div className="mt-6">
        <ChipsInput
          id="ob-locations"
          label="Where would you work?"
          placeholder="Type a city and press Enter"
          autoComplete="off"
          values={locations}
          onChange={(v) => setLocation({ locations: v })}
          {...LOCATION_LIMITS}
          help="Leave empty for anywhere."
        />
      </div>
      <Choice
        name="ob-remote"
        legend="Are remote jobs fine?"
        options={REMOTE}
        value={remoteOk === null ? null : remoteOk ? "yes" : "no"}
        onChange={(v) => setLocation({ remoteOk: v === "yes" })}
        inline
      />
    </>
  );
}
