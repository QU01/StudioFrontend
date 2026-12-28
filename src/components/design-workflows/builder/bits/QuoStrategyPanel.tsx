"use client";

// QuoStrategyPanel — "QUO redacta, el humano publica" aplicado a la estrategia
// `custom` de Mejora (F6). Calcado de QuoProposalPanel (domain-models):
//
//   - El panel NO tiene ningún camino de guardado ni de lanzamiento. "Aplicar"
//     sólo copia el src al estado del editor de la etapa; publicar la campaña
//     sigue siendo el único primary eléctrico del rail derecho de WorkflowBuilder.
//   - El candidato llega sellado por el SERVIDOR como origin=agent /
//     verification_status=inerte (D-90). El badge muestra exactamente lo que
//     devolvió el servidor — no se inventa copy alternativo.
//   - Monaco va en readOnly: nada se evalúa en el navegador. La ejecución real
//     del script de estrategia ocurre en el subprocess aislado del backend.

import { useState } from "react";
import dynamic from "next/dynamic";
import { Sparkles, Loader2 } from "lucide-react";
import { compileStrategy, type ValidationError } from "@/lib/designWorkflows";
import { useT } from "@/lib/i18n";
import { ValidationPanel } from "@/components/designers/ValidationPanel";
import { outlineButtonStyle } from "./controls";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

const MONACO_READONLY_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  fontFamily: "var(--quasar-font-mono), 'JetBrains Mono', monospace",
  lineNumbers: "on" as const,
  scrollBeyondLastLine: false,
  tabSize: 4,
  wordWrap: "off" as const,
  automaticLayout: true,
  renderLineHighlight: "none" as const,
  padding: { top: 10, bottom: 10 },
  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
  readOnly: true,
};

interface QuoStrategyPanelProps {
  onApply: (src: string) => void;
}

interface Proposal {
  candidateSrc: string;
  validation: ValidationError[];
  origin: string;
  verificationStatus: string;
}

export function QuoStrategyPanel({ onApply }: QuoStrategyPanelProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    if (!text.trim()) {
      setError(t("designWorkflows.builder.mejora.quo.emptyText"));
      return;
    }
    setBusy(true);
    setError(null);
    setProposal(null);
    try {
      const result = await compileStrategy(text.trim());
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setProposal({
        candidateSrc: result.candidateSrc,
        validation: result.validation,
        origin: result.origin,
        verificationStatus: result.verificationStatus,
      });
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    setProposal(null);
    setError(null);
  }

  const blocked = !proposal || proposal.validation.length > 0;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
        style={outlineButtonStyle}
      >
        <Sparkles size={14} />
        {t("designWorkflows.builder.mejora.quo.trigger")}
      </button>
    );
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-xl p-5"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <div className="flex items-center gap-2">
        <Sparkles size={16} style={{ color: "var(--electric)" }} />
        <h3
          className="text-[length:var(--text-sm)] font-semibold"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
        >
          {t("designWorkflows.builder.mejora.quo.title")}
        </h3>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="ml-auto text-[length:var(--text-sm)]"
          style={{ color: "var(--ink-dim)" }}
        >
          {t("common.close")}
        </button>
      </div>

      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        rows={4}
        placeholder={t("designWorkflows.builder.mejora.quo.placeholder")}
        className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none resize-y"
        style={{
          background: "var(--surface-3)",
          border: "1px solid var(--border)",
          color: "var(--ink-primary)",
          fontFamily: "var(--quasar-font-sans)",
        }}
      />

      {error ? (
        <span
          className="text-[length:var(--text-sm)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
        >
          {error}
        </span>
      ) : null}

      <div>
        {/* Outline, no eléctrico: el único primary de la pantalla sigue siendo Publicar campaña. */}
        <button
          type="button"
          onClick={() => void generate()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-60"
          style={outlineButtonStyle}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {busy
            ? t("designWorkflows.builder.mejora.quo.generating")
            : t("designWorkflows.builder.mejora.quo.generate")}
        </button>
      </div>

      {proposal ? (
        <div className="flex flex-col gap-3">
          {/* Badge inerte: persistente, con la procedencia que asignó el servidor. */}
          <div
            className="flex items-start gap-2 rounded-lg px-3 py-2"
            style={{
              background: "color-mix(in srgb, var(--warning) 12%, var(--surface-3))",
              border: "1px solid color-mix(in srgb, var(--warning) 35%, transparent)",
            }}
          >
            <div className="flex flex-col gap-1">
              <span
                className="text-[length:var(--text-sm)] font-semibold"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--warning)" }}
              >
                {t("designWorkflows.builder.mejora.quo.inertBadge")}
              </span>
              <span
                className="text-[length:var(--text-xs)]"
                style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
              >
                {t("designWorkflows.builder.mejora.quo.provenance", {
                  origin: proposal.origin,
                  status: proposal.verificationStatus,
                })}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span
              className="text-[length:var(--text-xs)] uppercase"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                letterSpacing: "0.20em",
                color: "var(--ink-dim)",
              }}
            >
              {t("designWorkflows.builder.mejora.quo.codeLabel")}
            </span>
            <div
              className="rounded-md overflow-hidden"
              style={{ border: "1px solid var(--border)", height: 220 }}
            >
              <MonacoEditor
                height="100%"
                language="python"
                theme="vs-dark"
                value={proposal.candidateSrc}
                options={MONACO_READONLY_OPTIONS}
              />
            </div>
          </div>

          {proposal.validation.length > 0 ? <ValidationPanel errors={proposal.validation} /> : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={blocked}
              onClick={() => {
                onApply(proposal.candidateSrc);
                setOpen(false);
              }}
              className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-40"
              style={outlineButtonStyle}
            >
              {t("designWorkflows.builder.mejora.quo.apply")}
            </button>
            <button
              type="button"
              onClick={discard}
              className="px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-colors"
              style={{ background: "transparent", color: "var(--ink-dim)" }}
            >
              {t("designWorkflows.builder.mejora.quo.discard")}
            </button>
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-dim)" }}
            >
              {blocked
                ? t("designWorkflows.builder.mejora.quo.applyBlocked")
                : t("designWorkflows.builder.mejora.quo.applyNote")}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
