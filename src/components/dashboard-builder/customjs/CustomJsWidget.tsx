"use client";

// Host React del widget CustomJS (260913-dqw, DW-1/DW-2).
//
// Monta el runtime una vez por versión del código; los cambios de parámetros/datos van por
// `update()` sin re-montar (la escena Three.js sobrevive). Si el código no expone `update`,
// se re-monta. Errores y logs viven en un store externo (useSyncExternalStore): el runtime
// es un sistema externo y los efectos sólo lo sincronizan. Un widget roto nunca tumba el
// builder: su error se pinta en un pie dentro de la propia celda.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, RotateCcw, Terminal } from "lucide-react";
import { mountCustomWidget, type MountedWidget } from "./runtime";
import { paramValuesWithDefaults, type CustomJsWidgetConfig } from "../types";

interface Props {
  config: CustomJsWidgetConfig;
  /** Valor del binding (`api.data`). */
  data: unknown;
}

interface Status {
  error: string | null;
  logs: string[];
}

const EMPTY: Status = { error: null, logs: [] };

/** Estado del runtime (errores/consola) fuera de React: se resetea al re-montar. */
function createStatusStore() {
  let state: Status = EMPTY;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    get: () => state,
    reset() {
      state = EMPTY;
      emit();
    },
    log(line: string) {
      state = { ...state, logs: [...state.logs.slice(-49), line] };
      emit();
    },
    fail(message: string) {
      state = { ...state, error: message };
      emit();
    },
  };
}

export function CustomJsWidget({ config, data }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef<MountedWidget | null>(null);
  const [store] = useState(createStatusStore);
  const status = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [showLogs, setShowLogs] = useState(false);
  const [generation, setGeneration] = useState(0);

  const values = useMemo(
    () => paramValuesWithDefaults(config.params, config.values),
    [config.params, config.values],
  );

  // Snapshot de lo último que el runtime recibió (mount o update) para no repetir.
  const applied = useRef<{ values: Record<string, unknown>; data: unknown } | null>(null);
  // `latest` se actualiza en un efecto declarado ANTES del de montaje: en el commit en que
  // cambia el código, el montaje lee los params/datos vigentes sin tocar refs en render.
  const latest = useRef({ values, data });
  useEffect(() => {
    latest.current = { values, data };
  }, [values, data]);

  const code = config.code;
  const mountNow = useCallback(
    (host: HTMLElement, params: Record<string, unknown>, bound: unknown) => {
      mountedRef.current?.dispose();
      store.reset();
      applied.current = { values: params, data: bound };
      mountedRef.current = mountCustomWidget({
        host,
        code,
        params,
        data: bound,
        onLog: store.log,
        onError: (err) => store.fail(err.message || String(err)),
      });
    },
    [code, store],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    mountNow(host, latest.current.values, latest.current.data);
    return () => {
      mountedRef.current?.dispose();
      mountedRef.current = null;
    };
  }, [mountNow, generation]);

  useEffect(() => {
    const prev = applied.current;
    if (prev && prev.values === values && prev.data === data) return;
    applied.current = { values, data };
    const mounted = mountedRef.current;
    const host = hostRef.current;
    if (!mounted || !host) return;
    if (!mounted.update({ params: values, data })) {
      mountNow(host, values, data); // sin `update`: re-montar con los nuevos valores
    }
  }, [values, data, mountNow]);

  const { error, logs } = status;

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="absolute inset-0" />

      {logs.length > 0 && !error && (
        <button
          onClick={() => setShowLogs((v) => !v)}
          title="Consola del widget"
          className="absolute top-1.5 right-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono"
          style={{
            background: "color-mix(in srgb, var(--surface-0) 70%, transparent)",
            color: "var(--ink-dim)",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <Terminal size={10} />
          {logs.length}
        </button>
      )}

      {showLogs && logs.length > 0 && !error && (
        <pre
          className="absolute bottom-0 left-0 right-0 m-0 px-2 py-1 text-[10px] font-mono overflow-auto max-h-[40%]"
          style={{
            background: "color-mix(in srgb, var(--surface-0) 85%, transparent)",
            color: "var(--ink-muted)",
            borderTop: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          {logs.slice(-8).join("\n")}
        </pre>
      )}

      {error && (
        <div
          className="absolute bottom-0 left-0 right-0 flex items-start gap-2 px-2 py-1.5 text-[11px] font-mono"
          style={{
            background: "color-mix(in srgb, var(--error) 18%, var(--surface-2))",
            color: "var(--error)",
            borderTop: "1px solid color-mix(in srgb, var(--error) 40%, transparent)",
          }}
        >
          <AlertTriangle size={12} className="shrink-0 mt-0.5" />
          <span className="flex-1 break-words">{error}</span>
          <button
            onClick={() => setGeneration((g) => g + 1)}
            title="Reiniciar widget"
            className="shrink-0 hover:opacity-80"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
