"use client";

import { useCallback, useLayoutEffect, useReducer, useRef } from "react";
import type { SliceResult, StreamlinesResult } from "@/lib/cfdNative";

type Layer = "slice" | "streamlines";
interface Entry { sequence: number; busy: boolean; error: string | null; data: SliceResult | StreamlinesResult | null }
interface State { key: string; slice: Entry; streamlines: Entry }
type Action = { type: "reset"; key: string } | { type: "start" | "done" | "error" | "cancel"; key: string; layer: Layer; sequence: number; data?: Entry["data"]; error?: string };
const empty = (): Entry => ({ sequence: 0, busy: false, error: null, data: null });
const initial = (key: string): State => ({ key, slice: empty(), streamlines: empty() });

export function datasetReducer(state: State, action: Action): State {
  if (action.type === "reset") return initial(action.key);
  if (action.key !== state.key || action.sequence < state[action.layer].sequence) return state;
  return { ...state, [action.layer]: { sequence: action.sequence, busy: action.type === "start",
    error: action.error ?? null, data: action.type === "done" ? action.data ?? null : action.type === "cancel" ? state[action.layer].data : null } };
}

/** Aborting HTTP only cancels the browser request; server computation may continue. */
export function useCfdDataset(key: string) {
  const [state, dispatch] = useReducer(datasetReducer, key, initial);
  const current = useRef(key);
  const sequence = useRef({ slice: 0, streamlines: 0 });
  const controllers = useRef<Partial<Record<Layer, AbortController>>>({});
  if (state.key !== key) dispatch({ type: "reset", key });
  useLayoutEffect(() => {
    current.current = key;
    const active = controllers.current;
    return () => { Object.values(active).forEach((c) => c.abort()); };
  }, [key]);
  const request = useCallback(async (layer: Layer, compute: (signal: AbortSignal) => Promise<Entry["data"]>) => {
    controllers.current[layer]?.abort();
    const controller = new AbortController();
    controllers.current[layer] = controller;
    const mine = ++sequence.current[layer];
    const valid = () => current.current === key && mine === sequence.current[layer] && !controller.signal.aborted;
    dispatch({ type: "start", key, layer, sequence: mine });
    try {
      const data = await compute(controller.signal);
      if (!valid()) return false;
      dispatch({ type: "done", key, layer, sequence: mine, data });
      return true;
    } catch (error) {
      if (valid()) dispatch({ type: "error", key, layer, sequence: mine, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }, [key]);
  const invalidate = useCallback((layer: Layer) => {
    controllers.current[layer]?.abort();
    dispatch({ type: "cancel", key, layer, sequence: ++sequence.current[layer] });
  }, [key]);
  return { state: state.key === key ? state : initial(key), request, invalidate };
}
