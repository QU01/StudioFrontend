"use client";

// Tarjeta «Intercambio · SysML v2» de la pestaña Trazabilidad (fase 24, 24-17, SYS-62, D-493).
//
// - Carga `GET /{name}/{version}/sysml-coverage` con la máquina de estados de la pestaña (cargando, no
//   disponible con «Reintentar», ilegible): `getSysmlCoverage` da `null` ante 404, 409 `baseline_sin_fecha`
//   o `sysml_requiere_2_0` y la red; `unreadableSysmlCoverage` decide si el informe se puede pintar entero.
// - Dos descargas, el texto SysML v2 (`model.sysml`) y el archivo de proyecto KerML (`model.kpar`), con
//   `downloadSysmlModel`; un fallo es un aviso y los botones se bloquean mientras se descarga.
// - El informe dice con honestidad qué viajó: por familia, exportados, con pérdida de fidelidad y fuera,
//   su estado y su nota; la fila de totales sale de `sysmlCoverageTotals` y, si no cuadra con los totales
//   del servidor, se avisa (T-24-69). Debajo, lo que SysML v2 no puede representar y las notas del
//   informe (p. ej. las formas por confirmar en la implementación piloto, A7).
// - Todo texto del servidor se pinta como texto de React, nunca como HTML.

import { useEffect, useState, type CSSProperties } from "react";
import { Circle, CircleAlert, CircleCheck, CircleX, Contrast, Download, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { downloadSysmlModel, getSysmlCoverage } from "@/lib/systems";
import { sysmlCoverageTotals, unreadableSysmlCoverage } from "@/lib/systemsModel";
import type { SysmlCoverage, SysmlCoverageState } from "@/lib/systemsTypes";
import { Notice } from "@/components/phy/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip, SysButton, SysCard, TONES, type Tone } from "./ui";

const MONO = "var(--quasar-font-mono)";

export interface InterchangeCardProps {
  /** Nombre de registro del sistema. */
  name: string;
  /** Versión publicada (baseline) que se exporta. */
  version: string;
}

type CoverageLoad =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "unreadable"; path: string }
  | { status: "ready"; data: SysmlCoverage };

const STATE_VISUAL: Record<SysmlCoverageState, { tone: Tone; icon: LucideIcon }> = {
  exportado: { tone: "success", icon: CircleCheck },
  con_perdida: { tone: "warning", icon: CircleAlert },
  parcial: { tone: "warning", icon: Contrast },
  fuera: { tone: "error", icon: CircleX },
  sin_elementos: { tone: "neutral", icon: Circle },
};

async function fetchCoverage(name: string, version: string): Promise<CoverageLoad> {
  try {
    const data = await getSysmlCoverage(name, version);
    if (!data) return { status: "unavailable" };
    const why = unreadableSysmlCoverage(data);
    return why === null ? { status: "ready", data } : { status: "unreadable", path: why };
  } catch {
    return { status: "unavailable" };
  }
}

const th: CSSProperties = {
  padding: "8px",
  textAlign: "left",
  fontSize: 12,
  fontWeight: 600,
  color: "var(--ink-muted)",
  borderBottom: "1px solid var(--sys-divider)",
  whiteSpace: "nowrap",
};
const td: CSSProperties = { padding: "8px", verticalAlign: "top", borderBottom: "1px solid var(--sys-divider)" };
const num: CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

/** Exportación SysML v2 de la baseline con su informe de cobertura (D-493). */
export function InterchangeCard({ name, version }: InterchangeCardProps) {
  const t = useT();
  const [load, setLoad] = useState<CoverageLoad>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const [downloading, setDownloading] = useState<"sysml" | "kpar" | null>(null);

  // El «loading» lo pone «Reintentar», no el efecto: sólo se escribe tras el await.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = await fetchCoverage(name, version);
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

  const download = async (kind: "sysml" | "kpar") => {
    if (downloading !== null) return;
    setDownloading(kind);
    try {
      const ok = await downloadSysmlModel(name, version, kind);
      if (!ok) toast.error(t("systems.interchange.downloadFailed", { file: `model.${kind}` }));
    } finally {
      setDownloading(null);
    }
  };

  const heading = (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <h2 style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4, margin: 0 }}>{t("systems.interchange.title")}</h2>
      <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--ink-muted)", margin: 0 }}>
        {load.status === "ready"
          ? t("systems.interchange.standard", { version: load.data.version_norma })
          : t("systems.interchange.subtitle")}
      </p>
    </div>
  );

  let body;
  if (load.status === "loading") {
    body = (
      <div aria-busy="true" aria-label={t("systems.interchange.loading")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Skeleton style={{ height: 16, width: 260 }} />
        <Skeleton style={{ height: 120, width: "100%" }} />
      </div>
    );
  } else if (load.status === "unavailable" || load.status === "unreadable") {
    body = (
      <div role="alert">
        <Notice tone={load.status === "unreadable" ? "err" : "warn"}>
          <span className="flex flex-wrap items-center" style={{ gap: 12 }}>
            <span>
              {load.status === "unreadable"
                ? t("systems.interchange.unreadable", { field: load.path })
                : t("systems.interchange.unavailable")}
            </span>
            <SysButton variant="secondary" size="compact" onClick={retry}>
              {t("systems.common.retry")}
            </SysButton>
          </span>
        </Notice>
      </div>
    );
  } else {
    const c = load.data;
    const totals = sysmlCoverageTotals(c);
    body = (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
          <SysButton
            variant="secondary"
            size="compact"
            icon={Download}
            loading={downloading === "sysml"}
            disabled={downloading !== null}
            onClick={() => void download("sysml")}
          >
            {t("systems.interchange.downloadSysml")}
          </SysButton>
          <SysButton
            variant="secondary"
            size="compact"
            icon={Download}
            loading={downloading === "kpar"}
            disabled={downloading !== null}
            onClick={() => void download("kpar")}
          >
            {t("systems.interchange.downloadKpar")}
          </SysButton>
        </div>

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{t("systems.interchange.coverageHeading")}</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, lineHeight: 1.45 }}>
              <thead>
                <tr>
                  <th style={th}>{t("systems.interchange.cols.family")}</th>
                  <th style={{ ...th, textAlign: "right" }}>{t("systems.interchange.cols.elements")}</th>
                  <th style={{ ...th, textAlign: "right" }}>{t("systems.interchange.cols.exported")}</th>
                  <th style={{ ...th, textAlign: "right" }}>{t("systems.interchange.cols.lossy")}</th>
                  <th style={{ ...th, textAlign: "right" }}>{t("systems.interchange.cols.out")}</th>
                  <th style={th}>{t("systems.interchange.cols.state")}</th>
                  <th style={th}>{t("systems.interchange.cols.note")}</th>
                </tr>
              </thead>
              <tbody>
                {c.familias.map((f) => {
                  const visual = STATE_VISUAL[f.estado];
                  const detalle = Array.isArray(f.fuera_detalle) ? f.fuera_detalle : [];
                  return (
                    <tr key={f.familia}>
                      <td style={td}>
                        <span style={{ fontFamily: MONO, fontSize: 12 }}>{f.familia}</span>
                      </td>
                      <td style={num}>{f.elementos}</td>
                      <td style={num}>{f.exportados}</td>
                      <td style={num}>{f.con_perdida}</td>
                      <td style={num}>{f.fuera}</td>
                      <td style={td}>
                        <StatusChip tone={visual.tone} icon={visual.icon} label={t(`systems.interchange.states.${f.estado}`)} />
                      </td>
                      <td style={{ ...td, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                        {f.nota || t("systems.common.none")}
                        {detalle.length > 0 ? (
                          <details style={{ marginTop: 4 }}>
                            <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--ink-muted)" }}>
                              {t("systems.interchange.outDetail", { n: detalle.length })}
                            </summary>
                            <ul style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: 12 }}>
                              {detalle.map((d, i) => (
                                <li key={`${d.seccion}\u0000${d.id}\u0000${i}`}>
                                  <span style={{ fontFamily: MONO }}>{`${d.seccion}/${d.id}`}</span>
                                  {d.nota ? ` · ${d.nota}` : null}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ fontWeight: 600 }}>
                  <td style={td}>{t("systems.interchange.totals")}</td>
                  <td style={num}>{totals.totals.elementos}</td>
                  <td style={num}>{totals.totals.exportados}</td>
                  <td style={num}>{totals.totals.con_perdida}</td>
                  <td style={num}>{totals.totals.fuera}</td>
                  <td style={td} />
                  <td style={td} />
                </tr>
              </tfoot>
            </table>
          </div>
          {!totals.consistent ? (
            <div role="alert">
              <Notice tone="warn">
                {t("systems.interchange.totalsMismatch", {
                  elementos: c.totales.elementos,
                  exportados: c.totales.exportados,
                  con_perdida: c.totales.con_perdida,
                  fuera: c.totales.fuera,
                  where: totals.mismatches.join(", "),
                })}
              </Notice>
            </div>
          ) : null}
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{t("systems.interchange.notRepresentable")}</h3>
          {c.no_representable.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--ink-muted)", margin: 0 }}>{t("systems.interchange.nothingLeftOut")}</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 13, lineHeight: 1.5 }}>
              {c.no_representable.map((r, i) => (
                <li key={`${String(r.registro)}\u0000${i}`} style={{ overflowWrap: "anywhere" }}>
                  <span style={{ fontFamily: MONO, fontSize: 12 }}>{String(r.registro)}</span>
                  {r.nota ? ` · ${String(r.nota)}` : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {c.notas.length > 0 ? (
          <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{t("systems.interchange.notesHeading")}</h3>
            <ul style={{ margin: 0, paddingLeft: 16, fontSize: 13, lineHeight: 1.5, color: TONES.warning.emphasis?.text }}>
              {c.notas.map((n, i) => (
                <li key={i} style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
                  {n}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <SysCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {heading}
        {body}
      </div>
    </SysCard>
  );
}
