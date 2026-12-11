"use client";

// useMeasure (CV-5) — Inspeccionar › Medir. Con la herramienta activa, cada cara (filtro Caras) o
// arista/vértice (filtros Aristas/Vértices) que se elige en la malla principal se traduce en el
// backend (`/select/translate`, que devuelve la HUELLA exacta de la entidad) y entra a una lista de
// dos como mucho; `lib/cadMeasure` calcula las medidas. No toca el documento: es inspección.
// La selección se lee de la carcasa (cara) y de `useCadRefs` (arista/vértice): no cambia el
// encaminamiento del picking del visor.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { translateSelection, type CadSourceSpec, type OpTree } from "@/lib/cadGenerators";
import { withRequiredVersion, type CadDocument } from "@/lib/cadDocument";
import { formatMeasure, measure, type MeasureFp, type MeasureRow } from "@/lib/cadMeasure";
import type { Translate } from "@/lib/i18n";

const PLACEHOLDER = "# recompilado por el backend";

export interface MeasurePick {
  kind: "face" | "edge" | "vertex";
  index: number;
}

interface Item {
  key: string;
  kind: MeasurePick["kind"];
  fp: MeasureFp;
}

export interface UseMeasureOptions {
  t: Translate;
  draftId: string;
  sessionId: string;
  docRef: { current: CadDocument };
  paramValues: (d: CadDocument) => Record<string, number>;
  /** Árbol y nonce de la malla principal (la selección se hizo sobre ella). */
  tree: OpTree | null;
  nonce: string | null;
  pick: MeasurePick | null;
}

/** Último paso habilitado del cuerpo resultado: el estado que malla la vista previa principal. */
function lastStepOf(tree: OpTree): string | null {
  const body = tree.bodies.find((b) => b.name === tree.result_body) ?? tree.bodies[tree.bodies.length - 1];
  return [...(body?.steps ?? [])].reverse().find((s) => s.enabled !== false)?.step_id ?? null;
}

export function useMeasure(o: UseMeasureOptions) {
  const { t, draftId, sessionId, docRef, paramValues, tree, nonce, pick } = o;
  const [active, setActive] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const seen = useRef<string | null>(null);

  const key = pick && nonce ? `${nonce}:${pick.kind}:${pick.index}` : null;
  useEffect(() => {
    if (!active || !key || !pick || !tree || key === seen.current) return;
    // `seen` se marca al llegar la respuesta (no antes): si una dependencia cambia de identidad y
    // la limpieza aborta la petición, la siguiente ejecución la repite en vez de perderla.
    const step = lastStepOf(tree);
    if (!step) return;
    const ctrl = new AbortController();
    const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(tree), script: PLACEHOLDER };
    void translateSelection({
      draft_id: draftId, session_id: sessionId, source, params: paramValues(docRef.current), step_id: step,
      kind: pick.kind, index: pick.index, ...(pick.kind === "face" ? { face_index: pick.index } : {}), nonce: nonce ?? undefined,
    }, ctrl.signal).then((out) => {
      if ("aborted" in out || ctrl.signal.aborted) return;
      seen.current = key;
      if ("ok" in out && out.value.fp) {
        const fp = out.value.fp as MeasureFp;
        setNotice(null);
        setItems((cur) => (cur.some((i) => i.key === key) ? cur : [...cur, { key, kind: pick.kind, fp }].slice(-2)));
        return;
      }
      const reason = "ok" in out ? (out.value.ref_reason ?? out.value.reason ?? "?") : "unavailable" in out ? out.unavailable.reason
        : "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
      setNotice(t("cad.measure.failed", { reason }));
    });
    return () => ctrl.abort();
  }, [active, key, pick, tree, nonce, draftId, sessionId, paramValues, docRef, t]);

  const toggle = useCallback(() => {
    seen.current = null;
    setItems([]);
    setNotice(null);
    setActive((a) => !a);
  }, []);
  const clear = useCallback(() => {
    seen.current = null;
    setItems([]);
    setNotice(null);
  }, []);

  const results: MeasureRow[] = useMemo(() => measure(items.map((i) => i.fp)), [items]);
  /** Filas del panel «Selección» de la carcasa mientras se mide (etiqueta, valor). */
  const rows = useMemo((): Array<[string, string]> => {
    const out: Array<[string, string]> = [[t("cad.measure.count", { n: items.length }), items.length ? "" : t("cad.measure.hint")]];
    items.forEach((it, i) => out.push([t("cad.measure.item", { n: i + 1 }), `${t(`cad.measure.entity.${it.kind}`)} · ${it.fp.geom}`]));
    for (const r of results) {
      out.push([t(`cad.measure.kinds.${r.kind}`), formatMeasure(r) + (r.exact ? "" : ` (${t("cad.measure.approx")})`)]);
    }
    return out;
  }, [items, results, t]);

  return { active, toggle, clear, rows, notice, count: items.length };
}
