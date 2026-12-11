// cadSketchRebuild (CV-6, pendiente de CV-4) — reconstruye las entidades del editor de un paso
// `sketch` a partir de sus `contours` cuando no las tiene. Pasa cuando QUO cambió los contornos sin
// las entidades: el backend las vacía de forma determinista (conserva sólo los puntos) y aquí se
// vuelven a sacar de la geometría compilada. Sin esto, abrir el boceto daría un modelo vacío y
// «Finalizar» borraría los contornos. Lógica pura, sin React ni DOM.

import { contourFromStep } from "./cadDraw";
import { sketchFromContour, sketchFromStep, type SketchModel } from "./cadSketchModel";

type Raw = Record<string, unknown>;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isP2 = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

/** ¿Hace falta reconstruir? Hay contornos y el modelo no tiene ninguna entidad de trazo. */
export function needsRebuild(step: Raw, model: SketchModel | null): boolean {
  const contours = Array.isArray(step.contours) ? step.contours : [];
  if (!contours.length) return false;
  return !model || !model.entities.some((e) => e.kind !== "point");
}

/** Renombra los ids de un modelo con un prefijo (`k2_l1`) para unir varios contornos sin choques. */
function prefixed(m: SketchModel, prefix: string): SketchModel {
  const ren = (ref: string) => (ref === "origin" || ref === "axis_x" || ref === "axis_y" ? ref : `${prefix}${ref}`);
  return {
    entities: m.entities.map((e) => ({ ...e, id: `${prefix}${e.id}` })),
    constraints: m.constraints.map((c) => ({ ...c, refs: c.refs.map(ren) })),
    dimensions: m.dimensions.map((d) => ({ ...d, refs: d.refs.map(ren) })),
  };
}

/**
 * Modelo del boceto desde `contours` (más los puntos que ya tenga): cada contorno `path` pasa por
 * `sketchFromContour` (tramos, coincidencias, horizontales/verticales y tangencias que la geometría
 * ya cumple) y cada `circle` es un círculo. Sin cotas: las cotas con nombre se perdieron y el aviso
 * lo dio la propuesta. Devuelve null si un contorno no se puede leer (nunca se inventa geometría).
 */
export function sketchFromContours(step: Raw): SketchModel | null {
  if (step.op !== "sketch" || !Array.isArray(step.contours)) return null;
  const base = sketchFromStep(step) ?? { entities: [], constraints: [], dimensions: [] };
  const out: SketchModel = { entities: base.entities.filter((e) => e.kind === "point"), constraints: [], dimensions: [] };
  let k = 0;
  for (const raw of step.contours as Raw[]) {
    k += 1;
    if (!raw || typeof raw !== "object") return null;
    if (raw.kind === "circle") {
      if (!isP2(raw.center) || !isNum(raw.radius) || raw.radius <= 0) return null;
      out.entities.push({ id: `k${k}_c1`, kind: "circle", c: [raw.center[0], raw.center[1]], r: raw.radius });
      continue;
    }
    if (raw.kind === "ellipse") {
      // Elipse: centro, vértice del semieje mayor (girado `angle` grados) y semieje menor.
      if (!isP2(raw.center) || !isNum(raw.radius) || !isNum(raw.minor_radius) || !isNum(raw.angle) || raw.radius <= 0 || raw.minor_radius <= 0) return null;
      const t = (raw.angle * Math.PI) / 180;
      const [cx, cy] = raw.center;
      out.entities.push({ id: `k${k}_e1`, kind: "ellipse", c: [cx, cy], a: [cx + raw.radius * Math.cos(t), cy + raw.radius * Math.sin(t)], r: Math.min(raw.minor_radius, raw.radius) });
      continue;
    }
    if (raw.kind !== "path") return null;
    const c = contourFromStep({ op: "profile", start: raw.start, segments: raw.segments, close: raw.closed !== false });
    if (!c) return null;
    const m = prefixed(sketchFromContour(c), `k${k}_`);
    out.entities.push(...m.entities);
    out.constraints.push(...m.constraints);
  }
  return out;
}
