import type { FieldCatalog } from "./cfdFields";
import type { SurfaceData } from "./cfdNative";
import { DEFAULT_LAYERS, VIEW_SCHEMA, type ViewBody } from "./cfdView";
import { defaultScale, scaleKey } from "./cfdScale";

/** A VOF run opens on its phase distribution, including when opened from the mesh registry. */
export function defaultVofView(runId: string, surface: SurfaceData, catalog: FieldCatalog): ViewBody | null {
  const alpha = catalog.fields.find(f => f.id === "cell.volume_fraction" && f.available);
  if (catalog.run_id !== runId || !alpha || surface.index.partial || !surface.points.length) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < surface.points.length; i++) {
    const axis = i % 3;
    lo[axis] = Math.min(lo[axis], surface.points[i]);
    hi[axis] = Math.max(hi[axis], surface.points[i]);
  }
  const extent = hi.map((x, i) => x - lo[i]);
  // Prefer z for extruded 2D cases, including a channel equally thin in y and z.
  let normal = 2;
  for (const axis of [1, 0]) if (extent[axis] < extent[normal]) normal = axis;
  const target = lo.map((x, i) => (x + hi[i]) / 2) as [number, number, number];
  const position = [...target] as [number, number, number];
  position[normal] += Math.max(...extent, 1e-9) * 1.9;
  return {
    schema: VIEW_SCHEMA, title: "VOF · α", dataset: { run_id: runId, kind: "final" },
    camera: { projection: "perspective", position, target, up: normal === 1 ? [0, 0, 1] : [0, 1, 0], fov: 40, zoom: 1 },
    layers: { ...DEFAULT_LAYERS, surface: { visible: false, opacity: 1 }, slice: { visible: true, opacity: 1 } },
    zones: { visible: surface.index.zones.map(z => z.name), isolated: null, selected: null },
    surface_field: { id: "surface.wall_pressure_numeric" }, volume_field: { id: alpha.id },
    scales: { [scaleKey(alpha.definition, null, alpha.unit)]: { ...defaultScale(alpha.definition), mode: "manual", min: 0, max: 1, palette: "blue-red" } },
    slice: { axis: "z", position: 0.5 }, streamlines: { count: 25 },
    slices: [{ id: "water", name: "α", plane: { axis: (["x", "y", "z"] as const)[normal], position: 0.5, scope: "domain" }, sampling: "cell", visible: true }],
    active_slice: "water", extracts: [], legend: { show: true, title: "α", ticks: 5 },
  };
}
