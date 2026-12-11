"use client";

// ── Artefactos CAD de las tool calls, pintados EN el chat ────────────────────────────
//
// - `cad_preview` (y `cad_script_edit`, que trae el delta antes/después): la miniatura que el
//   worker pinta para QUO se ve como imagen, con sus cotas, y «Ver en 3D» abre la malla del
//   preview en un visor Three.js dentro de la propia tarjeta.
// - Corridas que generan STEP (`cad_generator_run`, `cad_from_run`, `cad_run_status` y
//   `generate_geometry`): la tarjeta sigue la invocación hasta que termina y entonces abre un
//   visor Three.js con la teselación del MISMO sólido (el STL que el worker exporta junto al
//   STEP; three no lee STEP) y los botones para descargar el STEP y el STL.
//
// Todas las rutas de artefactos exigen Bearer: se resuelven a `blob:` con `useCadBlobUrl`
// (un `<img src>` o `STLLoader.load(url)` directos viajarían sin cabecera y darían 422).

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Box, Download, Eye, EyeOff, Loader2, AlertTriangle } from "lucide-react";
import { API_BASE } from "@/lib/agent-api";
import { useCadBlobUrl, CadDownloadButton } from "@/components/cad/CadArtifactDownload";
import { StlViewer } from "@/components/geometry/StlViewer";
import { cadArtifactFilename, cadRunArtifactUrl, getCadRun, type CadRunStatus } from "@/lib/cadGenerators";
import { geometryArtifactUrl, getGeometryStatus, retentionReasonText, type GeometryInvocation } from "@/lib/geometry";
import { parsearResultado } from "./StructuredValue";
import { useT } from "@/lib/i18n";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Ruta relativa del backend → URL absoluta (las tools devuelven `/api/...`). */
function absoluta(url: string): string {
  return /^https?:/i.test(url) ? url : `${API_BASE}${url.startsWith("/") ? "" : "/"}${url}`;
}

/** Quita la cabecera `budget` que los sub-agentes reciben envuelta (D-186), si la hay. */
function cuerpo(out: unknown): Obj | null {
  if (!isObj(out)) return null;
  if (isObj(out.result) && ("budget" in out || Object.keys(out).length <= 2)) return out.result as Obj;
  return out;
}

// ── Detección (puras, exportadas para tests) ─────────────────────────────────────────

export interface CadPreviewData {
  status: string;
  thumbnailUrl: string | null;
  stlUrl: string | null;
  bbox: { dx: number; dy: number; dz: number } | null;
  volumeMm3: number | null;
  nSolids: number | null;
  error: string | null;
  failedStep: string | null;
  /** `cad_script_edit`: miniatura de antes del cambio. */
  beforeUrl: string | null;
}

// Sólo `cad_preview`: las propuestas (`cad_script_edit`…) ya enseñan su antes/después en la
// tarjeta HITL y repetirlo aquí duplicaría la imagen.
const PREVIEW_TOOLS = new Set(["cad_preview"]);

export function parseCadPreview(tool: string, output: string): CadPreviewData | null {
  if (!PREVIEW_TOOLS.has(tool)) return null;
  const raw = cuerpo(parsearResultado(output));
  if (!raw) return null;
  // `cad_script_edit` anida el preview y trae `thumbnails: {before, after}`.
  const pv = isObj(raw.preview) ? (raw.preview as Obj) : raw;
  const thumbs = isObj(raw.thumbnails) ? (raw.thumbnails as Obj) : null;
  const thumbnailUrl = str(pv.thumbnail_url) ?? str(thumbs?.after);
  const stlUrl = str(pv.stl_url);
  if (!thumbnailUrl && !stlUrl && pv.status !== "error") return null;
  const bb = isObj(pv.bbox) ? (pv.bbox as Obj) : null;
  const dx = num(bb?.dx), dy = num(bb?.dy), dz = num(bb?.dz);
  return {
    status: str(pv.status) ?? "ok",
    thumbnailUrl,
    stlUrl,
    bbox: dx !== null && dy !== null && dz !== null ? { dx, dy, dz } : null,
    volumeMm3: num(pv.volume_mm3),
    nSolids: num(pv.n_solids),
    error: str(pv.error),
    failedStep: str(pv.failed_step),
    beforeUrl: str(thumbs?.before),
  };
}

export type StepRunRef =
  | { kind: "cad"; invocationId: string; initial: CadRunStatus | null }
  | { kind: "geometry"; invocationId: string; runId: string };

const CAD_RUN_TOOLS = new Set(["cad_generator_run", "cad_from_run", "cad_run_status"]);

export function parseStepRun(tool: string, output: string): StepRunRef | null {
  const raw = cuerpo(parsearResultado(output));
  if (!raw || str(raw.error)) return null;
  const st = str(raw.status);
  if (st === "pending_confirmation" || st === "rejected") return null;
  const inv = str(raw.invocation_id);
  if (!inv) return null;
  if (CAD_RUN_TOOLS.has(tool)) {
    // `cad_run_status` ya ES el status.json: sirve de estado inicial sin pedirlo otra vez.
    const initial = tool === "cad_run_status" && Array.isArray(raw.artifacts) ? (raw as unknown as CadRunStatus) : null;
    return { kind: "cad", invocationId: inv, initial };
  }
  if (tool === "generate_geometry") {
    const runId = str(raw.run_id);
    return runId ? { kind: "geometry", invocationId: inv, runId } : null;
  }
  return null;
}

// ── Piezas visuales ──────────────────────────────────────────────────────────────────

const CARD: CSSProperties = {
  marginTop: 10,
  borderRadius: 12,
  background: "#0F151C",
  border: "1px solid #1F2833",
  overflow: "hidden",
};

const MONO: CSSProperties = { fontFamily: "var(--quasar-font-mono)", fontSize: 11.5 };

function fmtMm(v: number): string {
  return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
}

function Cotas({ bbox, volumeMm3, nSolids }: { bbox: CadPreviewData["bbox"]; volumeMm3: number | null; nSolids: number | null }) {
  const t = useT();
  const chips: string[] = [];
  if (bbox) chips.push(`${fmtMm(bbox.dx)} × ${fmtMm(bbox.dy)} × ${fmtMm(bbox.dz)} mm`);
  if (volumeMm3 !== null) chips.push(volumeMm3 >= 1e6 ? `${(volumeMm3 / 1e6).toFixed(2)} dm³` : `${(volumeMm3 / 1000).toFixed(1)} cm³`);
  if (nSolids !== null) chips.push(t("cards.stream.cad.solids", { n: nSolids }));
  if (chips.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {chips.map((c) => (
        <span key={c} style={{ ...MONO, padding: "2px 7px", borderRadius: 6, background: "#18202A", color: "var(--ink-muted)" }}>
          {c}
        </span>
      ))}
    </div>
  );
}

function BlobImage({ url, alt, height }: { url: string; alt: string; height: number }) {
  const { blobUrl, failed, loading } = useCadBlobUrl(absoluta(url));
  const t = useT();
  if (loading) {
    return (
      <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-dim)" }}>
        <Loader2 size={16} className="animate-spin" />
      </div>
    );
  }
  if (failed || !blobUrl) {
    return (
      <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center", ...MONO, color: "var(--ink-dim)" }}>
        {t("cards.stream.cad.imageUnavailable")}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- blob: autenticado, sin optimizador
    <img src={blobUrl} alt={alt} style={{ display: "block", width: "100%", height, objectFit: "contain", background: "#0B1016" }} />
  );
}

function Visor3D({ url, filename, height = "340px" }: { url: string; filename: string; height?: string }) {
  const { blobUrl, failed, loading } = useCadBlobUrl(absoluta(url));
  const t = useT();
  if (loading) {
    return (
      <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, ...MONO, color: "var(--ink-dim)" }}>
        <Loader2 size={14} className="animate-spin" /> {t("cards.stream.cad.loadingModel")}
      </div>
    );
  }
  if (failed || !blobUrl) {
    return (
      <div style={{ height: 80, display: "flex", alignItems: "center", justifyContent: "center", ...MONO, color: "var(--warning)" }}>
        {t("cards.stream.cad.modelUnavailable")}
      </div>
    );
  }
  return <StlViewer url={blobUrl} filename={filename} height={height} />;
}

function BotonChip({ onClick, children, activo = false }: { onClick: () => void; children: ReactNode; activo?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="quo-chip-btn hitl-focusable"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        height: 26,
        padding: "0 10px",
        borderRadius: 7,
        background: activo ? "#1A2430" : "transparent",
        border: "1px solid #263140",
        color: "var(--ink-primary)",
        fontFamily: "var(--quasar-font-sans)",
        fontSize: 12,
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

// ── CAD Preview ──────────────────────────────────────────────────────────────────────

export function CadPreviewArtifact({ data }: { data: CadPreviewData }) {
  const t = useT();
  const [ver3d, setVer3d] = useState(false);
  if (data.status === "error") {
    return (
      <div style={{ ...CARD, padding: "10px 12px", display: "flex", gap: 8, alignItems: "flex-start", borderColor: "color-mix(in oklch, var(--error) 35%, transparent)" }}>
        <AlertTriangle size={14} style={{ color: "var(--error)", flexShrink: 0, marginTop: 2 }} />
        <div style={{ ...MONO, color: "var(--ink-muted)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {data.failedStep ? `${t("cards.stream.cad.failedStep", { step: data.failedStep })}\n` : ""}
          {data.error ?? t("cards.stream.cad.previewFailed")}
        </div>
      </div>
    );
  }
  return (
    <div style={CARD}>
      {ver3d && data.stlUrl ? (
        <Visor3D url={data.stlUrl} filename="preview.stl" />
      ) : data.beforeUrl && data.thumbnailUrl ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, background: "#1F2833" }}>
          <figure style={{ margin: 0, background: "#0B1016" }}>
            <BlobImage url={data.beforeUrl} alt={t("cards.stream.cad.before")} height={200} />
            <figcaption style={{ ...MONO, padding: "4px 8px", color: "var(--ink-dim)" }}>{t("cards.stream.cad.before")}</figcaption>
          </figure>
          <figure style={{ margin: 0, background: "#0B1016" }}>
            <BlobImage url={data.thumbnailUrl} alt={t("cards.stream.cad.after")} height={200} />
            <figcaption style={{ ...MONO, padding: "4px 8px", color: "var(--ink-dim)" }}>{t("cards.stream.cad.after")}</figcaption>
          </figure>
        </div>
      ) : data.thumbnailUrl ? (
        <BlobImage url={data.thumbnailUrl} alt={t("cards.stream.cad.previewAlt")} height={260} />
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", flexWrap: "wrap", borderTop: "1px solid #1A222C" }}>
        <Cotas bbox={data.bbox} volumeMm3={data.volumeMm3} nSolids={data.nSolids} />
        <span style={{ flex: 1 }} />
        {data.stlUrl && (
          <BotonChip onClick={() => setVer3d((v) => !v)} activo={ver3d}>
            {ver3d ? <EyeOff size={13} /> : <Eye size={13} />}
            {ver3d ? t("cards.stream.cad.showImage") : t("cards.stream.cad.view3d")}
          </BotonChip>
        )}
      </div>
    </div>
  );
}

// ── STEP generado: visor Three.js + descargas ────────────────────────────────────────

interface RunView {
  status: "running" | "ok" | "retained" | "error";
  artifacts: Array<{ kind: string | null; path: string }>;
  error: string | null;
  urlOf: (filename: string) => string;
}

function vistaCad(run: CadRunStatus): RunView {
  return {
    status: run.status,
    artifacts: run.artifacts ?? [],
    error: run.error ? `${run.error.code ?? ""} ${run.error.message ?? ""}`.trim() : retentionReasonText(run.reason),
    urlOf: (f) => cadRunArtifactUrl(run.invocation_id, f),
  };
}

function vistaGeo(runId: string, g: GeometryInvocation): RunView {
  return {
    status: g.status,
    artifacts: g.artifacts ?? [],
    error: g.error ? String((g.error as { message?: string }).message ?? "") || null : retentionReasonText(g.reason),
    urlOf: (f) => geometryArtifactUrl(runId, g.invocation_id, f),
  };
}

const POLL_MS = 2000;
const POLL_MAX_MS = 30 * 60 * 1000;

/** Sigue la invocación hasta un estado terminal (o el tope), y para al desmontar. */
function useRunView(ref: StepRunRef): RunView | null {
  const inicial = ref.kind === "cad" && ref.initial && ref.initial.status !== "running" ? vistaCad(ref.initial) : null;
  const [vista, setVista] = useState<RunView | null>(inicial);
  const terminal = inicial !== null;
  const clave = `${ref.kind}:${ref.invocationId}`;
  useEffect(() => {
    if (terminal) return;
    let cancel = false;
    const t0 = Date.now();
    void (async () => {
      while (!cancel && Date.now() - t0 < POLL_MAX_MS) {
        let v: RunView | null = null;
        if (ref.kind === "cad") {
          const run = await getCadRun(ref.invocationId);
          if (run) v = vistaCad(run);
        } else {
          const g = await getGeometryStatus(ref.runId, ref.invocationId);
          if (g) v = vistaGeo(ref.runId, g);
        }
        if (cancel) return;
        if (v) setVista(v);
        if (v && v.status !== "running") return;
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    })();
    return () => {
      cancel = true;
    };
    // `clave` resume la referencia: un objeto nuevo con la misma invocación no reinicia el sondeo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, terminal]);
  return vista;
}

function artefacto(v: RunView, kinds: string[], exts: string[]): string | null {
  const a =
    v.artifacts.find((x) => x.kind && kinds.includes(x.kind.toLowerCase())) ??
    v.artifacts.find((x) => exts.some((e) => x.path.toLowerCase().endsWith(e)));
  return a ? cadArtifactFilename(a.path) : null;
}

export function StepRunArtifact({ refRun }: { refRun: StepRunRef }) {
  const t = useT();
  const vista = useRunView(refRun);
  const [abierto, setAbierto] = useState(true);

  if (!vista || vista.status === "running") {
    return (
      <div style={{ ...CARD, padding: "10px 12px", display: "flex", alignItems: "center", gap: 8, ...MONO, color: "var(--ink-muted)" }}>
        <Loader2 size={13} className="animate-spin" style={{ color: "var(--electric)" }} />
        {t("cards.stream.cad.generating")}
      </div>
    );
  }
  const stl = artefacto(vista, ["stl"], [".stl"]);
  const step = artefacto(vista, ["step", "stp"], [".step", ".stp"]);
  if (vista.status === "error" || (!stl && !step)) {
    return (
      <div style={{ ...CARD, padding: "10px 12px", display: "flex", alignItems: "center", gap: 8, ...MONO, color: "var(--warning)" }}>
        <AlertTriangle size={13} />
        {vista.error || t("cards.stream.cad.noModel")}
      </div>
    );
  }
  return (
    <div style={CARD}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderBottom: abierto && stl ? "1px solid #1A222C" : "none" }}>
        <Box size={14} style={{ color: "#5CC8E8" }} />
        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: 12.5, color: "var(--ink-primary)" }}>
          {step ?? stl}
        </span>
        {vista.status === "retained" && (
          <span style={{ ...MONO, color: "var(--warning)" }} title={vista.error ?? undefined}>
            {t("cards.stream.cad.retained")}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {stl && (
          <BotonChip onClick={() => setAbierto((v) => !v)} activo={abierto}>
            {abierto ? <EyeOff size={13} /> : <Eye size={13} />}
            {abierto ? t("cards.stream.cad.hide3d") : t("cards.stream.cad.view3d")}
          </BotonChip>
        )}
        {step && (
          <CadDownloadButton url={vista.urlOf(step)} filename={step} className="quo-chip-btn hitl-focusable" style={DESCARGA}>
            <Download size={13} /> STEP
          </CadDownloadButton>
        )}
        {stl && (
          <CadDownloadButton url={vista.urlOf(stl)} filename={stl} className="quo-chip-btn hitl-focusable" style={DESCARGA}>
            <Download size={13} /> STL
          </CadDownloadButton>
        )}
      </div>
      {abierto && stl && <Visor3D url={vista.urlOf(stl)} filename={stl} />}
    </div>
  );
}

const DESCARGA: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  height: 26,
  padding: "0 9px",
  borderRadius: 7,
  background: "transparent",
  border: "1px solid #263140",
  color: "var(--ink-primary)",
  fontFamily: "var(--quasar-font-sans)",
  fontSize: 12,
  cursor: "pointer",
};
