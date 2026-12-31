"use client";

import type { ReactNode } from "react";

const base =
  "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-45";

export const btn = {
  primary: `${base} bg-[var(--electric)] text-[var(--surface-0)] hover:bg-[var(--electric-bright)]`,
  quiet: `${base} bg-[var(--surface-3)] text-[var(--ink-primary)] hover:bg-[var(--border-strong)]`,
  ghost: `${base} text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]`,
  danger: `${base} bg-[var(--error)] text-[var(--surface-0)] hover:brightness-110`,
} as const;

export function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-35"
    >
      {children}
    </button>
  );
}
