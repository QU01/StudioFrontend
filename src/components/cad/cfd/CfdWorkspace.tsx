"use client";

// CfdWorkspace — armazón común de las pantallas del caso CFD (plan CFD nativo, 4.3).
//
// - `CfdWorkspaceHeader`: ruta CAD / pieza / CFD y selector de motor Quasar / Ansys Fluent.
// - `CfdWorkspace`: disposición a tres columnas (pasos, visor, inspector) que se apila en pantallas
//   estrechas. Pinta la columna de pasos y coloca a sus hijos (el visor y el inspector, en el orden
//   que los tenga quien lo monta) con `cfdSlot`: así `MeshStudio` no tiene que reordenar su JSX y
//   las pantallas de las fases 5 y 6 entran igual.

import type { CSSProperties, ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { CfdEngine } from "@/lib/cfdDomain";
import { monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

export const CFD_ENGINES: CfdEngine[] = ["quasar", "fluent"];

export interface CfdWorkspaceHeaderProps {
  part: string | null;
  engine: CfdEngine | "multall";
  onEngine: (e: CfdEngine) => void;
  disabled?: boolean;
}

export function CfdWorkspaceHeader({ part, engine, onEngine, disabled }: CfdWorkspaceHeaderProps) {
  const t = useT();
  const crumb: CSSProperties = { ...monoStyle, fontSize: "12px" };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <nav aria-label="breadcrumb" className="flex min-w-0 items-center gap-1">
        <span style={crumb}>{t("cad.cfd.workspace.crumbCad")}</span>
        <ChevronRight size={12} color="var(--ink-dim)" aria-hidden="true" />
        <span className="max-w-[220px] truncate" style={{ ...crumb, color: "var(--ink-primary)" }} title={part ?? undefined}>
          {part || t("cad.cfd.workspace.noPart")}
        </span>
        <ChevronRight size={12} color="var(--ink-dim)" aria-hidden="true" />
        <span style={{ ...crumb, color: "var(--electric)" }} aria-current="page">
          {t("cad.cfd.workspace.crumbCfd")}
        </span>
      </nav>
      <div className="flex items-center gap-1" role="radiogroup" aria-label={t("cad.cfd.workspace.engine")} title={t("cad.cfd.workspace.engineHint")}>
        <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", marginRight: 4 }}>{t("cad.cfd.workspace.engine")}</span>
        {engine === "multall" && <span data-testid="turbo-engine">MULTALL</span>}
        {CFD_ENGINES.map((e) => (
          <button
            key={e}
            type="button"
            role="radio"
            aria-checked={engine === e}
            disabled={disabled || engine === "multall"}
            title={engine === "multall" ? t("cad.turbo.engineHint") : undefined}
            onClick={() => onEngine(e)}
            className="rounded-md px-2.5 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-50"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: engine === e ? "var(--ink-primary)" : "var(--ink-muted)",
              background: engine === e ? "rgba(58,160,255,0.12)" : "var(--surface-2)",
              border: `1px solid ${engine === e ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
            }}
          >
            {t(e === "quasar" ? "cad.cfd.workspace.engineQuasar" : "cad.cfd.workspace.engineFluent")}
          </button>
        ))}
        {engine === "multall" && <span className="text-xs">{t("cad.turbo.engineHint")}</span>}
      </div>
    </div>
  );
}

export interface CfdWorkspaceProps {
  steps: ReactNode;
  /** El visor y el inspector, cada uno con el estilo de `cfdSlot`. */
  children: ReactNode;
}

const BORDER = "1px solid rgba(255,255,255,0.08)";

/** Estilo de cada hijo del armazón: el visor va en medio y el inspector a la derecha (o debajo). */
export function cfdSlot(slot: "viewer" | "inspector"): CSSProperties {
  return slot === "viewer" ? { order: 2, minHeight: 360 } : { order: 3, borderLeft: BORDER, borderRight: "none" };
}

/** Pasos | visor | inspector en escritorio; en pantallas estrechas, uno debajo de otro. */
export function CfdWorkspace({ steps, children }: CfdWorkspaceProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden" data-testid="cfd-workspace">
      <aside className="shrink-0 overflow-y-auto p-3 lg:w-[232px]" style={{ order: 1, borderRight: BORDER, borderBottom: BORDER }}>
        {steps}
      </aside>
      {children}
    </div>
  );
}
