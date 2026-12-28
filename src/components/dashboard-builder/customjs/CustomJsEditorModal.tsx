"use client";

// Editor de un widget CustomJS (260913-dqw, DW-6): Monaco (JavaScript) + esquema de
// parámetros (JSON) + vista previa viva con sus controles. Mismo cromo que
// CustomPythonEditorModal. "Ejecutar" compila (SyntaxError sin ejecutar) y re-monta la
// preview; "Guardar" valida y devuelve la config al panel.

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { BookOpen, Code2, Play, Save, X } from "lucide-react";

import { CustomJsWidget } from "./CustomJsWidget";
import { ParamControls } from "./ParamControls";
import { compileWidget } from "./runtime";
import { WIDGET_API_HELP } from "./presets";
import { paramValuesWithDefaults, validateParamSpecs, type CustomJsWidgetConfig } from "../types";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

interface Props {
  config: CustomJsWidgetConfig;
  /** Datos del binding del widget (se pasan tal cual a la preview). */
  data: unknown;
  onSave: (next: CustomJsWidgetConfig) => void;
  onClose: () => void;
}

const sectionLabel = "text-[10px] text-white/30 uppercase tracking-widest font-bold";

export function CustomJsEditorModal({ config, data, onSave, onClose }: Props) {
  const [code, setCode] = useState(config.code);
  const [paramsText, setParamsText] = useState(() => JSON.stringify(config.params, null, 2));
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    paramValuesWithDefaults(config.params, config.values),
  );
  const [preview, setPreview] = useState<CustomJsWidgetConfig>(config);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  /** Valida esquema + sintaxis y devuelve la config resultante (o null con el error puesto). */
  const validate = useCallback((): CustomJsWidgetConfig | null => {
    let rawParams: unknown;
    try {
      rawParams = paramsText.trim() ? JSON.parse(paramsText) : [];
    } catch (e) {
      setError(`Esquema de parámetros: ${(e as Error).message}`);
      return null;
    }
    const { specs, errors } = validateParamSpecs(rawParams);
    if (errors.length > 0) {
      setError(`Esquema de parámetros: ${errors.join(" · ")}`);
      return null;
    }
    try {
      compileWidget(code);
    } catch (e) {
      setError(`Sintaxis: ${(e as Error).message}`);
      return null;
    }
    setError(null);
    const nextValues = paramValuesWithDefaults(specs, values);
    return { ...config, code, params: specs, values: nextValues, source: config.source ?? "user" };
  }, [code, paramsText, values, config]);

  const run = useCallback(() => {
    const next = validate();
    if (next) {
      setValues(next.values);
      setPreview(next);
    }
  }, [validate]);

  const save = useCallback(() => {
    const next = validate();
    if (!next) return;
    onSave(next);
    onClose();
  }, [validate, onSave, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, run]);

  // Los controles de la preview escriben en `values`; la preview reacciona por update().
  const previewCfg = useMemo<CustomJsWidgetConfig>(() => ({ ...preview, values }), [preview, values]);

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 backdrop-blur-sm">
      <div className="w-[94vw] h-[90vh] bg-[#181d23] border border-white/10 rounded-xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-white/10 bg-[#1a2030] shrink-0">
          <Code2 size={15} style={{ color: "var(--electric)" }} />
          <span className="text-[13px] font-semibold text-white/80 truncate">{config.title || "Custom JS"}</span>
          <span className="text-[10px] font-mono uppercase tracking-wider text-white/30">
            {config.source === "quo" ? "propuesto por QUO" : "manual"} · function (api) {"{ … }"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setHelpOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] text-white/60 hover:text-white hover:bg-white/5 border border-white/10"
            >
              <BookOpen size={12} /> API
            </button>
            <button onClick={onClose} className="text-white/40 hover:text-white transition-colors" title="Cerrar (Esc)">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0">
          <div className="flex-1 min-w-0 flex flex-col">
            <div className={`${sectionLabel} px-3 py-1.5 border-b border-white/5`}>Código</div>
            <div className="flex-1 min-h-0">
              <MonacoEditor
                height="100%"
                language="javascript"
                theme="vs-dark"
                value={code}
                onChange={(val) => setCode(val ?? "")}
                options={{
                  minimap: { enabled: false },
                  fontSize: 12,
                  lineNumbers: "on",
                  scrollBeyondLastLine: false,
                  tabSize: 2,
                  wordWrap: "on",
                  automaticLayout: true,
                  folding: true,
                }}
              />
            </div>
          </div>

          <div className="w-[440px] shrink-0 border-l border-white/10 flex flex-col min-h-0">
            <div className={`${sectionLabel} px-3 py-1.5 border-b border-white/5`}>Parámetros (esquema JSON)</div>
            <div className="h-[190px] shrink-0 border-b border-white/10">
              <MonacoEditor
                height="100%"
                language="json"
                theme="vs-dark"
                value={paramsText}
                onChange={(val) => setParamsText(val ?? "")}
                options={{
                  minimap: { enabled: false },
                  fontSize: 11,
                  lineNumbers: "off",
                  scrollBeyondLastLine: false,
                  tabSize: 2,
                  automaticLayout: true,
                  folding: false,
                }}
              />
            </div>

            <div className={`${sectionLabel} px-3 py-1.5 border-b border-white/5`}>Vista previa</div>
            <div className="flex-1 min-h-[180px] bg-[#0f1318]">
              {preview.code.trim() ? (
                <CustomJsWidget config={previewCfg} data={data} />
              ) : (
                <div className="flex items-center justify-center h-full text-white/20 text-xs">Sin código</div>
              )}
            </div>
            <div className="max-h-[200px] overflow-y-auto p-3 border-t border-white/10">
              <ParamControls
                dense
                params={preview.params}
                values={values}
                onChange={(name, v) => setValues((cur) => ({ ...cur, [name]: v }))}
              />
            </div>
          </div>
        </div>

        {helpOpen && (
          <div className="shrink-0 max-h-[220px] overflow-y-auto border-t border-white/10 bg-[#1a2030] px-4 py-2">
            <div className={`${sectionLabel} mb-1`}>Contrato del widget</div>
            <dl className="grid grid-cols-[minmax(160px,auto)_1fr] gap-x-4 gap-y-1 text-[11px]">
              {WIDGET_API_HELP.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="font-mono" style={{ color: "var(--electric)" }}>{k}</dt>
                  <dd className="text-white/60">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-1.5 text-[10px] text-white/35">
              Sin fetch/XHR/WebSocket, sin storage, sin eval/import(): todo entra por <code>api</code>. Las propuestas de QUO
              se rechazan si lo intentan; el código manual corre bajo tu responsabilidad.
            </p>
          </div>
        )}

        {error && (
          <div
            className="shrink-0 px-4 py-2 text-[11px] font-mono border-t"
            style={{
              color: "var(--error)",
              background: "color-mix(in srgb, var(--error) 12%, var(--surface-2))",
              borderColor: "color-mix(in srgb, var(--error) 35%, transparent)",
            }}
          >
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-t border-white/10 bg-[#1a2030] shrink-0">
          <span className="text-[10px] text-white/30">Ctrl+Enter ejecuta la vista previa · Esc cierra</span>
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={run}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium text-white/70 hover:text-white hover:bg-white/5 border border-white/10"
            >
              <Play size={12} /> Ejecutar
            </button>
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-[12px] font-medium text-white/50 hover:text-white hover:bg-white/5"
            >
              Cancelar
            </button>
            <button
              onClick={save}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium transition-all hover:brightness-110"
              style={{
                color: "var(--ink-primary)",
                background: "color-mix(in srgb, var(--electric) 24%, transparent)",
                border: "1px solid color-mix(in srgb, var(--electric) 45%, transparent)",
              }}
            >
              <Save size={12} /> Guardar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
