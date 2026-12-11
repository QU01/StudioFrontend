// cadSweep — la trayectoria de un barrido (`sweep`) en el cliente: puro, sin React ni DOM.
//
// El backend (`SweepStep`, optree.py) admite EXACTAMENTE una trayectoria, según el campo presente:
//   - `path_points` (1.0): spline por puntos en `path_plane`;
//   - `path_sketch` (1.1): step_id de un boceto anterior con UN contorno abierto;
//   - `helix_pitch` + `helix_height` + `helix_radius` (1.1): hélice de eje = normal de `path_plane`.
// Los campos de los otros modos valen `null` (el backend no los serializa). Aquí: qué modo tiene un
// paso, qué bocetos sirven de camino, el parche para cambiar de modo y el paso por defecto.

export type SweepPathMode = "points" | "sketch" | "helix";

export const SWEEP_PATH_MODES: readonly SweepPathMode[] = ["sketch", "helix", "points"];

/** Lo mínimo de un paso que se mira (compatible con `CadStep`). */
export interface SweepStepLike {
  op: string;
  step_id: string;
  enabled?: boolean;
  [key: string]: unknown;
}

export const SWEEP_HELIX_FIELDS = ["helix_pitch", "helix_height", "helix_radius", "helix_lefthand"] as const;

/** Campos propios de cada modo (el panel oculta los de los otros dos; el resto es común). */
export const SWEEP_MODE_FIELDS: Record<SweepPathMode, readonly string[]> = {
  points: ["path_plane", "path_points"],
  sketch: ["path_sketch"],
  helix: ["path_plane", ...SWEEP_HELIX_FIELDS],
};

/** Hélice de partida (= preset de la variante `op.sweep.helix` del backend): muelle de eje Z. */
export const SWEEP_HELIX_DEFAULTS = { path_plane: "XY", helix_pitch: 5, helix_height: 30, helix_radius: 10, is_frenet: true };

/** Camino por puntos de partida (= el que `defaultStepFor` daba a `path_points` cuando era obligatorio). */
export const SWEEP_POINTS_DEFAULT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [10, 0],
  [10, 10],
];

const set = (v: unknown) => v !== undefined && v !== null;

export function sweepPathMode(step: SweepStepLike): SweepPathMode {
  if (set(step.path_sketch)) return "sketch";
  if (set(step.helix_pitch) || set(step.helix_height) || set(step.helix_radius)) return "helix";
  return "points";
}

/** ¿Es un boceto con UN contorno abierto (lo que el backend acepta como `path_sketch`)? */
export function isOpenPathSketch(step: SweepStepLike): boolean {
  if (step.op !== "sketch" || step.enabled === false || !Array.isArray(step.contours)) return false;
  const contours = step.contours as Array<{ closed?: boolean; kind?: string }>;
  return contours.length === 1 && contours[0].closed === false && contours[0].kind === "path";
}

/** Bocetos anteriores que pueden ser la trayectoria (en orden del árbol). */
export function pathSketchOptions(previous: readonly SweepStepLike[]): string[] {
  return previous.filter(isOpenPathSketch).map((s) => s.step_id);
}

/**
 * Parche para pasar `step` al modo `mode`: anula los campos de los otros modos y rellena los del
 * elegido (conserva los que ya tenía). Con `sketch` toma el último boceto abierto anterior; si no hay
 * ninguno devuelve null (el panel deshabilita esa opción).
 */
export function sweepModePatch(step: SweepStepLike, mode: SweepPathMode, previous: readonly SweepStepLike[]): Record<string, unknown> | null {
  const patch: Record<string, unknown> = { path_points: null, path_sketch: null };
  for (const f of SWEEP_HELIX_FIELDS) patch[f] = null;
  if (mode === "sketch") {
    const options = pathSketchOptions(previous);
    if (!options.length) return null;
    patch.path_sketch = typeof step.path_sketch === "string" && options.includes(step.path_sketch) ? step.path_sketch : options[options.length - 1];
  } else if (mode === "helix") {
    patch.path_plane = SWEEP_HELIX_DEFAULTS.path_plane;
    patch.is_frenet = true;
    for (const f of ["helix_pitch", "helix_height", "helix_radius"] as const) {
      patch[f] = typeof step[f] === "number" ? step[f] : SWEEP_HELIX_DEFAULTS[f];
    }
    if (step.helix_lefthand === true) patch.helix_lefthand = true;
  } else {
    patch.path_points = Array.isArray(step.path_points) && step.path_points.length >= 2
      ? step.path_points
      : SWEEP_POINTS_DEFAULT.map((p) => [...p]);
  }
  return patch;
}

/** Trayectoria de un barrido recién añadido: el último boceto abierto anterior o, si no hay, puntos. */
export function defaultSweepPath(previous: readonly SweepStepLike[]): Record<string, unknown> {
  const options = pathSketchOptions(previous);
  if (options.length) return { path_sketch: options[options.length - 1] };
  return { path_points: SWEEP_POINTS_DEFAULT.map((p) => [...p]) };
}

/** ¿El campo `name` del barrido se muestra en el panel con el modo actual? */
export function sweepFieldVisible(step: SweepStepLike, name: string): boolean {
  const mode = sweepPathMode(step);
  const own = SWEEP_MODE_FIELDS[mode];
  const foreign = SWEEP_PATH_MODES.filter((m) => m !== mode).flatMap((m) => SWEEP_MODE_FIELDS[m]);
  return own.includes(name) || !foreign.includes(name);
}

const fmt = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : "?";
};

/** Resumen de una línea para el árbol (unidades en mm, como el resto de resúmenes del slice avanzado). */
export function sweepSummary(step: SweepStepLike): string {
  const mode = sweepPathMode(step);
  let head: string;
  if (mode === "sketch") head = `→ ${String(step.path_sketch)}`;
  else if (mode === "helix") {
    head = `helix ${fmt(step.helix_pitch)} × ${fmt(step.helix_height)} mm · r ${fmt(step.helix_radius)} mm · ${String(step.path_plane ?? "XZ")}`;
    if (step.helix_lefthand === true) head += " · LH";
  } else head = `${String(step.path_plane ?? "XZ")} · ${Array.isArray(step.path_points) ? step.path_points.length : 0} pts`;
  return step.is_frenet === true ? `${head} · frenet` : head;
}
