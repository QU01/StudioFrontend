"use client";

// Matriz de trazabilidad de la Pantalla 6 «Trazabilidad» (fase 24, SYS-60, D-482, D-484).
//
// - Una fila por requisito (id y texto; los retirados, marcados) y cuatro columnas: origen, lo que lo
//   satisface, lo que lo verifica y lo que lo valida. Cada celda lista sus elementos como chips (sección e
//   id) con la cuenta; un elemento que no cuenta para la cobertura (A14: sólo explícito en satisface,
//   verifica o valida, o retirado) va con borde discontinuo y lo dice en texto.
// - Las marcas de hueco salen de `fila.huecos` (`sin_<columna>`), no de que la celda esté vacía: una celda
//   con sólo elementos que no cuentan también es hueco si el servidor lo dice.
// - Arriba, los totales de cobertura (requisitos, cubiertos por columna, completos y huecos) y un
//   interruptor que deja sólo las filas con huecos.
// - Filas y celdas son botones dentro de una tabla con sus cabeceras; se llega a todas con Tab y con las
//   flechas. La celda y la fila seleccionadas (`aria-pressed`) y las resaltadas desde el grafo se ven
//   distintas y lo anuncian en texto. La selección sube por `onSelectCell` y `onSelectRow`; el resaltado
//   llega de `selectionHighlights`, el mismo que recibe el grafo (D-484).
// - Modo de edición (24-15, autoría; D-484) tras `editable`: cada celda gana «Añadir» (llama a
//   `onAddRelation` con el requisito de la fila y el tipo de su columna: origen → deriva, satisfecho por →
//   satisface, verificado por → verifica, validado por → valida) y cada chip de una relación explícita
//   que sigue en el borrador gana «Quitar» (`onRemoveRelation` con su id). Una derivada sólo dice de qué
//   campo de enlace sale y no se puede quitar aquí. Los controles van junto al botón de la celda, nunca
//   dentro (no hay botones anidados). Sin `editable` la matriz es la de sólo lectura de siempre.
// - Todo texto del spec o del servidor se pinta como texto de React, nunca como HTML (T-24-53, T-24-61).

import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { CircleAlert, Plus, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cellKey, traceKey, type TraceHighlights, type TraceSelection } from "@/lib/systemsModel";
import type {
  RelationType,
  TraceCoverage,
  TraceMatrix as TraceMatrixData,
  TraceMatrixColumn,
  TraceMatrixEntry,
  TraceMatrixRow,
} from "@/lib/systemsTypes";
import { traceSectionLabel } from "./TraceGraphCanvas";
import { FOCUS_RING, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const COLUMNS: readonly TraceMatrixColumn[] = ["origen", "satisface", "verifica", "valida"];
const SEL_BORDER = "#3AA0FF";
const HL_BG = "rgba(58,160,255,0.12)";
const SEL_BG = "rgba(58,160,255,0.22)";

export interface TraceMatrixProps {
  matrix: TraceMatrixData;
  coverage: TraceCoverage;
  /** Resaltado de `selectionHighlights` (celdas y nodos), el mismo que recibe el grafo. */
  highlights: TraceHighlights;
  selection: TraceSelection | null;
  /** Ids de requisitos retirados (de `traza.nodos`). */
  retiredIds?: ReadonlySet<string>;
  onSelectCell: (requisito: string, columna: TraceMatrixColumn) => void;
  onSelectRow: (requisito: string) => void;
  /** Autoría (24-15): sin esta marca la matriz es de sólo lectura. */
  editable?: boolean;
  /** «Añadir» de una celda: requisito de la fila, tipo de relación de la columna y la columna. */
  onAddRelation?: (requisito: string, tipo: RelationType, columna: TraceMatrixColumn) => void;
  /** «Quitar» de un chip de relación explícita: su id. */
  onRemoveRelation?: (relacionId: string) => void;
  /** Ids de las relaciones explícitas que siguen en el borrador; sin la lista, toda explícita con id. */
  removableIds?: ReadonlySet<string>;
}

/** Tipo de relación que añade cada columna (D-484). */
export const COLUMN_RELATION_TYPE: Record<TraceMatrixColumn, RelationType> = {
  origen: "deriva",
  satisface: "satisface",
  verifica: "verifica",
  valida: "valida",
};

function gapCode(columna: TraceMatrixColumn): string {
  return `sin_${columna}`;
}

/**
 * Chip de la matriz en edición: el de siempre, más «Quitar» si es una explícita que sigue en el borrador
 * o «de {campo}» si la deriva Studio de un campo de enlace (no se puede quitar aquí).
 */
function EditableEntry({
  entry,
  label,
  notCounted,
  removable,
  onRemove,
}: {
  entry: TraceMatrixEntry;
  label: string;
  notCounted: string;
  removable: boolean;
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const derived = entry.origen === "implicita" || entry.origen === "ambas";
  const relId = entry.relacion_id;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
      <EntryChip entry={entry} label={label} notCounted={notCounted} />
      {derived ? (
        <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>
          {entry.campo
            ? t("systems.form.relations.matrix.derivedFrom", { field: entry.campo })
            : t("systems.form.relations.matrix.derived")}
        </span>
      ) : null}
      {relId !== null && removable ? (
        <button
          type="button"
          onClick={() => onRemove(relId)}
          aria-label={t("systems.form.relations.matrix.remove", { id: relId })}
          title={t("systems.form.relations.matrix.remove", { id: relId })}
          className={`inline-flex items-center justify-center ${FOCUS_RING}`}
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            border: "1px solid var(--sys-control-border, #2C3746)",
            background: "transparent",
            color: "var(--ink-muted)",
            cursor: "pointer",
          }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      ) : derived && relId === null ? (
        <span className="sr-only">{t("systems.form.relations.matrix.notRemovable")}</span>
      ) : null}
    </span>
  );
}

const KNOWN_GAPS: ReadonlySet<string> = new Set(COLUMNS.map(gapCode));

function EntryChip({ entry, label, notCounted }: { entry: TraceMatrixEntry; label: string; notCounted: string }) {
  return (
    <span
      title={entry.cuenta ? undefined : notCounted}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "0 6px",
        borderRadius: 999,
        fontSize: 11,
        lineHeight: "18px",
        background: entry.cuenta ? "var(--surface-3)" : "transparent",
        border: entry.cuenta ? "1px solid transparent" : "1px dashed var(--ink-dim, #78909C)",
        color: entry.cuenta ? "var(--ink-primary)" : "var(--ink-muted)",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ fontWeight: 600, color: "var(--ink-muted)" }}>{label}</span>
      <span style={{ fontFamily: MONO }}>{entry.id}</span>
      {entry.cuenta ? null : <span className="sr-only">{`(${notCounted})`}</span>}
    </span>
  );
}

/** Matriz de trazabilidad con cobertura, huecos y celdas seleccionables; editable en la autoría (24-15). */
export function TraceMatrix(props: TraceMatrixProps) {
  const { matrix, coverage, highlights, selection, retiredIds, onSelectCell, onSelectRow } = props;
  const { editable, onAddRelation, onRemoveRelation, removableIds } = props;
  const editing = editable === true;
  const t = useT();
  const [onlyGaps, setOnlyGaps] = useState(false);
  const tableRef = useRef<HTMLTableElement | null>(null);

  const rows = useMemo<TraceMatrixRow[]>(
    () => (onlyGaps ? matrix.filas.filter((f) => f.huecos.length > 0) : matrix.filas),
    [matrix.filas, onlyGaps],
  );
  const gapTotal = useMemo(
    () => Object.values(matrix.totales.huecos).reduce((acc, n) => acc + (typeof n === "number" ? n : 0), 0),
    [matrix.totales.huecos],
  );

  const selectedCell = selection?.kind === "celda" ? cellKey(selection.requisito, selection.columna) : null;
  const selectedRow = selection?.kind === "elemento" && selection.seccion === "requirements" ? selection.id : null;
  const notCounted = t("systems.trace.matrix.notCounted");
  const columnLabel = (c: TraceMatrixColumn) => t(`systems.trace.matrix.columns.${c}`);
  const pctText = (pct: number | null) => (pct === null ? t("systems.common.none") : `${Math.round(pct)} %`);

  // Flechas: mueven el foco entre los botones de la tabla (fila r, columna c; c = 0 es la cabecera de fila).
  const onKeyDown = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    const target = e.target as HTMLElement;
    const r = Number(target.dataset.r);
    const c = Number(target.dataset.c);
    if (!Number.isInteger(r) || !Number.isInteger(c)) return;
    const delta: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const d = delta[e.key];
    if (!d) return;
    const next = tableRef.current?.querySelector<HTMLElement>(`[data-r="${r + d[0]}"][data-c="${c + d[1]}"]`);
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const headerCell: CSSProperties = {
    position: "sticky",
    top: 0,
    zIndex: 2,
    textAlign: "left",
    verticalAlign: "bottom",
    padding: "8px 10px",
    background: "var(--surface-2)",
    borderBottom: "1px solid var(--sys-line, #2A3442)",
    fontSize: 12,
    fontWeight: 600,
    color: "var(--ink-muted)",
    whiteSpace: "nowrap",
  };
  const bodyCell: CSSProperties = {
    padding: 0,
    borderBottom: "1px solid var(--sys-divider, #1F2834)",
    verticalAlign: "top",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Totales de cobertura */}
      <div
        role="group"
        aria-label={t("systems.trace.matrix.totalsLabel")}
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, fontSize: 12, color: "var(--ink-muted)" }}
      >
        <span style={{ color: "var(--ink-primary)", fontWeight: 600 }}>
          {t("systems.trace.matrix.totals.requirements", { n: coverage.requisitos })}
        </span>
        {COLUMNS.map((c) => (
          <span key={c}>
            {t("systems.trace.matrix.totals.covered", {
              column: columnLabel(c),
              n: coverage.columnas[c]?.cubiertos ?? 0,
              total: coverage.requisitos,
              pct: pctText(coverage.columnas[c]?.pct ?? null),
            })}
          </span>
        ))}
        <span>{t("systems.trace.matrix.totals.complete", { n: coverage.completos, pct: pctText(coverage.pct_completos) })}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: gapTotal > 0 ? TONES.warning.text : undefined }}>
          {gapTotal > 0 ? <CircleAlert size={13} aria-hidden="true" /> : null}
          {t("systems.trace.matrix.totals.gaps", { n: gapTotal })}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={onlyGaps}
          onClick={() => setOnlyGaps((v) => !v)}
          className={FOCUS_RING}
          style={{
            marginLeft: "auto",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            minHeight: 28,
            padding: "2px 10px",
            borderRadius: 999,
            border: onlyGaps ? `1px solid ${SEL_BORDER}` : "1px solid var(--sys-control-border, #2C3746)",
            background: onlyGaps ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
            color: "var(--ink-primary)",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 22,
              height: 12,
              borderRadius: 999,
              background: onlyGaps ? SEL_BORDER : "var(--surface-3)",
              position: "relative",
            }}
          >
            <span
              style={{
                position: "absolute",
                top: 2,
                left: onlyGaps ? 12 : 2,
                width: 8,
                height: 8,
                borderRadius: 999,
                background: "var(--ink-primary)",
              }}
            />
          </span>
          {t("systems.trace.matrix.onlyGaps")}
        </button>
      </div>

      <div
        style={{
          overflow: "auto",
          maxHeight: 560,
          borderRadius: 12,
          border: "1px solid var(--sys-line, #2A3442)",
          background: "var(--surface-1, #0D1219)",
        }}
      >
        <table ref={tableRef} style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 13, color: "var(--ink-primary)" }}>
          <caption className="sr-only">{t("systems.trace.matrix.caption")}</caption>
          <thead>
            <tr>
              <th scope="col" style={{ ...headerCell, minWidth: 220 }}>
                {t("systems.trace.matrix.requirement")}
              </th>
              {COLUMNS.map((c) => (
                <th key={c} scope="col" style={{ ...headerCell, minWidth: 140 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span>{columnLabel(c)}</span>
                    <span style={{ fontWeight: 400 }}>
                      {t("systems.trace.matrix.columnCovered", {
                        n: matrix.totales.cubiertos[c] ?? 0,
                        total: matrix.totales.requisitos,
                      })}
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody onKeyDown={onKeyDown}>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + 1} style={{ padding: 12, color: "var(--ink-muted)" }}>
                  {onlyGaps ? t("systems.trace.matrix.noGapRows") : t("systems.trace.matrix.empty")}
                </td>
              </tr>
            ) : (
              rows.map((row, r) => {
                const retired = retiredIds?.has(row.id) === true;
                const rowSelected = selectedRow === row.id;
                const rowHighlighted = !rowSelected && highlights.nodes.has(traceKey("requirements", row.id));
                return (
                  <tr key={row.id}>
                    <th scope="row" style={{ ...bodyCell, textAlign: "left", fontWeight: 400 }}>
                      <button
                        type="button"
                        data-r={r}
                        data-c={0}
                        aria-pressed={rowSelected}
                        onClick={() => onSelectRow(row.id)}
                        className={FOCUS_RING}
                        style={{
                          width: "100%",
                          minHeight: 44,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "flex-start",
                          gap: 2,
                          padding: "6px 10px",
                          border: "none",
                          boxShadow: rowSelected ? `inset 3px 0 0 ${SEL_BORDER}` : rowHighlighted ? `inset 3px 0 0 rgba(58,160,255,0.5)` : undefined,
                          background: rowSelected ? SEL_BG : rowHighlighted ? HL_BG : "transparent",
                          color: retired ? "var(--ink-muted)" : "var(--ink-primary)",
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span style={{ fontFamily: MONO, fontSize: 12, textDecoration: retired ? "line-through" : undefined }}>
                            {row.id}
                          </span>
                          {retired ? (
                            <span
                              style={{
                                fontSize: 11,
                                padding: "0 6px",
                                borderRadius: 999,
                                color: TONES.removed.text,
                                background: TONES.removed.chipBg,
                              }}
                            >
                              {t("systems.trace.matrix.retired")}
                            </span>
                          ) : null}
                          {rowHighlighted ? <span className="sr-only">{t("systems.trace.matrix.highlighted")}</span> : null}
                        </span>
                        <span
                          style={{
                            fontSize: 12,
                            lineHeight: 1.35,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            wordBreak: "break-word",
                          }}
                        >
                          {row.texto}
                        </span>
                      </button>
                    </th>
                    {COLUMNS.map((c, ci) => {
                      const entries = row.celdas[c];
                      const key = cellKey(row.id, c);
                      const selected = selectedCell === key;
                      const highlighted = !selected && highlights.cells.has(key);
                      const gap = row.huecos.includes(gapCode(c));
                      if (editing) {
                        // Edición: el botón de la celda (selección) sin chips dentro; los chips con «Quitar» y
                        // «Añadir» van a su lado, para no anidar botones.
                        return (
                          <td key={c} style={bodyCell}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "0 0 6px" }}>
                              <button
                                type="button"
                                data-r={r}
                                data-c={ci + 1}
                                aria-pressed={selected}
                                onClick={() => onSelectCell(row.id, c)}
                                className={FOCUS_RING}
                                style={{
                                  width: "100%",
                                  minHeight: 32,
                                  display: "flex",
                                  flexDirection: "column",
                                  alignItems: "flex-start",
                                  gap: 2,
                                  padding: "4px 8px",
                                  border: selected ? `2px solid ${SEL_BORDER}` : "2px solid transparent",
                                  background: selected ? SEL_BG : highlighted ? HL_BG : gap ? TONES.warning.emphasis?.bg : "transparent",
                                  color: "var(--ink-primary)",
                                  textAlign: "left",
                                  cursor: "pointer",
                                }}
                              >
                                <span className="sr-only">
                                  {t("systems.trace.matrix.cellAria", { requirement: row.id, column: columnLabel(c), n: entries.length })}
                                </span>
                                <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                                  {entries.length > 0 ? t("systems.trace.matrix.count", { n: entries.length }) : t("systems.common.none")}
                                </span>
                                {gap ? (
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: TONES.warning.text }}>
                                    <CircleAlert size={13} aria-hidden="true" />
                                    {t(`systems.trace.matrix.gap.${gapCode(c)}`)}
                                  </span>
                                ) : null}
                                {highlighted ? <span className="sr-only">{t("systems.trace.matrix.highlighted")}</span> : null}
                              </button>
                              {entries.length > 0 ? (
                                <span style={{ display: "flex", flexDirection: "column", gap: 4, padding: "0 8px" }}>
                                  {entries.map((e, ei) => (
                                    <EditableEntry
                                      key={`${e.seccion}\u0000${e.id}\u0000${ei}`}
                                      entry={e}
                                      label={traceSectionLabel(t, e.seccion)}
                                      notCounted={notCounted}
                                      removable={
                                        onRemoveRelation !== undefined &&
                                        e.relacion_id !== null &&
                                        e.origen !== "implicita" &&
                                        (removableIds === undefined || removableIds.has(e.relacion_id))
                                      }
                                      onRemove={(id) => onRemoveRelation?.(id)}
                                    />
                                  ))}
                                </span>
                              ) : null}
                              {onAddRelation ? (
                                <span style={{ padding: "0 8px" }}>
                                  <button
                                    type="button"
                                    onClick={() => onAddRelation(row.id, COLUMN_RELATION_TYPE[c], c)}
                                    aria-label={t("systems.form.relations.matrix.addAria", {
                                      type: t(`systems.trace.relationType.${COLUMN_RELATION_TYPE[c]}`),
                                      requirement: row.id,
                                      column: columnLabel(c),
                                    })}
                                    className={`inline-flex items-center ${FOCUS_RING}`}
                                    style={{
                                      gap: 4,
                                      minHeight: 28,
                                      padding: "0 8px",
                                      borderRadius: 8,
                                      border: "1px dashed var(--sys-control-border, #2C3746)",
                                      background: "transparent",
                                      color: "var(--ink-muted)",
                                      fontSize: 12,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <Plus size={12} aria-hidden="true" />
                                    {t("systems.form.relations.matrix.add")}
                                  </button>
                                </span>
                              ) : null}
                            </div>
                          </td>
                        );
                      }
                      return (
                        <td key={c} style={bodyCell}>
                          <button
                            type="button"
                            data-r={r}
                            data-c={ci + 1}
                            aria-pressed={selected}
                            onClick={() => onSelectCell(row.id, c)}
                            className={FOCUS_RING}
                            style={{
                              width: "100%",
                              minHeight: 44,
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "flex-start",
                              gap: 4,
                              padding: "6px 8px",
                              border: selected ? `2px solid ${SEL_BORDER}` : "2px solid transparent",
                              background: selected ? SEL_BG : highlighted ? HL_BG : gap ? TONES.warning.emphasis?.bg : "transparent",
                              color: "var(--ink-primary)",
                              textAlign: "left",
                              cursor: "pointer",
                            }}
                          >
                            {/* Contexto para el lector de pantalla: la celda no se lee sin su fila y su columna. */}
                            <span className="sr-only">
                              {t("systems.trace.matrix.cellAria", { requirement: row.id, column: columnLabel(c), n: entries.length })}
                            </span>
                            {entries.length > 0 ? (
                              <>
                                <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                                  {t("systems.trace.matrix.count", { n: entries.length })}
                                </span>
                                <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                  {entries.map((e, ei) => (
                                    <EntryChip
                                      key={`${e.seccion}\u0000${e.id}\u0000${ei}`}
                                      entry={e}
                                      label={traceSectionLabel(t, e.seccion)}
                                      notCounted={notCounted}
                                    />
                                  ))}
                                </span>
                              </>
                            ) : gap ? null : (
                              <span style={{ color: "var(--ink-muted)" }}>{t("systems.common.none")}</span>
                            )}
                            {gap ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: TONES.warning.text }}>
                                <CircleAlert size={13} aria-hidden="true" />
                                {t(`systems.trace.matrix.gap.${gapCode(c)}`)}
                              </span>
                            ) : null}
                            {highlighted ? <span className="sr-only">{t("systems.trace.matrix.highlighted")}</span> : null}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {/* Huecos de fila que no son de una columna conocida: se enseñan con su código tal cual llega. */}
      {matrix.filas.some((f) => f.huecos.some((h) => !KNOWN_GAPS.has(h))) ? (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--ink-muted)" }}>
          {matrix.filas.flatMap((f) =>
            f.huecos
              .filter((h) => !KNOWN_GAPS.has(h))
              .map((h) => <li key={`${f.id}\u0000${h}`}>{t("systems.trace.matrix.otherGap", { requirement: f.id, code: h })}</li>),
          )}
        </ul>
      ) : null}
    </div>
  );
}
