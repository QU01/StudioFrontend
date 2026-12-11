"use client";

// Catálogo de interfaces de una baseline 2.0 (fase 22, SYS-54, D-455, D-457, D-458).
//
// - Una fila por interfaz de la spec, en orden de declaración: id, nombre, tipo de flujo y los extremos
//   reales (componente · puerto) aunque el diagrama interno dibuje la línea al borde de un conjunto
//   plegado (D-457). Interfaces, extremos y flujos salen de la spec, así que se listan siempre.
// - Residual de la última iteración cerrada (D-455): la variable con el mayor residual relativo a su
//   tolerancia, su valor y el chip «dentro / fuera de tolerancia» que dicta `row.status` (el componente
//   no vuelve a comparar con 1,0). Desplegar la fila enseña las demás variables.
// - Cuatro estados de la iteración, decididos sólo por las props y en este orden:
//   error (`iterationError`) → «no se pudo leer» con «Reintentar» y ninguna cifra;
//   cargando (`loadingIteration`) → la tabla con `aria-busy` y «Cargando…» en cada residual;
//   lista (`closedIteration`) → residuales; pendiente → «Pendiente de primera iteración» (D-458).
//   Un fallo de lectura nunca se pinta como pendiente, y nunca se inventa un residual 0.
// - Una interfaz sin residual utilizable en una iteración cerrada lleva el chip «sin dato».
// - Todo texto de la spec y del servidor se pinta como texto de React (T-22-27).

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, ChevronRight, Circle, CircleAlert, CircleCheck, Clock } from "lucide-react";
import { useLocale, useT, type Translate } from "@/lib/i18n";
import { catalogInterfaceResiduals, formatNumber, residualTone, type CatalogInterfaceRow } from "@/lib/systemsModel";
import type { IterationSummary, ResidualRow, SystemSpecJson, TipoFlujo } from "@/lib/systemsTypes";
import { FilterChip, FOCUS_RING, StatusChip, SysButton, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";

export type IterationReadError = "gone" | "unreadable" | "offline";

export interface InterfaceCatalogProps {
  spec: SystemSpecJson;
  /** Última iteración cerrada con TODOS sus residuales; `null` si no hay o no está lista. */
  closedIteration: IterationSummary | null;
  loadingIteration: boolean;
  iterationError: IterationReadError | null;
  onRetryIteration: () => void;
  selectedInterfaceId: string | null;
  onSelectInterface: (id: string | null) => void;
}

type IterationState = "error" | "loading" | "ready" | "pending";

const th: CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  fontSize: 12,
  fontWeight: 600,
  color: "var(--ink-muted)",
  borderBottom: "1px solid var(--sys-line, #2A3442)",
  whiteSpace: "nowrap",
};
const td: CSSProperties = {
  padding: "8px 10px",
  fontSize: 13,
  verticalAlign: "top",
  borderBottom: "1px solid var(--sys-divider, #1F2834)",
};
const num: CSSProperties = { ...td, fontFamily: MONO, textAlign: "right", whiteSpace: "nowrap" };

function FlowBadge({ t, flujo }: { t: Translate; flujo: TipoFlujo | null }) {
  if (!flujo) return <span style={{ color: "var(--ink-muted)" }}>{t("systems.common.none")}</span>;
  return (
    <span
      style={{
        fontSize: 11,
        lineHeight: "16px",
        padding: "0 6px",
        borderRadius: 4,
        color: TONES.neutral.text,
        background: TONES.neutral.chipBg,
        whiteSpace: "nowrap",
      }}
    >
      {t(`systems.interfaces.flows.${flujo}`)}
    </span>
  );
}

/** Chip de una variable secundaria según el estado que trae el servidor (sin dato si no es finita). */
function VariableChip({ t, r }: { t: Translate; r: ResidualRow }) {
  const finite = typeof r.residual === "number" && Number.isFinite(r.residual);
  if (!finite || r.estado === "sin_dato") {
    return <StatusChip tone="neutral" icon={Circle} label={t("systems.interfaces.noData")} />;
  }
  return r.estado === "fuera_de_tol" ? (
    <StatusChip tone="warning" icon={CircleAlert} label={t("systems.interfaces.outOfTolerance")} />
  ) : (
    <StatusChip tone="success" icon={CircleCheck} label={t("systems.interfaces.withinTolerance")} />
  );
}

export function InterfaceCatalog({
  spec,
  closedIteration,
  loadingIteration,
  iterationError,
  onRetryIteration,
  selectedInterfaceId,
  onSelectInterface,
}: InterfaceCatalogProps) {
  const t = useT();
  const { locale } = useLocale();
  const [flowFilter, setFlowFilter] = useState<TipoFlujo | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>());
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  // El estado de la iteración sale de las props y de nada más (D-458).
  const state: IterationState =
    iterationError !== null ? "error" : loadingIteration ? "loading" : closedIteration !== null ? "ready" : "pending";

  const rows = useMemo(
    () => catalogInterfaceResiduals(spec, closedIteration?.residuales ?? null),
    [spec, closedIteration],
  );

  const nodeName = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of spec.product_tree ?? []) if (n && typeof n.id === "string" && !m.has(n.id)) m.set(n.id, n.nombre || n.id);
    return m;
  }, [spec]);
  const portName = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of spec.ports ?? []) {
      if (p && typeof p.id === "string" && !m.has(p.id)) m.set(p.id, typeof p.nombre === "string" && p.nombre ? p.nombre : p.id);
    }
    return m;
  }, [spec]);

  const flowsPresent = useMemo(() => {
    const seen: TipoFlujo[] = [];
    for (const r of rows) if (r.flujo && !seen.includes(r.flujo)) seen.push(r.flujo);
    return seen;
  }, [rows]);
  const activeFilter = flowFilter !== null && flowsPresent.includes(flowFilter) ? flowFilter : null;
  const visibleRows = activeFilter === null ? rows : rows.filter((r) => r.flujo === activeFilter);

  // Una interfaz elegida en el diagrama se trae a la vista en la tabla.
  useEffect(() => {
    if (selectedInterfaceId === null) return;
    rowRefs.current.get(selectedInterfaceId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedInterfaceId]);

  const endText = (node: string, port: string | null) =>
    t("systems.interfaces.realEnd", {
      node: nodeName.get(node) ?? node,
      port: port === null ? t("systems.interfaces.noPort") : (portName.get(port) ?? port),
    });

  const toggleRow = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const residualCell = (row: CatalogInterfaceRow) => {
    if (state === "error") return <span style={{ color: "var(--ink-muted)" }}>{t("systems.common.none")}</span>;
    if (state === "loading") return <span style={{ color: "var(--ink-muted)" }}>{t("systems.common.loading")}</span>;
    if (row.status === "pending_first_iteration") {
      return <StatusChip tone="neutral" icon={Clock} label={t("systems.interfaces.pendingFirstIteration")} />;
    }
    if (row.status === "no_data" || row.highlight === null) {
      return <StatusChip tone="neutral" icon={Circle} label={t("systems.interfaces.noData")} />;
    }
    const h = row.highlight;
    const out = row.status === "out_of_tolerance";
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 12 }} title={h.clave}>
          {h.variable}
        </span>
        <span style={{ fontFamily: MONO, fontWeight: 600, color: TONES[out ? "warning" : "success"].text }}>
          {t("systems.interfaces.residual", {
            value: `${formatNumber(h.residual, locale, 3)} ${t("systems.camp.xTol")}`,
          })}
        </span>
        <StatusChip
          tone={out ? "warning" : "success"}
          icon={out ? CircleAlert : CircleCheck}
          label={t(out ? "systems.interfaces.outOfTolerance" : "systems.interfaces.withinTolerance")}
        />
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink-primary)" }}>
          {t("systems.interfaces.catalogTitle")}
        </h3>
        {flowsPresent.length > 1 ? (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginLeft: "auto" }}>
            {activeFilter !== null ? (
              <FilterChip
                label={t("systems.camp.filtered", { if: t(`systems.interfaces.flows.${activeFilter}`) })}
                onClear={() => setFlowFilter(null)}
                clearLabel={t("systems.camp.clearFilter")}
              />
            ) : (
              flowsPresent.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={false}
                  onClick={() => setFlowFilter(f)}
                  className={FOCUS_RING}
                  style={{
                    height: 24,
                    padding: "0 8px",
                    borderRadius: 9999,
                    border: "1px solid var(--sys-control-border, #2C3746)",
                    background: "var(--surface-3)",
                    color: "var(--ink-primary)",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {t(`systems.interfaces.flows.${f}`)}
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>

      {state === "error" && iterationError !== null ? (
        <div
          role="alert"
          title={iterationError}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "10px 12px",
            borderRadius: 12,
            background: TONES.warning.emphasis?.bg,
            border: `1px solid ${TONES.warning.emphasis?.border ?? TONES.warning.text}`,
            color: TONES.warning.emphasis?.text ?? TONES.warning.text,
            fontSize: 13,
          }}
        >
          <CircleAlert size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0 }}>{t("systems.interfaces.iterationReadError")}</span>
          <SysButton variant="secondary" size="compact" className={FOCUS_RING} onClick={onRetryIteration}>
            {t("systems.interfaces.iterationRetry")}
          </SysButton>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <div
          style={{
            padding: 20,
            borderRadius: 12,
            border: "1px dashed var(--sys-line, #2A3442)",
            color: "var(--ink-muted)",
            fontSize: 14,
          }}
        >
          {t("systems.interfaces.noInterfaces")}
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table
            aria-busy={state === "loading" ? "true" : undefined}
            style={{ width: "100%", borderCollapse: "collapse", color: "var(--ink-primary)" }}
          >
            <thead>
              <tr>
                <th style={{ ...th, width: 32 }} aria-hidden="true" />
                <th style={th}>{t("systems.interfaces.cols.interface")}</th>
                <th style={th}>{t("systems.interfaces.cols.from")}</th>
                <th style={th}>{t("systems.interfaces.cols.to")}</th>
                <th style={th}>{t("systems.interfaces.cols.flow")}</th>
                <th style={th}>{t("systems.interfaces.cols.residual")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const selected = row.id === selectedInterfaceId;
                const canExpand = state === "ready" && row.others.length > 0;
                const isOpen = canExpand && expanded.has(row.id);
                const toggleLabel = isOpen
                  ? t("systems.interfaces.hideOthers")
                  : t("systems.interfaces.showOthers", { n: row.others.length });
                return (
                  <Fragment key={row.id}>
                    <tr
                      ref={(el) => {
                        if (el) rowRefs.current.set(row.id, el);
                        else rowRefs.current.delete(row.id);
                      }}
                      onClick={() => onSelectInterface(selected ? null : row.id)}
                      style={{
                        cursor: "pointer",
                        background: selected ? "rgba(58,160,255,0.12)" : undefined,
                        boxShadow: selected ? "inset 3px 0 0 #3AA0FF" : undefined,
                      }}
                    >
                      <td style={td}>
                        {canExpand ? (
                          <button
                            type="button"
                            className={FOCUS_RING}
                            aria-expanded={isOpen}
                            aria-label={toggleLabel}
                            title={toggleLabel}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRow(row.id);
                            }}
                            style={{
                              width: 22,
                              height: 22,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              borderRadius: 6,
                              border: "1px solid var(--sys-control-border, #2C3746)",
                              background: "var(--surface-3)",
                              color: "var(--ink-primary)",
                              cursor: "pointer",
                              padding: 0,
                            }}
                          >
                            {isOpen ? (
                              <ChevronDown size={14} aria-hidden="true" />
                            ) : (
                              <ChevronRight size={14} aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                      </td>
                      <td style={td}>
                        <button
                          type="button"
                          className={FOCUS_RING}
                          aria-pressed={selected}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectInterface(selected ? null : row.id);
                          }}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-start",
                            gap: 2,
                            padding: 0,
                            border: "none",
                            background: "transparent",
                            color: "inherit",
                            textAlign: "left",
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{row.id}</span>
                          <span style={{ fontWeight: 600 }}>{row.nombre}</span>
                        </button>
                      </td>
                      <td style={td} title={`${row.from_node}${row.from_port ? ` · ${row.from_port}` : ""}`}>
                        {endText(row.from_node, row.from_port)}
                      </td>
                      <td style={td} title={`${row.to_node}${row.to_port ? ` · ${row.to_port}` : ""}`}>
                        {endText(row.to_node, row.to_port)}
                      </td>
                      <td style={td}>
                        <FlowBadge t={t} flujo={row.flujo} />
                      </td>
                      <td style={td}>{residualCell(row)}</td>
                    </tr>
                    {isOpen ? (
                      <tr>
                        <td style={{ ...td, paddingTop: 0 }} />
                        <td colSpan={5} style={{ ...td, paddingTop: 0 }}>
                          <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <thead>
                              <tr>
                                <th style={th}>{t("systems.interfaces.cols.variable")}</th>
                                <th style={th}>{t("systems.n2.cols.unit")}</th>
                                <th style={{ ...th, textAlign: "right" }}>{t("systems.n2.cols.tolerance")}</th>
                                <th style={{ ...th, textAlign: "right" }}>{t("systems.camp.cols.source")}</th>
                                <th style={{ ...th, textAlign: "right" }}>{t("systems.camp.cols.destination")}</th>
                                <th style={{ ...th, textAlign: "right" }}>{t("systems.camp.cols.residual")}</th>
                                <th style={th}>{t("systems.interfaces.cols.status")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {row.others.map((r) => (
                                <tr key={r.clave || r.variable}>
                                  <td style={{ ...td, fontFamily: MONO, fontSize: 12 }} title={r.clave}>
                                    {r.variable}
                                  </td>
                                  <td style={{ ...td, fontFamily: MONO, fontSize: 12 }}>
                                    {r.unidad ?? t("systems.common.none")}
                                  </td>
                                  <td style={num}>{formatNumber(r.tol, locale)}</td>
                                  <td style={num}>{formatNumber(r.valor_from, locale)}</td>
                                  <td style={num} title={r.fuente_to ?? undefined}>
                                    {formatNumber(r.valor_to, locale)}
                                  </td>
                                  <td style={{ ...num, color: TONES[residualTone(r.residual)].text }}>
                                    {r.residual === null || !Number.isFinite(r.residual)
                                      ? t("systems.common.none")
                                      : `${formatNumber(r.residual, locale, 3)} ${t("systems.camp.xTol")}`}
                                  </td>
                                  <td style={td}>
                                    <VariableChip t={t} r={r} />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
