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

// ── Contornos con curvas: líneas, arcos por 3 puntos, arcos tangentes y splines ─────────────────
//
// Un contorno es `start` + tramos encadenados (espejo de `ProfileStep` del backend). Para dibujarlo
// y validarlo se muestrea a una polilínea: arcos exactos y splines por Catmull-Rom centrípeto (pasa
// por los mismos puntos que la B-spline interpolante de CadQuery; la forma entre ellos difiere poco).
// Si todos los tramos son rectos se guarda como `polyline`, si no como `profile`.

export type SegKind = "line" | "arc" | "tangent_arc" | "spline";

export interface Seg {
  kind: SegKind;
  to: Pt;
  /** `arc`: punto intermedio del arco. */
  through?: Pt;
  /** `spline`: puntos intermedios (≥ 1). */
  via?: Pt[];
}

/**
 * Cota del dibujo (espejo de `SketchDimension` del backend; la resuelve `lib/cadDimensions.ts`).
 * `refs`: índices de puntos (`distance`/`horizontal`/`vertical`; −1 = origen del plano) o de tramos
 * (`radius`: un arco; `angle`: dos rectas). `value` en mm, o en grados en `angle`.
 */
export type DimKind = "distance" | "horizontal" | "vertical" | "radius" | "angle";

export interface Dim {
  kind: DimKind;
  refs: number[];
  value: number;
}

export interface Contour {
  start: Pt;
  segs: Seg[];
  /** Cotas del lienzo: viajan con el paso (`dimensions`) pero no son geometría. */
  dims?: Dim[];
}

const ARC_SAMPLES = 32;
const SPLINE_SAMPLES = 12;

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const norm = (a: Pt): number => Math.hypot(a[0], a[1]);
const unitVec = (a: Pt): Pt => {
  const n = norm(a);
  return n > 0 ? [a[0] / n, a[1] / n] : [1, 0];
};

/** Centro y radio de la circunferencia por tres puntos (null si están alineados). */
export function circleThrough(a: Pt, b: Pt, c: Pt): { center: Pt; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const size = Math.max(norm(sub(b, a)), norm(sub(c, a)), 1e-12);
  if (Math.abs(d) < 1e-9 * size * size) return null;
  const a2 = a[0] ** 2 + a[1] ** 2;
  const b2 = b[0] ** 2 + b[1] ** 2;
  const c2 = c[0] ** 2 + c[1] ** 2;
  const center: Pt = [
    (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d,
    (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d,
  ];
  return { center, r: norm(sub(a, center)) };
}

/** Muestras de un arco de `from` a `to` alrededor de `center` (sin `from`, con `to`). */
function arcSamples(center: Pt, r: number, from: Pt, to: Pt, ccw: boolean): Pt[] {
  const a0 = Math.atan2(from[1] - center[1], from[0] - center[0]);
  let a1 = Math.atan2(to[1] - center[1], to[0] - center[0]);
  if (ccw && a1 <= a0) a1 += 2 * Math.PI;
  if (!ccw && a1 >= a0) a1 -= 2 * Math.PI;
  const n = Math.max(4, Math.ceil((ARC_SAMPLES * Math.abs(a1 - a0)) / (2 * Math.PI)));
  const out: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)]);
  }
  out.push(to);
  return out;
}

/** Arco tangente: centro sobre la normal a `tangent` en `from` que equidista de `to` (null si `to` cae en la tangente). */
export function tangentArc(from: Pt, tangent: Pt, to: Pt): { center: Pt; r: number; ccw: boolean } | null {
  const n: Pt = [-tangent[1], tangent[0]];
  const d = sub(to, from);
  const nd = n[0] * d[0] + n[1] * d[1];
  if (Math.abs(nd) < 1e-9 * Math.max(norm(d), 1e-12)) return null;
  const s = (d[0] ** 2 + d[1] ** 2) / (2 * nd);
  return { center: [from[0] + n[0] * s, from[1] + n[1] * s], r: Math.abs(s), ccw: s > 0 };
}

/** Catmull-Rom centrípeto por `pts` (devuelve las muestras sin el primero). */
function splineSamples(pts: Pt[]): Pt[] {
  const first = pts[0];
  const last = pts[pts.length - 1];
  const P: Pt[] = [sub([2 * first[0], 2 * first[1]], pts[1]), ...pts, sub([2 * last[0], 2 * last[1]], pts[pts.length - 2])];
  const out: Pt[] = [];
  const tj = (a: Pt, b: Pt) => Math.max(Math.sqrt(norm(sub(b, a))), 1e-9);
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const t1 = tj(p0, p1);
    const t2 = t1 + tj(p1, p2);
    const t3 = t2 + tj(p2, p3);
    for (let k = 1; k <= SPLINE_SAMPLES; k++) {
      if (k === SPLINE_SAMPLES) {
        out.push(p2);
        continue;
      }
      const t = t1 + ((t2 - t1) * k) / SPLINE_SAMPLES;
      const lerp = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
        const w = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
      };
      const a1 = lerp(p0, p1, 0, t1);
      const a2 = lerp(p1, p2, t1, t2);
      const a3 = lerp(p2, p3, t2, t3);
      out.push(lerp(lerp(a1, a2, 0, t2), lerp(a2, a3, t1, t3), t1, t2));
    }
  }
  return out;
}

/** Muestras de un tramo desde `from` (sin `from`) y tangente al final; null si el tramo es imposible. */
export function segmentSamples(from: Pt, tangentIn: Pt | null, seg: Seg): { pts: Pt[]; tangentOut: Pt } | null {
  const tangentAt = (center: Pt, ccw: boolean): Pt => {
    const rad = sub(seg.to, center);
    return unitVec(ccw ? [-rad[1], rad[0]] : [rad[1], -rad[0]]);
  };
  if (seg.kind === "line") return { pts: [seg.to], tangentOut: unitVec(sub(seg.to, from)) };
  if (seg.kind === "arc") {
    const through = seg.through;
    const c = through ? circleThrough(from, through, seg.to) : null;
    if (!through || !c) return null;
    // Sentido: el que pasa por `through` (giro from → through → to antihorario ⇔ producto vectorial > 0).
    const cross = (through[0] - from[0]) * (seg.to[1] - from[1]) - (through[1] - from[1]) * (seg.to[0] - from[0]);
    const ccw = cross > 0;
    return { pts: arcSamples(c.center, c.r, from, seg.to, ccw), tangentOut: tangentAt(c.center, ccw) };
  }
  if (seg.kind === "tangent_arc") {
    const c = tangentIn ? tangentArc(from, tangentIn, seg.to) : null;
    if (!c) return null;
    return { pts: arcSamples(c.center, c.r, from, seg.to, c.ccw), tangentOut: tangentAt(c.center, c.ccw) };
  }
  const via = seg.via ?? [];
  if (via.length === 0) return null;
  const pts = splineSamples([from, ...via, seg.to]);
  const prev = pts.length >= 2 ? pts[pts.length - 2] : from;
  return { pts, tangentOut: unitVec(sub(seg.to, prev)) };
}

/** Polilínea muestreada del contorno (empieza en `start`) y tangente final; null si algún tramo es imposible. */
function walk(c: Contour): { pts: Pt[]; tangent: Pt | null } | null {
  const pts: Pt[] = [c.start];
  let cur = c.start;
  let tangent: Pt | null = null;
  for (const seg of c.segs) {
    const s = segmentSamples(cur, tangent, seg);
    if (!s) return null;
    pts.push(...s.pts);
    cur = seg.to;
    tangent = s.tangentOut;
  }
  return { pts, tangent };
}

export function sampleContour(c: Contour): Pt[] | null {
  return walk(c)?.pts ?? null;
}

/** Tangente al final del contorno (la del arco tangente siguiente), o null si aún no hay tramos. */
export function endTangent(c: Contour): Pt | null {
  return walk(c)?.tangent ?? null;
}

export function contourEnd(c: Contour): Pt {
  return c.segs.length ? c.segs[c.segs.length - 1].to : c.start;
}

export function contourClosed(c: Contour): boolean {
  return c.segs.length >= 2 && samePoint(contourEnd(c), c.start, 1e-9);
}

/** ¿Se cortan dos lados no contiguos de la polilínea (cerrada o abierta)? */
export function pathSelfIntersects(pts: Pt[], closed: boolean): boolean {
  const n = pts.length;
  const edges = closed ? n : n - 1;
  for (let i = 0; i < edges; i++) {
    for (let j = i + 2; j < edges; j++) {
      if (closed && i === 0 && j === n - 1) continue;
      if (segmentsIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** ¿El contorno con el tramo `seg` añadido se cruzaría consigo mismo (o el tramo es imposible)? */
export function segmentCrosses(c: Contour, seg: Seg): boolean {
  const pts = sampleContour({ start: c.start, segs: [...c.segs, seg] });
  if (!pts) return true;
  const closing = samePoint(seg.to, c.start, 1e-9);
  return pathSelfIntersects(closing ? pts.slice(0, -1) : pts, closing);
}

export type ContourError = DrawError | "tramoImposible";

/** Problemas del contorno cerrado para la operación elegida (vacío ⇒ se puede crear). */
export function contourErrors(c: Contour, op: DrawOperation): ContourError[] {
  const pts = sampleContour(c);
  if (!pts) return ["tramoImposible"];
  const ring = contourClosed(c) ? pts.slice(0, -1) : pts;
  if (ring.length < 3) return ["pocosPuntos"];
  const out: ContourError[] = drawErrors(ring, op).filter((e) => e !== "autointerseccion");
  if (pathSelfIntersects(ring, true)) out.push("autointerseccion");
  return out;
}

/** Círculo de centro `center` que pasa por `edge`: dos arcos por tres puntos. */
export function circleContour(center: Pt, edge: Pt): Contour | null {
  const r = norm(sub(edge, center));
  if (!(r > 0)) return null;
  // `snap` sin rejilla redondea a 1e-6 mm: fuera el ruido de cos/sin (1e-15) en el árbol.
  const at = (a: number): Pt => snap([center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)], null);
  const a0 = Math.atan2(edge[1] - center[1], edge[0] - center[0]);
  const start: Pt = [edge[0], edge[1]];
  return {
    start,
    segs: [
      { kind: "arc", through: at(a0 + Math.PI / 2), to: at(a0 + Math.PI) },
      { kind: "arc", through: at(a0 + (3 * Math.PI) / 2), to: start },
    ],
  };
}

/** Rectángulo de esquinas opuestas `a` y `b`. */
export function rectContour(a: Pt, b: Pt): Contour | null {
  if (Math.abs(a[0] - b[0]) < 1e-9 || Math.abs(a[1] - b[1]) < 1e-9) return null;
  const corners: Pt[] = [[b[0], a[1]], b, [a[0], b[1]], a];
  return { start: a, segs: corners.map((to) => ({ kind: "line", to })) };
}

/** Contorno de un paso existente (`polyline` o `profile`), cerrado como lo cierra CadQuery; o null. */
export function contourFromStep(step: Record<string, unknown>): Contour | null {
  const pt = (p: unknown): Pt | null =>
    Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x)) ? [p[0], p[1]] : null;
  const closeTo = (segs: Seg[], start: Pt) => {
    if (step.close !== false && segs.length && !samePoint(segs[segs.length - 1].to, start)) segs.push({ kind: "line", to: start });
  };
  // Cotas: sólo la forma; las que no casan con el contorno las descarta `pruneDims` al abrir el lienzo.
  const dims = (Array.isArray(step.dimensions) ? (step.dimensions as Array<Record<string, unknown>>) : []).flatMap((d): Dim[] =>
    d && ["distance", "horizontal", "vertical", "radius", "angle"].includes(String(d.kind))
      && Array.isArray(d.refs) && d.refs.every((r) => Number.isInteger(r) && (r as number) >= -1)
      && typeof d.value === "number" && Number.isFinite(d.value)
      ? [{ kind: d.kind as DimKind, refs: [...(d.refs as number[])], value: d.value }]
      : [],
  );
  const withDims = (c: Contour): Contour => (dims.length ? { ...c, dims } : c);
  if (step.op === "polyline" && Array.isArray(step.points)) {
    const pts = step.points.map(pt).filter((p): p is Pt => p !== null);
    if (pts.length < 2) return null;
    const segs: Seg[] = pts.slice(1).map((to) => ({ kind: "line", to }));
    closeTo(segs, pts[0]);
    return withDims({ start: pts[0], segs });
  }
  if (step.op === "profile" && Array.isArray(step.segments)) {
    const start = pt(step.start);
    if (!start) return null;
    const segs: Seg[] = [];
    for (const raw of step.segments as Array<Record<string, unknown>>) {
      const to = pt(raw.to);
      const kind = raw.kind as SegKind;
      if (!to || !["line", "arc", "tangent_arc", "spline"].includes(kind)) return null;
      const seg: Seg = { kind, to };
      if (kind === "arc") {
        const through = pt(raw.through);
        if (!through) return null;
        seg.through = through;
      }
      if (kind === "spline") seg.via = (Array.isArray(raw.via) ? raw.via.map(pt) : []).filter((p): p is Pt => p !== null);
      segs.push(seg);
    }
    closeTo(segs, start);
    return withDims({ start, segs });
  }
  return null;
}

/** Campos del paso de boceto: `polyline` si todo son rectas, `profile` si hay curvas (con sus cotas, si las hay). */
export function contourStepFields(c: Contour): Record<string, unknown> & { op: string } {
  const r = (p: Pt) => [p[0], p[1]];
  const dimensions = c.dims?.length ? { dimensions: c.dims.map((d) => ({ kind: d.kind, refs: [...d.refs], value: d.value })) } : {};
  if (c.segs.every((s) => s.kind === "line")) {
    const pts = [c.start, ...c.segs.map((s) => s.to)];
    if (samePoint(pts[pts.length - 1], pts[0])) pts.pop();
    return { op: "polyline", points: pts.map(r), close: true, note: "dibujo", ...dimensions };
  }
  return {
    op: "profile",
    start: r(c.start),
    segments: c.segs.map((s) => ({
      kind: s.kind,
      to: r(s.to),
      ...(s.kind === "arc" && s.through ? { through: r(s.through) } : {}),
      ...(s.kind === "spline" ? { via: (s.via ?? []).map(r) } : {}),
    })),
    close: true,
    note: "dibujo",
    ...dimensions,
  };
}

/** Pasos del árbol para un cuerpo nuevo con el contorno (como `drawSteps`, pero con curvas). */
export function contourSteps(plane: DrawPlane, c: Contour, op: DrawOperation): Array<Record<string, unknown> & { op: string }> {
  const [wp, , solid] = drawSteps(plane, [c.start, c.start, c.start], op);
  return [wp, contourStepFields(c), solid];
}
