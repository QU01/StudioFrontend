"use client";

// Pestaña Decisiones del espacio de trabajo (fase 19, D-400, SYS-40). Sólo en baselines 1.1.
//
// - Todas las decisiones de la spec: las acordadas y retiradas son sólo registro; una propuesta con
//   referencias da un aviso de G1.
// - Una referencia es un enlace si nombra un requisito, una necesidad, un caso de verificación, un nodo
//   o una decisión; las demás (interfaces, presupuestos…) salen como texto.
// - Textos del servidor como nodos de texto de React (T-19-18).

import { useMemo, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleMinus, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { EstadoDecision, SystemSpecJson } from "@/lib/systemsTypes";
import { useRowHighlight, type FocusRequest } from "./NeedsPanel";
import { FOCUS_RING, StatusChip, SysCard, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";

const ESTADO_VISUAL: Record<EstadoDecision, { tone: Tone; icon: LucideIcon }> = {
  propuesta: { tone: "warning", icon: Circle },
  acordada: { tone: "success", icon: CircleCheck },
  retirada: { tone: "neutral", icon: CircleMinus },
};

export function DecisionsPanel({
  spec,
  focusRequest,
  onOpenRef,
}: {
  spec: SystemSpecJson;
  /** Decisión que se abre desde una causa de G1. */
  focusRequest: FocusRequest | null;
  /** Abre el elemento de la spec con ese id. */
  onOpenRef: (id: string) => void;
}) {
  const t = useT();
  const decisions = spec.decisions ?? [];
  const { setRowRef, rowStyle } = useRowHighlight(focusRequest);
  const openable = useMemo(
    () =>
      new Set(
        [
          ...(spec.requirements ?? []),
          ...(spec.needs ?? []),
          ...(spec.verifications ?? []),
          ...(spec.decisions ?? []),
          ...(spec.product_tree ?? []),
        ].map((x) => x.id),
      ),
    [spec],
  );
  const none = <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;

  const th: CSSProperties = {
    textAlign: "left",
    padding: "12px 16px",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.4,
    color: "var(--ink-muted)",
    borderBottom: "1px solid var(--sys-line)",
    whiteSpace: "nowrap",
  };
  const td: CSSProperties = {
    padding: "12px 16px",
    fontSize: 14,
    lineHeight: 1.5,
    borderBottom: "1px solid var(--sys-divider)",
    verticalAlign: "top",
  };
  const prose: CSSProperties = { ...td, whiteSpace: "pre-line", overflowWrap: "anywhere" };
  const refStyle: CSSProperties = { fontFamily: MONO, fontSize: 12, lineHeight: 1.4 };
  const linkStyle: CSSProperties = {
    ...refStyle,
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--sys-link)",
    cursor: "pointer",
    textAlign: "left",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>
        {t("systems.decisions.count", { n: decisions.length })}
      </span>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)" }}>
        {t("systems.decisions.hint")}
      </p>

      {decisions.length === 0 ? (
        <SysCard>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{t("systems.decisions.empty")}</p>
        </SysCard>
      ) : (
        <SysCard padding={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 1040, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t("systems.decisions.cols.id")}</th>
                <th style={th}>{t("systems.decisions.cols.title")}</th>
                <th style={th}>{t("systems.decisions.cols.status")}</th>
                <th style={th}>{t("systems.decisions.cols.date")}</th>
                <th style={th}>{t("systems.decisions.cols.refs")}</th>
                <th style={th}>{t("systems.decisions.cols.text")}</th>
                <th style={th}>{t("systems.decisions.cols.rationale")}</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((d) => {
                const estado: EstadoDecision = d.estado ?? "propuesta";
                const visual = Object.hasOwn(ESTADO_VISUAL, estado) ? ESTADO_VISUAL[estado] : null;
                const refs = [...new Set(d.ref_ids ?? [])];
                return (
                  <tr
                    key={d.id}
                    ref={(el) => setRowRef(d.id, el)}
                    className={estado === "retirada" ? "opacity-60" : undefined}
                    style={rowStyle(d.id)}
                  >
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-primary)", whiteSpace: "nowrap" }}>{d.id}</td>
                    <td style={{ ...td, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>{d.titulo}</td>
                    <td style={td}>
                      {visual ? (
                        <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.states.${estado}`)} />
                      ) : (
                        <StatusChip tone="neutral" icon={Circle} label={estado} />
                      )}
                    </td>
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-muted)", whiteSpace: "nowrap" }}>
                      {d.fecha || t("systems.common.none")}
                    </td>
                    <td style={td}>
                      {refs.length === 0 ? (
                        <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                          {t("systems.decisions.noRefs")}
                        </span>
                      ) : (
                        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                          {refs.map((id) => (
                            <li key={id}>
                              {openable.has(id) ? (
                                <button
                                  type="button"
                                  className={`hover:underline ${FOCUS_RING}`}
                                  style={linkStyle}
                                  aria-label={t("systems.decisions.openRef", { ref: id })}
                                  onClick={() => onOpenRef(id)}
                                >
                                  {id}
                                </button>
                              ) : (
                                <span style={{ ...refStyle, color: "var(--ink-muted)" }}>{id}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td style={{ ...prose, color: "var(--ink-primary)" }}>{d.texto}</td>
                    <td style={{ ...prose, color: "var(--ink-muted)" }}>{d.rationale || none}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </SysCard>
      )}
    </div>
  );
}
