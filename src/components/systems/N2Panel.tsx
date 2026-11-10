"use client";

// Pestaña Interfaces (N2) del espacio de trabajo (fase 17, UI-SPEC §S6, D-338, SYS-27).
//
// - Matriz completa de componentes × componentes desde el sistema publicado (`GET /n2`): filas =
//   emisor, columnas = receptor. Nunca se oculta ninguna celda.
// - Componentes resaltados = el nodo seleccionado y sus descendientes que estén en `n2.nodos`; con
//   la raíz no se resalta nada. Se tiñen su fila y su columna (§Color 4).
// - Celda con interfaz = `<button>` con `aria-label` completo; las vacías no son enfocables, así que
//   el tabulado recorre por filas sólo las celdas con interfaz.
// - Panel de detalle: dirección, descripción (el esquema 1.0 no tiene «tipo» de interfaz) y
//   variables con unidad y tolerancia leídas de `spec.interfaces`. Esc o cerrar lo ocultan y
//   devuelven el foco a la celda.
// - Textos del servidor como nodos de texto de React (T-17-20).

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { getSystemN2 } from "@/lib/systems";
import { descendants, formatNumber } from "@/lib/systemsModel";
import type { InterfaceJson, N2Cell, N2Response, SystemSpecJson } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterChip, FOCUS_RING, SysButton, SysCard } from "./ui";

const MONO = "var(--quasar-font-mono)";
const CELL_MIN_W = 96;
const CELL_MIN_H = 64;
const GAP = 8;

// Resaltado N2 (§Color 4).
const HL_LINE = { background: "rgba(58,160,255,0.12)", border: "1px solid rgba(58,160,255,0.35)" };
const HL_DIAGONAL = { background: "rgba(58,160,255,0.22)", border: "1px solid #3AA0FF" };
const HL_OPEN = { background: "rgba(58,160,255,0.30)", border: "1px solid #5CB4FF" };
const DETAIL_BORDER = "rgba(58,160,255,0.45)";

type N2Load = { status: "loading" } | { status: "error" } | { status: "ready"; n2: N2Response };
type OpenCell = { from: string; to: string };

const cellKey = (from: string, to: string) => `${from}\u0000${to}`;

export function N2Panel({
  name,
  version,
  spec,
  selectedNodeId,
  rootId,
  hasCampaigns,
  onViewResiduals,
  onBackToSystem,
}: {
  name: string;
  version: string;
  spec: SystemSpecJson;
  selectedNodeId: string | null;
  rootId: string | null;
  hasCampaigns: boolean;
  /** Abre Campañas con la última iteración cerrada filtrada a esa interfaz (17-07). */
  onViewResiduals?: (ifId: string) => void;
  onBackToSystem: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [load, setLoad] = useState<N2Load>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState<OpenCell | null>(null);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const detailTitleId = useId();

  // N2 de la versión publicada. El «loading» lo pone «Reintentar», no el efecto.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: N2Load;
      try {
        const n2 = await getSystemN2(name, version);
        next = n2 ? { status: "ready", n2 } : { status: "error" };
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

  const nodeName = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of spec.product_tree ?? []) m.set(n.id, n.nombre || n.id);
    return (id: string) => m.get(id) ?? id;
  }, [spec]);

  const interfacesById = useMemo(() => {
    const m = new Map<string, InterfaceJson>();
    for (const i of spec.interfaces ?? []) m.set(i.id, i);
    return m;
  }, [spec]);

  const n2 = load.status === "ready" ? load.n2 : null;

  const cells = useMemo(() => {
    const m = new Map<string, N2Cell>();
    for (const c of n2?.celdas ?? []) {
      if (c.interfaces.length > 0) m.set(cellKey(c.from, c.to), c);
    }
    return m;
  }, [n2]);

  const totalInterfaces = useMemo(() => {
    const ids = new Set<string>();
    for (const c of cells.values()) for (const id of c.interfaces) ids.add(id);
    return ids.size;
  }, [cells]);

  // Componentes resaltados: el seleccionado y sus descendientes presentes en la matriz.
  const isRoot = selectedNodeId === null || selectedNodeId === rootId;
  const highlighted = useMemo(() => {
    const out = new Set<string>();
    if (!n2 || isRoot || selectedNodeId === null) return out;
    const scope = descendants(spec, selectedNodeId);
    scope.add(selectedNodeId);
    for (const id of n2.nodos) if (scope.has(id)) out.add(id);
    return out;
  }, [n2, spec, selectedNodeId, isRoot]);

  const highlightedCount = useMemo(() => {
    const ids = new Set<string>();
    for (const c of cells.values()) {
      if (highlighted.has(c.from) || highlighted.has(c.to)) for (const id of c.interfaces) ids.add(id);
    }
    return ids.size;
  }, [cells, highlighted]);

  const openCell = open ? (cells.get(cellKey(open.from, open.to)) ?? null) : null;

  // Al abrir el detalle, el foco va al botón de cerrar (el panel está tras la matriz en el DOM).
  const openKeyStr = open ? cellKey(open.from, open.to) : null;
  useEffect(() => {
    if (openKeyStr !== null) closeRef.current?.focus();
  }, [openKeyStr]);

  const closeDetail = () => {
    setOpen(null);
    returnFocusRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      closeDetail();
    }
  };

  // ── Cargando, error, vacío ─────────────────────────────────────────────────
  if (load.status === "loading") {
    return (
      <div
        aria-busy
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(4, ${CELL_MIN_W}px)`,
          gap: GAP,
        }}
      >
        {Array.from({ length: 16 }, (_, k) => (
          <Skeleton key={k} style={{ width: CELL_MIN_W, height: CELL_MIN_H, borderRadius: 8 }} />
        ))}
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <SysCard>
        <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
          {t("systems.n2.loadFailed")}
        </p>
        <SysButton variant="secondary" onClick={retry}>
          {t("systems.common.retry")}
        </SysButton>
      </SysCard>
    );
  }

  const nodos = load.n2.nodos;
  if (cells.size === 0 || nodos.length === 0) {
    return (
      <SysCard>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>{t("systems.n2.empty")}</p>
      </SysCard>
    );
  }

  const n = nodos.length;
  const selectedName = selectedNodeId ? nodeName(selectedNodeId) : "";

  const cellStyle = (row: string, col: string, isOpen: boolean): CSSProperties => {
    const base: CSSProperties = {
      minWidth: CELL_MIN_W,
      minHeight: CELL_MIN_H,
      borderRadius: 8,
      padding: 8,
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-start",
      justifyContent: "center",
      gap: 2,
      textAlign: "left",
      background: "transparent",
      border: "1px solid var(--sys-divider)",
    };
    if (isOpen) return { ...base, ...HL_OPEN };
    if (row === col && highlighted.has(row)) return { ...base, ...HL_DIAGONAL };
    if (highlighted.has(row) || highlighted.has(col)) return { ...base, ...HL_LINE };
    return base;
  };

  return (
    <div onKeyDown={onKeyDown} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        {!isRoot ? (
          <FilterChip label={t("systems.n2.highlight", { node: selectedName, n: highlightedCount })} />
        ) : null}
        <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
          {t("systems.n2.hint", { n: totalInterfaces })}
        </span>
        {!isRoot ? (
          <SysButton variant="ghost" size="compact" onClick={onBackToSystem} style={{ marginLeft: "auto" }}>
            {t("systems.req.backToSystem")}
          </SysButton>
        ) : null}
      </div>

      <div style={{ display: "flex", alignItems: "flex-start", gap: 16, minWidth: 0 }}>
        <SysCard padding={16} style={{ flex: 1, minWidth: 0, overflow: "auto" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${n}, minmax(${CELL_MIN_W}px, 1fr))`,
              gap: GAP,
              minWidth: n * CELL_MIN_W + (n - 1) * GAP,
            }}
          >
            {nodos.map((row) =>
              nodos.map((col) => {
                if (row === col) {
                  const label = nodeName(row);
                  return (
                    <div
                      key={cellKey(row, col)}
                      title={label}
                      style={{
                        ...cellStyle(row, col, false),
                        ...(highlighted.has(row) ? {} : { background: "var(--surface-3)", border: "1px solid var(--surface-3)" }),
                        fontSize: 12,
                        fontWeight: 600,
                        lineHeight: 1.4,
                        color: "var(--ink-primary)",
                        overflow: "hidden",
                      }}
                    >
                      <span style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {label}
                      </span>
                    </div>
                  );
                }
                const cell = cells.get(cellKey(row, col));
                if (!cell) return <div key={cellKey(row, col)} aria-hidden style={cellStyle(row, col, false)} />;
                const isOpen = open?.from === row && open?.to === col;
                const ids = cell.interfaces;
                const fromName = nodeName(row);
                const toName = nodeName(col);
                return (
                  <button
                    key={cellKey(row, col)}
                    type="button"
                    className={FOCUS_RING}
                    aria-label={t("systems.n2.cellLabel", { if: ids.join(", "), from: fromName, to: toName })}
                    aria-expanded={isOpen}
                    onClick={(e) => {
                      returnFocusRef.current = e.currentTarget;
                      setOpen({ from: row, to: col });
                    }}
                    style={{
                      ...cellStyle(row, col, isOpen),
                      ...(isOpen || highlighted.has(row) || highlighted.has(col)
                        ? {}
                        : { background: "var(--surface-2)", border: "1px solid var(--sys-line)" }),
                      cursor: "pointer",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4 }}>{ids[0]}</span>
                    {ids.length > 1 ? (
                      <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                        {t("systems.n2.more", { n: ids.length - 1 })}
                      </span>
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>
        </SysCard>

        {open && openCell ? (
          <aside
            aria-labelledby={detailTitleId}
            style={{ width: 340, minWidth: 300, maxWidth: 380, flexShrink: 0 }}
          >
            <SysCard borderColor={DETAIL_BORDER}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 16 }}>
                <h3
                  id={detailTitleId}
                  style={{
                    margin: 0,
                    flex: 1,
                    minWidth: 0,
                    fontSize: 16,
                    fontWeight: 600,
                    lineHeight: 1.4,
                    color: "var(--ink-primary)",
                    overflowWrap: "anywhere",
                  }}
                >
                  {t("systems.n2.detailTitle", {
                    if: openCell.interfaces.join(", "),
                    from: nodeName(openCell.from),
                    to: nodeName(openCell.to),
                  })}
                </h3>
                <button
                  ref={closeRef}
                  type="button"
                  aria-label={t("systems.n2.close")}
                  title={t("systems.n2.close")}
                  onClick={closeDetail}
                  className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                  style={{
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    borderRadius: 12,
                    background: "transparent",
                    border: "1px solid var(--sys-control-border)",
                    color: "var(--ink-primary)",
                    cursor: "pointer",
                  }}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden />
                </button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                {openCell.interfaces.map((ifId) => (
                  <InterfaceDetail
                    key={ifId}
                    ifId={ifId}
                    iface={interfacesById.get(ifId) ?? null}
                    fallbackFrom={openCell.from}
                    fallbackTo={openCell.to}
                    showHeading={openCell.interfaces.length > 1}
                    nodeName={nodeName}
                    locale={locale}
                    onViewResiduals={hasCampaigns ? onViewResiduals : undefined}
                  />
                ))}
                {!hasCampaigns ? (
                  <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
                    {t("systems.n2.noCampaign")}
                  </p>
                ) : null}
              </div>
            </SysCard>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function InterfaceDetail({
  ifId,
  iface,
  fallbackFrom,
  fallbackTo,
  showHeading,
  nodeName,
  locale,
  onViewResiduals,
}: {
  ifId: string;
  iface: InterfaceJson | null;
  fallbackFrom: string;
  fallbackTo: string;
  showHeading: boolean;
  nodeName: (id: string) => string;
  locale: "es" | "en";
  onViewResiduals?: (ifId: string) => void;
}) {
  const t = useT();
  const none = t("systems.common.none");
  const from = nodeName(iface?.from_node ?? fallbackFrom);
  const to = nodeName(iface?.to_node ?? fallbackTo);
  const descripcion = iface?.descripcion?.trim() ? iface.descripcion : none;
  const variables = iface?.variables ?? [];
  const dt: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
  const dd: CSSProperties = { margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)", overflowWrap: "anywhere" };
  const th: CSSProperties = {
    textAlign: "left",
    padding: "6px 8px 6px 0",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.4,
    color: "var(--ink-muted)",
    borderBottom: "1px solid var(--sys-line)",
  };
  const td: CSSProperties = {
    padding: "6px 8px 6px 0",
    fontFamily: MONO,
    fontSize: 12,
    lineHeight: 1.4,
    color: "var(--ink-primary)",
    borderBottom: "1px solid var(--sys-divider)",
    overflowWrap: "anywhere",
  };

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {showHeading ? (
        <h4 style={{ margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: "var(--ink-primary)" }}>
          <span style={{ fontFamily: MONO, fontSize: 12 }}>{ifId}</span>
          {iface?.nombre ? <span style={{ fontWeight: 400, color: "var(--ink-muted)" }}> · {iface.nombre}</span> : null}
        </h4>
      ) : null}
      <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 12, rowGap: 8 }}>
        <dt style={dt}>{t("systems.n2.direction")}</dt>
        <dd style={dd}>{t("systems.n2.emits", { emitter: from, receiver: to })}</dd>
        <dt style={dt}>{t("systems.n2.description")}</dt>
        <dd style={dd}>{descripcion}</dd>
      </dl>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={th}>{t("systems.n2.cols.variable")}</th>
            <th style={th}>{t("systems.n2.cols.unit")}</th>
            <th style={th}>{t("systems.n2.cols.tolerance")}</th>
          </tr>
        </thead>
        <tbody>
          {variables.length === 0 ? (
            <tr>
              <td style={td} colSpan={3}>
                {none}
              </td>
            </tr>
          ) : (
            variables.map((v, i) => (
              <tr key={`${v.nombre}-${i}`}>
                <td style={td}>{v.nombre}</td>
                <td style={td}>{v.unit || none}</td>
                <td style={td}>{formatNumber(v.tol, locale, 6)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {onViewResiduals ? (
        <button
          type="button"
          onClick={() => onViewResiduals(ifId)}
          className={`hover:underline ${FOCUS_RING}`}
          style={{
            alignSelf: "flex-start",
            padding: 0,
            background: "transparent",
            border: "none",
            color: "var(--sys-link)",
            fontSize: 14,
            lineHeight: 1.5,
            textAlign: "left",
            cursor: "pointer",
          }}
        >
          {t("systems.n2.residuals", { if: ifId })}
        </button>
      ) : null}
    </section>
  );
}
