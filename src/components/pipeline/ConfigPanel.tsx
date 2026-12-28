"use client";

// @pipeline-ui-gate

import { useLocale, useT } from "@/lib/i18n";
import { labelStyle, Notice } from "@/components/phy/ui";
import { chrome } from "@/lib/ui/chrome";
import type { NodeSchema, NodeSpec, ValidationIssue } from "@/lib/pipeline/contracts";

import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Settings2, Table2, AlertCircle, Target, Download, Expand, Loader2 } from "lucide-react";
import { exportPipelineModel, API_BASE, fetchDemoDatasets, loadDemoDataset, loadSavedDataset, downloadSavedReport, type DemoDataset } from "@/lib/api";
import { DJANGO_API_BASE, fetchWithAuth } from "@/lib/auth";
import { agentDataLoaded } from "@/lib/agent-events";
import { CustomPythonEditorModal } from "./CustomPythonEditorModal";
import { type TrainConfig, TrainConfigModal } from "../neural/TrainConfigModal";
import { InverseDesignConfigModal } from "./InverseDesignConfigModal";
import { DomainModelNodeConfig } from "./DomainModelNodeConfig";
import { PhysicsNodeConfig } from "./PhysicsNodeConfig";
import { PhycoreDesignNodeConfig } from "./PhycoreDesignNodeConfig";
import { CadGeometryNodeConfig } from "./CadGeometryNodeConfig";
import { LoadEmbeddingsConfig } from "./LoadEmbeddingsConfig";
import { VizChart } from "./viz/VizChart";
import { DataGrid } from "./viz/DataGrid";
import { CommitText, Switch as VizSwitch } from "./viz/VizOptionsPanel";
import { LEGEND_POSITIONS, PALETTE_NAMES, normalizeVizOptions, numberOrNull } from "@/lib/pipeline/vizChart";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });
const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });
import type { Node } from "@xyflow/react";
import { NODE_META, IO_PORT_COLORS, type NodeKind, type DatasetInfo, type IOPort, type IOContract, type IOPortType } from "./nodeTypes";
import type { PipelineNodeData } from "./nodes/PipelineNode";
import type { NodeResult } from "@/lib/api";
import { usePipelineStore, type UserOpsOutcome } from "@/stores/pipeline";

interface ConfigPanelProps {
  node: Node<PipelineNodeData> | null;
  columnNames: string[];
  numericColumns: string[];
  datasetInfo: DatasetInfo | null;
  onParamsChange: (nodeId: string, params: Record<string, unknown>) => void | Promise<UserOpsOutcome>;
  /** S6 (11.5-30): catálogo del nodo; marca los parámetros obligatorios. */
  spec?: NodeSpec;
  /** S6: esquema inferido de la entrada del nodo (POST /api/pipeline/schema), sin ejecutar. */
  schema?: NodeSchema;
  /** S6: problemas de la validación en vivo que tocan a este nodo. */
  issues?: ValidationIssue[];
  /** S6/C-11: con una corrida activa los campos son de sólo lectura. */
  running?: boolean;
  /** S6: nombre del parámetro que recibe el foco («Ir al campo»). */
  focusField?: string;
  /** S6: nodos que dependen de éste (nota de impacto del pie). */
  dependentsCount?: number;
  /** S6: «Ejecutar hasta aquí» cuando las columnas son desconocidas. */
  onRunUpToHere?: () => void;
}

/** Estado de campo compartido por las filas de Configurar; `active` es falso sin ninguna prop S6 (render heredado). */
interface FieldState {
  active: boolean;
  nodeId: string;
  spec?: NodeSpec;
  issues: ValidationIssue[];
  readOnly: boolean;
  focusField?: string;
  /** Columnas desconocidas hasta ejecutar: los selectores de columna quedan deshabilitados. */
  columnsLocked: boolean;
  /** Columna → nodo que la crea (esquema inferido). */
  created: Record<string, string>;
}
const FieldContext = createContext<FieldState>({ active: false, nodeId: "", issues: [], readOnly: false, columnsLocked: false, created: {} });

const NUMERIC_DTYPE = /^(u?int|float|double|decimal|number)/i;
const TEXT_INPUT_TYPES = new Set(["text", "number", "search", "email", "url", "password", "tel"]);

const selectClass =
  "w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-md px-2.5 py-2 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)] transition-colors";
const inputClass =
  "w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-md px-2.5 py-2 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)] transition-colors";

type FieldProps = Record<string, unknown> & { style?: React.CSSProperties };

/**
 * Fila etiqueta + control. Con `param` y las props S6 de ConfigPanel añade: asterisco de obligatorio
 * (catálogo), error «Este campo es obligatorio.» (validación en vivo), sólo lectura durante la
 * ejecución y el marcador de foco. Sin `param` o sin props S6 conserva el render heredado.
 */
function LabeledRow({ label, param, children }: { label: string; param?: string; children: React.ReactNode }) {
  const t = useT();
  const { locale } = useLocale();
  const ctx = useContext(FieldContext);
  const spec = param ? ctx.spec?.params.find((p) => p.name === param) : undefined;
  const required = !!spec?.required;
  const invalid = !!param && ctx.issues.some((i) => i.code === "REQUIRED_PARAM" && i.param === param);
  const controlId = param ? `cfg-${ctx.nodeId}-${param}` : undefined;
  const errorId = param ? `cfg-err-${ctx.nodeId}-${param}` : undefined;
  const help = ctx.active ? spec?.help?.[locale] : undefined;

  const fieldStyle: React.CSSProperties = {
    height: 40, background: chrome.composer, borderRadius: 12,
    border: `1px solid ${invalid ? "var(--warning)" : "rgba(255,255,255,0.10)"}`,
  };
  const fieldProps: FieldProps | undefined = param ? {
    id: controlId,
    "data-field": param,
    ...(required ? { "aria-required": "true" } : {}),
    ...(invalid ? { "aria-invalid": "true", "aria-describedby": errorId } : {}),
    ...(ctx.readOnly ? { "aria-readonly": "true" } : {}),
    ...(ctx.focusField === param ? { autoFocus: true, "data-autofocus": "true" } : {}),
  } : undefined;

  const decorate = (child: React.ReactNode): React.ReactNode => {
    if (!fieldProps || !isValidElement(child)) return child;
    const el = child as React.ReactElement<Record<string, unknown>>;
    if (el.type === ColumnSelect || el.type === ColumnCheckboxes) {
      return cloneElement(el, { fieldProps: { ...fieldProps, ...(ctx.active ? { style: fieldStyle } : {}) } });
    }
    if (el.type !== "input" && el.type !== "select" && el.type !== "textarea") return child;
    const kind = String(el.props.type ?? "text");
    const textual = el.type === "textarea" || (el.type === "input" && TEXT_INPUT_TYPES.has(kind));
    const extra: FieldProps = { ...fieldProps };
    if (ctx.readOnly) {
      if (textual) extra.readOnly = true;
      else extra.disabled = true;
    }
    if (ctx.active && (textual || el.type === "select")) extra.style = { ...(el.props.style as React.CSSProperties | undefined), ...fieldStyle };
    return cloneElement(el, extra);
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={controlId} style={ctx.active ? { ...labelStyle, fontSize: "12px", fontWeight: 600, textTransform: "none", letterSpacing: 0, fontFamily: "inherit", color: "var(--ink-muted)" } : labelStyle}>
        {label}
        {required && (
          <>
            <span aria-hidden="true" style={{ color: "var(--warning)", marginLeft: 4 }}>*</span>
            <span className="sr-only">{t("pipeline.sheet.required")}</span>
          </>
        )}
      </label>
      {Children.map(children, decorate)}
      {help && <span className="text-[12px] text-[var(--ink-dim)]">{help}</span>}
      {invalid && (
        <span id={errorId} className="text-[12px]" style={{ color: "var(--warning)" }}>{t("pipeline.sheet.requiredError")}</span>
      )}
    </div>
  );
}

/** Selector de una columna: lee el esquema inferido (opciones sugeridas) y se bloquea si es desconocido. */
function ColumnSelect({
  value, onChange, placeholder, columns, fieldProps,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  columns: string[];
  fieldProps?: FieldProps;
}) {
  const t = useT();
  const ctx = useContext(FieldContext);
  const options = value && !columns.includes(value) ? [value, ...columns] : columns;
  return (
    <select
      className={selectClass}
      {...fieldProps}
      value={value}
      disabled={ctx.columnsLocked || ctx.readOnly}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{placeholder}</option>
      {options.map((c) => (
        <option key={c} value={c}>
          {ctx.created[c] ? `${c} · ${t("pipeline.sheet.suggestedColumn", { node: ctx.created[c] })}` : c}
        </option>
      ))}
    </select>
  );
}

function ColumnCheckboxes({
  allColumns, selected, onChange, accentColor = "var(--electric)", fieldProps,
}: {
  allColumns: string[];
  selected: string[];
  onChange: (cols: string[]) => void;
  accentColor?: string;
  fieldProps?: FieldProps;
}) {
  const t = useT();
  const ctx = useContext(FieldContext);
  if (allColumns.length === 0) {
    if (ctx.columnsLocked) return null;
    return <p className="text-[12px] text-[var(--ink-dim)] italic">{t("pipeline.config.common.loadADatasetFirst")}</p>;
  }
  const group = Object.fromEntries(Object.entries(fieldProps ?? {}).filter(([k]) => !["style", "autoFocus", "aria-required"].includes(k)));
  return (
    <div role="group" className="flex flex-col gap-1 max-h-44 overflow-y-auto custom-scrollbar pr-1" {...group}>
      {allColumns.map((col) => {
        const checked = selected.includes(col);
        return (
          <label key={col} className="flex items-center gap-2 cursor-pointer group">
            <input
              type="checkbox"
              checked={checked}
              disabled={ctx.columnsLocked || ctx.readOnly}
              onChange={(e) => {
                if (e.target.checked) onChange([...selected, col]);
                else onChange(selected.filter((c) => c !== col));
              }}
              style={{ accentColor }}
            />
            <span className="text-[12px] text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)] truncate">{col}</span>
            {ctx.created[col] && (
              <span className="text-[12px] text-[var(--ink-dim)] truncate">{t("pipeline.sheet.suggestedColumn", { node: ctx.created[col] })}</span>
            )}
          </label>
        );
      })}
    </div>
  );
}

function CustomPythonSection({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [modalOpen, setModalOpen] = useState(false);
  const set = (key: string, value: unknown) => onChange({ ...params, [key]: value });

  const contract = (params.io_contract as IOContract) ?? { inputs: [], outputs: [] };
  const portTypes: IOPortType[] = ["DataFrame", "NumpyArray", "TorchModel", "Dict", "Scalar", "Vocab", "Any"];

  const updatePort = (side: "inputs" | "outputs", idx: number, field: keyof IOPort, value: string) => {
    const ports = [...contract[side]];
    ports[idx] = { ...ports[idx], [field]: value };
    set("io_contract", { ...contract, [side]: ports });
  };
  const addPort = (side: "inputs" | "outputs") =>
    set("io_contract", { ...contract, [side]: [...contract[side], { name: `${side === "inputs" ? "in" : "out"}${contract[side].length + 1}`, type: "DataFrame" as IOPortType }] });
  const removePort = (side: "inputs" | "outputs", idx: number) =>
    set("io_contract", { ...contract, [side]: contract[side].filter((_, i) => i !== idx) });

  const PortList = ({ side }: { side: "inputs" | "outputs" }) => (
    <div className="space-y-1">
      {contract[side].map((port, idx) => (
        <div key={idx} className="flex items-center gap-1.5">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: IO_PORT_COLORS[port.type] ?? "var(--ink-dim)", flexShrink: 0, display: "inline-block" }} />
          <input
            className="flex-1 bg-[var(--surface-2)] border border-[var(--border)] rounded px-2 py-1 text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--electric)]"
            value={port.name}
            onChange={(e) => updatePort(side, idx, "name", e.target.value)}
            placeholder={t("pipeline.config.custom.name")}
          />
          <select
            className="bg-[var(--surface-2)] border border-[var(--border)] rounded px-1 py-1 text-[12px] text-[var(--ink-muted)] focus:outline-none focus:border-[var(--electric)]"
            value={port.type}
            onChange={(e) => updatePort(side, idx, "type", e.target.value)}
          >
            {portTypes.map((type) => <option key={type} value={type}>{({ DataFrame: t("pipeline.config.custom.dataFrame"), NumpyArray: t("pipeline.config.custom.numpyArray"), TorchModel: t("pipeline.config.custom.torchModel"), Dict: t("pipeline.config.custom.dict"), Scalar: t("pipeline.config.custom.scalar"), Vocab: t("pipeline.config.custom.vocab"), Any: t("pipeline.config.custom.any") } as Record<string, string>)[type]}</option>)}
          </select>
          <button onClick={() => removePort(side, idx)} className="text-[var(--ink-dim)] hover:text-[var(--error)] text-[14px] px-1" aria-label={t("pipeline.config.custom.removePort")}>×</button>
        </div>
      ))}
      <button
        onClick={() => addPort(side)}
        className="text-[12px] text-[var(--electric)] hover:text-[var(--electric-bright)] mt-1"
      >
        {side === "inputs" ? t("pipeline.config.custom.addInput") : t("pipeline.config.custom.addOutput")}
      </button>
    </div>
  );

  return (
    <>
      <div className="space-y-3 flex flex-col h-full">
        <div className="grid grid-cols-2 gap-3">
          <LabeledRow label={t("pipeline.config.custom.inputs")}><PortList side="inputs" /></LabeledRow>
          <LabeledRow label={t("pipeline.config.custom.outputs")}><PortList side="outputs" /></LabeledRow>
        </div>
        <LabeledRow label={t("pipeline.config.custom.timeoutS")}>
          <input type="number" className={inputClass} min={5} max={600} value={Number(params.timeout ?? 60)} onChange={(e) => set("timeout", Number(e.target.value))} />
        </LabeledRow>
        <LabeledRow label={t("pipeline.config.custom.pythonCode")}>
          <div className="relative" style={{ height: 180, border: "1px solid color-mix(in oklch, var(--electric) 30%, transparent)", borderRadius: 6, overflow: "hidden" }}>
            <MonacoEditor
              height="180px"
              language="python"
              theme="vs-dark"
              value={String(params.code ?? "")}
              onChange={(val) => set("code", val ?? "")}
              options={{
                minimap: { enabled: false },
                fontSize: 12,
                lineNumbers: "on",
                scrollBeyondLastLine: false,
                tabSize: 4,
                wordWrap: "on",
                automaticLayout: true,
              }}
            />
            <button
              onClick={() => setModalOpen(true)}
              title={t("pipeline.config.custom.openFullEditor")}
              className="absolute top-1.5 right-1.5 flex items-center gap-1 px-2 py-0.5 rounded text-[12px] text-[var(--electric)] bg-[var(--surface-2)]/90 border border-[var(--electric)]/30 hover:border-[var(--electric)]/70 hover:bg-[var(--electric)]/10 transition-all z-10"
            >
              <Expand size={10} />
              {t("pipeline.config.custom.fullEditor")}</button>
          </div>
        </LabeledRow>
        <div className="text-[12px] text-[var(--ink-dim)] mt-1 leading-relaxed">
          {t("pipeline.config.custom.use")}{" "}<code className="text-[var(--electric)]">{t("pipeline.config.custom.inputsName")}</code> {t("pipeline.config.custom.toReadPortsAssign")}{" "}<code className="text-[var(--electric)]">{t("pipeline.config.custom.outputs2")}{" "}{"{"}...{"}"}</code> {t("pipeline.config.custom.atEndOptionallySet")}{" "}<code className="text-[var(--electric)]">{t("pipeline.config.custom.metrics")}</code> {t("pipeline.config.custom.and")}{" "}<code className="text-[var(--electric)]">{t("pipeline.config.custom.chart")}</code>.
        </div>
      </div>

      {modalOpen && (
        <CustomPythonEditorModal
          nodeLabel={t("pipeline.config.custom.customPython")}
          code={String(params.code ?? "")}
          ioContract={contract}
          timeout={Number(params.timeout ?? 60)}
          onSave={(newCode, newContract, newTimeout) => {
            onChange({ ...params, code: newCode, io_contract: newContract, timeout: newTimeout });
          }}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  );
}

function TrainNeuralNetworkSection({
  params,
  columnNames,
  onChange,
}: {
  params: Record<string, unknown>;
  columnNames: string[];
  onChange: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [modalOpen, setModalOpen] = useState(false);
  const targetCols = (params.target_cols as string[]) ?? [];
  const singleTarget = String(params.target ?? "");
  const effectiveTargets = targetCols.length > 0 ? targetCols : (singleTarget ? [singleTarget] : []);

  // Sync params to TrainConfig locally in the modal
  const [internalConfig, setInternalConfig] = useState<TrainConfig>({
    target: singleTarget,
    target_cols: targetCols,
    feature_cols: (params.feature_cols as string[]) ?? [],
    task: String(params.task || "classification"),
    epochs: Number(params.epochs ?? 30),
    lr: Number(params.lr ?? 0.001),
    batch_size: Number(params.batch_size ?? 32),
    use_pinn: Boolean(params.use_pinn ?? false),
    physics_weight: Number(params.physics_weight ?? 0),
  });

  const [architectures, setArchitectures] = useState<any[]>([]);
  const [loadingArchs, setLoadingArchs] = useState(false);
  const [loadingArchConfig, setLoadingArchConfig] = useState(false);

  const [checkpoints, setCheckpoints] = useState<any[]>([]);
  const [loadingCheckpoints, setLoadingCheckpoints] = useState(false);

  useEffect(() => {
    setLoadingArchs(true);
    fetchWithAuth(`${DJANGO_API_BASE}/architectures/`)
      .then(res => res.json())
      .then(data => setArchitectures(data))
      .catch(console.error)
      .finally(() => setLoadingArchs(false));

    setLoadingCheckpoints(true);
    fetchWithAuth(`${API_BASE}/api/nn/checkpoints`)
      .then(res => res.json())
      .then(data => setCheckpoints(data.checkpoints || []))
      .catch(console.error)
      .finally(() => setLoadingCheckpoints(false));
  }, []);

  const handleArchChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const aid = e.target.value;
    if (!aid) {
      onChange({ ...params, architecture_id: null, nn_graph: null });
      return;
    }
    setLoadingArchConfig(true);
    try {
      const res = await fetchWithAuth(`${DJANGO_API_BASE}/architectures/${aid}/`);
      const full = await res.json();
      onChange({ 
        ...params, 
        architecture_id: aid, 
        nn_graph: { nodes: full.config?.nodes || [], edges: full.config?.edges || [] } 
      });
    } catch (err) {
      console.error("Failed to load architecture config", err);
      // Fallback: just clear it
      onChange({ ...params, architecture_id: null, nn_graph: null });
    } finally {
      setLoadingArchConfig(false);
    }
  };

  const handleOpen = () => {
    // Sync current node params into internal modal config when opening
    setInternalConfig({
      target: String(params.target ?? ""),
      target_cols: (params.target_cols as string[]) ?? [],
      feature_cols: (params.feature_cols as string[]) ?? [],
      task: String(params.task || "classification"),
      epochs: Number(params.epochs ?? 30),
      lr: Number(params.lr ?? 0.001),
      batch_size: Number(params.batch_size ?? 32),
      use_pinn: Boolean(params.use_pinn ?? false),
      physics_weight: Number(params.physics_weight ?? 0),
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    // Commit to the actual Node parameters
    onChange({
      ...params,
      target: internalConfig.target,
      target_cols: internalConfig.target_cols,
      feature_cols: internalConfig.feature_cols,
      task: internalConfig.task,
      epochs: internalConfig.epochs,
      lr: internalConfig.lr,
      batch_size: internalConfig.batch_size,
    });
    setModalOpen(false);
  };

  return (
    <>
      <div className="space-y-3">
        <button
          onClick={handleOpen}
          className="w-full flex items-center justify-center gap-2 bg-[var(--success)]/10 hover:bg-[var(--success)]/20 border border-[var(--success)]/30 text-[var(--success)] text-[12px] font-semibold py-2 rounded-lg transition-all"
        >
          <Settings2 size={14} /> {t("pipeline.config.neural.configureTraining")}</button>

        <LabeledRow label={t("pipeline.config.neural.architectureSource")}>
          <div className="relative">
            <select 
              value={String(params.architecture_id || "")}
              onChange={handleArchChange}
              disabled={loadingArchs || loadingArchConfig}
              className={selectClass}
            >
              <option value="">{t("pipeline.config.neural.deriveFromNeuralNetworkViewCurrent")}</option>
              {architectures.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {loadingArchConfig && (
              <div className="absolute right-8 top-1/2 -translate-y-1/2">
                <Loader2 size={14} className="animate-spin text-[var(--ink-muted)]" />
              </div>
            )}
          </div>
        </LabeledRow>

        <LabeledRow label={t("pipeline.config.neural.loadCheckpointWeights")}>
          <div className="relative">
            <select 
              value={String(params.checkpoint_file || "")}
              onChange={(e) => onChange({ ...params, checkpoint_file: e.target.value || null })}
              disabled={loadingCheckpoints}
              className={selectClass}
            >
              <option value="">{t("pipeline.config.neural.startFromScratchNoCheckpoint")}</option>
              {checkpoints.map(c => (
                <option key={c.filename} value={c.filename}>
                  {t("pipeline.config.neural.nameAccAccuracy", { name: c.name, accuracy: c.val_acc ? c.val_acc.toFixed(2) : t("pipeline.config.neural.nA") })}
                </option>
              ))}
            </select>
            {loadingCheckpoints && (
              <div className="absolute right-8 top-1/2 -translate-y-1/2">
                <Loader2 size={14} className="animate-spin text-[var(--ink-muted)]" />
              </div>
            )}
          </div>
        </LabeledRow>

        {effectiveTargets.length > 0 && (
          <div className="text-[12px] text-[var(--ink-muted)] space-y-1 bg-[var(--surface-2)] p-2 rounded-lg border border-[var(--border)]">
            <div><span className="font-semibold uppercase tracking-wider text-[var(--ink-dim)] text-[12px] mr-1">{t("pipeline.config.neural.tGT")}</span> {effectiveTargets.join(", ")}</div>
            <div><span className="font-semibold uppercase tracking-wider text-[var(--ink-dim)] text-[12px] mr-1">{t("pipeline.config.neural.cFG")}</span> {t("pipeline.config.neural.taskEpochsEpochsBsBatchSize", { task: params.task === "regression" ? t("pipeline.config.trainModel.regression") : params.task === "classification" || !params.task ? t("pipeline.config.neural.classification") : String(params.task), epochs: String(params.epochs), batchSize: String(params.batch_size) })}</div>
          </div>
        )}
        <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]" style={{ background: params.architecture_id ? "color-mix(in oklch, var(--electric) 8%, transparent)" : "color-mix(in oklch, var(--success) 8%, transparent)", border: `1px solid ${params.architecture_id ? "color-mix(in oklch, var(--electric) 20%, transparent)" : "color-mix(in oklch, var(--success) 20%, transparent)"}` }}>
          <span style={{ color: params.architecture_id ? "var(--electric)" : "var(--success)" }}>⬡</span>
          <span className="text-[var(--ink-muted)]">
            {params.architecture_id ? t("pipeline.config.neural.usingSavedArchitecture") : t("pipeline.config.neural.architectureDerivedFromNeuralNetworkView")}
          </span>
        </div>
      </div>

      {/* Reusuable config modal! */}
      <TrainConfigModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        datasetCols={columnNames}
        trainConfig={internalConfig}
        setTrainConfig={setInternalConfig}
        onConfirm={handleSave}
        confirmLabel={t("pipeline.config.neural.saveConfiguration")}
      />
    </>
  );
}

async function fetchActiveDatasetInfo(): Promise<DatasetInfo | null> {
  const res = await fetchWithAuth(`${API_BASE}/api/data/session`);
  if (!res.ok) return null;
  const body = await res.json() as { has_df?: boolean; filename?: string | null; rows?: number; columns?: number } | null;
  if (!body?.has_df || !body.filename) return null;
  return { filename: body.filename, rows: Number(body.rows ?? 0), col_count: Number(body.columns ?? 0), columns: [], numericColumns: [] };
}

function DataSourceSection({ datasetInfo: initialInfo }: { datasetInfo: DatasetInfo | null }) {
  const t = useT();
  const [demos, setDemos] = useState<DemoDataset[]>([]);
  const [savedDatasets, setSavedDatasets] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [datasetInfo, setDatasetInfo] = useState<DatasetInfo | null>(initialInfo);

  const refreshActive = () => fetchActiveDatasetInfo().then(info => { if (info) setDatasetInfo(info); }).catch(() => {});

  useEffect(() => {
    void refreshActive();
    fetchDemoDatasets().then(setDemos).catch(() => {});
    fetchWithAuth(`${DJANGO_API_BASE}/datasets/`)
      .then(res => res.json())
      .then(data => {
        // deduplicate by name
        const seen = new Set<string>();
        const deduped = (data || [])
          .slice()
          .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .filter((d: any) => { if (seen.has(d.name)) return false; seen.add(d.name); return true; });
        setSavedDatasets(deduped);
      })
      .catch(() => {});
  }, []);

  const handleSelect = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (!val) return;
    setLoading(true);
    try {
      if (val.startsWith("demo:")) {
        const name = val.replace("demo:", "");
        await loadDemoDataset(name);
        const demo = demos.find((d) => d.name === name);
        if (demo) agentDataLoaded({ filename: name, rows: demo.rows, columns: demo.columns });
      } else if (val.startsWith("saved:")) {
        const id = val.replace("saved:", "");
        const res = await fetchWithAuth(`${DJANGO_API_BASE}/datasets/${id}/`);
        if (res.ok) {
          const data = await res.json();
          if (data.csv_data) {
            await loadSavedDataset(data.csv_data, data.name);
            agentDataLoaded({ filename: data.name, rows: data.rows, columns: data.columns });
          }
        }
      }
      await refreshActive();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
      e.target.value = ""; // reset selector
    }
  };

  return (
    <div className="space-y-4">
      {datasetInfo && (
        <>
          <LabeledRow label={t("pipeline.config.dataSource.currentFile")}>
            <div className="text-[12px] text-[var(--ink-muted)] font-mono bg-[var(--surface-2)] rounded-md px-2.5 py-2 truncate border border-[var(--border)]">
              {datasetInfo.filename}
            </div>
          </LabeledRow>
          <div className="grid grid-cols-2 gap-2">
            <LabeledRow label={t("pipeline.config.dataSource.rows")}>
              <div className="text-[12px] text-[var(--electric)] font-semibold bg-[var(--surface-2)] rounded-md px-2.5 py-2 border border-[var(--electric)]/20">{datasetInfo.rows.toLocaleString()}</div>
            </LabeledRow>
            <LabeledRow label={t("pipeline.config.dataSource.columns")}>
              <div className="text-[12px] text-[var(--cyan)] font-semibold bg-[var(--surface-2)] rounded-md px-2.5 py-2 border border-[var(--cyan)]/20">{datasetInfo.col_count}</div>
            </LabeledRow>
          </div>
        </>
      )}
      {!datasetInfo && (
        <p className="text-[12px] text-[var(--warning)]/70 py-2">
          {t("pipeline.config.dataSource.noDatasetLoadedSelectOneBelowOrGoToData")}</p>
      )}
      <div className="pt-2 border-t border-[var(--border)]">
        <LabeledRow label={t("pipeline.config.dataSource.loadFromDataDrawer")}>
          <div className="relative">
            <select className={selectClass} onChange={handleSelect} disabled={loading} defaultValue="">
              <option value="" disabled>{t("pipeline.config.dataSource.selectDataset")}</option>
              {demos.length > 0 && (
                <optgroup label={t("pipeline.config.dataSource.demos")}>
                  {demos.map(d => <option key={`demo:${d.name}`} value={`demo:${d.name}`}>{t("pipeline.config.dataSource.demoNameRowsRows", { name: d.name, rows: d.rows })}</option>)}
                </optgroup>
              )}
              {savedDatasets.length > 0 && (
                <optgroup label={t("pipeline.config.dataSource.yourDatasets")}>
                  {savedDatasets.map(d => <option key={`saved:${d.id}`} value={`saved:${d.id}`}>{t("pipeline.config.dataSource.nameRowsRows", { name: d.name, rows: d.rows })}</option>)}
                </optgroup>
              )}
            </select>
            {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[var(--ink-muted)]" />}
          </div>
        </LabeledRow>
      </div>
    </div>
  );
}

function InverseDesignSection({
  params,
  numericColumns,
  onChange,
}: {
  params: Record<string, unknown>;
  numericColumns: string[];
  onChange: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [modalOpen, setModalOpen] = useState(false);
  const targetCount = Object.keys((params.desired_outputs as Record<string, number>) || {}).length;
  const limitsCount = Object.keys((params.bounds as Record<string, any>) || {}).length + Object.keys((params.feature_lock as Record<string, any>) || {}).length;
  const constrCount = ((params.constraints as any[]) || []).length;

  return (
    <div className="space-y-4">
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg p-5 text-center">
        <Target size={28} className="mx-auto text-[var(--cyan)] mb-3 opacity-90" />
        <h3 className="text-[14px] font-semibold text-[var(--ink-primary)] mb-1 tracking-wide">{t("pipeline.config.inverseDesign.inverseDesign")}</h3>
        <p className="text-[12px] text-[var(--ink-muted)] mb-5 leading-relaxed">
          {t("pipeline.config.inverseDesign.configureTargetOutputsLimitFeatureBoundsAndApplyStrictPhysical")}</p>

        <div className="flex justify-center gap-6 mb-5">
          <div className="flex flex-col items-center">
            <span className="text-[16px] font-semibold text-[var(--ink-primary)]">{targetCount}</span>
            <span className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest mt-0.5">{t("pipeline.config.inverseDesign.targets")}</span>
          </div>
          <div className="w-px h-8 bg-[var(--surface-3)]"></div>
          <div className="flex flex-col items-center">
            <span className="text-[16px] font-semibold text-[var(--ink-primary)]">{limitsCount}</span>
            <span className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest mt-0.5">{t("pipeline.config.inverseDesign.limits")}</span>
          </div>
          <div className="w-px h-8 bg-[var(--surface-3)]"></div>
          <div className="flex flex-col items-center">
            <span className="text-[16px] font-semibold text-[var(--ink-primary)]">{constrCount}</span>
            <span className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest mt-0.5">{t("pipeline.config.inverseDesign.constraints")}</span>
          </div>
        </div>

        <button
          onClick={() => setModalOpen(true)}
          className="px-6 py-2 rounded-lg text-[12px] font-semibold text-[var(--surface-1)] bg-[var(--cyan)] hover:bg-[var(--cyan)] transition-colors shadow-[0_0_15px_color-mix(in_oklch,var(--cyan)_25%,transparent)]"
        >
          {t("pipeline.config.inverseDesign.openConfiguration")}</button>
      </div>

      <InverseDesignConfigModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        initialParams={params}
        availableColumns={numericColumns}
        onConfirm={onChange}
      />
    </div>
  );
}

function NodeConfig({
  nodeId, running, kind, params, columnNames, numericColumns, datasetInfo, onChange,
}: {
  nodeId: string;
  running: boolean;
  kind: NodeKind;
  params: Record<string, unknown>;
  columnNames: string[];
  numericColumns: string[];
  datasetInfo: DatasetInfo | null;
  onChange: (p: Record<string, unknown>) => void | Promise<UserOpsOutcome>;
}) {
  const t = useT();
  const field = useContext(FieldContext);
  const set = (key: string, value: unknown) => onChange({ ...params, [key]: value });

  switch (kind) {
    case "dataSource":
      return <DataSourceSection datasetInfo={datasetInfo} />;

    case "filterRows":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.filterRows.column")} param="column">
            <ColumnSelect value={String(params.column ?? "")} onChange={(v) => set("column", v)} placeholder={t("pipeline.config.filterRows.selectColumn")} columns={columnNames} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.filterRows.operator")} param="operator">
            <select className={selectClass} value={String(params.operator ?? ">")} onChange={(e) => set("operator", e.target.value)}>
              {[">", "<", "==", "!=", ">=", "<="].map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.filterRows.value")} param="value">
            <input type="text" className={inputClass} placeholder={t("pipeline.config.filterRows.eG05OrMale")} value={String(params.value ?? "")} onChange={(e) => set("value", e.target.value)} />
          </LabeledRow>
        </div>
      );

    case "dropColumns":
      return (
        <LabeledRow label={t("pipeline.config.dropColumns.columnsToDrop")} param="columns">
          <ColumnCheckboxes allColumns={columnNames} selected={(params.columns as string[]) ?? []} onChange={(cols) => set("columns", cols)} />
        </LabeledRow>
      );

    case "handleMissing":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.handleMissing.strategy")} param="strategy">
            <div className="flex flex-col gap-1.5">
              {["mean", "median", "mode", "drop_rows"].map((s) => (
                <label key={s} className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="strategy" value={s} checked={params.strategy === s} onChange={() => set("strategy", s)} style={{ accentColor: "var(--warning)" }} />
                  <span className="text-[12px] text-[var(--ink-muted)] capitalize">{({ mean: t("pipeline.config.handleMissing.mean"), median: t("pipeline.config.handleMissing.median"), mode: t("pipeline.config.handleMissing.mode"), drop_rows: t("pipeline.config.handleMissing.dropRows") } as Record<string, string>)[s]}</span>
                </label>
              ))}
            </div>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.handleMissing.applyToEmptyAll")} param="columns">
            <ColumnCheckboxes allColumns={columnNames} selected={(params.columns as string[]) ?? []} onChange={(cols) => set("columns", cols)} accentColor="var(--warning)" />
          </LabeledRow>
        </div>
      );

    case "standardScaler":
      return (
        <LabeledRow label={t("pipeline.config.standardScaler.columnsToScaleEmptyAllNumeric")} param="columns">
          <ColumnCheckboxes allColumns={numericColumns.length > 0 ? numericColumns : columnNames} selected={(params.columns as string[]) ?? []} onChange={(cols) => set("columns", cols)} accentColor="var(--electric)" />
        </LabeledRow>
      );

    case "oneHotEncode":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.oneHotEncode.columnsToEncodeEmptyAllCategorical")} param="columns">
            <ColumnCheckboxes allColumns={columnNames} selected={(params.columns as string[]) ?? []} onChange={(cols) => set("columns", cols)} accentColor="var(--cyan)" />
          </LabeledRow>
          <LabeledRow label="">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={!!params.drop_first}
                onChange={(e) => set("drop_first", e.target.checked)}
                className="accent-[var(--cyan)]"
              />
              <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.oneHotEncode.dropFirstCategoryAvoidMulticollinearity")}</span>
            </label>
          </LabeledRow>
        </div>
      );

    case "labelEncode":
      return (
        <LabeledRow label={t("pipeline.config.labelEncode.columnsToEncodeEmptyAllCategorical")} param="columns">
          <ColumnCheckboxes allColumns={columnNames} selected={(params.columns as string[]) ?? []} onChange={(cols) => set("columns", cols)} accentColor="var(--cyan)" />
        </LabeledRow>
      );

    case "trainTestSplit": {
      const ratio = Number(params.ratio ?? 0.2);
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.trainTestSplit.testRatioRatio", { ratio: (ratio * 100).toFixed(0) })} param="ratio">
            <input type="range" min={0.1} max={0.5} step={0.05} value={ratio} onChange={(e) => set("ratio", parseFloat(e.target.value))} className="w-full accent-[var(--success)]" />
            <div className="flex justify-between text-[12px] text-[var(--ink-dim)]"><span>10%</span><span>50%</span></div>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.trainTestSplit.randomSeed")} param="seed">
            <input type="number" className={inputClass} value={Number(params.seed ?? 42)} onChange={(e) => set("seed", parseInt(e.target.value, 10))} />
          </LabeledRow>
        </div>
      );
    }

    case "trainModel": {
      const featureCols = columnNames.filter((c) => c !== String(params.target ?? ""));
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.trainModel.algorithm")} param="algorithm">
            <select className={selectClass} value={String(params.algorithm ?? "logistic_regression")} onChange={(e) => set("algorithm", e.target.value)}>
              <optgroup label={t("pipeline.config.trainModel.classification")}>
                <option value="logistic_regression">{t("pipeline.config.trainModel.logisticRegression")}</option>
                <option value="random_forest">{t("pipeline.config.trainModel.randomForest")}</option>
                <option value="gradient_boosting">{t("pipeline.config.trainModel.gradientBoosting")}</option>
              </optgroup>
              <optgroup label={t("pipeline.config.trainModel.regression")}>
                <option value="linear_regression">{t("pipeline.config.trainModel.linearRegression")}</option>
                <option value="ridge">{t("pipeline.config.trainModel.ridgeRegression")}</option>
                <option value="svr">{t("pipeline.config.trainModel.sVR")}</option>
              </optgroup>
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.trainModel.targetColumn")} param="target">
            <ColumnSelect value={String(params.target ?? "")} onChange={(v) => set("target", v)} placeholder={t("pipeline.config.trainModel.selectTarget")} columns={columnNames} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.trainModel.featuresEmptyAllNumeric")} param="features">
            <ColumnCheckboxes allColumns={featureCols} selected={(params.features as string[]) ?? []} onChange={(cols) => set("features", cols)} accentColor="var(--electric)" />
          </LabeledRow>
        </div>
      );
    }

    case "clusterModel": {
      const algo = String(params.algorithm ?? "kmeans");
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.clusterModel.algorithm")} param="algorithm">
            <select className={selectClass} value={algo} onChange={(e) => set("algorithm", e.target.value)}>
              <option value="kmeans">{t("pipeline.config.clusterModel.kMeans")}</option>
              <option value="dbscan">{t("pipeline.config.clusterModel.dBSCAN")}</option>
            </select>
          </LabeledRow>
          {algo === "kmeans" && (
            <LabeledRow label={t("pipeline.config.clusterModel.clustersK")} param="n_clusters">
              <input type="number" className={inputClass} min={2} max={20} value={Number(params.n_clusters ?? 3)} onChange={(e) => set("n_clusters", Number(e.target.value))} />
            </LabeledRow>
          )}
          {algo === "dbscan" && (<>
            <LabeledRow label={t("pipeline.config.clusterModel.epsilonEps")} param="eps">
              <input type="number" className={inputClass} step={0.1} min={0.1} value={Number(params.eps ?? 0.5)} onChange={(e) => set("eps", Number(e.target.value))} />
            </LabeledRow>
            <LabeledRow label={t("pipeline.config.clusterModel.minSamples")} param="min_samples">
              <input type="number" className={inputClass} min={1} value={Number(params.min_samples ?? 5)} onChange={(e) => set("min_samples", Number(e.target.value))} />
            </LabeledRow>
          </>)}
          <LabeledRow label={t("pipeline.config.clusterModel.featuresEmptyAllNumeric")} param="features">
            <ColumnCheckboxes allColumns={numericColumns} selected={(params.features as string[]) ?? []} onChange={(cols) => set("features", cols)} accentColor="var(--electric)" />
          </LabeledRow>
        </div>
      );
    }

    case "trainNeuralNetwork":
      return <TrainNeuralNetworkSection params={params} columnNames={columnNames} onChange={onChange} />;

    case "inverseDesign":
      return <InverseDesignSection params={params} numericColumns={numericColumns} onChange={onChange} />;

    case "visualizeOutput":
      return <VisualizeOutputSection params={params} columnNames={columnNames} set={set} />;

    case "customPython":
      return <CustomPythonSection params={params} onChange={onChange} />;

    // ── Física (D-55, plan 02-08) ──
    case "domainModel":
      return <DomainModelNodeConfig params={params} onChange={onChange} />;

    case "pinnResidual":
    case "neuralOperatorSurrogate":
      return <PhysicsNodeConfig kind={kind} params={params} columnNames={columnNames} onChange={onChange} />;

    // ── phycore (D-138 #3, plan 08-32): ref del registro + search + fidelidad + presupuesto ──
    case "phycoreDesign":
      return <PhycoreDesignNodeConfig params={params} onChange={onChange} />;

    // ── cadGeometry (D-156, plan 09-13): generador publicado + bindings + formatos + aviso ──
    case "cadGeometry":
      return <CadGeometryNodeConfig params={params} onChange={onChange} />;

    // ── Simulación (fase 32.6 del CFD): peticiones JSON de los contratos, guiadas por el catálogo ──
    case "femSimulation":
    case "cfdSimulation":
    case "simBatch":
    case "simDataset":
      return <SimulationNodeSection params={params} onChange={onChange} />;

    case "replayBuffer":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.replayBuffer.capacity")}>
            <input type="number" className={inputClass} min={100} value={Number(params.capacity ?? 10000)} onChange={(e) => set("capacity", Number(e.target.value))} />
          </LabeledRow>
          <div className="flex items-center justify-between">
            <label className="text-[12px] text-[var(--ink-dim)] uppercase tracking-wider font-semibold">{t("pipeline.config.replayBuffer.prioritizedPER")}</label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!params.prioritized} onChange={(e) => set("prioritized", e.target.checked)} style={{ accentColor: "var(--cyan)" }} />
              <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.replayBuffer.enabled")}</span>
            </label>
          </div>
          {!!params.prioritized && (
            <>
              <LabeledRow label={t("pipeline.config.replayBuffer.alphaPriorityExponent")}>
                <input type="number" className={inputClass} step={0.1} min={0} max={1} value={Number(params.alpha ?? 0.6)} onChange={(e) => set("alpha", Number(e.target.value))} />
              </LabeledRow>
              <LabeledRow label={t("pipeline.config.replayBuffer.betaISCorrection")}>
                <input type="number" className={inputClass} step={0.1} min={0} max={1} value={Number(params.beta ?? 0.4)} onChange={(e) => set("beta", Number(e.target.value))} />
              </LabeledRow>
            </>
          )}
          <div className="text-[12px] text-[var(--cyan)]/60 rounded-lg px-3 py-2" style={{ background: "color-mix(in oklch, var(--electric) 6%, transparent)", border: "1px solid color-mix(in oklch, var(--electric) 20%, transparent)" }}>
            {t("pipeline.config.replayBuffer.storesTransitionsForDQNTrainingConnectOutputToTrainingLoop")}</div>
        </div>
      );

    case "trainingLoop":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.trainingLoop.totalSteps")}>
            <input type="number" className={inputClass} min={100} step={100} value={Number(params.steps ?? 5000)} onChange={(e) => set("steps", Number(e.target.value))} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.trainingLoop.logEveryNSteps")}>
            <input type="number" className={inputClass} min={1} value={Number(params.log_every ?? 100)} onChange={(e) => set("log_every", Number(e.target.value))} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.trainingLoop.evalEveryNSteps")}>
            <input type="number" className={inputClass} min={1} value={Number(params.eval_every ?? 500)} onChange={(e) => set("eval_every", Number(e.target.value))} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.trainingLoop.targetNetUpdateEveryNSteps")}>
            <input type="number" className={inputClass} min={1} value={Number(params.target_update_every ?? 200)} onChange={(e) => set("target_update_every", Number(e.target.value))} />
          </LabeledRow>
          <div className="text-[12px] text-[var(--warning)]/60 rounded-lg px-3 py-2" style={{ background: "color-mix(in oklch, var(--warning) 6%, transparent)", border: "1px solid color-mix(in oklch, var(--warning) 20%, transparent)" }}>
            {t("pipeline.config.trainingLoop.connectModelBufferInputsStreamsMetricsLiveViaWebSocketDuring")}</div>
        </div>
      );

    case "envStep":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.envStep.ticksPerStep")}>
            <input type="number" className={inputClass} min={1} max={100} value={Number(params.ticks ?? 1)} onChange={(e) => set("ticks", Number(e.target.value))} />
          </LabeledRow>
          <div className="text-[12px] text-[var(--success)]/60 rounded-lg px-3 py-2" style={{ background: "color-mix(in oklch, var(--electric) 6%, transparent)", border: "1px solid color-mix(in oklch, var(--electric) 20%, transparent)" }}>
            {t("pipeline.config.envStep.advancesTheEnvironmentByNTicksConnectAWorldState")}</div>
        </div>
      );

    case "modelCheckpoint":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.modelCheckpoint.checkpointName")}>
            <input type="text" className={inputClass} placeholder={t("pipeline.config.modelCheckpoint.myDqnAgent")} value={String(params.checkpoint_name ?? "")} onChange={(e) => set("checkpoint_name", e.target.value)} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.modelCheckpoint.mode")}>
            <div className="flex gap-3">
              {["save", "load"].map((m) => (
                <label key={m} className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="cp_mode" value={m} checked={params.mode === m} onChange={() => set("mode", m)} style={{ accentColor: "var(--warning)" }} />
                  <span className="text-[12px] text-[var(--ink-muted)] capitalize">{m === "save" ? t("pipeline.config.modelCheckpoint.save") : t("pipeline.config.modelCheckpoint.load")}</span>
                </label>
              ))}
            </div>
          </LabeledRow>
          {params.mode === "load" && (
            <LabeledRow label={t("pipeline.config.modelCheckpoint.checkpointID")}>
              <input type="number" className={inputClass} placeholder={t("pipeline.config.modelCheckpoint.checkpointDBId")} value={String(params.checkpoint_id ?? "")} onChange={(e) => set("checkpoint_id", Number(e.target.value) || null)} />
            </LabeledRow>
          )}
        </div>
      );

    case "tokenize":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.tokenize.textColumn")}>
            <select className={selectClass} value={String(params.text_column ?? "")} onChange={(e) => set("text_column", e.target.value)}>
              <option value="">{t("pipeline.config.tokenize.selectColumn")}</option>
              {columnNames.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.tokenize.method")}>
            <select className={selectClass} value={String(params.method ?? "whitespace")} onChange={(e) => set("method", e.target.value)}>
              <option value="whitespace">{t("pipeline.config.tokenize.whitespaceSplit")}</option>
              <option value="regex_word">{t("pipeline.config.tokenize.regexWordPunctuation")}</option>
              <option value="char">{t("pipeline.config.tokenize.characterLevel")}</option>
            </select>
          </LabeledRow>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!params.lowercase} onChange={(e) => set("lowercase", e.target.checked)} style={{ accentColor: "var(--electric)" }} />
              <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.tokenize.lowercase")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!params.strip_punct} onChange={(e) => set("strip_punct", e.target.checked)} style={{ accentColor: "var(--electric)" }} />
              <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.tokenize.stripPunctuation")}</span>
            </label>
          </div>
          <LabeledRow label={t("pipeline.config.tokenize.outputColumnOptional")}>
            <input type="text" className={inputClass} placeholder={t("pipeline.config.tokenize.defaultsToTextTokens")} value={String(params.output_column ?? "")} onChange={(e) => set("output_column", e.target.value)} />
          </LabeledRow>
        </div>
      );

    case "buildVocab":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.buildVocab.tokensColumn")}>
            <select className={selectClass} value={String(params.tokens_column ?? "")} onChange={(e) => set("tokens_column", e.target.value)}>
              <option value="">{t("pipeline.config.buildVocab.selectColumn")}</option>
              {columnNames.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.buildVocab.vocabSize")}>
            <input type="number" className={inputClass} min={10} value={Number(params.vocab_size ?? 10000)} onChange={(e) => set("vocab_size", Math.max(10, Number(e.target.value) || 10000))} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.buildVocab.minFrequency")}>
            <input type="number" className={inputClass} min={1} value={Number(params.min_freq ?? 2)} onChange={(e) => set("min_freq", Math.max(1, Number(e.target.value) || 1))} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.buildVocab.specialTokensCommaSeparated")}>
            <input
              type="text"
              className={inputClass}
              value={(params.special_tokens as string[] | undefined)?.join(", ") ?? "<pad>, <unk>, <bos>, <eos>"}
              onChange={(e) => set("special_tokens", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
            />
          </LabeledRow>
          <p className="text-[12px] text-[var(--ink-dim)] italic">
            {t("pipeline.config.buildVocab.theVocabularyIsExposedOnTheVocabOutputHandleFor")}</p>
        </div>
      );

    case "padSequences":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.padSequences.tokensColumn")}>
            <select className={selectClass} value={String(params.tokens_column ?? "")} onChange={(e) => set("tokens_column", e.target.value)}>
              <option value="">{t("pipeline.config.padSequences.selectColumn")}</option>
              {columnNames.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.padSequences.maxLength")}>
            <input type="number" className={inputClass} min={1} value={Number(params.max_length ?? 128)} onChange={(e) => set("max_length", Math.max(1, Number(e.target.value) || 128))} />
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.padSequences.paddingSide")}>
            <select className={selectClass} value={String(params.padding ?? "post")} onChange={(e) => set("padding", e.target.value)}>
              <option value="post">{t("pipeline.config.padSequences.postRightPad")}</option>
              <option value="pre">{t("pipeline.config.padSequences.preLeftPad")}</option>
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.padSequences.truncationSide")}>
            <select className={selectClass} value={String(params.truncating ?? "post")} onChange={(e) => set("truncating", e.target.value)}>
              <option value="post">{t("pipeline.config.padSequences.postDropTail")}</option>
              <option value="pre">{t("pipeline.config.padSequences.preDropHead")}</option>
            </select>
          </LabeledRow>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!params.add_bos} onChange={(e) => set("add_bos", e.target.checked)} style={{ accentColor: "var(--cyan)" }} />
              <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.padSequences.prependBos")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!params.add_eos} onChange={(e) => set("add_eos", e.target.checked)} style={{ accentColor: "var(--cyan)" }} />
              <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.padSequences.appendEos")}</span>
            </label>
          </div>
          <LabeledRow label={t("pipeline.config.padSequences.outputColumnOptional")}>
            <input type="text" className={inputClass} placeholder={t("pipeline.config.padSequences.defaultsToTokensIds")} value={String(params.output_column ?? "")} onChange={(e) => set("output_column", e.target.value)} />
          </LabeledRow>
          <p className="text-[12px] text-[var(--ink-dim)] italic">
            {t("pipeline.config.padSequences.connectABuildVocabularyNodeToTheVocabInputHandle")}</p>
        </div>
      );

    case "loadEmbeddings":
      return <LoadEmbeddingsConfig nodeId={nodeId} params={params} running={running} onChange={onChange} focusField={field.focusField} />;

    case "tfidfVectorizer":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.tfidfVectorizer.textColumn")}>
            <select className={selectClass} value={String(params.text_column ?? "")} onChange={(e) => set("text_column", e.target.value)}>
              <option value="">{t("pipeline.config.tfidfVectorizer.selectColumn")}</option>
              {columnNames.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </LabeledRow>
          <LabeledRow label={t("pipeline.config.tfidfVectorizer.maxFeatures")}>
            <input type="number" className={inputClass} min={10} value={Number(params.max_features ?? 1000)} onChange={(e) => set("max_features", Math.max(10, Number(e.target.value) || 1000))} />
          </LabeledRow>
          <div className="grid grid-cols-2 gap-2">
            <LabeledRow label={t("pipeline.config.tfidfVectorizer.nGramMin")}>
              <input type="number" className={inputClass} min={1} value={Number(params.ngram_range_min ?? 1)} onChange={(e) => set("ngram_range_min", Math.max(1, Number(e.target.value) || 1))} />
            </LabeledRow>
            <LabeledRow label={t("pipeline.config.tfidfVectorizer.nGramMax")}>
              <input type="number" className={inputClass} min={1} value={Number(params.ngram_range_max ?? 1)} onChange={(e) => set("ngram_range_max", Math.max(1, Number(e.target.value) || 1))} />
            </LabeledRow>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={!!params.lowercase} onChange={(e) => set("lowercase", e.target.checked)} style={{ accentColor: "var(--cyan)" }} />
            <span className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.tfidfVectorizer.lowercaseBeforeVectorizing")}</span>
          </label>
        </div>
      );

    case "dataProfile":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.dataProfile.columnsToProfileEmptyAll")}>
            <ColumnCheckboxes allColumns={columnNames} selected={(params.columns as string[]) ?? []} onChange={(cols) => set("columns", cols)} accentColor="var(--electric)" />
          </LabeledRow>
          <div className="text-[12px] text-[var(--electric)]/60 rounded-lg px-3 py-2" style={{ background: "color-mix(in oklch, var(--electric) 6%, transparent)", border: "1px solid color-mix(in oklch, var(--electric) 20%, transparent)" }}>
            {t("pipeline.config.dataProfile.generatesStatisticalProfileHistogramsAndCorrelationMatrixForTheInput")}</div>
        </div>
      );

    case "exportPDF":
      return (
        <div className="space-y-3">
          <LabeledRow label={t("pipeline.config.exportPDF.reportTitle")}>
            <input type="text" className={inputClass} value={String(params.title ?? t("pipeline.config.exportPDF.quasarStudioReport"))} onChange={(e) => set("title", e.target.value)} />
          </LabeledRow>
          <div className="text-[12px] text-[var(--electric)]/60 rounded-lg px-3 py-2" style={{ background: "color-mix(in oklch, var(--electric) 6%, transparent)", border: "1px solid color-mix(in oklch, var(--electric) 20%, transparent)" }}>
            {t("pipeline.config.exportPDF.generatesAProfessionalPDFReportWithDatasetStatsModelMetrics")}<code className="text-[var(--electric)]/80">{t("pipeline.config.exportPDF.runsReports")}</code>.
          </div>
        </div>
      );

    default:
      return null;
  }
}

/** Parámetros json y boolean de un nodo de simulación, leídos del catálogo (``FieldContext.spec``). */
function SimulationNodeSection({ params, onChange }: {
  params: Record<string, unknown>;
  onChange: (p: Record<string, unknown>) => void | Promise<UserOpsOutcome>;
}) {
  const t = useT();
  const { locale } = useLocale();
  const ctx = useContext(FieldContext);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const specParams = ctx.spec?.params ?? [];
  const text = (name: string) =>
    drafts[name] ?? (params[name] == null ? "" : JSON.stringify(params[name], null, 2));
  const edit = (name: string, value: string) => {
    setDrafts((d) => ({ ...d, [name]: value }));
    if (!value.trim()) {
      setBad((b) => ({ ...b, [name]: false }));
      void onChange({ ...params, [name]: null });
      return;
    }
    try {
      const parsed = JSON.parse(value);
      setBad((b) => ({ ...b, [name]: false }));
      void onChange({ ...params, [name]: parsed });
    } catch {
      setBad((b) => ({ ...b, [name]: true }));
    }
  };
  return (
    <div className="space-y-3">
      <div className="text-[12px] text-[var(--ink-muted)]">{t("pipeline.config.simulation.hint")}</div>
      {specParams.map((p) => {
        const label = p.label?.[locale] ?? p.name;
        if (p.type === "boolean") {
          return (
            <label key={p.name} className="flex items-center gap-2 cursor-pointer text-[12px] text-[var(--ink-muted)]">
              <input type="checkbox" checked={!!params[p.name]} onChange={(e) => void onChange({ ...params, [p.name]: e.target.checked })}
                style={{ accentColor: "var(--cyan)" }} />
              {label}
            </label>
          );
        }
        return (
          <LabeledRow key={p.name} label={label} param={p.name}>
            <textarea className={`${inputClass} font-mono`} rows={p.name === "request" ? 12 : 5} spellCheck={false}
              value={text(p.name)} onChange={(e) => edit(p.name, e.target.value)} />
            {bad[p.name] && <div className="text-[12px] text-[var(--warning)] mt-1">{t("pipeline.config.simulation.invalidJson")}</div>}
          </LabeledRow>
        );
      })}
    </div>
  );
}

function ExportPDFResult({ metrics }: { metrics: Record<string, unknown> }) {
  const t = useT();
  const [downloading, setDownloading] = useState(false);
  const filename = metrics.filename as string | undefined;
  const sizeKB = typeof metrics.size_bytes === "number" ? (metrics.size_bytes / 1024).toFixed(1) : "?";

  const handleDownload = async () => {
    if (!filename) return;
    setDownloading(true);
    try { await downloadSavedReport(filename); }
    catch { /* ignore */ }
    finally { setDownloading(false); }
  };

  return (
    <div className="flex flex-col items-center justify-center h-full gap-5 px-6">
      <div className="w-14 h-14 rounded-2xl bg-[var(--electric)]/10 border border-[var(--electric)]/20 flex items-center justify-center">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--electric)" strokeWidth="1.8">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="9" y1="15" x2="15" y2="15" />
          <line x1="9" y1="11" x2="15" y2="11" />
        </svg>
      </div>
      <div className="text-center">
        <div className="text-[var(--ink-primary)] font-semibold text-[14px] mb-1">{t("pipeline.config.exportPDF.reporteGenerado")}</div>
        <div className="text-[var(--ink-muted)] text-[12px] font-mono">{filename ?? "report.pdf"}</div>
        <div className="text-[var(--ink-dim)] text-[12px] mt-0.5">{t("pipeline.config.exportPDF.sizeKBPages", { size: sizeKB, pages: String(metrics.pages ?? "") })}</div>
      </div>
      <button
        onClick={handleDownload}
        disabled={!filename || downloading}
        className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-[12px] font-semibold transition-all
          bg-[var(--electric)]/10 hover:bg-[var(--electric)]/20 border border-[var(--electric)]/25 hover:border-[var(--electric)]/50
          text-[var(--electric)] disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
        {downloading ? t("pipeline.config.exportPDF.descargando") : t("pipeline.config.exportPDF.descargarPDF")}
      </button>
    </div>
  );
}

const VIZ = "pipeline.config.visualizeOutput";

function VizGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 border-t border-[var(--border)] pt-3 first:border-t-0 first:pt-0">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ink-dim)]">{title}</div>
      {children}
    </div>
  );
}

function VizToggle({ label, param, checked, onChange }: { label: string; param: string; checked: boolean; onChange: (v: boolean) => void }) {
  const ctx = useContext(FieldContext);
  return (
    <div className="flex items-center justify-between gap-3 text-[12.5px] text-[var(--ink-muted)]" data-field={param}>
      {label}
      <VizSwitch checked={checked} onChange={onChange} label={label} disabled={ctx.readOnly} />
    </div>
  );
}

/** Límite de eje: se confirma al salir del campo para poder escribir «-» o «1.» a medias. */
function VizNumber({ label, param, value, onCommit }: { label: string; param: string; value: number | null; onCommit: (v: number | null) => void }) {
  const ctx = useContext(FieldContext);
  const id = `cfg-${ctx.nodeId}-${param}`;
  return (
    <div className="flex min-w-0 flex-col gap-1" data-field={param}>
      <label htmlFor={id} style={ctx.active ? { ...labelStyle, fontSize: "12px", fontWeight: 600, textTransform: "none", letterSpacing: 0, fontFamily: "inherit", color: "var(--ink-muted)" } : labelStyle}>{label}</label>
      <CommitText id={id} value={value == null ? "" : String(value)} placeholder="auto" mono numeric disabled={ctx.readOnly}
        onCommit={(raw) => onCommit(numberOrNull(raw.replace(",", ".")))} />
    </div>
  );
}

/** visualizeOutput: datos (requieren ejecutar) y presentación (etiquetas, leyenda, ejes y estilo). */
function VisualizeOutputSection({ params, columnNames, set }: {
  params: Record<string, unknown>; columnNames: string[]; set: (key: string, value: unknown) => void;
}) {
  const t = useT();
  const o = normalizeVizOptions(params);
  const isHist = o.chart_type === "histogram";
  return (
    <div className="space-y-4">
      <VizGroup title={t(`${VIZ}.sectionData`)}>
        <LabeledRow label={t(`${VIZ}.chartType`)} param="chart_type">
          <select className={selectClass} value={o.chart_type} onChange={(e) => set("chart_type", e.target.value)}>
            {[["scatter", t(`${VIZ}.scatter`)], ["bar", t(`${VIZ}.bar`)], ["line", t(`${VIZ}.line`)], ["histogram", t(`${VIZ}.histogram`)]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.xColumn`)} param="x_col">
          <ColumnSelect value={o.x_col} onChange={(v) => set("x_col", v)} placeholder={t(`${VIZ}.select`)} columns={columnNames} />
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.yColumn`)} param="y_col">
          <ColumnSelect value={o.y_col} onChange={(v) => set("y_col", v)} placeholder={t(`${VIZ}.selectOptional`)} columns={columnNames} />
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.colorColumnOptional`)} param="color_col">
          <ColumnSelect value={o.color_col} onChange={(v) => set("color_col", v)} placeholder={t(`${VIZ}.none`)} columns={columnNames} />
        </LabeledRow>
        {isHist && (
          <LabeledRow label={t(`${VIZ}.bins`)} param="bins">
            <input type="number" className={inputClass} min={0} max={500} placeholder={t(`${VIZ}.binsAuto`)} value={o.bins || ""} onChange={(e) => set("bins", Math.max(0, Math.round(Number(e.target.value) || 0)))} />
          </LabeledRow>
        )}
      </VizGroup>

      <VizGroup title={t(`${VIZ}.sectionLabels`)}>
        <LabeledRow label={t(`${VIZ}.title`)} param="title">
          <input type="text" className={inputClass} value={o.title} placeholder={t(`${VIZ}.noTitle`)} onChange={(e) => set("title", e.target.value)} />
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.subtitle`)} param="subtitle">
          <input type="text" className={inputClass} value={o.subtitle} placeholder={t(`${VIZ}.optional`)} onChange={(e) => set("subtitle", e.target.value)} />
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.xLabel`)} param="x_label">
          <input type="text" className={inputClass} value={o.x_label} placeholder={o.x_col || t(`${VIZ}.optional`)} onChange={(e) => set("x_label", e.target.value)} />
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.yLabel`)} param="y_label">
          <input type="text" className={inputClass} value={o.y_label} placeholder={isHist ? "Count" : o.y_col || t(`${VIZ}.optional`)} onChange={(e) => set("y_label", e.target.value)} />
        </LabeledRow>
      </VizGroup>

      <VizGroup title={t(`${VIZ}.sectionLegend`)}>
        <VizToggle label={t(`${VIZ}.showLegend`)} param="show_legend" checked={o.show_legend} onChange={(v) => set("show_legend", v)} />
        <LabeledRow label={t(`${VIZ}.legendPosition`)} param="legend_position">
          <select className={selectClass} value={o.legend_position} disabled={!o.show_legend} onChange={(e) => set("legend_position", e.target.value)}>
            {LEGEND_POSITIONS.map((pos) => <option key={pos} value={pos}>{t(`${VIZ}.legend_${pos}`)}</option>)}
          </select>
        </LabeledRow>
        <LabeledRow label={t(`${VIZ}.legendTitle`)} param="legend_title">
          <input type="text" className={inputClass} value={o.legend_title} placeholder={o.color_col || t(`${VIZ}.optional`)} onChange={(e) => set("legend_title", e.target.value)} />
        </LabeledRow>
      </VizGroup>

      <VizGroup title={t(`${VIZ}.sectionAxes`)}>
        <VizToggle label={t(`${VIZ}.showGrid`)} param="show_grid" checked={o.show_grid} onChange={(v) => set("show_grid", v)} />
        <VizToggle label={t(`${VIZ}.logX`)} param="log_x" checked={o.log_x} onChange={(v) => set("log_x", v)} />
        <VizToggle label={t(`${VIZ}.logY`)} param="log_y" checked={o.log_y} onChange={(v) => set("log_y", v)} />
        <div className="grid grid-cols-2 gap-2">
          <VizNumber label={t(`${VIZ}.xMin`)} param="x_min" value={o.x_min} onCommit={(v) => set("x_min", v)} />
          <VizNumber label={t(`${VIZ}.xMax`)} param="x_max" value={o.x_max} onCommit={(v) => set("x_max", v)} />
          <VizNumber label={t(`${VIZ}.yMin`)} param="y_min" value={o.y_min} onCommit={(v) => set("y_min", v)} />
          <VizNumber label={t(`${VIZ}.yMax`)} param="y_max" value={o.y_max} onCommit={(v) => set("y_max", v)} />
        </div>
      </VizGroup>

      <VizGroup title={t(`${VIZ}.sectionStyle`)}>
        <LabeledRow label={t(`${VIZ}.palette`)} param="palette">
          <select className={selectClass} value={o.palette} onChange={(e) => set("palette", e.target.value)}>
            {PALETTE_NAMES.map((name) => <option key={name} value={name}>{t(`${VIZ}.palette_${name}`)}</option>)}
          </select>
        </LabeledRow>
        <div className="grid grid-cols-2 gap-2">
          <LabeledRow label={t(`${VIZ}.markerSize`)} param="marker_size">
            <input type="number" className={inputClass} min={1} max={40} value={o.marker_size} onChange={(e) => set("marker_size", Number(e.target.value))} />
          </LabeledRow>
          <LabeledRow label={t(`${VIZ}.opacity`)} param="opacity">
            <input type="number" className={inputClass} min={0.05} max={1} step={0.05} value={o.opacity} onChange={(e) => set("opacity", Number(e.target.value))} />
          </LabeledRow>
        </div>
      </VizGroup>
    </div>
  );
}

function PreviewTable({ result, nodeKind, nodeId }: { result: NodeResult, nodeKind: string, nodeId: string }) {
  const t = useT();
  const runId = usePipelineStore(s => s.run.manifest?.run_id ?? s.run.runId);
  // visualizeOutput: la presentación sigue a los parámetros vivos del nodo sin volver a ejecutar.
  const liveParams = usePipelineStore(s => s.graph.nodes.find(n => n.id === nodeId)?.params);
  if (result.status === "error") {
    return (
      <div className="flex items-center gap-2 p-4 text-[var(--error)] text-sm">
        <AlertCircle size={16} />
        {result.error}
      </div>
    );
  }

  // ── Inverse Design: rich multi-panel result ───────────────────────────────
  if (result.chart && (result.chart as Record<string, unknown>).chart_type === "inverse_design") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ch = result.chart as any;
    const plotBase = {
      paper_bgcolor: "transparent",
      plot_bgcolor: "var(--surface-2)",
      font: { color: "color-mix(in oklch, var(--ink-primary) 50%, transparent)", size: 12 },
      margin: { t: 28, b: 40, l: 50, r: 14 },
    };
    const perErrors: Record<string, { desired: number; achieved: number; abs_error: number; rel_error_pct: number }> =
      ch.per_target_errors ?? {};
    const violations: Array<{ label: string; satisfied: boolean; margin: number; op: string }> =
      ch.constraint_violations ?? [];
    const allStarts: Array<{ start_idx: number; final_loss: number; is_best: boolean; steps_taken: number }> =
      ch.all_starts ?? [];

    return (
      <div className="overflow-auto h-full custom-scrollbar">
        {/* Header metrics */}
        <div className="px-4 pt-3 pb-1 grid grid-cols-3 gap-2">
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--warning)] font-semibold text-sm">{ch.n_steps_taken ?? 0}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.stepsTaken")}</div>
          </div>
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--cyan)] font-semibold text-sm">{typeof ch.convergence_rate === "number" ? ch.convergence_rate.toExponential(2) : "—"}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.convRate")}</div>
          </div>
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--success)] font-semibold text-sm">{allStarts.length > 0 ? allStarts.length : 1}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.starts")}</div>
          </div>
        </div>

        {/* Convergence chart */}
        {ch.convergence_traces?.length > 0 && (
          <div className="px-4 py-2">
            <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.convergence")}</div>
            <Plot
              data={ch.convergence_traces as never[]}
              layout={{ ...plotBase, height: 180, ...(ch.convergence_layout as object) } as never}
              config={{ displayModeBar: false, responsive: true }}
              style={{ width: "100%" }}
            />
          </div>
        )}

        {/* Achieved vs Desired */}
        {ch.av_traces?.length > 0 && (
          <div className="px-4 py-2">
            <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.achievedVsDesired")}</div>
            <Plot
              data={ch.av_traces as never[]}
              layout={{ ...plotBase, height: 160, barmode: "group", ...(ch.av_layout as object) } as never}
              config={{ displayModeBar: false, responsive: true }}
              style={{ width: "100%" }}
            />
          </div>
        )}

        {/* Per-target error table */}
        {Object.keys(perErrors).length > 0 && (
          <div className="px-4 py-2">
            <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.perTargetErrors")}</div>
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr>
                  {[t("pipeline.config.results.target2"), t("pipeline.config.results.desired"), t("pipeline.config.results.achieved"), t("pipeline.config.results.absErr"), t("pipeline.config.results.relErr")].map((h) => (
                    <th key={h} className="px-2 py-1 text-left text-[var(--ink-dim)] font-semibold border-b border-[var(--border)]">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(perErrors).map(([col, e]) => (
                  <tr key={col} className="border-b border-[var(--border)] hover:bg-[var(--surface-3)]">
                    <td className="px-2 py-1 text-[var(--ink-muted)] font-mono">{col}</td>
                    <td className="px-2 py-1 text-[var(--success)]">{e.desired.toFixed(4)}</td>
                    <td className="px-2 py-1 text-[var(--cyan)]">{e.achieved.toFixed(4)}</td>
                    <td className="px-2 py-1 text-[var(--ink-muted)]">{e.abs_error.toFixed(4)}</td>
                    <td className="px-2 py-1" style={{ color: e.rel_error_pct < 5 ? "var(--success)" : e.rel_error_pct < 20 ? "var(--warning)" : "var(--error)" }}>
                      {e.rel_error_pct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Sensitivity chart */}
        {ch.sensitivity_traces?.length > 0 && (
          <div className="px-4 py-2">
            <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.featureSensitivity")}</div>
            <Plot
              data={ch.sensitivity_traces as never[]}
              layout={{
                ...plotBase,
                height: Math.max(120, (ch.sensitivity_traces[0]?.y?.length ?? 5) * 22 + 50),
                xaxis: { gridcolor: "color-mix(in oklch, var(--ink-primary) 5%, transparent)", zeroline: false },
                yaxis: { autorange: "reversed" },
                ...(ch.sensitivity_layout as object),
              } as never}
              config={{ displayModeBar: false, responsive: true }}
              style={{ width: "100%" }}
            />
          </div>
        )}

        {/* Constraint violations */}
        {violations.length > 0 && (
          <div className="px-4 py-2">
            <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.constraints")}</div>
            <div className="space-y-1">
              {violations.map((v, i) => (
                <div key={i} className="flex items-center gap-2 text-[12px] rounded px-2 py-1"
                  style={{ background: v.satisfied ? "color-mix(in oklch, var(--success) 10%, transparent)" : "color-mix(in oklch, var(--error) 10%, transparent)", border: `1px solid ${v.satisfied ? "color-mix(in oklch, var(--success) 30%, transparent)" : "color-mix(in oklch, var(--error) 30%, transparent)"}` }}>
                  <span style={{ color: v.satisfied ? "var(--success)" : "var(--error)" }}>{v.satisfied ? "✓" : "✗"}</span>
                  <span className="text-[var(--ink-muted)] truncate">{v.label || t("pipeline.config.results.constraintNumber", { number: i + 1 })}</span>
                  <span className="ml-auto text-[var(--ink-dim)]">{t("pipeline.config.results.marginMargin", { margin: v.margin.toFixed(4) })}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Multi-start summary */}
        {allStarts.length > 1 && (
          <div className="px-4 py-2">
            <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.multiStartSummary")}</div>
            <div className="space-y-1">
              {allStarts.map((s) => (
                <div key={s.start_idx} className="flex items-center gap-2 text-[12px] rounded px-2 py-1"
                  style={{ background: s.is_best ? "color-mix(in oklch, var(--warning) 10%, transparent)" : "color-mix(in oklch, var(--ink-primary) 3%, transparent)", border: `1px solid ${s.is_best ? "color-mix(in oklch, var(--warning) 30%, transparent)" : "color-mix(in oklch, var(--ink-primary) 7%, transparent)"}` }}>
                  <span style={{ color: s.is_best ? "var(--warning)" : "color-mix(in oklch, var(--ink-primary) 30%, transparent)" }}>{s.is_best ? "★" : "○"}</span>
                  <span className="text-[var(--ink-muted)]">{t("pipeline.config.results.startNumber", { number: s.start_idx + 1 })}</span>
                  <span className="ml-auto text-[var(--ink-dim)]">{t("pipeline.config.results.lossLossStepsSteps", { loss: s.final_loss?.toFixed(6), steps: s.steps_taken })}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Visualize Output: render chart ─────────────────────────────────────────
  if (result.chart && nodeKind === "visualizeOutput") {
    return (
      <div className="h-full overflow-auto p-3 custom-scrollbar">
        <VizChart chart={result.chart} params={liveParams ?? null} height={340} compact />
      </div>
    );
  }
  if (result.chart) {
    const { traces, layout } = result.chart;
    const axis = (name: "xaxis" | "yaxis") => ({ ...((layout as Record<string, Record<string, unknown>>)[name] ?? {}), gridcolor: "rgba(245,247,250,0.06)" });
    return (
      <div className="p-2 overflow-auto h-full custom-scrollbar">
        <Plot
          data={traces as never[]}
          layout={{
            ...(layout as object),
            height: 340,
            margin: { t: 16, b: 50, l: 50, r: 16 },
            paper_bgcolor: "transparent",
            plot_bgcolor: "var(--surface-2)",
            font: { color: "color-mix(in oklch, var(--ink-primary) 50%, transparent)", size: 12 },
            xaxis: axis("xaxis"),
            yaxis: axis("yaxis"),
          } as never}
          config={{ displayModeBar: false, responsive: true }}
          style={{ width: "100%" }}
        />
      </div>
    );
  }

  // ── Export PDF: download card ─────────────────────────────────────────────
  if (result.metrics && (result.metrics as Record<string, unknown>).task === "export_pdf") {
    return <ExportPDFResult metrics={result.metrics as Record<string, unknown>} />;
  }

  if (!result.preview || result.preview.length === 0) {
    return <p className="p-4 text-[var(--ink-dim)] text-sm">{t("pipeline.config.results.noPreviewAvailable")}</p>;
  }
  const cols = Object.keys(result.preview[0]);
  return (
    <div className="overflow-auto h-full custom-scrollbar">

      {result.metrics && (result.metrics.task === "classification" || (!result.metrics.task && result.metrics.accuracy != null)) && (
        <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-2">
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--electric)] font-semibold text-sm">{(result.metrics.accuracy! * 100).toFixed(1)}%</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.accuracy")}</div>
          </div>
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--cyan)] font-semibold text-sm">{result.metrics.f1?.toFixed(3)}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.f1Score")}</div>
          </div>
          <div className="col-span-2 bg-[var(--surface-2)] rounded-lg p-2">
            <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.target")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.target}</span></div>
            <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.algorithm")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.algorithm?.replace(/_/g, " ")}</span></div>
          </div>
        </div>
      )}
      {result.metrics && result.metrics.task === "regression" && (
        <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-2">
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--cyan)] font-semibold text-sm">{result.metrics.r2?.toFixed(4)}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.r")}</div>
          </div>
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--warning)] font-semibold text-sm">{result.metrics.rmse?.toFixed(4)}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.rMSE")}</div>
          </div>
          <div className="col-span-2 bg-[var(--surface-2)] rounded-lg p-2">
            <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.target")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.target}</span></div>
            <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.algorithm")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.algorithm?.replace(/_/g, " ")}</span></div>
            <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.mSE")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.mse?.toFixed(4)}</span></div>
          </div>
        </div>
      )}
      {result.metrics && result.metrics.task === "clustering" && (
        <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-2">
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--electric)] font-semibold text-sm">{result.metrics.n_clusters_found}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.clustersFound")}</div>
          </div>
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--cyan)] font-semibold text-sm">
              {result.metrics.silhouette != null ? result.metrics.silhouette.toFixed(3) : "—"}
            </div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.silhouette")}</div>
          </div>
          {result.metrics.inertia != null && (
            <div className="col-span-2 bg-[var(--surface-2)] rounded-lg p-2">
              <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.inertia")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.inertia.toFixed(2)}</span></div>
              <div className="text-[var(--ink-muted)] text-[12px]">{t("pipeline.config.results.algorithm")}{" "}<span className="text-[var(--ink-primary)]">{result.metrics.algorithm?.replace(/_/g, " ")}</span></div>
            </div>
          )}
        </div>
      )}
      {result.confusion_matrix && (
        <div className="px-4 py-2">
          <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.confusionMatrix")}</div>
          <Plot
            data={[{
              type: "heatmap",
              z: result.confusion_matrix.matrix,
              x: result.confusion_matrix.labels,
              y: result.confusion_matrix.labels,
              colorscale: [[0, "var(--surface-2)"], [1, "var(--electric)"]],
              showscale: true,
              text: result.confusion_matrix.matrix.map(row => row.map(String)) as unknown as string[],
              texttemplate: "%{text}",
              hovertemplate: t("pipeline.config.results.actualYBrPredictedXBrCountZExtraExtra"),
            } as never]}
            layout={{
              height: 220,
              margin: { t: 8, b: 40, l: 60, r: 8 },
              paper_bgcolor: "transparent",
              plot_bgcolor: "var(--surface-2)",
              font: { color: "color-mix(in oklch, var(--ink-primary) 50%, transparent)", size: 12 },
              xaxis: { title: { text: t("pipeline.config.results.predicted") } },
              yaxis: { title: { text: t("pipeline.config.results.actual") }, autorange: "reversed" },
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}
      {result.roc_curve && (
        <div className="px-4 py-2">
          <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">
            {t("pipeline.config.results.rOCCurveAUCAuc", { auc: result.roc_curve.auc.toFixed(4) })}
          </div>
          <Plot
            data={[
              {
                type: "scatter",
                mode: "lines",
                x: result.roc_curve.fpr,
                y: result.roc_curve.tpr,
                line: { color: "var(--cyan)", width: 2 },
                name: t("pipeline.config.results.aUCAuc", { auc: result.roc_curve.auc.toFixed(3) }),
              },
              {
                type: "scatter",
                mode: "lines",
                x: [0, 1],
                y: [0, 1],
                line: { color: "color-mix(in oklch, var(--ink-primary) 20%, transparent)", width: 1, dash: "dash" },
                showlegend: false,
              },
            ] as never[]}
            layout={{
              height: 220,
              margin: { t: 8, b: 40, l: 40, r: 8 },
              paper_bgcolor: "transparent",
              plot_bgcolor: "var(--surface-2)",
              font: { color: "color-mix(in oklch, var(--ink-primary) 40%, transparent)", size: 12 },
              xaxis: { title: { text: t("pipeline.config.results.fPR") }, range: [0, 1], gridcolor: "color-mix(in oklch, var(--ink-primary) 5%, transparent)" },
              yaxis: { title: { text: t("pipeline.config.results.tPR") }, range: [0, 1], gridcolor: "color-mix(in oklch, var(--ink-primary) 5%, transparent)" },
              showlegend: false,
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}
      {result.feature_importance && (
        <div className="px-4 py-2">
          <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.featureImportance")}</div>
          <Plot
            data={[{
              type: "bar",
              orientation: "h",
              y: result.feature_importance.features,
              x: result.feature_importance.importances,
              marker: { color: "var(--success)", opacity: 0.85 },
            } as never]}
            layout={{
              height: Math.max(120, result.feature_importance.features.length * 28 + 40),
              margin: { t: 8, b: 28, l: 100, r: 8 },
              paper_bgcolor: "transparent",
              plot_bgcolor: "var(--surface-2)",
              font: { color: "color-mix(in oklch, var(--ink-primary) 50%, transparent)", size: 12 },
              xaxis: { gridcolor: "color-mix(in oklch, var(--ink-primary) 5%, transparent)", zeroline: false },
              yaxis: { autorange: "reversed" },
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}
      {result.residuals && (
        <div className="px-4 py-2">
          <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest mb-1 font-semibold">{t("pipeline.config.results.residualPlot")}</div>
          <Plot
            data={[{
              type: "scatter",
              mode: "markers",
              x: result.residuals.predicted,
              y: result.residuals.residuals,
              marker: { color: "var(--warning)", opacity: 0.6, size: 5 },
              hovertemplate: t("pipeline.config.results.predictedXBrResidualYExtraExtra"),
            } as never, {
              type: "scatter",
              mode: "lines",
              x: [Math.min(...result.residuals.predicted), Math.max(...result.residuals.predicted)],
              y: [0, 0],
              line: { color: "color-mix(in oklch, var(--ink-primary) 30%, transparent)", width: 1, dash: "dash" },
              showlegend: false,
            } as never]}
            layout={{
              height: 200,
              margin: { t: 8, b: 36, l: 44, r: 8 },
              paper_bgcolor: "transparent",
              plot_bgcolor: "var(--surface-2)",
              font: { color: "color-mix(in oklch, var(--ink-primary) 40%, transparent)", size: 12 },
              xaxis: { title: { text: t("pipeline.config.results.predicted") }, gridcolor: "color-mix(in oklch, var(--ink-primary) 5%, transparent)" },
              yaxis: { title: { text: t("pipeline.config.results.residual") }, gridcolor: "color-mix(in oklch, var(--ink-primary) 5%, transparent)", zeroline: false },
              showlegend: false,
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}
      {(nodeKind === "trainModel" || nodeKind === "clusterModel" || nodeKind === "trainNeuralNetwork") && result.status === "success" && (
        <div className="px-4 py-2 flex flex-col gap-2">
          {nodeKind === "trainNeuralNetwork" && result.metrics && (
            <div className="grid grid-cols-2 gap-2 text-center my-2">
              <div className="bg-[var(--surface-2)] rounded-lg p-2 border border-[var(--border)]">
                <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  {result.metrics.task === "regression" ? result.metrics.mse : ((result.metrics.accuracy ?? 0) * 100).toFixed(2) + "%"}
                </div>
                <div className="text-[12px] uppercase tracking-wider text-[var(--ink-dim)]">
                  {result.metrics.task === "regression" ? t("pipeline.config.results.mSELoss") : t("pipeline.config.results.accuracy")}
                </div>
              </div>
              <div className="bg-[var(--surface-2)] rounded-lg p-2 border border-[var(--border)]">
                <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  {result.metrics.task === "regression" ? result.metrics.r2 : result.metrics.f1}
                </div>
                <div className="text-[12px] uppercase tracking-wider text-[var(--ink-dim)]">
                  {result.metrics.task === "regression" ? t("pipeline.config.results.rScore") : t("pipeline.config.results.f1Score")}
                </div>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            {nodeKind === "trainNeuralNetwork" && (
              <button
                onClick={() => {
                  const name = window.prompt(t("pipeline.config.results.enterCheckpointName"), "pipeline_checkpoint") || "pipeline_checkpoint";
                  fetchWithAuth(`${API_BASE}/api/nn/checkpoint/save`, { 
                    method: "POST", 
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name }) 
                  })
                    .then(res => res.json())
                    .then(data => alert(t("pipeline.config.results.checkpointSavedFilename", { filename: data.filename })))
                    .catch(e => alert(t("pipeline.config.results.saveFailedMessage", { message: e.message })));
                }}
                className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-lg text-[12px] font-semibold transition-all"
                style={{
                  background: "color-mix(in oklch, var(--success) 12%, var(--surface-2))",
                  border: "1px solid color-mix(in oklch, var(--success) 30%, transparent)",
                  color: "var(--success)",
                }}
              >
                <Download size={13} />
                {t("pipeline.config.results.savePyTorchCheckpoint")}</button>
            )}
            <button
              disabled={!runId}
              title={runId ? undefined : t("pipeline.run.noRunsTitle")}
              onClick={() => runId && exportPipelineModel(runId, nodeId, "onnx").catch((e) => alert(t("pipeline.config.results.exportFailedMessage", { message: e.message })))}
              className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-lg text-[12px] font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                background: "color-mix(in oklch, var(--cyan) 12%, var(--surface-2))",
                border: "1px solid color-mix(in oklch, var(--cyan) 30%, transparent)",
                color: "var(--cyan)",
              }}
            >
              <Download size={13} />
              {t("pipeline.config.results.exportONNXModel")}</button>
          </div>
        </div>
      )}
      {result.train_rows != null && (
        <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-2">
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--success)] font-semibold text-sm">{result.train_rows}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.trainRows")}</div>
          </div>
          <div className="bg-[var(--surface-2)] rounded-lg p-2 text-center">
            <div className="text-[var(--warning)] font-semibold text-sm">{result.test_rows}</div>
            <div className="text-[var(--ink-dim)] text-[12px]">{t("pipeline.config.results.testRows")}</div>
          </div>
        </div>
      )}
      <div className="flex min-h-[200px] flex-col px-2 pb-4">
        <DataGrid columns={cols} rows={result.preview.map((row) => cols.map((c) => row[c]))} compact />
      </div>
    </div>
  );
}

export function ConfigPanel({
  node, columnNames, numericColumns, datasetInfo, onParamsChange,
  spec, schema, issues, running, focusField, dependentsCount, onRunUpToHere,
}: ConfigPanelProps) {
  const t = useT();
  const [activeTab, setActiveTab] = useState<"config" | "preview">("config");
  const configRef = useRef<HTMLDivElement>(null);
  const nodeId = node?.id;

  // «Ir al campo»: autoFocus sólo actúa al montar; este efecto cubre el cambio de campo con el panel abierto.
  useEffect(() => {
    if (!focusField) return;
    const target = configRef.current?.querySelector<HTMLElement>('[data-autofocus="true"]');
    const control = target?.matches("input,select,textarea,button") ? target : target?.querySelector<HTMLElement>("input,select,textarea");
    control?.focus();
  }, [focusField, nodeId, activeTab]);

  if (!node) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-[var(--ink-dim)] text-sm gap-3 p-6 text-center">
        <Settings2 size={32} className="opacity-30" />
        <span>{t("pipeline.config.common.selectANodeToConfigureIt")}</span>
      </div>
    );
  }

  const { kind, params, status, result } = node.data;
  const meta = NODE_META[kind];
  const nodeNames: Record<NodeKind, string> = {
    dataSource: t("pipeline.config.nodeNames.dataSource"),
    filterRows: t("pipeline.config.nodeNames.filterRows"),
    dropColumns: t("pipeline.config.nodeNames.dropColumns"),
    handleMissing: t("pipeline.config.nodeNames.handleMissing"),
    standardScaler: t("pipeline.config.nodeNames.standardScaler"),
    oneHotEncode: t("pipeline.config.nodeNames.oneHotEncode"),
    labelEncode: t("pipeline.config.nodeNames.labelEncode"),
    trainTestSplit: t("pipeline.config.nodeNames.trainTestSplit"),
    trainModel: t("pipeline.config.nodeNames.trainModel"),
    clusterModel: t("pipeline.config.nodeNames.clusterModel"),
    trainNeuralNetwork: t("pipeline.config.nodeNames.trainNeuralNet"),
    predictModel: t("pipeline.config.nodeNames.predictModel"),
    inverseDesign: t("pipeline.config.nodeNames.inverseDesign"),
    visualizeOutput: t("pipeline.config.nodeNames.visualizeOutput"),
    customPython: t("pipeline.config.nodeNames.customPython"),
    replayBuffer: t("pipeline.config.nodeNames.replayBuffer"),
    trainingLoop: t("pipeline.config.nodeNames.trainingLoop"),
    envStep: t("pipeline.config.nodeNames.envStep"),
    modelCheckpoint: t("pipeline.config.nodeNames.checkpoint"),
    tokenize: t("pipeline.config.nodeNames.tokenizeText"),
    buildVocab: t("pipeline.config.nodeNames.buildVocabulary"),
    padSequences: t("pipeline.config.nodeNames.padSequences"),
    loadEmbeddings: t("pipeline.config.nodeNames.loadEmbeddings"),
    tfidfVectorizer: t("pipeline.config.nodeNames.tFIDFVectorizer"),
    dataProfile: t("pipeline.config.nodeNames.dataProfile"),
    exportPDF: t("pipeline.config.nodeNames.exportPDF"),
    domainModel: t("pipeline.config.nodeNames.modeloDeDominio"),
    pinnResidual: t("pipeline.config.nodeNames.pINNResidualDefined"),
    neuralOperatorSurrogate: t("pipeline.config.nodeNames.neuralOperatorSurrogate"),
    phycoreDesign: t("pipeline.config.nodeNames.disenoPhycore"),
    cadGeometry: t("pipeline.config.nodeNames.cADGeometry"),
    femSimulation: t("pipeline.config.simulation.femSimulation"),
    cfdSimulation: t("pipeline.config.simulation.cfdSimulation"),
    simBatch: t("pipeline.config.simulation.simBatch"),
    simDataset: t("pipeline.config.simulation.simDataset"),
  };
  const categories: Record<string, string> = {
    "Input": t("pipeline.config.categories.input"),
    "Transform": t("pipeline.config.categories.transform"),
    "Clean": t("pipeline.config.categories.clean"),
    "Feature Eng.": t("pipeline.config.categories.featureEng"),
    "Encoding": t("pipeline.config.categories.encoding"),
    "Prepare": t("pipeline.config.categories.prepare"),
    "ML": t("pipeline.config.categories.mL"),
    "Optimize": t("pipeline.config.categories.optimize"),
    "Viz": t("pipeline.config.categories.viz"),
    "Custom": t("pipeline.config.categories.custom"),
    "RL": t("pipeline.config.categories.rL"),
    "NLP": t("pipeline.config.categories.nLP"),
    "Analyze": t("pipeline.config.categories.analyze"),
    "Export": t("pipeline.config.categories.export"),
    "Física": t("pipeline.config.categories.fisica"),
  };
  const hasResult = status === "success" || status === "error";

  // S6 (11.5-30): sin ninguna prop nueva se conserva el render heredado.
  const s6 = spec !== undefined || schema !== undefined || issues !== undefined || running !== undefined
    || focusField !== undefined || dependentsCount !== undefined;
  const schemaKnown = schema?.status === "known" ? schema : undefined;
  const schemaUnknown = schema?.status === "unknown" ? schema : undefined;
  const effectiveColumns = schemaKnown ? schemaKnown.columns.map((c) => c.name) : schemaUnknown ? [] : columnNames;
  const effectiveNumeric = schemaKnown
    ? schemaKnown.columns.filter((c) => !c.dtype || NUMERIC_DTYPE.test(c.dtype)).map((c) => c.name)
    : schemaUnknown ? [] : numericColumns;
  const hasColumnParams = spec ? spec.params.some((p) => p.type === "column" || p.type === "columns") : true;
  const field: FieldState = {
    active: s6,
    nodeId: node.id,
    spec,
    issues: (issues ?? []).filter((i) => !i.node_id || i.node_id === node.id),
    readOnly: !!running,
    focusField,
    columnsLocked: !!schemaUnknown,
    created: Object.fromEntries((schemaKnown?.columns ?? []).filter((c) => c.created_by).map((c) => [c.name, c.created_by as string])),
  };
  const impact = dependentsCount === undefined ? null
    : dependentsCount <= 0 ? t("pipeline.sheet.impactNone")
    : dependentsCount === 1 ? t("pipeline.sheet.impactOne")
    : t("pipeline.sheet.impactOther", { count: dependentsCount });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border)] shrink-0" style={{ borderLeft: "3px solid var(--electric)" }}>
        <div className="text-[12px] font-semibold text-[var(--ink-primary)]">{nodeNames[kind]}</div>
        <div className="text-[12px] mt-0.5" style={{ color: "var(--electric)" }}>{categories[meta.category]}</div>
      </div>

      {/* Error banner */}
      {status === "error" && result?.error && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[12px] text-[var(--error)] bg-[var(--error)]/10 border border-[var(--error)]/20 shrink-0">
          <AlertCircle size={13} className="mt-0.5 shrink-0" />
          {result.error}
        </div>
      )}

      {/* Tabs */}
      {hasResult && (
        <div className="flex border-b border-[var(--border)] shrink-0 mx-0">
          {(["config", "preview"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className="flex items-center gap-1.5 flex-1 justify-center py-2 text-[12px] font-normal transition-colors"
              style={{
                color: activeTab === tab ? "var(--electric)" : "color-mix(in oklch, var(--ink-primary) 40%, transparent)",
                borderBottom: activeTab === tab ? "2px solid var(--electric)" : "2px solid transparent",
              }}
            >
              {tab === "config" ? <Settings2 size={12} /> : <Table2 size={12} />}
              {tab === "config" ? t("pipeline.config.common.config") : t("pipeline.config.common.preview")}
            </button>
          ))}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 min-h-0">
        {(!hasResult || activeTab === "config") && (
          <div ref={configRef} className="p-4 overflow-y-auto h-full custom-scrollbar">
            <FieldContext.Provider value={field}>
              {running && (
                <div className="mb-3"><Notice tone="info">{t("pipeline.sheet.readOnlyRunning")}</Notice></div>
              )}
              {schemaUnknown && hasColumnParams && (
                <div className="mb-3 flex flex-col gap-2">
                  <Notice tone="warn">{t("pipeline.sheet.columnsUnknown", { node: schemaUnknown.unknown_until ?? nodeNames[kind] })}</Notice>
                  {onRunUpToHere && (
                    <button
                      type="button"
                      onClick={onRunUpToHere}
                      disabled={!!running}
                      className="inline-flex h-10 w-full items-center justify-center rounded-xl border px-4 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] disabled:opacity-50"
                      style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}
                    >
                      {t("pipeline.sheet.runUpToHere")}
                    </button>
                  )}
                </div>
              )}
              {s6 ? (
                <fieldset disabled={!!running} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                  <NodeConfig
                    nodeId={node.id}
                    running={!!running}
                    kind={kind}
                    params={params}
                    columnNames={effectiveColumns}
                    numericColumns={effectiveNumeric}
                    datasetInfo={datasetInfo}
                    onChange={(p) => onParamsChange(node.id, p)}
                  />
                </fieldset>
              ) : (
                <NodeConfig
                  nodeId={node.id}
                  running={!!running}
                  kind={kind}
                  params={params}
                  columnNames={effectiveColumns}
                  numericColumns={effectiveNumeric}
                  datasetInfo={datasetInfo}
                  onChange={(p) => onParamsChange(node.id, p)}
                />
              )}
              {impact !== null && (
                <div className="mt-4 flex flex-col gap-1 border-t pt-3 text-[12px] text-[var(--ink-dim)]" style={{ borderColor: "rgba(255,255,255,0.10)" }}>
                  <p className="m-0">{t("pipeline.save.appliedNote")}</p>
                  <p className="m-0">{impact}</p>
                </div>
              )}
            </FieldContext.Provider>
          </div>
        )}
        {hasResult && activeTab === "preview" && result && (
          <PreviewTable result={result} nodeKind={kind} nodeId={node.id} />
        )}
      </div>
    </div>
  );
}
