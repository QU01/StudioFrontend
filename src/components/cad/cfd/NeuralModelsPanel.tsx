"use client";

// Modelos de arranque neural (fase 38.5): tarjeta, procedencia, métricas, gate y aprobación humana.
// El sello «verificada» sólo lo da una persona con el gate superado (D-90); nunca se borra un modelo.

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useT } from "@/lib/i18n";
import { approveModel, listModels, retireModel, runGate, type NeuralModelCard } from "@/lib/neuralModels";
import { Block, box, button, fmt, hint, mono } from "./cfdUi";

export function NeuralModelsPanel() {
  const t = useT();
  const [models, setModels] = useState<NeuralModelCard[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [by, setBy] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try { setModels(await listModels()); setError(""); } catch (e) { setError(String(e)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await refresh(); setError(""); } catch (e) { setError(String(e)); } finally { setBusy(false); }
  };
  return (
    <Block title={t("cad.cfd.neural.title")}>
      <section data-testid="neural-models-panel" className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span style={hint}>{t("cad.cfd.neural.hint")}</span>
          <button type="button" style={button(false)} onClick={() => void refresh()} aria-label={t("cad.cfd.neural.refresh")}><RefreshCw size={12} /></button>
        </div>
        {error ? <p role="alert" style={hint}>{error}</p> : null}
        {!models.length ? <span style={hint}>{t("cad.cfd.neural.none")}</span> : null}
        {models.map((m) => (
          <div key={m.id} style={box} data-testid={`neural-model-${m.id}`}>
            <button type="button" className="flex w-full justify-between text-left" onClick={() => setOpen(open === m.id ? null : m.id)}>
              <span style={mono(11.5)}>{m.id} · {m.family.physics}{m.family.geometry_tag ? ` · ${m.family.geometry_tag}` : ""}</span>
              <span style={mono(11, m.state === "verificada" ? "var(--ok)" : "var(--ink-muted)")}>{t(`cad.cfd.neural.state_${m.state}`)}</span>
            </button>
            {open === m.id ? (
              <div className="mt-2 flex flex-col gap-1" style={mono(11)}>
                <span>{t("cad.cfd.neural.provenance", { runs: String(m.training.runs_train.length), val: String(m.training.runs_val.length),
                  epochs: String(m.training.epochs), seed: String(m.training.seed) })}</span>
                {m.training.dataset_id ? <span>{t("cad.cfd.neural.dataset", { id: m.training.dataset_id })}</span> : null}
                <span>{t("cad.cfd.neural.envelope")}: {Object.entries(m.envelope).map(([k, [lo, hi]]) => `${k} ${fmt(lo, 3)}–${fmt(hi, 3)}`).join(" · ")}</span>
                <span>{t("cad.cfd.neural.metrics", { train: fmt(m.metrics?.final_train_mse ?? NaN, 3), val: fmt(m.metrics?.final_val_mse ?? NaN, 3) })}</span>
                <span title={m.weights.sha256}>{t("cad.cfd.neural.weights", { sha: m.weights.sha256.slice(0, 12) })}</span>
                {m.gate ? (
                  <span data-testid="neural-gate">{m.gate.passed ? t("cad.cfd.neural.gatePassed") : t("cad.cfd.neural.gateFailed")} ·{" "}
                    {Object.entries(m.gate.measured).map(([k, v]) => `${k} ${v === null ? "—" : fmt(v, 3)}`).join(" · ")}</span>
                ) : <span>{t("cad.cfd.neural.noGate")}</span>}
                {m.approval ? <span>{t("cad.cfd.neural.approvedBy", { by: m.approval.by, at: m.approval.at })}</span> : null}
                {m.state !== "retirada" ? (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <button type="button" style={button(false)} disabled={busy} onClick={() => void act(() => runGate(m.id))} data-testid="neural-run-gate">
                      {t("cad.cfd.neural.runGate")}
                    </button>
                    <input value={by} onChange={(e) => setBy(e.target.value)} placeholder={t("cad.cfd.neural.byPlaceholder")} style={{ width: 120 }} />
                    <button type="button" style={button(true)} disabled={busy || !by.trim() || !m.gate?.passed || m.state === "verificada"}
                      title={!m.gate?.passed ? t("cad.cfd.neural.approveNeedsGate") : undefined}
                      onClick={() => void act(() => approveModel(m.id, by.trim()))} data-testid="neural-approve">
                      {t("cad.cfd.neural.approve")}
                    </button>
                    <button type="button" style={button(false)} disabled={busy || !by.trim()} onClick={() => void act(() => retireModel(m.id, by.trim()))}>
                      {t("cad.cfd.neural.retire")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </section>
    </Block>
  );
}
