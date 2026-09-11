"use client";

// PhyStageRail (08-11, UI-SPEC §S2 "Riel de etapas") — navegación persistente de
// las SEIS etapas de `PhyGenericView`: spec → corrida → candidato → árbol →
// geometría → reporte. Las seis existen siempre y en este orden; el riel nunca
// bloquea ni oculta etapas: una etapa `no aplica` se muestra con su causa en
// tooltip (la ausencia se declara, no se esconde). Click desplaza suavemente al
// `Panel` con id `phy-stage-{id}` (lo pone la vista genérica, 08-12).
//
// Cinco estados de dot, sólo con tokens de marca (cero hex, RQ-G-5):
//   pending        `--ink-dim` hueco
//   active         `--electric` relleno  (+ texto electric + aria-current="step")
//   complete       `--success` relleno
//   not_applicable `--ink-dim` con glifo ⊘ (texto, no dot)
//   degraded       `--warning` relleno
// El estado nunca se comunica sólo por color: cada fila lleva su nombre y un
// texto sólo-lector con el estado (verificable en escala de grises).
//
// Layout: sticky a 24px del top y 200px de ancho en ≥1280px (`xl:`); por debajo
// colapsa a una barra horizontal scrollable de 40px sobre el contenido. Son dos
// renders del MISMO markup condicionados por clase.

import { monoStyle } from "./ui";

export type PhyStageId = "spec" | "run" | "candidate" | "tree" | "geometry" | "report";

export type PhyStageState = "pending" | "active" | "complete" | "not_applicable" | "degraded";

export const PHY_STAGES: { id: PhyStageId; label: string; number: number }[] = [
  { id: "spec", label: "Spec", number: 1 },
  { id: "run", label: "Corrida", number: 2 },
  { id: "candidate", label: "Candidato", number: 3 },
  { id: "tree", label: "Árbol", number: 4 },
  { id: "geometry", label: "Geometría", number: 5 },
  { id: "report", label: "Reporte", number: 6 },
];

/** Etiqueta textual del estado (sólo-lector y tooltip): el color nunca va solo. */
const STATE_LABEL: Record<PhyStageState, string> = {
  pending: "pendiente",
  active: "activa",
  complete: "completa",
  not_applicable: "no aplica",
  degraded: "degradada",
};

export interface PhyStageRailProps {
  states: Record<PhyStageId, PhyStageState>;
  active: PhyStageId;
  /** Causa de una etapa `not_applicable` — se muestra como tooltip de la fila. */
  reasons?: Partial<Record<PhyStageId, string>>;
  onSelect: (id: PhyStageId) => void;
}

/** Elemento DOM del `Panel` de una etapa (contrato con la vista genérica). */
export function phyStageElementId(id: PhyStageId): string {
  return `phy-stage-${id}`;
}

function StageDot({ state }: { state: PhyStageState }) {
  if (state === "not_applicable") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex w-2 shrink-0 items-center justify-center leading-none"
        style={{ color: "var(--ink-dim)", fontSize: "12px" }}
      >
        ⊘
      </span>
    );
  }
  const fill = {
    pending: "transparent",
    active: "var(--electric)",
    complete: "var(--success)",
    degraded: "var(--warning)",
  }[state];
  const border = state === "pending" ? "var(--ink-dim)" : fill;
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ background: fill, border: `1px solid ${border}` }}
    />
  );
}

function StageList({
  states,
  active,
  reasons,
  onSelect,
  orientation,
}: PhyStageRailProps & { orientation: "vertical" | "horizontal" }) {
  const go = (id: PhyStageId) => {
    if (typeof document !== "undefined") {
      document
        .getElementById(phyStageElementId(id))
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    onSelect(id);
  };

  return (
    <ol
      className={
        orientation === "vertical"
          ? "flex flex-col"
          : "flex h-10 items-center gap-2 overflow-x-auto"
      }
      style={{ listStyle: "none", margin: 0, padding: 0 }}
    >
      {PHY_STAGES.map((stage) => {
        const state = states[stage.id] ?? "pending";
        const isActive = stage.id === active;
        const reason = state === "not_applicable" ? reasons?.[stage.id] : undefined;
        const color =
          isActive
            ? "var(--electric)"
            : state === "not_applicable" || state === "pending"
              ? "var(--ink-dim)"
              : "var(--ink-muted)";
        return (
          <li key={stage.id} className="shrink-0">
            <button
              type="button"
              onClick={() => go(stage.id)}
              aria-current={isActive ? "step" : undefined}
              title={reason ?? `${stage.label} — ${STATE_LABEL[state]}`}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{ ...monoStyle, fontSize: "12px", color, background: "transparent", border: "none", cursor: "pointer" }}
            >
              <StageDot state={state} />
              <span>{stage.label}</span>
              <span className="sr-only">{` — ${STATE_LABEL[state]}`}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function PhyStageRail(props: PhyStageRailProps) {
  return (
    <>
      <nav
        aria-label="Etapas del diseño"
        className="sticky top-6 hidden w-[200px] shrink-0 flex-col self-start xl:flex"
      >
        <StageList {...props} orientation="vertical" />
      </nav>
      <nav
        aria-label="Etapas del diseño"
        className="flex h-10 w-full overflow-x-auto gap-2 xl:hidden"
      >
        <StageList {...props} orientation="horizontal" />
      </nav>
    </>
  );
}

export default PhyStageRail;
