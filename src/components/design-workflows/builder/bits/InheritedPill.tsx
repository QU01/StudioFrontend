"use client";

// InheritedPill — pill "heredado" / "override" para todo campo derivado del
// Modelo de Dominio (principio F4 §4.3: divulgación progresiva + procedencia
// visible). En estado override ofrece un reset que devuelve el campo al valor
// heredado del modelo ancla.

import { RotateCcw } from "lucide-react";

import { useT } from "@/lib/i18n";

interface InheritedPillProps {
  /** true ⇒ el usuario fijó un valor propio; false ⇒ hereda del modelo. */
  overridden: boolean;
  /** Valor heredado a mostrar junto al estado (opcional, mono). */
  inheritedValue?: string;
  /** Vuelve al valor heredado (solo visible en override). */
  onReset?: () => void;
}

export function InheritedPill({ overridden, inheritedValue, onReset }: InheritedPillProps) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-flex items-center rounded-full px-2 py-0.5"
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: 11,
          textTransform: "uppercase",
          letterSpacing: "0.12em",
          background: overridden ? "rgba(58,160,255,0.1)" : "transparent",
          border: overridden ? "1px solid var(--electric)" : "1px solid var(--surface-3)",
          color: overridden ? "var(--electric)" : "var(--ink-dim)",
        }}
      >
        {overridden
          ? t("designWorkflows.builder.bits.overridePill")
          : t("designWorkflows.builder.bits.inheritedPill")}
      </span>
      {!overridden && inheritedValue ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "var(--text-xs)",
            color: "var(--ink-dim)",
          }}
        >
          {inheritedValue}
        </span>
      ) : null}
      {overridden && onReset ? (
        <button
          type="button"
          onClick={onReset}
          aria-label={t("designWorkflows.builder.bits.resetAria")}
          title={t("designWorkflows.builder.bits.resetAria")}
          className="inline-flex items-center rounded-md p-1"
          style={{ color: "var(--ink-dim)" }}
        >
          <RotateCcw size={12} />
        </button>
      ) : null}
    </span>
  );
}
