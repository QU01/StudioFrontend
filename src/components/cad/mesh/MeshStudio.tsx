"use client";

// MeshStudio — vista «Mallado» dentro del CAD: CFD (`cfd-mesh/1.0`) o estructural FEM (`fem-mesh/1.0`).
//
// El conmutador CFD/FEM de la cabecera elige formulario (`MeshSetupForm` / `FemSetupForm`); cada
// análisis guarda su propia petición, así cambiar de uno a otro no pierde la configuración. Al
// abrir una corrida existente el análisis sale del `contract` de su petición.
//
// Tres entradas (`CadStudioView` resuelve el destino de `useCadNavigation`):
//   · `mesh_new` con `draftId`  ⇒ desde el editor: al mallar se EXPORTA primero el STEP del
//     borrador (mismo `exportCadDraft` que «Exportar CAD») y la malla usa ese artefacto.
//   · `mesh_new` con `geometryPath` ⇒ geometría ya en el workspace (subida o artefacto CAD).
//   · `mesh` con `runId` ⇒ corrida existente (la lanzara la UI o QUO con `mesh_cfd`): se recarga
//     su petición en el formulario y se muestran resultados, visor y descargas.
//
// Columna izquierda: formulario + CTA «Mallar» + panel de QUO. Derecha: visor
// (`MeshPreview`: contorno por selección, corte con las capas, peores celdas) y resultados
// (`MeshResults`). El sondeo de estado escribe el estado React sólo tras cada await.
//
// QUO: el composer envía la petición por el WS único del agente con el CONTEXTO del panel
// (geometría y configuración JSON). Si QUO lanza `mesh_cfd`/`mesh_fem`, la confirmación aparece en su chat
// y, en cuanto la corrida existe, este panel la detecta (sondeo de `GET /meshing/runs`) y la abre.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Layers, Loader2, Send, Sparkles, Target } from "lucide-react";
import {
  defaultFemRequest,
  defaultMeshRequest,
  geometryLabel,
  isFemRequest,
  getMeshAvailability,
  getMeshPreview,
  getMeshReport,
  getMeshRequest,
  getMeshRun,
  getMeshSection,
  listMeshRuns,
  startCfdMesh,
  startFemMesh,
  type CfdMeshRequest,
  type FemMeshRequest,
  type FemQuality,
  type MeshAnalysis,
  type MeshAvailability,
  type MeshQuality,
  type MeshPreview as MeshPreviewData,
  type MeshReport,
  type MeshRunStatus,
  type MeshSection,
  type WorstCell,
} from "@/lib/meshing";
import { exportCadDraft, getCadRun } from "@/lib/cadGenerators";
import { Badge, Notice, ProgressBar, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { useAgentStream } from "@/stores/agentStream";
import { FemSetupForm } from "./FemSetupForm";
import { MeshPreview } from "./MeshPreview";
import { MeshResults } from "./MeshResults";
import { MeshSetupForm } from "./MeshSetupForm";

export type MeshStudioTarget =
  | { kind: "mesh"; runId: string }
  | { kind: "mesh_new"; draftId?: string; draftName?: string; geometryPath?: string; analysis?: MeshAnalysis };

export interface MeshStudioProps {
  active: boolean;
  target: MeshStudioTarget;
  onBack: () => void;
}

type Phase =
  | { kind: "setup" }
  | { kind: "exporting"; since: number }
  | { kind: "running"; since: number }
  | { kind: "error"; message: string };

const POLL_MS = 1500;
const QUO_WATCH_MS = 3000;
const QUO_WATCH_LIMIT_MS = 15 * 60 * 1000;

/** Paleta por tipo de patch (sin magenta, manual de marca); varias del mismo tipo se aclaran. */
const PATCH_COLORS: Record<string, string[]> = {
  wall: ["#8FA3B8", "#B6C4D3", "#6F8499"],
  inlet: ["#3AA0FF", "#7CC0FF"],
  outlet: ["#F59E0B", "#FBBF24"],
  farfield: ["#22C55E", "#4ADE80"],
  symmetry: ["#A78BFA", "#C4B5FD"],
  patch: ["#14B8A6", "#5EEAD4", "#0D9488"],
  // FEM: apoyos, cargas, contacto, grupos genéricos, caras libres e interfaces entre cuerpos.
  fixed: ["#3AA0FF", "#7CC0FF"],
  load: ["#F59E0B", "#FBBF24"],
  contact: ["#22C55E", "#4ADE80"],
  group: ["#14B8A6", "#5EEAD4", "#0D9488"],
  free: ["#8FA3B8"],
  interface: ["#6F8499"],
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

const ghostStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

const BUTTON = "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function MeshStudio({ active, target, onBack }: MeshStudioProps) {
  const t = useT();
  const initialPath = target.kind === "mesh_new" ? target.geometryPath ?? "" : "";
  const [analysis, setAnalysis] = useState<MeshAnalysis>(target.kind === "mesh_new" ? target.analysis ?? "cfd" : "cfd");
  const [cfdReq, setCfdReq] = useState<CfdMeshRequest>(() => defaultMeshRequest(initialPath));
  const [femReq, setFemReq] = useState<FemMeshRequest>(() => defaultFemRequest(initialPath));
  const req = analysis === "fem" ? femReq : cfdReq;
  const isFem = analysis === "fem";
  const [phase, setPhase] = useState<Phase>({ kind: "setup" });
  const [avail, setAvail] = useState<MeshAvailability | null>(null);
  const [runId, setRunId] = useState<string | null>(target.kind === "mesh" ? target.runId : null);
  const [run, setRun] = useState<MeshRunStatus | null>(null);
  const [report, setReport] = useState<MeshReport | null>(null);
  const [preview, setPreview] = useState<MeshPreviewData | null>(null);
  const [section, setSection] = useState<MeshSection | null>(null);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [showSection, setShowSection] = useState(false);
  const [showWorst, setShowWorst] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const draftId = target.kind === "mesh_new" ? target.draftId : undefined;
  const draftName = target.kind === "mesh_new" ? target.draftName : undefined;
  const loadSeq = useRef(0);

  // Disponibilidad de Gmsh (causa y remedio literales si falta).
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void getMeshAvailability().then((a) => {
      if (!cancelled) setAvail(a);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  /** Petición guardada de una corrida → formulario y análisis que le corresponden. */
  const applyRequest = useCallback((r: Awaited<ReturnType<typeof getMeshRequest>>) => {
    if (!r) return;
    if (isFemRequest(r)) {
      setFemReq({ ...defaultFemRequest(), ...r });
      setAnalysis("fem");
    } else {
      setCfdReq({ ...defaultMeshRequest(), ...r });
      setAnalysis("cfd");
    }
  }, []);

  /** Carga estado + informe + vista previa + corte de una corrida; sondea mientras corre. */
  const loadRun = useCallback(async (id: string, reloadRequest: boolean) => {
    const seq = ++loadSeq.current;
    const stale = () => seq !== loadSeq.current;
    if (reloadRequest) {
      const r = await getMeshRequest(id);
      if (stale()) return;
      applyRequest(r);
    }
    for (;;) {
      const status = await getMeshRun(id);
      if (stale()) return;
      setRun(status);
      if (!status) {
        setPhase({ kind: "error", message: t("cad.mesh.studio.runNotFound", { id }) });
        return;
      }
      if (status.status === "running") {
        setPhase((p) => (p.kind === "running" ? p : { kind: "running", since: Date.now() }));
        await sleep(POLL_MS);
        if (stale()) return;
        continue;
      }
      setPhase({ kind: "setup" });
      if (status.status === "error") return;
      const [rep, prev, sec] = await Promise.all([getMeshReport(id), getMeshPreview(id), getMeshSection(id)]);
      if (stale()) return;
      setReport(rep);
      setPreview(prev);
      setSection(sec);
      // Externo: el recinto taparía el cuerpo — se ocultan entrada, salida y campo lejano. FEM:
      // las interfaces entre cuerpos quedan dentro del sólido.
      const hide: Record<string, boolean> = {};
      for (const s of rep?.selections ?? []) {
        if (rep?.domain?.mode === "external" && ["farfield", "inlet", "outlet"].includes(s.type)) hide[s.name] = true;
        if (s.type === "interface") hide[s.name] = true;
      }
      setHidden(hide);
      return;
    }
  }, [t, applyRequest]);

  useEffect(() => {
    if (!active || !runId) return;
    void loadRun(runId, target.kind === "mesh" && runId === target.runId);
    // `target` sólo decide si se recarga la petición la primera vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, runId, loadRun]);

  useEffect(() => () => {
    loadSeq.current += 1;
  }, []);

  // Reloj para los tiempos transcurridos mientras se exporta/malla.
  const busy = phase.kind === "exporting" || phase.kind === "running";
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const startMesh = useCallback(async () => {
    let geometryPath = req.geometry.path;
    if (draftId) {
      // Desde el editor: exportar el STEP del borrador y usar ese artefacto.
      setPhase({ kind: "exporting", since: Date.now() });
      const out = await exportCadDraft(draftId, { outputs: ["step", "stl"] });
      if (!("ok" in out)) {
        const msg =
          "unavailable" in out
            ? `${out.unavailable.reason}${out.unavailable.remedy ? `\n${out.unavailable.remedy}` : ""}`
            : "errors" in out
              ? out.errors.map((e) => e.mensaje).join(" · ")
              : out.error;
        setPhase({ kind: "error", message: t("cad.mesh.studio.exportFailed", { error: msg }) });
        return;
      }
      let cad = await getCadRun(out.invocation_id);
      while (cad && cad.status === "running") {
        await sleep(POLL_MS);
        cad = await getCadRun(out.invocation_id);
      }
      const step = cad?.artifacts?.find((a) => a.kind === "step");
      if (!cad || cad.status !== "ok" || !step) {
        const why = cad?.error ? `${cad.error.code ?? ""} ${cad.error.message ?? ""}` : cad?.reason ?? cad?.status ?? "—";
        setPhase({ kind: "error", message: t("cad.mesh.studio.exportFailed", { error: why }) });
        return;
      }
      geometryPath = step.path;
      if (isFem) setFemReq((r) => ({ ...r, geometry: { ...r.geometry, path: step.path } }));
      else setCfdReq((r) => ({ ...r, geometry: { ...r.geometry, path: step.path } }));
    }
    if (!geometryPath) {
      setPhase({ kind: "error", message: t("cad.mesh.studio.noGeometry") });
      return;
    }
    setPhase({ kind: "running", since: Date.now() });
    setReport(null);
    setPreview(null);
    setSection(null);
    const res = isFem
      ? await startFemMesh({ ...femReq, geometry: { ...femReq.geometry, path: geometryPath } })
      : await startCfdMesh({ ...cfdReq, geometry: { ...cfdReq.geometry, path: geometryPath } });
    if ("error" in res) {
      setPhase({ kind: "error", message: res.error });
      return;
    }
    setRunId(res.run.run_id);
  }, [req, cfdReq, femReq, isFem, draftId, t]);

  // ── QUO ────────────────────────────────────────────────────────────────────
  const [ask, setAsk] = useState("");
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [quoNotice, setQuoNotice] = useState<string | null>(null);
  const messages = useAgentStream((s) => s.messages);
  const connected = useAgentStream((s) => s.connected);
  const connect = useAgentStream((s) => s.connect);
  const sendMessage = useAgentStream((s) => s.sendMessage);
  const reply = useMemo(() => {
    if (sentAt === null) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant" && m.timestamp >= sentAt) return m;
    }
    return null;
  }, [messages, sentAt]);

  const sendToQuo = useCallback(
    async (text: string) => {
      const body = text.trim();
      if (!body) return;
      if (!connected) connect();
      const geometry = draftId
        ? t("cad.mesh.quo.geometryDraft", { id: draftId, name: draftName ?? draftId })
        : req.geometry.path || "—";
      const context = t(isFem ? "cad.mesh.fem.contextPrefix" : "cad.mesh.quo.contextPrefix", {
        geometry,
        run: runId ?? "—",
        setup: JSON.stringify({ ...req, geometry: { ...req.geometry, path: req.geometry.path || geometry } }),
      });
      setSentAt(Date.now());
      setQuoNotice(null);
      await sendMessage(`${context}\n\n${body}`);
      setAsk("");
    },
    [connected, connect, draftId, draftName, req, isFem, runId, sendMessage, t],
  );

  // Tras pedir algo a QUO: si lanza `mesh_cfd`/`mesh_fem`, la corrida nueva se abre aquí sola.
  useEffect(() => {
    if (!active || sentAt === null) return;
    let cancelled = false;
    const known = new Set<string>();
    const tick = async () => {
      const runs = await listMeshRuns(10);
      if (cancelled || !runs) return;
      const fresh = runs.find(
        (r) => r.origin === "quo" && r.started_at && Date.parse(r.started_at) >= sentAt - 2000 && r.run_id !== runId,
      );
      if (fresh && !known.has(fresh.run_id)) {
        known.add(fresh.run_id);
        setQuoNotice(t("cad.mesh.quo.runDetected", { id: fresh.run_id }));
        setRunId(fresh.run_id);
        setPhase({ kind: "running", since: Date.now() });
        const r = await getMeshRequest(fresh.run_id);
        if (!cancelled) applyRequest(r);
      }
    };
    const id = setInterval(() => void tick(), QUO_WATCH_MS);
    const stop = setTimeout(() => clearInterval(id), QUO_WATCH_LIMIT_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [active, sentAt, runId, t, applyRequest]);

  // ── Derivados ──────────────────────────────────────────────────────────────
  const colors = useMemo(() => {
    const out: Record<string, string> = {};
    const used: Record<string, number> = {};
    for (const s of report?.selections ?? []) {
      const pal = PATCH_COLORS[s.type] ?? PATCH_COLORS.patch;
      const i = used[s.type] ?? 0;
      used[s.type] = i + 1;
      out[s.name] = pal[i % pal.length];
    }
    return out;
  }, [report]);
  const worst = useMemo((): WorstCell[] => {
    if (report?.kind === "fem") {
      const w = (report.quality as FemQuality | undefined)?.worst_elements;
      if (!w) return [];
      return [...w.sicn.slice(0, 5), ...w.min_scaled_jacobian.slice(0, 5)].map((e) => ({
        cell: e.element,
        type: "tetra",
        centroid: e.centroid,
        orthogonal_quality: e.sicn,
        skewness: 1 - e.min_scaled_jacobian,
      }));
    }
    const w = (report?.quality as MeshQuality | undefined)?.worst_cells;
    return w ? [...w.orthogonal_quality.slice(0, 5), ...w.skewness.slice(0, 5)] : [];
  }, [report]);
  const geometryText = draftId ? t("cad.mesh.studio.fromDraft", { name: draftName ?? draftId }) : geometryLabel(req.geometry.path);
  const unavailable = avail !== null && !avail.available;
  const since = phase.kind === "exporting" || phase.kind === "running" ? phase.since : null;
  const elapsed = since !== null ? Math.max(0, Math.round((now - since) / 1000)) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-2.5" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <button type="button" onClick={onBack} className={BUTTON} style={ghostStyle}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t("cad.mesh.studio.back")}
        </button>
        <Layers size={16} color="var(--electric)" aria-hidden="true" />
        <span style={{ fontFamily: "var(--quasar-font-display)", fontSize: "16px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {isFem ? t("cad.mesh.fem.title") : t("cad.mesh.studio.title")}
        </span>
        <div className="flex gap-1" role="group" aria-label={t("cad.mesh.fem.analysis")}>
          {(["cfd", "fem"] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={analysis === a}
              disabled={busy}
              onClick={() => setAnalysis(a)}
              className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-50"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: analysis === a ? "var(--ink-primary)" : "var(--ink-muted)",
                background: analysis === a ? "rgba(58,160,255,0.10)" : "var(--surface-2)",
                border: `1px solid ${analysis === a ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
                cursor: busy ? "not-allowed" : "pointer",
              }}
            >
              {t(`cad.mesh.fem.analysis_${a}`)}
            </button>
          ))}
        </div>
        <span className="truncate" style={{ ...monoStyle, fontSize: "12px" }} title={req.geometry.path}>
          {geometryText}
        </span>
        <span className="flex-1" />
        {runId ? <Badge tone="dim">{runId}</Badge> : null}
        {avail?.available ? <Badge tone="ok">{`Gmsh ${avail.gmsh_version ?? ""}`}</Badge> : null}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Configuración + QUO */}
        <aside className="flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto p-3" style={{ width: 400, borderRight: "1px solid rgba(255,255,255,0.08)" }}>
          {unavailable ? (
            <Notice tone="err">
              {t("cad.mesh.studio.unavailable", { reason: avail?.reason ?? "—" })}
              {avail?.remedy ? `\n${avail.remedy}` : ""}
            </Notice>
          ) : null}
          {isFem ? (
            <FemSetupForm value={femReq} onChange={setFemReq} disabled={busy} />
          ) : (
            <MeshSetupForm value={cfdReq} onChange={setCfdReq} disabled={busy} bodyLength={report?.domain?.body_length ?? null} />
          )}
          <button
            type="button"
            onClick={() => void startMesh()}
            disabled={busy || unavailable || (!draftId && !req.geometry.path)}
            className={`${BUTTON} justify-center`}
            style={{ ...ctaStyle, height: 36 }}
          >
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Layers size={14} aria-hidden="true" />}
            {draftId ? t("cad.mesh.studio.exportAndMesh") : t("cad.mesh.studio.mesh")}
          </button>

          <section className="flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--surface-1)", border: "1px solid rgba(58,160,255,0.25)" }}>
            <div className="flex items-center gap-2">
              <Sparkles size={14} color="var(--electric-bright)" aria-hidden="true" />
              <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{t("cad.mesh.quo.title")}</span>
            </div>
            <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 }}>{t("cad.mesh.quo.hint")}</span>
            <div className="flex flex-wrap gap-1.5">
              {(["setup", "review", "fix"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => void sendToQuo(t(isFem ? `cad.mesh.fem.quick.${k}.prompt` : `cad.mesh.quo.quick.${k}.prompt`))}
                  disabled={k !== "setup" && !report}
                  className="rounded-full px-2.5 py-1 disabled:opacity-40"
                  style={{ ...ghostStyle, fontSize: "11px" }}
                >
                  {t(`cad.mesh.quo.quick.${k}.label`)}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <textarea
                value={ask}
                onChange={(e) => setAsk(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendToQuo(ask);
                  }
                }}
                rows={2}
                placeholder={t("cad.mesh.quo.placeholder")}
                className="flex-1 resize-none rounded-md px-2 py-1.5"
                style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", color: "var(--ink-primary)", background: "var(--surface-0)", border: "1px solid rgba(255,255,255,0.10)" }}
              />
              <button
                type="button"
                onClick={() => void sendToQuo(ask)}
                disabled={!ask.trim()}
                aria-label={t("cad.mesh.quo.send")}
                className="flex w-9 items-center justify-center rounded-md disabled:opacity-40"
                style={{ background: "var(--electric)", color: "var(--surface-0)", border: "none" }}
              >
                <Send size={14} aria-hidden="true" />
              </button>
            </div>
            {sentAt !== null ? (
              <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>{t("cad.mesh.quo.confirmHint")}</span>
            ) : null}
            {quoNotice ? <Badge tone="ok">{quoNotice}</Badge> : null}
            {reply ? (
              <div
                className="max-h-64 overflow-y-auto rounded-md px-3 py-2"
                style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12.5px", lineHeight: 1.55, color: "var(--ink-muted)", background: "var(--surface-0)", whiteSpace: "pre-wrap" }}
              >
                {reply.content}
              </div>
            ) : null}
          </section>
        </aside>

        {/* Visor + resultados */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-0" style={{ flex: "3 1 0" }}>
            {preview ? (
              <MeshPreview
                active={active}
                preview={preview}
                section={section}
                showSection={showSection}
                hidden={hidden}
                colors={colors}
                worst={worst}
                showWorst={showWorst}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                {busy ? (
                  <>
                    <span style={{ ...monoStyle, fontSize: "13px", color: "var(--ink-primary)" }}>
                      {phase.kind === "exporting"
                        ? t("cad.mesh.studio.exporting", { s: elapsed })
                        : t("cad.mesh.studio.meshing", { s: elapsed })}
                    </span>
                    <div className="w-64">
                      <ProgressBar value={Math.min(0.95, elapsed / 60)} />
                    </div>
                  </>
                ) : phase.kind === "error" ? (
                  <Notice tone="err">{phase.message}</Notice>
                ) : run?.status === "error" ? (
                  <Notice tone="err">
                    {t("cad.mesh.studio.runFailed", { code: run.error?.code ?? "—", message: run.error?.message ?? "—" })}
                  </Notice>
                ) : (
                  <span className="max-w-md" style={{ ...monoStyle, fontSize: "12.5px", lineHeight: 1.6 }}>
                    {isFem ? t("cad.mesh.fem.emptyViewer") : t("cad.mesh.studio.emptyViewer")}
                  </span>
                )}
              </div>
            )}
            {preview ? (
              <div className="absolute left-3 top-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={showSection}
                  onClick={() => setShowSection((v) => !v)}
                  className={BUTTON}
                  style={{ ...ghostStyle, background: showSection ? "rgba(58,160,255,0.14)" : "rgba(11,15,20,0.75)", color: "var(--ink-primary)" }}
                  title={section ? t("cad.mesh.studio.sectionTitle", { axis: section.axis, v: section.value.toPrecision(4) }) : undefined}
                >
                  <Layers size={13} aria-hidden="true" />
                  {t("cad.mesh.studio.section")}
                </button>
                <button
                  type="button"
                  aria-pressed={showWorst}
                  onClick={() => setShowWorst((v) => !v)}
                  className={BUTTON}
                  style={{ ...ghostStyle, background: showWorst ? "rgba(239,68,68,0.14)" : "rgba(11,15,20,0.75)", color: "var(--ink-primary)" }}
                >
                  <Target size={13} aria-hidden="true" />
                  {t("cad.mesh.studio.worst")}
                </button>
                {preview.decimated ? <Badge tone="dim">{t("cad.mesh.studio.decimated")}</Badge> : null}
              </div>
            ) : null}
            {preview && showSection ? (
              <div className="absolute bottom-3 left-3 flex gap-3 rounded-md px-3 py-1.5" style={{ background: "rgba(11,15,20,0.8)" }}>
                {report?.kind === "fem" ? null : (
                  <span style={{ ...monoStyle, fontSize: "11px" }}>
                    <span style={{ color: "#22D3EE" }}>■</span> {t("cad.mesh.cell.wedge")}
                  </span>
                )}
                <span style={{ ...monoStyle, fontSize: "11px" }}>
                  <span style={{ color: "#7A8797" }}>■</span> {t("cad.mesh.cell.tetra")}
                </span>
              </div>
            ) : null}
          </div>
          {report && runId ? (
            <div className="min-h-0 overflow-y-auto p-3" style={{ flex: "2 1 0", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              <MeshResults
                runId={runId}
                report={report}
                colors={colors}
                hidden={hidden}
                onToggle={(name) => setHidden((h) => ({ ...h, [name]: !h[name] }))}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default MeshStudio;
