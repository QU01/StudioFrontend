"use client";

// Vista de impacto de un cambio dentro de la pestaña «Trazabilidad» (fase 24, SYS-61, D-486, D-488, D-497).
//
// - Carga `GET /api/systems/{name}/{version}/impact` del elemento elegido en el panel, siempre con su sección
//   (sin ella un id repetido es 422 `elemento_ambiguo`). Cargando, error e ilegible con «Reintentar»; decide
//   `unreadableImpact` y, como se pide un elemento, una respuesta sin `resultados` o sin `elemento` también es
//   ilegible (nunca se pinta un impacto parcial como completo, T-24-56).
// - Cabecera con el elemento, la cuenta por etiqueta, el total y el aviso de recorte (`truncado`).
// - D-488: si el servidor marca `impacto_incompleto`, una banda nombra cada hook con su motivo y dice que la
//   versión sigue consultable.
// - D-486: tres secciones en orden fijo (directo, indirecto, potencial). Cada resultado se despliega con un
//   clic o Intro y enseña su cadena causal paso a paso (tipo de dependencia, dirección y procedencia); un paso
//   incierto lleva la marca y su motivo en texto. Un resultado potencial enseña su motivo sin desplegar.
// - D-497: cada cadena desplegada tiene «Abrir en el grafo», que entrega `impactPathHighlights` al panel.
// - Al final, la evidencia que reevaluar tal como la nombra el servidor.
// - Los motivos de incertidumbre son los del servidor (A2); el cliente no añade ninguno. Todo texto del spec o
//   del servidor se pinta como texto de React (T-24-58).

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, CircleAlert, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { getSystemImpact } from "@/lib/systems";
import { IMPACT_LABELS, impactPathHighlights, traceKey, unreadableImpact, type ImpactPathHighlight } from "@/lib/systemsModel";
import type { ImpactLabel, ImpactResponse, ImpactResult, ImpactStep, TraceEndpoint } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { traceEndpointLabel } from "./TraceGraphCanvas";
import { FOCUS_RING, SysButton, SysCard, TONES } from "./ui";

type Translate = ReturnType<typeof useT>;

const MONO = "var(--quasar-font-mono)";
const H3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };

const RELATION_TYPE_SET: ReadonlySet<string> = new Set(["deriva", "refina", "satisface", "verifica", "valida", "asigna", "traza"]);

export interface ImpactViewProps {
  name: string;
  version: string;
  /** El elemento elegido en el panel, o `null` (estado vacío). El panel monta la vista con `key` por elemento. */
  element: TraceEndpoint | null;
  /** Relaciones de la traza cargada: las mismas que dibuja el grafo, para que las claves del camino coincidan. */
  relations: readonly { tipo: string; source: TraceEndpoint; target: TraceEndpoint }[];
  /** Nombre visible de un elemento de la traza, si se conoce. */
  nameOf?: (seccion: string, id: string) => string | null;
  /** «Abrir en el grafo» (D-497): el camino del resultado y el resultado al que llega. */
  onOpenInGraph: (highlight: ImpactPathHighlight, target: ImpactResult) => void;
  /** «Cerrar el impacto». */
  onClose?: () => void;
}

type ImpactLoad =
  | { status: "loading" }
  | { status: "error" }
  | { status: "unreadable"; path: string }
  | { status: "ready"; data: Required<Pick<ImpactResponse, "resultados" | "elemento">> & ImpactResponse };

async function fetchImpact(name: string, version: string, element: TraceEndpoint): Promise<Exclude<ImpactLoad, { status: "loading" }>> {
  try {
    const data = await getSystemImpact(name, version, element.id, element.seccion);
    if (!data) return { status: "error" };
    const why = unreadableImpact(data);
    if (why !== null) return { status: "unreadable", path: why };
    // Se pidió un elemento: una respuesta de sólo prevuelo no es un impacto.
    if (!Array.isArray(data.resultados)) return { status: "unreadable", path: "resultados" };
    if (!data.elemento) return { status: "unreadable", path: "elemento" };
    return { status: "ready", data: { ...data, resultados: data.resultados, elemento: data.elemento } };
  } catch {
    return { status: "error" };
  }
}

/** Texto de una etiqueta del servidor con la clave i18n o, si no la hay, el valor tal cual. */
function copyOr(t: Translate, key: string, raw: string): string {
  const text = t(key);
  return text === key ? raw : text;
}

function edgeTypeLabel(t: Translate, tipo: string): string {
  if (RELATION_TYPE_SET.has(tipo)) return t(`systems.trace.relationType.${tipo}`);
  return copyOr(t, `systems.impact.edgeType.${tipo}`, tipo);
}

function provenanceText(t: Translate, p: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  const campo = s(p.campo);
  if (campo) return t("systems.impact.prov.field", { field: campo });
  const relacion = s(p.relacion);
  if (relacion) return t("systems.impact.prov.relation", { id: relacion });
  const contract = s(p.hook_contract);
  if (contract) {
    const senal = p.senal !== null && typeof p.senal === "object" ? (p.senal as Record<string, unknown>) : {};
    const ref = s(senal.ref) ?? "";
    const node = s(senal.node_id);
    const signal = `${node ? `${node}.` : ""}${ref}${s(senal.tipo) ? ` (${s(senal.tipo)})` : ""}`;
    return t("systems.impact.prov.hookContract", { hook: contract, signal });
  }
  const hook = s(p.hook);
  if (hook) {
    const structural = s(p.lectura_estructural);
    if (structural) return t("systems.impact.prov.hookStructural", { hook, key: structural });
    if (p.analisis === "probable") return t("systems.impact.prov.hookProbable", { hook });
    return t("systems.impact.prov.hook", { hook });
  }
  return t("systems.impact.prov.other");
}

function Band({ children }: { children: ReactNode }) {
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
        color: TONES.warning.emphasis?.text ?? TONES.warning.text,
        background: TONES.warning.emphasis?.bg,
        border: `1px solid ${TONES.warning.emphasis?.border ?? TONES.warning.text}`,
      }}
    >
      <CircleAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>{children}</div>
    </div>
  );
}

function UncertainMark({ label }: { label: string }) {
  return (
    <span
      style={{
        flexShrink: 0,
        fontSize: 11,
        lineHeight: "16px",
        padding: "0 6px",
        borderRadius: 999,
        color: TONES.warning.text,
        background: TONES.warning.chipBg,
      }}
    >
      {label}
    </span>
  );
}

function Chain({
  result,
  elemento,
  nameOf,
}: {
  result: ImpactResult;
  elemento: { seccion: string; id: string; nombre?: string };
  nameOf?: (seccion: string, id: string) => string | null;
}) {
  const t = useT();
  const label = (e: TraceEndpoint, nombre?: string | null) => traceEndpointLabel(t, e, nombre ?? nameOf?.(e.seccion, e.id) ?? null);
  return (
    <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8 }}>
      {result.camino.map((step: ImpactStep, i) => {
        // Cada paso dice «un cambio en el anterior afecta a éste»; el primero parte del elemento cambiado.
        const from = i === 0 ? label(elemento, elemento.nombre ?? null) : label(result.camino[i - 1]);
        const isLast = i === result.camino.length - 1;
        const to = label(step, isLast ? result.nombre : null);
        const prov = step.arista.procedencia.map((p) => provenanceText(t, p));
        return (
          <li key={`${i}\u0000${step.seccion}\u0000${step.id}`} style={{ fontSize: 12, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontWeight: 600 }}>{t("systems.impact.step", { n: i + 1, from, to })}</span>
              {!step.arista.cierta ? <UncertainMark label={t("systems.impact.uncertainMark")} /> : null}
            </div>
            <div style={{ color: "var(--ink-muted)" }}>{t("systems.impact.stepType", { type: edgeTypeLabel(t, step.arista.tipo) })}</div>
            {prov.length > 0 ? (
              <div style={{ color: "var(--ink-muted)", wordBreak: "break-word" }}>
                {t("systems.impact.stepProvenance", { provenance: prov.join(" · ") })}
              </div>
            ) : null}
            {!step.arista.cierta ? (
              <div style={{ color: TONES.warning.text, wordBreak: "break-word" }}>
                {t("systems.impact.uncertainReason", { reason: step.arista.motivo || t("systems.impact.noReason") })}
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function ResultRow({
  result,
  elemento,
  expanded,
  onToggle,
  onOpen,
  nameOf,
}: {
  result: ImpactResult;
  elemento: { seccion: string; id: string; nombre?: string };
  expanded: boolean;
  onToggle: () => void;
  onOpen: () => void;
  nameOf?: (seccion: string, id: string) => string | null;
}) {
  const t = useT();
  const potential = result.etiqueta === "potencial";
  const reason = result.incertidumbre.length > 0 ? result.incertidumbre.join(" · ") : t("systems.impact.noReason");
  return (
    <li
      style={{
        listStyle: "none",
        borderRadius: 10,
        border: "1px solid var(--sys-line, #2A3442)",
        background: expanded ? "var(--surface-2)" : "transparent",
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        title={expanded ? t("systems.impact.collapse") : t("systems.impact.expand")}
        onClick={onToggle}
        className={FOCUS_RING}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 10px",
          border: "none",
          background: "transparent",
          color: "var(--ink-primary)",
          textAlign: "left",
          cursor: "pointer",
          borderRadius: 10,
        }}
      >
        {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
        <span style={{ fontSize: 13, minWidth: 0, flex: 1, wordBreak: "break-word" }}>
          <span style={{ fontFamily: MONO }}>{traceEndpointLabel(t, result)}</span>
          {result.nombre ? <span style={{ color: "var(--ink-muted)" }}>{` · ${result.nombre}`}</span> : null}
        </span>
        {result.retirado ? <UncertainMark label={t("systems.impact.retired")} /> : null}
        <span style={{ flexShrink: 0, fontSize: 12, color: "var(--ink-muted)" }}>
          {result.saltos === 1 ? t("systems.impact.hopsOne") : t("systems.impact.hops", { n: result.saltos })}
        </span>
      </button>
      {potential ? (
        <p style={{ ...HINT, padding: "0 10px 8px 32px", color: TONES.warning.text, wordBreak: "break-word" }}>
          {t("systems.impact.potentialReason", { reason })}
        </p>
      ) : null}
      {expanded ? (
        <div style={{ padding: "0 10px 10px 32px", display: "flex", flexDirection: "column", gap: 8 }}>
          <h5 style={{ ...HINT, fontWeight: 600 }}>
            {t("systems.impact.chainTitle", { element: traceEndpointLabel(t, elemento, elemento.nombre ?? null) })}
          </h5>
          <Chain result={result} elemento={elemento} nameOf={nameOf} />
          <span>
            <SysButton variant="secondary" size="compact" onClick={onOpen}>
              {t("systems.impact.openInGraph")}
            </SysButton>
          </span>
        </div>
      ) : null}
    </li>
  );
}

/** Impacto de cambiar un elemento: etiquetas, cadenas causales desplegables, incertidumbre y evidencia. */
export function ImpactView({ name, version, element, relations, nameOf, onOpenInGraph, onClose }: ImpactViewProps) {
  const t = useT();
  const [load, setLoad] = useState<ImpactLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  const seccion = element?.seccion ?? null;
  const id = element?.id ?? null;
  // El «loading» lo ponen el montaje (el panel monta con `key` por elemento) y «Reintentar», no el efecto.
  useEffect(() => {
    if (seccion === null || id === null) return;
    let cancelled = false;
    (async () => {
      const next = await fetchImpact(name, version, { seccion, id });
      if (!cancelled) setLoad(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, seccion, id, tick]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h3 style={H3}>{t("systems.impact.title")}</h3>
      {element && onClose ? (
        <SysButton variant="ghost" size="compact" icon={X} onClick={onClose} style={{ marginLeft: "auto" }}>
          {t("systems.impact.close")}
        </SysButton>
      ) : null}
    </div>
  );

  if (element === null) {
    return (
      <SysCard>
        <section aria-label={t("systems.impact.title")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {header}
          <p style={HINT}>{t("systems.impact.empty")}</p>
        </section>
      </SysCard>
    );
  }

  const elementLabel = traceEndpointLabel(t, element, nameOf?.(element.seccion, element.id) ?? null);

  if (load.status === "loading") {
    return (
      <SysCard>
        <section aria-label={t("systems.impact.title")} aria-busy style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <span className="sr-only">{t("systems.impact.loading")}</span>
          <Skeleton style={{ height: 24, borderRadius: 8 }} />
          <Skeleton style={{ height: 160, borderRadius: 12 }} />
        </section>
      </SysCard>
    );
  }

  if (load.status === "error" || load.status === "unreadable") {
    return (
      <SysCard>
        <section aria-label={t("systems.impact.title")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {load.status === "error"
              ? t("systems.impact.loadFailed", { element: elementLabel })
              : t("systems.impact.unreadable", { element: elementLabel, path: load.path })}
          </p>
          <span>
            <SysButton variant="secondary" onClick={retry}>
              {t("systems.common.retry")}
            </SysButton>
          </span>
        </section>
      </SysCard>
    );
  }

  const data = load.data;
  const elemento = data.elemento;
  const resumen = data.resumen ?? { directo: 0, indirecto: 0, potencial: 0 };
  const truncado = data.truncado ?? { resultados: false, caminos: false, aristas: false };
  // impacto_incompleto (D-488): cada hook sin contrato confirmado hace incompleto el análisis.
  const incompleto = data.impacto_incompleto ?? [];
  const evidencias = data.evidencias_a_reevaluar ?? [];
  const byLabel = new Map<ImpactLabel, ImpactResult[]>(IMPACT_LABELS.map((l) => [l, []]));
  for (const r of data.resultados) byLabel.get(r.etiqueta)?.push(r);

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <SysCard>
      <section aria-label={t("systems.impact.title")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {header}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-primary)", wordBreak: "break-word" }}>
            {t("systems.impact.header", { element: traceEndpointLabel(t, elemento, elemento.nombre || null) })}
          </span>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            {t("systems.impact.counts", { directo: resumen.directo, indirecto: resumen.indirecto, potencial: resumen.potencial })}
            {" · "}
            {t("systems.impact.total", { n: data.total ?? data.resultados.length })}
          </span>
        </div>

        {truncado.resultados ? (
          <Band>{t("systems.impact.truncated", { shown: data.resultados.length, total: data.total ?? data.resultados.length })}</Band>
        ) : null}
        {truncado.caminos ? <Band>{t("systems.impact.truncatedPaths")}</Band> : null}
        {truncado.aristas ? <Band>{t("systems.impact.truncatedEdges")}</Band> : null}

        {incompleto.length > 0 ? (
          <Band>
            <strong style={{ fontWeight: 600 }}>{t("systems.impact.incompleteTitle")}</strong>
            <span>{t("systems.impact.incompleteIntro")}</span>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {incompleto.map((inc, i) => (
                <li key={`${inc.hook}\u0000${i}`} style={{ wordBreak: "break-word" }}>
                  {t("systems.impact.incompleteItem", { hook: inc.hook, reason: inc.motivo })}
                  {inc.detalle ? ` (${inc.detalle})` : ""}
                </li>
              ))}
            </ul>
            <span>{t("systems.impact.incompleteFoot")}</span>
          </Band>
        ) : null}

        {IMPACT_LABELS.map((label) => {
          const list = byLabel.get(label) ?? [];
          return (
            <div key={label} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h4 style={H4}>{t(`systems.impact.sectionTitle.${label}`, { n: list.length })}</h4>
              {list.length === 0 ? (
                <p style={HINT}>{t("systems.impact.sectionEmpty")}</p>
              ) : (
                <ul style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {list.map((r) => {
                    const key = traceKey(r.seccion, r.id);
                    return (
                      <ResultRow
                        key={key}
                        result={r}
                        elemento={elemento}
                        expanded={expanded.has(key)}
                        onToggle={() => toggle(key)}
                        onOpen={() => onOpenInGraph(impactPathHighlights(r, elemento, relations), r)}
                        nameOf={nameOf}
                      />
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h4 style={H4}>{t("systems.impact.evidenceTitle", { n: evidencias.length })}</h4>
          {evidencias.length === 0 ? (
            <p style={HINT}>{t("systems.impact.evidenceEmpty")}</p>
          ) : (
            <>
              <p style={HINT}>{t("systems.impact.evidenceIntro")}</p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5, color: "var(--ink-primary)" }}>
                {evidencias.map((e) => (
                  <li key={traceKey(e.seccion, e.id)} style={{ wordBreak: "break-word" }}>
                    {t("systems.impact.evidenceItem", {
                      element: traceEndpointLabel(t, e, nameOf?.(e.seccion, e.id) ?? null),
                      label: copyOr(t, `systems.impact.label.${e.etiqueta}`, e.etiqueta),
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </SysCard>
  );
}
