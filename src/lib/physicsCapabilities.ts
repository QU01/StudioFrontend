// Cliente de capacidades de backends físico-ML (PHY-13, NFR-6).
//
// Espeja el patrón token-gate + fetchWithAuth de `lib/domainModels.ts`:
//   - sin token → reporte por defecto (solo Core disponible), nunca lanza.
//   - un fallo de red degrada elegantemente al mismo reporte por defecto.
//
// La ÚNICA verdad de la disponibilidad es el backend (GET
// /api/system/physics-capabilities → probe_capabilities). El frontend NUNCA
// asume que physicsnemo está: por defecto lo reporta ausente con el helper de
// instalación, y solo lo habilita si el probe lo confirma disponible.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

export interface BackendCapability {
  backend: string;      // "core" | "physicsnemo"
  available: boolean;
  device: string;       // "cpu" | "cuda"
  models: string[];     // zoo por introspección (FNO/DeepONet/… si physicsnemo)
  reason: string | null;
}

export interface PhysicsCapabilities {
  backends: BackendCapability[];
}

/** Reporte por defecto tolerante: Core disponible, PhysicsNeMo ausente con helper. */
const DEFAULT_CAPABILITIES: PhysicsCapabilities = {
  backends: [
    { backend: "core", available: true, device: "cpu", models: ["deep_ensemble_nll"], reason: null },
    {
      backend: "physicsnemo",
      available: false,
      device: "cpu",
      models: [],
      reason: "physicsnemo no instalado",
    },
  ],
};

/**
 * Consulta las capacidades de los backends físico-ML. Tolerante: sin token o
 * ante error de red devuelve el reporte por defecto (Core sí, PhysicsNeMo no).
 */
export async function getPhysicsCapabilities(): Promise<PhysicsCapabilities> {
  if (!getAccessToken()) return DEFAULT_CAPABILITIES;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/physics-capabilities`);
    if (!res.ok) return DEFAULT_CAPABILITIES;
    const body = (await res.json()) as PhysicsCapabilities;
    return Array.isArray(body?.backends) ? body : DEFAULT_CAPABILITIES;
  } catch {
    return DEFAULT_CAPABILITIES;
  }
}

/** Busca la capacidad de un backend por nombre en un reporte. */
export function findBackend(
  caps: PhysicsCapabilities,
  name: string,
): BackendCapability | undefined {
  return caps.backends.find((b) => b.backend === name);
}
