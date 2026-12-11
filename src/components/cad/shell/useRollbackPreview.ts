"use client";

// useRollbackPreview (CV-1; CV-0-MEDIDAS §3) — vista previa del diseño en el marcador de
// retroceso: regenera el árbol TRUNCADO (pasos por debajo del marcador deshabilitados) por el
// mismo camino que el picking (`previewCadDraft` con un nonce propio del worker). Es estado de
// vista: nada se guarda y la regeneración normal del árbol entero sigue su curso por debajo.
// Sin `setState` síncrono en efectos: el efecto programa un temporizador y el estado se escribe
// desde los callbacks; el resultado sólo vale si su clave coincide con el árbol pedido ahora.

import { useEffect, useRef, useState } from "react";
import { withRequiredVersion } from "@/lib/cadDocument";
import { draftPreviewUrl, previewCadDraft, type CadSourceSpec, type CadWorkplane, type OpTree } from "@/lib/cadGenerators";

const DEBOUNCE_MS = 250;
const PLACEHOLDER = "# derived from the tree — recompiled by the backend";

export interface RollbackPreview {
  url: string | null;
  meshIndexUrl: string | null;
  workplanes: CadWorkplane[];
  loading: boolean;
  error: string | null;
}

interface Stored extends RollbackPreview {
  key: string;
}

export function useRollbackPreview(opts: {
  draftId: string;
  sessionId: string;
  tree: OpTree | null;
  params: Record<string, number>;
  enabled: boolean;
  /** CV-2: marca de un paso de script (`<step_id>:<marca>`): el worker para y malla ese estado. */
  until?: string | null;
}): RollbackPreview | null {
  const { draftId, sessionId, tree, params, enabled } = opts;
  const until = opts.until ?? null;
  const key = enabled && tree ? JSON.stringify([tree, params, until]) : null;
  const [stored, setStored] = useState<Stored | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const latest = useRef({ tree, params, until });
  useEffect(() => {
    latest.current = { tree, params, until };
  }, [tree, params, until]);

  useEffect(() => {
    if (!key) {
      ctrl.current?.abort();
      return;
    }
    const timer = setTimeout(() => {
      const { tree: t, params: p, until: u } = latest.current;
      if (!t) return;
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      setStored({ key, url: null, meshIndexUrl: null, workplanes: [], loading: true, error: null });
      const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(t), script: PLACEHOLDER };
      const body = { draft_id: draftId, session_id: sessionId, source, params: p, ...(u ? { preview_until: u } : {}) };
      void previewCadDraft(body, c.signal).then((out) => {
        if (c.signal.aborted || "aborted" in out) return;
        if ("ok" in out && out.value.status !== "error" && out.value.until?.status !== "not_reached") {
          const v = out.value;
          setStored({
            key,
            url: v.stl_name ? draftPreviewUrl(draftId, v.nonce, v.stl_name) : null,
            meshIndexUrl: v.mesh_index_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_index_name) : null,
            workplanes: v.workplanes ?? [],
            loading: false,
            error: null,
          });
          return;
        }
        // Marca no alcanzada (p. ej. dentro de una rama que no se ejecutó): el estado no existe.
        const message =
          "ok" in out && out.value.until?.status === "not_reached"
            ? `${out.value.until.step_id}: not reached`
            : "ok" in out
            ? String((out.value.error as { message?: unknown } | null | undefined)?.message ?? out.value.status)
            : "unavailable" in out
              ? out.unavailable.reason
              : "errors" in out
                ? out.errors.map((e) => e.mensaje).join(" · ")
                : out.error;
        setStored({ key, url: null, meshIndexUrl: null, workplanes: [], loading: false, error: message });
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [key, draftId, sessionId]);

  useEffect(() => () => ctrl.current?.abort(), []);

  if (!key) return null;
  if (stored && stored.key === key) return stored;
  return { url: null, meshIndexUrl: null, workplanes: [], loading: true, error: null };
}
