// Reconstrucción de visualización: los resultados e integrales siguen siendo por cara.
import type { SurfaceData } from "./cfdNative";
import { faceAreas } from "./cfdFields";

export interface SurfaceInterpolation {
  /** Nodo de interpolación de cada esquina de los triángulos originales. */
  cornerNodes: Uint32Array;
  values: (faceValues: Float32Array) => Float32Array;
}

const cache = new WeakMap<SurfaceData, SurfaceInterpolation>();

/** Promedio por área de las caras incidentes, separado por nodo y zona de contorno.
 * No suelda posiciones: las superficies desconectadas y las zonas distintas no se mezclan.
 * Cada polígono contribuye una vez por nodo, independientemente de su triangulación.
 */
export function surfaceInterpolation(surface: SurfaceData): SurfaceInterpolation {
  const previous = cache.get(surface);
  if (previous) return previous;
  const { triangles, triFace, faceZone } = surface;
  const areas = faceAreas(surface);
  const cornerNodes = new Uint32Array(triangles.length);
  const nodesByZone = new Map<number, Map<number, number>>();
  const incidentNodes: number[] = [];
  const incidentFaces: number[] = [];
  let count = 0;
  for (let first = 0; first < triFace.length;) {
    const face = triFace[first];
    let end = first + 1;
    while (end < triFace.length && triFace[end] === face) end++;
    let zoneNodes = nodesByZone.get(faceZone[face]);
    if (!zoneNodes) nodesByZone.set(faceZone[face], (zoneNodes = new Map()));
    const faceNodes = new Set<number>();
    for (let k = 3 * first; k < 3 * end; k++) {
      const point = triangles[k];
      let node = zoneNodes.get(point);
      if (node === undefined) zoneNodes.set(point, (node = count++));
      cornerNodes[k] = node;
      faceNodes.add(node);
    }
    for (const node of faceNodes) {
      incidentNodes.push(node);
      incidentFaces.push(face);
    }
    first = end;
  }
  const nodes = Uint32Array.from(incidentNodes);
  const faces = Uint32Array.from(incidentFaces);
  let lastInput: Float32Array | null = null;
  let lastOutput: Float32Array;
  const plan: SurfaceInterpolation = {
    cornerNodes,
    values: (input) => {
      if (input === lastInput) return lastOutput;
      const sum = new Float64Array(count);
      const weight = new Float64Array(count);
      for (let k = 0; k < nodes.length; k++) {
        const face = faces[k], node = nodes[k];
        const value = input[face], area = areas[face];
        if (!Number.isFinite(value) || !(area > 0)) continue;
        sum[node] += value * area;
        weight[node] += area;
      }
      lastOutput = Float32Array.from(sum, (v, node) => weight[node] > 0 ? v / weight[node] : NaN);
      lastInput = input;
      return lastOutput;
    },
  };
  cache.set(surface, plan);
  return plan;
}
