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

import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from "react";
import { Circle, CircleCheck, CircleMinus, CircleX, ShieldCheck } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  homeNode,
  isWaivedRequirement,
  requirementTrace,
  rowsForNode,
  vcrmResultKind,
  type TraceRow,
} from "@/lib/systemsModel";
import type { SystemSpecJson, Verdict } from "@/lib/systemsTypes";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterChip, FOCUS_RING, StatusChip, SysButton, SysCard } from "./ui";

const MONO = "var(--quasar-font-mono)";
const HIGHLIGHT_BG = "rgba(58,160,255,0.16)";
const HIGHLIGHT_MS = 2000;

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
}: {
  spec: SystemSpecJson;
  /** Veredicto con la campaña evaluada; `null` si carga o falló. */
  verdict: Verdict | null;
  verdictLoading: boolean;
  selectedNodeId: string | null;
  rootId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  focusRequest: { reqId: string; nonce: number } | null;
}) {
  const t = useT();
  const trace = useMemo(() => requirementTrace(spec, verdict?.vcrm?.filas ?? null), [spec, verdict]);
  const nodeNames = useMemo(
    () => new Map((spec.product_tree ?? []).map((n) => [n.id, n.nombre || n.id])),
    [spec],
  );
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
    if (verdictLoading) return <Skeleton style={{ height: 20, width: 96 }} />;
    if (!verdict) return <span style={{ color: "var(--ink-dim)" }}>{t("systems.common.none")}</span>;
    if (isWaivedRequirement(row.id, verdict.gates ?? [])) {
      return <StatusChip tone="neutral" icon={ShieldCheck} label={t("systems.vcrm.waived")} />;
    }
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
          <table style={{ width: "100%", minWidth: 820, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>{t("systems.req.cols.id")}</th>
                <th style={th}>{t("systems.req.cols.requirement")}</th>
                <th style={th}>{t("systems.req.cols.method")}</th>
                <th style={th}>{t("systems.req.cols.status")}</th>
                <th style={th}>{t("systems.req.cols.parent")}</th>
                <th style={th}>{t("systems.req.cols.children")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const lit = highlight?.on === true && highlight.reqId === row.id;
                return (
                  <tr
                    key={row.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.id, el);
                      else rowRefs.current.delete(row.id);
                    }}
                    style={{
                      background: lit ? HIGHLIGHT_BG : "transparent",
                      transition: highlight?.reduced ? "none" : "background-color 400ms ease",
                    }}
                  >
                    <td style={{ ...td, fontFamily: MONO, color: "var(--ink-primary)", whiteSpace: "nowrap" }}>{row.id}</td>
                    <td style={{ ...td, color: "var(--ink-primary)" }}>{row.texto}</td>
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
