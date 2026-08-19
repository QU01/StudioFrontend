"use client";

// Section colapsable — copia del helper de DesignRunConfigurator (chevron +
// título sans 600 sobre surface-1). La divulgación progresiva del builder
// ("Ajustes finos") se apoya en este mismo componente.

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export function Section({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-4 py-3"
        style={{ background: "transparent" }}
      >
        {open ? (
          <ChevronDown size={16} style={{ color: "var(--ink-dim)" }} />
        ) : (
          <ChevronRight size={16} style={{ color: "var(--ink-dim)" }} />
        )}
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "var(--text-sm)",
            fontWeight: 600,
            color: "var(--ink-primary)",
          }}
        >
          {title}
        </span>
      </button>
      {open && <div className="px-4 pb-4 pt-1">{children}</div>}
    </div>
  );
}
