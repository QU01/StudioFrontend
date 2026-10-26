"use client";

// useCfdPostItems — resultados de posproceso por elemento (cada corte con nombre, las líneas y la
// previsualización de semillas), aislados por dataset (plan CFD nativo 11.9 → 13.3, 13.7).
//
// - Cambia el dataset (otra corrida u otra revisión de la superficie): todo se descarta y las
//   peticiones en curso se abortan; una respuesta tardía nunca se mezcla con el dataset nuevo.
// - En cada elemento sólo cuenta la última petición: una anterior que responda tarde se ignora.
// - Lo que está a la vista conserva la clave con que se pidió (`applied`): si la clave vigente es otra,
//   el elemento está «pendiente de actualizar» y sigue mostrando su procedencia.
// Abortar cancela también el trabajo en el servidor (`runPostJob` hace DELETE).

import { useCallback, useLayoutEffect, useReducer, useRef } from "react";

/** `applied`: clave con que se calculó lo que está a la vista; `tried`: la de la última petición. */
export interface PostEntry<T> { sequence: number; busy: boolean; error: string | null; data: T | null; applied: string | null; tried: string | null; at: number | null }
interface State<T> { key: string; items: Record<string, PostEntry<T>> }
type Action<T> =
  | { type: "reset"; key: string }
  | { type: "drop"; key: string; item: string }
  | { type: "start" | "done" | "error" | "cancel"; key: string; item: string; sequence: number; data?: T; error?: string; applied?: string };

const empty = <T,>(): PostEntry<T> => ({ sequence: 0, busy: false, error: null, data: null, applied: null, tried: null, at: null });

export function postItemsReducer<T>(state: State<T>, action: Action<T>): State<T> {
  if (action.type === "reset") return { key: action.key, items: {} };
  if (action.key !== state.key) return state;
  if (action.type === "drop") {
    const items = { ...state.items };
    delete items[action.item];
    return { ...state, items };
  }
  const prev = state.items[action.item] ?? empty<T>();
  if (action.sequence < prev.sequence) return state;
  const next: PostEntry<T> =
    action.type === "start"
      ? { ...prev, sequence: action.sequence, busy: true, error: null, tried: action.applied ?? null }
      : action.type === "done"
        ? { sequence: action.sequence, busy: false, error: null, data: action.data ?? null, applied: action.applied ?? null, tried: action.applied ?? null, at: Date.now() }
        : action.type === "error"
          ? { ...prev, sequence: action.sequence, busy: false, error: action.error ?? null }
          : { ...prev, sequence: action.sequence, busy: false };
  return { ...state, items: { ...state.items, [action.item]: next } };
}

export function useCfdPostItems<T>(key: string) {
  const [state, dispatch] = useReducer(postItemsReducer<T>, { key, items: {} });
  const current = useRef(key);
  const sequence = useRef<Record<string, number>>({});
  const controllers = useRef<Record<string, AbortController>>({});
  if (state.key !== key) dispatch({ type: "reset", key });
  useLayoutEffect(() => {
    current.current = key;
    const active = controllers.current;
    return () => {
      Object.values(active).forEach((c) => c.abort());
      controllers.current = {};
    };
  }, [key]);

  const request = useCallback(async (item: string, applied: string, compute: (signal: AbortSignal) => Promise<T>) => {
    controllers.current[item]?.abort();
    const controller = new AbortController();
    controllers.current[item] = controller;
    const mine = (sequence.current[item] = (sequence.current[item] ?? 0) + 1);
    const valid = () => current.current === key && mine === sequence.current[item] && !controller.signal.aborted;
    dispatch({ type: "start", key, item, sequence: mine, applied });
    try {
      const data = await compute(controller.signal);
      if (!valid()) return false;
      dispatch({ type: "done", key, item, sequence: mine, data, applied });
      return true;
    } catch (error) {
      if (valid()) dispatch({ type: "error", key, item, sequence: mine, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }, [key]);

  /** Aborta la petición en curso del elemento; lo ya calculado se queda. */
  const cancel = useCallback((item: string) => {
    controllers.current[item]?.abort();
    dispatch({ type: "cancel", key, item, sequence: (sequence.current[item] = (sequence.current[item] ?? 0) + 1) });
  }, [key]);

  /** Olvida el elemento (corte borrado). */
  const drop = useCallback((item: string) => {
    controllers.current[item]?.abort();
    sequence.current[item] = (sequence.current[item] ?? 0) + 1;
    dispatch({ type: "drop", key, item });
  }, [key]);

  return { items: state.key === key ? state.items : {}, request, cancel, drop };
}
