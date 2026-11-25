"use client";

// Pestaña Necesidades del espacio de trabajo (fase 19, pantalla 2 del lienzo sin medida de
// efectividad, que es de la fase 20; D-397, D-398, SYS-40). Sólo en baselines 1.1.
//
// - Una fila por necesidad de la spec con los requisitos no retirados que la cubren (`needCoverage`).
//   Acordada sin cubrir bloquea G1 (error); propuesta, por confirmar o sin estado, aviso (warning);
//   retirada, fila atenuada. El tono va siempre con icono y texto.
// - Los requisitos abren su fila en Requisitos; `focusRequest` desplaza a una necesidad y la resalta
//   2 s.
// - También viven aquí la petición de foco, el resaltado de fila y los textos de estado que comparten
//   Requisitos y Decisiones.
// - Textos del servidor como nodos de texto de React (T-19-18).

import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from "react";
import { Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, type LucideIcon } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { needCoverage, type NeedCoverageKind } from "@/lib/systemsModel";
import type { EstadoRequisito, Prioridad, SystemSpecJson } from "@/lib/systemsTypes";
import { FOCUS_RING, StatusChip, SysCard, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HIGHLIGHT_BG = "rgba(58,160,255,0.16)";
const HIGHLIGHT_MS = 2000;

// ── Resaltado de fila ────────────────────────────────────────────────────────

/** Petición de abrir una fila; el `nonce` permite repetir la misma. */
export type FocusRequest = { id: string; nonce: number };

/** Desplaza la tabla a la fila pedida y la resalta 2 s. */
export function useRowHighlight(request: FocusRequest | null) {
  const [highlight, setHighlight] = useState<{ id: string; reduced: boolean; on: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  const applyRequest = useEffectEvent((id: string) => {
    if (!rowRefs.current.has(id)) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    setHighlight({ id, reduced, on: true });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHighlight((h) => (h ? { ...h, on: false } : h));
    }, HIGHLIGHT_MS);
  });
  const nonce = request?.nonce ?? null;
  const requestId = request?.id ?? null;
  useEffect(() => {
    if (nonce === null || requestId === null) return;
    const timer = window.setTimeout(() => applyRequest(requestId), 0);
    return () => window.clearTimeout(timer);
  }, [nonce, requestId]);

  useEffect(() => {
    if (!highlight?.on) return;
    rowRefs.current
      .get(highlight.id)
      ?.scrollIntoView({ block: "center", behavior: highlight.reduced ? "auto" : "smooth" });
  }, [highlight]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return {
    setRowRef: (id: string, el: HTMLTableRowElement | null) => {
      if (el) rowRefs.current.set(id, el);
      else rowRefs.current.delete(id);
    },
    rowStyle: (id: string): CSSProperties => ({
      background: highlight?.on === true && highlight.id === id ? HIGHLIGHT_BG : "transparent",
      transition: highlight?.reduced ? "none" : "background-color 400ms ease",
    }),
  };
}

// ── Estado y prioridad ───────────────────────────────────────────────────────

const ESTADO_VISUAL: Record<EstadoRequisito, { tone: Tone; icon: LucideIcon }> = {
  propuesto: { tone: "warning", icon: Circle },
  por_confirmar: { tone: "info", icon: CircleAlert },
  acordado: { tone: "success", icon: CircleCheck },
  retirado: { tone: "neutral", icon: CircleMinus },
};
const PRIORIDADES: ReadonlySet<string> = new Set<Prioridad>(["alta", "media", "baja"]);

/** Estado declarado de una necesidad o de un requisito 1.1; sin él cuenta como propuesto. */
export function EstadoChip({ estado }: { estado: EstadoRequisito | null | undefined }) {
  const t = useT();
  if (!estado) {
    return <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{t("systems.states.none")}</span>;
  }
  const visual = Object.hasOwn(ESTADO_VISUAL, estado) ? ESTADO_VISUAL[estado] : null;
  return visual ? (
    <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.states.${estado}`)} />
  ) : (
    <StatusChip tone="neutral" icon={Circle} label={estado} />
  );
}

/** Texto de la prioridad; `null` si no la tiene. */
export function prioridadText(prioridad: string | null | undefined, t: Translate): string | null {
  if (!prioridad) return null;
  return PRIORIDADES.has(prioridad) ? t(`systems.priority.${prioridad}`) : prioridad;
}

const COVERAGE_VISUAL: Record<NeedCoverageKind, { tone: Tone; icon: LucideIcon; labelKey: string }> = {
  covered: { tone: "success", icon: CircleCheck, labelKey: "systems.needs.covered" },
  blocking: { tone: "error", icon: CircleX, labelKey: "systems.needs.blocking" },
  warning: { tone: "warning", icon: CircleAlert, labelKey: "systems.needs.warning" },
  retired: { tone: "neutral", icon: CircleMinus, labelKey: "systems.needs.retired" },
};

// ── Panel ────────────────────────────────────────────────────────────────────

export function NeedsPanel({
  spec,
  focusRequest,
  onOpenRequirement,
}: {
  spec: SystemSpecJson;
  /** Necesidad que se abre desde otra pestaña o desde una causa de G1. */
  focusRequest: FocusRequest | null;
  onOpenRequirement: (reqId: string) => void;
}) {
  const t = useT();
  const rows = useMemo(() => needCoverage(spec), [spec]);
  const { setRowRef, rowStyle } = useRowHighlight(focusRequest);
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
  const linkStyle: CSSProperties = {
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--sys-link)",
    fontFamily: MONO,
    fontSize: 12,
    lineHeight: 1.4,
    cursor: "pointer",
    textAlign: "left",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>
        {t("systems.needs.count", { n: rows.length })}
      </span>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)" }}>
        {t("systems.needs.hint")}
      </p>

      {rows.length === 0 ? (
        <SysCard>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.needs.empty")}
          </p>
          <p style={{ margin: "4px 0 0", fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.needs.emptyBody")}
          </p>
        </SysCard>
      ) : (
        <SysCard padding={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 960, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t("systems.needs.cols.id")}</th>
                <th style={th}>{t("systems.needs.cols.stakeholder")}</th>
                <th style={th}>{t("systems.needs.cols.need")}</th>
                <th style={th}>{t("systems.needs.cols.status")}</th>
                <th style={th}>{t("systems.needs.cols.priority")}</th>
                <th style={th}>{t("systems.needs.cols.requirements")}</th>
                <th style={th}>{t("systems.needs.cols.coverage")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ need, requirementIds, coverage }) => {
                const cov = COVERAGE_VISUAL[coverage];
                return (
                  <tr
                    key={need.id}
                    ref={(el) => setRowRef(need.id, el)}
                    className={coverage === "retired" ? "opacity-60" : undefined}
                    style={rowStyle(need.id)}
                  >
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-primary)", whiteSpace: "nowrap" }}>{need.id}</td>
                    <td style={{ ...td, color: "var(--ink-primary)" }}>{need.stakeholder || none}</td>
                    <td style={{ ...td, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                      {need.texto}
                      {need.rationale ? (
                        <div style={{ marginTop: 4, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                          {need.rationale}
                        </div>
                      ) : null}
                    </td>
                    <td style={td}>
                      <EstadoChip estado={need.estado} />
                    </td>
                    <td style={td}>{prioridadText(need.prioridad, t) ?? none}</td>
                    <td style={td}>
                      {requirementIds.length === 0 ? (
                        <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                          {t("systems.needs.noRequirements")}
                        </span>
                      ) : (
                        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                          {requirementIds.map((rid) => (
                            <li key={rid}>
                              <button
                                type="button"
                                className={`hover:underline ${FOCUS_RING}`}
                                style={linkStyle}
                                aria-label={t("systems.needs.openReq", { req: rid })}
                                onClick={() => onOpenRequirement(rid)}
                              >
                                {rid}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td style={td}>
                      <StatusChip tone={cov.tone} icon={cov.icon} label={t(cov.labelKey)} />
                    </td>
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
