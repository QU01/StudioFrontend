"use client";

// useRefPicking (CV-3) — campos de selección conectados al visor.
//
// Se pulsa un campo (slot) del panel ⇒ el visor muestra el estado ANTERIOR al paso (`of_step:
// previous`, vista previa con `preview_until` = paso anterior) y deja elegir lo que acepta el slot.
// Cada clic se traduce en el backend a una referencia (regla fija del ADR §5: selector textual
// único o huella medida en ese estado) y entra al paso por `edit` (ciclo Aceptar/Cancelar de la
// herramienta). El índice de la entidad sólo viaja a `translate`; nunca entra al árbol (T-09-15).
// El slot `solid_ref` (sólido objetivo detrás de un script) se rellena con la huella del sólido del
// inventario del mismo preview (contrato CV-2 §6.6), sin ir al backend.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  draftPreviewUrl,
  previewCadDraft,
  translateSelection,
  type CadSourceSpec,
  type OpTree,
} from "@/lib/cadGenerators";
import type { CadSolidInfo } from "@/lib/cadMaterials";
import { findStep, updateStep, type CadDocument, withRequiredVersion } from "@/lib/cadDocument";
import type { Candidate, PickKind } from "@/lib/cadPick";
import { addRef, refsAt, refsPatch, slotAccepts, slotKinds, solidRefFrom, treeBefore, type SlotLike } from "@/lib/cadRefs";
import type { Translate } from "@/lib/i18n";

/** El script que manda el cliente se ignora (el backend recompila el árbol, D-146). */
const PLACEHOLDER = "# recompilado por el backend";

export interface ActiveSlot {
  stepId: string;
  field: string;
  slot: SlotLike;
  /** «Volver a elegir»: el siguiente clic sustituye la referencia en esta posición. */
  replaceIndex: number | null;
}

export interface PickPreview {
  key: string;
  tree: OpTree;
  prevStepId: string;
  nonce: string | null;
  url: string | null;
  meshIndexUrl: string | null;
  edgesUrl: string | null;
  solids: CadSolidInfo[];
  bbox: { min: number[]; max: number[] } | null;
  loading: boolean;
}

export interface UseRefPickingOptions {
  t: Translate;
  draftId: string;
  sessionId: string;
  docRef: { current: CadDocument };
  edit: (key: string | null, fn: (d: CadDocument) => CadDocument) => boolean;
  paramValues: (d: CadDocument) => Record<string, number>;
}

export const SOLID_SLOT: SlotLike = { field: "solid_ref", accepts: ["body"], min: 0, max: 1 };

export function useRefPicking(o: UseRefPickingOptions) {
  const { t, draftId, sessionId, docRef, edit, paramValues } = o;
  const [active, setActive] = useState<ActiveSlot | null>(null);
  const [preview, setPreview] = useState<PickPreview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const activeRef = useRef(active);
  const previewRef = useRef(preview);
  useEffect(() => {
    activeRef.current = active;
    previewRef.current = preview;
  }, [active, preview]);

  const deactivate = useCallback(() => {
    ctrl.current?.abort();
    setActive(null);
    setPreview(null);
    setBusy(false);
  }, []);

  const activate = useCallback(
    (stepId: string, field: string, slot: SlotLike, replaceIndex: number | null = null) => {
      const cur = activeRef.current;
      if (cur && cur.stepId === stepId && cur.field === field && cur.replaceIndex === replaceIndex) {
        deactivate();
        return;
      }
      const d = docRef.current;
      const src = treeBefore(d.tree, stepId);
      if (!src) {
        setNotice(t("cad.refs.noPrevious"));
        return;
      }
      setNotice(null);
      setActive({ stepId, field, slot, replaceIndex });
      const key = `${stepId}:${JSON.stringify(src.tree)}`;
      const prev = previewRef.current;
      if (prev && prev.key === key && !prev.loading) return; // mismo estado: se reutiliza la malla
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      setPreview({ key, tree: src.tree, prevStepId: src.prevStepId, nonce: null, url: null, meshIndexUrl: null, edgesUrl: null, solids: [], bbox: null, loading: true });
      const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(src.tree), script: PLACEHOLDER };
      void previewCadDraft({ draft_id: draftId, session_id: sessionId, source, params: paramValues(d), preview_until: src.prevStepId }, c.signal).then((out) => {
        if (c.signal.aborted || "aborted" in out) return;
        if ("ok" in out && out.value.status !== "error" && out.value.stl_name) {
          const v = out.value;
          setPreview((p) => (p && p.key === key ? {
            ...p,
            nonce: v.nonce,
            url: draftPreviewUrl(draftId, v.nonce, v.stl_name as string),
            meshIndexUrl: v.mesh_index_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_index_name) : null,
            edgesUrl: v.mesh_edges_name ? draftPreviewUrl(draftId, v.nonce, v.mesh_edges_name) : null,
            solids: v.solids ?? [],
            bbox: v.summary?.bbox ?? null,
            loading: false,
          } : p));
          return;
        }
        const message = "ok" in out ? (out.value.error && typeof out.value.error === "object" ? String(out.value.error.message ?? "") : "") || t("cad.editor.unknownError")
          : "unavailable" in out ? out.unavailable.reason : "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error;
        setNotice(message);
        setActive(null);
        setPreview(null);
      });
    },
    [deactivate, docRef, t, draftId, sessionId, paramValues],
  );

  const applyRef = useCallback(
    (a: ActiveSlot, value: unknown) => {
      edit(`${a.stepId}:${a.field}`, (d) => {
        const step = findStep(d.tree, a.stepId)?.step;
        if (!step) return d;
        if (a.field === "solid_ref") return updateStep(d, a.stepId, { solid_ref: value });
        const next = addRef(refsAt(step, a.field), value as never, a.slot.max ?? 1, a.replaceIndex);
        return updateStep(d, a.stepId, refsPatch(a.field, next));
      });
    },
    [edit],
  );

  /** Clic en el visor con el slot activo (candidato de `viewer/useEntityPicking`). */
  const onPick = useCallback(
    (c: Candidate) => {
      const a = activeRef.current;
      const p = previewRef.current;
      if (!a || !p || p.loading || !p.url) return;
      if (a.field === "solid_ref") {
        const solid = c.kind === "body" ? c.index : (c.solid ?? null);
        const row = solid !== null ? p.solids.find((s) => s.index === solid) ?? p.solids[solid] : null;
        const ref = row ? solidRefFrom(row, p.bbox, p.solids.length) : null;
        if (!ref) {
          setNotice(t("cad.refs.noSolid"));
          return;
        }
        applyRef(a, ref);
        deactivate();
        return;
      }
      if (c.kind === "body" || !slotAccepts(a.slot, c.kind, c.geom ?? null)) {
        setNotice(t("cad.refs.wrongKind"));
        return;
      }
      ctrl.current?.abort();
      const cc = new AbortController();
      ctrl.current = cc;
      setBusy(true);
      setNotice(null);
      const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(p.tree), script: PLACEHOLDER };
      void translateSelection({
        draft_id: draftId, session_id: sessionId, source, params: paramValues(docRef.current), step_id: p.prevStepId,
        kind: c.kind, index: c.index, ...(c.kind === "face" ? { face_index: c.index } : {}), nonce: p.nonce ?? undefined,
      }, cc.signal).then((out) => {
        if (cc.signal.aborted || "aborted" in out) return;
        setBusy(false);
        if ("ok" in out && out.value.ref) {
          applyRef(a, out.value.ref);
          if ((a.slot.max ?? 1) <= 1 || a.replaceIndex !== null) deactivate();
          return;
        }
        setNotice("ok" in out ? t("cad.refs.noRef", { reason: out.value.ref_reason ?? out.value.reason ?? "?" })
          : "unavailable" in out ? out.unavailable.reason : "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error);
      });
    },
    [applyRef, deactivate, t, draftId, sessionId, paramValues, docRef],
  );

  /**
   * Rellena un campo con una cara elegida en la malla de la vista previa principal (sin abrir el
   * slot): «Nuevo boceto» sobre la cara seleccionada. `stateStepId` = paso cuyo estado mallaba esa
   * vista previa; sólo vale si el paso nuevo va justo detrás de él. Devuelve false si no aplica.
   */
  const fillFromFace = useCallback(
    (stepId: string, field: string, tree: OpTree, stateStepId: string, faceIndex: number, nonce: string | null,
     kind: "face" | "edge" | "vertex" = "face", slotDef?: SlotLike) => {
      const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(tree), script: PLACEHOLDER };
      const slot: SlotLike = slotDef ?? { field, accepts: ["face"], geom: ["PLANE"], max: 1 };
      setBusy(true);
      void translateSelection({ draft_id: draftId, session_id: sessionId, source, params: paramValues(docRef.current),
        step_id: stateStepId, kind, index: faceIndex, ...(kind === "face" ? { face_index: faceIndex } : {}), nonce: nonce ?? undefined }).then((out) => {
        setBusy(false);
        if ("ok" in out && out.value.ref) applyRef({ stepId, field, slot, replaceIndex: null }, out.value.ref);
        else activate(stepId, field, slot);
      });
    },
    [draftId, sessionId, paramValues, docRef, applyRef, activate],
  );

  const kinds: PickKind[] = active ? slotKinds(active.slot) : [];
  const ready = active !== null && preview !== null && !preview.loading && preview.url !== null;
  return { active, preview, ready, kinds, busy, notice, setNotice, activate, deactivate, onPick, fillFromFace };
}
