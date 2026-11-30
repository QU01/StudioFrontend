"use client";

// Matriz de asignación funciones × componentes físicos hoja (fase 21, SYS-50, D-432, D-435, D-436, D-438).
//
// - Filas = funciones visibles de `visibleFunctionsForTree` con el MISMO `expandedIds` que el diagrama
//   (orden DFS, sangría por profundidad, chevron sincronizado). Seleccionar una fila la marca en el
//   diagrama y seleccionar en el diagrama resalta la fila y la trae a la vista (D-435).
// - Columnas = componentes hoja del árbol de producto (nodos con modelo, D-432).
// - Celda de una función hoja = elementos lógicos que realizan la función en ese componente
//   (`resolveMatrixCell`, cadena F → L → C). Celda de una función padre = cuántas de sus hojas llegan
//   a ese componente, sólo lectura (G2 pide asignación en cada hoja, D-431).
// - Edición (D-436, Pitfall 3, T-21-20): elegir un elemento lógico, crearlo al vuelo o quitarlo. Como el
//   elemento lógico es compartible, asignar uno compartido avisa de las otras celdas que aparecen y
//   exige pulsar «Asignar» (o crear uno dedicado); quitar uno compartido por varias funciones Y varios
//   componentes nunca decide solo: enseña las dos opciones con las celdas que arrastra cada una.
// - Todo texto de la spec se pinta como texto de React.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, ChevronRight, CircleAlert } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  clearMatrixCell,
  functionLeafIds,
  inspectLogicalElementSharing,
  resolveMatrixCell,
  setMatrixCellLogicalElement,
  visibleFunctionsForTree,
  type FunctionTreeRow,
  type MatrixCellRef,
} from "@/lib/systemsModel";
import type { ArchitectureAllocationJson, LogicalElementJson, SystemFunctionJson } from "@/lib/systemsTypes";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FOCUS_RING, SysButton, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const ROW_HEADER_MIN_W = 260;
const CELL_MIN_W = 128;

// Resaltado de fila y columna (mismos tonos que el N2, §Color 4).
const HL_ROW: CSSProperties = { background: "rgba(58,160,255,0.12)", boxShadow: "inset 3px 0 0 #3AA0FF" };
const HL_COL: CSSProperties = { background: "rgba(58,160,255,0.12)" };

const cellKey = (functionId: string, componentId: string) => `${functionId}\u0000${componentId}`;

export interface AllocationMatrixProps {
  functions: SystemFunctionJson[];
  logicalElements: LogicalElementJson[];
  leafComponents: Array<{ id: string; nombre: string }>;
  allocations: ArchitectureAllocationJson[];
  expandedIds: Set<string>;
  onToggleExpand: (funcId: string) => void;
  selectedFunctionId: string | null;
  onSelectFunction: (funcId: string | null) => void;
  highlightedComponentId?: string | null;
  requirementCountsByFunction?: Map<string, number>;
  uncoveredLeafFunctionIds: Set<string>;
  uncoveredLeafComponentIds: Set<string>;
  editable?: boolean;
  onChangeAllocations?: (next: ArchitectureAllocationJson[]) => void;
  onCreateLogicalElement?: (nombre: string) => LogicalElementJson | null;
}

interface RowInfo {
  row: FunctionTreeRow;
  /** Hojas vigentes de la fila (`[id]` si es hoja). */
  leaves: string[];
  /** Hoja: elementos lógicos por componente. Padre: hojas que llegan a cada componente. */
  leafCells: Map<string, LogicalElementJson[]>;
  parentCounts: Map<string, number>;
  participants: string[];
  coveredLeaves: number;
}

// ── Editor de celda (popover) ────────────────────────────────────────────────

function CellEditor({
  functionId,
  componentId,
  functionLabel,
  componentLabel,
  current,
  activeElements,
  allocations,
  describeCells,
  onApply,
  onCreateLogicalElement,
}: {
  functionId: string;
  componentId: string;
  functionLabel: string;
  componentLabel: string;
  current: LogicalElementJson[];
  activeElements: LogicalElementJson[];
  allocations: ArchitectureAllocationJson[];
  describeCells: (cells: MatrixCellRef[]) => string;
  onApply: (next: ArchitectureAllocationJson[]) => void;
  onCreateLogicalElement?: (nombre: string) => LogicalElementJson | null;
}) {
  const t = useT();
  const [pickId, setPickId] = useState("");
  const [createName, setCreateName] = useState("");
  const [choiceFor, setChoiceFor] = useState<string | null>(null);
  const createRef = useRef<HTMLInputElement | null>(null);

  const currentIds = new Set(current.map((l) => l.id));
  const options = activeElements.filter((l) => !currentIds.has(l.id));
  const picked = options.find((l) => l.id === pickId) ?? null;
  const pickInfo = picked ? inspectLogicalElementSharing(picked.id, functionId, componentId, allocations) : null;
  const affected = pickInfo?.selectAffectedCells ?? [];
  const extraComponents = affected.filter((c) => c.function_id === functionId);
  const extraFunctions = affected.filter((c) => c.component_id === componentId);

  const remove = (lid: string) => {
    const r = clearMatrixCell(functionId, componentId, lid, allocations, "auto");
    if (r.requiresChoice) {
      setChoiceFor(lid);
      return;
    }
    if (r.changed) onApply(r.allocations);
  };

  const unlink = (lid: string, mode: "unlink_function" | "unlink_component") => {
    const r = clearMatrixCell(functionId, componentId, lid, allocations, mode);
    if (r.changed) onApply(r.allocations);
    else setChoiceFor(null);
  };

  const assign = () => {
    if (!picked) return;
    const r = setMatrixCellLogicalElement(functionId, componentId, picked.id, allocations);
    if (r.changed) onApply(r.allocations);
  };

  const createAndAssign = () => {
    const nombre = createName.trim();
    if (!nombre || !onCreateLogicalElement) return;
    const le = onCreateLogicalElement(nombre);
    if (!le) return;
    const r = setMatrixCellLogicalElement(functionId, componentId, le.id, allocations);
    onApply(r.allocations);
  };

  const preferDedicated = () => {
    if (!picked) return;
    setCreateName(`${picked.nombre} (${componentLabel})`);
    setPickId("");
    createRef.current?.focus();
  };

  const sectionTitle: CSSProperties = { margin: 0, fontSize: 12, fontWeight: 600, color: "var(--ink-muted)" };
  const fieldStyle: CSSProperties = {
    height: 32,
    borderRadius: 8,
    border: "1px solid var(--sys-control-border, #2C3746)",
    background: "var(--surface-3)",
    color: "var(--ink-primary)",
    padding: "0 8px",
    fontSize: 13,
    width: "100%",
    boxSizing: "border-box",
  };
  const warnBox: CSSProperties = {
    margin: 0,
    padding: 8,
    borderRadius: 8,
    fontSize: 12,
    lineHeight: 1.45,
    color: TONES.warning.emphasis?.text ?? TONES.warning.text,
    background: TONES.warning.emphasis?.bg,
    border: `1px solid ${TONES.warning.emphasis?.border ?? TONES.warning.text}`,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>
        {t("systems.arch.matrix.editCell", { function: functionLabel, component: componentLabel })}
      </p>

      {current.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {current.map((le) => {
            const info = choiceFor === le.id ? inspectLogicalElementSharing(le.id, functionId, componentId, allocations) : null;
            return (
              <div key={le.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{le.id}</span>
                  <span style={{ fontSize: 13, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {le.nombre}
                  </span>
                  {info ? null : (
                    <SysButton variant="danger-outline" size="compact" onClick={() => remove(le.id)}>
                      {t("systems.arch.matrix.clear")}
                    </SysButton>
                  )}
                </div>
                {info ? (
                  <div role="group" style={warnBox}>
                    <span>{t("systems.arch.shared.chooseUnlink", { element: le.nombre })}</span>
                    <SysButton
                      variant="secondary"
                      size="compact"
                      onClick={() => unlink(le.id, "unlink_function")}
                      style={{ justifyContent: "flex-start" }}
                    >
                      {t("systems.arch.unlink.function", { function: functionLabel, element: le.nombre })}
                    </SysButton>
                    {info.unlinkFunctionCells.length > 0 ? (
                      <span>
                        {t("systems.arch.unlink.functionHint", {
                          function: functionLabel,
                          cells: describeCells(info.unlinkFunctionCells),
                        })}
                      </span>
                    ) : null}
                    <SysButton
                      variant="secondary"
                      size="compact"
                      onClick={() => unlink(le.id, "unlink_component")}
                      style={{ justifyContent: "flex-start" }}
                    >
                      {t("systems.arch.unlink.component", { element: le.nombre, component: componentLabel })}
                    </SysButton>
                    {info.unlinkComponentCells.length > 0 ? (
                      <span>
                        {t("systems.arch.unlink.componentHint", {
                          component: componentLabel,
                          cells: describeCells(info.unlinkComponentCells),
                        })}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {options.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={sectionTitle}>{t("systems.arch.matrix.pick")}</span>
            <select
              value={pickId}
              onChange={(e) => setPickId(e.target.value)}
              className={FOCUS_RING}
              style={fieldStyle}
            >
              <option value="">{t("systems.arch.matrix.pickPlaceholder")}</option>
              {options.map((le) => (
                <option key={le.id} value={le.id}>
                  {`${le.id} · ${le.nombre}`}
                </option>
              ))}
            </select>
          </label>
          {picked && affected.length > 0 ? (
            <div role="alert" style={warnBox}>
              {extraComponents.length > 0 && extraFunctions.length > 0 ? (
                <span>{t("systems.arch.shared.both", { element: picked.nombre })}</span>
              ) : extraFunctions.length > 0 ? (
                <span>
                  {t("systems.arch.shared.functions", {
                    element: picked.nombre,
                    n: extraFunctions.length,
                    component: componentLabel,
                  })}
                </span>
              ) : (
                <span>
                  {t("systems.arch.shared.components", {
                    element: picked.nombre,
                    n: extraComponents.length,
                    function: functionLabel,
                  })}
                </span>
              )}
              <span>{t("systems.arch.shared.affected", { cells: describeCells(affected) })}</span>
              {onCreateLogicalElement ? (
                <SysButton variant="ghost" size="compact" onClick={preferDedicated} style={{ alignSelf: "flex-start" }}>
                  {t("systems.arch.matrix.dedicated")}
                </SysButton>
              ) : null}
            </div>
          ) : null}
          <SysButton
            variant="primary"
            size="compact"
            disabled={!picked}
            onClick={assign}
            style={{ alignSelf: "flex-end" }}
          >
            {t("systems.arch.matrix.assign")}
          </SysButton>
        </div>
      ) : null}

      {onCreateLogicalElement ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createAndAssign();
          }}
          style={{ display: "flex", flexDirection: "column", gap: 6 }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={sectionTitle}>{t("systems.arch.matrix.createNew")}</span>
            <input
              ref={createRef}
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder={t("systems.arch.matrix.createPlaceholder")}
              className={FOCUS_RING}
              style={fieldStyle}
            />
          </label>
          <SysButton
            type="submit"
            variant="secondary"
            size="compact"
            disabled={createName.trim() === ""}
            style={{ alignSelf: "flex-end" }}
          >
            {t("systems.arch.matrix.createAndAssign")}
          </SysButton>
        </form>
      ) : null}
    </div>
  );
}

// ── Matriz ───────────────────────────────────────────────────────────────────

/** Matriz funciones × componentes hoja sincronizada con el diagrama (plegado y selección compartidos). */
export function AllocationMatrix({
  functions,
  logicalElements,
  leafComponents,
  allocations,
  expandedIds,
  onToggleExpand,
  selectedFunctionId,
  onSelectFunction,
  highlightedComponentId = null,
  requirementCountsByFunction,
  uncoveredLeafFunctionIds,
  uncoveredLeafComponentIds,
  editable = false,
  onChangeAllocations,
  onCreateLogicalElement,
}: AllocationMatrixProps) {
  const t = useT();
  const [openCell, setOpenCell] = useState<string | null>(null);
  const rowEls = useRef(new Map<string, HTMLTableRowElement>());

  const rows = useMemo(() => visibleFunctionsForTree(functions, expandedIds), [functions, expandedIds]);

  const fnName = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of functions ?? []) if (!m.has(f.id)) m.set(f.id, f.nombre);
    return m;
  }, [functions]);

  const compName = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of leafComponents) if (!m.has(c.id)) m.set(c.id, c.nombre);
    return m;
  }, [leafComponents]);

  const activeElements = useMemo(() => {
    const seen = new Set<string>();
    const out: LogicalElementJson[] = [];
    for (const le of logicalElements ?? []) {
      if (le.estado === "retirado" || seen.has(le.id)) continue;
      seen.add(le.id);
      out.push(le);
    }
    return out;
  }, [logicalElements]);

  const rowInfos = useMemo<RowInfo[]>(() => {
    const cache = new Map<string, LogicalElementJson[]>();
    const cell = (fid: string, cid: string) => {
      const k = cellKey(fid, cid);
      let hit = cache.get(k);
      if (!hit) {
        hit = resolveMatrixCell(fid, cid, allocations, logicalElements);
        cache.set(k, hit);
      }
      return hit;
    };
    return rows.map((row) => {
      const leaves = row.hasChildren ? functionLeafIds(functions, row.fn.id) : [row.fn.id];
      const leafCells = new Map<string, LogicalElementJson[]>();
      const parentCounts = new Map<string, number>();
      const participants: string[] = [];
      for (const comp of leafComponents) {
        if (row.hasChildren) {
          const k = leaves.filter((leaf) => cell(leaf, comp.id).length > 0).length;
          parentCounts.set(comp.id, k);
          if (k > 0) participants.push(comp.id);
        } else {
          const els = cell(row.fn.id, comp.id);
          leafCells.set(comp.id, els);
          if (els.length > 0) participants.push(comp.id);
        }
      }
      const coveredLeaves = leaves.filter((leaf) => !uncoveredLeafFunctionIds.has(leaf)).length;
      return { row, leaves, leafCells, parentCounts, participants, coveredLeaves };
    });
  }, [rows, functions, leafComponents, allocations, logicalElements, uncoveredLeafFunctionIds]);

  // Selección desde el diagrama: trae la fila a la vista (D-435). Sin setState.
  useEffect(() => {
    if (!selectedFunctionId) return;
    const el = rowEls.current.get(selectedFunctionId);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  }, [selectedFunctionId, rows]);

  const fnLabel = (id: string) => fnName.get(id) || id;
  const compLabel = (id: string) => compName.get(id) || id;
  const describeCells = (cells: MatrixCellRef[]) =>
    cells.map((c) => `${fnLabel(c.function_id)} × ${compLabel(c.component_id)}`).join(", ");

  const emptyBox = (text: string) => (
    <div
      style={{
        padding: 24,
        borderRadius: 12,
        border: "1px dashed var(--sys-line, #2A3442)",
        color: "var(--ink-muted)",
        fontSize: 14,
        lineHeight: 1.5,
      }}
    >
      {text}
    </div>
  );
  if (rows.length === 0) return emptyBox(t("systems.arch.matrix.noFunctions"));
  if (leafComponents.length === 0) return emptyBox(t("systems.arch.matrix.noComponents"));

  const canEdit = editable && Boolean(onChangeAllocations);
  const headerCell: CSSProperties = {
    position: "sticky",
    top: 0,
    zIndex: 2,
    background: "var(--surface-2)",
    borderBottom: "1px solid var(--sys-line, #2A3442)",
    padding: 8,
    textAlign: "left",
    verticalAlign: "bottom",
    minWidth: CELL_MIN_W,
    fontWeight: 400,
  };
  const chip = (text: string, tone: "success" | "warning" | "error" | "info" | "neutral", title?: string) => (
    <span
      title={title}
      style={{
        fontSize: 11,
        lineHeight: "16px",
        padding: "0 6px",
        borderRadius: 999,
        color: TONES[tone].text,
        background: TONES[tone].chipBg,
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  );

  return (
    <div
      style={{
        overflow: "auto",
        borderRadius: 12,
        border: "1px solid var(--sys-line, #2A3442)",
        background: "var(--surface-1, #0D1219)",
      }}
    >
      <table style={{ borderCollapse: "separate", borderSpacing: 0, fontSize: 13, color: "var(--ink-primary)" }}>
        <thead>
          <tr>
            <th
              scope="col"
              style={{
                ...headerCell,
                left: 0,
                zIndex: 3,
                minWidth: ROW_HEADER_MIN_W,
                color: "var(--ink-muted)",
                fontSize: 12,
              }}
            >
              {t("systems.arch.matrix.corner")}
            </th>
            {leafComponents.map((comp) => {
              const uncovered = uncoveredLeafComponentIds.has(comp.id);
              const hl = highlightedComponentId === comp.id;
              return (
                <th
                  key={comp.id}
                  scope="col"
                  style={{
                    ...headerCell,
                    ...(hl ? HL_COL : null),
                    boxShadow: uncovered ? `inset 0 -2px 0 ${TONES.error.text}` : undefined,
                  }}
                  title={uncovered ? t("systems.arch.coverage.componentUncovered") : undefined}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 4, fontWeight: 600 }}>
                      {uncovered ? (
                        <CircleAlert size={13} aria-hidden="true" style={{ color: TONES.error.text, flexShrink: 0 }} />
                      ) : null}
                      <span>{comp.nombre}</span>
                    </span>
                    <span style={{ fontFamily: MONO, fontSize: 11, color: "var(--ink-muted)" }}>{comp.id}</span>
                    {uncovered ? <span className="sr-only">{t("systems.arch.coverage.componentUncovered")}</span> : null}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rowInfos.map((info) => {
            const { row } = info;
            const id = row.fn.id;
            const selected = id === selectedFunctionId;
            const leafUncovered = !row.hasChildren && uncoveredLeafFunctionIds.has(id);
            const reqCount = requirementCountsByFunction?.get(id) ?? 0;
            const participantsText = info.participants.map(compLabel).join(", ");
            const rowBg: CSSProperties = selected
              ? HL_ROW
              : leafUncovered
                ? { background: TONES.error.emphasis?.rowTint }
                : {};
            const toggleLabel = t(row.expanded ? "systems.arch.canvas.collapse" : "systems.arch.canvas.expand", {
              name: row.fn.nombre,
            });
            return (
              <tr
                key={id}
                ref={(el) => {
                  if (el) rowEls.current.set(id, el);
                  else rowEls.current.delete(id);
                }}
                aria-selected={selected}
              >
                <th
                  scope="row"
                  style={{
                    position: "sticky",
                    left: 0,
                    zIndex: 1,
                    textAlign: "left",
                    fontWeight: 400,
                    verticalAlign: "top",
                    minWidth: ROW_HEADER_MIN_W,
                    padding: `8px 8px 8px ${8 + row.depth * 16}px`,
                    borderBottom: "1px solid var(--sys-divider, #1F2834)",
                    background: "var(--surface-2)",
                    ...rowBg,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                    {row.hasChildren ? (
                      <button
                        type="button"
                        aria-label={toggleLabel}
                        aria-expanded={row.expanded}
                        title={toggleLabel}
                        onClick={() => onToggleExpand(id)}
                        className={FOCUS_RING}
                        style={{
                          width: 22,
                          height: 22,
                          flexShrink: 0,
                          padding: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          borderRadius: 6,
                          border: "1px solid var(--sys-control-border, #2C3746)",
                          background: "var(--surface-3)",
                          color: "var(--ink-primary)",
                          cursor: "pointer",
                        }}
                      >
                        {row.expanded ? (
                          <ChevronDown size={14} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={14} aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span aria-hidden="true" style={{ width: 22, flexShrink: 0 }} />
                    )}
                    <button
                      type="button"
                      aria-pressed={selected}
                      title={selected ? t("systems.arch.matrix.selectedRow") : undefined}
                      onClick={() => onSelectFunction(id)}
                      className={FOCUS_RING}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: 0,
                        border: "none",
                        background: "transparent",
                        color: "inherit",
                        textAlign: "left",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)", flexShrink: 0 }}>
                          {id}
                        </span>
                        <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>
                          {row.fn.nombre}
                        </span>
                      </span>
                      <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {row.hasChildren
                          ? chip(
                              t("systems.arch.coverage.parentRatio", {
                                covered: info.coveredLeaves,
                                total: info.leaves.length,
                              }),
                              info.leaves.length > 0 && info.coveredLeaves === info.leaves.length ? "success" : "warning",
                              t("systems.arch.matrix.parentHint"),
                            )
                          : leafUncovered
                            ? chip(t("systems.arch.canvas.uncovered"), "error", t("systems.arch.coverage.functionUncovered"))
                            : chip(t("systems.arch.canvas.covered"), "success")}
                        {reqCount > 0 ? chip(t("systems.arch.matrix.requirementsBadge", { n: reqCount }), "info") : null}
                      </span>
                      {info.participants.length > 0 ? (
                        <span
                          title={t("systems.arch.matrix.participants", { list: participantsText })}
                          style={{
                            fontSize: 11,
                            color: "var(--ink-muted)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            maxWidth: 320,
                          }}
                        >
                          {row.hasChildren
                            ? t("systems.arch.matrix.parentCell", { n: info.participants.length })
                            : t("systems.arch.matrix.participants", { list: participantsText })}
                        </span>
                      ) : null}
                    </button>
                  </div>
                </th>
                {leafComponents.map((comp) => {
                  const hl = highlightedComponentId === comp.id;
                  const tdStyle: CSSProperties = {
                    padding: 6,
                    verticalAlign: "top",
                    minWidth: CELL_MIN_W,
                    borderBottom: "1px solid var(--sys-divider, #1F2834)",
                    borderLeft: "1px solid var(--sys-divider, #1F2834)",
                    ...(selected ? { background: "rgba(58,160,255,0.06)" } : null),
                    ...(hl ? HL_COL : null),
                  };
                  if (row.hasChildren) {
                    const k = info.parentCounts.get(comp.id) ?? 0;
                    return (
                      <td key={comp.id} style={tdStyle} title={t("systems.arch.matrix.parentHint")}>
                        {k > 0 ? (
                          chip(t("systems.arch.coverage.parentRatio", { covered: k, total: info.leaves.length }), "neutral")
                        ) : (
                          <span style={{ color: "var(--ink-dim, #78909C)" }}>{t("systems.arch.matrix.emptyCell")}</span>
                        )}
                      </td>
                    );
                  }
                  const els = info.leafCells.get(comp.id) ?? [];
                  const content =
                    els.length > 0 ? (
                      <span style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
                        {els.map((le) => (
                          <span key={le.id} style={{ display: "flex", gap: 4, alignItems: "baseline", minWidth: 0 }}>
                            <span style={{ fontFamily: MONO, fontSize: 11, color: "var(--ink-muted)" }}>{le.id}</span>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{le.nombre}</span>
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span style={{ color: "var(--ink-dim, #78909C)" }}>{t("systems.arch.matrix.emptyCell")}</span>
                    );
                  if (!canEdit) {
                    return (
                      <td key={comp.id} style={tdStyle}>
                        {content}
                      </td>
                    );
                  }
                  const key = cellKey(id, comp.id);
                  const label = t("systems.arch.matrix.editCell", {
                    function: row.fn.nombre || id,
                    component: comp.nombre || comp.id,
                  });
                  return (
                    <td key={comp.id} style={tdStyle}>
                      <Popover open={openCell === key} onOpenChange={(open) => setOpenCell(open ? key : null)}>
                        <PopoverTrigger
                          aria-label={label}
                          title={label}
                          className={`hover:bg-[var(--surface-3)] ${FOCUS_RING}`}
                          style={{
                            width: "100%",
                            minHeight: 32,
                            padding: 4,
                            borderRadius: 6,
                            border: "1px dashed var(--sys-control-border, #2C3746)",
                            background: openCell === key ? "rgba(58,160,255,0.18)" : "transparent",
                            color: "inherit",
                            textAlign: "left",
                            cursor: "pointer",
                            fontSize: 12,
                          }}
                        >
                          {content}
                        </PopoverTrigger>
                        <PopoverContent
                          align="start"
                          className="w-80"
                          style={{
                            background: "var(--surface-2)",
                            color: "var(--ink-primary)",
                            border: "1px solid var(--sys-line, #2A3442)",
                            padding: 12,
                            maxHeight: 420,
                            overflowY: "auto",
                          }}
                        >
                          <CellEditor
                            functionId={id}
                            componentId={comp.id}
                            functionLabel={row.fn.nombre || id}
                            componentLabel={comp.nombre || comp.id}
                            current={els}
                            activeElements={activeElements}
                            allocations={allocations}
                            describeCells={describeCells}
                            onCreateLogicalElement={onCreateLogicalElement}
                            onApply={(next) => {
                              onChangeAllocations?.(next);
                              setOpenCell(null);
                            }}
                          />
                        </PopoverContent>
                      </Popover>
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
