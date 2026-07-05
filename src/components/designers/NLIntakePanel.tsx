"use client";

// NLIntakePanel (Screen 8, D-48/L1-2 — plan 10). Intake NL→spec MÍNIMO dentro del
// flujo Diseñadores: el usuario describe su componente en lenguaje natural y Quasar
// lo compila a una spec tipada CANDIDATA que el humano confirma — el texto NUNCA va
// directo al solver (NFR-16). Reusa el ValidationPanel compartido de Fase 1 para los
// errores/campos inferidos. Español, dark, marca por variables CSS (mismo lenguaje
// visual que DesignersView/PublishModal). Un solo primary por estado (01-UI-SPEC).

import { useCallback, useState } from "react";
import { Sparkles, Loader2, ArrowLeft } from "lucide-react";
import {
  compileSpec,
  type SpecCompileResponse,
  type DesignerSpec,
} from "@/lib/designers";
import { ValidationPanel } from "./ValidationPanel";

interface NLIntakePanelProps {
  onBack: () => void;
  /**
   * Entrega el candidato CONFIRMADO al flujo de publicación de Fase 1
   * (PublishModal pre-poblado). El intake NUNCA publica ni ejecuta por sí mismo.
   */
  onConfirm?: (candidate: DesignerSpec) => void;
  /** "Editar manualmente": abre el flujo de edición/publicación con el candidato. */
  onEditManually?: (candidate: DesignerSpec) => void;
}

type Phase = "idle" | "compiling" | "result" | "error";

// Helper EXACTO del UI-SPEC (grep-gated) — NO editar el copy.
const HELPER_COPY =
  "Describe tu componente en lenguaje natural. Quasar lo compila a una spec tipada que TÚ confirmas — el texto nunca va directo al solver.";

export function NLIntakePanel({ onBack, onConfirm, onEditManually }: NLIntakePanelProps) {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<SpecCompileResponse | null>(null);
  const [errorReason, setErrorReason] = useState("");

  const handleCompile = useCallback(async () => {
    if (!text.trim()) return;
    setPhase("compiling");
    setResult(null);
    setErrorReason("");
    const outcome = await compileSpec(text.trim());
    if ("error" in outcome) {
      setErrorReason(outcome.error);
      setPhase("error");
      return;
    }
    setResult(outcome.data);
    setPhase("result");
  }, [text]);

  const candidate = result?.candidate ?? null;
  const validationErrors = result?.validation ?? [];
  const hasBlockingErrors = validationErrors.length > 0;

  return (
    <div className="min-h-full" style={{ background: "var(--surface-1)" }}>
      <div className="max-w-3xl mx-auto px-8 pt-10 pb-8">
        {/* Header */}
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 mb-6 text-[13px] font-medium transition-all"
          style={{ color: "var(--ink-muted)" }}
        >
          <ArrowLeft size={16} />
          Volver a Diseñadores
        </button>

        <h1
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "25px",
            fontWeight: 600,
            lineHeight: 1.15,
            color: "var(--ink-primary)",
          }}
        >
          Crear desde descripción
        </h1>
        <p
          className="mt-2"
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          {HELPER_COPY}
        </p>

        {/* Textarea (NL intake) */}
        <div className="mt-6">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={phase === "compiling"}
            rows={6}
            maxLength={8000}
            placeholder="Ej: compresor centrífugo, presión de entrada 101 kPa, presión de salida 405 kPa, maximizar eficiencia…"
            className="w-full rounded-lg px-3.5 py-3 text-[14px] outline-none transition-colors resize-y disabled:opacity-60"
            style={{
              background: "var(--surface-2)",
              border: "1px solid var(--surface-3)",
              color: "var(--ink-primary)",
              fontFamily: "var(--quasar-font-sans)",
              lineHeight: 1.5,
            }}
          />
        </div>

        {/* Primary CTA: "Compilar a spec" */}
        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={handleCompile}
            disabled={!text.trim() || phase === "compiling"}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              background: "var(--electric)",
              color: "#0A0E14",
              boxShadow: text.trim() ? "var(--glow-electric)" : "none",
            }}
          >
            {phase === "compiling" ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Compilando…
              </>
            ) : (
              <>
                <Sparkles size={16} />
                Compilar a spec
              </>
            )}
          </button>
        </div>

        {/* Error de compilación — copy EXACTO del UI-SPEC */}
        {phase === "error" && (
          <div
            className="mt-6 rounded-lg p-4"
            style={{
              background: "var(--surface-2)",
              border: "1px solid rgba(239,68,68,0.35)",
            }}
          >
            <p
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                color: "var(--ink-primary)",
                lineHeight: 1.5,
              }}
            >
              No se pudo compilar: {errorReason}. Reformula o edita la spec manualmente.
            </p>
          </div>
        )}

        {/* Resultado: spec candidata read-only + ValidationPanel + acciones */}
        {phase === "result" && (
          <div className="mt-8 flex flex-col gap-5">
            <h2
              style={{
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "20px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              Spec candidata — revisa antes de confirmar
            </h2>

            {/* Errores/campos inferidos — panel COMPARTIDO de Fase 1 */}
            <ValidationPanel errors={validationErrors} />

            {/* Spec candidata como formulario tipado READ-ONLY */}
            {candidate ? (
              <CandidateSpecView spec={candidate} />
            ) : (
              <div
                className="rounded-lg p-4"
                style={{
                  background: "var(--surface-2)",
                  border: "1px solid var(--surface-3)",
                }}
              >
                <p
                  style={{
                    fontFamily: "var(--quasar-font-sans)",
                    fontSize: "14px",
                    color: "var(--ink-muted)",
                  }}
                >
                  El modelo no devolvió una spec estructurada. Reformula la descripción
                  o edita la spec manualmente.
                </p>
              </div>
            )}

            {/* Acciones: "Confirmar spec" (primary) / "Editar manualmente" (outline) */}
            <div className="flex items-center gap-3">
              <button
                onClick={() => candidate && onConfirm?.(candidate)}
                disabled={!candidate || hasBlockingErrors}
                className="px-4 py-2 rounded-lg text-[13px] font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "var(--electric)",
                  color: "#0A0E14",
                  boxShadow:
                    candidate && !hasBlockingErrors ? "var(--glow-electric)" : "none",
                }}
              >
                Confirmar spec
              </button>
              <button
                onClick={() => candidate && onEditManually?.(candidate)}
                disabled={!candidate}
                className="px-4 py-2 rounded-lg text-[13px] font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "transparent",
                  color: "var(--ink-muted)",
                  border: "1px solid var(--surface-3)",
                }}
              >
                Editar manualmente
              </button>
            </div>
            {hasBlockingErrors && (
              <p
                style={{
                  fontFamily: "var(--quasar-font-sans)",
                  fontSize: "13px",
                  color: "var(--ink-dim)",
                }}
              >
                Corrige los errores marcados o edita la spec manualmente antes de
                confirmar.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Vista READ-ONLY del candidato (formulario tipado no editable) ─────────────

function CandidateSpecView({ spec }: { spec: DesignerSpec }) {
  const dominio = typeof spec.dominio === "string" ? spec.dominio : "—";
  const descripcion = typeof spec.descripcion === "string" ? spec.descripcion : "";
  const objetivos = Array.isArray(spec.objetivos) ? spec.objetivos : [];
  const entradas = Array.isArray(spec.entradas) ? spec.entradas : [];
  const punto =
    spec.punto_operacion && typeof spec.punto_operacion === "object"
      ? (spec.punto_operacion as Record<string, { valor?: number; unidad?: string }>)
      : {};

  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ background: "var(--surface-2)", border: "1px solid var(--surface-3)" }}
    >
      <div className="flex flex-col divide-y" style={{ borderColor: "var(--surface-3)" }}>
        <Field label="Dominio" value={dominio} />
        {descripcion && <Field label="Descripción" value={descripcion} />}
        <FieldBlock label="Objetivos">
          {objetivos.length === 0 ? (
            <Muted>Ninguno inferido</Muted>
          ) : (
            objetivos.map((o, i) => (
              <Mono key={i}>
                {String((o as { nombre?: string }).nombre ?? "?")} ·{" "}
                {String((o as { direccion?: string }).direccion ?? "?")}
                {(o as { unidad?: string }).unidad
                  ? ` · ${(o as { unidad?: string }).unidad}`
                  : ""}
              </Mono>
            ))
          )}
        </FieldBlock>
        <FieldBlock label="Punto de operación">
          {Object.keys(punto).length === 0 ? (
            <Muted>Ninguno inferido</Muted>
          ) : (
            Object.entries(punto).map(([k, v]) => (
              <Mono key={k}>
                {k} = {String(v?.valor ?? "?")} {v?.unidad ?? ""}
              </Mono>
            ))
          )}
        </FieldBlock>
        <FieldBlock label="Entradas">
          {entradas.length === 0 ? (
            <Muted>Ninguna inferida</Muted>
          ) : (
            entradas.map((e, i) => (
              <Mono key={i}>
                {String((e as { nombre?: string }).nombre ?? "?")} :{" "}
                {String((e as { tipo?: string }).tipo ?? "?")}
              </Mono>
            ))
          )}
        </FieldBlock>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-4 py-3 flex flex-col gap-1" style={{ borderColor: "var(--surface-3)" }}>
      <Label>{label}</Label>
      <span
        style={{
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
          color: "var(--ink-primary)",
        }}
      >
        {value}
      </span>
    </div>
  );
}

function FieldBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3 flex flex-col gap-1.5" style={{ borderColor: "var(--surface-3)" }}>
      <Label>{label}</Label>
      <div className="flex flex-col gap-1">{children}</div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "12px",
        fontWeight: 600,
        color: "var(--ink-muted)",
        textTransform: "uppercase",
        letterSpacing: "0.04em",
      }}
    >
      {children}
    </span>
  );
}

function Mono({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--ink-primary)",
      }}
    >
      {children}
    </span>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "13px",
        color: "var(--ink-dim)",
      }}
    >
      {children}
    </span>
  );
}
