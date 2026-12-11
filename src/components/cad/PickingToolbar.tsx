"use client";

// PickingToolbar (09-26, 09-VERIFICATION G3; 09-UI-SPEC §S2.4 «Picking 3D»; D-159 slice final,
// D-162, CAD-24) — la affordance PERSISTENTE del picking 3D, montada por el editor ENCIMA del
// visor (fuera del canvas, verificable por SSR sin WebGL).
//
// Por qué existe: el toggle «Seleccionar en el visor» de 09-18 sólo aparecía dentro del panel
// de parámetros para un paso con campo `selector` y con paso previo; el fundador no lo
// encontró («lo único que me deja hacer el visor es rotar»). Esta barra está SIEMPRE visible
// y, cuando el modo no está disponible, dice por qué y qué hacer:
//   · `ready`       ⇒ botón ghost `MousePointerClick` habilitado, `aria-pressed` = modo activo;
//                     activo ⇒ pill «Haz click en una cara del visor; Esc cancela» / «preparando…».
//   · `no_step`     ⇒ botón deshabilitado + hint VISIBLE «Selecciona un paso con selector de
//                     caras…» + CTA ghost `Plus` «Añadir fillet» (crea el paso tras el seleccionado).
//   · `no_selector` ⇒ hint «“{label}” no tiene selector de caras…» + CTA «Añadir fillet».
//   · `no_previous` ⇒ hint «“{label}” necesita un paso que produzca geometría antes…» (sin CTA).
//   · `readOnly`    ⇒ todo deshabilitado con `title` = `cad.tree.readOnlyTitle`.
//
// El estado NO se decide aquí: llega como `PickTarget` de `cadDocument.pickTarget` (puro,
// probado en `cad-document`); el toggle del panel (`SelectorInput`) sigue existiendo y ambos
// llaman al mismo `startPick` del editor (toggle idempotente). Estilos idénticos al toggle de
// `SelectorInput` (activo: `--electric` + `--surface-3`); ningún estado sólo por color (el
// hint es texto). Un solo CTA electric por superficie (§V6): aquí todo es ghost. La barra
// nunca recibe ni pinta índices de cara (D-159, T-09-13). Copy por `t` (`cad.picking.*`).

import type { CSSProperties } from "react";
import { MousePointerClick, Plus } from "lucide-react";
import { labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import type { PickTarget } from "@/lib/cadDocument";

export interface PickingToolbarProps {
  /** Objetivo del picking derivado del documento (`cadDocument.pickTarget`). */
  target: PickTarget;
  /** Modo «Seleccionar en el visor» activo (`aria-pressed`). */
  active: boolean;
  /** Preparando la geometría previa al paso (preview truncado) antes de poder clicar. */
  loading: boolean;
  /** Sólo lectura (degradado, script libre, propuesta pendiente…): todo deshabilitado. */
  readOnly: boolean;
  /** Etiqueta traducida del paso seleccionado (`cad.ops.*`) para los hints; null sin paso. */
  stepLabel: string | null;
  /** Activa/cancela el modo para el campo `selector` del paso (`startPick` del editor). */
  onToggle: (stepId: string, field: string) => void;
  /** Crea un fillet tras el paso seleccionado (CTA de `no_step` / `no_selector`); sin él no hay CTA. */
  onAddFillet?: () => void;
  /**
   * 09-28 (rediseño): en la barra superior del editor. El botón sigue SIEMPRE visible y el motivo
   * de por qué no está disponible va en su `title` (tooltip); sólo se pinta texto con el modo
   * activo (la pill «Haz click en una cara…»). Sin CTA: «Añadir fillet» vive en el menú del árbol.
   */
  compact?: boolean;
}

const toggleClass =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

const hintStyle: CSSProperties = { ...labelStyle, textTransform: "none", letterSpacing: 0, color: "var(--ink-muted)" };

export function PickingToolbar({ target, active, loading, readOnly, stepLabel, onToggle, onAddFillet, compact = false }: PickingToolbarProps) {
  const t = useT();
  const ready = target.kind === "ready";
  const label = stepLabel ?? (target.kind === "no_step" ? "" : target.stepId);
  const stateHint =
    target.kind === "no_step"
      ? t("cad.picking.hintNoStep")
      : target.kind === "no_selector"
        ? t("cad.picking.hintNoSelector", { label })
        : target.kind === "no_previous"
          ? t("cad.picking.hintNoPrevious", { label })
          : null;
  const title = readOnly ? t("cad.tree.readOnlyTitle") : (stateHint ?? (active ? t("cad.picking.hint") : t("cad.picking.button")));
  const showCta = !compact && !readOnly && onAddFillet !== undefined && (target.kind === "no_step" || target.kind === "no_selector");

  return (
    <div role="group" aria-label={t("cad.picking.toolbarLabel")} className={compact ? "flex items-center gap-2" : "flex min-h-8 items-center gap-2 flex-wrap pb-2"}>
      <button
        type="button"
        onClick={() => (ready ? onToggle(target.stepId, target.field) : undefined)}
        disabled={readOnly || !ready}
        aria-pressed={active}
        aria-label={t("cad.picking.button")}
        title={title}
        className={compact ? `${toggleClass} shrink-0 whitespace-nowrap` : toggleClass}
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          background: active ? "var(--surface-3)" : "transparent",
          color: active ? "var(--electric)" : "var(--ink-muted)",
          border: `1px solid ${active ? "var(--electric)" : "var(--surface-3)"}`,
          cursor: "pointer",
        }}
      >
        <MousePointerClick size={14} aria-hidden="true" />
        {/* En la barra del editor (`compact`, dentro de su `@container`) el texto cede primero. */}
        <span className={compact ? "@max-[112rem]:hidden" : undefined}>{t("cad.picking.button")}</span>
      </button>
      {active ? (
        <span style={compact ? { ...hintStyle, whiteSpace: "nowrap" } : hintStyle} aria-live="polite">
          {loading ? t("cad.picking.loading") : t("cad.picking.hint")}
        </span>
      ) : stateHint && !compact ? (
        <span style={hintStyle}>{stateHint}</span>
      ) : null}
      {showCta ? (
        <button
          type="button"
          onClick={onAddFillet}
          title={t("cad.picking.addFillet")}
          className={toggleClass}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            background: "transparent",
            color: "var(--ink-muted)",
            border: "1px solid var(--surface-3)",
            cursor: "pointer",
          }}
        >
          <Plus size={14} aria-hidden="true" />
          {t("cad.picking.addFillet")}
        </button>
      ) : null}
    </div>
  );
}

export default PickingToolbar;
