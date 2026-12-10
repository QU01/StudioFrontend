"use client";

// Pestaña «Gestión técnica» de una baseline 2.0 (fase 25, SYS-64; D-498, D-499, D-500, D-501, D-518, D-522).
//
// - Contenedor de la gestión técnica: un control segmentado cuyo primer segmento, «Cambios», pinta el panel de
//   solicitudes y órdenes de cambio (`ChangesPanel`). Los segmentos de variantes y de seguimiento los añaden los
//   planes 25-19 y 25-22 en este mismo control.
// - D-522: sin UI-SPEC propia; sigue las primitivas de `ui.tsx` (`SysCard`, `FOCUS_RING`) y todo el texto sale de
//   `i18n/systems.ts` (D-162).
// - Amenazas T-25-1701..T-25-1704: este contenedor no pinta datos del servidor; el panel los pinta como texto de
//   React, envía los hashes que vio la persona y nunca un autor (sale del JWT).

import { useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import type { SystemSpecJson } from "@/lib/systemsTypes";
import { ChangesPanel } from "./ChangesPanel";
import { FOCUS_RING } from "./ui";

/** Segmentos de la pestaña; 25-19 y 25-22 añaden los suyos aquí. */
const SEGMENTS = [{ id: "changes", labelKey: "systems.management.segments.changes" }] as const;

type SegmentId = (typeof SEGMENTS)[number]["id"];

export interface ManagementViewProps {
  name: string;
  /** Versión en pantalla: base por defecto de una solicitud nueva. */
  version: string;
  /** Spec de la versión en pantalla: de ella salen los elementos que se pueden elegir. */
  spec: SystemSpecJson;
}

export function ManagementView({ name, version, spec }: ManagementViewProps) {
  const t = useT();
  const [segment, setSegment] = useState<SegmentId>("changes");

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : -1;
    const next = SEGMENTS[(index + step + SEGMENTS.length) % SEGMENTS.length];
    setSegment(next.id);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        role="tablist"
        aria-label={t("systems.management.segmentsLabel")}
        style={{
          display: "inline-flex",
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
      {segment === "changes" ? (
        <div role="tabpanel" aria-label={t("systems.management.segments.changes")}>
          <ChangesPanel name={name} version={version} spec={spec} />
        </div>
      ) : null}
    </div>
  );
}
