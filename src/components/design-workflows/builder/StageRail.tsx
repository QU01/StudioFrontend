"use client";

// StageRail — stepper lateral izquierdo del workflow builder (F4 §4.3).
// Seis etapas con estado visual: ● completa · ○ pendiente · ⚠ con avisos.
// Navegable con ratón y teclado (↑/↓ mueven el foco, Enter/Espacio activan).

import { useRef } from "react";

import { useT } from "@/lib/i18n";

export type StageState = "done" | "todo" | "warn";

export interface StageItem {
  id: string;
  label: string;
  state: StageState;
}

interface StageRailProps {
  stages: StageItem[];
  active: string;
  onSelect: (id: string) => void;
}

function stateGlyph(state: StageState): { glyph: string; color: string } {
  switch (state) {
    case "done":
      return { glyph: "●", color: "var(--electric)" };
    case "warn":
      return { glyph: "⚠", color: "var(--warning)" };
    default:
      return { glyph: "○", color: "var(--ink-dim)" };
  }
}

export function StageRail({ stages, active, onSelect }: StageRailProps) {
  const t = useT();
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleKeyDown(ev: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const delta = ev.key === "ArrowDown" ? 1 : -1;
      const next = (index + delta + stages.length) % stages.length;
      buttonRefs.current[next]?.focus();
    }
    // Enter/Espacio activan el botón por defecto (onClick nativo).
  }

  return (
    <nav
      aria-label={t("designWorkflows.builder.rail.navLabel")}
      className="flex flex-col gap-1 w-52 flex-shrink-0"
    >
      {stages.map((stage, i) => {
        const isActive = stage.id === active;
        const { glyph, color } = stateGlyph(stage.state);
        return (
          <button
            key={stage.id}
            ref={(el) => {
              buttonRefs.current[i] = el;
            }}
            type="button"
            aria-current={isActive ? "step" : undefined}
            onClick={() => onSelect(stage.id)}
            onKeyDown={(ev) => handleKeyDown(ev, i)}
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-left transition-all"
            style={{
              background: isActive ? "var(--surface-2)" : "transparent",
              border: isActive
                ? "1px solid rgba(58,160,255,0.35)"
                : "1px solid transparent",
            }}
          >
            <span
              aria-hidden
              className="w-4 text-center flex-shrink-0"
              style={{ color, fontSize: "var(--text-xs)" }}
            >
              {glyph}
            </span>
            <span className="flex flex-col min-w-0">
              <span
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: 11,
                  textTransform: "uppercase",
                  letterSpacing: "0.12em",
                  color: "var(--ink-dim)",
                }}
              >
                {t("designWorkflows.builder.rail.step", { n: i + 1 })}
              </span>
              <span
                className="truncate"
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "var(--text-sm)",
                  fontWeight: isActive ? 600 : 400,
                  color: isActive ? "var(--ink-primary)" : "var(--ink-muted)",
                }}
              >
                {stage.label}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}
