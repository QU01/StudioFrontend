"use client";

// StageRail — stepper lateral izquierdo del workflow builder (F4 §4.3).
// Seis etapas con estado visual: ✓ completa · ○ pendiente · ⚠ con avisos. Cada etapa
// lleva su color de etapa (punto, UI-SPEC R-6) y una línea con el valor que la decide,
// como la cadena de las tarjetas de la lista. Navegable con ratón y teclado (↑/↓ mueven
// el foco, Enter/Espacio activan). Se apila encima del panel a anchura de móvil.

import { useRef } from "react";
import { Check } from "lucide-react";
import { useT } from "@/lib/i18n";

export type StageState = "done" | "todo" | "warn";

export interface StageItem {
  id: string;
  label: string;
  state: StageState;
  /** Color de etapa del punto. */
  tone?: string;
  /** Una línea con lo que decide la etapa (ref del modelo, fidelidad, estrategia…). */
  summary?: string;
}

interface StageRailProps {
  stages: StageItem[];
  active: string;
  onSelect: (id: string) => void;
}

function StateMark({ state }: { state: StageState }) {
  if (state === "done") {
    return <Check size={14} aria-hidden="true" className="shrink-0" style={{ color: "var(--success)" }} />;
  }
  if (state === "warn") {
    return (
      <span aria-hidden="true" className="shrink-0 text-xs" style={{ color: "var(--warning)" }}>
        ⚠
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="shrink-0 text-xs text-[var(--ink-dim)]">
      ○
    </span>
  );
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
      className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5"
    >
      {stages.map((stage, i) => {
        const isActive = stage.id === active;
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
            className={
              "flex w-full items-center gap-3 rounded-[10px] border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[var(--electric)] " +
              (isActive
                ? "border-[var(--accent)] bg-[var(--surface-2)]"
                : "border-[var(--border)] hover:bg-[var(--surface-3)]")
            }
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: stage.tone ?? "var(--ink-dim)" }}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[11px] text-[var(--ink-dim)]">
                {t("designWorkflows.builder.rail.step", { n: i + 1 })}
              </span>
              <span
                className={
                  "truncate text-[13.5px] " +
                  (isActive ? "font-semibold text-[var(--ink-primary)]" : "text-[var(--ink-primary)]")
                }
              >
                {stage.label}
              </span>
              {stage.summary ? (
                <span className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--ink-muted)]" title={stage.summary}>
                  {stage.summary}
                </span>
              ) : null}
            </span>
            <StateMark state={stage.state} />
          </button>
        );
      })}
    </nav>
  );
}
