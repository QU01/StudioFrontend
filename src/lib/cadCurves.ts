// cadCurves — curvas que se insertan en el boceto: biblioteca de perfiles NACA (generados con las
// fórmulas analíticas públicas de las series de 4 y 5 dígitos) e importación de coordenadas desde
// un fichero del usuario (Selig, Lednicer, puntos `x y` / `x,y`).
//
// Módulo PURO (sin React ni DOM). Qué hay aquí:
//   · `parseNaca` / `nacaShape`: designación → puntos normalizados (cuerda 1, borde de ataque en el
//     origen), con espaciado coseno y borde de salida romo (clásico) o cerrado (coeficiente −0,1036);
//   · `parseCurveFile`: texto de un fichero (dato NO confiable: sólo se leen números finitos, con
//     topes de tamaño, líneas y puntos; nunca se ejecuta ni se manda como código);
//   · `placeShape` / `unplaceShape`: cuerda, punto de inserción, giro y espejo, y su inversa (para
//     volver a editar una curva importada sin guardar el fichero);
//   · `curveEntities`, `insertCurve`, `replaceCurve`, `curveAt`: las entidades del boceto.
//
// Representación (medida con CadQuery real, `backend/validation/cad_convencional/naca_probe.py`):
// un perfil son DOS splines (extradós del borde de salida al de ataque, intradós del de ataque al
// de salida) más, con borde de salida romo, la recta que lo cierra. Una sola spline que da la
// vuelta al borde de ataque es geométricamente igual de buena, pero el `Volume()` por defecto de
// OCC sobre la cara lateral de esa extrusión se equivoca un 11–14 %. Las entidades van `fixed`: el
// solver no las mueve (cero variables libres) y se recolocan con los parámetros de inserción.

import { dist, round6, type CurveMeta, type CurveTag, type P2, type SkEntity, type SketchContourOut, type SketchModel } from "./cadSketchModel";

// ── Forma normalizada ────────────────────────────────────────────────────────────

/** Perfil (dos caras que se tocan en el borde de ataque, en el origen) o curva genérica. */
export type CurveShape =
  | { kind: "airfoil"; upper: P2[]; lower: P2[] } // extradós BS→BA, intradós BA→BS
  | { kind: "curve"; pts: P2[]; closed: boolean };

/** Colocación en el plano del boceto. */
export interface Placement {
  chord: number;
  origin: P2;
  angle: number;
  mirror: boolean;
}

export const MIN_CHORD = 1;
export const MAX_CHORD = 1e5;
/** Puntos por cara de un NACA (con 100, `Volume()` de OCC se desvía ≤ 0,012 % del área analítica). */
export const NACA_POINT_CHOICES = [60, 100, 150] as const;
export const NACA_DEFAULT_POINTS = 100;
/** Puntos de una spline del backend (`MAX_POINTS`) y de todos los contornos de un boceto (`MAX_CONTOUR_POINTS`). */
export const MAX_SPLINE_POINTS = 500;
export const MAX_CONTOUR_POINTS = 2000;
/** Puntos por cara de un perfil importado tras aclarar (deja sitio a varios perfiles por boceto). */
export const MAX_IMPORT_SIDE = 200;

// ── NACA ──────────────────────────────────────────────────────────────────────────

export const NACA_LIBRARY = ["0006", "0009", "0012", "0015", "0018", "2412", "2415", "4412", "4415", "6412", "23012", "23015"] as const;

/**
 * Línea media estándar (sin reflexión) de la serie de 5 dígitos para c_l de diseño 0,3: `m` y `k1`
 * por posición de la flecha máxima (P = 1…5 ⇒ 5 %…25 %). Tabla publicada (Abbott y von Doenhoff);
 * `m` cumple p = m·(1 − √(m/3)), lo comprueba `cadCurves.check.ts`.
 */
export const NACA5_CAMBER: Record<number, { m: number; k1: number }> = {
  1: { m: 0.058, k1: 361.4 },
  2: { m: 0.126, k1: 51.64 },
  3: { m: 0.2025, k1: 15.957 },
  4: { m: 0.29, k1: 6.643 },
  5: { m: 0.391, k1: 3.23 },
};

export type NacaSpec =
  | { series: 4; code: string; m: number; p: number; t: number }
  | { series: 5; code: string; cl: number; P: number; t: number };

export type NacaError = "formato" | "reflejo" | "posicion" | "espesor" | "flecha";

/** `2412`, `NACA 2412`, `naca23012` → designación; la serie de 5 dígitos sólo estándar (tercer dígito 0). */
export function parseNaca(text: string): NacaSpec | { error: NacaError } {
  const code = text.trim().replace(/^naca[\s-]*/i, "").replace(/\s+/g, "");
  if (/^\d{4}$/.test(code)) {
    const m = Number(code[0]) / 100;
    const p = Number(code[1]) / 10;
    const t = Number(code.slice(2)) / 100;
    if (t <= 0 || t > 0.4) return { error: "espesor" };
    if ((m > 0) !== (p > 0)) return { error: "flecha" };
    return { series: 4, code, m, p, t };
  }
  if (/^\d{5}$/.test(code)) {
    const L = Number(code[0]);
    const P = Number(code[1]);
    const Q = Number(code[2]);
    const t = Number(code.slice(3)) / 100;
    if (Q !== 0) return { error: "reflejo" };
    if (L < 1 || P < 1 || P > 5) return { error: "posicion" };
    if (t <= 0 || t > 0.4) return { error: "espesor" };
    return { series: 5, code, cl: (3 * L) / 20, P, t };
  }
  return { error: "formato" };
}

/** Semiespesor (cuerda 1) de la distribución NACA de 4 dígitos. */
export function nacaThickness(t: number, x: number, closedTe: boolean): number {
  const a4 = closedTe ? -0.1036 : -0.1015;
  return 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 + a4 * x ** 4);
}

/** Línea media y su pendiente en `x` (cuerda 1). */
export function nacaCamber(spec: NacaSpec, x: number): { yc: number; dyc: number } {
  if (spec.series === 4) {
    const { m, p } = spec;
    if (m === 0 || p === 0) return { yc: 0, dyc: 0 };
    if (x < p) return { yc: (m / (p * p)) * (2 * p * x - x * x), dyc: ((2 * m) / (p * p)) * (p - x) };
    return { yc: (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x), dyc: ((2 * m) / (1 - p) ** 2) * (p - x) };
  }
  const { m, k1 } = NACA5_CAMBER[spec.P];
  const s = spec.cl / 0.3;
  if (x < m) return { yc: ((s * k1) / 6) * (x ** 3 - 3 * m * x * x + m * m * (3 - m) * x), dyc: ((s * k1) / 6) * (3 * x * x - 6 * m * x + m * m * (3 - m)) };
  return { yc: ((s * k1 * m ** 3) / 6) * (1 - x), dyc: (-s * k1 * m ** 3) / 6 };
}

/** Perfil normalizado: `n` vanos por cara con espaciado coseno; el espesor, perpendicular a la línea media. */
export function nacaShape(spec: NacaSpec, n: number, closedTe: boolean): CurveShape & { kind: "airfoil" } {
  const up: P2[] = [];
  const lo: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 - Math.cos((Math.PI * i) / n)) / 2;
    const yt = nacaThickness(spec.t, x, closedTe);
    const { yc, dyc } = nacaCamber(spec, x);
    const th = Math.atan(dyc);
    up.push([x - yt * Math.sin(th), yc + yt * Math.cos(th)]);
    lo.push([x + yt * Math.sin(th), yc - yt * Math.cos(th)]);
  }
  up[0] = [0, 0];
  lo[0] = [0, 0];
  if (closedTe) lo[n] = [up[n][0], up[n][1]];
  return { kind: "airfoil", upper: up.reverse(), lower: lo };
}

// ── Ficheros ──────────────────────────────────────────────────────────────────────

export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_FILE_LINES = 20000;
export const MAX_FILE_POINTS = 5000;

export type CurveFileError = "tamano" | "lineas" | "numero" | "sin_puntos" | "pocos_puntos" | "demasiados" | "degenerado" | "lednicer";

export type CurveFileResult =
  | { ok: true; shape: CurveShape; title: string | null; format: "selig" | "lednicer" | "points"; read: number; kept: number }
  | { ok: false; error: CurveFileError; line?: number };

const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Lee las coordenadas de un fichero de texto. Formatos:
 *  · Selig: un título y los puntos del borde de salida por el extradós al de ataque y de vuelta por
 *    el intradós (se parte en el punto de x mínima);
 *  · Lednicer: título, una línea con los puntos de cada cara (`61. 61.`) y las dos caras del borde
 *    de ataque al de salida;
 *  · puntos `x y`, `x,y` o `x;y` (txt/csv), con cabecera opcional: si dan la vuelta a un borde de
 *    ataque como un Selig se leen como perfil; si no, como una curva (cerrada si acaba donde empieza).
 * Las líneas vacías y las que empiezan por `#` o `%` se saltan; tras el primer punto, una línea que
 * no son dos números finitos es un error (con su número de línea).
 */
export function parseCurveFile(text: string, bytes = text.length): CurveFileResult {
  if (bytes > MAX_FILE_BYTES || text.length > MAX_FILE_BYTES) return { ok: false, error: "tamano" };
  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  if (lines.length > MAX_FILE_LINES) return { ok: false, error: "lineas" };
  let title: string | null = null;
  const pts: P2[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("%")) continue;
    const tok = raw.split(/[\s,;]+/).filter(Boolean);
    const numeric = tok.length === 2 && NUM_RE.test(tok[0]) && NUM_RE.test(tok[1]);
    if (!numeric) {
      if (pts.length) return { ok: false, error: "numero", line: i + 1 };
      if (title === null) title = raw.slice(0, 80);
      continue;
    }
    const p: P2 = [Number(tok[0]), Number(tok[1])];
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 1e6 || Math.abs(p[1]) > 1e6) return { ok: false, error: "numero", line: i + 1 };
    pts.push(p);
    if (pts.length > MAX_FILE_POINTS) return { ok: false, error: "demasiados" };
  }
  if (!pts.length) return { ok: false, error: "sin_puntos" };
  const read = pts.length;
  // Lednicer: la primera «coordenada» son los recuentos de cada cara.
  const [c0, c1] = pts[0];
  // (enteros ≥ 3 y mayores que cualquier coordenada que les sigue: un fichero de puntos en mm que
  // empiece en (10, 20) no se confunde con una cabecera)
  const restMax = pts.length > 1 ? Math.max(...pts.slice(1).map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])))) : Infinity;
  if (c0 >= 3 && c1 >= 3 && Number.isInteger(c0) && Number.isInteger(c1) && c0 > restMax && c1 > restMax) {
    // Los recuentos no cuadran con los puntos: cabecera de Lednicer con datos de menos o de más.
    if (c0 + c1 !== pts.length - 1) return { ok: false, error: "lednicer" };
    const up = pts.slice(1, 1 + c0);
    const lo = pts.slice(1 + c0);
    if (dist(up[0], lo[0]) > 1e-9) lo.unshift([up[0][0], up[0][1]]);
    return finishAirfoil(up.reverse(), lo, title, "lednicer", read);
  }
  const n = pts.length;
  let k = 0;
  for (let i = 1; i < n; i++) if (pts[i][0] < pts[k][0]) k = i;
  const xs = pts.map((p) => p[0]);
  const xmin = Math.min(...xs);
  const xmax = Math.max(...xs);
  const span = xmax - xmin;
  if (k > 0 && k < n - 1 && span > 0 && pts[0][0] >= xmin + 0.9 * span && pts[n - 1][0] >= xmin + 0.9 * span) {
    return finishAirfoil(pts.slice(0, k + 1), pts.slice(k), title, "selig", read);
  }
  return finishCurve(pts, title, read);
}

function dedupe(pts: P2[], tol: number): P2[] {
  return pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > tol);
}

/** Aclara a `max` puntos conservando los extremos y el espaciado del fichero (índices equiespaciados). */
export function thin(pts: P2[], max: number): P2[] {
  if (pts.length <= max) return pts;
  const out: P2[] = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.round((i * (pts.length - 1)) / (max - 1))]);
  return out;
}

function finishAirfoil(upper: P2[], lower: P2[], title: string | null, format: "selig" | "lednicer", read: number): CurveFileResult {
  // Normalización: borde de ataque (punto común) al origen y cuerda (anchura en x) a 1, sin girar.
  const le = upper[upper.length - 1];
  const all = [...upper, ...lower];
  const span = Math.max(...all.map((p) => p[0])) - Math.min(...all.map((p) => p[0]));
  if (!(span > 1e-12)) return { ok: false, error: "degenerado" };
  const norm = (p: P2): P2 => [(p[0] - le[0]) / span, (p[1] - le[1]) / span];
  let up = dedupe(upper.map(norm), 1e-9);
  let lo = dedupe(lower.map(norm), 1e-9);
  // El extradós es la cara de arriba: si el fichero va al revés, se cambian.
  const mean = (ps: P2[]) => ps.reduce((s, p) => s + p[1], 0) / ps.length;
  if (mean(up) < mean(lo)) [up, lo] = [[...lo].reverse(), [...up].reverse()];
  up = thin(up, MAX_IMPORT_SIDE);
  lo = thin(lo, MAX_IMPORT_SIDE);
  if (up.length < 3 || lo.length < 3) return { ok: false, error: "pocos_puntos" };
  up[up.length - 1] = [0, 0];
  lo[0] = [0, 0];
  if (dist(up[0], lo[lo.length - 1]) <= 1e-6) lo[lo.length - 1] = [up[0][0], up[0][1]];
  return { ok: true, shape: { kind: "airfoil", upper: up, lower: lo }, title, format, read, kept: up.length + lo.length - 1 };
}

function finishCurve(pts: P2[], title: string | null, read: number): CurveFileResult {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (!(size > 1e-12)) return { ok: false, error: "degenerado" };
  const o = pts[0];
  let q = dedupe(pts.map((p): P2 => [(p[0] - o[0]) / size, (p[1] - o[1]) / size]), 1e-9);
  const closed = q.length >= 4 && dist(q[0], q[q.length - 1]) <= 1e-6;
  if (closed) q[q.length - 1] = [0, 0];
  q = thin(q, MAX_SPLINE_POINTS - 100);
  if (q.length < (closed ? 4 : 3)) return { ok: false, error: "pocos_puntos" };
  return { ok: true, shape: { kind: "curve", pts: q, closed }, title, format: "points", read, kept: q.length };
}

// ── Colocación ────────────────────────────────────────────────────────────────────

function place(p: P2, pl: Placement): P2 {
  const a = (pl.angle * Math.PI) / 180;
  const x = p[0] * pl.chord;
  const y = (pl.mirror ? -p[1] : p[1]) * pl.chord;
  return [pl.origin[0] + x * Math.cos(a) - y * Math.sin(a), pl.origin[1] + x * Math.sin(a) + y * Math.cos(a)];
}

function unplace(p: P2, pl: Placement): P2 {
  const a = (-pl.angle * Math.PI) / 180;
  const dx = p[0] - pl.origin[0];
  const dy = p[1] - pl.origin[1];
  const x = (dx * Math.cos(a) - dy * Math.sin(a)) / pl.chord;
  const y = (dx * Math.sin(a) + dy * Math.cos(a)) / pl.chord;
  return [x, pl.mirror ? -y : y];
}

export function placeShape(s: CurveShape, pl: Placement): CurveShape {
  return s.kind === "airfoil" ? { kind: "airfoil", upper: s.upper.map((p) => place(p, pl)), lower: s.lower.map((p) => place(p, pl)) } : { kind: "curve", pts: s.pts.map((p) => place(p, pl)), closed: s.closed };
}

export function unplaceShape(s: CurveShape, pl: Placement): CurveShape {
  return s.kind === "airfoil" ? { kind: "airfoil", upper: s.upper.map((p) => unplace(p, pl)), lower: s.lower.map((p) => unplace(p, pl)) } : { kind: "curve", pts: s.pts.map((p) => unplace(p, pl)), closed: s.closed };
}

export type PlacementError = "cuerda" | "origen" | "angulo";

export function checkPlacement(pl: Placement): PlacementError | null {
  if (!Number.isFinite(pl.chord) || pl.chord < MIN_CHORD || pl.chord > MAX_CHORD) return "cuerda";
  if (!pl.origin.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)) return "origen";
  if (!Number.isFinite(pl.angle) || Math.abs(pl.angle) > 360) return "angulo";
  return null;
}

// ── Entidades del boceto ─────────────────────────────────────────────────────────

/** Entidades (sin ids) de una forma ya colocada: [extradós, intradós, borde de salida romo] o [curva]. */
function shapeParts(s: CurveShape): Array<Pick<SkEntity, "kind" | "pts" | "a" | "b">> {
  if (s.kind === "curve") return [{ kind: "spline", pts: s.pts }];
  const parts: Array<Pick<SkEntity, "kind" | "pts" | "a" | "b">> = [
    { kind: "spline", pts: s.upper },
    { kind: "spline", pts: s.lower },
  ];
  const teU = s.upper[0];
  const teL = s.lower[s.lower.length - 1];
  if (dist(teU, teL) > 1e-9) parts.push({ kind: "line", a: teL, b: teU });
  return parts;
}

/** Vista previa (ids `pv*`): lo que se insertaría, sin tocar el boceto. */
export function curvePreview(shape: CurveShape, pl: Placement): SkEntity[] {
  return shapeParts(placeShape(shape, pl)).map((p, i) => ({ id: `pv${i}`, ...p }));
}

function freshId(taken: Set<string>, prefix: string): string {
  for (let i = 1; ; i++) {
    const id = `${prefix}${i}`;
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

function freshGroup(m: SketchModel): string {
  const used = new Set(m.entities.map((e) => e.curve?.group).filter(Boolean));
  for (let i = 1; ; i++) if (!used.has(`cv${i}`)) return `cv${i}`;
}

/** Inserta la curva colocada como entidades fijas (el solver no las mueve). */
export function insertCurve(m: SketchModel, shape: CurveShape, pl: Placement, meta: Omit<CurveMeta, keyof Placement>): { model: SketchModel; ids: string[] } {
  const parts = shapeParts(placeShape(shape, pl));
  const taken = new Set(m.entities.map((e) => e.id));
  const group = freshGroup(m);
  const fullMeta: CurveMeta = { ...meta, chord: pl.chord, origin: [pl.origin[0], pl.origin[1]], angle: pl.angle, mirror: pl.mirror };
  const ents: SkEntity[] = parts.map((p, part) => ({
    id: freshId(taken, p.kind === "line" ? "l" : "s"),
    ...p,
    fixed: true,
    curve: { group, part, parts: parts.length, ...(part === 0 ? { meta: fullMeta } : {}) },
  }));
  return { model: { ...m, entities: [...m.entities, ...ents] }, ids: ents.map((e) => e.id) };
}

/**
 * Recoloca (o cambia) la curva del grupo `group` conservando los ids de las partes que siguen (sus
 * restricciones y cotas siguen valiendo); la parte que desaparece (el borde de salida al pasar a
 * cerrado) se borra con lo que la nombraba.
 */
export function replaceCurve(m: SketchModel, group: string, shape: CurveShape, pl: Placement, meta: Omit<CurveMeta, keyof Placement>): { model: SketchModel; ids: string[] } {
  const old = m.entities.filter((e) => e.curve?.group === group).sort((a, b) => a.curve!.part - b.curve!.part);
  if (!old.length) return insertCurve(m, shape, pl, meta);
  const parts = shapeParts(placeShape(shape, pl));
  const fullMeta: CurveMeta = { ...meta, chord: pl.chord, origin: [pl.origin[0], pl.origin[1]], angle: pl.angle, mirror: pl.mirror };
  const taken = new Set(m.entities.map((e) => e.id));
  const ids: string[] = [];
  const next = new Map<string, SkEntity>();
  parts.forEach((p, part) => {
    const prev = old.find((e) => e.curve!.part === part && e.kind === p.kind);
    const id = prev ? prev.id : freshId(taken, p.kind === "line" ? "l" : "s");
    ids.push(id);
    next.set(id, { id, ...p, fixed: true, ...(prev?.construction ? { construction: true } : {}), curve: { group, part, parts: parts.length, ...(part === 0 ? { meta: fullMeta } : {}) } });
  });
  const gone = new Set(old.map((e) => e.id).filter((id) => !next.has(id)));
  const touches = (refs: string[]) => refs.some((r) => gone.has(r.split(".")[0]));
  const entities = m.entities.filter((e) => !gone.has(e.id)).map((e) => next.get(e.id) ?? e);
  for (const id of ids) if (!m.entities.some((e) => e.id === id)) entities.push(next.get(id)!);
  return {
    model: { ...m, entities, constraints: m.constraints.filter((c) => !touches(c.refs)), dimensions: m.dimensions.filter((d) => !touches(d.refs)) },
    ids,
  };
}

/** Curva (completa) a la que pertenece la entidad `id`: su grupo, colocación y forma normalizada. */
export function curveAt(m: SketchModel, id: string): { group: string; meta: CurveMeta; ids: string[]; shape: CurveShape } | null {
  const tag: CurveTag | undefined = m.entities.find((e) => e.id === id)?.curve;
  if (!tag) return null;
  const list = m.entities.filter((e) => e.curve?.group === tag.group).sort((a, b) => a.curve!.part - b.curve!.part);
  const meta = list[0]?.curve?.meta;
  if (!meta || list.length !== tag.parts || list.some((e, i) => e.curve!.part !== i)) return null;
  const pl: Placement = { chord: meta.chord, origin: meta.origin, angle: meta.angle, mirror: meta.mirror };
  let shape: CurveShape | null = null;
  if (list[0].kind === "spline" && list.length >= 2 && list[1].kind === "spline") shape = unplaceShape({ kind: "airfoil", upper: list[0].pts ?? [], lower: list[1].pts ?? [] }, pl);
  else if (list[0].kind === "spline" && list.length === 1) {
    const pts = list[0].pts ?? [];
    shape = unplaceShape({ kind: "curve", pts, closed: pts.length >= 4 && dist(pts[0], pts[pts.length - 1]) <= 1e-9 * Math.max(1, meta.chord) }, pl);
  }
  return shape ? { group: tag.group, meta, ids: list.map((e) => e.id), shape } : null;
}

/** Puntos de los contornos tal como los cuenta el backend (`SketchContour.n_points`). */
export function contourPointTotal(contours: readonly SketchContourOut[]): number {
  return contours.reduce((n, c) => n + (c.kind === "circle" ? 1 : 1 + c.segments.reduce((k, s) => k + 1 + (s.via?.length ?? 0) + (s.through ? 1 : 0), 0)), 0);
}

/** Puntos que añadiría la forma (las splines cuentan sus puntos interiores como `via`). */
export function shapePointCount(s: CurveShape): number {
  return shapeParts(s).reduce((n, p) => n + (p.kind === "line" ? 1 : (p.pts?.length ?? 1) - 1), 0) + 1;
}

/** Nombre corto de una curva insertada (para el panel). */
export function curveLabel(meta: Pick<CurveMeta, "source" | "name">): string {
  return meta.source === "naca" ? `NACA ${meta.name}` : meta.name;
}

export const fmtCurve = (v: number): string => String(round6(Math.round(v * 1e4) / 1e4));
