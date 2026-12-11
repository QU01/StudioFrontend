"use client";

// QuoRefImpact (CV-6, criterio 1) — «Operaciones posteriores» en la tarjeta de la propuesta de QUO
// (lienzo «Script»): por cada operación detrás de lo que cambia, si conserva su referencia, si queda
// por revisar (con la diferencia medida), si se pierde o si queda sin evaluar. Cada estado lleva
// icono y texto (nunca sólo color). El informe lo calcula el backend con el worker; aquí sólo se
// valida (`lib/cadQuo.parseRefImpact`) y se pinta. Aceptar no se bloquea: lo perdido queda para
// «Volver a elegir» (CV-3) en el árbol tras aceptar.

import type { CSSProperties } from "react";
import { useT } from "@/lib/i18n";
import { parseRefImpact, type RefVerdict } from "@/lib/cadQuo";
import { CadIcon } from "./shell/CadIcon";

const MONO = "var(--quasar-font-mono)";

const STYLE: Record<RefVerdict, { icon: string; color: string }> = {
  conserva: { icon: "check", color: "var(--success)" },
  por_selector: { icon: "check", color: "var(--ink-muted)" },
  aproximada: { icon: "warning", color: "var(--warning)" },
  sin_evaluar: { icon: "cancel", color: "var(--ink-dim)" },
  perdida: { icon: "link-broken", color: "var(--error)" },
};

const rowStyle: CSSProperties = { display: "flex", alignItems: "center", gap: "8px", minHeight: "24px" };

export function QuoRefImpact({ raw, stepLabel }: { raw: unknown; stepLabel?: (stepId: string) => string }) {
  const t = useT();
  const impact = parseRefImpact(raw);
  if (!impact) return null;
  if (impact.status === "not_computed") {
    return (
      <p style={{ margin: 0, fontFamily: MONO, fontSize: "10.5px", color: "var(--ink-dim)" }}>
        {t("cad.quo.impact.notComputed", { reason: impact.motivo ?? "" })}
      </p>
    );
  }
  return (
    <section aria-label={t("cad.quo.impact.title")} className="flex flex-col gap-1" data-testid="quo-ref-impact">
      <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "11px", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--ink-dim)" }}>
        {t("cad.quo.impact.title")}
      </span>
      <ul className="m-0 flex list-none flex-col p-0">
        {impact.steps.map((s) => {
          const st = STYLE[s.verdict];
          const moved = s.refs.find((r) => r.c_mm !== undefined && r.status === "aproximada")?.c_mm;
          const ambigua = s.refs.some((r) => r.ambigua);
          return (
            <li key={s.step_id} style={rowStyle} data-verdict={s.verdict}>
              <span role="img" aria-label={t(`cad.quo.impact.verdict.${s.verdict}`)} className="inline-flex shrink-0" style={{ color: st.color }}>
                <CadIcon name={st.icon} />
              </span>
              <span className="min-w-0 flex-1 truncate" style={{ fontSize: "12.5px", color: "var(--ink-primary)" }}>
                {stepLabel ? stepLabel(s.step_id) : s.step_id}
              </span>
              <span className="shrink-0" style={{ fontFamily: MONO, fontSize: "10.5px", color: st.color }}>
                {t(`cad.quo.impact.verdict.${s.verdict}`)}
                {moved !== undefined ? ` · ${t("cad.quo.impact.moved", { mm: moved.toFixed(moved < 10 ? 2 : 1) })}` : ""}
                {ambigua ? ` · ${t("cad.quo.impact.ambiguous")}` : ""}
              </span>
              {s.failing ? (
                <span className="inline-flex shrink-0 items-center gap-1" style={{ fontFamily: MONO, fontSize: "10.5px", color: "var(--error)" }}>
                  <CadIcon name="cancel" />
                  {t("cad.quo.impact.stepFails", { status: s.failing })}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {impact.toRepick.length ? (
        <p role="note" style={{ margin: 0, fontSize: "12px", color: "var(--warning)", lineHeight: 1.45 }}>
          {t("cad.quo.impact.repick", { steps: impact.toRepick.map((id) => (stepLabel ? stepLabel(id) : id)).join(", ") })}
        </p>
      ) : null}
      {impact.toRepick.length || impact.counts.sin_evaluar ? (
        <p style={{ margin: 0, fontFamily: MONO, fontSize: "10.5px", color: "var(--ink-dim)" }}>{t("cad.quo.impact.footer")}</p>
      ) : null}
    </section>
  );
}

export default QuoRefImpact;
