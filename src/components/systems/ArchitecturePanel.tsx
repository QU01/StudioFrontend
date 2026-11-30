"use client";

// Pestaña «Arquitectura» del espacio de trabajo (fase 21, SYS-48, SYS-49, SYS-50, D-431..D-438). Sólo
// en baselines 2.0 y de sólo lectura: la autoría vive en el formulario (21-08).
//
// - Carga `GET /api/systems/{name}/{version}/architecture` (vistas, cadenas, cobertura de G2 y trazado
//   de requisitos) con la misma máquina de estados y «Reintentar» que la pestaña Interfaces.
// - En la misma pantalla (D-435): el diagrama de flujo funcional y la matriz de asignación comparten
//   `expandedIds` (al abrir sólo se ve el primer nivel, D-438) y `selectedFunctionId`; plegar o
//   seleccionar en uno se refleja en el otro.
// - Cobertura de G2 (D-431..D-433): hojas funcionales y físicas cubiertas, y chips de cada
//   `funcion_sin_asignar` / `componente_sin_funcion` que llevan a su fila o columna.
// - Trazado requisito → función (padre → hojas) → elemento lógico → componente (D-434).
// - `focus` llega desde Requisitos o desde una causa de G2: expande los antepasados de la función
//   (recorrido iterativo con visitados, T-21-24), la selecciona, resalta el componente o la fila del
//   requisito.
// - Todo texto del servidor o de la spec se pinta como texto de React, nunca como HTML (T-21-22).

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getSystemArchitecture } from "@/lib/systems";
import { computeClientArchCoverage, ruleCopyKey } from "@/lib/systemsModel";
import type {
  ArchitectureCoverageSummary,
  ArchitectureViewResponse,
  SystemFunctionJson,
  SystemSpecJson,
} from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { AllocationMatrix } from "./AllocationMatrix";
import { ArchitectureFlowCanvas } from "./ArchitectureFlowCanvas";
import { useKeyedHighlight, type KeyedHighlightRequest } from "./MissionPanel";
import { FOCUS_RING, StatusChip, SysButton, SysCard, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HL_ROW: CSSProperties = { background: "rgba(58,160,255,0.12)", boxShadow: "inset 3px 0 0 #3AA0FF" };

// ── Tipos públicos ───────────────────────────────────────────────────────────

/** Foco que llega desde otras pestañas (Requisitos) o desde una causa de G2. */
export type ArchitectureFocus = {
  kind: "function" | "component" | "requirement";
  id: string;
  nonce: number;
};

export interface ArchitecturePanelProps {
  name: string;
  version: string;
  spec: SystemSpecJson;
  focus?: ArchitectureFocus | null;
}

type ArchLoad = { status: "loading" } | { status: "error" } | { status: "ready"; data: ArchitectureViewResponse };

// ── Utilidades ───────────────────────────────────────────────────────────────

/**
 * Antepasados de una función (del padre hacia la raíz). Iterativo con visitados: un `parent_id`
 * cíclico de un borrador sucio no congela la pestaña (T-21-24).
 */
function ancestorIds(functions: readonly SystemFunctionJson[] | null | undefined, id: string): string[] {
  const parentOf = new Map<string, string | null>();
  for (const f of functions ?? []) if (!parentOf.has(f.id)) parentOf.set(f.id, f.parent_id ?? null);
  const out: string[] = [];
  const visited = new Set<string>([id]);
  let cur = parentOf.get(id) ?? null;
  while (cur !== null && parentOf.has(cur) && !visited.has(cur)) {
    visited.add(cur);
    out.push(cur);
    cur = parentOf.get(cur) ?? null;
  }
  return out;
}

// ── Panel ────────────────────────────────────────────────────────────────────

export function ArchitecturePanel({ name, version, spec, focus = null }: ArchitecturePanelProps) {
  const t = useT();
  const [load, setLoad] = useState<ArchLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  // Estado compartido por el diagrama y la matriz (D-435, D-438).
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set<string>());
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null);
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [highlightedComponentId, setHighlightedComponentId] = useState<string | null>(null);
  // Resalte por clave: los focos externos traen nonce positivo; los clics de aquí, negativo.
  const [hlRequest, setHlRequest] = useState<KeyedHighlightRequest | null>(null);

  // Arquitectura de la versión publicada. El «loading» lo pone «Reintentar», no el efecto.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: ArchLoad;
      try {
        const data = await getSystemArchitecture(name, version);
        next = data ? { status: "ready", data } : { status: "error" };
      } catch {
        next = { status: "error" };
      }
      if (!cancelled) setLoad(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, tick]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };

  const flashLocal = (key: string) =>
    setHlRequest((prev) => ({ key, nonce: Math.min(0, prev?.nonce ?? 0) - 1 }));

  /** Expande los antepasados de las funciones dadas sin plegar ninguna otra rama (D-438). */
  const reveal = (ids: readonly string[]) => {
    const add = ids.flatMap((id) => ancestorIds(spec.functions, id));
    if (add.length === 0) return;
    setExpandedIds((prev) => (add.every((id) => prev.has(id)) ? prev : new Set([...prev, ...add])));
  };

  const toggleExpand = (funcId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(funcId)) next.delete(funcId);
      else next.add(funcId);
      return next;
    });
  };

  const selectFunction = (funcId: string | null) => {
    if (funcId !== null) reveal([funcId]);
    setSelectedFunctionId(funcId);
  };

  const focusComponent = (componentId: string) => {
    setHighlightedComponentId(componentId);
    flashLocal("matrix");
  };

  const linkedFunctionIds = (reqId: string): string[] => {
    const known = new Set((spec.functions ?? []).map((f) => f.id));
    const req = (spec.requirements ?? []).find((r) => r.id === reqId);
    return [...new Set(req?.function_ids ?? [])].filter((fid) => known.has(fid));
  };

  const selectRequirement = (reqId: string) => {
    const fids = linkedFunctionIds(reqId);
    setSelectedReqId(reqId);
    reveal(fids);
    setSelectedFunctionId(fids[0] ?? null);
  };

  // Un foco nuevo se aplica en el render (estado derivado de la prop, sin efecto), como en Misión.
  const [seenNonce, setSeenNonce] = useState<number | null>(null);
  if (focus && focus.nonce !== seenNonce) {
    setSeenNonce(focus.nonce);
    if (focus.kind === "function") {
      selectFunction(focus.id);
      setSelectedReqId(null);
    } else if (focus.kind === "component") {
      setHighlightedComponentId(focus.id);
      setHlRequest({ key: "matrix", nonce: focus.nonce });
    } else {
      selectRequirement(focus.id);
      setHlRequest({ key: `req:${focus.id}`, nonce: focus.nonce });
    }
  }
  const { setRef, highlightStyle } = useKeyedHighlight(hlRequest, load.status === "ready");

  // Cobertura del cliente (mismo algoritmo que el servidor): da los conjuntos que piden el diagrama
  // y la matriz, y el resumen si el servidor no lo trae.
  const clientCoverage = useMemo(() => computeClientArchCoverage(spec), [spec]);
  const coveredFunctionIds = useMemo(() => new Set(clientCoverage.covered_function_ids), [clientCoverage]);
  const uncoveredLeafFunctionIds = useMemo(
    () => new Set(clientCoverage.funciones_sin_asignar.map((f) => f.id)),
    [clientCoverage],
  );
  const uncoveredLeafComponentIds = useMemo(
    () => new Set(clientCoverage.componentes_sin_funcion.map((c) => c.id)),
    [clientCoverage],
  );

  const data = load.status === "ready" ? load.data : null;
  const functions = useMemo(() => data?.funcional?.funciones ?? spec.functions ?? [], [data, spec]);
  const logicalElements = useMemo(() => data?.logica?.elementos ?? spec.logical_elements ?? [], [data, spec]);
  const allocations = useMemo(() => data?.asignaciones ?? spec.allocations_arch ?? [], [data, spec]);
  const leafComponents = useMemo(() => {
    const hojas = data?.fisica?.hojas ?? (spec.product_tree ?? []).filter((n) => n.component != null);
    return hojas.map((n) => ({ id: n.id, nombre: n.nombre || n.id }));
  }, [data, spec]);
  const traces = useMemo(() => data?.requisitos ?? [], [data]);
  const summary: ArchitectureCoverageSummary | null = data?.cobertura_g2 ?? clientCoverage.summary;

  const requirementCountsByFunction = useMemo(() => {
    const m = new Map<string, number>();
    for (const tr of traces) for (const fid of new Set(tr.function_ids)) m.set(fid, (m.get(fid) ?? 0) + 1);
    return m;
  }, [traces]);

  const fnName = useMemo(() => new Map(functions.map((f) => [f.id, f.nombre || f.id])), [functions]);
  // Funciones vigentes con alguna hija vigente: un enlace a una de ellas se traza hasta sus hojas.
  // No se deduce de `leaf_function_ids`, que llega recortado en trazas enormes (BE-CR-01).
  const parentIds = useMemo(() => {
    const active = new Set(functions.filter((f) => f.estado !== "retirado").map((f) => f.id));
    const out = new Set<string>();
    for (const f of functions) {
      const p = f.parent_id;
      if (f.estado !== "retirado" && p && p !== f.id && active.has(p)) out.add(p);
    }
    return out;
  }, [functions]);
  const logName = useMemo(() => new Map(logicalElements.map((l) => [l.id, l.nombre || l.id])), [logicalElements]);
  const compName = useMemo(() => {
    const m = new Map((spec.product_tree ?? []).map((n) => [n.id, n.nombre || n.id]));
    for (const c of leafComponents) m.set(c.id, c.nombre);
    return m;
  }, [spec, leafComponents]);
  const reqText = useMemo(() => new Map((spec.requirements ?? []).map((r) => [r.id, r.texto])), [spec]);

  // ── Cargando, error, no disponible ─────────────────────────────────────────
  if (load.status === "loading") {
    return (
      <div aria-busy style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Skeleton style={{ height: 56, borderRadius: 16 }} />
        <Skeleton style={{ height: 360, borderRadius: 16 }} />
        <Skeleton style={{ height: 240, borderRadius: 16 }} />
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <SysCard>
        <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
          {t("systems.arch.loadFailed", { v: version })}
        </p>
        <SysButton variant="secondary" onClick={retry}>
          {t("systems.common.retry")}
        </SysButton>
      </SysCard>
    );
  }

  if (!load.data.funcional) {
    return (
      <SysCard>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {load.data.mensaje || t("systems.arch.notAvailable")}
        </p>
      </SysCard>
    );
  }

  // ── Estilos ────────────────────────────────────────────────────────────────
  const h3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
  const hint: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };
  const label: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
  const chipButton = (tone: "error" | "info"): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    minHeight: 24,
    padding: "2px 8px",
    borderRadius: 9999,
    border: "none",
    background: TONES[tone].chipBg,
    color: TONES[tone].text,
    fontSize: 12,
    lineHeight: 1.4,
    cursor: "pointer",
    textAlign: "left",
  });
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

  // Sin funciones vigentes no hay hojas funcionales (las retiradas no cuentan).
  const noActiveFunctions = clientCoverage.leaf_function_ids.length === 0;
  const componentRule = ruleCopyKey("componente_sin_funcion");

  // ── Bloque 1: cobertura de G2 ──────────────────────────────────────────────
  const coverageBlock = summary ? (
    <SysCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {summary.ok ? <StatusChip tone="success" icon={CircleCheck} label={t("systems.arch.coverage.ok")} /> : null}
          <StatusChip
            tone={summary.n_funciones_cubiertas === summary.n_funciones_hoja ? "success" : "error"}
            icon={summary.n_funciones_cubiertas === summary.n_funciones_hoja ? CircleCheck : CircleAlert}
            label={t("systems.arch.coverage.functions", {
              covered: summary.n_funciones_cubiertas,
              total: summary.n_funciones_hoja,
            })}
          />
          <StatusChip
            tone={summary.n_componentes_cubiertos === summary.n_componentes_hoja ? "success" : "error"}
            icon={summary.n_componentes_cubiertos === summary.n_componentes_hoja ? CircleCheck : CircleAlert}
            label={t("systems.arch.coverage.components", {
              covered: summary.n_componentes_cubiertos,
              total: summary.n_componentes_hoja,
            })}
          />
        </div>
        {summary.funciones_sin_asignar.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={label}>{t("systems.arch.coverage.functionUncovered")}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {summary.funciones_sin_asignar.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={FOCUS_RING}
                  style={chipButton("error")}
                  aria-pressed={selectedFunctionId === f.id}
                  onClick={() => selectFunction(f.id)}
                >
                  <CircleAlert size={14} strokeWidth={1.5} aria-hidden />
                  <span style={{ fontFamily: MONO }}>{f.id}</span>
                  <span>{f.nombre}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {summary.componentes_sin_funcion.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={label}>{t("systems.arch.coverage.componentUncovered")}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {summary.componentes_sin_funcion.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={FOCUS_RING}
                  style={chipButton("error")}
                  aria-pressed={highlightedComponentId === c.id}
                  onClick={() => focusComponent(c.id)}
                >
                  <CircleAlert size={14} strokeWidth={1.5} aria-hidden />
                  <span style={{ fontFamily: MONO }}>{c.id}</span>
                  <span>{c.nombre}</span>
                </button>
              ))}
            </div>
            <p style={hint}>{t("systems.arch.coverage.assemblyNote")}</p>
          </div>
        ) : null}
        {data?.cadenas_truncadas ? (
          <p style={hint}>
            {t("systems.arch.coverage.chainsShown", {
              shown: data.cadenas?.length ?? 0,
              total: data.cadenas_total ?? data.cadenas?.length ?? 0,
            })}
          </p>
        ) : null}
      </div>
    </SysCard>
  ) : null;

  // Estado vacío honesto: sin funciones, G2 bloquea con `componente_sin_funcion` en cada hoja (D-433).
  if (noActiveFunctions) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <SysCard>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h3 style={h3}>{t("systems.arch.title")}</h3>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{t("systems.arch.empty")}</p>
            {componentRule && leafComponents.length > 0 ? (
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: TONES.error.text }}>
                <span style={{ fontFamily: MONO }}>G2 · componente_sin_funcion</span> — {t(componentRule)}
              </p>
            ) : null}
          </div>
        </SysCard>
        {coverageBlock}
      </div>
    );
  }

  // ── Bloque 3: trazado de requisitos (D-434) ────────────────────────────────
  const traceBlock = (
    <SysCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 style={h3}>{t("systems.arch.trace.title")}</h3>
        {traces.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{t("systems.arch.trace.none")}</p>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {traces.map((tr) => {
              const selected = selectedReqId === tr.requirement_id;
              const viaParent = tr.function_ids.some((fid) => parentIds.has(fid));
              const base = selected ? (HL_ROW.background as string) : "var(--surface-2)";
              // «mostrando N de M» de una lista que el servidor recortó (BE-CR-01).
              const shown = (list: readonly string[], total: number | undefined) =>
                tr.truncada && total !== undefined && total > list.length
                  ? ` (${t("systems.arch.trace.shown", { shown: list.length, total })})`
                  : "";
              return (
                <li
                  key={tr.requirement_id}
                  ref={(el) => setRef(`req:${tr.requirement_id}`, el)}
                  style={{
                    ...highlightStyle(`req:${tr.requirement_id}`, base),
                    boxShadow: selected ? HL_ROW.boxShadow : undefined,
                    borderRadius: 12,
                    padding: 12,
                    display: "grid",
                    gridTemplateColumns: "minmax(160px, 1.2fr) repeat(3, minmax(140px, 1fr))",
                    gap: 12,
                    alignItems: "start",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                    <button
                      type="button"
                      className={`hover:underline ${FOCUS_RING}`}
                      style={{ ...linkStyle, fontWeight: 600 }}
                      aria-pressed={selected}
                      onClick={() => selectRequirement(tr.requirement_id)}
                    >
                      {tr.requirement_id}
                    </button>
                    <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                      {reqText.get(tr.requirement_id) ?? ""}
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                    <span style={label}>{t("systems.arch.trace.functions")}</span>
                    {tr.function_ids.map((fid) =>
                      fnName.has(fid) ? (
                        <button
                          key={fid}
                          type="button"
                          className={`hover:underline ${FOCUS_RING}`}
                          style={linkStyle}
                          aria-label={t("systems.arch.trace.openFunction", { id: fid })}
                          onClick={() => {
                            setSelectedReqId(tr.requirement_id);
                            selectFunction(fid);
                          }}
                        >
                          {fid} · {fnName.get(fid)}
                        </button>
                      ) : (
                        <span key={fid} style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-dim)" }}>
                          {fid}
                        </span>
                      ),
                    )}
                    {viaParent ? (
                      <span style={hint}>
                        {t("systems.arch.trace.linkedToParent")} {t("systems.arch.trace.leaves")}:{" "}
                        {tr.leaf_function_ids.map((h) => fnName.get(h) ?? h).join(", ") || t("systems.common.none")}
                        {shown(tr.leaf_function_ids, tr.n_leaf_function_ids)}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                    <span style={label}>{t("systems.arch.trace.logical")}</span>
                    <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>
                      {tr.logical_element_ids.map((l) => logName.get(l) ?? l).join(", ") || t("systems.common.none")}
                      {shown(tr.logical_element_ids, tr.n_logical_element_ids)}
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                    <span style={label}>{t("systems.arch.trace.components")}</span>
                    {tr.component_ids.length === 0 ? (
                      <span style={{ fontSize: 12, lineHeight: 1.4, color: TONES.error.text }}>{t("systems.arch.trace.none")}</span>
                    ) : (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {tr.component_ids.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            className={FOCUS_RING}
                            style={chipButton("info")}
                            aria-pressed={highlightedComponentId === cid}
                            onClick={() => focusComponent(cid)}
                          >
                            {compName.get(cid) ?? cid}
                          </button>
                        ))}
                        {shown(tr.component_ids, tr.n_component_ids) ? (
                          <span style={hint}>{shown(tr.component_ids, tr.n_component_ids).trim()}</span>
                        ) : null}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SysCard>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h3 style={h3}>{t("systems.arch.title")}</h3>
        <p style={hint}>{t("systems.arch.subtitle")}</p>
      </div>
      {coverageBlock}

      {/* Bloque 2: diagrama y matriz en la misma pantalla, con plegado y selección compartidos (D-435). */}
      <SysCard>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 style={h3}>{t("systems.arch.canvas.title")}</h3>
          <ArchitectureFlowCanvas
            functions={functions}
            expandedIds={expandedIds}
            onToggleExpand={toggleExpand}
            selectedFunctionId={selectedFunctionId}
            onSelectFunction={selectFunction}
            coveredFunctionIds={coveredFunctionIds}
            uncoveredLeafFunctionIds={uncoveredLeafFunctionIds}
            editable={false}
          />
        </div>
      </SysCard>
      <div ref={(el) => setRef("matrix", el)}>
        <SysCard>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h3 style={h3}>{t("systems.arch.matrix.title")}</h3>
            <p style={hint}>{t("systems.arch.matrix.hint")}</p>
            <AllocationMatrix
              functions={functions}
              logicalElements={logicalElements}
              leafComponents={leafComponents}
              allocations={allocations}
              expandedIds={expandedIds}
              onToggleExpand={toggleExpand}
              selectedFunctionId={selectedFunctionId}
              onSelectFunction={selectFunction}
              highlightedComponentId={highlightedComponentId}
              requirementCountsByFunction={requirementCountsByFunction}
              uncoveredLeafFunctionIds={uncoveredLeafFunctionIds}
              uncoveredLeafComponentIds={uncoveredLeafComponentIds}
              editable={false}
            />
          </div>
        </SysCard>
      </div>

      {traceBlock}
    </div>
  );
}
