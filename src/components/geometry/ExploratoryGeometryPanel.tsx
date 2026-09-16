"use client";

// ExploratoryGeometryPanel (09-13, 09-UI-SPEC §S4; D-157, RQ-G-3, CAD-13) — panel «Geometría
// exploratoria» del detalle de una corrida: lista los artefactos SUELTOS generados desde nodos
// del árbol del optimizador (`geometry_runs/<run_id>/explore/<node_id>/`, GET …/cad/explore).
//
// Se distingue del CAD ligado (S3) por ESTRUCTURA, no sólo por badge (regla dura de color del
// UI-SPEC): borde DISCONTINUO (dashed, rgba 0.18), `Badge warn` «candidatos sin
// veredicto» + `Badge dim` «fuera del bundle y del reporte», y NUNCA badge de fidelidad, contrato
// de salida ni identificador del bundle. No se renderiza NADA si no hay artefactos exploratorios.
//
// Fila por nodo (12 px): `nodo {id}` citable · `{generator_ref}` · fecha · `Badge` de estado
// (`running` se sondea cada 2 s con `getExploratoryStatus` hasta ok|retained|error) · `Ver`
// (carga `StlViewer` bajo la lista por `exploreArtifactUrl`, guard server-side T-05-02) ·
// `Descargar` por artefacto. Texto del backend (error) como texto React escapado (T-09-12).
// Hotfix 09: el endpoint exige Bearer — el visor recibe una `blob:` URL (`useCadBlobUrl`) y la
// descarga es un botón autenticado (`CadDownloadButton`), nunca un `<a href>` a la URL cruda.
// Traductor único `t` bajo `cad.*` (D-162). Cero hex (RQ-G-5). Kit `components/phy/ui`.

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Cuboid, File } from "lucide-react";
import type { CadArtifact, ExploratoryNode } from "@/lib/cadGenerators";
import {
  cadArtifactFilename,
  exploreArtifactUrl,
  getExploratoryStatus,
  listExploratory,
} from "@/lib/cadGenerators";
import { Badge, Notice, PanelHeader, labelStyle, monoStyle } from "@/components/phy/ui";
import { CadDownloadButton, useCadBlobUrl } from "@/components/cad/CadArtifactDownload";
import { useT } from "@/lib/i18n";

// Visor STL client-only con import dinámico ssr:false (Pitfall 5) — declarado en client component.
const StlViewer = dynamic(() => import("./StlViewer"), { ssr: false });

export interface ExploratoryGeometryPanelProps {
  runId: string;
  /** Cambia tras un 202 de `ExploreCadDialog`: vuelve a listar (y a sondear el nodo nuevo). */
  refreshKey: number;
}

const POLL_INTERVAL_MS = 2000;

const BODY: React.CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  color: "var(--ink-muted)",
  lineHeight: 1.5,
};

const GHOST_BUTTON: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-primary)",
  border: "1px solid var(--surface-3)",
};

/** Id citable (patrón de citación 04/05.1): mono electric con borde inferior punteado. */
const CITABLE: React.CSSProperties = {
  ...monoStyle,
  color: "var(--electric)",
  borderBottom: "1px dotted var(--electric)",
};

function artifactKind(a: CadArtifact): string {
  if (a.kind) return a.kind.toLowerCase();
  return (a.path.split(".").pop() ?? "").toLowerCase();
}

function findStl(artifacts: CadArtifact[]): CadArtifact | null {
  return (
    artifacts.find((a) => a.path.toLowerCase().endsWith(".stl")) ??
    artifacts.find((a) => artifactKind(a) === "stl") ??
    null
  );
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function ExploratoryGeometryPanel({ runId, refreshKey }: ExploratoryGeometryPanelProps) {
  const t = useT();
  const [nodes, setNodes] = useState<ExploratoryNode[] | null>(null);
  const [viewing, setViewing] = useState<{ nodeId: string; filename: string } | null>(null);

  // Lista por nodo — se recarga con `refreshKey` (202 del diálogo).
  useEffect(() => {
    let cancelled = false;
    listExploratory(runId).then((list) => {
      if (!cancelled) setNodes(list);
    });
    return () => {
      cancelled = true;
    };
  }, [runId, refreshKey]);

  // Sondeo de los nodos en curso hasta que el backend diga ok|retained|error.
  const runningIds = useMemo(
    () => (nodes ?? []).filter((n) => n.status === "running").map((n) => n.node_id),
    [nodes],
  );
  const runningKey = runningIds.join("|");
  useEffect(() => {
    if (!runningKey) return;
    const ids = runningKey.split("|");
    let cancelled = false;
    const poll = setInterval(async () => {
      const snaps = await Promise.all(ids.map((id) => getExploratoryStatus(runId, id)));
      if (cancelled) return;
      setNodes((prev) =>
        (prev ?? []).map((n) => {
          const snap = snaps[ids.indexOf(n.node_id)];
          if (!snap || snap.status === "running") return n;
          return {
            ...n,
            status: snap.status,
            artifacts: snap.artifacts ?? n.artifacts,
            error: snap.error ?? null,
            generator_ref: snap.generator_ref ?? n.generator_ref,
            invocation_id: snap.invocation_id ?? n.invocation_id,
            created_at: snap.completed_at ?? snap.started_at ?? n.created_at,
          };
        }),
      );
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [runId, runningKey]);

  // Blob autenticado del STL en visualización (hook ANTES del early return).
  const viewingUrl = viewing ? exploreArtifactUrl(runId, viewing.nodeId, viewing.filename) : null;
  const viewingBlob = useCadBlobUrl(viewingUrl);

  // Sin artefactos exploratorios el panel NO existe (UI-SPEC §Estados S4).
  if (!nodes || nodes.length === 0) return null;

  return (
    <section
      className="flex flex-col gap-4 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px dashed rgba(255,255,255,0.18)" }}
      aria-label={t("cad.explore.panelTitle")}
    >
      {/* Cabecera: encuadre honesto ARRIBA (RQ-G-3), nunca al pie. */}
      <PanelHeader title={t("cad.explore.panelTitle")}>
        <Badge tone="warn">{t("cad.explore.noVerdict")}</Badge>
        <Badge tone="dim">{t("cad.explore.outsideBundle")}</Badge>
      </PanelHeader>
      <p style={BODY}>{t("cad.explore.body")}</p>

      {/* Lista por nodo. */}
      <div className="flex flex-col gap-2">
        {nodes.map((node) => {
          const stl = findStl(node.artifacts ?? []);
          const isViewing = viewing?.nodeId === node.node_id;
          return (
            <div
              key={node.node_id}
              className="flex flex-col gap-2 rounded-lg"
              style={{
                padding: "12px",
                background: "var(--surface-2)",
                border: `1px solid ${isViewing ? "var(--electric)" : "rgba(255,255,255,0.06)"}`,
              }}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <span style={CITABLE} title={node.invocation_id ?? undefined}>
                    {t("cad.explore.nodeLabel", { node: node.node_id })}
                  </span>
                  <span style={monoStyle}>{node.generator_ref ?? "—"}</span>
                  <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                    {fmtDate(node.created_at)}
                  </span>
                  <StatusBadge status={node.status} t={t} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {stl && node.status !== "running" && node.status !== "error" ? (
                    <button
                      type="button"
                      aria-pressed={isViewing}
                      onClick={() =>
                        setViewing(
                          isViewing ? null : { nodeId: node.node_id, filename: cadArtifactFilename(stl.path) },
                        )
                      }
                      className="rounded-lg px-3 py-1.5 transition-colors"
                      style={{
                        ...GHOST_BUTTON,
                        border: `1px solid ${isViewing ? "var(--electric)" : "var(--surface-3)"}`,
                      }}
                    >
                      {t("cad.explore.view")}
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Error literal del backend (texto escapado). */}
              {node.status === "error" && node.error ? (
                <span style={{ ...monoStyle, fontSize: "12px", color: "var(--error)", whiteSpace: "pre-wrap" }}>
                  {t("cad.explore.errorLine", {
                    code: node.error.code ?? "—",
                    message: node.error.message ?? "—",
                  })}
                </span>
              ) : null}

              {/* Artefactos: icono por kind · nombre mono · sha256[:12] · Descargar. */}
              {(node.artifacts ?? []).length > 0 ? (
                <div className="flex flex-col gap-1">
                  {(node.artifacts ?? []).map((a) => {
                    const fname = cadArtifactFilename(a.path);
                    const kind = artifactKind(a);
                    const Icon = kind === "stl" || kind === "step" || kind === "stp" ? Cuboid : File;
                    return (
                      <div key={a.path} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 overflow-hidden">
                          <Icon size={14} style={{ color: "var(--ink-muted)", flexShrink: 0 }} aria-hidden />
                          <span
                            style={{
                              ...monoStyle,
                              color: "var(--ink-primary)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {fname}
                          </span>
                          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                            {kind}
                            {a.sha256 ? (
                              <>
                                {" · "}
                                <span title={a.sha256}>{a.sha256.slice(0, 12)}</span>
                              </>
                            ) : null}
                          </span>
                        </div>
                        {node.status === "retained" ? (
                          <span style={{ ...monoStyle, fontSize: "12px", color: "var(--error)" }}>
                            {t("cad.fromRun.retained")}
                          </span>
                        ) : (
                          <CadDownloadButton
                            url={exploreArtifactUrl(runId, node.node_id, fname)}
                            filename={fname}
                            className="shrink-0 rounded-lg px-3 py-1.5 transition-colors"
                            style={GHOST_BUTTON}
                          >
                            {t("cad.explore.download")}
                          </CadDownloadButton>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Visor STL bajo la lista (Ver). */}
      {viewing && viewingUrl ? (
        <div className="flex flex-col gap-2">
          <span style={labelStyle}>{t("cad.explore.viewing", { node: viewing.nodeId })}</span>
          {viewingBlob.blobUrl ? (
            <StlViewer url={viewingBlob.blobUrl} filename={viewing.filename} height="min(70vh, 720px)" />
          ) : viewingBlob.failed ? (
            <Notice tone="err">{t("cad.viewer.loadError")}</Notice>
          ) : (
            <span style={{ ...monoStyle, fontSize: "12px" }} aria-busy="true">
              {t("cad.viewer.loading")}
            </span>
          )}
        </div>
      ) : null}
      {viewing && !viewingUrl ? <Notice tone="info">{t("cad.explore.noStl")}</Notice> : null}
    </section>
  );
}

function StatusBadge({ status, t }: { status: string; t: (path: string) => string }) {
  if (status === "running") return <Badge tone="warn">{t("cad.explore.statusRunning")}</Badge>;
  if (status === "ok") return <Badge tone="ok">{t("cad.explore.statusOk")}</Badge>;
  if (status === "retained") return <Badge tone="err">{t("cad.fromRun.retained")}</Badge>;
  if (status === "error") return <Badge tone="err">{t("cad.explore.statusError")}</Badge>;
  return <Badge tone="dim">{status}</Badge>;
}

export default ExploratoryGeometryPanel;
