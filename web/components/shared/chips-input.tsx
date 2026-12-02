"use client";

import { useRef, useState } from "react";
import { Plus, X } from "@phosphor-icons/react";
import { Input } from "@/components/shared/field";
import { addChip } from "@/lib/onboarding/flow";

interface ChipsInputProps {
  id: string;
  label: string;
  optional?: boolean;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
  max: number;
  minLen: number;
  maxLen: number;
  /** Suggestions, filtered by the typed prefix (start of the title or of any word), at most three shown. */
  options?: readonly string[];
  help?: string;
  /** Shown below the help, and read with the field. */
  error?: string;
  autoComplete?: string;
  /**
   * The caller draws the label, help and error (ids `${id}-help` and `${id}-error`, label `htmlFor` the id); this renders
   * the field and its chips only.
   */
  bare?: boolean;
}

const CHIPS = "flex flex-wrap gap-2 mt-2.5";
const CHIP =
  "relative inline-flex min-h-9 max-w-full cursor-pointer items-center gap-1.5 rounded-pill px-3.5 py-1.5 text-left text-[15px] leading-snug wrap-anywhere before:absolute before:-inset-y-1 before:inset-x-0 before:content-['']";

/**
 * Type and press Enter to add a chip; addChip drops blanks, case duplicates and anything past the cap. Text left typed
 * without Enter is added when the field loses focus, which pressing Continue or Save does before it reads the list.
 */
export function ChipsInput({ id, label, optional, placeholder, values, onChange, max, minLen, maxLen, options = [], help, error, autoComplete, bare }: ChipsInputProps) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const q = text.trim().toLowerCase();
  const taken = new Set(values.map((v) => v.toLowerCase()));
  const suggestions =
    values.length >= max ? [] : options.filter((o) => !taken.has(o.toLowerCase()) && (o.toLowerCase().startsWith(q) || o.toLowerCase().includes(` ${q}`))).slice(0, 3);

  const add = (raw: string) => {
    const next = addChip(values, raw, max, minLen, maxLen);
    if (next === values) return;
    onChange(next);
    setText("");
  };

  const hasHelp = bare || help;
  const hasError = !!error;

  return (
    <div className="ob-field">
      {bare ? null : (
        <label htmlFor={id} className="mb-2 block text-sm font-medium text-ink">
          {label}
          {optional ? <span className="font-normal text-faint"> (optional)</span> : null}
        </label>
      )}
      <Input
        ref={input}
        id={id}
        value={text}
        placeholder={placeholder}
        maxLength={maxLen}
        autoComplete={autoComplete}
        enterKeyHint="enter"
        aria-describedby={[hasHelp && `${id}-help`, hasError && `${id}-error`].filter(Boolean).join(" ") || undefined}
        aria-invalid={error ? true : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => add(text)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          add(text);
        }}
      />
      {values.length ? (
        <div className={CHIPS}>
          {values.map((v) => (
            <button
              key={v}
              type="button"
              className={`${CHIP} bg-ink text-on-action`}
              aria-label={`Remove ${v}`}
              onClick={() => {
                onChange(values.filter((x) => x !== v));
                input.current?.focus();
              }}
            >
              {v}
              <X size={14} aria-hidden className="flex-none" />
            </button>
          ))}
        </div>
      ) : null}
      {suggestions.length ? (
        <div className={CHIPS} role="group" aria-label="Suggestions">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              className={`${CHIP} bg-surface text-ink shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--rule)_25%,transparent)] hover:shadow-edge`}
              // Keeps focus in the field, so half-typed text is replaced by the suggestion rather than added on blur.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                add(s);
                input.current?.focus();
              }}
            >
              <Plus size={14} aria-hidden className="flex-none" />
              {s}
            </button>
          ))}
        </div>
      ) : null}
      {!bare && help ? (
        <p id={`${id}-help`} className="mt-2 text-sm text-faint">
          {help}
        </p>
      ) : null}
      {!bare && error ? (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
