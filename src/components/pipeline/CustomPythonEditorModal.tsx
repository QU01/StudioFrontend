"use client";

// @pipeline-ui-gate

import { useState, useRef, useCallback, useEffect, useId } from "react";
import dynamic from "next/dynamic";
import { X, Play, Square, ChevronDown, ChevronRight, Plus, Trash2, RefreshCw } from "lucide-react";
import { IO_PORT_COLORS, type IOContract, type IOPort, type IOPortType } from "./nodeTypes";
import { pipelineWsUrl } from "@/lib/pipeline/ws";
import type { PipelineApi } from "@/lib/pipeline/api";
import { pipelineStore } from "@/stores/pipeline";
import { useT } from "@/lib/i18n";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

/** Nodos con un modelo guardado en la última corrida del documento; sus ids son los `model_refs` que acepta el nodo. */
export async function loadRunModelNodes(api: Pick<PipelineApi, "listRuns">, docId: string): Promise<string[]> {
  const runs = await api.listRuns(docId);
  const latest = runs.reduce<(typeof runs)[number] | undefined>((best, run) => (!best || run.run_number > best.run_number ? run : best), undefined);
  return (latest?.nodes ?? [])
    .filter(node => node.status === "success" && Object.values(node.refs ?? {}).some(ref => ref.kind === "model"))
    .map(node => node.node_id);
}

const PORT_TYPES: IOPortType[] = ["DataFrame", "NumpyArray", "TorchModel", "Dict", "Scalar", "Any"];

// Campos del panel lateral: fondo y borde de los tokens del sistema, foco en el acento del pipeline.
const FIELD =
  "bg-[var(--surface-3)] border border-white/10 rounded px-2 py-1 text-[12px] focus:outline-none focus:border-[var(--electric)]";
const SECTION_LABEL = "text-[12px] text-[var(--ink-dim)] uppercase tracking-widest font-semibold";

interface LogEntry {
  id: number;
  type: "log" | "error" | "info";
  stream?: "stdout" | "stderr";
  text: string;
}

interface Props {
  nodeLabel: string;
  code: string;
  ioContract: IOContract;
  timeout: number;
  onSave: (code: string, ioContract: IOContract, timeout: number) => void;
  onClose: () => void;
}

export function CustomPythonEditorModal({
  nodeLabel,
  code: initialCode,
  ioContract: initialContract,
  timeout: initialTimeout,
  onSave,
  onClose,
}: Props) {
  const t = useT();
  const titleId = useId();
  const [code, setCode] = useState(initialCode);
  const [contract, setContract] = useState<IOContract>(initialContract);
  const [timeoutSecs, setTimeoutSecs] = useState(initialTimeout);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [contractOpen, setContractOpen] = useState(true);
  // For TorchModel inputs: user can specify upstream node ID to pull the model from
  const [modelRefs, setModelRefs] = useState<Record<string, string>>({});
  const [runModelIds, setRunModelIds] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const logIdRef = useRef(0);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

  const fetchRunModels = useCallback(async () => {
    setLoadingModels(true);
    try {
      const { api, doc } = pipelineStore();
      setRunModelIds(doc ? await loadRunModelNodes(api, doc.doc_id) : []);
    } catch {
      // ignore
    } finally {
      setLoadingModels(false);
    }
  }, []);

  // Fetch on open
  useEffect(() => {
    const hasTorchInput = contract.inputs.some((p) => p.type === "TorchModel");
    if (hasTorchInput) fetchRunModels();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addLog = useCallback((entry: Omit<LogEntry, "id">) => {
    setLogs((prev) => [...prev, { ...entry, id: logIdRef.current++ }]);
  }, []);

  const runCode = useCallback(() => {
    if (isRunning) return;
    setLogs([]);
    setIsRunning(true);

    const ws = new WebSocket(pipelineWsUrl("/api/pipeline/run-node/ws"));
    wsRef.current = ws;

    ws.onopen = () => {
      addLog({ type: "info", text: t("pipeline.modals.customPython.log.starting", { seconds: timeoutSecs }) });
      ws.send(
        JSON.stringify({
          code,
          timeout: timeoutSecs,
          inputs: {},
          model_refs: modelRefs,
        })
      );
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string);
        if (msg.type === "log") {
          addLog({ type: "log", stream: msg.stream as "stdout" | "stderr", text: msg.text });
        } else if (msg.type === "error") {
          addLog({ type: "error", text: msg.text });
        } else if (msg.type === "done") {
          if (msg.success) {
            const keys = (msg.output_keys as string[] | null) ?? [];
            addLog({
              type: "info",
              text: keys.length
                ? t("pipeline.modals.customPython.log.doneOutputs", { keys: keys.join(", ") })
                : t("pipeline.modals.customPython.log.done"),
            });
            if (msg.metrics) {
              addLog({
                type: "info",
                text: t("pipeline.modals.customPython.log.metrics", { metrics: JSON.stringify(msg.metrics, null, 0) }),
              });
            }
          } else {
            addLog({
              type: "error",
              text: t("pipeline.modals.customPython.log.failed", { error: msg.error ?? t("pipeline.modals.customPython.log.unknownError") }),
            });
          }
          setIsRunning(false);
          wsRef.current = null;
        }
      } catch {
        addLog({ type: "log", stream: "stdout", text: ev.data as string });
      }
    };

    ws.onerror = () => {
      addLog({ type: "error", text: t("pipeline.modals.customPython.log.wsError") });
      setIsRunning(false);
    };

    ws.onclose = () => {
      setIsRunning((r) => {
        if (r) addLog({ type: "info", text: t("pipeline.modals.customPython.log.closed") });
        return false;
      });
    };
  }, [code, timeoutSecs, modelRefs, isRunning, addLog, t]);

  const stopRun = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    addLog({ type: "info", text: t("pipeline.modals.customPython.log.stopped") });
    setIsRunning(false);
  }, [addLog, t]);

  const updatePort = (side: "inputs" | "outputs", idx: number, field: keyof IOPort, value: string) => {
    const ports = [...contract[side]];
    ports[idx] = { ...ports[idx], [field]: value };
    setContract({ ...contract, [side]: ports });
  };

  const addPort = (side: "inputs" | "outputs") =>
    setContract({
      ...contract,
      [side]: [
        ...contract[side],
        { name: `${side === "inputs" ? "in" : "out"}${contract[side].length + 1}`, type: "DataFrame" as IOPortType },
      ],
    });

  const removePort = (side: "inputs" | "outputs", idx: number) =>
    setContract({ ...contract, [side]: contract[side].filter((_, i) => i !== idx) });

  const handleSave = () => {
    onSave(code, contract, timeoutSecs);
    onClose();
  };

  // Keyboard shortcut: Escape → close if not running
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isRunning) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isRunning, onClose]);

  const modelRefChange = (portName: string, value: string) => setModelRefs((r) => ({ ...r, [portName]: value }));

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex flex-col w-[96vw] h-[93vh] bg-[var(--surface-1)] border border-white/10 rounded-xl shadow-2xl overflow-hidden"
      >

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 py-3 bg-[var(--surface-2)] border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-2 h-2 rounded-full bg-[var(--electric)] shrink-0" aria-hidden="true" />
            <span id={titleId} className="text-[var(--ink-primary)] text-[14px] font-semibold">{t("pipeline.modals.customPython.title")}</span>
            <span className="text-[var(--ink-dim)] text-[12px]">— {nodeLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSave}
              className="px-3 py-2 rounded-md text-[12px] font-semibold text-[var(--ink-primary)] border border-[var(--electric)]/50 hover:bg-[var(--electric)]/20 transition-colors"
            >
              {t("pipeline.modals.customPython.saveAndClose")}
            </button>
            <button
              onClick={onClose}
              aria-label={t("pipeline.modals.customPython.close")}
              className="text-[var(--ink-dim)] hover:text-[var(--ink-primary)] transition-colors p-1 rounded"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="flex flex-1 min-h-0">

          {/* Left: Monaco editor */}
          <div className="flex-1 min-w-0 border-r border-white/10">
            <MonacoEditor
              height="100%"
              language="python"
              theme="vs-dark"
              value={code}
              onChange={(val) => setCode(val ?? "")}
              options={{
                minimap: { enabled: true },
                fontSize: 14,
                lineNumbers: "on",
                scrollBeyondLastLine: false,
                tabSize: 4,
                wordWrap: "off",
                automaticLayout: true,
                folding: true,
                renderLineHighlight: "all",
                padding: { top: 14, bottom: 14 },
                scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
              }}
            />
          </div>

          {/* Right: Config + Logs */}
          <div className="w-[330px] shrink-0 flex flex-col bg-[var(--surface-0)] overflow-hidden">

            {/* IO Contract */}
            <div className="border-b border-white/10">
              <button
                className="flex items-center gap-2 w-full px-4 py-3 text-[12px] uppercase tracking-widest text-[var(--ink-dim)] hover:text-[var(--ink-muted)] font-semibold transition-colors"
                onClick={() => setContractOpen((o) => !o)}
                aria-expanded={contractOpen}
              >
                {contractOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                {t("pipeline.modals.customPython.ioContract")}
              </button>

              {contractOpen && (
                <div className="px-4 pb-4 space-y-4">
                  {(["inputs", "outputs"] as const).map((side) => (
                    <div key={side}>
                      <div className={`${SECTION_LABEL} mb-2`}>
                        {t(`pipeline.modals.customPython.${side}`)}
                      </div>
                      <div className="space-y-2">
                        {contract[side].map((port, idx) => (
                          <div key={idx} className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: "50%",
                                  background: IO_PORT_COLORS[port.type] ?? "var(--ink-dim)",
                                  flexShrink: 0,
                                  display: "inline-block",
                                }}
                              />
                              <input
                                className={`flex-1 min-w-0 ${FIELD} text-[var(--ink-primary)]`}
                                value={port.name}
                                onChange={(e) => updatePort(side, idx, "name", e.target.value)}
                                placeholder={t("pipeline.modals.customPython.portNamePlaceholder")}
                                aria-label={t("pipeline.modals.customPython.portName")}
                              />
                              <select
                                className={`${FIELD} text-[var(--ink-muted)]`}
                                value={port.type}
                                onChange={(e) => updatePort(side, idx, "type", e.target.value)}
                                aria-label={t("pipeline.modals.customPython.portType")}
                              >
                                {PORT_TYPES.map((type) => (
                                  <option key={type} value={type}>{type}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => removePort(side, idx)}
                                aria-label={t("pipeline.modals.customPython.removePort")}
                                className="text-[var(--ink-dim)] hover:text-[var(--error)] shrink-0 transition-colors"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                            {/* TorchModel input: dropdown of model node IDs from the latest run */}
                            {side === "inputs" && port.type === "TorchModel" && (
                              <div className="flex items-center gap-1 pl-4">
                                <span className="text-[12px] text-[var(--ink-dim)] shrink-0">{t("pipeline.modals.customPython.modelSource")}</span>
                                {runModelIds.length > 0 ? (
                                  <select
                                    className={`flex-1 min-w-0 ${FIELD} text-[var(--ink-muted)] font-mono`}
                                    value={modelRefs[port.name] ?? ""}
                                    onChange={(e) => modelRefChange(port.name, e.target.value)}
                                    aria-label={t("pipeline.modals.customPython.modelSource")}
                                  >
                                    <option value="">{t("pipeline.modals.customPython.pickNode")}</option>
                                    {runModelIds.map((id) => (
                                      <option key={id} value={id}>{id}</option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    className={`flex-1 min-w-0 ${FIELD} text-[var(--ink-muted)] font-mono`}
                                    placeholder={t("pipeline.modals.customPython.runFirst")}
                                    aria-label={t("pipeline.modals.customPython.modelSource")}
                                    value={modelRefs[port.name] ?? ""}
                                    onChange={(e) => modelRefChange(port.name, e.target.value)}
                                  />
                                )}
                                <button
                                  onClick={fetchRunModels}
                                  title={t("pipeline.modals.customPython.refreshModels")}
                                  aria-label={t("pipeline.modals.customPython.refreshModels")}
                                  className="text-[var(--ink-dim)] hover:text-[var(--electric)] transition-colors shrink-0"
                                >
                                  <RefreshCw size={12} className={loadingModels ? "animate-spin" : ""} />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                        <button
                          onClick={() => addPort(side)}
                          className="text-[12px] text-[var(--electric)] hover:text-[var(--electric-bright)] flex items-center gap-1 mt-1 transition-colors"
                        >
                          <Plus size={12} /> {t(side === "inputs" ? "pipeline.modals.customPython.addInput" : "pipeline.modals.customPython.addOutput")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Timeout */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 shrink-0">
              <label htmlFor={`${titleId}-timeout`} className={`${SECTION_LABEL} shrink-0`}>
                {t("pipeline.modals.customPython.timeout")}
              </label>
              <input
                id={`${titleId}-timeout`}
                type="number"
                min={5}
                max={600}
                value={timeoutSecs}
                onChange={(e) => setTimeoutSecs(Number(e.target.value))}
                className={`w-20 ${FIELD} text-[var(--ink-primary)]`}
              />
            </div>

            {/* Run / Stop */}
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10 shrink-0">
              {isRunning ? (
                <button
                  onClick={stopRun}
                  className="flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-[12px] font-semibold text-[var(--ink-primary)] transition-all hover:opacity-90"
                  style={{ background: "var(--error)" }}
                >
                  <Square size={12} /> {t("pipeline.modals.customPython.stop")}
                </button>
              ) : (
                <button
                  onClick={runCode}
                  className="flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-[12px] font-semibold text-[var(--surface-0)] transition-all hover:opacity-90"
                  style={{ background: "var(--electric)" }}
                >
                  <Play size={12} /> {t("pipeline.modals.customPython.testRun")}
                </button>
              )}
            </div>

            {/* Log panel */}
            <div className="flex items-center justify-between px-4 py-2 border-b border-white/5 shrink-0">
              <span className={SECTION_LABEL}>
                {t("pipeline.modals.customPython.executionLog")}
              </span>
              {logs.length > 0 && (
                <button
                  onClick={() => setLogs([])}
                  className="text-[12px] text-[var(--ink-dim)] hover:text-[var(--ink-muted)] transition-colors"
                >
                  {t("pipeline.modals.customPython.clear")}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-px font-mono text-[12px] leading-[1.6]" role="log" aria-live="polite">
              {logs.length === 0 ? (
                <p className="text-[var(--ink-dim)] text-center pt-8 text-[12px]">
                  {t("pipeline.modals.customPython.noOutput")}
                </p>
              ) : (
                logs.map((log) => (
                  <div
                    key={log.id}
                    className={`whitespace-pre-wrap break-words ${
                      log.type === "error"
                        ? "text-[var(--error)]"
                        : log.type === "info"
                        ? "text-[var(--electric)]"
                        : log.stream === "stderr"
                        ? "text-[var(--warning)]"
                        : "text-[var(--ink-muted)]"
                    }`}
                  >
                    {log.text}
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
