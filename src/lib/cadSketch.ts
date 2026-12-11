// cadSketch (09-28, rediseño del editor CAD; CAD-16/CAD-19) — polilíneas 3D de los BOCETOS del
// árbol (`rect`, `circle`, `polygon`, `slot`, `polyline`, `spline`) para que el visor los
// renderice como wires aunque todavía no haya sólido (un `workplane → rect` dejaba el lienzo
// vacío: el STL del preview tiene 0 triángulos y el worker sólo informa `status = sketch`).
//
// Módulo PURO (sin React ni three): recibe el árbol, las filas resumidas (`stepsSummary`, que ya
// traen la categoría del catálogo), los planos de trabajo que devolvió el worker en la última
// regeneración (`CadWorkplane`: origen · x_dir · normal por `step_id` del workplane) y el estado
// geométrico por paso. La geometría local (u, v) del boceto se calcula con la MISMA semántica
// que CadQuery (`rect(centered=True)` centrado en el origen del plano, `polygon` circunscrito
// con el primer vértice en el eje u, `slot2D` como estadio girado `angle` grados) y se lleva al
// mundo con `origin + x_dir·u + y_dir·v`, `y_dir = normal × x_dir`. Si el worker aún no informó
// el plano (primera regeneración, plano girado sin respuesta), se cae al plano nominal del op
// `workplane` (`plane` + `origin` + `offset` sobre la normal); `rotate` sólo lo honra el frame del
// worker (es la verdad de `Workplane.transformed`).
//
// Qué se dibuja (honestidad, no ruido): TODOS los bocetos de un cuerpo que todavía no tiene
// volumen (`emphasis = "sketch"`, electric) y, en cualquier cuerpo, el boceto del paso
// SELECCIONADO (`emphasis = "selected"`, electric-bright, siempre visible). Los bocetos ya
// consumidos por una extrusión en un cuerpo con sólido no se pintan: coincidirían con las
// aristas del sólido. Un boceto deshabilitado tampoco.

import type { CadStep, CadWorkplane, OpTree } from "@/lib/cadGenerators";
import type { StepSummary } from "@/lib/cadDocument";
import { contourClosed, contourFromStep, sampleContour } from "@/lib/cadDraw";
import { contourPolygon, type SketchContourOut } from "@/lib/cadSketchModel";

export type Vec3 = [number, number, number];

export interface SketchWire {
  stepId: string;
  body: string;
  /** Vértices en mm del modelo; `closed` ⇒ el último se une al primero. */
  points: Vec3[];
  closed: boolean;
  emphasis: "selected" | "sketch";
  /**
   * CV-4: perfil cerrado sombreado de un paso `sketch` (contornos en (u, v) y su plano). Va en el
   * primer wire del paso; los interiores de un exterior son agujeros (anidación par/impar).
   */
  fill?: { frame: PlaneFrame; loops: Array<Array<[number, number]>> };
}

/** Marco de un plano de trabajo (espejo de `CadWorkplane`, sin `step_id`). */
export interface PlaneFrame {
  origin: Vec3;
  xDir: Vec3;
  normal: Vec3;
}

/** Segmentos por círculo/arco completo (suficiente para un wire de preview). */
const CIRCLE_SEGMENTS = 64;

/** Planos nominales de CadQuery (`Plane.named`): x_dir y normal. */
const NAMED_PLANES: Record<string, { x: Vec3; n: Vec3 }> = {
  XY: { x: [1, 0, 0], n: [0, 0, 1] },
  YZ: { x: [0, 1, 0], n: [1, 0, 0] },
  ZX: { x: [0, 0, 1], n: [0, 1, 0] },
  XZ: { x: [1, 0, 0], n: [0, -1, 0] },
  YX: { x: [0, 1, 0], n: [0, 0, -1] },
  ZY: { x: [0, 0, 1], n: [-1, 0, 0] },
  front: { x: [1, 0, 0], n: [0, 0, 1] },
  back: { x: [-1, 0, 0], n: [0, 0, -1] },
  left: { x: [0, 0, 1], n: [-1, 0, 0] },
  right: { x: [0, 0, -1], n: [1, 0, 0] },
  top: { x: [1, 0, 0], n: [0, 1, 0] },
  bottom: { x: [1, 0, 0], n: [0, -1, 0] },
};

function isVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len > 0 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 0, 0];
}

/** Marco NOMINAL de un op `workplane` (sin `rotate`): plano con nombre + origen + offset sobre la normal. */
export function nominalFrame(step: CadStep): PlaneFrame {
  const named = NAMED_PLANES[String(step.plane ?? "XY")] ?? NAMED_PLANES.XY;
  const base: Vec3 = isVec3(step.origin) ? step.origin : [0, 0, 0];
  const offset = typeof step.offset === "number" && Number.isFinite(step.offset) ? step.offset : 0;
  const n = normalize(named.n);
  return {
    origin: [base[0] + n[0] * offset, base[1] + n[1] * offset, base[2] + n[2] * offset],
    xDir: normalize(named.x),
    normal: n,
  };
}

function frameOf(wp: CadWorkplane): PlaneFrame | null {
  if (!isVec3(wp.origin) || !isVec3(wp.x_dir) || !isVec3(wp.normal)) return null;
  const xDir = normalize(wp.x_dir);
  const normal = normalize(wp.normal);
  if (xDir.every((c) => c === 0) || normal.every((c) => c === 0)) return null;
  return { origin: wp.origin, xDir, normal };
}

/** (u, v) local del plano → punto del mundo. */
export function toWorld(frame: PlaneFrame, u: number, v: number): Vec3 {
  const y = cross(frame.normal, frame.xDir);
  return [
    frame.origin[0] + frame.xDir[0] * u + y[0] * v,
    frame.origin[1] + frame.xDir[1] * u + y[1] * v,
    frame.origin[2] + frame.xDir[2] * u + y[2] * v,
  ];
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** Perfil 2D `[u, v][]` del boceto, o null si el op no es un boceto que este módulo sepa trazar. */
export function sketchProfile(step: CadStep): { points: Array<[number, number]>; closed: boolean } | null {
  switch (step.op) {
    case "rect": {
      const x = num(step.x_len);
      const y = num(step.y_len);
      if (x <= 0 || y <= 0) return null;
      const centered = step.centered !== false;
      const u0 = centered ? -x / 2 : 0;
      const v0 = centered ? -y / 2 : 0;
      return { points: [[u0, v0], [u0 + x, v0], [u0 + x, v0 + y], [u0, v0 + y]], closed: true };
    }
    case "circle": {
      const r = num(step.radius);
      if (r <= 0) return null;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
        const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
        pts.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      return { points: pts, closed: true };
    }
    case "polygon": {
      const n = Math.round(num(step.n_sides));
      const d = num(step.diameter);
      if (n < 3 || d <= 0) return null;
      const r = d / 2;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      return { points: pts, closed: true };
    }
    case "slot": {
      const length = num(step.length);
      const d = num(step.diameter);
      if (length <= 0 || d <= 0) return null;
      const r = d / 2;
      const half = Math.max(0, length - d) / 2;
      const ang = (num(step.angle) * Math.PI) / 180;
      const local: Array<[number, number]> = [];
      const half_n = CIRCLE_SEGMENTS / 2;
      // Semicírculo derecho (de −90° a +90°) y semicírculo izquierdo (de 90° a 270°).
      for (let i = 0; i <= half_n; i++) {
        const a = -Math.PI / 2 + (i / half_n) * Math.PI;
        local.push([half + r * Math.cos(a), r * Math.sin(a)]);
      }
      for (let i = 0; i <= half_n; i++) {
        const a = Math.PI / 2 + (i / half_n) * Math.PI;
        local.push([-half + r * Math.cos(a), r * Math.sin(a)]);
      }
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      return { points: local.map(([u, v]) => [u * c - v * s, u * s + v * c]), closed: true };
    }
    case "profile": {
      const c = contourFromStep(step as unknown as Record<string, unknown>);
      const pts = c ? sampleContour(c) : null;
      if (!c || !pts || pts.length < 2) return null;
      const closed = contourClosed(c);
      return { points: closed ? pts.slice(0, -1) : pts, closed };
    }
    case "polyline":
    case "spline": {
      const raw = step.points;
      if (!Array.isArray(raw)) return null;
      const pts = raw
        .filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x)))
        .map((p) => [p[0], p[1]] as [number, number]);
      if (pts.length < 2) return null;
      const closed = step.op === "spline" ? step.periodic === true : step.close !== false;
      return { points: pts, closed };
    }
    default:
      return null;
  }
}

/** Operaciones que consumen el boceto anterior (lo convierten en sólido). */
// CV-5: el taladro consume un boceto de puntos y el nervio uno de contornos abiertos.
const CONSUMERS: ReadonlySet<string> = new Set(["extrude", "revolve", "loft", "sweep", "hole", "rib"]);

/** Estados geométricos que significan «este cuerpo ya tiene (o tuvo) un sólido». */
const VOLUME_STATES: ReadonlySet<string> = new Set(["ok", "empty", "noop", "invalid"]);

export interface SketchWiresInput {
  tree: OpTree;
  rows: StepSummary[];
  workplanes: CadWorkplane[];
  /** `step_id → status` del worker (`CadStepStatus`); vacío ⇒ ningún cuerpo tiene volumen conocido. */
  stepStatus: Record<string, string>;
  selectedStepId: string | null;
}

/**
 * Wires de los bocetos que el visor debe pintar. Puro y determinista: mismo árbol + mismos
 * planos ⇒ mismos wires (orden del documento).
 */
export function sketchWires({ tree, rows, workplanes, stepStatus, selectedStepId }: SketchWiresInput): SketchWire[] {
  const frames = new Map<string, PlaneFrame>();
  for (const wp of workplanes) {
    const f = frameOf(wp);
    if (f) frames.set(wp.step_id, f);
  }
  const rowById = new Map(rows.map((r) => [r.step_id, r]));
  const out: SketchWire[] = [];
  for (const body of tree.bodies) {
    const hasVolume = body.steps.some((s) => VOLUME_STATES.has(stepStatus[s.step_id] ?? ""));
    let frame: PlaneFrame | null = null;
    for (const step of body.steps) {
      if (step.enabled === false) continue;
      if (step.op === "workplane") {
        frame = frames.get(step.step_id) ?? nominalFrame(step);
        continue;
      }
      if (step.op === "sketch") {
        // CV-4: varios contornos; se pinta mientras no lo consuma una operación (o si está elegido).
        const selected = step.step_id === selectedStepId;
        const idx = body.steps.indexOf(step);
        const consumed = body.steps.slice(idx + 1).some((s) => s.enabled !== false && CONSUMERS.has(s.op));
        if (hasVolume && consumed && !selected) continue;
        const contours = (Array.isArray(step.contours) ? step.contours : []) as SketchContourOut[];
        const f = frame ?? nominalFrame({ step_id: "", op: "workplane" });
        const closedOnes = contours.filter((c) => c.closed !== false);
        const loops = closedOnes.map((c) => { try { return contourPolygon(c); } catch { return []; } }).filter((l) => l.length >= 3);
        // CV-5: contornos abiertos (nervio, trayectoria de un barrido): polilínea sin cerrar y sin
        // relleno, con los arcos y las splines muestreados como en los cerrados.
        for (const c of contours) {
          if (c.closed !== false || c.kind !== "path") continue;
          let chain: Array<[number, number]>;
          try { chain = contourPolygon(c) as Array<[number, number]>; } catch { chain = [c.start, ...c.segments.map((sg) => sg.to)]; }
          out.push({ stepId: step.step_id, body: body.name, points: chain.map(([u, v]) => toWorld(f, u, v)), closed: false,
            emphasis: selected ? "selected" : "sketch" });
        }
        loops.forEach((loop, i) => {
          out.push({
            stepId: step.step_id,
            body: body.name,
            points: loop.map(([u, v]) => toWorld(f, u, v)),
            closed: true,
            emphasis: selected ? "selected" : "sketch",
            ...(i === 0 ? { fill: { frame: f, loops: loops.map((l) => l.map(([u, v]) => [u, v] as [number, number])) } } : {}),
          });
        });
        continue;
      }
      const row = rowById.get(step.step_id);
      const isSketch = row ? row.category === "sketch" || step.op === "spline" : sketchProfile(step) !== null;
      if (!isSketch) continue;
      const selected = step.step_id === selectedStepId;
      if (hasVolume && !selected) continue;
      const profile = sketchProfile(step);
      if (!profile) continue;
      const f = frame ?? nominalFrame({ step_id: "", op: "workplane" });
      out.push({
        stepId: step.step_id,
        body: body.name,
        points: profile.points.map(([u, v]) => toWorld(f, u, v)),
        closed: profile.closed,
        emphasis: selected ? "selected" : "sketch",
      });
    }
  }
  return out;
}
