"use client";

// Catálogo de sistemas (S1 de la vista «Sistemas», D-332, D-334; UI-SPEC §S1 y §Estados
// transversales). Entrada de la vista: cada sistema con su última versión exacta, el chip de
// aprobación, la última campaña y la fecha; al desplegar una fila salen sus versiones de la más
// nueva a la más antigua con su origen (espejo Django) y su chip.
//
// - Datos: `GET /api/systems/catalog` (aprobación leída del registro, última campaña por versión)
//   y el espejo Django sólo para `origen`/`cambios`. Se recargan cada vez que la vista se activa.
// - «Bloqueada en Gn» nunca se inventa: sale de un veredicto evaluado en segundo plano, de uno en
//   uno y sólo con la vista activa (`useVerdictSummaries`, T-17-15), cacheado por sha y campaña.
// - Todo texto del servidor (nombres, ids) se pinta como nodo de texto de React (T-17-14).
// - Acciones: «Abrir» (espacio de trabajo, 17-05), «Copiar para versión nueva» por versión y
//   «Nuevo sistema» en la cabecera y en el estado vacío (formulario de autoría, 17-12).

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, ChevronRight, Circle, CircleAlert, CircleCheck, Plus, Search } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import {
  evaluateVerdict,
  getSystemMirror,
  getSystemsCatalog,
  getVerdictSummary,
  rememberVerdictSummary,
} from "@/lib/systems";
import { formatNumber, summarizeVerdict, type VerdictSummary } from "@/lib/systemsModel";
import type { CatalogSystem, CatalogVersion, MirrorVersion } from "@/lib/systemsTypes";
import { Skeleton } from "@/components/ui/skeleton";
import { FOCUS_RING, StatusChip, SysButton, SysCard } from "./ui";

/** Último sistema abierto (lo escribe el espacio de trabajo; aquí sólo se lee) [C-3]. */
const LAST_OPENED_KEY = "quasar.systems.lastOpened";

const MONO = "var(--quasar-font-mono)";

// ── Chip de aprobación ───────────────────────────────────────────────────────

export type ApprovalChipKind = "approved" | "blockedAt" | "notApproved" | "noCampaign" | "unknown";

/**
 * Tipo de chip de una versión. La aprobación firmada manda; con resumen de veredicto, «Sin campaña»
 * si no evaluó ninguna, «Bloqueada en Gn» si algún gate no está en verde y si no «Sin aprobar»; sin
 * resumen, sólo se distingue si hay o no última campaña. Un registro de aprobaciones alterado no
 * permite decir nada: se pinta «—».
 */
export function approvalChipKind(v: CatalogVersion, summary: VerdictSummary | null): ApprovalChipKind {
  if (v.aprobacion.estado === "registro_alterado") return "unknown";
  if (v.aprobacion.estado === "aprobado") return "approved";
  if (summary) {
    if (!summary.hasCampaign) return "noCampaign";
    if (summary.firstNotGreen) return "blockedAt";
    return "notApproved";
  }
  return v.ultima_campana ? "notApproved" : "noCampaign";
}

// ── Veredictos en segundo plano ──────────────────────────────────────────────

export type VerdictTarget = { name: string; version: string; sha256: string; campaignKey: string };

/** Clave de la caché de resúmenes: cambia sola si cambia la baseline o la campaña. */
export function verdictKey(t: VerdictTarget): string {
  return `${t.name}@${t.version}#${t.sha256}#${t.campaignKey}`;
}

function campaignKeyOf(v: CatalogVersion): string {
  return v.ultima_campana ? `${v.ultima_campana.campaign_id}:${v.ultima_campana.estado}` : "none";
}

function targetOf(name: string, v: CatalogVersion): VerdictTarget {
  return { name, version: v.version, sha256: v.sha256, campaignKey: campaignKeyOf(v) };
}

/** Sólo merece veredicto una versión pendiente de aprobación con alguna campaña (si no, el chip ya es seguro). */
function needsVerdict(v: CatalogVersion): boolean {
  return v.aprobacion.estado === "pendiente" && v.ultima_campana !== null;
}

/**
 * Cola secuencial de veredictos (T-17-15): una sola petición en vuelo, sólo con `active`, sólo
 * para objetivos sin resumen en la caché del módulo. Guarda `summarizeVerdict` con
 * `rememberVerdictSummary` y fuerza un re-render; un fallo deja la versión sin resumen (y no se
 * reintenta mientras viva el componente). Al desactivarse la vista la cola se corta tras la
 * petición en curso. Devuelve un contador que cambia con cada resumen nuevo.
 */
export function useVerdictSummaries(targets: VerdictTarget[], active: boolean): number {
  const [revision, setRevision] = useState(0);
  const inflight = useRef<Promise<void>>(Promise.resolve());
  const failed = useRef(new Set<string>());
  // Montado: un resumen que llega tras cancelar la ejecución (cambiaron los objetivos) también
  // re-renderiza, porque la ejecución nueva lo encuentra en la caché y no lo haría (WR-07).
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const run = async () => {
      for (const target of targets) {
        if (cancelled) return;
        const key = verdictKey(target);
        if (getVerdictSummary(key) !== undefined || failed.current.has(key)) continue;
        const request = evaluateVerdict(target.name, target.version).then(
          (res) => {
            if ("ok" in res) rememberVerdictSummary(key, summarizeVerdict(res.verdict));
            else failed.current.add(key);
          },
          () => {
            failed.current.add(key);
          },
        );
        // Una cola nueva (p. ej. al desplegar otra fila) espera a esta petición antes de empezar.
        inflight.current = request;
        await request;
        if (mounted.current) setRevision((n) => n + 1);
      }
    };
    void inflight.current.then(run);
    return () => {
      cancelled = true;
    };
  }, [targets, active]);

  return revision;
}

// ── Utilidades ───────────────────────────────────────────────────────────────

/** Minúsculas y sin diacríticos, para buscar sin distinguir mayúsculas ni acentos. */
function fold(s: string): string {
  return s.toLocaleLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function latestVersion(s: CatalogSystem): CatalogVersion | null {
  return s.versiones.find((v) => !v.retired) ?? s.versiones[0] ?? null;
}

function readLastOpened(): string | null {
  try {
    return window.localStorage.getItem(LAST_OPENED_KEY);
  } catch {
    return null;
  }
}

function writeLastOpened(name: string): void {
  try {
    window.localStorage.setItem(LAST_OPENED_KEY, name);
  } catch {
    // Sin almacenamiento (modo privado o cuota): sólo se pierde el despliegue al volver.
  }
}

// ── Vista ────────────────────────────────────────────────────────────────────

type CatalogState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; systems: CatalogSystem[]; mirror: Map<string, MirrorVersion> };

export function CatalogView({
  active,
  onOpen,
  onNew,
  onCopy,
}: {
  active: boolean;
  /** Abre el espacio de trabajo de esa versión exacta (D-332). */
  onOpen: (name: string, version: string) => void;
  /** Abre el formulario de autoría vacío (D-334). */
  onNew: () => void;
  /** Abre el formulario precargado con esa versión para preparar la siguiente (D-334). */
  onCopy: (name: string, version: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [state, setState] = useState<CatalogState>({ phase: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const restored = useRef(false);

  // Carga al activarse (y con «Reintentar»). Sin setState síncrono en el cuerpo del efecto.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const [systems, mirror] = await Promise.all([getSystemsCatalog(), getSystemMirror()]);
      if (cancelled) return;
      if (systems === null) {
        setState({ phase: "error" });
        return;
      }
      setState({ phase: "ready", systems, mirror });
      if (!restored.current) {
        restored.current = true;
        const last = readLastOpened();
        if (last && systems.some((s) => s.name === last)) setExpanded(new Set([last]));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, reloadTick]);

  const systems = useMemo(() => (state.phase === "ready" ? state.systems : []), [state]);

  const targets = useMemo(() => {
    const out: VerdictTarget[] = [];
    const seen = new Set<string>();
    const push = (name: string, v: CatalogVersion) => {
      if (!needsVerdict(v)) return;
      const tg = targetOf(name, v);
      const k = verdictKey(tg);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(tg);
    };
    for (const s of systems) {
      const latest = latestVersion(s);
      if (latest && !latest.retired) push(s.name, latest);
    }
    for (const s of systems) {
      if (expanded.has(s.name)) for (const v of s.versiones) push(s.name, v);
    }
    return out;
  }, [systems, expanded]);

  // El contador sólo provoca el re-render; el resumen se lee de la caché del módulo al pintar.
  useVerdictSummaries(targets, active);

  const summaryOf = (name: string, v: CatalogVersion): VerdictSummary | null =>
    getVerdictSummary(verdictKey(targetOf(name, v))) ?? null;

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return systems;
    return systems.filter((s) => fold(s.name).includes(q) || (s.nombre !== null && fold(s.nombre).includes(q)));
  }, [systems, query]);

  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const formatDate = (iso: string | null): string => {
    if (!iso) return t("systems.common.none");
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? t("systems.common.none") : dateFmt.format(d);
  };

  const toggle = (name: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const retry = () => {
    setState({ phase: "loading" });
    setReloadTick((n) => n + 1);
  };

  const campaignText = (v: CatalogVersion | null): string => {
    const c = v?.ultima_campana;
    if (!c) return t("systems.common.none");
    const tail =
      c.estado === "no_convergió"
        ? t("systems.catalog.diagnostic")
        : t("systems.catalog.iterations", { n: formatNumber(c.iteraciones, locale, 0) });
    return `${c.campaign_id} · ${tail}`;
  };

  const renderChip = (name: string, v: CatalogVersion) => {
    const kind = approvalChipKind(v, summaryOf(name, v));
    switch (kind) {
      case "approved":
        return <StatusChip tone="success" icon={CircleCheck} label={t("systems.approval.approved")} />;
      case "blockedAt":
        return (
          <StatusChip
            tone="warning"
            icon={CircleAlert}
            label={t("systems.approval.blockedAt", { gate: summaryOf(name, v)?.firstNotGreen ?? "" })}
          />
        );
      case "notApproved":
        return <StatusChip tone="neutral" icon={Circle} label={t("systems.approval.notApproved")} />;
      case "noCampaign":
        return <StatusChip tone="neutral" icon={Circle} label={t("systems.approval.noCampaign")} />;
      default:
        return <span style={{ color: "var(--ink-dim)", fontSize: 14 }}>{t("systems.common.none")}</span>;
    }
  };

  const originText = (name: string, v: CatalogVersion): string | null => {
    const row = state.phase === "ready" ? state.mirror.get(`${name}@${v.version}`) : undefined;
    if (!row) return null;
    const origen = row.metadata.origen;
    if (!origen) return t("systems.catalog.originScratch");
    const n = row.metadata.cambios;
    return t("systems.catalog.originCopied", {
      v: origen.version,
      n: typeof n === "number" ? formatNumber(n, locale, 0) : t("systems.common.none"),
    });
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
    verticalAlign: "middle",
  };

  return (
    <div style={{ maxWidth: 1240, margin: "0 auto", padding: "32px 40px 48px", display: "flex", flexDirection: "column", gap: 24 }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 720 }}>
          <h1
            style={{
              margin: 0,
              fontFamily: "var(--quasar-font-display)",
              fontSize: 20,
              fontWeight: 600,
              lineHeight: 1.2,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--ink-primary)",
            }}
          >
            {t("systems.catalog.title")}
          </h1>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
            {t("systems.catalog.subtitle")}
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <label style={{ position: "relative", display: "inline-flex", alignItems: "center", minWidth: 260 }}>
            <Search
              size={16}
              strokeWidth={1.5}
              aria-hidden
              style={{ position: "absolute", left: 12, color: "var(--ink-dim)", pointerEvents: "none" }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("systems.catalog.search")}
              aria-label={t("systems.catalog.search")}
              className={FOCUS_RING}
              style={{
                width: "100%",
                height: 44,
                padding: "0 12px 0 36px",
                borderRadius: 8,
                border: "1px solid var(--sys-control-border)",
                background: "var(--surface-1)",
                color: "var(--ink-primary)",
                fontSize: 14,
                lineHeight: 1.5,
              }}
            />
          </label>
          <SysButton variant="primary" icon={Plus} onClick={onNew}>
            {t("systems.catalog.new")}
          </SysButton>
        </div>
      </header>

      {state.phase === "loading" ? (
        <SysCard>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }} aria-busy="true" aria-label={t("systems.common.loading")}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} style={{ height: 56 }} />
            ))}
          </div>
        </SysCard>
      ) : state.phase === "error" ? (
        <SysCard borderColor="rgba(239,68,68,0.5)">
          <div role="alert" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#F87171" }}>{t("systems.catalog.error")}</p>
            <SysButton variant="secondary" onClick={retry}>
              {t("systems.common.retry")}
            </SysButton>
          </div>
        </SysCard>
      ) : systems.length === 0 ? (
        <SysCard>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "48px 0", textAlign: "center" }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: "var(--ink-primary)" }}>
              {t("systems.catalog.emptyTitle")}
            </h2>
            <p style={{ margin: 0, maxWidth: 520, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
              {t("systems.catalog.emptyBody")}
            </p>
            <SysButton variant="primary" icon={Plus} onClick={onNew} style={{ marginTop: 8 }}>
              {t("systems.catalog.new")}
            </SysButton>
          </div>
        </SysCard>
      ) : filtered.length === 0 ? (
        <SysCard>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--ink-muted)" }}>
              {t("systems.catalog.noMatch", { q: query.trim() })}
            </p>
            <SysButton variant="secondary" size="compact" onClick={() => setQuery("")}>
              {t("systems.catalog.clear")}
            </SysButton>
          </div>
        </SysCard>
      ) : (
        <SysCard padding={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 880, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...th, width: 52 }} aria-hidden />
                <th style={th}>{t("systems.catalog.cols.system")}</th>
                <th style={th}>{t("systems.catalog.cols.latestVersion")}</th>
                <th style={th}>{t("systems.catalog.cols.approval")}</th>
                <th style={th}>{t("systems.catalog.cols.latestCampaign")}</th>
                <th style={th}>{t("systems.catalog.cols.updated")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => {
                const latest = latestVersion(s);
                const open = expanded.has(s.name);
                const label = s.nombre ?? s.name;
                const Chevron = open ? ChevronDown : ChevronRight;
                return (
                  <Fragment key={s.name}>
                    <tr
                      onClick={() => toggle(s.name)}
                      style={{ cursor: "pointer", background: open ? "var(--surface-2)" : undefined }}
                    >
                      <td style={{ ...td, paddingRight: 0 }}>
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={t("systems.catalog.expand", { name: label })}
                          className={`inline-flex items-center justify-center ${FOCUS_RING}`}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 8,
                            border: "none",
                            background: "transparent",
                            color: "var(--ink-muted)",
                            cursor: "pointer",
                          }}
                        >
                          <Chevron size={16} strokeWidth={1.5} aria-hidden />
                        </button>
                      </td>
                      <td style={td}>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <span style={{ fontWeight: 600, color: "var(--ink-primary)" }}>{label}</span>
                          <span style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)" }}>{s.name}</span>
                        </div>
                      </td>
                      <td style={{ ...td, fontFamily: MONO, color: "var(--ink-primary)" }}>
                        {latest ? latest.version : t("systems.common.none")}
                      </td>
                      <td style={td}>{latest ? renderChip(s.name, latest) : t("systems.common.none")}</td>
                      <td style={{ ...td, fontFamily: MONO, color: "var(--ink-muted)" }}>{campaignText(latest)}</td>
                      <td style={{ ...td, color: "var(--ink-muted)", whiteSpace: "nowrap" }}>
                        {formatDate(latest?.published_at ?? null)}
                      </td>
                    </tr>
                    {open ? (
                      <tr style={{ background: "var(--surface-2)" }}>
                        <td colSpan={6} style={{ ...td, padding: "4px 16px 12px 48px" }}>
                          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" }}>
                            {s.versiones.map((v) => {
                              const origin = originText(s.name, v);
                              return (
                                <li
                                  key={v.version}
                                  style={{
                                    display: "flex",
                                    flexWrap: "wrap",
                                    alignItems: "center",
                                    gap: 12,
                                    padding: "8px 0",
                                    borderTop: "1px solid var(--sys-divider)",
                                  }}
                                >
                                  <span style={{ fontFamily: MONO, fontSize: 14, color: "var(--ink-primary)", minWidth: 96 }}>
                                    {v.version}
                                  </span>
                                  <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-dim)", minWidth: 96 }}>
                                    {formatDate(v.published_at)}
                                  </span>
                                  {origin ? (
                                    <span style={{ fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>{origin}</span>
                                  ) : null}
                                  {renderChip(s.name, v)}
                                  <SysButton
                                    variant="secondary"
                                    size="compact"
                                    style={{ marginLeft: "auto" }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      writeLastOpened(s.name);
                                      onOpen(s.name, v.version);
                                    }}
                                  >
                                    {t("systems.catalog.open")}
                                  </SysButton>
                                  <SysButton
                                    variant="secondary"
                                    size="compact"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      writeLastOpened(s.name);
                                      onCopy(s.name, v.version);
                                    }}
                                  >
                                    {t("systems.catalog.copy")}
                                  </SysButton>
                                </li>
                              );
                            })}
                          </ul>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </SysCard>
      )}

      <p style={{ margin: 0, fontSize: 12, fontWeight: 400, lineHeight: 1.4, color: "var(--ink-dim)" }}>
        {t("systems.catalog.footnote")}
      </p>
    </div>
  );
}
