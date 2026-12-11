"use client";

// GeometryStage (08-13, UI-SPEC §S2.7, D-131/D-98/D-102/D-103) — etapa 5 ·
// Geometría, genérica para los diez modelos. Cuatro estados EXCLUYENTES y
// siempre explícitos:
//   - `not_supported`  → `Notice info` con la causa, sin CTA (Phy-HL);
//   - `missing_cad` → CTA deshabilitado + `Notice warn` con la causa exacta y el
//     comando de instalación de CadQuery en bloque mono SELECCIONABLE (se copia a
//     mano, jamás se ejecuta desde aquí — la etapa se declara, no se repara, D-130);
//   - requiere veredicto (D-98) → CTA deshabilitado con el tooltip verbatim del
//     05-UI-SPEC; el enforcement duro es el 409 del servidor;
//   - disponible → `tolerancia [mm]` + CTA electric `Generar geometría` + la cadena
//     `θ verificado → contrato … → {generador} (CAD de Studio)`. El generador es B-rep:
//     entrega STL y STEP por pieza, y se puede abrir como borrador en la vista CAD.
// `FidelityBadge` (05, D-102) recuerda que la geometría es una aproximación
// imprimible que DESVÍA del óptimo verificado: badge `--warning`, nunca
// `--success`. Sin reintento automático (D-103): un fallo se declara con código y
// mensaje y el humano decide. El STL >50 MB avisa antes de cargar (T-08-47).
// `reason`, `remedy_command`, `error.message` y `log` son texto React escapado.

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type {
  PhyGeometryInvocation,
  PhyGeometryStatus,
  PhyRunSnapshot,
  PhySchema,
} from "@/lib/phyModels";
import {
  phyArtifactUrl,
  generatePhyGeometry,
  getPhyGeometry,
  listPhyGeometry,
  openPhyGeometryDraft,
} from "@/lib/phyModels";
import { openInCad } from "@/stores/cadNavigation";
import { FidelityBadge } from "../../geometry/FidelityBadge";
import { Badge, Notice, PanelHeader, inputStyle, labelStyle, monoStyle } from "../ui";
import { ArtifactLink, BUTTON_CLASS, HAIRLINE, fmtBytes, fmtDuration } from "./common";
import { CfdMeshPanel } from "./CfdMeshPanel";

// Visor STL client-only con import dinámico ssr:false (Next 16): el MISMO visor
// que usan Phy-CC y Phy-RP (sin cambios, D-134).
const StlViewer = dynamic(() => import("@/components/geometry/StlViewer"), {
  ssr: false,
});

const POLL_INTERVAL_MS = 2000;
const BIG_STL_BYTES = 50 * 1024 * 1024;
/** Cotas del router genérico: tolerancia lineal de teselado del STL. */
const TOL_MIN_MM = 0.005;
const TOL_MAX_MM = 5;
const TOL_DEFAULT_MM = 0.1;

export type GeometryStageStatus = "idle" | "running" | "ok" | "error" | "unavailable";

export interface GeometryStageProps {
  modelId: string;
  modelName: string;
  runId: string;
  run: PhyRunSnapshot;
  schema: PhySchema;
  active: boolean;
  /**
   * Gate D-98 en la UI. Los CLIs Phy no producen un veredicto propio, así que el
   * contenedor lo deriva de `run.status === "done"` con θ; el enforcement duro es
   * el 409 server-side.
   */
  verdictOk: boolean;
  /** Estado agregado de la etapa para el riel (complete / degraded / pending). */
  onStatus?: (status: GeometryStageStatus) => void;
}

export function GeometryStage({
  modelId,
  modelName,
  runId,
  run,
  schema,
  active,
  verdictOk,
  onStatus,
}: GeometryStageProps) {
  const geometry = schema.geometry ?? null;
  const [tolerance, setTolerance] = useState(() =>
    String(geometry?.tolerance_mm_default ?? TOL_DEFAULT_MM),
  );
  const [openingDraft, setOpeningDraft] = useState(false);
  const [invocation, setInvocation] = useState<PhyGeometryInvocation | null>(null);
  // 409 tardío: el estado sin CadQuery que devolvió el POST manda sobre el schema.
  const [unavailable, setUnavailable] = useState<PhyGeometryStatus | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [partOverride, setPartOverride] = useState<string | null>(null);

  const status: PhyGeometryStatus | null = unavailable ?? geometry;
  const state = status?.state ?? "available";
  const notSupported = state === "not_supported";
  const missing = state === "missing_cad";
  const isGenerating = invocation?.status === "running";
  const invocationId = invocation?.invocation_id;
  const invocationStatus = invocation?.status;

  // Invocaciones previas de la corrida (disco = verdad): la más reciente. Así
  // reabrir una corrida restaura su geometría (D-136).
  useEffect(() => {
    if (!active || notSupported) return;
    let cancelled = false;
    (async () => {
      const invs = await listPhyGeometry(modelId, runId);
      if (cancelled) return;
      setInvocation(invs.length > 0 ? invs[invs.length - 1] : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, modelId, runId, notSupported]);

  // Cronómetro + polling mientras genera.
  useEffect(() => {
    if (!active || !invocationId || invocationStatus !== "running") return;
    const invId = invocationId;
    let cancelled = false;
    let failures = 0;
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    let poll: ReturnType<typeof setTimeout>;
    const check = async () => {
      const snap = await getPhyGeometry(modelId, runId, invId);
      if (cancelled) return;
      if (!snap) {
        failures += 1;
        if (failures >= 3) setPollError("No se puede comprobar el estado de la geometría. Verifica la conexión con el backend.");
      } else {
        failures = 0;
        setPollError(null);
        setInvocation(snap);
        if (typeof snap.created_at === "string") {
          const started = Date.parse(snap.created_at);
          if (Number.isFinite(started)) setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000)));
        }
        if (snap.status !== "running") return;
      }
      poll = setTimeout(check, POLL_INTERVAL_MS);
    };
    void check();
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(poll);
    };
  }, [active, invocationId, invocationStatus, modelId, runId]);

  // Estado agregado para el riel.
  useEffect(() => {
    if (!onStatus) return;
    onStatus(
      notSupported
        ? "idle"
        : missing
          ? "unavailable"
          : invocation?.status === "ok"
            ? "ok"
            : invocation?.status === "error"
              ? "error"
              : invocation?.status === "running"
                ? "running"
                : "idle",
    );
  }, [onStatus, notSupported, missing, invocation?.status]);

  // Piezas STL de la invocación, de la más LIGERA a la más pesada: el ensamblaje
  // puede pesar >100 MB y no se abre sin que el usuario lo pida.
  const stlParts = useMemo(() => {
    const arts = invocation?.status === "ok" ? (invocation.artifacts ?? []) : [];
    return arts
      .filter((a) => a.filename.toLowerCase().endsWith(".stl"))
      .slice()
      .sort((a, b) => a.size_bytes - b.size_bytes);
  }, [invocation]);

  const selectedPart = useMemo(() => {
    if (partOverride && stlParts.some((p) => p.path === partOverride)) return partOverride;
    return stlParts[0]?.path ?? null;
  }, [partOverride, stlParts]);

  // La pieza seleccionada va al visor por su URL DIRECTA (endpoint público, ejecución local):
  // `STLLoader` la lee como ArrayBuffer. Antes se descargaba entera como `blob:` y Chrome
  // fallaba al materializar blobs de cientos de MB (`ERR_FAILED 200 (OK)`, 2026-09-18) aunque
  // el enlace directo descargara sin problema; el CSV de 98 bytes pasaba y el STL de 146 MB no.
  const viewer = useMemo(() => {
    if (!selectedPart) return null;
    const stl = stlParts.find((p) => p.path === selectedPart);
    if (!stl) return null;
    return { url: phyArtifactUrl(modelId, runId, stl.path), file: stl.filename.replace(/\.stl$/i, ""), path: stl.path };
  }, [selectedPart, stlParts, modelId, runId]);

  // Mientras se genera otra pieza el visor se desmonta (su geometría, >100 MB, quedaría retenida).
  const viewerUrl = viewer && !isGenerating ? viewer.url : null;
  const viewerFile = viewer ? viewer.file : null;

  const toleranceMm = parseFloat(tolerance);
  const toleranceError =
    !Number.isFinite(toleranceMm) || toleranceMm < TOL_MIN_MM || toleranceMm > TOL_MAX_MM
      ? `fuera de rango: ${TOL_MIN_MM}–${TOL_MAX_MM} mm`
      : null;

  const handleGenerate = useCallback(async () => {
    setGenError(null);
    setElapsed(0);
    setPartOverride(null);
    if (toleranceError) {
      setGenError(`La tolerancia está ${toleranceError}.`);
      return;
    }
    const outcome = await generatePhyGeometry(modelId, runId, toleranceMm);
    if (outcome === null) {
      setGenError("No se pudo contactar el backend. Verifica que esté activo.");
      return;
    }
    if ("unavailable" in outcome) {
      setUnavailable(outcome.unavailable);
      return;
    }
    if ("errors" in outcome) {
      setGenError(outcome.errors.map((e) => `${e.campo}: ${e.mensaje}`).join(" · "));
      return;
    }
    setInvocation({ invocation_id: outcome.invocation_id, status: "running", voxel_mm: 0, tolerance_mm: toleranceMm });
  }, [modelId, runId, toleranceMm, toleranceError]);

  // Abre el generador con el contrato de esta corrida como borrador en la vista CAD.
  const handleOpenInCad = useCallback(async () => {
    setGenError(null);
    setOpeningDraft(true);
    const draftId = await openPhyGeometryDraft(modelId, runId);
    setOpeningDraft(false);
    if (draftId) openInCad({ kind: "draft", draftId });
    else setGenError("No se pudo abrir la geometría en el CAD de Studio.");
  }, [modelId, runId]);

  // ── Cabecera común a los cuatro estados ────────────────────────────────────
  const backendName = invocation?.backend ?? null;
  const contract = invocation?.contract ?? geometry?.contract ?? null;
  const material = typeof invocation?.material === "string" ? invocation.material : null;
  const coolant = typeof invocation?.coolant === "string" ? invocation.coolant : null;
  // Geometría FIJA aprobada (phy-rp/2.0: bell V6, aerospike V2): el backend la
  // declara en `architecture`; el θ no la redimensiona y no hay veredicto térmico.
  const architecture =
    typeof invocation?.architecture === "string" ? invocation.architecture : null;
  const dfmCount =
    typeof invocation?.dfm_count === "number"
      ? invocation.dfm_count
      : Array.isArray(invocation?.dfm_applied)
        ? (invocation.dfm_applied as unknown[]).length
        : undefined;

  const header = (
    <PanelHeader title="5 · Geometría">
      <Badge tone="warn">candidato preliminar</Badge>
      {!notSupported ? (
        <FidelityBadge
          voxelMm={0}
          tessellationMm={
            typeof invocation?.tolerance_mm === "number"
              ? invocation.tolerance_mm
              : Number.isFinite(toleranceMm)
                ? toleranceMm
                : undefined
          }
          dfmCount={dfmCount}
        />
      ) : null}
      {notSupported ? <Badge tone="dim">no aplica</Badge> : null}
      {missing ? <Badge tone="warn">deshabilitada en esta máquina</Badge> : null}
      {backendName ? <Badge tone="dim">{backendName}</Badge> : null}
      {contract ? <Badge tone="dim">{contract}</Badge> : null}
      {architecture ? <Badge tone="dim">{architecture}</Badge> : null}
      {coolant ? <Badge tone="dim">refrigerante {coolant}</Badge> : null}
      {material ? <Badge tone="dim">{material}</Badge> : null}
    </PanelHeader>
  );

  // ── Estado 3: sin capa de geometría ────────────────────────────────────────
  if (notSupported) {
    return (
      <>
        {header}
        <Notice tone="info">
          {status?.reason ??
            `${modelName} no genera geometría. Las demás etapas funcionan completas.`}
        </Notice>
        <CfdMeshPanel modelId={modelId} runId={runId} verdictOk={verdictOk} active={active} />
      </>
    );
  }

  const ctaDisabled = missing || !verdictOk || isGenerating;
  const ctaTitle = missing
    ? (status?.reason ?? `${modelName} no puede generar geometría en esta máquina.`)
    : !verdictOk
      ? "Requiere un candidato con veredicto aprobado. Ejecuta la verificación independiente primero."
      : isGenerating
        ? "Generación en curso"
        : "Genera la aproximación imprimible del candidato";

  return (
    <>
      {header}

      {/* Estado 2: sin CadQuery — se declara con causa y comando de instalación. */}
      {missing ? (
        <Notice tone="warn">
          {status?.reason ?? `${modelName} no puede generar geometría en esta máquina.`}
          {status?.remedy_command ? (
            <code
              className="mt-2 block select-text rounded-md px-3 py-2"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: "var(--ink-primary)",
                background: "var(--surface-0)",
                border: HAIRLINE,
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {status.remedy_command}
            </code>
          ) : null}
          {status?.note ? `\n${status.note}` : ""}
          {"\n"}El resto del flujo (spec, optimización, árbol y reporte) funciona sin él.
        </Notice>
      ) : null}

      {architecture?.startsWith("printable-") ? (
        <Notice tone="info">
          Geometría imprimible <code style={monoStyle}>{architecture}</code>: una sola pieza
          construida con PicoGK. El θ del optimizador no la redimensiona; la refrigeración que
          se indica es la de esta pieza en el punto de la corrida. Validación funcional y
          liberación de fabricación pendientes.
        </Notice>
      ) : architecture ? (
        <Notice tone="info">
          Geometría fija aprobada <code style={monoStyle}>{architecture}</code>: el θ del
          optimizador no la redimensiona y sus resultados térmicos no la validan. Validación
          funcional y liberación de fabricación pendientes.
        </Notice>
      ) : null}
      {/* Aviso térmico / de factibilidad física: un STL imposible se ve igual de
          bien que uno válido. Se generaliza al campo que cada backend declare. */}
      {invocation?.thermally_feasible === false ? (
        <Notice tone="err">
          La refrigeración no cierra con este diseño
          {typeof invocation.T_wg_max_K === "number"
            ? `: la pared alcanza ≈ ${Math.round(invocation.T_wg_max_K)} K`
            : ""}
          {material ? `, por encima del límite del ${material}` : ""}. La pieza es
          geométricamente válida pero NO es un candidato imprimible — revisa el refrigerante y
          el material antes de fabricar nada.
        </Notice>
      ) : null}
      {Array.isArray(invocation?.warnings) && invocation.warnings.length ? (
        <Notice tone="err">
          {(invocation.warnings as unknown[]).map((w, i) => (
            <div key={i}>{String(w)}</div>
          ))}
        </Notice>
      ) : null}

      {/* Estados 1 y 4: CTA (deshabilitado sin veredicto o sin CadQuery). */}
      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex flex-col gap-1.5" style={{ width: "160px" }}>
          <label htmlFor={`phy-tolerance-${runId}`} style={labelStyle}>
            tolerancia [mm]
          </label>
          <input
            id={`phy-tolerance-${runId}`}
            type="number"
            step="0.05"
            min={TOL_MIN_MM}
            max={TOL_MAX_MM}
            value={tolerance}
            disabled={missing}
            onChange={(e) => setTolerance(e.target.value)}
            aria-invalid={Boolean(toleranceError)}
            style={{ ...inputStyle, borderColor: toleranceError ? "var(--error)" : undefined }}
          />
          <span style={{ ...monoStyle, fontSize: "11px", color: toleranceError ? "var(--error)" : "var(--ink-dim)" }}>
            {toleranceError ?? `${TOL_MIN_MM} – ${TOL_MAX_MM} mm`}
          </span>
        </div>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={ctaDisabled}
          title={ctaTitle}
          className={`${BUTTON_CLASS} px-5 py-2.5 text-[13px] ${
            ctaDisabled ? "cursor-not-allowed" : "cursor-pointer"
          }`}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontWeight: 500,
            background: ctaDisabled ? "var(--surface-3)" : "var(--electric)",
            color: ctaDisabled ? "var(--ink-dim)" : "var(--surface-0)",
            border: `1px solid ${ctaDisabled ? "var(--surface-3)" : "var(--electric)"}`,
            cursor: isGenerating ? "wait" : ctaDisabled ? "not-allowed" : "pointer",
          }}
        >
          {isGenerating ? "Generando…" : "Generar geometría"}
        </button>
        <button
          type="button"
          onClick={handleOpenInCad}
          disabled={ctaDisabled || openingDraft}
          title="Abre el generador con el contrato de esta corrida como borrador en la vista CAD"
          className={`${BUTTON_CLASS} px-4 py-2.5 text-[13px]`}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            color: ctaDisabled ? "var(--ink-dim)" : "var(--ink-primary)",
            background: "var(--surface-0)",
            border: "1px solid rgba(255,255,255,0.10)",
            cursor: ctaDisabled || openingDraft ? "not-allowed" : "pointer",
          }}
        >
          {openingDraft ? "Abriendo…" : "Abrir en CAD"}
        </button>
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          θ verificado → contrato {contract ?? "del modelo"} → {backendName ?? geometry?.generator ?? "generador"}{" "}
          (CAD de Studio)
        </span>
      </div>
      {!verdictOk && !missing ? (
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          Requiere un candidato con veredicto aprobado. Ejecuta la verificación independiente
          primero.
        </span>
      ) : null}

      {genError ? <Notice tone="err">{genError}</Notice> : null}
      {pollError && isGenerating ? <Notice tone="warn">{pollError}</Notice> : null}

      {isGenerating ? (
        <div className="flex flex-col gap-3 py-2">
          <span style={{ ...monoStyle, fontSize: "14px", color: "var(--electric)" }}>
            {pollError ? "Estado de generación sin confirmar" : "Generando geometría…"} ({elapsed} s)
          </span>
          {Array.isArray(invocation?.progress_log) && invocation.progress_log.length ? (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap" style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
              {invocation.progress_log.map(String).join("\n")}
            </pre>
          ) : null}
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
      ) : null}

      {/* Fallo: código + mensaje, sin reintento automático (D-103). */}
      {invocation?.status === "error" ? (
        <Notice tone="err">
          {invocation.error?.code === "interrupted"
            ? invocation.error.message
            : invocation.error?.code === "timeout"
            ? `El generador excedió el tiempo límite (${
                typeof invocation.duration_s === "number"
                  ? fmtDuration(invocation.duration_s)
                  : (invocation.error?.message ?? "sin detalle")
              }).`
            : `La generación falló: ${invocation.error?.code ?? "sin código"} — ${
                invocation.error?.message ?? "sin detalle del backend"
              }. El fallo del generador suele ser determinista; revisa el candidato antes de reintentar.`}
        </Notice>
      ) : null}

      {invocation?.status === "ok" ? (
        <div className="flex flex-col gap-6">
          {Array.isArray(invocation.notes) && invocation.notes.length ? (
            <Notice tone="warn">
              {(invocation.notes as unknown[]).map((n, i) => (
                <div key={i}>{String(n)}</div>
              ))}
            </Notice>
          ) : null}
          {stlParts.length > 1 ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span style={labelStyle}>pieza</span>
              {stlParts.map((p) => {
                const isSel = selectedPart === p.path;
                const mb = p.size_bytes / (1024 * 1024);
                return (
                  <button
                    key={p.path}
                    type="button"
                    onClick={() => setPartOverride(p.path)}
                    aria-pressed={isSel}
                    className={BUTTON_CLASS}
                    style={{
                      ...monoStyle,
                      fontSize: "12px",
                      color: "var(--ink-primary)",
                      background: isSel ? "var(--surface-2)" : "var(--surface-0)",
                      border: `1px solid ${isSel ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                      cursor: "pointer",
                    }}
                  >
                    {p.filename.replace(/\.stl$/i, "")}{" "}
                    <span style={{ color: mb > 50 ? "var(--warning)" : "var(--ink-dim)" }}>
                      {mb.toFixed(1)} MB
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {selectedPart &&
          (stlParts.find((p) => p.path === selectedPart)?.size_bytes ?? 0) > BIG_STL_BYTES ? (
            <Notice tone="warn">
              Esta pieza supera los 50 MB: cargarla en el visor puede tardar y consumir memoria.
              Subir la tolerancia en la generación produce mallas más ligeras.
            </Notice>
          ) : null}

          {stlParts.length === 0 ? (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
              La invocación terminó sin ningún STL que mostrar.
            </span>
          ) : viewerUrl ? (
            <StlViewer url={viewerUrl} filename={viewerFile ?? undefined} height="min(70vh, 720px)" />
          ) : (
            <div
              className="flex items-center justify-center rounded-lg px-6 text-center"
              style={{
                height: "min(70vh, 720px)",
                background: "var(--surface-0)",
                border: "1px solid rgba(255,255,255,0.06)",
                color: "var(--ink-muted)",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
              }}
            >
              Cargando el STL en el visor…
            </div>
          )}

          {invocation.artifacts_removed ? (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
              {invocation.artifacts_removed} archivos de esta generación se eliminaron del disco. Genera la geometría de
              nuevo si los necesitas.
            </span>
          ) : null}

          {(invocation.artifacts ?? []).length ? (
            <div className="flex flex-col gap-2">
              <span style={labelStyle}>artefactos</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {(invocation.artifacts ?? []).map((a) => (
                  <div
                    key={a.path}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
                    style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span
                        className="truncate"
                        style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-primary)" }}
                      >
                        {a.filename}
                      </span>
                      <span title={a.sha256} style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
                        {a.sha256.slice(0, 12)} · {fmtBytes(a.size_bytes)}
                      </span>
                      {/* Veredicto de malla: una pieza NO ESTANCA se ve idéntica en
                          el visor y falla al imprimir. */}
                      {a.mesh && !a.mesh.printable ? (
                        <span
                          title={`${a.mesh.n_boundary_edges} aristas de borde · ${a.mesh.degenerate} triángulos degenerados`}
                          style={{ ...monoStyle, fontSize: "11px", color: "var(--warning)" }}
                        >
                          malla no estanca · {a.mesh.n_boundary_edges} aristas de borde
                        </span>
                      ) : null}
                      {a.mesh && a.mesh.printable && a.mesh.degenerate > 0 ? (
                        <span
                          title="Triángulos degenerados del teselado: no rompen la impresión, pero bajan con una tolerancia más fina"
                          style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}
                        >
                          {a.mesh.degenerate} degenerados
                        </span>
                      ) : null}
                    </div>
                    <ArtifactLink modelId={modelId} runId={runId} relPath={a.path} label="Descargar" />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Datos extra que el backend declare (circuito, rasgos sub-voxel): se pintan, no se interpretan. */}
          {invocation.circuit_closes === false ? (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}>
              ⚠ circuito abierto · el refrigerante se descarga en vez de reinyectarse
            </span>
          ) : null}
          {Array.isArray(invocation.unresolved_features) && invocation.unresolved_features.length ? (
            <span
              title="La voxelización no resuelve estos rasgos: el STL no los contiene aunque el contrato los describa"
              style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}
            >
              ⚠ ausentes del STL por sub-voxel: {(invocation.unresolved_features as unknown[]).map(String).join(", ")}
            </span>
          ) : null}
          {typeof invocation.duration_s === "number" ? (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
              generado en {Math.round(invocation.duration_s)} s
              {typeof invocation.tolerance_mm === "number" ? ` · tolerancia ${invocation.tolerance_mm} mm` : ""}
              {invocation.part_name ? ` · ${invocation.part_name}` : ""}
            </span>
          ) : null}
        </div>
      ) : null}

      {!invocation && !missing && run.status === "done" ? (
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          Sin geometría generada todavía para esta corrida.
        </span>
      ) : null}

      {/* Capa 5d: malla CFD con ANSYS TurboGrid (sólo si el modelo la declara). */}
      <CfdMeshPanel modelId={modelId} runId={runId} verdictOk={verdictOk} active={active} />
    </>
  );
}

export default GeometryStage;
