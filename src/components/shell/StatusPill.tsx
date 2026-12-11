"use client";

import type { AriaRole, ReactNode } from "react";
import { chrome } from "@/lib/ui/chrome";

export interface StatusPillProps {
  tone: "ok" | "err" | "warn" | "info" | "neutral";
  children: ReactNode;
  dot?: boolean;
  dashed?: boolean;
  as?: "span" | "button";
  onClick?: () => void;
  ariaLive?: "polite" | "off";
  role?: AriaRole;
}

export function StatusPill({ tone, children, dot = false, dashed = false, as: Tag = "span", onClick, ariaLive, role }: StatusPillProps) {
  const palette = tone === "neutral" ? { bg: "var(--surface-1)", border: "rgba(255,255,255,0.10)", text: "var(--ink-muted)" } : chrome.pill[tone];
  return (
    <Tag type={Tag === "button" ? "button" : undefined} onClick={onClick} aria-live={ariaLive}
      role={role ?? (ariaLive === "polite" ? "status" : undefined)}
      className={"inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs" + (dashed ? " border-dashed" : "")}
      style={{ background: palette.bg, borderColor: dashed ? "rgba(255,255,255,0.16)" : palette.border, color: palette.text }}>
      {dot && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-current" />}
      {children}
    </Tag>
  );
}
