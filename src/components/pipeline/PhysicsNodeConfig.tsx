"use client";

// @pipeline-ui-gate

// Config compartida de los nodos PINN (pinnResidual) y Neural Operator
// (neuralOperatorSurrogate) — D-55/RQ-2.2-2/PHY-13, plan 02-08.
//
// PINN: filas de términos de residual PARAMETRIZABLES por el usuario (RQ-2.2-2):
//   plantilla conocida | editor fn_src (Monaco, solo texto — cero eval/Function,
//   T-02-31; el mismo aviso de sandbox del plan 07) + weight + kind soft|hard.
//   feature_cols/target_cols (multi-select si hay columnas aguas arriba; fallback
//   input CSV), physics_weight, y selector de backend con degradación HONESTA:
//   "Core" siempre; "PhysicsNeMo" habilitado SOLO si el probe lo reporta
//   disponible — deshabilitado con el helper EXACTO "Instala quasar[physicsnemo]".
//
// NeuralOp: select de model_name poblado por introspección del CapabilityReport
//   (PHY-13). Sin physicsnemo, panel degradado con el helper y nodo no-ejecutable.
//
// D-230 (11.5-36): todo el copy sale de `useT` bajo `pipeline.nodeConfig.physics.*`;
// los identificadores (fn_src, feature_cols, phys_w, epochs, ens_k) no se traducen.

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { labelStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { getPhysicsCapabilities, findBackend, type PhysicsCapabilities } from "@/lib/physicsCapabilities";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

// Plantillas de residual first-party conocidas (espejo de RESIDUAL_TEMPLATES del
// backend — residual_engine.py). El autor las elige por id; jamás las redefine.
const KNOWN_TEMPLATES = [
  "turbomachinery_compressor.energy_balance",
  "turbomachinery_compressor.pressure_ratio",
  "turbomachinery_compressor.euler_torque",
];

interface Props {
  kind: "pinnResidual" | "neuralOperatorSurrogate";
  params: Record<string, unknown>;
  columnNames: string[];
  onChange: (p: Record<string, unknown>) => void;
}

interface ResidualTermRow {
  name: string;
  weight: number;
  kind: "soft" | "hard";
  source: "template" | "fn_src";
  template?: string;
  fn_src?: string;
}

const controlClass =
  "w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-md px-2.5 py-2 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)] transition-colors";
const smallControl =
  "bg-[var(--surface-2)] border border-[var(--border)] rounded px-2 py-1 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)]";

/** Lee params.residual (dict {terms:[...]} | string plantilla) → filas editables. */
function readTerms(residual: unknown): ResidualTermRow[] {
  if (typeof residual === "string" && residual) {
    return [{ name: residual.split(".").pop() ?? "residual", weight: 1.0, kind: "soft", source: "template", template: residual }];
  }
  if (residual && typeof residual === "object") {
    const terms = (residual as { terms?: unknown[] }).terms;
    if (Array.isArray(terms)) {
      return terms.map((t) => {
        const term = t as Record<string, unknown>;
        const hasTemplate = typeof term.template === "string" && term.template;
        return {
          name: String(term.name ?? "residual"),
          weight: Number(term.weight ?? 1.0),
          kind: (term.kind === "hard" ? "hard" : "soft") as "soft" | "hard",
          source: hasTemplate ? "template" : "fn_src",
          template: hasTemplate ? String(term.template) : undefined,
          fn_src: !hasTemplate ? String(term.fn_src ?? "") : undefined,
        };
      });
    }
    // dict con {template: "..."} (default de defaultParams).
    const tmpl = (residual as { template?: string }).template;
    if (typeof tmpl === "string" && tmpl) {
      return [{ name: tmpl.split(".").pop() ?? "residual", weight: 1.0, kind: "soft", source: "template", template: tmpl }];
    }
  }
  return [];
}

/** Serializa las filas a un residual_spec dict {terms:[...]} para el backend. */
function writeTerms(rows: ResidualTermRow[]): Record<string, unknown> {
  return {
    terms: rows.map((r) =>
      r.source === "template"
        ? { name: r.name, weight: r.weight, kind: r.kind, template: r.template ?? KNOWN_TEMPLATES[0] }
        : { name: r.name, weight: r.weight, kind: r.kind, fn_src: r.fn_src ?? "" }
    ),
  };
}

// ── Selector de columnas (multi-select con fallback CSV) ──────────────────────
function ColumnsField({
  label, columns, selected, onChange,
}: { label: string; columns: string[]; selected: string[]; onChange: (cols: string[]) => void }) {
  const t = useT();
  if (columns.length === 0) {
    return (
      <div className="flex flex-col gap-1">
        <label style={labelStyle}>{t("pipeline.nodeConfig.physics.csvHint", { label })}</label>
        <input
          type="text"
          className={controlClass}
          placeholder="col_a, col_b"
          value={selected.join(", ")}
          onChange={(e) => onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <label style={labelStyle}>{label}</label>
      <div className="flex flex-col gap-1 max-h-32 overflow-y-auto custom-scrollbar pr-1">
        {columns.map((col) => {
          const checked = selected.includes(col);
          return (
            <label key={col} className="flex items-center gap-2 cursor-pointer group">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onChange(e.target.checked ? [...selected, col] : selected.filter((c) => c !== col))}
                style={{ accentColor: "var(--electric)" }}
              />
              <span className="text-[12px] text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)] truncate">{col}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

// ── Selector de backend con degradación honesta (PHY-13/NFR-6) ────────────────
function BackendSelector({
  value, caps, onChange,
}: { value: string; caps: PhysicsCapabilities | null; onChange: (backend: string) => void }) {
  const t = useT();
  const nemo = caps ? findBackend(caps, "physicsnemo") : undefined;
  const nemoAvailable = !!nemo?.available;
  return (
    <div className="flex flex-col gap-1">
      <label style={labelStyle}>{t("pipeline.nodeConfig.physics.backend")}</label>
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="radio" name="backend" checked={value === "core"} onChange={() => onChange("core")} style={{ accentColor: "var(--electric)" }} />
          <span className="text-[12px] text-[var(--ink-primary)]">{t("pipeline.nodeConfig.physics.core")}</span>
        </label>
        <label className={`flex items-center gap-2 ${nemoAvailable ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
          <input
            type="radio"
            name="backend"
            checked={value === "physicsnemo"}
            disabled={!nemoAvailable}
            onChange={() => nemoAvailable && onChange("physicsnemo")}
            style={{ accentColor: "var(--electric)" }}
          />
          <span className="text-[12px] text-[var(--ink-primary)]">{t("pipeline.nodeConfig.physics.physicsNeMo")}</span>
        </label>
        {!nemoAvailable && (
          <div
            className="text-[12px] rounded px-2 py-1"
            style={{ background: "color-mix(in oklch, var(--warning) 8%, transparent)", border: "1px solid color-mix(in oklch, var(--warning) 30%, transparent)", color: "var(--warning)" }}
          >
            {t("pipeline.nodeConfig.physics.installHelper")}
          </div>
        )}
      </div>
    </div>
  );
}

export function PhysicsNodeConfig({ kind, params, columnNames, onChange }: Props) {
  const t = useT();
  const set = (key: string, value: unknown) => onChange({ ...params, [key]: value });
  const [caps, setCaps] = useState<PhysicsCapabilities | null>(null);

  useEffect(() => {
    let alive = true;
    getPhysicsCapabilities().then((c) => { if (alive) setCaps(c); });
    return () => { alive = false; };
  }, []);

  // ── Neural Operator Surrogate ──
  if (kind === "neuralOperatorSurrogate") {
    const nemo = caps ? findBackend(caps, "physicsnemo") : undefined;
    const nemoAvailable = !!nemo?.available;
    const models = nemo?.models ?? [];
    const modelName = String(params.model_name ?? "FNO");
    return (
      <div className="space-y-4">
        {!caps ? (
          <div className="flex items-center gap-2 text-[12px] text-[var(--ink-dim)] py-2">
            <Loader2 size={14} className="animate-spin" /> {t("pipeline.nodeConfig.physics.querying")}
          </div>
        ) : !nemoAvailable ? (
          <div
            className="rounded-lg px-3 py-2 space-y-1"
            style={{ background: "color-mix(in oklch, var(--warning) 8%, transparent)", border: "1px solid color-mix(in oklch, var(--warning) 30%, transparent)" }}
          >
            <div className="text-[12px] font-semibold" style={{ color: "var(--warning)" }}>
              {t("pipeline.nodeConfig.physics.degradedHeading")}
            </div>
            <div className="text-[12px]" style={{ color: "var(--warning)" }}>{t("pipeline.nodeConfig.physics.installHelper")}</div>
            {nemo?.reason && <div className="text-[12px] text-[var(--ink-dim)]">{nemo.reason}</div>}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <label style={labelStyle}>{t("pipeline.nodeConfig.physics.model")}</label>
            <select className={controlClass} value={modelName} onChange={(e) => set("model_name", e.target.value)}>
              {models.length === 0 && <option value={modelName}>{modelName}</option>}
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        )}
        <BackendSelector value={String(params.backend ?? "physicsnemo")} caps={caps} onChange={(b) => set("backend", b)} />
      </div>
    );
  }

  // ── PINN (residual-defined) ──
  const rows = readTerms(params.residual);
  const updateRow = (idx: number, patch: Partial<ResidualTermRow>) => {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    set("residual", writeTerms(next));
  };
  const addRow = () => set("residual", writeTerms([
    ...rows,
    { name: `residual_${rows.length + 1}`, weight: 1.0, kind: "soft", source: "template", template: KNOWN_TEMPLATES[0] },
  ]));
  const removeRow = (idx: number) => set("residual", writeTerms(rows.filter((_, i) => i !== idx)));

  return (
    <div className="space-y-4">
      {/* Términos de residual parametrizables (RQ-2.2-2) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <label style={labelStyle}>{t("pipeline.nodeConfig.physics.terms")}</label>
          <button
            type="button"
            onClick={addRow}
            className="flex items-center gap-1 px-2 py-0.5 rounded text-[12px]"
            style={{ color: "var(--electric)", border: "1px solid color-mix(in oklch, var(--electric) 30%, transparent)" }}
          >
            <Plus size={11} /> {t("pipeline.nodeConfig.physics.addTerm")}
          </button>
        </div>

        {rows.length === 0 && (
          <p className="text-[12px] text-[var(--ink-dim)] italic">{t("pipeline.nodeConfig.physics.noTerms")}</p>
        )}

        {rows.map((row, idx) => (
          <div key={idx} className="rounded-lg p-2 space-y-2" style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="flex items-center gap-2">
              <input
                className={`flex-1 ${smallControl}`}
                value={row.name}
                placeholder={t("pipeline.nodeConfig.physics.namePlaceholder")}
                onChange={(e) => updateRow(idx, { name: e.target.value })}
              />
              <select className={smallControl} value={row.source} onChange={(e) => updateRow(idx, { source: e.target.value as "template" | "fn_src" })}>
                <option value="template">{t("pipeline.nodeConfig.physics.template")}</option>
                <option value="fn_src">{t("pipeline.nodeConfig.physics.fnSrc")}</option>
              </select>
              <button
                type="button"
                onClick={() => removeRow(idx)}
                aria-label={t("pipeline.nodeConfig.physics.removeTerm")}
                className="text-[var(--ink-dim)] hover:text-[var(--error)] p-1"
              >
                <Trash2 size={13} />
              </button>
            </div>

            {row.source === "template" ? (
              <select className={`w-full ${smallControl}`} value={row.template ?? KNOWN_TEMPLATES[0]} onChange={(e) => updateRow(idx, { template: e.target.value })}>
                {KNOWN_TEMPLATES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            ) : (
              <div>
                <div style={{ height: 120, border: "1px solid color-mix(in oklch, var(--electric) 30%, transparent)", borderRadius: 6, overflow: "hidden" }}>
                  <MonacoEditor
                    height="120px"
                    language="python"
                    theme="vs-dark"
                    value={row.fn_src ?? ""}
                    onChange={(val) => updateRow(idx, { fn_src: val ?? "" })}
                    options={{ minimap: { enabled: false }, fontSize: 12, lineNumbers: "on", scrollBeyondLastLine: false, wordWrap: "on", automaticLayout: true }}
                  />
                </div>
                <p className="text-[12px] text-[var(--ink-dim)] mt-1 leading-relaxed">
                  {t("pipeline.nodeConfig.physics.sandboxNote")}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label style={labelStyle}>{t("pipeline.nodeConfig.physics.weight")}</label>
                <input
                  type="number"
                  step={0.1}
                  className={smallControl}
                  value={row.weight}
                  onChange={(e) => updateRow(idx, { weight: Number(e.target.value) })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label style={labelStyle}>{t("pipeline.nodeConfig.physics.kind")}</label>
                <select className={smallControl} value={row.kind} onChange={(e) => updateRow(idx, { kind: e.target.value as "soft" | "hard" })}>
                  <option value="soft">{t("pipeline.nodeConfig.physics.soft")}</option>
                  <option value="hard">{t("pipeline.nodeConfig.physics.hard")}</option>
                </select>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* feature_cols / target_cols */}
      <ColumnsField label="feature_cols" columns={columnNames} selected={(params.feature_cols as string[]) ?? []} onChange={(c) => set("feature_cols", c)} />
      <ColumnsField label="target_cols" columns={columnNames} selected={(params.target_cols as string[]) ?? []} onChange={(c) => set("target_cols", c)} />

      {/* physics_weight + epochs + ensemble_k */}
      <div className="grid grid-cols-3 gap-2">
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>{t("pipeline.nodeConfig.physics.physicsWeight")}</label>
          <input type="number" step={0.1} className={controlClass} value={Number(params.physics_weight ?? 1.0)} onChange={(e) => set("physics_weight", Number(e.target.value))} />
        </div>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>{t("pipeline.nodeConfig.physics.epochs")}</label>
          <input type="number" min={1} className={controlClass} value={Number(params.epochs ?? 200)} onChange={(e) => set("epochs", Math.max(1, Number(e.target.value) || 200))} />
        </div>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>{t("pipeline.nodeConfig.physics.ensembleK")}</label>
          <input type="number" min={1} className={controlClass} value={Number(params.ensemble_k ?? 1)} onChange={(e) => set("ensemble_k", Math.max(1, Number(e.target.value) || 1))} />
        </div>
      </div>

      <BackendSelector value={String(params.backend ?? "core")} caps={caps} onChange={(b) => set("backend", b)} />
    </div>
  );
}
