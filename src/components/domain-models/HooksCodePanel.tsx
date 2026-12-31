"use client";

// HooksCodePanel (02-UI-SPEC §Screen 2, D-46). Editor de hooks: tabs
// "Forward model" | "Residuales" con Monaco. Vive dentro del modal de
// HooksCodeLauncher (`expanded`): embebido en la columna quedaba en miniatura (patrón CustomPythonEditorModal:
// @monaco-editor/react dynamic ssr:false, JetBrains Mono 14px, fondo --surface-1).
//
// SEGURIDAD (T-02-28): el frontend NUNCA evalúa este código. Monaco es SOLO texto;
// toda ejecución ocurre en el sandbox subprocess del backend. Por eso el aviso de
// sandbox del contrato (UI-SPEC §Screen 2) se muestra EXACTO y visible sobre el editor.

import { useState } from "react";
import dynamic from "next/dynamic";
import { ShieldCheck, Plus, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

// El residual_spec es opaco para el backend (lo valida el residual_engine del plan
// 03). Aquí editamos una lista de términos: template | fn_src, weight, kind.
export interface ResidualTerm {
  name?: string;
  template?: string;
  fn_src?: string;
  weight: number;
  kind: "soft" | "hard";
}

export interface ResidualSpecEditable {
  terms: ResidualTerm[];
  /** Procedencia del residual cargado (p. ej. `"agent"` si lo redactó QUO). Se conserva al
   *  publicar: el backend pasa el gate físico a los de origen agente y los sella. */
  origin?: string;
  data_loss?: string;
}

// Plantillas first-party que EXISTEN en `residual_engine.RESIDUAL_TEMPLATES`. "" y "custom"
// significan escribir el `fn_src` a mano. (Antes se ofrecían poisson/heat/advection_diffusion,
// que el backend no tiene: elegirlas rompía el entrenamiento.)
const KNOWN_RESIDUAL_TEMPLATES = [
  "",
  "custom",
  "turbomachinery_compressor.energy_balance",
  "turbomachinery_compressor.pressure_ratio",
  "turbomachinery_compressor.euler_torque",
];

interface HooksCodePanelProps {
  forwardSrc: string;
  onForwardChange: (src: string) => void;
  featuresSrc: string;
  onFeaturesChange: (src: string) => void;
  residual: ResidualSpecEditable;
  onResidualChange: (next: ResidualSpecEditable) => void;
  /** Dentro del modal a pantalla casi completa: editores secundarios más altos. */
  expanded?: boolean;
}

type Tab = "forward" | "residuals";

const MONACO_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 14,
  fontFamily: "var(--quasar-font-mono), 'JetBrains Mono', monospace",
  lineNumbers: "on" as const,
  scrollBeyondLastLine: false,
  tabSize: 4,
  wordWrap: "off" as const,
  automaticLayout: true,
  folding: true,
  renderLineHighlight: "all" as const,
  padding: { top: 14, bottom: 14 },
  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
};

export function HooksCodePanel({
  forwardSrc,
  onForwardChange,
  featuresSrc,
  onFeaturesChange,
  residual,
  onResidualChange,
  expanded = false,
}: HooksCodePanelProps) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("forward");

  function updateTerm(idx: number, patch: Partial<ResidualTerm>) {
    // `...residual` conserva `origin`/`data_loss`: perderlos convertía un residual de QUO
    // en uno "humano" que se publicaba sin pasar el gate físico.
    onResidualChange({
      ...residual,
      // `term` (no `t`) — `t` es el traductor en este scope.
      terms: residual.terms.map((term, i) => (i === idx ? { ...term, ...patch } : term)),
    });
  }
  function removeTerm(idx: number) {
    onResidualChange({ ...residual, terms: residual.terms.filter((_, i) => i !== idx) });
  }
  function addTerm() {
    onResidualChange({
      ...residual,
      terms: [
        ...residual.terms,
        { name: `termino_${residual.terms.length + 1}`, template: "", fn_src: "", weight: 1, kind: "soft" },
      ],
    });
  }

  const inputStyle: React.CSSProperties = {
    background: "var(--surface-3)",
    border: "1px solid var(--border)",
    color: "var(--ink-primary)",
    fontFamily: "var(--quasar-font-mono)",
  };

  return (
    <div
      className="flex flex-col rounded-xl overflow-hidden h-full min-h-0"
      style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}
    >
      {/* Tabs */}
      <div className="flex items-center gap-1 px-3 pt-3 shrink-0">
        {([
          ["forward", "domainModels.hooks.tabForward"],
          ["residuals", "domainModels.hooks.tabResiduals"],
        ] as const).map(([id, labelKey]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="px-3 py-1.5 rounded-t-md text-[length:var(--text-sm)] font-medium transition-colors"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                color: active ? "var(--ink-primary)" : "var(--ink-dim)",
                background: active ? "var(--surface-2)" : "transparent",
                borderBottom: active ? "2px solid var(--electric)" : "2px solid transparent",
              }}
            >
              {t(labelKey)}
            </button>
          );
        })}
      </div>

      {/* Aviso de sandbox — EXACTO (T-02-28). Siempre visible sobre el editor. */}
      <div
        className="flex items-center gap-2 mx-3 mt-2 px-3 py-2 rounded-md shrink-0"
        style={{
          background: "color-mix(in srgb, var(--success) 10%, var(--surface-2))",
          border: "1px solid rgba(34,197,94,0.25)",
        }}
      >
        <ShieldCheck size={14} style={{ color: "var(--success)", flexShrink: 0 }} />
        <span
          className="text-[length:var(--text-xs)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
        >
          {t("domainModels.hooks.sandboxNotice")}
        </span>
      </div>

      {/* Cuerpo del tab */}
      <div className="flex-1 min-h-0 p-3">
        {tab === "forward" && (
          <div className="flex flex-col h-full min-h-0 gap-2">
            {/* Contrato EXACTO que impone el sandbox (runtime.py `_run_hook`,
                `_validate_records`, `physics_features`). Es lo que permite escribir
                un forward_src que funcione sin leer el backend. */}
            <details
              className="rounded-md shrink-0"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              open={!expanded}
            >
              <summary
                className="cursor-pointer px-3 py-2 text-[length:var(--text-xs)] uppercase"
                style={{
                  fontFamily: "var(--quasar-font-mono)",
                  letterSpacing: "0.20em",
                  color: "var(--ink-muted)",
                }}
              >
                {t("domainModels.hooks.contractTitle")}
              </summary>
              <div
                className="flex flex-col gap-2 px-3 pb-3 text-[length:var(--text-xs)]"
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  color: "var(--ink-muted)",
                  lineHeight: 1.5,
                }}
              >
                <p>{t("domainModels.hooks.contractInputs")}</p>
                <p>{t("domainModels.hooks.contractForward")}</p>
                <p>{t("domainModels.hooks.contractFeatures")}</p>
                <p>{t("domainModels.hooks.contractExecution")}</p>
                {/* Los nombres del contrato, en mono: son identificadores, no copy. */}
                <code
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    color: "var(--ink-dim)",
                  }}
                >
                  inputs[&quot;thetas&quot;] · inputs[&quot;fidelity&quot;] ·
                  inputs[&quot;seed&quot;] · inputs[&quot;ctx&quot;] → outputs ={" "}
                  {"{"}&quot;records&quot;: [{"{"}
                  &lt;qoi&gt;, &quot;g&quot;: [...], &quot;source&quot;: &quot;...&quot;{"}"}]{"}"}
                </code>
              </div>
            </details>
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.hooks.forwardEyebrow")}
            </span>
            <div
              className="flex-1 min-h-0 rounded-md overflow-hidden"
              style={{ border: "1px solid var(--border)" }}
            >
              <MonacoEditor
                height="100%"
                language="python"
                theme="vs-dark"
                value={forwardSrc}
                onChange={(v) => onForwardChange(v ?? "")}
                options={MONACO_OPTIONS}
              />
            </div>
            <span
              className="text-[length:var(--text-xs)] uppercase mt-2"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("domainModels.hooks.featuresEyebrow")}
            </span>
            <div
              className="rounded-md overflow-hidden"
              style={{ border: "1px solid var(--border)", height: expanded ? "28%" : 160 }}
            >
              <MonacoEditor
                height="100%"
                language="python"
                theme="vs-dark"
                value={featuresSrc}
                onChange={(v) => onFeaturesChange(v ?? "")}
                options={MONACO_OPTIONS}
              />
            </div>
          </div>
        )}

        {tab === "residuals" && (
          <div className="flex flex-col h-full min-h-0 gap-3 overflow-y-auto">
            <p
              className="text-[length:var(--text-sm)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
            >
              {t("domainModels.hooks.residualsHelp")}
            </p>
            {residual.terms.map((term, idx) => (
              <div
                key={idx}
                className="flex flex-col gap-2 rounded-lg p-3"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={term.name ?? ""}
                    onChange={(e) => updateTerm(idx, { name: e.target.value })}
                    className="w-40 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                    style={inputStyle}
                    aria-label={t("domainModels.hooks.termNameLabel")}
                    placeholder={t("domainModels.hooks.termNameLabel")}
                  />
                  <select
                    value={term.template ?? ""}
                    onChange={(e) => updateTerm(idx, { template: e.target.value })}
                    className="rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                    style={inputStyle}
                  >
                    {KNOWN_RESIDUAL_TEMPLATES.map((tpl) => (
                      <option key={tpl} value={tpl}>
                        {tpl === "" ? t("domainModels.hooks.templatePlaceholder") : tpl}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={term.weight}
                    onChange={(e) => updateTerm(idx, { weight: Number(e.target.value) })}
                    className="w-24 rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                    style={inputStyle}
                    aria-label={t("domainModels.hooks.weightLabel")}
                    placeholder={t("domainModels.hooks.weightLabel")}
                  />
                  <select
                    value={term.kind}
                    onChange={(e) =>
                      updateTerm(idx, { kind: e.target.value as ResidualTerm["kind"] })
                    }
                    className="rounded px-2 py-1 text-[length:var(--text-xs)] focus:outline-none"
                    style={inputStyle}
                  >
                    <option value="soft">soft</option>
                    <option value="hard">hard</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removeTerm(idx)}
                    aria-label={t("domainModels.hooks.removeTermLabel")}
                    className="ml-auto shrink-0 rounded p-1 transition-colors"
                    style={{ color: "var(--ink-dim)" }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                {(term.template ?? "") === "custom" || (term.template ?? "") === "" ? (
                  <div
                    className="rounded-md overflow-hidden"
                    style={{ border: "1px solid var(--border)", height: expanded ? 260 : 140 }}
                  >
                    <MonacoEditor
                      height="100%"
                      language="python"
                      theme="vs-dark"
                      value={term.fn_src ?? ""}
                      onChange={(v) => updateTerm(idx, { fn_src: v ?? "" })}
                      options={MONACO_OPTIONS}
                    />
                  </div>
                ) : null}
              </div>
            ))}
            <button
              type="button"
              onClick={addTerm}
              className="inline-flex items-center gap-1.5 self-start text-[length:var(--text-sm)] font-medium transition-colors"
              style={{ color: "var(--electric)" }}
            >
              <Plus size={14} /> {t("domainModels.hooks.addTerm")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
