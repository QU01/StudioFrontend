"use client";

// Pestaña Decisiones del espacio de trabajo (fase 19, D-400, SYS-40; fase 25, D-506..D-509, SYS-66).
//
// - Todas las decisiones de la spec: las acordadas y retiradas son sólo registro; una propuesta con
//   referencias da un aviso de G1.
// - Una referencia es un enlace si nombra un requisito, una necesidad, un caso de verificación, un nodo
//   o una decisión (y en 2.0 un interesado, un escenario, una MoE o un caso de validación); las demás
//   (interfaces, presupuestos…) salen como texto.
// - 2.0 (fase 25), con `decisionTable` como espejo de `decision_view` del servidor:
//   - D-506: tabla de criterios (nombre, unidad, peso) por alternativas con el valor, la unidad y la
//     fuente de cada dato; la elegida resaltada y el criterio determinante marcado con la justificación.
//   - D-507: cada celda lleva su tipo (medido, estimado, desconocido); un dato que falta se lee como
//     desconocido y el `dato_pendiente` de una decisión acordada sale bajo la tabla.
//   - D-508: los efectos de la elegida separados de los sólo contemplados, cada uno enlazado.
//   - D-509: «sustituye a» y «sustituida por» en los dos sentidos, con la marca vigente o sustituida.
//   Una decisión sin alternativas ni sustitución conserva la fila de siempre.
// - Textos del servidor y de la spec como nodos de texto de React (T-19-18, T-25-2101).

import { Fragment, useMemo, type CSSProperties } from "react";
import { Circle, CircleAlert, CircleCheck, CircleDot, CircleMinus, History, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";
import { decisionTable } from "@/lib/systemsModel";
import type {
  DecisionDatumKind,
  DecisionTable,
  DecisionTableCell,
  EstadoDecision,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { useRowHighlight, type FocusRequest } from "./NeedsPanel";
import { FOCUS_RING, StatusChip, SysCard, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";

const ESTADO_VISUAL: Record<EstadoDecision, { tone: Tone; icon: LucideIcon }> = {
  propuesta: { tone: "warning", icon: Circle },
  acordada: { tone: "success", icon: CircleCheck },
  retirada: { tone: "neutral", icon: CircleMinus },
};

/** Marca del tipo de dato de una celda (D-507); `legado` es una valoración heredada de quasar.5. */
const KIND_VISUAL: Record<DecisionDatumKind | "legado", { tone: Tone; icon: LucideIcon }> = {
  medido: { tone: "success", icon: CircleCheck },
  estimado: { tone: "info", icon: CircleDot },
  desconocido: { tone: "warning", icon: CircleAlert },
  legado: { tone: "neutral", icon: History },
};

type T = ReturnType<typeof useT>;

const TH: CSSProperties = {
  textAlign: "left",
  padding: "12px 16px",
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.4,
  color: "var(--ink-muted)",
  borderBottom: "1px solid var(--sys-line)",
  whiteSpace: "nowrap",
};
const TD: CSSProperties = {
  padding: "12px 16px",
  fontSize: 14,
  lineHeight: 1.5,
  borderBottom: "1px solid var(--sys-divider)",
  verticalAlign: "top",
};
const REF_STYLE: CSSProperties = { fontFamily: MONO, fontSize: 12, lineHeight: 1.4 };
const LINK_STYLE: CSSProperties = {
  ...REF_STYLE,
  padding: 0,
  border: "none",
  background: "transparent",
  color: "var(--sys-link)",
  cursor: "pointer",
  textAlign: "left",
};
const SUBTITLE: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const NOTE: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };
const PROSE: CSSProperties = { whiteSpace: "pre-line", overflowWrap: "anywhere" };

/** Texto plano de la fuente de un dato (campos de texto o número), para el `title` de la celda. */
function sourceText(source: Record<string, unknown> | null): string {
  if (!source) return "";
  return Object.entries(source)
    .filter(([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean")
    .filter(([, v]) => String(v).trim() !== "")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
}

/** Enlace a un elemento de la spec si la pestaña sabe abrirlo; si no, el id como texto. */
function RefLink({ id, openable, onOpenRef, t }: { id: string; openable: ReadonlySet<string>; onOpenRef: (id: string) => void; t: T }) {
  if (!openable.has(id)) return <span style={{ ...REF_STYLE, color: "var(--ink-muted)" }}>{id}</span>;
  return (
    <button
      type="button"
      className={`hover:underline ${FOCUS_RING}`}
      style={LINK_STYLE}
      aria-label={t("systems.decisions.openRef", { ref: id })}
      onClick={() => onOpenRef(id)}
    >
      {id}
    </button>
  );
}

function RefList({ ids, openable, onOpenRef, t }: { ids: readonly string[]; openable: ReadonlySet<string>; onOpenRef: (id: string) => void; t: T }) {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
      {ids.map((id) => (
        <li key={id}>
          <RefLink id={id} openable={openable} onOpenRef={onOpenRef} t={t} />
        </li>
      ))}
    </ul>
  );
}

/** Marca del tipo de dato (D-507): una celda sin dato es `desconocido`. */
function KindBadge({ cell, t }: { cell: DecisionTableCell | null; t: T }) {
  const kind: DecisionDatumKind | "legado" = cell === null ? "desconocido" : cell.legado || cell.tipo === null ? "legado" : cell.tipo;
  const visual = Object.hasOwn(KIND_VISUAL, kind) ? KIND_VISUAL[kind] : KIND_VISUAL.legado;
  return <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.decisions.kind.${kind}`)} />;
}

/** Criterios por alternativas con valor, unidad, tipo y fuente de cada dato (D-506, D-507). */
function AlternativesTable({ table, t }: { table: DecisionTable; t: T }) {
  const chosenBg = "rgba(34,197,94,0.08)";
  return (
    <div style={{ overflowX: "auto", border: "1px solid var(--sys-line)", borderRadius: 8 }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <caption style={{ ...SUBTITLE, textAlign: "left", padding: "8px 16px" }}>{t("systems.decisions.table.title")}</caption>
        <thead>
          <tr>
            <th style={TH}>{t("systems.decisions.table.criterion")}</th>
            {table.alternativas.map((a) => (
              <th key={a.id} style={{ ...TH, background: a.elegida ? chosenBg : undefined, whiteSpace: "normal" }}>
                <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                    <span style={{ fontFamily: MONO }}>{a.id}</span> · {a.nombre}
                  </span>
                  {a.elegida && (
                    <span>
                      <StatusChip tone="success" icon={CircleCheck} label={t("systems.decisions.table.chosen")} />
                    </span>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.criterios.map((c) => {
            const deciding = c.id === table.criterioDeterminante;
            return (
              <tr key={c.id}>
                <th scope="row" style={{ ...TD, ...TH, fontWeight: 400, borderBottom: TD.borderBottom, whiteSpace: "normal" }}>
                  <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={{ color: "var(--ink-primary)", fontWeight: deciding ? 600 : 400, overflowWrap: "anywhere" }}>
                      <span style={{ fontFamily: MONO }}>{c.id}</span> · {c.nombre}
                    </span>
                    <span style={NOTE}>
                      {c.unidad ? t("systems.decisions.table.unit", { u: c.unidad }) : t("systems.decisions.table.noUnit")}
                      {" · "}
                      {c.peso === null ? t("systems.decisions.table.noWeight") : t("systems.decisions.table.weight", { w: c.peso })}
                    </span>
                    {deciding && (
                      <span>
                        <StatusChip tone="info" icon={CircleDot} label={t("systems.decisions.table.deciding")} />
                      </span>
                    )}
                  </span>
                </th>
                {table.alternativas.map((a) => {
                  const cell = Object.hasOwn(a.datosPorCriterio, c.id) ? a.datosPorCriterio[c.id] : null;
                  const unidad = cell?.unidad ?? c.unidad;
                  const src = sourceText(cell?.source ?? null);
                  return (
                    <td key={a.id} style={{ ...TD, background: a.elegida ? chosenBg : undefined }}>
                      <span
                        style={{ display: "flex", flexDirection: "column", gap: 4 }}
                        title={src ? t("systems.decisions.table.source", { s: src }) : t("systems.decisions.table.noSource")}
                      >
                        <span style={{ fontFamily: MONO, color: "var(--ink-primary)" }}>
                          {cell && cell.valor !== null
                            ? `${String(cell.valor)}${unidad ? ` ${unidad}` : ""}`
                            : t("systems.decisions.table.noValue")}
                        </span>
                        <span>
                          <KindBadge cell={cell} t={t} />
                        </span>
                        {cell === null && <span style={NOTE}>{t("systems.decisions.table.missing")}</span>}
                        {cell && cell.nota !== "" && <span style={{ ...NOTE, ...PROSE }}>{cell.nota}</span>}
                        {src !== "" && <span style={{ ...NOTE, ...PROSE }}>{t("systems.decisions.table.source", { s: src })}</span>}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Efectos de la elegida frente a los sólo contemplados (D-508). */
function EffectsSplit({
  table,
  openable,
  onOpenRef,
  t,
}: {
  table: DecisionTable;
  openable: ReadonlySet<string>;
  onOpenRef: (id: string) => void;
  t: T;
}) {
  const none = <span style={NOTE}>{t("systems.decisions.effects.none")}</span>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={SUBTITLE}>{t("systems.decisions.effects.chosen")}</span>
        {table.elegida === null ? (
          <span style={NOTE}>{t("systems.decisions.effects.noChosen")}</span>
        ) : table.efectosElegida.length === 0 ? (
          none
        ) : (
          <RefList ids={table.efectosElegida} openable={openable} onOpenRef={onOpenRef} t={t} />
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={SUBTITLE}>{t("systems.decisions.effects.contemplated")}</span>
        {table.efectosContemplados.length === 0 ? (
          none
        ) : (
          <RefList ids={table.efectosContemplados} openable={openable} onOpenRef={onOpenRef} t={t} />
        )}
      </div>
    </div>
  );
}

/** «Sustituye a» y «sustituida por» con la marca vigente o sustituida (D-509). */
function SupersessionLinks({
  table,
  superseded,
  openable,
  onOpenRef,
  t,
}: {
  table: DecisionTable;
  superseded: boolean;
  openable: ReadonlySet<string>;
  onOpenRef: (id: string) => void;
  t: T;
}) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px" }}>
      {table.vigente ? (
        <StatusChip tone="success" icon={CircleCheck} label={t("systems.decisions.supersession.vigente")} />
      ) : superseded ? (
        <StatusChip tone="neutral" icon={CircleMinus} label={t("systems.decisions.supersession.sustituida")} />
      ) : null}
      {table.sustituye !== null && (
        <span style={{ display: "inline-flex", gap: 6, alignItems: "baseline" }}>
          <span style={SUBTITLE}>{t("systems.decisions.supersession.sustituye")}</span>
          <RefLink id={table.sustituye} openable={openable} onOpenRef={onOpenRef} t={t} />
        </span>
      )}
      {table.sustituidaPor.length > 0 && (
        <span style={{ display: "inline-flex", gap: 6, alignItems: "baseline" }}>
          <span style={SUBTITLE}>{t("systems.decisions.supersession.sustituidaPor")}</span>
          <RefList ids={table.sustituidaPor} openable={openable} onOpenRef={onOpenRef} t={t} />
        </span>
      )}
    </div>
  );
}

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
          // 2.0: los que `onOpenRef` de WorkspaceView abre en Misión y Validación.
          ...(spec.stakeholders ?? []),
          ...(spec.scenarios ?? []),
          ...(spec.moes ?? []),
          ...(spec.validations ?? []),
        ].map((x) => x.id),
      ),
    [spec],
  );
  /** Tabla de cada decisión 2.0 (D-506..D-509); `null` en 1.0/1.1. */
  const tables = useMemo(() => {
    const out = new Map<string, DecisionTable>();
    for (const d of spec.decisions ?? []) {
      if (out.has(d.id)) continue;
      const table = decisionTable(spec, d.id);
      if (table) out.set(d.id, table);
    }
    return out;
  }, [spec]);
  const estados = useMemo(() => {
    const out = new Map<string, string>();
    for (const d of spec.decisions ?? []) if (!out.has(d.id)) out.set(d.id, d.estado ?? "propuesta");
    return out;
  }, [spec]);
  const none = <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;

  const prose: CSSProperties = { ...TD, ...PROSE };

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
                <th style={TH}>{t("systems.decisions.cols.id")}</th>
                <th style={TH}>{t("systems.decisions.cols.title")}</th>
                <th style={TH}>{t("systems.decisions.cols.status")}</th>
                <th style={TH}>{t("systems.decisions.cols.date")}</th>
                <th style={TH}>{t("systems.decisions.cols.refs")}</th>
                <th style={TH}>{t("systems.decisions.cols.text")}</th>
                <th style={TH}>{t("systems.decisions.cols.rationale")}</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((d, i) => {
                const estado: EstadoDecision = d.estado ?? "propuesta";
                const visual = Object.hasOwn(ESTADO_VISUAL, estado) ? ESTADO_VISUAL[estado] : null;
                const refs = [...new Set(d.ref_ids ?? [])];
                // Con ids repetidos, la tabla es la de la primera aparición (como el servidor).
                const first = decisions.findIndex((x) => x.id === d.id) === i;
                const table = first ? tables.get(d.id) ?? null : null;
                const hasAlternatives = table !== null && table.alternativas.length > 0;
                const superseded = table !== null && table.sustituidaPor.some((s) => estados.get(s) === "acordada");
                const hasSupersession = table !== null && (table.sustituye !== null || table.sustituidaPor.length > 0);
                const detail = table !== null && (hasAlternatives || hasSupersession);
                const decidingName =
                  table?.criterios.find((c) => c.id === table.criterioDeterminante)?.nombre ?? "";
                return (
                  <Fragment key={`${d.id}-${i}`}>
                    <tr
                      ref={(el) => setRowRef(d.id, el)}
                      className={estado === "retirada" ? "opacity-60" : undefined}
                      style={rowStyle(d.id)}
                    >
                      <td style={{ ...TD, fontFamily: MONO, color: "var(--ink-primary)", whiteSpace: "nowrap" }}>{d.id}</td>
                      <td style={{ ...TD, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>{d.titulo}</td>
                      <td style={TD}>
                        {visual ? (
                          <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.states.${estado}`)} />
                        ) : (
                          <StatusChip tone="neutral" icon={Circle} label={estado} />
                        )}
                      </td>
                      <td style={{ ...TD, fontFamily: MONO, color: "var(--ink-muted)", whiteSpace: "nowrap" }}>
                        {d.fecha || t("systems.common.none")}
                      </td>
                      <td style={TD}>
                        {refs.length === 0 ? (
                          <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                            {t("systems.decisions.noRefs")}
                          </span>
                        ) : (
                          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                            {refs.map((id) => (
                              <li key={id}>
                                <RefLink id={id} openable={openable} onOpenRef={onOpenRef} t={t} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td style={{ ...prose, color: "var(--ink-primary)" }}>{d.texto}</td>
                      <td style={{ ...prose, color: "var(--ink-muted)" }}>{d.rationale || none}</td>
                    </tr>
                    {detail && table !== null && (
                      <tr className={estado === "retirada" ? "opacity-60" : undefined}>
                        <td colSpan={7} style={{ ...TD, paddingTop: 4 }}>
                          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                            {hasSupersession || table.vigente ? (
                              <SupersessionLinks
                                table={table}
                                superseded={superseded}
                                openable={openable}
                                onOpenRef={onOpenRef}
                                t={t}
                              />
                            ) : null}
                            {hasAlternatives && (
                              <>
                                <AlternativesTable table={table} t={t} />
                                {table.criterioDeterminante !== null && (
                                  <p style={{ ...NOTE, ...PROSE }}>
                                    <span style={SUBTITLE}>{t("systems.decisions.table.decidingWhy")}</span>{" "}
                                    <span style={{ fontFamily: MONO }}>{table.criterioDeterminante}</span>
                                    {decidingName !== "" ? ` · ${decidingName}` : ""}
                                    {table.rationale !== "" ? ` — ${table.rationale}` : ""}
                                  </p>
                                )}
                                {table.datoPendiente !== "" && (
                                  <p style={{ ...NOTE, ...PROSE }}>
                                    <span style={SUBTITLE}>{t("systems.decisions.table.pending")}</span> {table.datoPendiente}
                                  </p>
                                )}
                                <EffectsSplit table={table} openable={openable} onOpenRef={onOpenRef} t={t} />
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </SysCard>
      )}
    </div>
  );
}
