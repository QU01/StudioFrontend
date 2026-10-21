"use client";

import type { KeyboardEvent } from "react";

export interface SegmentedProps {
  ariaLabel: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  size: 32 | 36;
  mode: "pressed" | "tabs";
}

export function Segmented({ ariaLabel, options, value, onChange, size, mode }: SegmentedProps) {
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (mode !== "tabs") return;
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
      : event.key === "ArrowRight" ? (index + 1) % options.length
      : event.key === "ArrowLeft" ? (index - 1 + options.length) % options.length : null;
    if (next === null) return;
    event.preventDefault();
    onChange(options[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
  return (
    <div role={mode === "tabs" ? "tablist" : "group"} aria-label={ariaLabel} className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-1">
      {options.map((option, index) => (
        <button key={option.id} type="button" role={mode === "tabs" ? "tab" : undefined}
          aria-selected={mode === "tabs" ? value === option.id : undefined}
          aria-pressed={mode === "pressed" ? value === option.id : undefined}
          tabIndex={mode === "pressed" || value === option.id || (!options.some(item => item.id === value) && index === 0) ? 0 : -1}
          onClick={() => onChange(option.id)} onKeyDown={event => navigate(event, index)}
          className={(size === 32 ? "h-8 " : "h-9 ") + "rounded-lg px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--electric)] " +
            (value === option.id ? "bg-[var(--surface-2)] font-semibold text-[var(--ink-primary)]" : "font-normal text-[var(--ink-muted)]")}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
