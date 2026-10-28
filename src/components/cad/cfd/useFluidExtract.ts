"use client";

// useFluidExtract — estado de la pantalla 2 «Extraer volumen de fluido» (plan CFD nativo, fase 5).
//
// Pide la vista previa a `POST /api/meshing/extract-fluid` cada vez que cambia algo que altera la
// geometría (la pieza, las caras de tapa elegidas a mano, la dirección del flujo o una boca alabeada
// que pasa a pared); los demás cambios de papel son locales y viajan al confirmar. Si la pieza es un
// borrador del editor, exporta antes su STEP (como `MeshStudio` al mallar). El estado «cargando» se
// deriva de la clave pedida frente a la cargada: no hay `setState` síncrono dentro de los efectos.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { exportCadDraft, getCadRun } from "@/lib/cadGenerators";
import { extractFluid, needsRepreview, type FluidExtractResult, type MouthRole } from "@/lib/cfdExtract";
import type { FlowDirectionSpec } from "@/lib/meshing";

const POLL_MS = 1500;

export interface FluidExtractSource {
  /** STEP/BREP del workspace; si falta y hay `draftId`, se exporta el borrador. */
  path: string | null;
  draftId?: string;
}

export interface UseFluidExtract {
  loading: boolean;
  result: FluidExtractResult | null;
  error: string | null;
  roles: Record<string, MouthRole>;
  mouthFaces: number[];
  confirming: boolean;
  confirmError: string | null;
  setRole: (id: string, role: MouthRole) => void;
  setRoles: (roles: Record<string, MouthRole>) => void;
  addFaces: (faces: number[]) => void;
  removeFace: (face: number) => void;
  retry: () => void;
  confirm: (name?: string | null) => Promise<FluidExtractResult | null>;
}

async function exportDraftStep(draftId: string): Promise<{ path: string } | { error: string }> {
  // El backend exige siempre STEP y STL al exportar un borrador (D-160), como `MeshStudio` al mallar.
  const out = await exportCadDraft(draftId, { outputs: ["step", "stl"] });
  if (!("ok" in out)) {
    return { error: "unavailable" in out ? out.unavailable.reason : "errors" in out ? out.errors.map((e) => e.mensaje).join(" · ") : out.error };
  }
  let cad = await getCadRun(out.invocation_id);
  while (cad && cad.status === "running") {
    await new Promise((r) => setTimeout(r, POLL_MS));
    cad = await getCadRun(out.invocation_id);
  }
  const step = cad?.artifacts?.find((a) => a.kind === "step");
  if (!cad || cad.status !== "ok" || !step) return { error: cad?.error?.message ?? cad?.status ?? "—" };
  return { path: step.path };
}

export function useFluidExtract({
  active,
  source,
  flowDirection,
}: {
  active: boolean;
  source: FluidExtractSource;
  flowDirection: FlowDirectionSpec;
}): UseFluidExtract {
  const [roles, setRolesState] = useState<Record<string, MouthRole>>({});
  const [mouthFaces, setMouthFaces] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; result: FluidExtractResult | null; error: string | null } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const exported = useRef<{ draftId: string; path: string } | null>(null);

  const result = loaded?.result ?? null;
  // Sólo el papel de una boca alabeada cambia la geometría (como pared se cierra con relleno). Se mira
  // `planar` y no el estado: tras cerrarla deja de estar en error, y la clave no debe volver a cambiar.
  const geometryRoles = useMemo(() => {
    const out: Record<string, MouthRole> = {};
    for (const m of result?.mouths ?? []) if (!m.planar && roles[m.id]) out[m.id] = roles[m.id];
    return out;
  }, [result, roles]);
  const sourceKey = source.path ?? (source.draftId ? `draft:${source.draftId}` : "");
  const key = JSON.stringify([sourceKey, mouthFaces, flowDirection, geometryRoles, attempt]);
  const loading = active && sourceKey !== "" && loaded?.key !== key;

  useEffect(() => {
    if (!active || !sourceKey) return;
    let cancelled = false;
    void (async () => {
      let path = source.path;
      if (!path && source.draftId) {
        if (exported.current?.draftId === source.draftId) path = exported.current.path;
        else {
          const out = await exportDraftStep(source.draftId);
          if (cancelled) return;
          if ("error" in out) {
            setLoaded({ key, result: null, error: out.error });
            return;
          }
          exported.current = { draftId: source.draftId, path: out.path };
          path = out.path;
        }
      }
      const res = await extractFluid({
        action: "preview",
        geometry: { path: path as string },
        flow_direction: flowDirection,
        mouth_faces: mouthFaces,
        roles: { ...roles },
      });
      if (cancelled) return;
      setLoaded("error" in res ? { key, result: null, error: res.error } : { key, result: res, error: null });
    })();
    return () => {
      cancelled = true;
    };
    // `roles` va en la clave sólo a través de `geometryRoles`: un cambio de entrada/salida no repite la vista previa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);

  const setRole = useCallback((id: string, role: MouthRole) => setRolesState((r) => ({ ...r, [id]: role })), []);
  const addFaces = useCallback((faces: number[]) => setMouthFaces((f) => [...f, ...faces.filter((x) => !f.includes(x))]), []);
  const removeFace = useCallback((face: number) => setMouthFaces((f) => f.filter((x) => x !== face)), []);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const confirm = useCallback(
    async (name?: string | null) => {
      const path = source.path ?? exported.current?.path ?? null;
      if (!result || !path || needsRepreview(result.mouths, roles)) return null;
      setConfirming(true);
      setConfirmError(null);
      const res = await extractFluid({ action: "confirm", geometry: { path }, flow_direction: flowDirection, mouth_faces: mouthFaces, roles, name });
      setConfirming(false);
      if ("error" in res) {
        setConfirmError(res.error);
        return null;
      }
      return res;
    },
    [result, roles, source.path, flowDirection, mouthFaces],
  );

  return {
    loading,
    result,
    error: loaded?.key === key ? loaded.error : null,
    roles,
    mouthFaces,
    confirming,
    confirmError,
    setRole,
    setRoles: setRolesState,
    addFaces,
    removeFace,
    retry,
    confirm,
  };
}
