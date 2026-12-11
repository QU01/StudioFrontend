"use client";

// CfdMeshPanel — capa 5d de la etapa Geometría: malla CFD con ANSYS TurboGrid del diseño de
// la corrida, genérica para todo modelo que declare `mesh` en su manifiesto (sin ramas por id).
//
//   «Generar malla CFD» → TurboGrid en batch con diagnóstico y reintento (minutos por fila) →
//   tabla por fila (nodos, intentos, estado) → «Descargar malla» (zip con los .gtm),
//   «Abrir en CFX» (CFX-Pre con las mallas importadas) y «Simular en CFX» (el CFD interno de
//   turbomaquinaria con ANSYS CFX, con esta malla ya elegida).
//
// Si el modelo no declara la capa no se pinta nada; sin TurboGrid se declara la causa y el
// remedio (texto escapado, nunca se ejecuta). La licencia Student es UNA sesión: con CFX abierto
// TurboGrid no arranca, y el panel lo dice tal como lo cuenta el backend.

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  downloadCfxMesh,
  getPhyMesh,
  getPhyMeshAvailability,
  launchPhyMesh,
  openInCfx,
  rpmOf,
  type PhyMeshAvailability,
  type PhyMeshStatus,
} from "@/lib/cfxSolve";
import { openInCad } from "@/stores/cadNavigation";
import { Badge, Notice, PanelHeader, inputStyle, labelStyle, monoStyle } from "../ui";
import { BUTTON_CLASS, HAIRLINE } from "./common";

const POLL_MS = 3000;

const btn = (enabled: boolean, primary = false) => ({
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  fontWeight: 500,
  background: !enabled ? "var(--surface-3)" : primary ? "var(--electric)" : "var(--surface-2)",
  color: !enabled ? "var(--ink-dim)" : primary ? "var(--surface-0)" : "var(--ink-primary)",
  border: `1px solid ${!enabled ? "var(--surface-3)" : primary ? "var(--electric)" : "var(--surface-3)"}`,
  cursor: enabled ? "pointer" : "not-allowed",
});

export function CfdMeshPanel({
  modelId,
  runId,
  verdictOk,
  active,
}: {
  modelId: string;
  runId: string;
  verdictOk: boolean;
  active: boolean;
}) {
  const [avail, setAvail] = useState<PhyMeshAvailability | null>(null);
  const [mesh, setMesh] = useState<PhyMeshStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [maxNodes, setMaxNodes] = useState("512000");
  const [rows, setRows] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const [a, m] = await Promise.all([getPhyMeshAvailability(modelId), getPhyMesh(modelId, runId)]);
      if (cancelled) return;
      setAvail(a);
      setMesh(m ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, modelId, runId]);

  const running = mesh?.status === "running";
  useEffect(() => {
    if (!active || !running) return;
    let cancelled = false;
    const id = setInterval(async () => {
      const m = await getPhyMesh(modelId, runId);
      if (!cancelled && m) setMesh(m);
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [active, running, modelId, runId]);

  const generate = useCallback(async () => {
    setError(null);
    const n = parseInt(maxNodes, 10);
    const out = await launchPhyMesh(modelId, runId, {
      ...(Number.isFinite(n) ? { max_nodes: n } : {}),
      ...(rows.trim() ? { rows: rows.trim() } : {}),
    });
    if ("errors" in out) {
      setError(out.errors.map((e) => e.mensaje).join(" · "));
      return;
    }
    setMesh(out.ok);
  }, [modelId, runId, maxNodes, rows]);

  const sourceId = mesh?.source_id ?? null;
  const hasMesh = Boolean(sourceId && mesh?.manifest && (mesh.manifest.rows ?? []).some((r) => r.gtm));

  const download = useCallback(async () => {
    if (!sourceId) return;
    setBusy(true);
    const ok = await downloadCfxMesh(sourceId);
    setBusy(false);
    if (!ok) toast.error("No se pudo descargar la malla.");
  }, [sourceId]);

  const openCfx = useCallback(async () => {
    if (!sourceId) return;
    setBusy(true);
    const out = await openInCfx({ source_id: sourceId });
    setBusy(false);
    if ("errors" in out) toast.error(out.errors.map((e) => e.mensaje).join(" · "));
    else toast.success("CFX-Pre se está abriendo con las mallas importadas.");
  }, [sourceId]);

  const simulate = useCallback(() => {
    if (sourceId) openInCad({ kind: "cfd_turbo", engine: "cfx", cfxSourceId: sourceId });
  }, [sourceId]);

  // El modelo no declara la capa 5d: el panel no existe.
  if (!avail || (!avail.available && !avail.remedy && !hasMesh)) return null;

  const canGenerate = avail.available && verdictOk && !running;
  const title = !avail.available
    ? (avail.reason ?? "TurboGrid no disponible")
    : !verdictOk
      ? "Requiere una corrida terminada con θ verificado."
      : running
        ? "Malla en curso"
        : "Malla TurboGrid de cada fila del diseño (ATM, reintento automático)";

  return (
    <div className="flex flex-col gap-3 rounded-lg p-4" style={{ background: "var(--surface-1)", border: HAIRLINE }}>
      <PanelHeader title="Malla CFD · ANSYS TurboGrid">
        <Badge tone="dim">capa 5d</Badge>
        {mesh?.status === "ok" ? <Badge tone="ok">malla aceptada</Badge> : null}
        {mesh?.status === "warning" ? <Badge tone="warn">sin pasar todos los criterios</Badge> : null}
        {mesh?.status === "error" ? <Badge tone="err">falló</Badge> : null}
        {running ? <Badge tone="warn">mallando</Badge> : null}
      </PanelHeader>

      {!avail.available ? (
        <Notice tone="warn">
          {avail.reason}
          {avail.remedy ? `\n${avail.remedy}` : ""}
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5" style={{ width: "160px" }}>
          <label htmlFor={`mesh-nodes-${runId}`} style={labelStyle}>
            nodos del caso
          </label>
          <input
            id={`mesh-nodes-${runId}`}
            type="number"
            min={20000}
            step={10000}
            value={maxNodes}
            onChange={(e) => setMaxNodes(e.target.value)}
            style={inputStyle}
          />
        </div>
        <div className="flex flex-col gap-1.5" style={{ width: "200px" }}>
          <label htmlFor={`mesh-rows-${runId}`} style={labelStyle}>
            filas (vacío = primera etapa)
          </label>
          <input
            id={`mesh-rows-${runId}`}
            type="text"
            placeholder="stage1 · all · R1,S1"
            value={rows}
            onChange={(e) => setRows(e.target.value)}
            style={inputStyle}
          />
        </div>
        <button
          type="button"
          onClick={generate}
          disabled={!canGenerate}
          title={title}
          className={`${BUTTON_CLASS} px-5 py-2.5`}
          style={btn(canGenerate, true)}
        >
          {running ? "Mallando…" : hasMesh ? "Volver a mallar" : "Generar malla CFD"}
        </button>
        <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
          contrato de la corrida → TurboGrid (batch, ATM) → .gtm por fila + mesh_manifest.json
        </span>
      </div>
      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        ANSYS Student: 512 000 nodos y una sesión a la vez (con CFX o Workbench abiertos TurboGrid no
        obtiene licencia).
      </span>

      {error ? <Notice tone="err">{error}</Notice> : null}
      {running ? (
        <span style={{ ...monoStyle, fontSize: "13px", color: "var(--electric)" }}>{mesh?.stage ?? "mallando"}…</span>
      ) : null}
      {mesh?.status === "error" && mesh.error ? (
        <Notice tone="err">
          {mesh.error.code}: {mesh.error.message}
        </Notice>
      ) : null}

      {mesh?.rows && mesh.rows.length ? (
        <table style={{ ...monoStyle, fontSize: "12px", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ color: "var(--ink-dim)", textAlign: "left" }}>
              <th className="pr-4">fila</th>
              <th className="pr-4">nodos</th>
              <th className="pr-4">intentos</th>
              <th className="pr-4">giro</th>
              <th>estado</th>
            </tr>
          </thead>
          <tbody>
            {mesh.rows.map((r) => {
              const man = mesh.manifest?.rows.find((m) => m.row_id === r.row || m.kind === r.row);
              return (
                <tr key={r.row} style={{ color: "var(--ink-primary)" }}>
                  <td className="pr-4">{man?.row_id ?? r.row}</td>
                  <td className="pr-4">{r.nodes?.toLocaleString() ?? "—"}</td>
                  <td className="pr-4">{r.attempts}</td>
                  <td className="pr-4">
                    {man?.rotating ? `${Math.round(rpmOf(man.omega_rad_s)).toLocaleString()} rev/min` : "fija"}
                  </td>
                  <td style={{ color: r.ok ? "var(--success)" : r.gtm ? "var(--warning)" : "var(--error)" }}>
                    {r.ok ? "aceptada" : r.gtm ? (r.issues ?? []).join("; ") : `sin malla · ${(r.issues ?? []).join("; ")}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}

      {hasMesh ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={download} disabled={busy} className={`${BUTTON_CLASS} px-4 py-2`} style={btn(!busy)}>
            Descargar malla
          </button>
          <button
            type="button"
            onClick={openCfx}
            disabled={busy}
            title="Abre CFX-Pre en esta máquina con las mallas importadas"
            className={`${BUTTON_CLASS} px-4 py-2`}
            style={btn(!busy)}
          >
            Abrir en CFX
          </button>
          <button
            type="button"
            onClick={simulate}
            title="CFD de turbomaquinaria con ANSYS CFX sobre esta malla"
            className={`${BUTTON_CLASS} px-4 py-2`}
            style={btn(true, true)}
          >
            Simular en CFX
          </button>
          {typeof mesh?.nodes_total === "number" ? (
            <span style={{ ...monoStyle, fontSize: "12px", color: "var(--ink-dim)" }}>
              {mesh.nodes_total.toLocaleString()} nodos en total
            </span>
          ) : null}
        </div>
      ) : null}

      {mesh?.log && mesh.log.length ? (
        <details>
          <summary style={{ ...labelStyle, cursor: "pointer" }}>registro de TurboGrid</summary>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap" style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
            {mesh.log.slice(-80).join("\n")}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

export default CfdMeshPanel;
