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

//
// En una baseline 2.0 (fase 20, 20-UI-SPEC §S5′, D-417) el «Interesado» resuelve `stakeholder_ids`
// hacia Misión y ConOps y se añaden las columnas «MoE» y «Validación», que pintan el resultado y el
// agregado que devuelve el servidor en `verdict.validacion`. En 1.1 la tabla no cambia (D-414).

import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, type LucideIcon } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { isSpec20, needCoverage, type NeedCoverageKind } from "@/lib/systemsModel";
import type { EstadoRequisito, NeedJson, Prioridad, SystemSpecJson, Verdict } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { MOE_RESULT_VISUAL } from "./ValidationDialog";
import { needAggregateVisual } from "./ValidationPanel";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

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
  verdict = null,
  verdictLoading = false,
  onRetryVerdict,
  onOpenStakeholder,
  onOpenMoe,
  onOpenValidationNeed,
}: {
  spec: SystemSpecJson;
  /** Necesidad que se abre desde otra pestaña o desde una causa de G1. */
  focusRequest: FocusRequest | null;
  onOpenRequirement: (reqId: string) => void;
  // 2.0 (sólo se usan bajo `isSpec20`).
  /** Veredicto con la campaña evaluada; `null` si carga o falló. */
  verdict?: Verdict | null;
  verdictLoading?: boolean;
  onRetryVerdict?: () => void;
  onOpenStakeholder?: (id: string) => void;
  onOpenMoe?: (id: string) => void;
  onOpenValidationNeed?: (id: string) => void;
}) {
  const t = useT();
  const rows = useMemo(() => needCoverage(spec), [spec]);
  const { setRowRef, rowStyle } = useRowHighlight(focusRequest);
  const none = <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;

  // ── 2.0 ────────────────────────────────────────────────────────────────────
  const is20 = isSpec20(spec);
  const stakeholderById = useMemo(() => new Map((spec.stakeholders ?? []).map((s) => [s.id, s])), [spec]);
  const hasActiveStakeholders = (spec.stakeholders ?? []).some((s) => s.estado !== "retirado");
  /** MoE vigentes que listan cada necesidad en `need_ids`, en el orden de la spec. */
  const moesByNeed = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const m of spec.moes ?? []) {
      if (m.estado === "retirado") continue;
      for (const nid of new Set(m.need_ids ?? [])) out.set(nid, [...(out.get(nid) ?? []), m.id]);
    }
    return out;
  }, [spec]);
  const matrix = verdict?.validacion ?? null;
  const evaluatedMoes = useMemo(() => new Map((matrix?.moes ?? []).map((m) => [m.id, m])), [matrix]);
  const validationRows = useMemo(() => new Map((matrix?.necesidades ?? []).map((n) => [n.id, n])), [matrix]);
  const validationFailed = is20 && !verdictLoading && matrix === null;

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
  const small: CSSProperties = { fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };
  const chipList: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 4 };

  /** «Interesado»: en 2.0 los interesados enlazados; si no hay, el texto heredado. */
  const stakeholderCell = (need: NeedJson): ReactNode => {
    if (!is20) return need.stakeholder || none;
    const ids = [...new Set(need.stakeholder_ids ?? [])];
    if (ids.length > 0) {
      return (
        <ul style={{ ...chipList, flexDirection: "column" }}>
          {ids.map((id) => {
            const st = stakeholderById.get(id);
            return (
              <li key={id}>
                {st && onOpenStakeholder ? (
                  <button
                    type="button"
                    className={`hover:underline ${FOCUS_RING}`}
                    style={{ ...linkStyle, fontFamily: "inherit", fontSize: 14, lineHeight: 1.5 }}
                    onClick={() => onOpenStakeholder(id)}
                  >
                    {st.nombre || id}
                  </button>
                ) : (
                  <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{id}</span>
                )}
              </li>
            );
          })}
        </ul>
      );
    }
    const warn = hasActiveStakeholders && need.estado !== "retirado";
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
        <span style={{ color: "var(--ink-muted)" }}>{need.stakeholder || t("systems.common.none")}</span>
        {warn ? <StatusChip tone="warning" icon={CircleAlert} label={t("systems.needs.noLinkedStakeholder")} /> : null}
      </div>
    );
  };

  /** «MoE»: chips con el icono del resultado del servidor (texto en `title` y `aria-label`). */
  const moesCell = (needId: string): ReactNode => {
    const ids = moesByNeed.get(needId) ?? [];
    if (ids.length === 0) return <span style={small}>{t("systems.needs.noMoes")}</span>;
    if (verdictLoading) return <Skeleton style={{ height: 24, width: 96 }} />;
    return (
      <ul style={chipList}>
        {ids.map((id) => {
          const row = evaluatedMoes.get(id);
          const visual = row ? (MOE_RESULT_VISUAL[row.estado] ?? MOE_RESULT_VISUAL.no_evaluable) : null;
          const text = row ? `${id} · ${t(`systems.valMatrix.moeResults.${row.estado}`)}` : id;
          const Icon = visual?.icon;
          return (
            <li key={id}>
              <button
                type="button"
                title={text}
                aria-label={text}
                disabled={!onOpenMoe}
                onClick={() => onOpenMoe?.(id)}
                className={`inline-flex items-center hover:underline ${FOCUS_RING}`}
                style={{ ...linkStyle, gap: 4 }}
              >
                {Icon && visual ? <Icon size={14} strokeWidth={1.5} color={TONES[visual.tone].text} aria-hidden /> : null}
                {id}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  /** «Validación»: el agregado que calcula el servidor; nunca se recalcula aquí (D-419). */
  const validationCell = (needId: string): ReactNode => {
    if (verdictLoading) return <Skeleton style={{ height: 24, width: 120 }} />;
    const row = validationRows.get(needId);
    if (!row) return none;
    const agg = needAggregateVisual(row);
    const chip = <StatusChip tone={agg.tone} icon={agg.icon} label={t(agg.labelKey)} />;
    return onOpenValidationNeed ? (
      <button
        type="button"
        className={FOCUS_RING}
        style={{ padding: 0, border: "none", background: "transparent", cursor: "pointer", borderRadius: 9999 }}
        onClick={() => onOpenValidationNeed(needId)}
      >
        {chip}
      </button>
    ) : (
      chip
    );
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
        <>
        {validationFailed ? (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <span style={small}>{t("systems.valMatrix.evalFailed")}</span>
            {onRetryVerdict ? (
              <SysButton variant="ghost" size="compact" onClick={onRetryVerdict}>
                {t("systems.common.retry")}
              </SysButton>
            ) : null}
          </div>
        ) : null}
        <SysCard padding={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: is20 ? 1120 : 960, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t("systems.needs.cols.id")}</th>
                <th style={th}>{t("systems.needs.cols.stakeholder")}</th>
                <th style={th}>{t("systems.needs.cols.need")}</th>
                <th style={th}>{t("systems.needs.cols.status")}</th>
                <th style={th}>{t("systems.needs.cols.priority")}</th>
                <th style={th}>{t("systems.needs.cols.requirements")}</th>
                <th style={th}>{t("systems.needs.cols.coverage")}</th>
                {is20 ? (
                  <>
                    <th style={th}>{t("systems.needs.cols.moes")}</th>
                    <th style={th}>{t("systems.needs.cols.validation")}</th>
                  </>
                ) : null}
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
                    <td style={{ ...td, color: "var(--ink-primary)" }}>{stakeholderCell(need)}</td>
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
                    {is20 ? (
                      <>
                        <td style={td}>{moesCell(need.id)}</td>
                        <td style={td}>{validationCell(need.id)}</td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </SysCard>
        </>
      )}
    </div>
  );
}
