// cadDraw — dibujo libre con líneas en el editor CAD (casos 2D y axisimétricos del CFD).
//
// Módulo PURO (sin React): geometría del lienzo del boceto y traducción a pasos del árbol
// `optree/1.0`. Un dibujo es un contorno cerrado de segmentos rectos en las coordenadas locales
// (u, v) del plano, en mm; acaba como `workplane` + `polyline` (cerrada) + `extrude` simétrica
// (`both`: el plano del dibujo queda en el centro de la pieza, que es donde el mallador 2D la corta)
// o `revolve` alrededor de un eje del plano (el perfil va a un solo lado del eje).
//
// Planos con la semántica de CadQuery (`Plane.named`, ver `cadSketch.ts`): u = x_dir, v = normal × x_dir.
//   XZ: u → x, v → z (normal −y) — el de por defecto: flujo en x, «arriba» en z, como el CFD.
//   XY: u → x, v → y (normal +z) · YZ: u → y, v → z (normal +x).

export type DrawPlane = "XZ" | "XY" | "YZ";
export type Pt = [number, number];

export const DRAW_PLANES: Record<DrawPlane, { u: "x" | "y" | "z"; v: "x" | "y" | "z"; normal: "x" | "y" | "z" }> = {
  XZ: { u: "x", v: "z", normal: "y" },
  XY: { u: "x", v: "y", normal: "z" },
  YZ: { u: "y", v: "z", normal: "x" },
};

export type DrawOperation =
  | { kind: "extrude"; thickness: number }
  | { kind: "revolve"; axis: "u" | "v"; angle: number };

/** Redondeo a la rejilla (o a 1e-6 mm sin rejilla, para no arrastrar ruido de píxel). */
export function snap(p: Pt, grid: number | null): Pt {
  const r = (x: number) => (grid && grid > 0 ? Math.round(x / grid) * grid : Math.round(x * 1e6) / 1e6);
  return [r(p[0]), r(p[1])];
}

/** Con `ortho`, el punto se alinea en horizontal o vertical con el anterior (el eje de mayor avance). */
export function orthoFrom(prev: Pt | null, p: Pt, ortho: boolean): Pt {
  if (!ortho || !prev) return p;
  return Math.abs(p[0] - prev[0]) >= Math.abs(p[1] - prev[1]) ? [p[0], prev[1]] : [prev[0], p[1]];
}

export function samePoint(a: Pt, b: Pt, tol = 1e-9): boolean {
  return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
}

/** Área con signo (positiva en sentido antihorario). */
export function signedArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function orient(a: Pt, b: Pt, c: Pt): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(v) < 1e-12 ? 0 : Math.sign(v);
}

function onSegment(a: Pt, b: Pt, p: Pt): boolean {
  return Math.min(a[0], b[0]) - 1e-12 <= p[0] && p[0] <= Math.max(a[0], b[0]) + 1e-12
    && Math.min(a[1], b[1]) - 1e-12 <= p[1] && p[1] <= Math.max(a[1], b[1]) + 1e-12;
}

export function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && onSegment(a, b, c)) || (o2 === 0 && onSegment(a, b, d))
    || (o3 === 0 && onSegment(c, d, a)) || (o4 === 0 && onSegment(c, d, b));
}

/** ¿Se cortan dos lados NO contiguos del contorno cerrado? */
export function selfIntersects(pts: Pt[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** ¿Cortaría el segmento nuevo `prev → p` alguno de los lados ya dibujados (salvo el contiguo)? */
export function crossesOpenPath(pts: Pt[], p: Pt, closing = false): boolean {
  const n = pts.length;
  if (n < 2) return false;
  const a = pts[n - 1];
  for (let i = 0; i < n - 2; i++) {
    if (closing && i === 0) continue; // al cerrar, el primer lado comparte el vértice inicial
    if (segmentsIntersect(a, p, pts[i], pts[i + 1])) return true;
  }
  return false;
}

export type DrawError = "pocosPuntos" | "areaNula" | "autointerseccion" | "cruzaEje" | "espesor" | "angulo";

/** Problemas del contorno para la operación elegida (vacío ⇒ se puede crear). */
export function drawErrors(pts: Pt[], op: DrawOperation): DrawError[] {
  const out: DrawError[] = [];
  if (pts.length < 3) return ["pocosPuntos"];
  if (Math.abs(signedArea(pts)) < 1e-9) out.push("areaNula");
  if (selfIntersects(pts)) out.push("autointerseccion");
  if (op.kind === "extrude" && !(op.thickness > 0)) out.push("espesor");
  if (op.kind === "revolve") {
    if (!(op.angle > 0 && op.angle <= 360)) out.push("angulo");
    // El perfil tiene que quedar a un lado del eje (puede tocarlo): si no, el sólido se cruzaría.
    const k = op.axis === "u" ? 1 : 0;
    const lo = Math.min(...pts.map((p) => p[k]));
    const hi = Math.max(...pts.map((p) => p[k]));
    if (lo < -1e-9 && hi > 1e-9) out.push("cruzaEje");
  }
  return out;
}

/** Pasos del árbol (sin `step_id`: `addStep` los numera) para un cuerpo nuevo con el dibujo. */
export function drawSteps(plane: DrawPlane, pts: Pt[], op: DrawOperation): Array<Record<string, unknown> & { op: string }> {
  const points = pts.map(([u, v]) => [u, v]);
  const steps: Array<Record<string, unknown> & { op: string }> = [
    { op: "workplane", plane },
    { op: "polyline", points, close: true, note: "dibujo" },
  ];
  if (op.kind === "extrude") {
    // `both` extruye la distancia a cada lado: espesor total = 2·distance, centrado en el plano.
    steps.push({ op: "extrude", distance: op.thickness / 2, both: true, mode: "add" });
  } else {
    steps.push({
      op: "revolve",
      angle_deg: op.angle,
      axis_start: [0, 0, 0],
      axis_end: op.axis === "u" ? [1, 0, 0] : [0, 1, 0],
    });
  }
  return steps;
}

/** Caja (u, v) que encuadra los puntos con margen; por defecto ±50 mm. */
export function viewBox(pts: Pt[], margin = 0.15): { u0: number; v0: number; size: number } {
  if (pts.length === 0) return { u0: -50, v0: -50, size: 100 };
  const us = pts.map((p) => p[0]);
  const vs = pts.map((p) => p[1]);
  const span = Math.max(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs), 1);
  const size = span * (1 + 2 * margin);
  const cu = (Math.max(...us) + Math.min(...us)) / 2;
  const cv = (Math.max(...vs) + Math.min(...vs)) / 2;
  return { u0: cu - size / 2, v0: cv - size / 2, size };
}

/** Paso de rejilla «redondo» (1, 2, 5 × 10ⁿ) para que haya ~20 líneas en el encuadre. */
export function niceGrid(size: number): number {
  const raw = size / 20;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
