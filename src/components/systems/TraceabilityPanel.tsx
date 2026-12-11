"use client";

// Pestaña «Trazabilidad» (Pantalla 6) del espacio de trabajo (fase 24, SYS-60, D-482, D-484, D-485).
// Sólo en baselines 2.0 y de sólo lectura: editar relaciones desde la matriz es la autoría de 24-15.
//
// - Carga `GET /api/systems/{name}/{version}/trace` con la máquina de estados de «Comportamiento»
//   (cargando, error y «Reintentar»), más un estado «ilegible» que decide `unreadableTraceView`: una
//   respuesta que no se puede leer entera nunca se pinta como traza parcial (T-24-54). En 1.0/1.1 el
//   servidor devuelve `traza: null` y su `mensaje`.
// - D-482: el grafo y la matriz enseñan las relaciones implícitas (de los campos de enlace) y las
//   explícitas juntas, una arista por terna con su origen (implícita, explícita o ambas) y su procedencia
//   en la tira de detalle.
// - D-484: una sola `TraceSelection` para el grafo y la matriz; los dos reciben el mismo resaltado de
//   `selectionHighlights` (siempre sobre la vista completa: las celdas apuntan a la lista entera de
//   relaciones) y sus clics construyen la selección con `selectionFromNode`, `selectionFromRelation` y
//   `selectionFromCell` (lo mismo otra vez la quita). Los chips de tipo filtran lo que se dibuja y hacen
//   de leyenda junto a los estilos de línea de los orígenes.
// - D-485, modo hilo: seleccionar un requisito (en el grafo, en una fila de la matriz o en el selector)
//   vuelve a pedir la traza con ese elemento y dibuja su hilo con `groupThreadBranches`; cada grupo se
//   abre por sí solo. Mientras se inspecciona algo dentro del hilo (una relación, una celda, otro nodo
//   que no es requisito) el hilo sigue a la vista; otro requisito lo cambia y quitar la selección (o
//   «Volver a la vista general») vuelve a la vista general. Un hilo recortado lo avisa.
// - 24-14 (D-486, D-488, D-497): «Impacto de este elemento» junto a la tira de detalle fija el elemento de la
//   vista de impacto (una selección de elemento, no de relación ni de celda); «O una entrada del modelo» elige
//   un parámetro de ciclo, una QoI de sistema o un hook, que el grafo no dibuja. «Abrir en el grafo» de una cadena
//   guarda su camino: el grafo pasa a enseñar los nodos del camino y sus vecinos de la vista ya cargada, con
//   los pasos numerados (`path` de TraceGraphCanvas). Quitar la selección quita el camino. Debajo, el estado
//   de los contratos de los hooks de la vista cargada.
// - 24-17 (D-493): al final, `InterchangeCard` con las descargas SysML v2 (.sysml y .kpar) y el informe de
//   cobertura de la exportación.
// - Todo texto del servidor o de la spec se pinta como texto de React, nunca como HTML (T-24-53).

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getSystemTrace } from "@/lib/systems";
import {
  RELATION_TYPES,
  groupThreadBranches,
  relationKey,
  ruleCopyKey,
  selectionFromCell,
  selectionFromNode,
  selectionFromRelation,
  selectionHighlights,
  traceKey,
  unreadableTraceView,
  type ImpactPathHighlight,
  type TraceSelection,
} from "@/lib/systemsModel";
import type {
  ImpactResult,
  RelationType,
  SystemSpecJson,
  TraceEndpoint,
  TraceNode,
  TraceProvenance,
  TraceRelation,
  TraceView,
  TraceViewResponse,
} from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { HookContractsStatus } from "./HookContractsStatus";
import { ImpactView } from "./ImpactView";
import { InterchangeCard } from "./InterchangeCard";
import { TRACE_GRAPH_MAX_NODES, TraceGraphCanvas, traceEndpointLabel, traceRelationSentence } from "./TraceGraphCanvas";
import { TraceMatrix } from "./TraceMatrix";
import { FOCUS_RING, SysButton, SysCard, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const H3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" };

export interface TraceabilityPanelProps {
  name: string;
  version: string;
  /** La spec de la versión: la traza viene del servidor; de aquí salen los parámetros de ciclo y las QoI del selector de impacto. */
  spec: SystemSpecJson;
}

type TraceLoad =
  | { status: "loading" }
  | { status: "error" }
  | { status: "unreadable"; path: string }
  | { status: "ready"; data: TraceViewResponse };

type ThreadLoad =
  | { key: string; status: "error" }
  | { key: string; status: "unreadable"; path: string }
  | { key: string; status: "ready"; data: TraceViewResponse };

/** Lee una respuesta de la traza con el lector de fallo cerrado. */
async function fetchTrace(
  name: string,
  version: string,
  element: TraceEndpoint | null,
): Promise<{ status: "error" } | { status: "unreadable"; path: string } | { status: "ready"; data: TraceViewResponse }> {
  try {
    const data = await getSystemTrace(
      name,
      version,
      // La sección viaja siempre: sin ella un id repetido en dos secciones es 422 `elemento_ambiguo`.
      element ? { elementId: element.id, section: element.seccion } : {},
    );
    if (!data) return { status: "error" };
    const why = unreadableTraceView(data);
    return why === null ? { status: "ready", data } : { status: "unreadable", path: why };
  } catch {
    return { status: "error" };
  }
}

// ── Piezas ───────────────────────────────────────────────────────────────────

function Notice({ tone = "warning", children }: { tone?: "warning" | "info"; children: ReactNode }) {
  const warn = tone === "warning";
  return (
    <div
      role="note"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 12px",
        borderRadius: 10,
        fontSize: 12,
        lineHeight: 1.45,
        color: warn ? (TONES.warning.emphasis?.text ?? TONES.warning.text) : TONES.info.text,
        background: warn ? TONES.warning.emphasis?.bg : TONES.info.chipBg,
        border: `1px solid ${warn ? (TONES.warning.emphasis?.border ?? TONES.warning.text) : "transparent"}`,
      }}
    >
      <CircleAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>{children}</div>
    </div>
  );
}

function OriginLegend() {
  const t = useT();
  const swatch = (style: CSSProperties) => <span aria-hidden="true" style={{ width: 22, height: 0, ...style }} />;
  const item = (s: ReactNode, text: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      {s}
      <span>{text}</span>
    </span>
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
      {item(swatch({ borderTop: "2px solid #90A4AE" }), t("systems.trace.origin.explicita"))}
      {item(swatch({ borderTop: "2px dashed #90A4AE" }), t("systems.trace.origin.implicita"))}
      {item(swatch({ borderTop: "4px double #90A4AE" }), t("systems.trace.origin.ambas"))}
      <span>{t("systems.trace.panel.legendArrow")}</span>
    </div>
  );
}

function provenanceText(t: ReturnType<typeof useT>, p: TraceProvenance): string {
  if (typeof p.campo === "string") return t("systems.trace.details.provField", { field: p.campo });
  if (typeof p.relacion === "string") return t("systems.trace.details.provRelation", { id: p.relacion });
  if (typeof p.hook === "string") {
    const sha = typeof p.allocation_sha256 === "string" ? p.allocation_sha256.slice(0, 12) : t("systems.common.none");
    return t("systems.trace.details.provHook", { hook: p.hook, sha });
  }
  return t("systems.trace.details.provOther");
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt style={{ color: "var(--ink-muted)" }}>{label}</dt>
      <dd style={{ margin: 0, minWidth: 0, wordBreak: "break-word" }}>{children}</dd>
    </>
  );
}

function SelectionDetails({
  view,
  selection,
  nodeByKey,
}: {
  view: TraceView;
  selection: TraceSelection | null;
  nodeByKey: Map<string, TraceNode>;
}) {
  const t = useT();
  const nameOf = (e: TraceEndpoint) => nodeByKey.get(traceKey(e.seccion, e.id))?.nombre ?? null;
  const dl: CSSProperties = { margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 12, rowGap: 4, fontSize: 13 };

  if (selection === null) return <p style={HINT}>{t("systems.trace.details.none")}</p>;

  if (selection.kind === "relacion") {
    const r = view.relaciones.find((x) => relationKey(x) === selection.key);
    if (!r) return <p style={HINT}>{t("systems.trace.details.missing")}</p>;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h3 style={H4}>{t("systems.trace.details.relationTitle")}</h3>
        <dl style={dl}>
          <DetailRow label={t("systems.trace.details.type")}>{t(`systems.trace.relationType.${r.tipo}`)}</DetailRow>
          <DetailRow label={t("systems.trace.details.direction")}>
            {t("systems.trace.details.directionValue", {
              from: traceEndpointLabel(t, r.source, nameOf(r.source)),
              to: traceEndpointLabel(t, r.target, nameOf(r.target)),
            })}
          </DetailRow>
          <DetailRow label={t("systems.trace.details.origin")}>{t(`systems.trace.origin.${r.origen}`)}</DetailRow>
          {r.id !== null ? (
            <DetailRow label={t("systems.trace.details.relationId")}>
              <span style={{ fontFamily: MONO }}>{r.id}</span>
            </DetailRow>
          ) : null}
          <DetailRow label={t("systems.trace.details.provenance")}>
            {r.procedencia.length === 0 ? (
              t("systems.common.none")
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {r.procedencia.map((p, i) => (
                  <li key={i}>{provenanceText(t, p)}</li>
                ))}
              </ul>
            )}
          </DetailRow>
          <DetailRow label={t("systems.trace.details.rationale")}>{r.rationale ? r.rationale : t("systems.common.none")}</DetailRow>
          {r.inusual ? (
            <DetailRow label={t("systems.trace.details.unusual")}>
              <span style={{ color: TONES.warning.text }}>{r.inusual}</span>
            </DetailRow>
          ) : null}
        </dl>
      </div>
    );
  }

  if (selection.kind === "elemento") {
    const n = nodeByKey.get(traceKey(selection.seccion, selection.id));
    const touching = view.relaciones.filter(
      (r) =>
        (r.source.seccion === selection.seccion && r.source.id === selection.id) ||
        (r.target.seccion === selection.seccion && r.target.id === selection.id),
    ).length;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h3 style={H4}>{t("systems.trace.details.elementTitle")}</h3>
        <dl style={dl}>
          <DetailRow label={t("systems.trace.details.element")}>{traceEndpointLabel(t, selection, n?.nombre ?? null)}</DetailRow>
          {n?.estado ? <DetailRow label={t("systems.trace.details.state")}>{n.estado}</DetailRow> : null}
          {n?.retirado ? <DetailRow label={t("systems.trace.details.state")}>{t("systems.trace.graph.retired")}</DetailRow> : null}
          <DetailRow label={t("systems.trace.details.relations")}>{String(touching)}</DetailRow>
        </dl>
      </div>
    );
  }

  const row = view.matriz.filas.find((f) => f.id === selection.requisito);
  const entries = row ? row.celdas[selection.columna] : [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={H4}>{t("systems.trace.details.cellTitle")}</h3>
      <dl style={dl}>
        <DetailRow label={t("systems.trace.matrix.requirement")}>
          <span style={{ fontFamily: MONO }}>{selection.requisito}</span>
        </DetailRow>
        <DetailRow label={t("systems.trace.details.column")}>{t(`systems.trace.matrix.columns.${selection.columna}`)}</DetailRow>
        <DetailRow label={t("systems.trace.details.elements")}>
          {entries.length === 0
            ? t("systems.common.none")
            : entries.map((e) => traceEndpointLabel(t, e, nameOf(e))).join(" · ")}
        </DetailRow>
      </dl>
    </div>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

/** Pestaña «Trazabilidad» (Pantalla 6): grafo y matriz con una selección compartida y el hilo de un requisito. */
export function TraceabilityPanel({ name, version, spec }: TraceabilityPanelProps) {
  const t = useT();
  const [load, setLoad] = useState<TraceLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [selection, setSelection] = useState<TraceSelection | null>(null);
  const [threadRoot, setThreadRoot] = useState<TraceEndpoint | null>(null);
  const [threadTick, setThreadTick] = useState(0);
  const [thread, setThread] = useState<ThreadLoad | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<RelationType>>(() => new Set());
  // Vista de impacto (24-14): el elemento lo fija «Impacto de este elemento», no cada clic en el grafo.
  const [impactTarget, setImpactTarget] = useState<TraceEndpoint | null>(null);
  // Camino abierto en el grafo (D-497) con el resultado al que llega.
  const [openPath, setOpenPath] = useState<{ highlight: ImpactPathHighlight; target: ImpactResult } | null>(null);
  const graphRef = useRef<HTMLDivElement>(null);

  // Traza de la versión publicada. El «loading» lo pone «Reintentar», no el efecto.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = await fetchTrace(name, version, null);
      if (!cancelled) setLoad(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, tick]);

  // Hilo del requisito seleccionado (D-485). La carga se deriva de la clave: no se pone en el efecto.
  const rootSeccion = threadRoot?.seccion ?? null;
  const rootId = threadRoot?.id ?? null;
  const wantedThreadKey = rootSeccion !== null && rootId !== null ? JSON.stringify([rootSeccion, rootId, threadTick]) : null;
  useEffect(() => {
    if (rootSeccion === null || rootId === null) return;
    const key = JSON.stringify([rootSeccion, rootId, threadTick]);
    let cancelled = false;
    (async () => {
      const next = await fetchTrace(name, version, { seccion: rootSeccion, id: rootId });
      if (!cancelled) setThread({ key, ...next });
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, rootSeccion, rootId, threadTick]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };

  const overview = load.status === "ready" ? load.data.traza : null;
  const threadCurrent = wantedThreadKey !== null && thread !== null && thread.key === wantedThreadKey ? thread : null;
  const threadLoading = wantedThreadKey !== null && threadCurrent === null;
  const threadData = threadCurrent?.status === "ready" ? threadCurrent.data : null;
  const threadView = threadData?.traza ?? null;
  const hilo = threadView?.hilo ?? null;
  // La vista activa: la del hilo cuando ha llegado; mientras, la general sigue a la vista.
  const view: TraceView | null = threadView ?? overview;

  const nodeByKey = useMemo(() => {
    const m = new Map<string, TraceNode>();
    for (const n of view?.nodos ?? []) {
      const k = traceKey(n.seccion, n.id);
      if (!m.has(k)) m.set(k, n);
    }
    return m;
  }, [view]);

  const highlights = useMemo(
    () => (view ? selectionHighlights(view, selection) : { nodes: new Set<string>(), relations: new Set<string>(), cells: new Set<string>() }),
    [view, selection],
  );

  const selectedElement = selection?.kind === "elemento" ? { seccion: selection.seccion, id: selection.id } : null;
  const selSeccion = selectedElement?.seccion ?? null;
  const selId = selectedElement?.id ?? null;
  const grouped = useMemo(
    () =>
      hilo
        ? groupThreadBranches(hilo, expanded, { selected: selSeccion !== null && selId !== null ? { seccion: selSeccion, id: selId } : null })
        : null,
    [hilo, expanded, selSeccion, selId],
  );

  // Nombres de la vista general, para la vista de impacto.
  const overviewNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of overview?.nodos ?? []) {
      const k = traceKey(n.seccion, n.id);
      if (!m.has(k) && n.nombre) m.set(k, n.nombre);
    }
    return m;
  }, [overview]);

  const drawn = useMemo(() => {
    if (!view) return { nodes: [] as TraceNode[], relations: [] as TraceRelation[] };
    if (openPath && overview) {
      // D-497: el grafo enseña los nodos del camino y sus vecinos directos sacados de la vista ya cargada (sin
      // ruta nueva). Si los vecinos pasan del tope del lienzo, sólo el camino. Las relaciones del camino se
      // dibujan aunque su tipo esté oculto por los chips.
      const want = new Set(openPath.highlight.nodes);
      const withNeighbours = new Set(want);
      for (const r of overview.relaciones) {
        const s = traceKey(r.source.seccion, r.source.id);
        const d = traceKey(r.target.seccion, r.target.id);
        if (want.has(s)) withNeighbours.add(d);
        if (want.has(d)) withNeighbours.add(s);
      }
      const keep = withNeighbours.size <= TRACE_GRAPH_MAX_NODES ? withNeighbours : want;
      const pathRelations = new Set(openPath.highlight.relations);
      const nodes = overview.nodos.filter((n) => keep.has(traceKey(n.seccion, n.id)));
      const relations = overview.relaciones.filter(
        (r) =>
          keep.has(traceKey(r.source.seccion, r.source.id)) &&
          keep.has(traceKey(r.target.seccion, r.target.id)) &&
          (!hiddenTypes.has(r.tipo) || pathRelations.has(relationKey(r))),
      );
      return { nodes, relations };
    }
    if (grouped && hilo) {
      const nodes: TraceNode[] = grouped.nodes.map(
        (n) => nodeByKey.get(traceKey(n.seccion, n.id)) ?? { seccion: n.seccion, id: n.id, nombre: n.nombre, estado: null, retirado: false },
      );
      // Las aristas del hilo indexan la lista completa: un índice que pasa del recorte no se dibuja.
      const relations = hilo.aristas
        .filter((i) => i < view.relaciones.length)
        .map((i) => view.relaciones[i])
        .filter((r) => !hiddenTypes.has(r.tipo));
      return { nodes, relations };
    }
    return { nodes: view.nodos, relations: view.relaciones.filter((r) => !hiddenTypes.has(r.tipo)) };
  }, [view, openPath, overview, grouped, hilo, nodeByKey, hiddenTypes]);

  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of view?.relaciones ?? []) m.set(r.tipo, (m.get(r.tipo) ?? 0) + 1);
    return m;
  }, [view]);

  const originCounts = useMemo(() => {
    const c = { implicita: 0, explicita: 0, ambas: 0 };
    for (const r of view?.relaciones ?? []) c[r.origen] += 1;
    return c;
  }, [view]);

  const retiredIds = useMemo(
    () => new Set((view?.nodos ?? []).filter((n) => n.seccion === "requirements" && n.retirado).map((n) => n.id)),
    [view],
  );

  // ── Selección compartida ──
  const applySelection = (next: TraceSelection | null) => {
    setSelection(next);
    if (next === null) {
      setThreadRoot(null);
      setExpanded(new Set());
      // Quitar la selección quita también el camino abierto en el grafo.
      setOpenPath(null);
      return;
    }
    if (next.kind === "elemento" && next.seccion === "requirements") {
      if (threadRoot?.seccion !== next.seccion || threadRoot?.id !== next.id) {
        setThreadRoot({ seccion: next.seccion, id: next.id });
        setExpanded(new Set());
      }
    }
  };
  const onSelectNode = (seccion: string, id: string) => applySelection(selectionFromNode(selection, seccion, id));
  const onSelectRelation = (r: TraceRelation) => applySelection(selectionFromRelation(selection, r));
  const onSelectCell = (requisito: string, columna: Parameters<typeof selectionFromCell>[2]) =>
    applySelection(selectionFromCell(selection, requisito, columna));
  const onSelectRow = (requisito: string) => applySelection(selectionFromNode(selection, "requirements", requisito));
  const onToggleGroup = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toggleType = (tipo: RelationType) =>
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(tipo)) next.delete(tipo);
      else next.add(tipo);
      return next;
    });

  // ── Estados ──
  if (load.status === "loading") {
    return (
      <div aria-busy style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <span className="sr-only">{t("systems.trace.panel.loading")}</span>
        <Skeleton style={{ height: 72, borderRadius: 16 }} />
        <Skeleton style={{ height: 520, borderRadius: 16 }} />
      </div>
    );
  }

  if (load.status === "error" || load.status === "unreadable") {
    return (
      <SysCard>
        <p role="alert" style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
          {load.status === "error"
            ? t("systems.trace.panel.loadFailed", { v: version })
            : t("systems.trace.panel.unreadable", { v: version, path: load.path })}
        </p>
        <SysButton variant="secondary" onClick={retry}>
          {t("systems.common.retry")}
        </SysButton>
      </SysCard>
    );
  }

  if (!overview || !view) {
    return (
      <SysCard>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {load.data.mensaje || t("systems.trace.panel.not20")}
        </p>
      </SysCard>
    );
  }

  const notes = (threadData ?? load.data).notas;
  const trimmed = view.truncado.nodos || view.truncado.relaciones;
  const requirementRows = overview.matriz.filas;
  const announce =
    selection === null
      ? t("systems.trace.panel.announceNone")
      : selection.kind === "relacion"
        ? (() => {
            const r = view.relaciones.find((x) => relationKey(x) === selection.key);
            return r ? traceRelationSentence(t, r) : t("systems.trace.details.missing");
          })()
        : selection.kind === "elemento"
          ? traceEndpointLabel(t, selection, nodeByKey.get(traceKey(selection.seccion, selection.id))?.nombre ?? null)
          : t("systems.trace.matrix.cellAria", {
              requirement: selection.requisito,
              column: t(`systems.trace.matrix.columns.${selection.columna}`),
              n: view.matriz.filas.find((f) => f.id === selection.requisito)?.celdas[selection.columna].length ?? 0,
            });

  const selectedNodeKey = selection?.kind === "elemento" ? traceKey(selection.seccion, selection.id) : null;
  const selectedRelationKey = selection?.kind === "relacion" ? selection.key : null;
  // D-485: con el hilo dibujado y la raíz seleccionada se enseña el hilo entero, sin atenuar ninguno de sus
  // nodos (el resaltado de la raíz sólo cubre sus aristas directas). Otra selección dentro del hilo sí atenúa
  // el resto; la matriz conserva siempre el resaltado completo de la selección.
  const rootSelected =
    openPath === null &&
    grouped !== null &&
    threadRoot !== null &&
    selection?.kind === "elemento" &&
    selection.seccion === threadRoot.seccion &&
    selection.id === threadRoot.id;
  const canvasHighlights = rootSelected ? { nodes: new Set<string>(), relations: new Set<string>(), cells: highlights.cells } : highlights;

  const nameOf = (seccion: string, id: string) => overviewNames.get(traceKey(seccion, id)) ?? null;
  const openImpact = () => {
    if (!selectedElement) return;
    setImpactTarget(selectedElement);
    setOpenPath(null);
  };
  const closeImpact = () => {
    setImpactTarget(null);
    setOpenPath(null);
  };
  // Entradas del modelo que el grafo de traza no dibuja y el impacto sí acepta (pseudosecciones de 24-05):
  // parámetros de ciclo (`metadatos.parametros_ciclo`), QoI de sistema por nombre y hooks de la vista cargada.
  const pseudoOptions: { seccion: "parametro" | "qoi" | "hook"; id: string; value: string }[] = [];
  const ciclo = spec.metadatos && typeof spec.metadatos === "object" ? spec.metadatos.parametros_ciclo : null;
  if (ciclo && typeof ciclo === "object" && !Array.isArray(ciclo)) {
    for (const nombre of Object.keys(ciclo)) pseudoOptions.push({ seccion: "parametro", id: nombre, value: JSON.stringify(["parametro", nombre]) });
  }
  for (const q of Array.isArray(spec.qois_sistema) ? spec.qois_sistema : []) {
    const nombre = q && typeof q === "object" ? (q as { nombre?: unknown }).nombre : null;
    if (typeof nombre === "string" && nombre) pseudoOptions.push({ seccion: "qoi", id: nombre, value: JSON.stringify(["qoi", nombre]) });
  }
  for (const h of overview.hooks) pseudoOptions.push({ seccion: "hook", id: h.hook, value: JSON.stringify(["hook", h.hook]) });

  const pathTargetLabel = openPath ? traceEndpointLabel(t, openPath.target, openPath.target.nombre || null) : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SysCard>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {/* Resumen */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h2 style={{ ...H3, fontSize: 18 }}>{t("systems.trace.panel.title")}</h2>
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {t("systems.trace.panel.summary", { nodes: overview.total_nodos, relations: overview.total_relaciones })}
            </span>
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {t("systems.trace.panel.originCounts", {
                implicit: originCounts.implicita,
                explicit: originCounts.explicita,
                both: originCounts.ambas,
              })}
            </span>
          </div>

          {/* Selector de requisito y modo hilo */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink-primary)" }}>
              <span>{t("systems.trace.panel.picker")}</span>
              <select
                value={threadRoot?.id ?? ""}
                onChange={(e) =>
                  applySelection(e.target.value === "" ? null : { kind: "elemento", seccion: "requirements", id: e.target.value })
                }
                className={FOCUS_RING}
                style={{
                  height: 32,
                  maxWidth: 360,
                  borderRadius: 8,
                  border: "1px solid var(--sys-control-border, #2C3746)",
                  background: "var(--surface-3)",
                  color: "var(--ink-primary)",
                  padding: "0 8px",
                  fontSize: 13,
                }}
              >
                <option value="">{t("systems.trace.panel.pickerNone")}</option>
                {requirementRows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {t("systems.trace.panel.pickerOption", { id: f.id, text: f.texto.length > 80 ? `${f.texto.slice(0, 80)}…` : f.texto })}
                  </option>
                ))}
              </select>
            </label>
            {threadRoot ? (
              <>
                <h3 style={H3}>{t("systems.trace.panel.threadTitle", { id: threadRoot.id })}</h3>
                <SysButton variant="ghost" size="compact" onClick={() => applySelection(null)}>
                  {t("systems.trace.panel.back")}
                </SysButton>
              </>
            ) : null}
          </div>

          {/* Chips de tipo: filtro y leyenda */}
          <div role="group" aria-label={t("systems.trace.panel.typeChips")} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {RELATION_TYPES.map((tipo) => {
              const on = !hiddenTypes.has(tipo);
              return (
                <button
                  key={tipo}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleType(tipo)}
                  className={FOCUS_RING}
                  style={{
                    minHeight: 28,
                    padding: "2px 10px",
                    borderRadius: 999,
                    border: on ? "1px solid #3AA0FF" : "1px dashed var(--sys-control-border, #2C3746)",
                    background: on ? "rgba(58,160,255,0.14)" : "transparent",
                    color: on ? "var(--ink-primary)" : "var(--ink-muted)",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {t("systems.trace.panel.typeChip", { type: t(`systems.trace.relationType.${tipo}`), n: typeCounts.get(tipo) ?? 0 })}
                </button>
              );
            })}
          </div>
          <OriginLegend />

          {/* Avisos: recortes del servidor, notas y estado del hilo */}
          {trimmed ? (
            <Notice>
              {t("systems.trace.panel.truncatedView", {
                nodes: view.nodos.length,
                totalNodes: view.total_nodos,
                relations: view.relaciones.length,
                totalRelations: view.total_relaciones,
              })}
            </Notice>
          ) : null}
          {notes.length > 0 ? (
            <Notice tone="info">
              {notes.map((n, i) => {
                const key = ruleCopyKey(n.regla);
                return <span key={`${n.regla}\u0000${i}`}>{key ? t(key) : n.mensaje}</span>;
              })}
            </Notice>
          ) : null}
          {threadLoading ? (
            <p role="status" style={HINT}>
              {t("systems.trace.panel.threadLoading")}
            </p>
          ) : null}
          {threadCurrent && threadCurrent.status !== "ready" ? (
            <Notice>
              <span role="alert">
                {threadCurrent.status === "error"
                  ? t("systems.trace.panel.threadFailed")
                  : t("systems.trace.panel.threadUnreadable", { path: threadCurrent.path })}
              </span>
              <span>
                <SysButton variant="secondary" size="compact" onClick={() => setThreadTick((n) => n + 1)}>
                  {t("systems.common.retry")}
                </SysButton>
              </span>
            </Notice>
          ) : null}
          {threadData && threadRoot && !hilo ? <Notice>{t("systems.trace.panel.threadMissing")}</Notice> : null}
          {grouped && grouped.truncado ? (
            <Notice>{t("systems.trace.panel.threadTruncated", { n: hilo?.nodos.length ?? 0, total: grouped.total_nodos })}</Notice>
          ) : null}
          {hilo && hilo.notas.length > 0 ? (
            <Notice tone="info">
              {hilo.notas.map((n, i) => (
                <span key={i}>{n}</span>
              ))}
            </Notice>
          ) : null}

          <p className="sr-only" aria-live="polite">
            {announce}
          </p>

          {/* Grafo y matriz: lado a lado en pantallas anchas, uno encima de otro en estrechas */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
            <div ref={graphRef} style={{ display: "flex", flexDirection: "column", gap: 8, flex: "3 1 560px", minWidth: 0 }}>
              <h3 style={H4}>{grouped && !openPath ? t("systems.trace.panel.threadGraph") : t("systems.trace.panel.graph")}</h3>
              {openPath ? (
                <Notice tone="info">
                  <span role="status">{t("systems.impact.pathShown", { element: pathTargetLabel })}</span>
                  <span>
                    <SysButton variant="secondary" size="compact" onClick={() => setOpenPath(null)}>
                      {t("systems.impact.pathClose")}
                    </SysButton>
                  </span>
                </Notice>
              ) : null}
              <TraceGraphCanvas
                nodes={drawn.nodes}
                relations={drawn.relations}
                groups={openPath ? [] : (grouped?.groups ?? [])}
                path={openPath?.highlight ?? null}
                highlights={canvasHighlights}
                selectedNodeKey={selectedNodeKey}
                selectedRelationKey={selectedRelationKey}
                onSelectNode={onSelectNode}
                onSelectRelation={onSelectRelation}
                onToggleGroup={onToggleGroup}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "2 1 480px", minWidth: 0 }}>
              <h3 style={H4}>{t("systems.trace.panel.matrix")}</h3>
              <TraceMatrix
                matrix={view.matriz}
                coverage={view.cobertura}
                highlights={highlights}
                selection={selection}
                retiredIds={retiredIds}
                onSelectCell={onSelectCell}
                onSelectRow={onSelectRow}
              />
            </div>
          </div>

          {/* Tira de detalle de la selección */}
          <div
            style={{
              padding: 16,
              borderRadius: 12,
              border: "1px solid var(--sys-line, #2A3442)",
              background: "var(--surface-1, #0D1219)",
            }}
          >
            <SelectionDetails view={view} selection={selection} nodeByKey={nodeByKey} />
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
              <SysButton variant="secondary" size="compact" disabled={selectedElement === null} onClick={openImpact}>
                {t("systems.impact.trigger")}
              </SysButton>
              {selectedElement === null ? <span style={HINT}>{t("systems.impact.triggerHint")}</span> : null}
              {pseudoOptions.length > 0 ? (
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink-primary)" }}>
                  <span>{t("systems.impact.pseudoPicker")}</span>
                  <select
                    value=""
                    onChange={(e) => {
                      const hit = pseudoOptions.find((o) => o.value === e.target.value);
                      if (!hit) return;
                      setImpactTarget({ seccion: hit.seccion, id: hit.id });
                      setOpenPath(null);
                    }}
                    className={FOCUS_RING}
                    style={{
                      height: 32,
                      maxWidth: 280,
                      borderRadius: 8,
                      border: "1px solid var(--sys-control-border, #2C3746)",
                      background: "var(--surface-3)",
                      color: "var(--ink-primary)",
                      padding: "0 8px",
                      fontSize: 13,
                    }}
                  >
                    <option value="">{t("systems.impact.pseudoNone")}</option>
                    {(["parametro", "qoi", "hook"] as const).map((seccion) => {
                      const group = pseudoOptions.filter((o) => o.seccion === seccion);
                      return group.length === 0 ? null : (
                        <optgroup key={seccion} label={t(`systems.impact.pseudoGroup.${seccion}`)}>
                          {group.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.id}
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </label>
              ) : null}
            </div>
          </div>
        </div>
      </SysCard>

      {/*
        ── Vistas siguientes de la fase ──
        24-14: la vista de impacto (D-486, D-497) entrega con «Abrir en el grafo» el camino de
        `impactPathHighlights` que el panel pasa a TraceGraphCanvas (`path`), y el estado de los contratos de
        los hooks (D-488). 24-17 monta debajo la tarjeta de intercambio SysML v2 con su informe de cobertura
        (D-493); la importación ReqIF vive en la autoría (paso 6).
      */}
      <ImpactView
        key={impactTarget ? traceKey(impactTarget.seccion, impactTarget.id) : "\u0000ninguno"}
        name={name}
        version={version}
        element={impactTarget}
        relations={overview.relaciones}
        nameOf={nameOf}
        onOpenInGraph={(highlight, target) => {
          setOpenPath({ highlight, target });
          graphRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        onClose={closeImpact}
      />
      <HookContractsStatus hooks={overview.hooks} />
      <InterchangeCard name={name} version={version} />
    </div>
  );
}
