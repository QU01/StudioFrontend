"use client";

// SimDatasetPanel — pantalla 16 del plan CFD nativo (fase 29): datasets a partir de varias corridas.
//
// - Elegir corridas: lotes terminados (sus variables entran por nombre y unidad) o ids sueltos con entradas
//   por ruta de la petición.
// - Extractores declarativos desde el catálogo (unidad y método a la vista), política de filas por bandera,
//   σ numérica sólo si la hay, Parquet opcional.
// - Previsualizar las filas con su estado y los recuentos de la política; publicar una versión inmutable.
// - Lista de datasets con su versión, marca de invalidación con el motivo, regenerar como versión nueva,
//   descargar el CSV y la ruta de la fuente de datos del Diseñador.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { listBatches, type BatchEngine, type BatchError, type SimBatch, BatchCallError } from "@/lib/simBatch";
import {
  ROW_FLAGS, catalogFor, cellText, defaultPolicy, downloadDataset, flagsOf, getDatasetCatalog, listDatasets, parseIds,
  parsePoint, previewDataset, publishDataset, regenerateDataset, uniqueName,
  type CatalogEntry, type DatasetExtractor, type DatasetInput, type DatasetPreview, type DatasetRequest, type PolicyChoice,
  type RowFlag, type SimDataset,
} from "@/lib/simDataset";
import { Block, Fold, Note, button, hint, mono, small } from "./cfdUi";

export interface SimDatasetPanelProps {
  engine: BatchEngine;
}

function ExtractorRow({ ex, onChange, onRemove }: { ex: DatasetExtractor; onChange: (e: DatasetExtractor) => void; onRemove: () => void }) {
  const t = useT();
  const [point, setPoint] = useState((ex.point ?? []).join(", "));
  const label = (text: string, node: ReactNode) => (
    <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>{text}{node}</label>
  );
  return (
    <div className="flex flex-wrap items-end gap-1.5" data-testid="sim-dataset-extractor">
      {label("name", <input value={ex.name} style={{ ...small, width: 110 }} onChange={(e) => onChange({ ...ex, name: e.target.value })} />)}
      <span style={mono(11)} title={t("cad.cfd.dataset.kind")}>{ex.kind}{ex.quantity ? ` · ${ex.quantity}` : ""}</span>
      {ex.kind === "report" ? <>
        {label(t("cad.cfd.dataset.path"), <input value={ex.path ?? ""} style={{ ...small, width: 170 }} onChange={(e) => onChange({ ...ex, path: e.target.value })} />)}
        {label(t("cad.cfd.dataset.unit"), <input value={ex.unit ?? ""} style={{ ...small, width: 60 }} onChange={(e) => onChange({ ...ex, unit: e.target.value })} />)}
      </> : null}
      {ex.kind === "cfd_integral" ? label(t("cad.cfd.dataset.zones"),
        <input value={(ex.zones ?? []).join(", ")} style={{ ...small, width: 140 }} onChange={(e) => onChange({ ...ex, zones: parseIds(e.target.value) })} />) : null}
      {ex.kind === "cfd_probe" || ex.kind === "fem_probe" ? label(t("cad.cfd.dataset.point"),
        <input value={point} style={{ ...small, width: 130 }} onChange={(e) => { setPoint(e.target.value); onChange({ ...ex, point: parsePoint(e.target.value) }); }} />) : null}
      {ex.kind === "fem_mode" ? label(t("cad.cfd.dataset.index"),
        <input type="number" min={1} value={ex.index ?? 1} style={{ ...small, width: 56 }} onChange={(e) => onChange({ ...ex, index: Math.max(1, Number(e.target.value) || 1) })} />) : null}
      <button type="button" aria-label={t("cad.cfd.dataset.remove")} title={t("cad.cfd.dataset.remove")} style={button(false)} onClick={onRemove}><Trash2 size={12} aria-hidden="true" /></button>
    </div>
  );
}

function DatasetForm({ engine, onPublished }: { engine: BatchEngine; onPublished: (d: SimDataset) => void }) {
  const t = useT();
  const [title, setTitle] = useState("");
  const [batches, setBatches] = useState<SimBatch[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [runIds, setRunIds] = useState("");
  const [inputs, setInputs] = useState<DatasetInput[]>([]);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [extractors, setExtractors] = useState<DatasetExtractor[]>([]);
  const [policy, setPolicy] = useState(defaultPolicy);
  const [sigmaQoi, setSigmaQoi] = useState("");
  const [fidelity, setFidelity] = useState("");
  const [parquet, setParquet] = useState(false);
  const [preview, setPreview] = useState<DatasetPreview | null>(null);
  const [errors, setErrors] = useState<BatchError[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void listBatches({ engine }).then((rows) => setBatches((rows ?? []).filter((b) => b.progress.finished > 0)));
    void getDatasetCatalog().then((c) => setCatalog(catalogFor(c?.extractors ?? [], engine)));
  }, [engine]);
  const touch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPreview(null); };
  const request = (): DatasetRequest => ({
    schema: "sim-dataset/1.0", title: title.trim() || "dataset",
    sources: [...picked.map((batch_id) => ({ kind: "batch" as const, batch_id })),
      ...(parseIds(runIds).length ? [{ kind: "runs" as const, engine, run_ids: parseIds(runIds) }] : [])],
    inputs, extractors, policy, sigma_qoi: sigmaQoi || null, fidelity_label: fidelity.trim() || null,
    formats: parquet ? ["csv", "parquet"] : ["csv"],
  });
  const call = async (publish: boolean) => {
    setBusy(true); setErrors([]); setMessage("");
    try {
      if (publish) onPublished(await publishDataset(request()));
      else setPreview(await previewDataset(request()));
    } catch (e) {
      if (e instanceof BatchCallError && e.errors.length) setErrors(e.errors);
      else setMessage(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  const cols = preview ? [...preview.columns.inputs, ...preview.columns.qois] : [];
  const c = preview?.policy.counts;
  const sum = (r?: Record<RowFlag, number>) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-2" data-testid="sim-dataset-form">
      <span style={hint}>{t("cad.cfd.dataset.hint")}</span>
      <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>{t("cad.cfd.dataset.name")}
        <input value={title} onChange={(e) => touch(setTitle)(e.target.value)} style={{ ...small, width: 260 }} /></label>
      <Block title={t("cad.cfd.dataset.sources")}>
        <span style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.dataset.batches")}</span>
        {!batches.length ? <span style={hint}>{t("cad.cfd.dataset.noBatches")}</span> : batches.map((b) => (
          <label key={b.batch_id} className="flex items-center gap-2" style={mono(11.5)}>
            <input type="checkbox" checked={picked.includes(b.batch_id)} data-testid="sim-dataset-batch"
              onChange={(e) => touch(setPicked)(e.target.checked ? [...picked, b.batch_id] : picked.filter((x) => x !== b.batch_id))} />
            {b.batch_id} · {b.title} · {b.progress.finished}/{b.progress.total}{b.kind === "mesh_study" ? " · mesh study" : ""}
          </label>
        ))}
        <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>{t("cad.cfd.dataset.runIds")}
          <input value={runIds} onChange={(e) => touch(setRunIds)(e.target.value)} style={{ ...small, width: "100%" }} /></label>
      </Block>
      <Block title={t("cad.cfd.dataset.inputs")} right={<button type="button" style={button(false)} className="flex items-center gap-1"
        onClick={() => touch(setInputs)([...inputs, { name: uniqueName("x", inputs.map((i) => i.name)), path: "", unit: "1" }])}>
        <Plus size={12} aria-hidden="true" />{t("cad.cfd.dataset.addInput")}</button>}>
        <span style={hint}>{t("cad.cfd.dataset.inputsHint")}</span>
        {inputs.map((inp, i) => (
          <div key={i} className="flex flex-wrap items-end gap-1.5">
            {(["name", "path", "unit"] as const).map((k) => (
              <input key={k} aria-label={k} placeholder={k} value={inp[k]} style={{ ...small, width: k === "path" ? 170 : 80 }}
                onChange={(e) => touch(setInputs)(inputs.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
            ))}
            <button type="button" aria-label={t("cad.cfd.dataset.remove")} style={button(false)} onClick={() => touch(setInputs)(inputs.filter((_, j) => j !== i))}><Trash2 size={12} aria-hidden="true" /></button>
          </div>
        ))}
      </Block>
      <Block title={t("cad.cfd.dataset.extractors")}>
        <div className="flex flex-wrap gap-1.5">
          {catalog.map((entry) => (
            <button key={entry.label} type="button" style={button(false)} data-testid="sim-dataset-catalog"
              onClick={() => touch(setExtractors)([...extractors, { ...entry.extractor, name: uniqueName(entry.extractor.name, extractors.map((e) => e.name)) }])}>
              + {entry.label}
            </button>
          ))}
        </div>
        {extractors.map((ex, i) => (
          <ExtractorRow key={i} ex={ex} onChange={(next) => touch(setExtractors)(extractors.map((x, j) => (j === i ? next : x)))}
            onRemove={() => touch(setExtractors)(extractors.filter((_, j) => j !== i))} />
        ))}
      </Block>
      <Block title={t("cad.cfd.dataset.policy")}>
        <span style={hint}>{t("cad.cfd.dataset.policyHint")}</span>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {ROW_FLAGS.map((f) => (
            <label key={f} className="flex items-center justify-between gap-2" style={mono(11.5)}>
              {t(`cad.cfd.dataset.flag_${f}`)}
              <select value={policy[f]} style={small} data-testid={`sim-dataset-policy-${f}`}
                onChange={(e) => touch(setPolicy)({ ...policy, [f]: e.target.value as PolicyChoice })}>
                <option value="exclude">{t("cad.cfd.dataset.choice_exclude")}</option>
                <option value="label">{t("cad.cfd.dataset.choice_label")}</option>
              </select>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")} title={t("cad.cfd.dataset.sigmaHint")}>{t("cad.cfd.dataset.sigma")}
            <select value={sigmaQoi} style={small} onChange={(e) => touch(setSigmaQoi)(e.target.value)}>
              <option value="">{t("cad.cfd.dataset.sigmaNone")}</option>
              {extractors.filter((e) => e.kind === "cfd_coefficient").map((e) => <option key={e.name} value={e.name}>{e.name}</option>)}
            </select></label>
          <label className="flex flex-col gap-0.5" style={mono(10.5, "var(--ink-dim)")}>{t("cad.cfd.dataset.fidelityLabel")}
            <input value={fidelity} placeholder={engine} style={{ ...small, width: 110 }} onChange={(e) => touch(setFidelity)(e.target.value)} /></label>
          <label className="flex items-center gap-1.5" style={mono(11.5)}>
            <input type="checkbox" checked={parquet} onChange={(e) => touch(setParquet)(e.target.checked)} />{t("cad.cfd.dataset.parquet")}</label>
        </div>
      </Block>
      <div className="flex flex-wrap gap-2">
        <button type="button" style={button(false)} disabled={busy || !extractors.length} onClick={() => void call(false)} data-testid="sim-dataset-preview">{t("cad.cfd.dataset.preview")}</button>
        <button type="button" style={button(true)} disabled={busy || !preview} onClick={() => void call(true)} data-testid="sim-dataset-publish">{t("cad.cfd.dataset.publish")}</button>
      </div>
      {errors.length ? <ul role="alert" style={mono(11, "#EF4444")}>{errors.map((e, i) => <li key={i}>{e.campo}: {e.mensaje} ({e.regla})</li>)}</ul> : null}
      {message ? <Note tone="error">{message}</Note> : null}
      {preview && c ? (
        <div className="flex flex-col gap-1" data-testid="sim-dataset-preview-result">
          <span style={mono(12)}>{t("cad.cfd.dataset.counts", { included: c.included, selected: c.selected, excluded: sum(c.excluded), labeled: sum(c.labeled) })}</span>
          <span style={hint}>{ROW_FLAGS.filter((f) => c.excluded[f] || c.labeled[f]).map((f) => `${t(`cad.cfd.dataset.flag_${f}`)}: −${c.excluded[f]} / ⚑${c.labeled[f]}`).join(" · ")}</span>
          {preview.columns.qois.map((q) => <span key={q.name} style={hint}>{q.name} [{q.unit ?? "—"}] · {q.method}</span>)}
          <div className="overflow-x-auto">
            <table style={{ ...mono(11), borderCollapse: "separate", borderSpacing: "10px 2px", margin: "0 -10px" }} data-testid="sim-dataset-rows">
              <thead><tr style={{ color: "var(--ink-dim)" }}>
                {cols.map((col) => <th key={col.name} className="text-right">{col.name}{col.unit && col.unit !== "1" ? ` [${col.unit}]` : ""}</th>)}
                <th className="text-left">{t("cad.cfd.dataset.state")}</th><th className="text-left">run</th>
              </tr></thead>
              <tbody>{preview.rows.map((r, i) => (
                <tr key={i} data-state={String(r.row_state)}>
                  {cols.map((col) => <td key={col.name} className="text-right">{cellText(r[col.name])}</td>)}
                  <td style={{ color: flagsOf(r).length ? "#F59E0B" : "#10B981" }}>{flagsOf(r).map((f) => t(`cad.cfd.dataset.flag_${f}`)).join(", ") || "ok"}</td>
                  <td>{cellText(r.created_from_run)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <span style={hint}>{t("cad.cfd.dataset.sha", { sha: preview.sha256.slice(0, 16) })}…</span>
        </div>
      ) : null}
    </div>
  );
}

export function SimDatasetPanel({ engine }: SimDatasetPanelProps) {
  const t = useT();
  const [datasets, setDatasets] = useState<SimDataset[]>([]);
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState("");
  const refresh = useCallback(async () => {
    const rows = await listDatasets();
    if (rows) setDatasets(rows);
  }, []);
  useEffect(() => {
    let live = true;
    void listDatasets().then((rows) => { if (live && rows) setDatasets(rows); });
    return () => { live = false; };
  }, []);
  const regenerate = async (id: string) => {
    try {
      const d = await regenerateDataset(id);
      setNote(t("cad.cfd.dataset.regenerated", { version: d.version, changed: t(d.changed ? "cad.cfd.dataset.changedYes" : "cad.cfd.dataset.changedNo") }));
      void refresh();
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <section className="flex flex-col gap-2 text-xs" data-testid="sim-dataset-panel">
      <div className="flex items-center justify-between gap-2">
        <strong>{t("cad.cfd.dataset.title")}</strong>
        <div className="flex gap-2">
          <button type="button" style={button(false)} onClick={() => setCreating((v) => !v)} data-testid="sim-dataset-new">{t("cad.cfd.dataset.newDataset")}</button>
          <button type="button" aria-label="refresh" style={button(false)} onClick={() => void refresh()}><RefreshCw size={12} aria-hidden="true" /></button>
        </div>
      </div>
      {creating ? <Fold title={t("cad.cfd.dataset.newDataset")} open>
        <DatasetForm engine={engine} onPublished={(d) => { setCreating(false); setNote(`${d.dataset_id} · ${t("cad.cfd.dataset.version", { n: d.version })}`); void refresh(); }} />
      </Fold> : null}
      {note ? <Note tone="info">{note}</Note> : null}
      {!datasets.length ? <span style={hint}>{t("cad.cfd.dataset.none")}</span> : datasets.map((d) => (
        <div key={d.dataset_id} className="flex flex-col gap-1 rounded border border-[var(--surface-3)] p-1.5" data-testid="sim-dataset-row">
          <span style={mono(11.5)}>{d.dataset_id} · {t("cad.cfd.dataset.version", { n: d.version })} · {d.title} · {t("cad.cfd.dataset.rows", { n: d.n_rows })}</span>
          <span style={hint}>{[...d.columns.inputs, ...d.columns.qois].map((c) => `${c.name}${c.unit && c.unit !== "1" ? ` [${c.unit}]` : ""}`).join(", ")} · {t("cad.cfd.dataset.sha", { sha: d.sha256.slice(0, 12) })}</span>
          <span style={hint}>{t("cad.cfd.dataset.dataSource")}: {d.data_source.path}</span>
          {d.stale ? <Note tone="warn">{t("cad.cfd.dataset.stale", { reasons: d.stale_reasons.map((r) => r.message).join("; ") })}</Note> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" style={button(false)} onClick={() => void downloadDataset(d.dataset_id, d.version)}>{t("cad.cfd.dataset.download")}</button>
            <button type="button" style={button(false)} onClick={() => void regenerate(d.dataset_id)} data-testid="sim-dataset-regenerate">{t("cad.cfd.dataset.regenerate")}</button>
          </div>
        </div>
      ))}
    </section>
  );
}
