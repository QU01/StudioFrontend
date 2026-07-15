"use client";

// GeometrySection (D-97/D-98/D-104/D-107, 05-UI-SPEC Screen 1) — sección de geometría del
// detalle del run. Orquesta el round-trip visible: selector de backends, acción explícita
// "Generar geometría" post-veredicto (2ª capa; el enforcement duro es server-side, UX-1),
// diálogo de confirmación con costo, polling del estado, visor STL 3D y descarga de artefactos.
//
// El visor three.js se carga con next/dynamic ssr:false DESDE AQUÍ (client component) — el
// import dinámico vive en un Client Component, nunca en un Server Component (Pitfall 5, Next 16).
// Copys de estado EXACTOS del Copywriting Contract del 05-UI-SPEC. Cero hex hardcodeados (RQ-G-5).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type {
  GeometryBackend,
  GeometryInvocation,
  GeometryArtifact,
} from "@/lib/geometry";
import {
  listGeometryBackends,
  listGeometryInvocations,
  getGeometryStatus,
  generateGeometry,
  geometryArtifactUrl,
  artifactFilename,
} from "@/lib/geometry";
import { BackendSelector } from "./BackendSelector";
import { GenerateGeometryDialog } from "./GenerateGeometryDialog";
import { OutputContractPanel } from "./OutputContractPanel";
import { FidelityPanel } from "./FidelityPanel";
import { GeometryCostBreakdown } from "./GeometryCostBreakdown";

// Visor STL client-only con import dinámico ssr:false (Pitfall 5) — declarado en client component.
const StlViewer = dynamic(() => import("./StlViewer"), { ssr: false });

interface GeometrySectionProps {
  runId: string;
  /** 2ª capa (D-98): el candidato recomendado tiene verificación aprobada. El gate duro es server-side. */
  hasApprovedVerdict: boolean;
}

const POLL_INTERVAL_MS = 2000;

/** Nombre del backend de una invocación (objeto en completadas, string mientras corre). */
function invocationBackendName(inv: GeometryInvocation): string | null {
  if (!inv.backend) return null;
  return typeof inv.backend === "string" ? inv.backend : inv.backend.name;
}

/** Encuentra el artefacto STL de una invocación (para el visor). */
function findStlArtifact(inv: GeometryInvocation): GeometryArtifact | null {
  const arts = inv.artifacts ?? [];
  return (
    arts.find((a) => (a.path ?? "").toLowerCase().endsWith(".stl")) ??
    arts.find((a) => (a.kind ?? "").toLowerCase().includes("stl")) ??
    null
  );
}

function fmtElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m} min ${s} s`;
}

export function GeometrySection({ runId, hasApprovedVerdict }: GeometrySectionProps) {
  const [backends, setBackends] = useState<GeometryBackend[]>([]);
  const [selectedBackend, setSelectedBackend] = useState<string | null>(null);
  const [invocations, setInvocations] = useState<GeometryInvocation[]>([]);
  const [activeInvocation, setActiveInvocation] = useState<GeometryInvocation | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const elapsedTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Carga inicial: backends + invocaciones previas del run.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [bs, invs] = await Promise.all([
        listGeometryBackends(),
        listGeometryInvocations(runId),
      ]);
      if (cancelled) return;
      setBackends(bs);
      setSelectedBackend((prev) => prev ?? (bs.length > 0 ? bs[0].name : null));
      setInvocations(invs);
      // La invocación más reciente (orden del backend: sorted) es la que se muestra.
      const latest = invs.length > 0 ? invs[invs.length - 1] : null;
      setActiveInvocation(latest);
    })();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const status = activeInvocation?.status ?? null;
  const isGenerating = status === "running";

  // Cronómetro del tiempo transcurrido mientras genera.
  useEffect(() => {
    if (isGenerating) {
      if (elapsedTimer.current == null) {
        elapsedTimer.current = setInterval(() => setElapsed((e) => e + 1), 1000);
      }
    } else if (elapsedTimer.current != null) {
      clearInterval(elapsedTimer.current);
      elapsedTimer.current = null;
    }
    return () => {
      if (elapsedTimer.current != null) {
        clearInterval(elapsedTimer.current);
        elapsedTimer.current = null;
      }
    };
  }, [isGenerating]);

  // Polling del estado de la invocación activa cada ~2s mientras corre.
  useEffect(() => {
    if (!activeInvocation || activeInvocation.status !== "running") return;
    const invId = activeInvocation.invocation_id;
    let cancelled = false;
    const poll = setInterval(async () => {
      const snap = await getGeometryStatus(runId, invId);
      if (cancelled || !snap) return;
      if (snap.status !== "running") {
        setActiveInvocation(snap);
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [activeInvocation, runId]);

  const selectedBackendObj = useMemo(
    () => backends.find((b) => b.name === selectedBackend) ?? null,
    [backends, selectedBackend],
  );

  // Primera vez con este backend (transparencia del comando, T-05-12).
  const isFirstUseOfBackend = useMemo(
    () => !invocations.some((inv) => invocationBackendName(inv) === selectedBackend),
    [invocations, selectedBackend],
  );

  const handleConfirm = useCallback(
    async (voxelMm: number) => {
      if (!selectedBackend) return;
      setDialogOpen(false);
      setLaunchError(null);
      setElapsed(0);
      const outcome = await generateGeometry(runId, {
        backend: selectedBackend,
        voxel_mm: voxelMm,
      });
      if ("ok" in outcome) {
        const running: GeometryInvocation = {
          invocation_id: outcome.invocation_id,
          status: "running",
          backend: selectedBackend,
          voxel_mm: voxelMm,
        };
        setActiveInvocation(running);
        setInvocations((prev) => [...prev, running]);
      } else if ("gateErrors" in outcome) {
        // Gate D-98 server-side (409): error estructurado, sin reintento automático.
        setLaunchError(
          outcome.gateErrors.map((e) => e.mensaje).join(" · ") ||
            "La geometría requiere un candidato con veredicto aprobado.",
        );
      } else {
        setLaunchError(outcome.error);
      }
    },
    [runId, selectedBackend],
  );

  const ctaDisabled = !hasApprovedVerdict || !selectedBackend || isGenerating;

  return (
    <div
      className="flex flex-col gap-6 rounded-lg p-6"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      {/* Header: título de sección (Orbitron 20px) + badge preliminar + selector. */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <h2
            style={{
              fontFamily: "var(--quasar-font-display)",
              fontSize: "20px",
              fontWeight: 600,
              color: "var(--ink-primary)",
            }}
          >
            Geometría
          </h2>
          <span
            className="inline-flex items-center rounded-full px-3 py-1"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--warning)",
              background: "rgba(245,158,11,0.12)",
              border: "1px solid rgba(245,158,11,0.35)",
            }}
          >
            Candidato preliminar
          </span>
        </div>

        <BackendSelector
          backends={backends}
          selected={selectedBackend}
          onSelect={setSelectedBackend}
        />
      </div>

      {/* Error de lanzamiento (gate 409 estructurado o fallo) — sin reintento automático (D-103). */}
      {launchError ? (
        <div
          className="rounded-lg px-4 py-3"
          style={{
            background: "rgba(239,68,68,0.10)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
          }}
        >
          {launchError}
        </div>
      ) : null}

      {/* Cuerpo por estado. */}
      {isGenerating ? (
        <GeneratingState elapsed={elapsed} />
      ) : status === "ok" || status === "retained" ? (
        <GeneratedState runId={runId} invocation={activeInvocation!} />
      ) : status === "error" ? (
        <ErrorState invocation={activeInvocation!} />
      ) : (
        <EmptyState
          hasApprovedVerdict={hasApprovedVerdict}
          ctaDisabled={ctaDisabled}
          onGenerate={() => setDialogOpen(true)}
        />
      )}

      {/* Diálogo de confirmación HITL de clase costosa. */}
      <GenerateGeometryDialog
        open={dialogOpen}
        runId={runId}
        backend={selectedBackendObj}
        isFirstUse={isFirstUseOfBackend}
        onConfirm={handleConfirm}
        onCancel={() => setDialogOpen(false)}
      />
    </div>
  );
}

// ── Estados ──────────────────────────────────────────────────────────────────

function EmptyState({
  hasApprovedVerdict,
  ctaDisabled,
  onGenerate,
}: {
  hasApprovedVerdict: boolean;
  ctaDisabled: boolean;
  onGenerate: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 py-4">
      {hasApprovedVerdict ? (
        <>
          <h3
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              color: "var(--ink-primary)",
            }}
          >
            Aún no has generado geometría
          </h3>
          <p
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              color: "var(--ink-muted)",
              lineHeight: 1.5,
            }}
          >
            Este candidato tiene veredicto aprobado. Pulsa &lsquo;Generar geometría&rsquo; para
            producir el STL manufacturable vía el Quasar-Bridge.
          </p>
        </>
      ) : (
        <p
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          Genera geometría sólo desde un candidato verificado. Pide la verificación independiente
          en el cockpit del agente.
        </p>
      )}

      <button
        type="button"
        onClick={onGenerate}
        disabled={ctaDisabled}
        title={
          !hasApprovedVerdict
            ? "Requiere un candidato con veredicto aprobado. Ejecuta la verificación independiente primero."
            : undefined
        }
        className="rounded-lg px-4 py-2 text-[13px] font-medium transition-colors"
        style={{
          background: ctaDisabled ? "var(--surface-3)" : "var(--electric)",
          color: ctaDisabled ? "var(--ink-dim)" : "var(--surface-0)",
          border: `1px solid ${ctaDisabled ? "var(--surface-3)" : "var(--electric)"}`,
          cursor: ctaDisabled ? "not-allowed" : "pointer",
        }}
      >
        Generar geometría
      </button>
    </div>
  );
}

function GeneratingState({ elapsed }: { elapsed: number }) {
  return (
    <div className="flex flex-col gap-3 py-4">
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "14px",
          color: "var(--electric)",
        }}
      >
        Generando geometría… ({fmtElapsed(elapsed)})
      </span>
      {/* Barra de progreso indeterminada electric. */}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full"
        style={{ background: "var(--surface-3)" }}
      >
        <div
          className="h-full animate-pulse rounded-full"
          style={{ width: "40%", background: "var(--electric)" }}
        />
      </div>
    </div>
  );
}

function GeneratedState({
  runId,
  invocation,
}: {
  runId: string;
  invocation: GeometryInvocation;
}) {
  const stl = findStlArtifact(invocation);
  const stlFilename = stl ? artifactFilename(stl.path) : undefined;
  const stlUrl = stl
    ? geometryArtifactUrl(runId, invocation.invocation_id, artifactFilename(stl.path))
    : null;
  const artifacts = invocation.artifacts ?? [];
  // Retención honesta (D-103): un paquete retenido NUNCA se ofrece como descargable.
  const isRetained = invocation.status === "retained";

  return (
    <div className="flex flex-col gap-4">
      {/* Layout 2 columnas (gap xl): visor izquierda, contrato/fidelidad/costo/artefactos derecha. */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div>
          {stlUrl ? (
            <StlViewer url={stlUrl} filename={stlFilename} />
          ) : (
            <div
              className="flex items-center justify-center rounded-lg px-6 text-center"
              style={{
                minHeight: "360px",
                background: "var(--surface-0)",
                border: "1px solid rgba(255,255,255,0.06)",
                color: "var(--ink-muted)",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
              }}
            >
              Esta invocación no produjo un STL para visualizar.
            </div>
          )}
        </div>

        {/* Columna derecha: contrato de salida (4 partes/retención/degradación), fidelidad,
            desglose de costo posterior y — sólo si el paquete NO está retenido — descarga de artefactos. */}
        <div className="flex flex-col gap-6">
          <OutputContractPanel invocation={invocation} />
          <FidelityPanel fidelity={invocation.fidelity} />
          <GeometryCostBreakdown runId={runId} />

          {isRetained ? null : (
            <div className="flex flex-col gap-2">
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--ink-dim)",
            }}
          >
            Artefactos
          </span>
          {artifacts.length === 0 ? (
            <span
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                color: "var(--ink-muted)",
              }}
            >
              Sin artefactos en esta invocación.
            </span>
          ) : (
            artifacts.map((a) => {
              const fname = artifactFilename(a.path);
              const href = geometryArtifactUrl(runId, invocation.invocation_id, fname);
              return (
                <div
                  key={a.path}
                  className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
                  style={{
                    background: "var(--surface-2)",
                    border: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <div className="flex flex-col gap-0.5 overflow-hidden">
                    <span
                      style={{
                        fontFamily: "var(--quasar-font-mono)",
                        fontSize: "12px",
                        color: "var(--ink-primary)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {fname}
                    </span>
                    {a.sha256 ? (
                      <span
                        title={a.sha256}
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "12px",
                          color: "var(--ink-dim)",
                        }}
                      >
                        {a.sha256.slice(0, 12)}
                      </span>
                    ) : null}
                  </div>
                  <a
                    href={href}
                    download={fname}
                    className="shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
                    style={{
                      background: "transparent",
                      color: "var(--electric)",
                      border: "1px solid var(--surface-3)",
                    }}
                  >
                    Descargar
                  </a>
                </div>
              );
            })
          )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ErrorState({ invocation }: { invocation: GeometryInvocation }) {
  const err = invocation.error ?? {};
  const code = err.code ?? "";
  const isTimeout = /timeout|tiempo/i.test(String(code)) || /timeout/i.test(String(err.message));
  const message = isTimeout
    ? `El generador excedió el tiempo límite (${
        invocation.duration_s != null ? `${invocation.duration_s} s` : "límite del backend"
      }). El proceso de geometría (PicoGK) es pesado; aumenta el límite o revisa el backend.`
    : `La generación falló: ${code || "sin código"} — ${
        err.message ?? "sin detalle del backend"
      }. El fallo del generador suele ser determinista; revisa el spec del candidato antes de reintentar.`;

  return (
    <div
      className="rounded-lg px-4 py-3"
      style={{
        background: "rgba(239,68,68,0.10)",
        border: "1px solid rgba(239,68,68,0.35)",
        color: "var(--error)",
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "14px",
        lineHeight: 1.5,
      }}
    >
      {message}
    </div>
  );
}
