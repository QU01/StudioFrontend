"use client";

import type { ReactNode } from "react";
import { chrome } from "@/lib/ui/chrome";

export interface ModuleHeaderProps {
  glyphColor?: string;
  title: string;
  subtitle: string;
  children?: ReactNode;
}

export function ModuleHeader({ glyphColor = "var(--electric)", title, subtitle, children }: ModuleHeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-7 gap-y-4 border-b border-[var(--border)] px-6 py-3.5" style={{ background: chrome.header }}>
      <div className="flex items-center gap-3">
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
          <circle cx="13" cy="13" r="11.5" stroke={glyphColor} strokeWidth="1.5" />
          <circle cx="13" cy="13" r="6" stroke={glyphColor} strokeWidth="1.5" opacity=".55" />
          <circle cx="13" cy="13" r="2" fill={glyphColor} />
        </svg>
        <div>
          <h1 className="font-heading text-[15px] font-bold uppercase tracking-[0.14em]">{title}</h1>
          <p className="text-xs text-[var(--ink-dim)]">{subtitle}</p>
        </div>
      </div>
      {children}
    </header>
  );
}
