"use client";

import type { KeyboardEvent } from "react";

export interface ModuleTabsProps {
  ariaLabel: string;
  tabs: { id: string; label: string; count?: number }[];
  active: string;
  onChange: (id: string) => void;
}

export function ModuleTabs({ ariaLabel, tabs, active, onChange }: ModuleTabsProps) {
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
      : event.key === "ArrowRight" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length : null;
    if (next === null) return;
    event.preventDefault();
    onChange(tabs[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
  return (
    <div role="tablist" aria-label={ariaLabel} className="flex flex-wrap gap-1">
      {tabs.map((tab, index) => (
        <button key={tab.id} type="button" role="tab" aria-selected={active === tab.id}
          tabIndex={active === tab.id || (!tabs.some(item => item.id === active) && index === 0) ? 0 : -1}
          onClick={() => onChange(tab.id)} onKeyDown={event => navigate(event, index)}
          className={"inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--electric)] " +
            (active === tab.id ? "bg-[var(--surface-2)] font-semibold text-[var(--ink-primary)]" : "font-normal text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]")}>
          {tab.label}
          {tab.count !== undefined && <span className="font-mono text-xs font-normal text-[var(--ink-dim)]">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
