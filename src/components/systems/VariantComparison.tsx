"use client";

// Segmento «Variante» de la pestaña «Gestión técnica» (fase 25, SYS-65; D-502, D-503, D-504, D-522).
//
// - D-504: la comparación de una variante con su origen, calculada por el servidor desde los bytes de las dos
//   baselines (`getVariant`). Salen primero los elementos modificados, con el valor original, el actual y su unidad,
//   y después los añadidos y los quitados (`variantItemRows`). Cada elemento abre su impacto con la vista de impacto
//   de siempre (`ImpactView`): el de un elemento quitado se mide sobre el origen, donde todavía existe.
// - D-502: la tarjeta del origen autodeclarado (nombre, versión, SHA-256 y si está retirado) y la lista de baselines
//   posteriores del sistema origen. La persona elige una para preparar una revisión de la variante basada en ella.
// - D-503: la actualización pide la propuesta a tres vías (`variantUpdateProposal`), la resuelve con
//   `ThreeWayResolution` y la guarda en el borrador del servidor de la variante (`applyVariantUpdate`) con el `rev`
//   leído (`getSystemDraft`). Si ya hay un borrador, se avisa de que se sustituye y hay que confirmarlo.
// - Sin origen autodeclarado (`variante_sin_origen`) sólo hay una explicación corta.
// - D-522: carga, error y «Reintentar» como `ImpactView`; primitivas de `ui.tsx`; textos de `i18n/systems.ts` (D-162).
//
// Amenazas:
// - T-25-1901 / T-25-1902: ver `ThreeWayResolution` (botón cerrado con discrepancias abiertas; `proposal_sha256` de
//   vuelta y `propuesta_obsoleta` con «Rehacer la propuesta»). El `rev` del borrador es el que vio la persona: si el
//   borrador cambia entre medias, el servidor responde `borrador_conflicto` y no sustituye nada.
// - T-25-1903: valores, unidades, nombres y hashes del servidor sólo como nodos de texto de React.

import { useEffect, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Archive, CircleCheck, GitBranch, RefreshCw } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { SystemsApiError, applyVariantUpdate, getSystemDraft, getVariant, variantUpdateProposal } from "@/lib/systems";
import { traceKey, variantItemRows, type VariantItemRow } from "@/lib/systemsModel";
import type { Finding, Merge3Resolution, SystemSpecJson, VariantOriginRef, VariantUpdateProposal, VariantView } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { ImpactView } from "./ImpactView";
import { FindingList, ResolutionBand, ThreeWayResolution, itemLabel, valueWithUnit } from "./ThreeWayResolution";
import { StatusChip, SysButton, SysCard } from "./ui";

const MONO = "var(--quasar-font-mono)";
const H3: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const H4: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-primary)" };
const HINT: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--ink-muted)" };
const LABEL: CSSProperties = { fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: "var(--ink-muted)" };
const TH: CSSProperties = {
  textAlign: "left",
  padding: "10px 12px",
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.4,
  color: "var(--ink-muted)",
  borderBottom: "1px solid var(--sys-divider)",
};
const TD: CSSProperties = {
  padding: "10px 12px",
  fontSize: 13,
  lineHeight: 1.45,
  color: "var(--ink-primary)",
  borderBottom: "1px solid var(--sys-divider)",
  verticalAlign: "top",
  wordBreak: "break-word",
};

/**
 * Secciones del diff que la ruta del impacto no admite (`seccion_invalida`): `relations` y las de la fase 26 quedan
 * fuera de `relations.SECCIONES_ELEMENTO`, y los ítems de `hook_contracts` no tienen `id`. Su fila no ofrece
 * «Impacto», que nunca podría cargar.
 */
const NO_IMPACT_SECTIONS: ReadonlySet<string> = new Set([
  "relations",
  "hook_contracts",
  "delivery_items",
  "incidents",
  "maintenance_tasks",
  "disposal_tasks",
  "supplier_specs",
]);

/**
 * Origen que declara la spec, espejo de `management.origin_ref` y `variants._origen_de`: UNA entrada en `variants`
 * con un `baseline_ref` `nombre@versión` legible y de OTRO sistema (uno del mismo nombre es una revisión). `null` si
 * no hay origen autodeclarado.
 */
export function selfDeclaredOrigin(spec: SystemSpecJson | null | undefined, name: string): { name: string; version: string } | null {
  const variants = spec?.variants;
  if (!Array.isArray(variants) || variants.length !== 1) return null;
  const entry: unknown = variants[0];
  if (entry === null || typeof entry !== "object") return null;
  const ref = (entry as { baseline_ref?: unknown }).baseline_ref;
  if (typeof ref !== "string" || ref.split("@").length !== 2) return null;
  const [originName, originVersion] = ref.split("@");
  if (!originName.trim() || !originVersion.trim() || originName === name) return null;
  return { name: originName, version: originVersion };
}

/** Nombre visible de un elemento de la spec (`nombre`), si lo tiene. */
function nameIn(spec: SystemSpecJson, seccion: string, id: string): string | null {
  const list = spec[seccion];
  if (!Array.isArray(list)) return null;
  for (const it of list) {
    if (it === null || typeof it !== "object") continue;
    const rec = it as Record<string, unknown>;
    if (rec.id === id) return typeof rec.nombre === "string" && rec.nombre ? rec.nombre : null;
  }
  return null;
}

function findingFromError(err: unknown): Finding {
  if (err instanceof SystemsApiError) return { campo: "", regla: err.code, mensaje: err.message };
  return { campo: "", regla: "", mensaje: err instanceof Error ? err.message : String(err) };
}

function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 12) : "—";
}

function shortDate(fecha: string | null | undefined): string {
  if (!fecha) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(fecha);
  return m ? `${m[1]} ${m[2]}` : fecha;
}

function retiredChip(t: Translate, retirada: boolean) {
  return retirada ? (
    <StatusChip tone="warning" icon={Archive} label={t("systems.variants.retired")} />
  ) : (
    <StatusChip tone="success" icon={CircleCheck} label={t("systems.variants.inForce")} />
  );
}

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; data: VariantView };

type ImpactTarget = { seccion: string; id: string; onOrigin: boolean };

type Update =
  | { status: "idle" }
  | { status: "loading"; target: string }
  | { status: "error"; target: string; findings: Finding[] }
  | { status: "ready"; target: string; data: VariantUpdateProposal; draftRev: number; draftUpdatedAt: string | null };

// ── Tarjeta del origen ───────────────────────────────────────────────────────

function OriginCard({ view }: { view: VariantView }) {
  const t = useT();
  const o = view.origen;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 12, border: "1px solid var(--surface-3)", background: "var(--surface-1)" }}>
      <h4 style={H4}>{t("systems.variants.origin.title")}</h4>
      {view.variante.id || view.variante.nombre ? (
        <span style={{ fontSize: 13, color: "var(--ink-primary)", wordBreak: "break-word" }}>
          {t("systems.variants.origin.entry", { id: view.variante.id ?? "—", name: view.variante.nombre ?? "—" })}
        </span>
      ) : null}
      {view.variante.descripcion ? <p style={{ ...HINT, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{view.variante.descripcion}</p> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={LABEL}>{t("systems.variants.origin.system")}</span>
          <span style={{ fontFamily: MONO, fontSize: 13, color: "var(--ink-primary)", wordBreak: "break-all" }}>{o.name}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={LABEL}>{t("systems.variants.origin.version")}</span>
          <span style={{ fontFamily: MONO, fontSize: 13, color: "var(--ink-primary)" }}>{o.version}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={LABEL}>{t("systems.variants.origin.state")}</span>
          <span>{retiredChip(t, o.retirada)}</span>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={LABEL}>{t("systems.variants.origin.sha")}</span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-primary)", wordBreak: "break-all" }}>{o.sha256 ?? "—"}</span>
      </div>
      {view.retirada ? <ResolutionBand>{t("systems.variants.origin.variantRetired", { ref: `${view.name}@${view.version}` })}</ResolutionBand> : null}
    </div>
  );
}

// ── Filas de la diferencia ───────────────────────────────────────────────────

function DiffTable({
  rows,
  spec,
  impactKey,
  onImpact,
}: {
  rows: readonly VariantItemRow[];
  spec: SystemSpecJson;
  impactKey: string | null;
  onImpact: (row: VariantItemRow) => void;
}) {
  const t = useT();
  if (rows.length === 0) return <p style={HINT}>{t("systems.variants.diff.empty")}</p>;
  const seen = new Set<string>();
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <caption className="sr-only">{t("systems.variants.diff.caption")}</caption>
        <thead>
          <tr>
            <th scope="col" style={TH}>{t("systems.variants.diff.element")}</th>
            <th scope="col" style={TH}>{t("systems.variants.diff.change")}</th>
            <th scope="col" style={TH}>{t("systems.variants.diff.field")}</th>
            <th scope="col" style={TH}>{t("systems.variants.diff.before")}</th>
            <th scope="col" style={TH}>{t("systems.variants.diff.after")}</th>
            <th scope="col" style={TH}>
              <span className="sr-only">{t("systems.variants.diff.impact")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const key = traceKey(r.seccion, r.id);
            const first = !seen.has(key);
            seen.add(key);
            const nombre = nameIn(spec, r.seccion, r.id);
            const label = itemLabel(t, r.seccion, r.id);
            return (
              <tr key={r.key}>
                <td style={TD}>
                  {first ? (
                    <span style={{ display: "inline-flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontWeight: 600 }}>{label}</span>
                      {nombre ? <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>{nombre}</span> : null}
                    </span>
                  ) : (
                    <span className="sr-only">{label}</span>
                  )}
                </td>
                <td style={TD}>{first ? t(`systems.variants.type.${r.tipo}`) : null}</td>
                <td style={{ ...TD, fontFamily: MONO, fontSize: 12 }}>{r.campo ?? t("systems.variants.diff.wholeElement")}</td>
                <td style={{ ...TD, fontFamily: MONO, fontSize: 12 }}>{r.campo === null ? "—" : valueWithUnit(t, r.antes, r.unidad)}</td>
                <td style={{ ...TD, fontFamily: MONO, fontSize: 12 }}>{r.campo === null ? "—" : valueWithUnit(t, r.despues, r.unidad)}</td>
                <td style={TD}>
                  {first && NO_IMPACT_SECTIONS.has(r.seccion) ? (
                    <span style={HINT}>{t("systems.variants.diff.noImpact")}</span>
                  ) : first ? (
                    <SysButton
                      variant={impactKey === key ? "primary" : "secondary"}
                      size="compact"
                      aria-pressed={impactKey === key}
                      aria-label={t("systems.variants.diff.impactOf", { element: label })}
                      onClick={() => onImpact(r)}
                    >
                      {t("systems.variants.diff.impact")}
                    </SysButton>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Baselines posteriores y actualización ────────────────────────────────────

function LaterBaselines({
  view,
  update,
  onPrepare,
}: {
  view: VariantView;
  update: Update;
  onPrepare: (version: string) => void;
}) {
  const t = useT();
  const busyTarget = update.status === "loading" ? update.target : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h4 style={H4}>{t("systems.variants.later.title", { origin: view.origen.name })}</h4>
      {view.posteriores.length === 0 ? (
        <p style={HINT}>{t("systems.variants.later.empty", { ref: `${view.origen.name}@${view.origen.version}` })}</p>
      ) : (
        <>
          <p style={HINT}>{t("systems.variants.later.intro")}</p>
          <ul style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {view.posteriores.map((p: VariantOriginRef) => (
              <li
                key={`${p.name}@${p.version}`}
                style={{ listStyle: "none", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "8px 12px", borderRadius: 10, border: "1px solid var(--surface-3)" }}
              >
                <span style={{ fontFamily: MONO, fontSize: 13, color: "var(--ink-primary)" }}>{`${p.name}@${p.version}`}</span>
                <span title={p.sha256 ?? undefined} style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>
                  {t("systems.variants.later.sha", { sha: shortSha(p.sha256) })}
                </span>
                {retiredChip(t, p.retirada)}
                <span style={{ marginLeft: "auto" }}>
                  <SysButton
                    variant="secondary"
                    size="compact"
                    icon={GitBranch}
                    disabled={p.retirada || (busyTarget !== null && busyTarget !== p.version)}
                    loading={busyTarget === p.version}
                    title={p.retirada ? t("systems.variants.later.retiredHint") : undefined}
                    onClick={() => onPrepare(p.version)}
                  >
                    {t("systems.variants.later.prepare")}
                  </SysButton>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ── Componente ───────────────────────────────────────────────────────────────

export interface VariantComparisonProps {
  name: string;
  /** Versión de la variante en pantalla. El contenedor la monta con `key` por `name@version`. */
  version: string;
  /** Spec en pantalla: de ella sale el origen autodeclarado y los nombres de los elementos. */
  spec: SystemSpecJson;
}

/** Variante frente a su origen, con su impacto y su actualización a una baseline posterior (D-502..D-504). */
export function VariantComparison({ name, version, spec }: VariantComparisonProps) {
  const t = useT();
  const origin = selfDeclaredOrigin(spec, name);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [impact, setImpact] = useState<ImpactTarget | null>(null);
  const [update, setUpdate] = useState<Update>({ status: "idle" });
  const [applying, setApplying] = useState(false);
  const [serverError, setServerError] = useState<Finding[] | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [saved, setSaved] = useState<{ rev: number; nueva: string } | null>(null);
  const hasOrigin = origin !== null;

  // El «loading» lo ponen el montaje y «Reintentar», no el efecto (setState sólo tras el await).
  useEffect(() => {
    if (!hasOrigin) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await getVariant(name, version);
        if (!cancelled) setLoad(data && data.origen && data.diff ? { status: "ready", data } : { status: "error" });
      } catch {
        if (!cancelled) setLoad({ status: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [name, version, tick, hasOrigin]);

  const retry = () => {
    setLoad({ status: "loading" });
    setTick((n) => n + 1);
  };

  const prepare = async (target: string) => {
    setUpdate({ status: "loading", target });
    setServerError(null);
    setSaved(null);
    setConfirmReplace(false);
    try {
      const [res, draft] = await Promise.all([variantUpdateProposal(name, version, target), getSystemDraft(name, version)]);
      if ("ok" in res) {
        setUpdate({ status: "ready", target, data: res.entry, draftRev: draft?.rev ?? 0, draftUpdatedAt: draft?.updated_at ?? null });
      } else {
        setUpdate({ status: "error", target, findings: "validationErrors" in res ? res.validationErrors : [res.conflict] });
      }
    } catch (err) {
      setUpdate({ status: "error", target, findings: [findingFromError(err)] });
    }
  };

  const apply = async (resoluciones: Merge3Resolution[]) => {
    if (update.status !== "ready") return;
    setApplying(true);
    setServerError(null);
    try {
      const res = await applyVariantUpdate(name, version, {
        nueva_version: update.target,
        proposal_sha256: update.data.propuesta.proposal_sha256,
        resoluciones,
        expected_rev: update.draftRev,
      });
      if ("ok" in res) {
        setSaved({ rev: res.entry.rev, nueva: update.target });
        setUpdate({ status: "idle" });
        toast.success(t("systems.variants.update.savedToast", { ref: `${name}@${version}` }));
      } else {
        setServerError("validationErrors" in res ? res.validationErrors : [res.conflict]);
      }
    } catch (err) {
      setServerError([findingFromError(err)]);
    } finally {
      setApplying(false);
    }
  };

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h3 style={H3}>{t("systems.variants.title")}</h3>
      {hasOrigin ? (
        <span style={{ marginLeft: "auto" }}>
          <SysButton variant="ghost" size="compact" icon={RefreshCw} onClick={retry}>
            {t("systems.variants.reload")}
          </SysButton>
        </span>
      ) : null}
    </div>
  );

  if (!hasOrigin) {
    return (
      <SysCard>
        <section aria-label={t("systems.variants.title")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {header}
          <p style={HINT}>{t("systems.variants.noOrigin", { ref: `${name}@${version}` })}</p>
        </section>
      </SysCard>
    );
  }

  if (load.status === "loading") {
    return (
      <SysCard>
        <section aria-label={t("systems.variants.title")} aria-busy style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <span className="sr-only">{t("systems.variants.loading")}</span>
          <Skeleton style={{ height: 24, borderRadius: 8 }} />
          <Skeleton style={{ height: 160, borderRadius: 12 }} />
        </section>
      </SysCard>
    );
  }

  if (load.status === "error") {
    return (
      <SysCard>
        <section aria-label={t("systems.variants.title")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {header}
          <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("systems.variants.loadFailed", { ref: `${name}@${version}`, origin: `${origin.name}@${origin.version}` })}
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

  const view = load.data;
  const rows = variantItemRows(view.diff);
  const resumen = view.diff.resumen ?? { modificado: 0, "añadido": 0, eliminado: 0 };
  const impactKey = impact ? traceKey(impact.seccion, impact.id) : null;
  const impactRef = impact?.onOrigin ? view.origen : { name: view.name, version: view.version };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SysCard>
        <section aria-label={t("systems.variants.title")} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {header}
          <p style={HINT}>{t("systems.variants.intro", { ref: `${view.name}@${view.version}`, origin: `${view.origen.name}@${view.origen.version}` })}</p>
          <OriginCard view={view} />
          <FindingList findings={view.avisos ?? []} title={t("systems.variants.warnings")} tone="warning" />

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h4 style={H4}>{t("systems.variants.diff.title")}</h4>
            <p style={HINT}>
              {t("systems.variants.diff.counts", {
                modified: resumen.modificado ?? 0,
                added: resumen["añadido"] ?? 0,
                removed: resumen.eliminado ?? 0,
              })}
            </p>
            <DiffTable
              rows={rows}
              spec={spec}
              impactKey={impactKey}
              onImpact={(r) =>
                setImpact((cur) =>
                  cur && traceKey(cur.seccion, cur.id) === traceKey(r.seccion, r.id)
                    ? null
                    : { seccion: r.seccion, id: r.id, onOrigin: r.tipo === "eliminado" },
                )
              }
            />
            {view.diff.general.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={LABEL}>{t("systems.variants.diff.general", { n: view.diff.general.length })}</span>
                <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4, fontSize: 12, lineHeight: 1.45, color: "var(--ink-primary)" }}>
                  {view.diff.general.map((g, i) => (
                    <li key={`${g.campo}\u0000${i}`} style={{ wordBreak: "break-word" }}>
                      {t("systems.variants.diff.generalItem", {
                        field: g.campo,
                        before: valueWithUnit(t, g.antes, g.unidad),
                        after: valueWithUnit(t, g.despues, g.unidad),
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {view.diff.hooks.length > 0 ? (
              <p style={HINT}>{t("systems.variants.diff.hooks", { n: view.diff.hooks.length, hooks: view.diff.hooks.map((h) => h.hook).join(", ") })}</p>
            ) : null}
          </div>
        </section>
      </SysCard>

      {impact ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {impact.onOrigin ? <p style={HINT}>{t("systems.variants.impactOnOrigin", { ref: `${impactRef.name}@${impactRef.version}` })}</p> : null}
          <ImpactView
            key={`${impactRef.name}@${impactRef.version}\u0000${impactKey}`}
            name={impactRef.name}
            version={impactRef.version}
            element={{ seccion: impact.seccion, id: impact.id }}
            relations={[]}
            nameOf={(seccion, id) => nameIn(spec, seccion, id)}
            // Este segmento no tiene grafo: el camino dibujado está en la pestaña «Trazabilidad».
            onOpenInGraph={() => toast.info(t("systems.variants.graphInTraceability"))}
            onClose={() => setImpact(null)}
          />
        </div>
      ) : null}

      <SysCard>
        <section aria-label={t("systems.variants.later.section")} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <LaterBaselines view={view} update={update} onPrepare={(v) => void prepare(v)} />

          {saved ? (
            <ResolutionBand tone="info">
              <span>{t("systems.variants.update.saved", { ref: `${name}@${version}`, v: saved.nueva, rev: saved.rev, prepare: t("systems.ws.prepare") })}</span>
            </ResolutionBand>
          ) : null}

          {update.status === "error" ? (
            <FindingList findings={update.findings} title={t("systems.variants.update.proposalFailed", { v: update.target })} />
          ) : null}

          {update.status === "ready" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <h4 style={H4}>
                  {t("systems.variants.update.title", {
                    from: `${update.data.origen.name}@${update.data.origen.version}`,
                    to: `${update.data.nueva.name}@${update.data.nueva.version}`,
                  })}
                </h4>
                <span style={{ marginLeft: "auto" }}>
                  <SysButton variant="ghost" size="compact" onClick={() => setUpdate({ status: "idle" })} disabled={applying}>
                    {t("systems.common.cancel")}
                  </SysButton>
                </span>
              </div>
              <p style={HINT}>{t("systems.variants.update.intro", { ref: `${name}@${version}` })}</p>
              <ThreeWayResolution
                key={update.data.propuesta.proposal_sha256}
                proposal={update.data.propuesta}
                context="variant"
                onApply={(r) => void apply(r)}
                busy={applying}
                serverError={serverError}
                onRebuild={() => void prepare(update.target)}
                applyLabel={t("systems.variants.update.apply")}
                applyBlocked={update.draftRev > 0 && !confirmReplace}
                beforeApply={
                  update.draftRev > 0 ? (
                    <ResolutionBand>
                      <span>
                        {t("systems.variants.update.replaces", {
                          ref: `${name}@${version}`,
                          rev: update.draftRev,
                          date: shortDate(update.draftUpdatedAt),
                        })}
                      </span>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                        <input type="checkbox" checked={confirmReplace} disabled={applying} onChange={(e) => setConfirmReplace(e.target.checked)} />
                        {t("systems.variants.update.confirmReplace")}
                      </label>
                    </ResolutionBand>
                  ) : null
                }
              />
            </div>
          ) : null}
        </section>
      </SysCard>
    </div>
  );
}
