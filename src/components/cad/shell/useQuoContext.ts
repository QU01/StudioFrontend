"use client";

// useQuoContext (CV-6, criterio 2) — selección y vista del visor para el mensaje a QUO.
//
// La selección del visor es un índice de cara/arista/vértice de la malla vigente: NUNCA viaja así.
// Se traduce en el backend (`/select/translate`, el mismo camino que Medir y los campos de
// referencia) a una referencia tipada (selector textual único o huella) del estado que malla la
// vista previa. La vista son la posición, la dirección y el «arriba» de la cámara. No hay captura
// de imagen: ninguna imagen del visor viaja hoy por el flujo de mensajes del agente.

import { useCallback, type MutableRefObject } from "react";
import * as THREE from "three";
import { translateSelection, type CadSourceSpec, type OpTree } from "@/lib/cadGenerators";
import { withRequiredVersion, type CadDocument } from "@/lib/cadDocument";
import { cadContext, cameraView, selectionRef, type CadContextPayload, type CadSelectionItem } from "@/lib/cadQuo";
import type { Translate } from "@/lib/i18n";
import type { CadViewerApi } from "../CadViewer";
import type { MeasurePick } from "./useMeasure";

const PLACEHOLDER = "# recompilado por el backend";

export interface UseQuoContextOptions {
  t: Translate;
  draftId: string;
  sessionId: string;
  rev: number;
  docRef: { current: CadDocument };
  paramValues: (d: CadDocument) => Record<string, number>;
  /** Árbol y nonce de la malla principal (la selección se hizo sobre ella). */
  tree: OpTree | null;
  nonce: string | null;
  pick: MeasurePick | null;
  viewerApi: MutableRefObject<CadViewerApi | null>;
}

export interface QuoContextResult {
  payload: CadContextPayload | null;
  /** La selección no se pudo traducir (se envía sin ella y se dice). */
  selectionFailed: boolean;
}

function lastStepOf(tree: OpTree): string | null {
  const body = tree.bodies.find((b) => b.name === tree.result_body) ?? tree.bodies[tree.bodies.length - 1];
  return [...(body?.steps ?? [])].reverse().find((s) => s.enabled !== false)?.step_id ?? null;
}

export function useQuoContext(o: UseQuoContextOptions) {
  const { t, draftId, sessionId, rev, docRef, paramValues, tree, nonce, pick, viewerApi } = o;
  const hasSelection = pick !== null && tree !== null && nonce !== null;

  const collect = useCallback(
    async (withSelection: boolean, withView: boolean): Promise<QuoContextResult> => {
      let selection: CadSelectionItem[] | null = null;
      let selectionFailed = false;
      if (withSelection && pick && tree && nonce) {
        const step = lastStepOf(tree);
        const source: CadSourceSpec = { kind: "optree", optree: withRequiredVersion(tree), script: PLACEHOLDER };
        const out = step
          ? await translateSelection({
              draft_id: draftId, session_id: sessionId, source, params: paramValues(docRef.current), step_id: step,
              kind: pick.kind, index: pick.index, ...(pick.kind === "face" ? { face_index: pick.index } : {}), nonce,
            })
          : null;
        const value = out && "ok" in out ? out.value : null;
        const ref = selectionRef(value?.ref ?? (value?.fp ? { fp: value.fp } : null));
        if (step && ref) {
          const geom = value?.fp && typeof value.fp === "object" ? String((value.fp as { geom?: unknown }).geom ?? "") : "";
          selection = [{ step_id: step, kind: pick.kind, ref, label: [t(`cad.measure.entity.${pick.kind}`), geom].filter(Boolean).join(" · ") }];
        } else {
          selectionFailed = true;
        }
      }
      let view = null;
      if (withView) {
        const cam = viewerApi.current?.internals()?.camera;
        if (cam) {
          const dir = cam.getWorldDirection(new THREE.Vector3());
          view = cameraView(cam.position.toArray(), dir.toArray(), cam.up.toArray(), (cam as THREE.OrthographicCamera).isOrthographicCamera === true);
        }
      }
      return { payload: cadContext(draftId, rev, selection, view), selectionFailed };
    },
    [pick, tree, nonce, draftId, sessionId, rev, paramValues, docRef, viewerApi, t],
  );

  return { hasSelection, collect };
}
