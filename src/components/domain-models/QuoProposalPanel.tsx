"use client";

// QuoProposalPanel (TB-4). QUO redacta, el humano revisa, el humano guarda.
//
// SEGURIDAD / CONFIANZA:
//   - El panel NO tiene ningún camino de guardado. Aplicar sólo carga estado del
//     editor; acuñar la versión sigue siendo el primary eléctrico del editor.
//   - El candidato llega sellado por el SERVIDOR como origin=agent /
//     verification_status=inerte (D-90). El badge y la línea de procedencia
//     muestran exactamente lo que devolvió el servidor.
//   - Monaco es solo texto y aquí va además en readOnly: nada se evalúa en el
//     navegador.
//   - No hay ninguna entrada de clave de API: el proveedor y la clave son los ya
//     configurados en Ajustes y el backend nunca devuelve la clave (D-124).

import { useState } from "react";
import dynamic from "next/dynamic";
import { Sparkles, Loader2, ShieldAlert, AlertTriangle } from "lucide-react";
import {
  generateDomainModelSpec,
  type DomainModelSpec,
  type GeneratedProposal,
  type DomainModelFailure,
} from "@/lib/domainModels";
import { useT } from "@/lib/i18n";
import { ValidationPanel } from "@/components/designers/ValidationPanel";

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

interface QuoProposalPanelProps {
  currentDominio: string;
  onApply: (spec: DomainModelSpec) => void;
}

const outlineButtonStyle: React.CSSProperties = {
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
};

export function QuoProposalPanel({ currentDominio, onApply }: QuoProposalPanelProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<GeneratedProposal | null>(null);
  const [failure, setFailure] = useState<DomainModelFailure | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  async function generate() {
    if (!text.trim()) {
      setLocalError(t("domainModels.quo.emptyText"));
      return;
    }
    setBusy(true);
    setLocalError(null);
    setFailure(null);
    setProposal(null);
    try {
      const result = await generateDomainModelSpec(text.trim(), currentDominio);
      if ("failed" in result) {
        setFailure(result.failed);
        return;
      }
      setProposal(result.data);
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    setProposal(null);
    setFailure(null);
    setLocalError(null);
  }

  const candidate = proposal?.candidate ?? null;
  const blocked =
    !candidate ||
    (proposal?.validation.length ?? 0) > 0 ||
    (proposal?.sandboxErrors.length ?? 0) > 0;

  if (!open) {
    return (
      <div data-tour="dm-quo-generate">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all"
          style={outlineButtonStyle}
        >
          <Sparkles size={14} />
          {t("domainModels.quo.trigger")}
        </button>
      </div>
    );
  }

  return (
    <div
      data-tour="dm-quo-generate"
      className="flex flex-col gap-3 rounded-xl p-5"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <div className="flex items-center gap-2">
        <Sparkles size={16} style={{ color: "var(--electric)" }} />
        <h3
          className="text-[length:var(--text-sm)] font-semibold"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
        >
          {t("domainModels.quo.title")}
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
          setLocalError(null);
        }}
        rows={4}
        placeholder={t("domainModels.quo.placeholder")}
        className="rounded px-2 py-1.5 text-[length:var(--text-sm)] focus:outline-none resize-y"
        style={{
          background: "var(--surface-3)",
          border: "1px solid var(--border)",
          color: "var(--ink-primary)",
          fontFamily: "var(--quasar-font-sans)",
        }}
      />

      <p
        className="text-[length:var(--text-xs)]"
        style={{
          fontFamily: "var(--quasar-font-sans)",
          color: "var(--ink-dim)",
          lineHeight: 1.5,
        }}
      >
        {t("domainModels.quo.privacy")}
      </p>

      {localError ? (
        <span
          className="text-[length:var(--text-sm)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
        >
          {localError}
        </span>
      ) : null}

      <div>
        {/* Outline, no eléctrico: el único primary de la pantalla sigue siendo Save. */}
        <button
          type="button"
          onClick={() => void generate()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-60"
          style={outlineButtonStyle}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {busy ? t("domainModels.quo.generating") : t("domainModels.quo.generate")}
        </button>
      </div>

      {failure ? (
        <div
          className="flex flex-col gap-1 rounded-lg px-4 py-3"
          style={{ background: "var(--surface-3)", border: "1px solid rgba(239,68,68,0.35)" }}
        >
          <span
            className="text-[length:var(--text-sm)] font-semibold"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
          >
            {t(`domainModels.errors.${failure.code}`)}
          </span>
          <span
            className="text-[length:var(--text-sm)]"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
          >
            {t("domainModels.quo.providerHint")}
          </span>
          {failure.detail ? (
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
            >
              {t("domainModels.client.technicalDetail")}: {failure.detail}
            </span>
          ) : null}
        </div>
      ) : null}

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
            <ShieldAlert
              size={14}
              style={{ color: "var(--warning)", flexShrink: 0, marginTop: 2 }}
            />
            <div className="flex flex-col gap-1">
              <span
                className="text-[length:var(--text-sm)] font-semibold"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--warning)" }}
              >
                {t("domainModels.quo.inertBadge")}
              </span>
              <span
                className="text-[length:var(--text-sm)]"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
              >
                {t("domainModels.quo.inertBody")}
              </span>
              <span
                className="text-[length:var(--text-xs)]"
                style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
              >
                {t("domainModels.quo.provenance", {
                  origin: proposal.origin,
                  status: proposal.verificationStatus,
                })}
              </span>
            </div>
          </div>

          {candidate ? (
            <>
              {/* Resumen de conteos: qué trajo realmente la propuesta. */}
              <div
                className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[length:var(--text-xs)]"
                style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-muted)" }}
              >
                <span>
                  {candidate.theta_vars?.length ?? 0} {t("domainModels.quo.summaryTheta")}
                </span>
                <span>
                  {candidate.qois?.length ?? 0} {t("domainModels.quo.summaryQois")}
                </span>
                <span>
                  {candidate.constraints?.length ?? 0}{" "}
                  {t("domainModels.quo.summaryConstraints")}
                </span>
                <span>
                  {candidate.fidelity_ladder?.length ?? 0}{" "}
                  {t("domainModels.quo.summaryLadder")}
                </span>
                <span>
                  {t("domainModels.quo.summaryResidual")}:{" "}
                  {candidate.residual_spec
                    ? t("domainModels.quo.residualYes")
                    : t("domainModels.quo.residualNo")}
                </span>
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
                  {t("domainModels.quo.codeLabel")}
                </span>
                <div
                  className="rounded-md overflow-hidden"
                  style={{ border: "1px solid var(--border)", height: 220 }}
                >
                  <MonacoEditor
                    height="100%"
                    language="python"
                    theme="vs-dark"
                    value={candidate.forward_src ?? ""}
                    options={MONACO_READONLY_OPTIONS}
                  />
                </div>
              </div>
            </>
          ) : null}

          {proposal.validation.length > 0 ? (
            <ValidationPanel errors={proposal.validation} />
          ) : null}

          {proposal.sandboxErrors.length > 0 ? (
            <div
              className="flex flex-col gap-2 rounded-lg px-4 py-3"
              style={{
                background: "var(--surface-3)",
                border: "1px solid rgba(239,68,68,0.35)",
              }}
            >
              <span
                className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-semibold"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--error)" }}
              >
                <AlertTriangle size={14} />
                {t("domainModels.quo.sandboxTitle")}
              </span>
              <span
                className="text-[length:var(--text-sm)]"
                style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-muted)" }}
              >
                {t("domainModels.quo.sandboxBody")}
              </span>
              {proposal.sandboxErrors.map((e, i) => (
                <span
                  key={i}
                  className="text-[length:var(--text-xs)]"
                  style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--ink-dim)" }}
                >
                  {e.campo}: {e.mensaje}
                </span>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={blocked}
              onClick={() => {
                if (candidate) {
                  onApply(candidate);
                  setOpen(false);
                }
              }}
              className="px-4 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-all disabled:opacity-40"
              style={outlineButtonStyle}
            >
              {t("domainModels.quo.apply")}
            </button>
            <button
              type="button"
              onClick={discard}
              className="px-3 py-2 rounded-lg text-[length:var(--text-sm)] font-medium transition-colors"
              style={{ background: "transparent", color: "var(--ink-dim)" }}
            >
              {t("domainModels.quo.discard")}
            </button>
            <span
              className="text-[length:var(--text-xs)]"
              style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-dim)" }}
            >
              {blocked
                ? t("domainModels.quo.applyBlocked")
                : t("domainModels.quo.applyNote")}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
