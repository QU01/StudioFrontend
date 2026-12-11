// cadTransform — transformaciones de cuerpo (mover, girar, copiar, escalar), simetría por una cara y
// geometría de referencia (ejes y puntos) del CAD convencional (TRANSFORMAR-RESUMEN.md).
//
//   · qué campos del panel y qué *slots* de selección se ven según la fuente elegida (las
//     referencias mandan sobre las coordenadas: el backend ignora unas si hay otras);
//   · los ejes de referencia anteriores que puede usar `axis_step` (giro, patrón circular, revolución);
//   · `cad.datums` del worker: lectura defensiva y el segmento con que el visor pinta cada eje.
//
// Puro (sin React ni DOM). Tipos estructurales mínimos, como `cadRefs` (sin alias de módulo).

export interface StepLike {
  step_id: string;
  op: string;
  enabled?: boolean;
  [field: string]: unknown;
}

type Vec3 = [number, number, number];

/** Eje (`origin` + `dir` unitaria, `length` si se conoce) o punto de referencia evaluado por el worker. */
export interface CadDatum {
  step_id: string;
  kind: "axis" | "point";
  origin: Vec3;
  dir?: Vec3;
  length?: number | null;
}

const has = (step: StepLike, key: string): boolean => Object.prototype.hasOwnProperty.call(step, key);
const set = (v: unknown): boolean => v !== null && v !== undefined && v !== "";

/** ¿Se pinta el campo `name` del panel generado para este paso? (sólo decide en las ops de aquí). */
export function transformFieldVisible(step: StepLike, name: string): boolean {
  switch (step.op) {
    case "move_body":
      return !(["dx", "dy", "dz"].includes(name) && Array.isArray(step.points_refs));
    case "rotate_body":
      if (name === "axis_origin" || name === "axis_dir") return !set(step.axis_ref) && !set(step.axis_step);
      if (name === "axis_step") return !set(step.axis_ref);
      return true;
    case "scale_body":
      return name !== "center" || (step.about === "point" && !set(step.point_ref));
    case "datum_axis":
      if (name === "axis_origin" || name === "axis_dir") {
        const refMode = Array.isArray(step.points_refs) || set(step.axis_ref) || (has(step, "axis_ref") && step.axis_origin === null);
        return !refMode;
      }
      return true;
    case "datum_point":
      return name !== "position" || !(set(step.point_ref) || (has(step, "point_ref") && step.position === null));
    case "mirror":
      return name !== "plane" || !(set(step.face_ref) || step.plane === null);
    case "revolve":
      return !((name === "axis_start" || name === "axis_end") && set(step.axis_step));
    case "pattern_circular":
      return !((name === "axis_origin" || name === "axis_dir") && set(step.axis_step));
    default:
      return true;
  }
}

/** ¿Se muestra el *slot* de selección `field` en este paso? (sólo decide en las ops de aquí). */
export function transformSlotVisible(step: StepLike, field: string): boolean {
  switch (step.op) {
    case "rotate_body":
      return field !== "axis_ref" || !set(step.axis_step);
    case "scale_body":
      return field !== "point_ref" || step.about === "point";
    case "datum_axis": {
      const pts = Array.isArray(step.points_refs);
      const entity = has(step, "axis_ref") && !pts;
      const coords = !pts && !entity;
      if (field === "points_refs") return pts || coords;
      if (field === "axis_ref") return entity || coords;
      return true;
    }
    default:
      return true;
  }
}

/** Ops cuyo campo `axis_step` elige un eje de referencia anterior. */
export const AXIS_STEP_OPS: ReadonlySet<string> = new Set(["rotate_body", "pattern_circular", "revolve"]);

/** `step_id` de los ejes de referencia (`datum_axis`) habilitados entre los pasos anteriores. */
export function axisStepOptions(previous: readonly StepLike[]): string[] {
  return previous.filter((s) => s.op === "datum_axis" && s.enabled !== false).map((s) => s.step_id);
}

function vec3(v: unknown): Vec3 | null {
  return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x))
    ? [v[0] as number, v[1] as number, v[2] as number]
    : null;
}

/** `cad.datums` de la respuesta del preview, sin nada que no tenga la forma esperada. */
export function parseDatums(raw: unknown): CadDatum[] {
  if (!Array.isArray(raw)) return [];
  const out: CadDatum[] = [];
  for (const d of raw) {
    if (!d || typeof d !== "object") continue;
    const r = d as Record<string, unknown>;
    const origin = vec3(r.origin);
    if (typeof r.step_id !== "string" || !origin || (r.kind !== "axis" && r.kind !== "point")) continue;
    if (r.kind === "point") {
      out.push({ step_id: r.step_id, kind: "point", origin });
      continue;
    }
    const dir = vec3(r.dir);
    const n = dir ? Math.hypot(dir[0], dir[1], dir[2]) : 0;
    if (!dir || n < 1e-9) continue;
    const length = typeof r.length === "number" && Number.isFinite(r.length) && r.length > 0 ? r.length : null;
    out.push({ step_id: r.step_id, kind: "axis", origin, dir: [dir[0] / n, dir[1] / n, dir[2] / n], length });
  }
  return out;
}

/**
 * Extremos del segmento con que se pinta un eje: centrado en `origin`, de 1,3 veces su longitud
 * (arista, cilindro o dos puntos) y nunca menos del 60 % del tamaño de la escena, para que un eje
 * corto o sin longitud (por coordenadas) se vea.
 */
export function axisSegment(d: CadDatum, sceneSize: number): [Vec3, Vec3] | null {
  if (d.kind !== "axis" || !d.dir) return null;
  const scene = Number.isFinite(sceneSize) && sceneSize > 0 ? sceneSize : 100;
  const half = Math.max((d.length ?? 0) * 1.3, scene * 0.6) / 2;
  const [o, u] = [d.origin, d.dir];
  return [
    [o[0] - u[0] * half, o[1] - u[1] * half, o[2] - u[2] * half],
    [o[0] + u[0] * half, o[1] + u[1] * half, o[2] + u[2] * half],
  ];
}
