"use client";

import { useState } from "react";
import { Code2 } from "lucide-react";
import type { Widget, RunSummary, CustomJsWidgetConfig } from "./types";
import { customJsConfigOf, designRunOf, isComparisonWidget, resolveNested } from "./types";
import { ParamControls } from "./customjs/ParamControls";
import { CustomJsEditorModal } from "./customjs/CustomJsEditorModal";

const inputClass = "w-full bg-[#1a2030] border border-white/10 rounded-md px-2.5 py-1.5 text-[12px] text-white/80 focus:outline-none focus:border-[#007bff] transition-colors";
const selectClass = inputClass;

function Label({ children }: { children: React.ReactNode }) {
  return <label className="text-[10px] text-white/40 uppercase tracking-wider font-bold">{children}</label>;
}

// Collect all field paths available in a result object (up to 2 levels deep)
function collectPaths(obj: Record<string, unknown>, prefix = ""): string[] {
  if (!obj || typeof obj !== "object") return [];
  const paths: string[] = [];
  for (const key of Object.keys(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    paths.push(full);
    const val = (obj as Record<string, unknown>)[key];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      paths.push(...collectPaths(val as Record<string, unknown>, full));
    }
  }
  return paths;
}

/** Corridas del historial que son de DISEÑO (tienen engine.run() anidado). */
function designRuns(runs: RunSummary[]): RunSummary[] {
  return runs.filter(r => designRunOf(r) !== undefined);
}

/** Nombres de QoI disponibles en las corridas seleccionadas (unión ordenada). */
function availableQois(runs: RunSummary[], runIds: number[]): string[] {
  const set = new Set<string>();
  for (const r of runs) {
    if (!runIds.includes(r.id)) continue;
    for (const q of designRunOf(r)?.qoi_names ?? []) set.add(q);
  }
  return [...set];
}

function runLabel(r: RunSummary): string {
  const date = r.started_at ? new Date(r.started_at).toLocaleDateString() : "?";
  return `Run #${r.id} · ${r.status} · ${date}`;
}

/** Sección de configuración de los 3 widgets de comparación multi-run (D-105). */
function ComparisonConfig({
  widget,
  runs,
  setConfig,
}: {
  widget: Widget;
  runs: RunSummary[];
  setConfig: (key: string, value: unknown) => void;
}) {
  const candidates = designRuns(runs);
  const runIds = (widget.config.run_ids as number[] | undefined) ?? [];
  const qoi = availableQois(runs, runIds);

  const toggleRun = (id: number) => {
    const next = runIds.includes(id) ? runIds.filter(x => x !== id) : [...runIds, id];
    setConfig("run_ids", next);
  };
  const toggleQoi = (name: string) => {
    const cur = (widget.config.qois as string[] | undefined) ?? [];
    const next = cur.includes(name) ? cur.filter(x => x !== name) : [...cur, name];
    setConfig("qois", next);
  };

  return (
    <div className="border-t border-white/5 pt-3 flex flex-col gap-3">
      <div className="text-[10px] text-white/30 uppercase tracking-widest font-bold">Corridas a comparar</div>

      {candidates.length === 0 ? (
        <p className="text-[11px] text-white/30 leading-snug">
          No hay corridas de diseño en el historial todavía.
        </p>
      ) : (
        <div className="flex flex-col gap-1 max-h-[180px] overflow-y-auto">
          {candidates.map(r => (
            <label
              key={r.id}
              className="flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-white/5"
            >
              <input
                type="checkbox"
                checked={runIds.includes(r.id)}
                onChange={() => toggleRun(r.id)}
                className="accent-[var(--ink-muted)]"
              />
              <span className="text-[11px] font-mono text-white/70 truncate">{runLabel(r)}</span>
            </label>
          ))}
        </div>
      )}

      {runIds.length < 2 && (
        <p className="text-[11px] leading-snug" style={{ color: "var(--warning)" }}>
          Selecciona dos o más corridas para comparar QoIs, frentes de Pareto y parámetros θ.
        </p>
      )}

      {/* Config específica por tipo — sólo con ≥ 2 runs y QoIs disponibles. */}
      {runIds.length >= 2 && widget.type === "qoi_comparison_table" && qoi.length > 0 && (
        <div className="flex flex-col gap-1">
          <Label>QoIs (vacío = todas)</Label>
          <div className="flex flex-col gap-0.5 max-h-[140px] overflow-y-auto">
            {qoi.map(q => (
              <label key={q} className="flex items-center gap-2 px-1 py-0.5 rounded cursor-pointer hover:bg-white/5">
                <input
                  type="checkbox"
                  checked={((widget.config.qois as string[] | undefined) ?? []).includes(q)}
                  onChange={() => toggleQoi(q)}
                  className="accent-[var(--ink-muted)]"
                />
                <span className="text-[11px] font-mono text-white/70">{q}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {runIds.length >= 2 && widget.type === "pareto_overlay" && qoi.length > 0 && (
        <>
          <div className="flex flex-col gap-1">
            <Label>Eje X</Label>
            <select
              className={selectClass}
              value={String(widget.config.x_axis ?? qoi[0] ?? "")}
              onChange={e => setConfig("x_axis", e.target.value)}
            >
              {qoi.map(q => <option key={q} value={q}>{q}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label>Eje Y</Label>
            <select
              className={selectClass}
              value={String(widget.config.y_axis ?? qoi[1] ?? qoi[0] ?? "")}
              onChange={e => setConfig("y_axis", e.target.value)}
            >
              {qoi.map(q => <option key={q} value={q}>{q}</option>)}
            </select>
          </div>
        </>
      )}

      {runIds.length >= 2 && widget.type === "theta_delta" && (
        <p className="text-[11px] text-white/30 leading-snug">
          Difea los parámetros θ del candidato recomendado de cada corrida contra la
          primera seleccionada (línea base).
        </p>
      )}
    </div>
  );
}

/** Sección de un widget CustomJS (260913-dqw): descripción, parámetros y editor. */
function CustomJsConfig({
  widget,
  data,
  onUpdate,
}: {
  widget: Widget;
  data: unknown;
  onUpdate: (w: Widget) => void;
}) {
  const [editing, setEditing] = useState(false);
  const cfg = customJsConfigOf(widget.config);

  const setValue = (name: string, value: unknown) =>
    onUpdate({ ...widget, config: { ...widget.config, values: { ...cfg.values, [name]: value } } });
  const saveConfig = (next: CustomJsWidgetConfig) =>
    onUpdate({ ...widget, config: { ...widget.config, ...next } });

  return (
    <div className="border-t border-white/5 pt-3 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="text-[10px] text-white/30 uppercase tracking-widest font-bold">Custom JS</div>
        <span className="text-[9px] font-mono uppercase tracking-wider text-white/30">
          {cfg.source === "quo" ? "QUO" : "manual"}
        </span>
      </div>
      {cfg.description && (
        <p className="text-[11px] text-white/40 leading-snug">{cfg.description}</p>
      )}
      <button
        onClick={() => setEditing(true)}
        className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium transition-all hover:brightness-110"
        style={{
          color: "var(--ink-primary)",
          background: "color-mix(in srgb, var(--electric) 18%, transparent)",
          border: "1px solid color-mix(in srgb, var(--electric) 40%, transparent)",
        }}
      >
        <Code2 size={13} /> Editar código
      </button>

      <div className="flex flex-col gap-1">
        <Label>Parámetros</Label>
        <ParamControls params={cfg.params} values={cfg.values} onChange={setValue} />
      </div>

      {editing && (
        <CustomJsEditorModal
          config={cfg}
          data={data}
          onSave={saveConfig}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

export function WidgetConfigPanel({
  widget,
  runs,
  onUpdate,
}: {
  widget: Widget | null;
  runs: RunSummary[];
  onUpdate: (w: Widget) => void;
}) {
  if (!widget) {
    return (
      <div className="w-[220px] shrink-0 bg-[#1a2030] border-l border-white/5 flex items-center justify-center">
        <p className="text-[12px] text-white/20 text-center px-4">Select a widget to configure it</p>
      </div>
    );
  }

  const set = (key: keyof Widget, value: unknown) => onUpdate({ ...widget, [key]: value });
  const setBinding = (key: keyof Widget["binding"], value: unknown) =>
    onUpdate({ ...widget, binding: { ...widget.binding, [key]: value } });
  const setConfig = (key: string, value: unknown) =>
    onUpdate({ ...widget, config: { ...widget.config, [key]: value } });

  const selectedRun = runs.find(r => r.id === widget.binding.run_id) ?? runs[0] ?? null;
  const nodeIds = selectedRun ? Object.keys(selectedRun.results) : [];
  const nodeResult = selectedRun?.results?.[widget.binding.node_id] ?? {};
  const fieldPaths = collectPaths(nodeResult as Record<string, unknown>);
  const boundData = widget.binding.field_path ? resolveNested(nodeResult, widget.binding.field_path) : nodeResult;

  const comparison = isComparisonWidget(widget.type);

  return (
    <div className="w-[220px] shrink-0 bg-[#1a2030] border-l border-white/5 flex flex-col gap-3 p-3 overflow-y-auto">
      <div className="text-[11px] text-white/60 font-semibold">Widget Config</div>

      <div className="flex flex-col gap-1">
        <Label>Title</Label>
        <input
          className={inputClass}
          value={String(widget.config.title ?? "")}
          onChange={e => setConfig("title", e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label>Type</Label>
        <select className={selectClass} value={widget.type} onChange={e => set("type", e.target.value as Widget["type"])}>
          <option value="PlotlyChart">Chart</option>
          <option value="MetricCard">Metric Card</option>
          <option value="DataTable">Data Table</option>
          <option value="Markdown">Markdown</option>
          <option value="qoi_comparison_table">Comparar QoIs</option>
          <option value="pareto_overlay">Overlay de Pareto</option>
          <option value="theta_delta">Δθ candidatos</option>
          <option value="CustomJS">Custom JS</option>
        </select>
      </div>

      {comparison ? (
        <ComparisonConfig widget={widget} runs={runs} setConfig={setConfig} />
      ) : (
        <div className="border-t border-white/5 pt-3">
          <div className="text-[10px] text-white/30 uppercase tracking-widest font-bold mb-2">Data Binding</div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <Label>Run</Label>
              <select
                className={selectClass}
                value={widget.binding.run_id ?? ""}
                onChange={e => setBinding("run_id", Number(e.target.value) || null)}
              >
                <option value="">— select run —</option>
                {runs.map(r => (
                  <option key={r.id} value={r.id}>
                    Run #{r.id} · {r.status} · {r.started_at ? new Date(r.started_at).toLocaleDateString() : "?"}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label>Node</Label>
              <select
                className={selectClass}
                value={widget.binding.node_id}
                onChange={e => setBinding("node_id", e.target.value)}
              >
                <option value="">— select node —</option>
                {nodeIds.map(id => <option key={id} value={id}>{id}</option>)}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label>Field</Label>
              <select
                className={selectClass}
                value={widget.binding.field_path}
                onChange={e => setBinding("field_path", e.target.value)}
              >
                <option value="">— select field —</option>
                {fieldPaths.map(fp => <option key={fp} value={fp}>{fp}</option>)}
              </select>
            </div>
          </div>
        </div>
      )}

      {widget.type === "Markdown" && (
        <div className="flex flex-col gap-1">
          <Label>Content</Label>
          <textarea
            className={inputClass + " resize-none"}
            rows={6}
            value={String(widget.config.content ?? "")}
            onChange={e => setConfig("content", e.target.value)}
            placeholder="# My notes&#10;Write **markdown** here..."
          />
        </div>
      )}

      {widget.type === "MetricCard" && (
        <div className="flex flex-col gap-1">
          <Label>Suffix</Label>
          <input
            className={inputClass}
            value={String(widget.config.suffix ?? "")}
            onChange={e => setConfig("suffix", e.target.value)}
            placeholder="e.g. %, ms, rows"
          />
        </div>
      )}

      {widget.type === "CustomJS" && (
        <CustomJsConfig widget={widget} data={boundData} onUpdate={onUpdate} />
      )}
    </div>
  );
}
