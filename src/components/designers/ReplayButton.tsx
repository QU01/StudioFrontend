"use client";

// ReplayButton (Fase 3, D-62/D-63) — prueba la REPRODUCIBILIDAD con un clic.
// Llama POST /design-runs/{id}/replay (03-05): recomputa el fingerprint sobre el
// bundle persistido y lo compara con el esperado. Renderiza:
//   match === true  → verde (--success): "Replay verde — fingerprint idéntico"
//   match === false → rojo  (--error):    "Replay rojo — fingerprint discrepa"
// Si `env_divergent`, muestra el aviso `env_warning` (lenguaje DeterminismBadge,
// D-63) SIN bloquear — la divergencia de entorno advierte, no impide el replay.
//
// Solo texto React escapado (T-02-34). Colores solo vía tokens de marca.

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { replayDesignRun, type ReplayResult } from "@/lib/designers";

interface ReplayButtonProps {
  runId: string;
}

type State =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "done"; result: ReplayResult }
  | { phase: "error"; message: string };

export function ReplayButton({ runId }: ReplayButtonProps) {
  const [state, setState] = useState<State>({ phase: "idle" });

  const onReplay = async () => {
    setState({ phase: "loading" });
    const outcome = await replayDesignRun(runId);
    if ("ok" in outcome) {
      setState({ phase: "done", result: outcome.data });
    } else {
      setState({ phase: "error", message: outcome.error });
    }
  };

  const loading = state.phase === "loading";

  return (
    <div className="inline-flex flex-col gap-2 items-start">
      <button
        type="button"
        onClick={onReplay}
        disabled={loading}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all"
        style={{
          background: "transparent",
          color: "var(--ink-primary)",
          border: "1px solid var(--surface-3)",
          opacity: loading ? 0.6 : 1,
          cursor: loading ? "default" : "pointer",
        }}
      >
        <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
        {loading ? "Reproduciendo…" : "Replay"}
      </button>

      {state.phase === "done" ? <ReplayResultView result={state.result} /> : null}

      {state.phase === "error" ? (
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--error)",
          }}
        >
          {state.message}
        </span>
      ) : null}
    </div>
  );
}

function ReplayResultView({ result }: { result: ReplayResult }) {
  const ok = result.match;
  const color = ok ? "var(--success)" : "var(--error)";
  const rgb = ok ? "34,197,94" : "239,68,68";
  const label = ok
    ? "Replay verde — fingerprint idéntico"
    : "Replay rojo — fingerprint discrepa";

  return (
    <div className="inline-flex flex-col gap-1.5 items-start">
      <span
        className="inline-flex items-center rounded-full whitespace-nowrap"
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color,
          background: `rgba(${rgb},0.12)`,
          border: `1px solid rgba(${rgb},0.35)`,
          padding: "3px 12px",
        }}
      >
        {label}
      </span>

      {/* Aviso de entorno divergente (D-63) — advierte, NO bloquea. */}
      {result.env_divergent ? (
        <span
          title={result.env_warning ?? undefined}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--warning)",
          }}
        >
          {result.env_warning ??
            "entorno divergente — bit-exactitud no garantizada"}
        </span>
      ) : null}
    </div>
  );
}
