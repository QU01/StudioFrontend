"use client";

// ExportCadDialog (09-16, 09-UI-SPEC §S2.7; D-160, D-100, D-107, CAD-9, CAD-4) — «Exportar CAD»
// del editor, el ÚNICO CTA electric de la pantalla.
//
//   · STEP (AP214) y STL marcados y bloqueados (obligatorios, D-160). DXF/SVG sólo si el worker
//     los declara en `capabilities`; si no, deshabilitados con `Badge warn` «no disponible en
//     este worker» — nunca ocultos (D-100: el backend no promete lo que la máquina no sondeó).
//   · `tolerancia STL [mm]` (0,01 por defecto), estimación `≈ {t}` de `GET /estimate` ANTES de
//     gastar (D-107), `ProgressBar` + `exportando… ({t} s)` con polling de `GET /runs/{id}`.
//   · Resultado dentro del diálogo: artefactos con `sha256[:12]`, `Badge ok` «sha256 verificado»
//     por artefacto con hash y `Badge dim` «sin procedencia de campaña» (T-09-09: el export del
//     editor no es un entregable de campaña — sin bundle ni `FidelityBadge`). `retained` y
//     `error` (código + mensaje + stderr) íntegros como texto React (T-09-12).
//   · Copy por `t` bajo `cad.export.*` (D-162). Kit `components/phy/ui` (sin primitivas nuevas).

import { useEffect, useState, type CSSProperties } from "react";
import { Download, FileBox, MousePointerClick } from "lucide-react";
import type { CadEstimate, CadRunStatus } from "@/lib/cadGenerators";
import { cadArtifactFilename, cadRunArtifactUrl, exportCadDraft, getCadEstimate, getCadRun } from "@/lib/cadGenerators";
import { retentionReasonText } from "@/lib/geometry";
import { Badge, Notice, ProgressBar, SectionTitle, inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { CadDownloadButton } from "./CadArtifactDownload";
import type { CadMeshIndexEntry } from "./CadViewer";

export interface ExportCadDialogProps {
  open: boolean;
  draftId: string;
  /** `capabilities` del manifest del worker (minúsculas): decide DXF/SVG. */
  capabilities: string[];
  onClose: () => void;
  /** Caras planas elegidas en el visor para el DXF (entradas del `mesh_index.json` del preview). */
  dxfFaces?: CadMeshIndexEntry[];
  /** Cierra el diálogo (sin desmontarlo) y abre la selección de caras en el visor; `undefined` ⇒ no hay preview que pinchar. */
  onPickDxfFaces?: () => void;
  onClearDxfFaces?: () => void;
}

const NO_FACES: CadMeshIndexEntry[] = [];
const POLL_MS = 2000;
const DEFAULT_TOLERANCE = "0.01";
const MIN_TOLERANCE = 0.005;

const OPTIONAL_FORMATS = [
  "dxf", // secciones — sólo si el manifest lo declara
  "svg", // proyecciones — ídem
] as const;
type OptionalFormat = (typeof OPTIONAL_FORMATS)[number];

const ghostButtonClass =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};
const ctaStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  fontWeight: 600,
  background: "var(--electric)",
  color: "var(--surface-0)",
  border: "1px solid var(--electric)",
  cursor: "pointer",
};
const checkboxLabel: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: "13px", color: "var(--ink-primary)" };

/** `1–10 s` / `1.5–3.0 min` (misma regla que `GenerateGeometryDialog`). */
function fmtEstimate(est: CadEstimate): string {
  const useMin = est.seconds_max >= 90;
  const div = useMin ? 60 : 1;
  const unit = useMin ? "min" : "s";
  const fmt = (n: number) => (useMin ? (n / div).toFixed(1) : String(Math.round(n)));
  return `${fmt(est.seconds_min)}–${fmt(est.seconds_max)} ${unit}`;
}

function fmtSize(bytes: number | null | undefined): string | null {
  if (bytes == null) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} kB`;
}

type Phase = { kind: "idle" } | { kind: "running"; invocationId: string; startedAt: number } | { kind: "done"; run: CadRunStatus } | { kind: "lost"; invocationId: string };

export function ExportCadDialog({ open, draftId, capabilities, onClose, dxfFaces = NO_FACES, onPickDxfFaces, onClearDxfFaces }: ExportCadDialogProps) {
  const t = useT();
  const declared = new Set(capabilities.map((c) => c.toLowerCase()));
  const [optional, setOptional] = useState<Record<OptionalFormat, boolean>>({ dxf: dxfFaces.length > 0, svg: false });
  // El DXF es la sección del workplane salvo que se elijan caras (el diálogo sigue montado mientras se eligen).
  const [dxfMode, setDxfMode] = useState<"section" | "faces">(dxfFaces.length > 0 ? "faces" : "section");
  const [toleranceRaw, setToleranceRaw] = useState(DEFAULT_TOLERANCE);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [elapsedS, setElapsedS] = useState(0);

  const outputs = ["step", "stl", ...OPTIONAL_FORMATS.filter((f) => optional[f] && declared.has(f))];
  const outputsKey = outputs.join(",");
  const tolerance = Number(toleranceRaw);
  const toleranceOk = Number.isFinite(tolerance) && tolerance >= MIN_TOLERANCE;
  const dxfByFaces = outputs.includes("dxf") && dxfMode === "faces";
  const dxfFacesOk = !dxfByFaces || dxfFaces.length > 0;

  // Estimación previa (D-107): se recalcula al abrir y al cambiar los formatos; nunca setState síncrono.
  const [estimated, setEstimated] = useState<{ key: string; est: CadEstimate | null } | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void getCadEstimate(outputsKey.split(",")).then((est) => {
      if (!cancelled) setEstimated({ key: outputsKey, est });
    });
    return () => {
      cancelled = true;
    };
  }, [open, outputsKey]);
  const estimating = estimated?.key !== outputsKey;
  const estimate = estimated?.key === outputsKey ? estimated.est : null;

  // Polling del status.json cada 2 s mientras corre; cronómetro a 500 ms.
  useEffect(() => {
    if (phase.kind !== "running") return;
    const { invocationId, startedAt } = phase;
    let alive = true;
    let misses = 0;
    const tick = setInterval(() => setElapsedS(Math.round((Date.now() - startedAt) / 1000)), 500);
    const poll = setInterval(() => {
      void getCadRun(invocationId).then((run) => {
        if (!alive) return;
        if (!run) {
          misses += 1;
          if (misses >= 5) setPhase({ kind: "lost", invocationId });
          return;
        }
        misses = 0;
        if (run.status !== "running") setPhase({ kind: "done", run });
      });
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [phase]);

  // Esc cierra (salvo durante el export: la invocación sigue en el backend, se conserva el estado).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase.kind !== "running") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, phase.kind]);

  if (!open) return null;

  const confirm = () => {
    if (!toleranceOk || !dxfFacesOk) return;
    setLaunchError(null);
    const dxf_faces = dxfByFaces ? dxfFaces.map((f) => ({ face: f.face, center: f.center, area: f.area })) : null;
    void exportCadDraft(draftId, { outputs, tolerance_mm: tolerance, dxf_faces }).then((out) => {
      if ("ok" in out) {
        setElapsedS(0);
        setPhase({ kind: "running", invocationId: out.invocation_id, startedAt: Date.now() });
        return;
      }
      const message =
        "unavailable" in out ? out.unavailable.reason : "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
      setLaunchError(message);
    });
  };

  const busy = phase.kind === "running";
  const run = phase.kind === "done" ? phase.run : null;
  const artifacts = run?.artifacts ?? [];
  const runError = run?.error && typeof run.error === "object" ? run.error : null;
  const stderr = runError && typeof runError.stderr_tail === "string" && runError.stderr_tail ? runError.stderr_tail : null;
  // Un formato que falla en el worker no tumba los demás: su motivo viaja en `cad.export_errors`.
  const exportErrorsRaw = run?.cad?.export_errors;
  const exportErrors = Array.isArray(exportErrorsRaw)
    ? (exportErrorsRaw as { kind?: string; code?: string; message?: string }[]).filter((e) => e.kind !== "preview")
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
      onClick={busy ? undefined : onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("cad.export.title")}
        className="flex w-full max-w-lg flex-col gap-4 rounded-xl p-6"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <SectionTitle>{t("cad.export.title")}</SectionTitle>

        {phase.kind === "idle" ? (
          <>
            {/* Formatos: obligatorios bloqueados; opcionales sólo si el worker los declara (nunca ocultos). */}
            <fieldset className="flex flex-col gap-2" style={{ border: "none", margin: 0, padding: 0 }}>
              <legend style={labelStyle}>{t("cad.export.artifacts")}</legend>
              {(["step", "stl"] as const).map((f) => (
                <label key={f} className="flex items-center gap-3" style={checkboxLabel} title={t("cad.export.required")}>
                  <input type="checkbox" checked disabled readOnly aria-label={t(`cad.export.${f}`)} />
                  <span>{t(`cad.export.${f}`)}</span>
                  <Badge tone="dim">{t("cad.export.required")}</Badge>
                </label>
              ))}
              {OPTIONAL_FORMATS.map((f) => {
                const available = declared.has(f);
                return (
                  <label key={f} className="flex items-center gap-3 flex-wrap" style={{ ...checkboxLabel, opacity: available ? 1 : 0.7 }}>
                    <input
                      type="checkbox"
                      checked={available && optional[f]}
                      disabled={!available}
                      onChange={(e) => setOptional((o) => ({ ...o, [f]: e.target.checked }))}
                      aria-label={t(`cad.export.${f}`)}
                    />
                    <span>{t(`cad.export.${f}`)}</span>
                    {available ? null : <Badge tone="warn">{t("cad.export.notInWorker")}</Badge>}
                  </label>
                );
              })}
            </fieldset>

            {outputs.includes("dxf") ? (
              <fieldset className="flex flex-col gap-2" style={{ border: "none", margin: 0, padding: 0 }}>
                <legend style={labelStyle}>{t("cad.export.dxfContent")}</legend>
                <label className="flex items-center gap-3" style={checkboxLabel}>
                  <input type="radio" name="cad-export-dxf" checked={dxfMode === "section"} onChange={() => setDxfMode("section")} />
                  <span>{t("cad.export.dxfSection")}</span>
                </label>
                <label className="flex items-center gap-3" style={checkboxLabel}>
                  <input type="radio" name="cad-export-dxf" checked={dxfMode === "faces"} onChange={() => setDxfMode("faces")} />
                  <span>{t("cad.export.dxfFaces", { n: dxfFaces.length })}</span>
                </label>
                {dxfMode === "faces" ? (
                  <div className="flex flex-col gap-2" style={{ paddingLeft: "28px" }}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={onPickDxfFaces}
                        disabled={!onPickDxfFaces}
                        title={onPickDxfFaces ? undefined : t("cad.export.dxfPickUnavailable")}
                        className={ghostButtonClass}
                        style={ghostButtonStyle}
                      >
                        <MousePointerClick size={14} aria-hidden="true" />
                        {t("cad.export.dxfPick")}
                      </button>
                      {dxfFaces.length > 0 && onClearDxfFaces ? (
                        <button type="button" onClick={onClearDxfFaces} className={ghostButtonClass} style={ghostButtonStyle}>
                          {t("cad.export.dxfClear")}
                        </button>
                      ) : null}
                    </div>
                    {!onPickDxfFaces ? (
                      <span style={{ ...monoStyle, fontSize: "12px", color: "var(--warning)" }}>{t("cad.export.dxfPickUnavailable")}</span>
                    ) : dxfFaces.length === 0 ? (
                      <span style={{ ...monoStyle, fontSize: "12px", color: "var(--error)" }}>{t("cad.export.dxfNoFaces")}</span>
                    ) : (
                      <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{t("cad.export.dxfFacesNote")}</span>
                    )}
                  </div>
                ) : null}
              </fieldset>
            ) : null}

            <div className="flex flex-col gap-1">
              <label htmlFor="cad-export-tolerance" style={labelStyle}>
                {t("cad.export.tolerance")}
              </label>
              <input
                id="cad-export-tolerance"
                type="number"
                inputMode="decimal"
                min={MIN_TOLERANCE}
                step={0.001}
                value={toleranceRaw}
                onChange={(e) => setToleranceRaw(e.target.value)}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                style={{ ...inputStyle, maxWidth: "160px", borderColor: toleranceOk ? undefined : "var(--error)" }}
              />
              {!toleranceOk ? (
                <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--error)" }}>
                  {t("cad.common.outOfRange", { lo: MIN_TOLERANCE, hi: "∞", unit: "mm" })}
                </span>
              ) : null}
            </div>

            <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{t("cad.export.note")}</span>

            <div className="flex items-center gap-2 flex-wrap">
              <span style={{ ...monoStyle, color: "var(--ink-primary)" }} aria-busy={estimating}>
                {estimating ? t("cad.export.estimating") : estimate ? t("cad.export.estimate", { t: fmtEstimate(estimate) }) : t("cad.export.estimateUnavailable")}
              </span>
              <Badge tone="dim">{t("cad.export.noProvenance")}</Badge>
            </div>

            {launchError ? <Notice tone="err">{t("cad.export.launchFailed", { error: launchError })}</Notice> : null}

            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={onClose} className={ghostButtonClass} style={ghostButtonStyle}>
                {t("cad.common.cancel")}
              </button>
              <button type="button" onClick={confirm} disabled={!toleranceOk || !dxfFacesOk} className={`${ghostButtonClass} px-4`} style={ctaStyle}>
                {t("cad.export.cta")}
              </button>
            </div>
          </>
        ) : null}

        {phase.kind === "running" ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <ProgressBar value={Math.min(0.9, (elapsedS + 1) / Math.max(10, (estimate?.seconds_max ?? 10) + 1))} />
              <span style={{ ...monoStyle, fontSize: "12px" }} role="status" aria-busy="true">
                {t("cad.export.exporting", { t: elapsedS })}
              </span>
            </div>
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.export.invocation", { id: phase.invocationId })}</span>
          </div>
        ) : null}

        {phase.kind === "lost" ? (
          <>
            <Notice tone="err">{t("cad.export.lost")}</Notice>
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.export.invocation", { id: phase.invocationId })}</span>
            <div className="flex items-center justify-end">
              <button type="button" onClick={onClose} className={ghostButtonClass} style={ghostButtonStyle}>
                {t("cad.export.close")}
              </button>
            </div>
          </>
        ) : null}

        {run ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {run.status === "ok" ? <Badge tone="ok">{t("cad.export.complete")}</Badge> : null}
              {run.status === "retained" || run.retained ? (
                <span style={{ ...monoStyle, fontSize: "12px", color: "var(--error)" }}>{t("cad.export.retained")}</span>
              ) : null}
              {run.status === "error" ? <Badge tone="err">{runError?.code ?? "error"}</Badge> : null}
              <Badge tone="dim">{t("cad.export.noProvenance")}</Badge>
              <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>{t("cad.export.invocation", { id: run.invocation_id })}</span>
            </div>

            {run.retained && retentionReasonText(run.reason) ? <Notice tone="err">{t("cad.export.retainedBody", { reason: retentionReasonText(run.reason) ?? "" })}</Notice> : null}
            {run.status === "error" && runError ? (
              <Notice tone="err">
                {t("cad.export.failed", { code: runError.code ?? "error", message: runError.message ?? "" })}
                {stderr ? (
                  <>
                    {"\n"}
                    <span style={labelStyle}>{t("cad.export.stderr")}</span>
                    <pre style={{ margin: "4px 0 0", maxHeight: "30vh", overflow: "auto", fontFamily: "var(--quasar-font-mono)", fontSize: "12px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {stderr}
                    </pre>
                  </>
                ) : null}
              </Notice>
            ) : null}

            {exportErrors.length > 0 ? (
              <Notice tone="err">
                <span style={labelStyle}>{t("cad.export.formatErrors")}</span>
                {exportErrors.map((e, i) => (
                  <span key={i}>{`\n${(e.kind ?? "?").toUpperCase()} · ${e.code ?? "error"} — ${e.message ?? ""}`}</span>
                ))}
              </Notice>
            ) : null}

            <span style={labelStyle}>{t("cad.export.artifacts")}</span>
            {artifacts.length === 0 ? (
              <span style={{ ...monoStyle, fontSize: "12px" }}>{t("cad.export.noArtifacts")}</span>
            ) : (
              <ul className="flex flex-col gap-2">
                {artifacts.map((a) => {
                  const file = cadArtifactFilename(a.path);
                  const size = fmtSize(a.size_bytes);
                  return (
                    <li key={a.path} className="flex items-center gap-3 flex-wrap rounded-lg px-3 py-2" style={{ ...monoStyle, background: "var(--surface-3)" }}>
                      <FileBox size={14} aria-hidden="true" style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
                      <span style={{ color: "var(--ink-primary)" }}>{file}</span>
                      {size ? <span style={{ color: "var(--ink-dim)", fontSize: "12px" }}>{size}</span> : null}
                      {a.sha256 ? (
                        <>
                          <span title={a.sha256} style={{ color: "var(--ink-dim)", fontSize: "12px" }}>
                            {a.sha256.slice(0, 12)}
                          </span>
                          <Badge tone="ok">{t("cad.export.shaVerified")}</Badge>
                        </>
                      ) : (
                        <Badge tone="warn">{t("cad.export.noSha")}</Badge>
                      )}
                      <span className="flex-1" />
                      {/* Descarga autenticada (Bearer): un <a href> directo abre un 422. */}
                      <CadDownloadButton
                        url={cadRunArtifactUrl(run.invocation_id, file)}
                        filename={file}
                        className={ghostButtonClass}
                        style={ghostButtonStyle}
                      >
                        <Download size={14} aria-hidden="true" />
                        {t("cad.common.download")}
                      </CadDownloadButton>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex items-center justify-end">
              <button type="button" onClick={onClose} className={ghostButtonClass} style={ghostButtonStyle}>
                {t("cad.export.close")}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default ExportCadDialog;
