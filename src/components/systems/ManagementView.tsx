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
// - 25-18 (D-515, D-521): pasa al panel «Editar el borrador de la orden» (`onEditOrderDraft`) y lo que hay que
//   abrir al montar (`focus`: una orden o el registro de una solicitud).
// - 25-19 (D-502..D-504): el segmento «Variante» sólo aparece si la spec en pantalla declara un origen propio
//   (`selfDeclaredOrigin`, espejo de `management.origin_ref`) y pinta `VariantComparison`.

import { useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import type { SystemSpecJson } from "@/lib/systemsTypes";
import { ChangesPanel } from "./ChangesPanel";
import { VariantComparison, selfDeclaredOrigin } from "./VariantComparison";
import { FOCUS_RING } from "./ui";

/** Segmentos de la pestaña; «Variante» sólo con un origen autodeclarado. 25-22 añade el suyo aquí. */
const SEGMENTS = [
  { id: "changes", labelKey: "systems.management.segments.changes" },
  { id: "variant", labelKey: "systems.management.segments.variant" },
] as const;

type SegmentId = (typeof SEGMENTS)[number]["id"];

/**
 * Qué abrir al montar el panel «Cambios» (25-18): una orden concreta (vuelta desde la revisión o desde su
 * borrador) o el formulario de registro (D-521: publicar sin orden sobre una base aprobada).
 */
export type ManagementFocus = { kind: "order"; crId: string } | { kind: "file" };

export interface ManagementViewProps {
  name: string;
  /** Versión en pantalla: base por defecto de una solicitud nueva. */
  version: string;
  /** Spec de la versión en pantalla: de ella salen los elementos que se pueden elegir. */
  spec: SystemSpecJson;
  /** «Editar el borrador de la orden»: abre la autoría en modo `order` (25-18, D-515). */
  onEditOrderDraft?: (crId: string, baseVersion: string) => void;
  /** Orden o registro que se abre al montar; sólo cuenta en el montaje. */
  focus?: ManagementFocus | null;
}

export function ManagementView({ name, version, spec, onEditOrderDraft, focus = null }: ManagementViewProps) {
  const t = useT();
  const [chosen, setSegment] = useState<SegmentId>("changes");
  const hasOrigin = selfDeclaredOrigin(spec, name) !== null;
  const visible = SEGMENTS.filter((s) => s.id !== "variant" || hasOrigin);
  // Un segmento que deja de verse (otra versión sin origen) vuelve a «Cambios».
  const segment: SegmentId = visible.some((s) => s.id === chosen) ? chosen : "changes";

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : -1;
    const next = visible[(index + step + visible.length) % visible.length];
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
        {visible.map((s, i) => {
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
          <ChangesPanel
            name={name}
            version={version}
            spec={spec}
            onEditOrderDraft={onEditOrderDraft}
            initialSelected={focus?.kind === "order" ? focus.crId : null}
            initialFiling={focus?.kind === "file"}
          />
        </div>
      ) : null}
      {segment === "variant" ? (
        <div role="tabpanel" aria-label={t("systems.management.segments.variant")}>
          <VariantComparison key={`${name}@${version}`} name={name} version={version} spec={spec} />
        </div>
      ) : null}
    </div>
  );
}
