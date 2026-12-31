"use client";

// Pestaña «Ciclo de vida y acuerdos» de una baseline 2.0 (fase 26, SYS-69..SYS-72; D-536..D-547).
//
// - Contenedor con un control segmentado, como `ManagementView`: criterios de gate, unidades construidas, entrega,
//   operación y sostenimiento, y proveedores. Cada segmento lee su registro al abrirse.
// - No pinta datos del servidor ni pide autor: lo hacen los paneles, y el autor sale del JWT.
// - Tras cada registro avisa con `onLifecycleChanged`: los gates posteriores a G6 leen esos registros en cada
//   veredicto, así que el rail se tiene que volver a evaluar.

import { useRef, useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import type { CatalogVersion, SystemSpecJson } from "@/lib/systemsTypes";
import { AsBuiltPanel } from "./AsBuiltPanel";
import { LifecycleGatesPanel } from "./LifecycleGatesPanel";
import { OperationsPanel } from "./OperationsPanel";
import { SupplierSpecsPanel } from "./SupplierSpecsPanel";
import { FOCUS_RING } from "./ui";

const SEGMENTS = [
  { id: "gates", labelKey: "systems.lifecycle.segments.gates" },
  { id: "asBuilt", labelKey: "systems.lifecycle.segments.asBuilt" },
  { id: "delivery", labelKey: "systems.lifecycle.segments.delivery" },
  { id: "operations", labelKey: "systems.lifecycle.segments.operations" },
  { id: "suppliers", labelKey: "systems.lifecycle.segments.suppliers" },
] as const;

type SegmentId = (typeof SEGMENTS)[number]["id"];

export interface LifecycleViewProps {
  name: string;
  /** Versión en pantalla. */
  version: string;
  spec: SystemSpecJson;
  /** Versiones del catálogo: de ahí salen las aprobadas que autorizan una unidad. `null` si no se pudo leer. */
  versions: readonly CatalogVersion[] | null;
  /** Campaña con la que se pidió el veredicto (`null` = la automática): los criterios usan la misma. */
  campaignId: string | null;
  /** Tras cualquier registro: el contenedor reevalúa el veredicto y el rail. */
  onLifecycleChanged?: () => void;
}

export function LifecycleView({ name, version, spec, versions, campaignId, onLifecycleChanged }: LifecycleViewProps) {
  const t = useT();
  const [segment, setSegment] = useState<SegmentId>("gates");
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : -1;
    const next = (index + step + SEGMENTS.length) % SEGMENTS.length;
    setSegment(SEGMENTS[next].id);
    // El foco sigue a la selección: sin esto se queda en un botón con `tabIndex` -1.
    buttons.current[next]?.focus();
  };

  // Otra versión empieza de cero: cada panel se remonta.
  const key = `${name}@${version}`;
  const common = { name, version, spec, onLifecycleChanged };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        role="tablist"
        aria-label={t("systems.lifecycle.segmentsLabel")}
        style={{
          display: "inline-flex",
          flexWrap: "wrap",
          alignSelf: "flex-start",
          gap: 4,
          padding: 4,
          borderRadius: 12,
          background: "var(--surface-2)",
          border: "1px solid var(--surface-3)",
        }}
      >
        {SEGMENTS.map((s, i) => {
          const active = s.id === segment;
          return (
            <button
              key={s.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => setSegment(s.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={FOCUS_RING}
              style={{
                minHeight: 32,
                padding: "0 14px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 600,
                background: active ? "var(--surface-1)" : "transparent",
                color: active ? "var(--ink-primary)" : "var(--ink-muted)",
              }}
            >
              {t(s.labelKey)}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-label={t(`systems.lifecycle.segments.${segment}`)}>
        {segment === "gates" ? <LifecycleGatesPanel key={key} {...common} campaignId={campaignId} /> : null}
        {segment === "asBuilt" ? <AsBuiltPanel key={key} {...common} versions={versions} /> : null}
        {segment === "delivery" ? <OperationsPanel key={`delivery-${key}`} {...common} versions={versions} mode="delivery" /> : null}
        {segment === "operations" ? (
          <OperationsPanel key={`operations-${key}`} {...common} versions={versions} mode="operations" />
        ) : null}
        {segment === "suppliers" ? <SupplierSpecsPanel key={key} {...common} versions={versions} /> : null}
      </div>
    </div>
  );
}
