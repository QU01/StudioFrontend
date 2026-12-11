"use client";

// Pestaña Requisitos del espacio de trabajo (fase 17, UI-SPEC §S5, D-337, SYS-26).
//
// - Filas = requisitos de la spec más los derivados de la VCRM (`requirementTrace`), filtradas por
//   el nodo seleccionado (`rowsForNode`); en la raíz se ven todas.
// - Padre e hijos enlazan a requisitos que pueden vivir en otra rama: abrirlos selecciona su nodo
//   (`homeNode`), desplaza la vista a la fila y la resalta 2 s, y deja «← Volver a {req} ({nodo})»
//   con profundidad 1 [C-5].
// - `focusRequest` hace lo mismo desde fuera (panel de causas de 17-09).
// - Estado del requisito sólo desde el veredicto con la campaña evaluada (T-17-18); sin
//   veredicto, «—». Textos del servidor como nodos de texto de React (T-17-17).
// - En una baseline 2.0 (fase 20, §S5′) se añade al final la columna «MoE» con las `moe_ids` del
//   requisito, enlazadas a la pestaña Validación (sólo traza).
// - En 2.0 (fase 21, D-434) la columna «Funciones enlazadas» enseña las `function_ids` del requisito
//   (cada una abre la pestaña Arquitectura enfocando la función) y los componentes hoja que lo
//   realizan, derivados con `traceAllRequirements` aunque el enlace sea a una función padre (un solo
//   índice para todos los requisitos; listas recortadas con «mostrando N de M», BE-CR-01).
// - En una baseline 1.1 (fase 19, SYS-40) se añaden las necesidades que cubre cada requisito, su
//   estado declarado y, bajo el texto, tipo, prioridad, estabilidad y responsable. La tabla de una 1.0
//   no cambia.

import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleMinus, CircleX, ShieldCheck } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  homeNode,
  isSpec11,
  isSpec20,
  isWaivedRequirement,
  requirementTrace,
  rowsForNode,
  traceAllRequirements,
  vcrmResultKind,
  type TraceRow,
} from "@/lib/systemsModel";
import type {
  Estabilidad,
  SystemSpecJson,
  TipoRequisito11,
  Verdict,
} from "@/lib/systemsTypes";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { EstadoChip, prioridadText } from "./NeedsPanel";
import { FilterChip, FOCUS_RING, StatusChip, SysButton, SysCard } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HIGHLIGHT_BG = "rgba(58,160,255,0.16)";
const HIGHLIGHT_MS = 2000;

/** Tipos y estabilidades con texto propio; otro valor se enseña tal cual. */
const TIPOS: ReadonlySet<string> = new Set<TipoRequisito11>([
  "funcional",
  "rendimiento",
  "interfaz",
  "restriccion",
  "calidad",
]);
const ESTABILIDADES: ReadonlySet<string> = new Set<Estabilidad>(["estable", "inestable"]);

type Highlight = { reqId: string; nonce: number; reduced: boolean; on: boolean };
type BackTarget = { reqId: string; nodeId: string | null };

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

export function RequirementsPanel({
  spec,
  verdict,
  verdictLoading,
  selectedNodeId,
  rootId,
  onSelectNode,
  focusRequest,
  onOpenNeed,
  onOpenMoe,
  onOpenFunction,
}: {
  spec: SystemSpecJson;
  /** Veredicto con la campaña evaluada; `null` si carga o falló. */
  verdict: Verdict | null;
  verdictLoading: boolean;
  selectedNodeId: string | null;
  rootId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  focusRequest: { reqId: string; nonce: number } | null;
  /** Abre una necesidad en su pestaña (sólo 1.1); sin él, los ids salen como texto. */
  onOpenNeed?: (needId: string) => void;
  /** Abre una MoE en la pestaña Validación (sólo 2.0); sin él, los ids salen como texto. */
  onOpenMoe?: (moeId: string) => void;
  /** Abre una función en la pestaña Arquitectura (sólo 2.0); sin él, las funciones salen como texto. */
  onOpenFunction?: (funcId: string) => void;
}) {
  const t = useT();
  const trace = useMemo(() => requirementTrace(spec, verdict?.vcrm?.filas ?? null), [spec, verdict]);
  const nodeNames = useMemo(
    () => new Map((spec.product_tree ?? []).map((n) => [n.id, n.nombre || n.id])),
    [spec],
  );
  const is11 = isSpec11(spec);
  const is20 = isSpec20(spec);
  const reqById = useMemo(() => new Map((spec.requirements ?? []).map((r) => [r.id, r])), [spec]);
  const needIds = useMemo(() => new Set((spec.needs ?? []).map((n) => n.id)), [spec]);
  const moeIds = useMemo(() => new Set((spec.moes ?? []).map((m) => m.id)), [spec]);
  const functionNames = useMemo(
    () => new Map((spec.functions ?? []).map((f) => [f.id, f.nombre || f.id])),
    [spec],
  );
  // Trazado requisito → función → hojas → elementos lógicos → componentes (D-434), una vez por spec y
  // con un solo índice de aristas para todos los requisitos (BE-CR-01), nunca por fila al pintar.
  const archTraces = useMemo(() => traceAllRequirements(spec), [spec]);
  const parentFunctionIds = useMemo(() => {
    const fns = spec.functions ?? [];
    const active = new Set(fns.filter((f) => f.estado !== "retirado").map((f) => f.id));
    const out = new Set<string>();
    for (const f of fns) {
      const p = f.parent_id;
      if (f.estado !== "retirado" && p && p !== f.id && active.has(p)) out.add(p);
    }
    return out;
  }, [spec]);
  const nodeName = (id: string | null): string => (id ? (nodeNames.get(id) ?? id) : t("systems.common.none"));

  // «Ver todos» sólo vale para el nodo en el que se pulsó: al cambiar de nodo vuelve el filtro.
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const [back, setBack] = useState<BackTarget | null>(null);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [openPopover, setOpenPopover] = useState<string | null>(null);
  const nonceRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  const currentNode = selectedNodeId ?? rootId;
  const isRoot = currentNode === null || currentNode === rootId;
  const showAll = !isRoot && showAllFor === currentNode;
  const filteredRows = useMemo(
    () => (currentNode === null ? trace.rows : rowsForNode(trace, currentNode, rootId)),
    [trace, currentNode, rootId],
  );
  const rows = isRoot || showAll ? trace.rows : filteredRows;

  // Resalta una fila 2 s (el temporizador se arma desde el manejador, no en un efecto).
  const flash = (reqId: string) => {
    nonceRef.current += 1;
    setHighlight({ reqId, nonce: nonceRef.current, reduced: prefersReducedMotion(), on: true });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHighlight((h) => (h ? { ...h, on: false } : h));
    }, HIGHLIGHT_MS);
  };

  /** Selecciona el nodo donde vive `targetId`, filtra a ese nodo y resalta su fila. */
  const goTo = (targetId: string) => {
    const target = trace.byId.get(targetId);
    if (!target) return;
    // Un requisito sin nodo asignado sólo se ve en la raíz.
    const dest = homeNode(target) ?? rootId;
    setShowAllFor(null);
    setOpenPopover(null);
    if (dest !== currentNode) onSelectNode(dest);
    flash(targetId);
  };

  /** Abrir un padre o un hijo desde la fila `fromId`: guarda la vuelta (profundidad 1). */
  const openRelated = (fromId: string, targetId: string) => {
    if (!trace.byId.has(targetId)) return;
    setBack({ reqId: fromId, nodeId: currentNode });
    goTo(targetId);
  };

  const goBack = () => {
    if (!back) return;
    const { reqId, nodeId } = back;
    setBack(null);
    setShowAllFor(null);
    setOpenPopover(null);
    if (nodeId !== currentNode) onSelectNode(nodeId);
    flash(reqId);
  };

  // Desplazamiento a la fila resaltada, una vez pintada con el nodo nuevo.
  useEffect(() => {
    if (!highlight?.on) return;
    rowRefs.current
      .get(highlight.reqId)
      ?.scrollIntoView({ block: "center", behavior: highlight.reduced ? "auto" : "smooth" });
  }, [highlight]);

  // Petición externa (17-09): la misma navegación, sin vuelta guardada desde una fila.
  const applyFocusRequest = useEffectEvent((reqId: string) => {
    if (!trace.byId.has(reqId)) return;
    goTo(reqId);
  });
  const focusNonce = focusRequest?.nonce ?? null;
  const focusReqId = focusRequest?.reqId ?? null;
  useEffect(() => {
    if (focusNonce === null || focusReqId === null) return;
    const id = window.setTimeout(() => applyFocusRequest(focusReqId), 0);
    return () => window.clearTimeout(id);
  }, [focusNonce, focusReqId]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const statusCell = (row: TraceRow) => {
    // Un requisito retirado no tiene fila en la VCRM: no se juzga.
    if (reqById.get(row.id)?.estado === "retirado") {
      return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    }
    if (verdictLoading) return <Skeleton style={{ height: 20, width: 96 }} />;
    if (!verdict) return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    if (isWaivedRequirement(row.id, verdict.gates ?? [])) {
      const waived = <StatusChip tone="neutral" icon={ShieldCheck} label={t("systems.vcrm.waived")} />;
      // En 1.1 se dispensan avisos de traza de casi cualquier requisito: el resultado se ve igual.
      return is11 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {resultChip(row)}
          {waived}
        </div>
      ) : (
        waived
      );
    }
    return resultChip(row);
  };

  const resultChip = (row: TraceRow) => {
    switch (row.vcrm ? vcrmResultKind(row.vcrm) : "sin_evidencia") {
      case "cumple":
        return <StatusChip tone="success" icon={CircleCheck} label={t("systems.vcrm.meets")} />;
      case "no_cumple":
        return <StatusChip tone="error" icon={CircleX} label={t("systems.vcrm.fails")} />;
      case "no_evaluable":
        return <StatusChip tone="neutral" icon={CircleMinus} label={t("systems.vcrm.notEvaluable")} />;
      default:
        return <StatusChip tone="neutral" icon={Circle} label={t("systems.vcrm.noEvidence")} />;
    }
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
  const homeStyle: CSSProperties = { fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)" };

  /** Enlace a un requisito relacionado con el nodo donde vive debajo. */
  const relatedLink = (fromId: string, targetId: string) => {
    const target = trace.byId.get(targetId);
    if (!target) {
      return <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{targetId}</span>;
    }
    return (
      <div style={{ display: "flex", flexDirection: "column" }}>
        <button type="button" className={FOCUS_RING} style={linkStyle} onClick={() => openRelated(fromId, targetId)}>
          {targetId}
        </button>
        <span style={homeStyle}>{nodeName(homeNode(target))}</span>
      </div>
    );
  };

  /** Necesidades que cubre el requisito (1.1). */
  const needsCell = (row: TraceRow) => {
    const req = reqById.get(row.id);
    if (!req) return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    const ids = [...new Set(req.need_ids ?? [])];
    if (ids.length === 0) return <span style={homeStyle}>{t("systems.req.noNeeds")}</span>;
    return (
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {ids.map((id) => (
          <li key={id}>
            {onOpenNeed && needIds.has(id) ? (
              <button
                type="button"
                className={`hover:underline ${FOCUS_RING}`}
                style={linkStyle}
                aria-label={t("systems.req.openNeed", { need: id })}
                onClick={() => onOpenNeed(id)}
              >
                {id}
              </button>
            ) : (
              <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{id}</span>
            )}
          </li>
        ))}
      </ul>
    );
  };

  /** MoE enlazadas al requisito (2.0, sólo traza: el resultado del requisito sigue en la VCRM). */
  const moesCell = (row: TraceRow) => {
    const ids = [...new Set(reqById.get(row.id)?.moe_ids ?? [])];
    if (ids.length === 0) return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    return (
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {ids.map((id) => (
          <li key={id}>
            {onOpenMoe && moeIds.has(id) ? (
              <button type="button" className={`hover:underline ${FOCUS_RING}`} style={linkStyle} onClick={() => onOpenMoe(id)}>
                {id}
              </button>
            ) : (
              <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{id}</span>
            )}
          </li>
        ))}
      </ul>
    );
  };

  /**
   * Funciones enlazadas al requisito y componentes hoja que lo realizan (2.0, D-434). Un enlace a una
   * función padre se traza hasta todas sus hojas (p. ej. «comprimir aire» → rotor y estator).
   */
  const functionsCell = (row: TraceRow) => {
    const trace = archTraces.get(row.id);
    if (!trace) return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    // Un enlace a una función vigente con hijas vigentes; no se deduce de `leaf_function_ids`, que
    // puede llegar recortado (BE-CR-01).
    const viaParent = trace.function_ids.some((fid) => parentFunctionIds.has(fid));
    const nComponents = trace.n_component_ids;
    const componentsShown =
      trace.truncada && nComponents !== undefined && nComponents > trace.component_ids.length
        ? ` (${t("systems.arch.trace.shown", { shown: trace.component_ids.length, total: nComponents })})`
        : "";
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {trace.function_ids.map((fid) => (
            <li key={fid}>
              {onOpenFunction && functionNames.has(fid) ? (
                <button
                  type="button"
                  className={`hover:underline ${FOCUS_RING}`}
                  style={linkStyle}
                  aria-label={t("systems.arch.trace.openFunction", { id: fid })}
                  title={t("systems.arch.trace.openFunction", { id: fid })}
                  onClick={() => onOpenFunction(fid)}
                >
                  {fid} · {functionNames.get(fid)}
                </button>
              ) : (
                <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>
                  {functionNames.has(fid) ? `${fid} · ${functionNames.get(fid)}` : fid}
                </span>
              )}
            </li>
          ))}
        </ul>
        {viaParent ? <span style={homeStyle}>{t("systems.arch.trace.linkedToParent")}</span> : null}
        <div style={{ fontSize: 12, lineHeight: 1.4 }}>
          <span style={{ color: "var(--ink-muted)" }}>{t("systems.arch.trace.components")}: </span>
          {trace.component_ids.length > 0 ? (
            <span style={{ color: "var(--ink-primary)" }}>
              {trace.component_ids.map((cid) => nodeName(cid)).join(", ")}
              {componentsShown}
            </span>
          ) : (
            <span style={{ color: "var(--ink-dim)" }}>{t("systems.arch.trace.none")}</span>
          )}
        </div>
      </div>
    );
  };

  /** Tipo, prioridad, estabilidad y responsable declarados (1.1); lo que falta no se enseña. */
  const metaLine = (row: TraceRow): string | null => {
    const req = reqById.get(row.id);
    if (!req) return null;
    const parts: [string, string | null][] = [
      [
        "systems.req.cols.type",
        req.tipo ? (TIPOS.has(req.tipo) ? t(`systems.form.fields.types.${req.tipo}`) : req.tipo) : null,
      ],
      ["systems.req.cols.priority", prioridadText(req.prioridad, t)],
      [
        "systems.req.cols.stability",
        req.estabilidad
          ? ESTABILIDADES.has(req.estabilidad)
            ? t(`systems.stability.${req.estabilidad}`)
            : req.estabilidad
          : null,
      ],
      ["systems.req.cols.owner", req.owner || null],
    ];
    const text = parts.flatMap(([key, value]) => (value ? [`${t(key)}: ${value}`] : [])).join(" · ");
    return text || null;
  };

  const childrenCell = (row: TraceRow) => {
    if (row.childIds.length === 0) return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    if (row.childIds.length === 1) return relatedLink(row.id, row.childIds[0]);
    return (
      <Popover open={openPopover === row.id} onOpenChange={(open) => setOpenPopover(open ? row.id : null)}>
        <PopoverTrigger className={FOCUS_RING} style={linkStyle}>
          {t("systems.req.nChildren", { n: row.childIds.length })}
        </PopoverTrigger>
        <PopoverContent align="start" style={{ background: "var(--surface-2)", border: "1px solid var(--sys-line)" }}>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {row.childIds.map((cid) => (
              <li key={cid}>{relatedLink(row.id, cid)}</li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    );
  };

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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        {isRoot ? (
          <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.req.all", { n: trace.rows.length })}
          </span>
        ) : showAll ? (
          <FilterChip label={t("systems.req.all", { n: trace.rows.length })} />
        ) : (
          <>
            <FilterChip label={t("systems.req.filtered", { node: nodeName(currentNode), n: filteredRows.length })} />
            <SysButton variant="ghost" size="compact" onClick={() => setShowAllFor(currentNode)}>
              {t("systems.req.showAll", { n: trace.rows.length })}
            </SysButton>
          </>
        )}
        {back ? (
          <SysButton variant="ghost" size="compact" onClick={goBack}>
            {t("systems.req.backTo", { req: back.reqId, node: nodeName(back.nodeId) })}
          </SysButton>
        ) : null}
        {!isRoot ? (
          <SysButton variant="ghost" size="compact" style={{ marginLeft: "auto" }} onClick={() => onSelectNode(rootId)}>
            {t("systems.req.backToSystem")}
          </SysButton>
        ) : null}
      </div>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-muted)" }}>
        {t("systems.req.crossBranch")}
      </p>

      {rows.length === 0 ? (
        <SysCard>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{t("systems.req.emptyNode")}</p>
        </SysCard>
      ) : (
        <SysCard padding={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: is20 ? 1420 : is11 ? 1080 : 820, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t("systems.req.cols.id")}</th>
                <th style={th}>{t("systems.req.cols.requirement")}</th>
                {is11 ? (
                  <>
                    <th style={th}>{t("systems.req.cols.needs")}</th>
                    <th style={th}>{t("systems.req.cols.state")}</th>
                  </>
                ) : null}
                <th style={th}>{t("systems.req.cols.method")}</th>
                <th style={th}>{t("systems.req.cols.status")}</th>
                <th style={th}>{t("systems.req.cols.parent")}</th>
                <th style={th}>{t("systems.req.cols.children")}</th>
                {is20 ? <th style={th}>{t("systems.req.cols.moes")}</th> : null}
                {is20 ? <th style={th}>{t("systems.arch.trace.functions")}</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const lit = highlight?.on === true && highlight.reqId === row.id;
                const req = reqById.get(row.id) ?? null;
                const meta = is11 ? metaLine(row) : null;
                return (
                  <tr
                    key={row.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.id, el);
                      else rowRefs.current.delete(row.id);
                    }}
                    className={req?.estado === "retirado" ? "opacity-60" : undefined}
                    style={{
                      background: lit ? HIGHLIGHT_BG : "transparent",
                      transition: highlight?.reduced ? "none" : "background-color 400ms ease",
                    }}
                  >
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-primary)", whiteSpace: "nowrap" }}>{row.id}</td>
                    <td style={{ ...td, color: "var(--ink-primary)" }}>
                      {row.texto}
                      {meta ? (
                        <div style={{ marginTop: 4, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{meta}</div>
                      ) : null}
                    </td>
                    {is11 ? (
                      <>
                        <td style={td}>{needsCell(row)}</td>
                        <td style={td}>
                          {req ? (
                            <EstadoChip estado={req.estado} />
                          ) : (
                            <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>
                          )}
                        </td>
                      </>
                    ) : null}
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-muted)" }}>
                      {row.metodo ?? t("systems.common.none")}
                    </td>
                    <td style={td}>{statusCell(row)}</td>
                    <td style={td}>
                      {row.parentId ? (
                        relatedLink(row.id, row.parentId)
                      ) : (
                        <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>
                      )}
                    </td>
                    <td style={td}>{childrenCell(row)}</td>
                    {is20 ? <td style={td}>{moesCell(row)}</td> : null}
                    {is20 ? <td style={{ ...td, minWidth: 220 }}>{functionsCell(row)}</td> : null}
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
