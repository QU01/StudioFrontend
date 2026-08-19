"use client";

// Etapa 5 · Aceptación — los gates R²/cobertura se HEREDAN del Modelo de
// Dominio (pill "heredado", sin override aquí). Lo único configurable es el
// corte por convergencia (opcional): corta antes del presupuesto cuando el
// hipervolumen se estanca; nunca reemplaza a los gates. Al pie, la frase-
// resumen del gate en lenguaje natural generada de lo configurado.

import type { AcceptanceSpec } from "@/lib/designWorkflows";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import { Eyebrow, NumberField, SmallSwitch, cardStyle } from "../bits/controls";
import { InheritedPill } from "../bits/InheritedPill";

interface StageAceptacionProps {
  acceptance: AcceptanceSpec;
  onChange: (a: AcceptanceSpec) => void;
}

const DEFAULT_STALL_ROUNDS = 3;
const DEFAULT_REL_TOL = 0.005;

/** Frase-resumen del gate en lenguaje natural, generada de la configuración. */
export function acceptanceSummary(
  t: Translate,
  acceptance: AcceptanceSpec,
  locale: string,
): string {
  const conv = acceptance.convergencia;
  if (conv) {
    const pct = (conv.hv_rel_tol * 100).toLocaleString(locale, {
      maximumFractionDigits: 3,
    });
    return t("designWorkflows.builder.aceptacion.summaryConvergence", {
      pct,
      rounds: conv.hv_stall_rounds,
    });
  }
  return t("designWorkflows.builder.aceptacion.summaryNoConvergence");
}

export function StageAceptacion({ acceptance, onChange }: StageAceptacionProps) {
  const t = useT();
  const { locale } = useLocale();
  const conv = acceptance.convergencia ?? null;

  return (
    <div className="flex flex-col gap-4">
      {/* Gates heredados */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <div className="flex items-center gap-3 flex-wrap">
          <Eyebrow>{t("designWorkflows.builder.aceptacion.gatesEyebrow")}</Eyebrow>
          <InheritedPill
            overridden={false}
            inheritedValue={t("designWorkflows.builder.aceptacion.gatesInheritedValue")}
          />
        </div>
        <p
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "var(--text-sm)",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          {t("designWorkflows.builder.aceptacion.gatesHelp")}
        </p>
      </div>

      {/* Convergencia opcional */}
      <div className="rounded-lg p-5 flex flex-col gap-4" style={cardStyle}>
        <div className="flex items-center gap-3 flex-wrap">
          <SmallSwitch
            checked={conv != null}
            onChange={(on) =>
              onChange({
                ...acceptance,
                convergencia: on
                  ? { hv_stall_rounds: DEFAULT_STALL_ROUNDS, hv_rel_tol: DEFAULT_REL_TOL }
                  : null,
              })
            }
          />
          <Eyebrow>{t("designWorkflows.builder.aceptacion.convergenceEyebrow")}</Eyebrow>
        </div>
        <p
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "var(--text-sm)",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          {t("designWorkflows.builder.aceptacion.convergenceHelp")}
        </p>
        {conv && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <span
                className="min-w-[128px]"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-primary)",
                }}
              >
                hv_stall_rounds
              </span>
              <NumberField
                value={conv.hv_stall_rounds}
                min={1}
                step={1}
                widthClass="w-24"
                onChange={(n) =>
                  onChange({
                    ...acceptance,
                    convergencia: {
                      ...conv,
                      hv_stall_rounds: Math.max(1, Math.round(n ?? DEFAULT_STALL_ROUNDS)),
                    },
                  })
                }
              />
              <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
                {t("designWorkflows.builder.aceptacion.stallHint")}
              </span>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <span
                className="min-w-[128px]"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-primary)",
                }}
              >
                hv_rel_tol
              </span>
              <NumberField
                value={conv.hv_rel_tol}
                min={0}
                step={0.001}
                widthClass="w-24"
                onChange={(n) =>
                  onChange({
                    ...acceptance,
                    convergencia: { ...conv, hv_rel_tol: n ?? DEFAULT_REL_TOL },
                  })
                }
              />
              <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-dim)" }}>
                {t("designWorkflows.builder.aceptacion.relTolHint")}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Frase-resumen del gate */}
      <div
        className="rounded-lg p-4"
        style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <p
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "var(--text-sm)",
            color: "var(--ink-primary)",
            lineHeight: 1.5,
          }}
        >
          {acceptanceSummary(t, acceptance, locale)}
        </p>
      </div>
    </div>
  );
}
