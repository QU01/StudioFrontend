// femConditionGlyphs — símbolos 3D de las condiciones de un caso `fem-solve/1.0` sobre la malla.
//
//   · empotramiento: pirámides con el vértice sobre la cara, repartidas por ella
//   · simetría: pares de discos finos apoyados en la cara (un «rodillo»)
//   · desplazamiento impuesto: una flecha por componente fijada (cero ⇒ tope: línea con bola);
//     con sistema local, las flechas siguen sus ejes (u1..u3) o radial/tangencial/axial (ur/ut/ua)
//   · apoyo cilíndrico: el eje (explícito, del sistema o ajustado a la cara) como línea y, sobre la
//     cara, una marca por dirección fija: pirámides = radial, barras = tangencial, líneas con bola = axial
//   · sistema de coordenadas local: tríada de ejes en su origen (cilíndrico: eje, radial y aro)
//   · pines de la estabilización automática: puntos pequeños en los nodos fijados
//   · presión: flechas normales a la cara, hacia dentro si comprime; longitud ∝ |presión|
//   · fuerza: una flecha en el centroide de la cara con la dirección de su vector
//   · gravedad: una flecha global que llega al cuerpo desde fuera
//   · temperatura impuesta (térmico): esferas sobre la cara
//   · flujo de calor (térmico): flechas normales a la cara, hacia dentro si el calor entra
//   · convección (térmico): zigzag normal a la cara (el fluido que la lame)
//   (la condición adiabática no se dibuja: es la ausencia de condición)
//
// Todo en coordenadas de la malla (SI, igual que el eje de giro). El constructor es puro salvo por
// la lectura de los tokens CSS del tema; el que lo llama es dueño del grupo devuelto (`dispose`).

import * as THREE from "three";
import { DISPLACEMENT_KEYS, displacementFamily, leastAlignedAxis, systemOf, type FemCoordinateSystem, type FemLoad, type FemSupport,
  type FemThermalBC, type Vec3 } from "@/lib/fem";
import type { MeshPreview } from "@/lib/meshing";

export interface ConditionSet {
  supports: FemSupport[];
  loads: FemLoad[];
  gravity: [number, number, number] | null;
  /** Condiciones del análisis térmico (vacío o ausente en estático y modal). */
  thermal?: FemThermalBC[];
  /** Sistemas de coordenadas locales (SI): se dibujan como tríadas y orientan los apoyos que los usan. */
  systems?: FemCoordinateSystem[];
  /** Nodos fijados por la estabilización automática de la última corrida (SI), si procede. */
  pins?: Vec3[];
}

export type GlyphKind = "fixed" | "symmetry" | "displacement" | "cylindrical" | "system" | "stabilization"
  | "pressure" | "force" | "gravity" | "temperature" | "heat_flux" | "convection";
// `normal_force` se dibuja con el glifo `pressure` (flechas normales a la superficie).

/** Token CSS del tema y valor de respaldo de cada símbolo (la leyenda usa los mismos). */
export const GLYPH_TOKENS: Record<GlyphKind, [string, string]> = {
  fixed: ["--electric", "#3AA0FF"],
  symmetry: ["--cyan", "#5CC8E8"],
  displacement: ["--success", "#22C55E"],
  cylindrical: ["--electric", "#3AA0FF"],
  system: ["--ink-muted", "#B0BEC5"],
  stabilization: ["--warning", "#F59E0B"],
  pressure: ["--warning", "#F59E0B"],
  force: ["--error", "#EF4444"],
  gravity: ["--ink-muted", "#B0BEC5"],
  temperature: ["--error", "#EF4444"],
  heat_flux: ["--warning", "#F59E0B"],
  convection: ["--cyan", "#5CC8E8"],
};

function token(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

interface Tri { c: THREE.Vector3; n: THREE.Vector3; area: number; v: THREE.Vector3[] }
interface Face { tris: Tri[]; centroid: THREE.Vector3; normal: THREE.Vector3 }

/** +1 si los triángulos están orientados hacia fuera (volumen con signo positivo), −1 si no. */
function outwardSign(preview: MeshPreview): number {
  let vol = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const g of preview.groups) {
    for (const [i, j, k] of g.triangles) {
      a.set(...preview.points[i]);
      b.set(...preview.points[j]);
      c.set(...preview.points[k]);
      vol += a.dot(b.clone().cross(c));
    }
  }
  return vol < 0 ? -1 : 1;
}

function faceOf(preview: MeshPreview, group: string, sign: number): Face | null {
  const wanted = new Set(group.split("+"));
  const tris: Tri[] = [];
  const centroid = new THREE.Vector3();
  const normal = new THREE.Vector3();
  let total = 0;
  for (const g of preview.groups) {
    if (!wanted.has(g.name) && !(g.selection && wanted.has(g.selection))) continue;
    for (const [i, j, k] of g.triangles) {
      const a = new THREE.Vector3(...preview.points[i]);
      const b = new THREE.Vector3(...preview.points[j]);
      const c = new THREE.Vector3(...preview.points[k]);
      const cross = b.clone().sub(a).cross(c.clone().sub(a));
      const area = cross.length() / 2;
      if (area <= 0) continue;
      const n = cross.multiplyScalar(sign / (2 * area));
      const v = [a.clone(), b.clone(), c.clone()];
      const ctr = a.add(b).add(c).multiplyScalar(1 / 3);
      tris.push({ c: ctr, n, area, v });
      centroid.addScaledVector(ctr, area);
      normal.addScaledVector(n, area);
      total += area;
    }
  }
  if (!tris.length || total <= 0) return null;
  return { tris, centroid: centroid.multiplyScalar(1 / total), normal: normal.normalize() };
}

/** Hasta `max` triángulos repartidos de forma uniforme por la lista. */
function samples(face: Face, max: number): Tri[] {
  if (face.tris.length <= max) return face.tris;
  return Array.from({ length: max }, (_, i) => face.tris[Math.floor(((i + 0.5) * face.tris.length) / max)]);
}

function arrow(dir: THREE.Vector3, origin: THREE.Vector3, length: number, color: string): THREE.ArrowHelper {
  const a = new THREE.ArrowHelper(dir.clone().normalize(), origin, length, new THREE.Color(color), length * 0.32, length * 0.18);
  a.renderOrder = 15;
  for (const m of [a.line.material, a.cone.material] as THREE.Material[]) {
    m.depthTest = false;
    m.depthWrite = false;
    m.transparent = true;
  }
  return a;
}

function basic(color: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color), depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 });
}

const UP = new THREE.Vector3(0, 1, 0);
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

/** Base ortonormal (e1, e2, e3) de un sistema cartesiano como la construye el solver; null si el eje es nulo o x_axis degenera. */
export function cartesianBasis(cs: FemCoordinateSystem): [THREE.Vector3, THREE.Vector3, THREE.Vector3] | null {
  const e3 = new THREE.Vector3(...cs.axis);
  if (e3.lengthSq() < 1e-24) return null;
  e3.normalize();
  const raw = new THREE.Vector3(...(cs.x_axis ?? leastAlignedAxis(cs.axis)));
  const e1 = raw.addScaledVector(e3, -raw.dot(e3));
  if (e1.lengthSq() < 1e-18) return null;
  e1.normalize();
  return [e1, e3.clone().cross(e1), e3];
}

/** Radial, tangencial (eje × radial) y axial en un punto respecto a un eje; null si el punto está sobre el eje. */
function cylindricalDirs(point: THREE.Vector3, origin: THREE.Vector3, axis: THREE.Vector3): [THREE.Vector3, THREE.Vector3, THREE.Vector3] | null {
  const a = axis.clone().normalize();
  const radial = point.clone().sub(origin);
  radial.addScaledVector(a, -radial.dot(a));
  if (radial.lengthSq() < 1e-18) return null;
  radial.normalize();
  return [radial, a.clone().cross(radial), a];
}

/** Autovalores/autovectores de una matriz simétrica 3×3 (Jacobi), ordenados de menor a mayor autovalor. */
function symmetricEigen(m: number[][]): { values: number[]; vectors: THREE.Vector3[] } {
  const a = m.map((r) => [...r]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
    if (off < 1e-14) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p];
        const akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k];
        const aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p];
        const vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq;
        v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => new THREE.Vector3(v[0][i], v[1][i], v[2][i])) };
}

/** Resuelve A x = b (3×3, Cramer); null si es singular. */
function solve3(A: number[][], b: number[]): number[] | null {
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(A);
  if (Math.abs(d) < 1e-300) return null;
  return [0, 1, 2].map((col) => det(A.map((row, i) => row.map((x, j) => (j === col ? b[i] : x)))) / d);
}

interface FittedAxis { origin: THREE.Vector3; axis: THREE.Vector3 }

/**
 * Eje aproximado de una cara cilíndrica a partir de las normales (autovector de menor autovalor de
 * Σ A·n·nᵀ) y de un círculo de Kåsa sobre los centroides proyectados. Es la ayuda visual del visor
 * (el solver ajusta con todos los nodos): null si la cara no parece un cilindro (plano, esfera, arco
 * muy corto).
 */
function fitCylinderAxis(face: Face): FittedAxis | null {
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const t of face.tris) {
    const n = [t.n.x, t.n.y, t.n.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += t.area * n[i] * n[j];
  }
  const trace = m[0][0] + m[1][1] + m[2][2];
  if (trace <= 0) return null;
  const { values, vectors } = symmetricEigen(m);
  if (values[0] / trace > 0.03 || values[1] / trace < 0.1) return null;
  const axis = vectors[0].clone().normalize();
  const u = vectors[1].clone();
  const w = axis.clone().cross(u).normalize();
  const mean = new THREE.Vector3();
  for (const t of face.tris) mean.add(t.c);
  mean.multiplyScalar(1 / face.tris.length);
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sr = 0, sxr = 0, syr = 0;
  for (const t of face.tris) {
    const d = t.c.clone().sub(mean);
    const x = d.dot(u);
    const y = d.dot(w);
    const r = x * x + y * y;
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sr += r; sxr += x * r; syr += y * r;
  }
  const sol = solve3([[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, face.tris.length]], [-sxr, -syr, -sr]);
  if (!sol) return null;
  const cx = -sol[0] / 2;
  const cy = -sol[1] / 2;
  const r2 = cx * cx + cy * cy - sol[2];
  if (!Number.isFinite(r2) || r2 <= 0) return null;
  const spread = Math.max(...face.tris.map((t) => t.c.distanceTo(mean)), 1e-12);
  if (Math.sqrt(r2) > 100 * spread) return null;
  return { origin: mean.clone().addScaledVector(u, cx).addScaledVector(w, cy), axis };
}

/** Los dos extremos de un eje que cubre la cara (más un margen) para dibujarlo. */
function axisSegment(face: Face, origin: THREE.Vector3, axis: THREE.Vector3, margin: number): [THREE.Vector3, THREE.Vector3] {
  const a = axis.clone().normalize();
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of face.tris) {
    for (const p of t.v) {
      const s = p.clone().sub(origin).dot(a);
      lo = Math.min(lo, s);
      hi = Math.max(hi, s);
    }
  }
  return [origin.clone().addScaledVector(a, lo - margin), origin.clone().addScaledVector(a, hi + margin)];
}

export function buildConditionGlyphs(preview: MeshPreview, set: ConditionSet): THREE.Group {
  const group = new THREE.Group();
  group.name = "fem-condition-glyphs";
  const box = new THREE.Box3();
  for (const g of preview.groups) for (const tri of g.triangles) for (const n of tri) box.expandByPoint(new THREE.Vector3(...preview.points[n]));
  if (box.isEmpty()) return group;
  const diag = Math.max(box.getSize(new THREE.Vector3()).length(), 1e-9);
  const L = diag * 0.07;
  const sign = outwardSign(preview);
  const color = (kind: GlyphKind) => token(...GLYPH_TOKENS[kind]);
  const add = (o: THREE.Object3D) => { o.renderOrder = o.renderOrder || 15; group.add(o); };

  const isNormal = (l: { type: string }) => l.type === "pressure" || l.type === "normal_force";
  const maxPressure = Math.max(...set.loads.filter((l) => l.type === "pressure").map((l) => Math.abs(l.value ?? 0)), 0) || 1;
  const maxNormal = Math.max(...set.loads.filter((l) => l.type === "normal_force").map((l) => Math.abs(l.value ?? 0)), 0) || 1;
  const maxForce = Math.max(...set.loads.filter((l) => l.type === "force" && l.vector).map((l) => Math.hypot(...(l.vector as number[]))), 0) || 1;

  for (const s of set.supports) {
    const face = faceOf(preview, s.group, sign);
    if (!face) continue;
    if (s.type === "fixed") {
      const geom = new THREE.ConeGeometry(L * 0.22, L * 0.5, 3);
      const mat = basic(color("fixed"));
      for (const t of samples(face, 10)) {
        const m = new THREE.Mesh(geom, mat);
        m.quaternion.setFromUnitVectors(UP, t.n.clone().negate());
        m.position.copy(t.c).addScaledVector(t.n, L * 0.25);
        add(m);
      }
    } else if (s.type === "symmetry") {
      const geom = new THREE.CylinderGeometry(L * 0.2, L * 0.2, L * 0.04, 16);
      const mat = basic(color("symmetry"));
      for (const t of samples(face, 8)) {
        for (const gap of [0.05, 0.16]) {
          const m = new THREE.Mesh(geom, mat);
          m.quaternion.setFromUnitVectors(UP, t.n);
          m.position.copy(t.c).addScaledVector(t.n, L * gap);
          add(m);
        }
      }
    } else if (s.type === "cylindrical") {
      const cs = systemOf(s, set.systems);
      let frame: FittedAxis | null = null;
      if (cs) frame = { origin: new THREE.Vector3(...cs.origin), axis: new THREE.Vector3(...cs.axis) };
      else if (s.axis_origin && s.axis_direction) frame = { origin: new THREE.Vector3(...s.axis_origin), axis: new THREE.Vector3(...s.axis_direction) };
      else frame = fitCylinderAxis(face);
      const mat = basic(color("cylindrical"));
      const line = new THREE.LineBasicMaterial({ color: new THREE.Color(color("cylindrical")), depthTest: false, transparent: true });
      if (!frame || frame.axis.lengthSq() < 1e-24) {
        // Sin eje utilizable (cara no cilíndrica o eje nulo): sólo se marca la cara como apoyada.
        const geom = new THREE.ConeGeometry(L * 0.22, L * 0.5, 3);
        for (const t of samples(face, 10)) {
          const m = new THREE.Mesh(geom, mat);
          m.quaternion.setFromUnitVectors(UP, t.n.clone().negate());
          m.position.copy(t.c).addScaledVector(t.n, L * 0.25);
          add(m);
        }
        continue;
      }
      const axis = frame.axis.clone().normalize();
      const [a0, a1] = axisSegment(face, frame.origin, axis, L * 0.6);
      const axisLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a0, a1]), line);
      axisLine.renderOrder = 15;
      add(axisLine);
      const cone = new THREE.ConeGeometry(L * 0.2, L * 0.45, 3);
      const ball = new THREE.SphereGeometry(L * 0.07, 10, 6);
      for (const t of samples(face, 8)) {
        const dirs = cylindricalDirs(t.c, frame.origin, axis);
        const normal = t.n;
        if (dirs && (s.radial ?? "fixed") === "fixed") {
          const m = new THREE.Mesh(cone, mat);
          m.quaternion.setFromUnitVectors(UP, normal.clone().negate());
          m.position.copy(t.c).addScaledVector(normal, L * 0.22);
          add(m);
        }
        if (dirs && (s.tangential ?? "fixed") === "fixed") {
          const [p0, p1] = [-1, 1].map((k) => t.c.clone().addScaledVector(dirs[1], k * L * 0.35).addScaledVector(normal, L * 0.05));
          const bar = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p0, p1]), line);
          bar.renderOrder = 15;
          add(bar);
        }
        if ((s.axial ?? "fixed") === "fixed") {
          const [p0, p1] = [-1, 1].map((k) => t.c.clone().addScaledVector(axis, k * L * 0.35).addScaledVector(normal, L * 0.05));
          const tick = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p0, p1]), line);
          tick.renderOrder = 15;
          add(tick);
          const b = new THREE.Mesh(ball, mat);
          b.position.copy(t.c).addScaledVector(normal, L * 0.05);
          add(b);
        }
      }
    } else {
      // Componentes impuestas con su dirección: globales, ejes del sistema (u1..u3) o radial/tangencial/axial (ur/ut/ua).
      const family = displacementFamily(s, set.systems);
      const cs = systemOf(s, set.systems);
      let dirs: (THREE.Vector3 | null)[] = AXES;
      if (family === "cartesian") dirs = (cs && cartesianBasis(cs)) ?? [null, null, null];
      else if (family === "cylindrical") {
        const frame = cs ? cylindricalDirs(face.centroid, new THREE.Vector3(...cs.origin), new THREE.Vector3(...cs.axis)) : null;
        dirs = frame ?? [null, null, cs && new THREE.Vector3(...cs.axis).lengthSq() > 1e-24 ? new THREE.Vector3(...cs.axis).normalize() : null];
      }
      const comps = DISPLACEMENT_KEYS[family].map((k) => s[k]);
      comps.forEach((v, axis) => {
        if (v === null || v === undefined) return;
        const dir = dirs[axis];
        if (!dir) return;
        if (v === 0) {
          const geom = new THREE.BufferGeometry().setFromPoints([
            face.centroid.clone().addScaledVector(dir, -L * 0.7), face.centroid.clone().addScaledVector(dir, L * 0.7),
          ]);
          const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: new THREE.Color(color("displacement")), depthTest: false, transparent: true }));
          line.renderOrder = 15;
          add(line);
          const ball = new THREE.Mesh(new THREE.SphereGeometry(L * 0.08, 12, 8), basic(color("displacement")));
          ball.position.copy(face.centroid);
          add(ball);
        } else {
          add(arrow(dir.clone().multiplyScalar(Math.sign(v)), face.centroid, L * 1.4, color("displacement")));
        }
      });
    }
  }

  for (const l of set.loads) {
    const face = faceOf(preview, l.group, sign);
    if (!face) continue;
    if (isNormal(l)) {
      const p = l.value ?? 0;
      if (!p) continue;
      const len = L * (0.5 + 1.0 * (Math.abs(p) / (l.type === "pressure" ? maxPressure : maxNormal)));
      for (const t of samples(face, 10)) {
        // Presión positiva = compresión: la flecha entra y su punta toca la cara.
        if (p > 0) add(arrow(t.n.clone().negate(), t.c.clone().addScaledVector(t.n, len), len, color("pressure")));
        else add(arrow(t.n, t.c, len, color("pressure")));
      }
    } else if (l.vector) {
      const v = new THREE.Vector3(...l.vector);
      const mag = v.length();
      if (mag <= 0) continue;
      const len = L * (0.9 + 1.1 * (mag / maxForce));
      const dir = v.clone().normalize();
      // Si empuja hacia dentro, la punta toca el centroide; si tira hacia fuera, nace en él.
      add(arrow(dir, dir.dot(face.normal) > 0 ? face.centroid : face.centroid.clone().addScaledVector(dir, -len), len, color("force")));
    }
  }

  const maxFlux = Math.max(...(set.thermal ?? []).filter((b) => b.type === "heat_flux").map((b) => Math.abs(b.flux ?? 0)), 0) || 1;
  for (const b of set.thermal ?? []) {
    if (b.type === "adiabatic") continue;
    const face = faceOf(preview, b.groups?.length ? b.groups.join("+") : b.group, sign);
    if (!face) continue;
    if (b.type === "temperature") {
      const geom = new THREE.SphereGeometry(L * 0.14, 12, 8);
      const mat = basic(color("temperature"));
      for (const t of samples(face, 12)) {
        const m = new THREE.Mesh(geom, mat);
        m.position.copy(t.c).addScaledVector(t.n, L * 0.12);
        add(m);
      }
    } else if (b.type === "heat_flux") {
      const q = b.flux ?? 0;
      if (!q) continue;
      const len = L * (0.6 + 0.9 * (Math.abs(q) / maxFlux));
      for (const t of samples(face, 10)) {
        // Flujo positivo = el calor ENTRA: la flecha llega a la cara; negativo = sale de ella.
        if (q > 0) add(arrow(t.n.clone().negate(), t.c.clone().addScaledVector(t.n, len), len, color("heat_flux")));
        else add(arrow(t.n, t.c, len, color("heat_flux")));
      }
    } else {
      const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(color("convection")), depthTest: false, transparent: true });
      for (const t of samples(face, 8)) {
        const side = (Math.abs(t.n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).cross(t.n).normalize().multiplyScalar(L * 0.12);
        const pts = [0, 1, 2, 3, 4].map((i) => t.c.clone().addScaledVector(t.n, L * 0.2 * (i + 0.5)).addScaledVector(side, i % 2 ? 1 : -1));
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
        line.renderOrder = 15;
        add(line);
      }
    }
  }

  // Sistemas locales: tríada en el origen (x rojo, y verde, z azul; en cilíndrico: eje, radial y aro).
  const axisColors = [token("--error", "#EF4444"), token("--success", "#22C55E"), token("--electric", "#3AA0FF")];
  for (const cs of set.systems ?? []) {
    const origin = new THREE.Vector3(...cs.origin);
    const size = L * 1.3;
    if (cs.type === "cartesian") {
      const basis = cartesianBasis(cs);
      if (!basis) continue;
      basis.forEach((dir, i) => add(arrow(dir, origin, size, axisColors[i])));
    } else {
      const axis = new THREE.Vector3(...cs.axis);
      if (axis.lengthSq() < 1e-24) continue;
      axis.normalize();
      const radial = new THREE.Vector3(...leastAlignedAxis(cs.axis));
      radial.addScaledVector(axis, -radial.dot(axis)).normalize();
      const tangent = axis.clone().cross(radial);
      add(arrow(axis, origin, size, axisColors[2]));
      add(arrow(radial, origin, size * 0.8, axisColors[0]));
      const ring = Array.from({ length: 33 }, (_, i) => {
        const ang = (i / 32) * Math.PI * 2;
        return origin.clone().addScaledVector(radial, Math.cos(ang) * size * 0.8).addScaledVector(tangent, Math.sin(ang) * size * 0.8);
      });
      const loop = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring),
        new THREE.LineBasicMaterial({ color: new THREE.Color(color("system")), depthTest: false, transparent: true }));
      loop.renderOrder = 15;
      add(loop);
    }
  }

  // Pines de la estabilización automática (nodos con GDL fijados por el solver).
  if (set.pins?.length) {
    const geom = new THREE.SphereGeometry(L * 0.07, 10, 6);
    const mat = basic(color("stabilization"));
    for (const p of set.pins) {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(p[0], p[1], p[2]);
      add(m);
    }
  }

  if (set.gravity) {
    const g = new THREE.Vector3(...set.gravity);
    if (g.lengthSq() > 0) {
      const dir = g.normalize();
      const len = L * 1.8;
      const half = diag / 2;
      add(arrow(dir, box.getCenter(new THREE.Vector3()).addScaledVector(dir, -(half + len)), len, color("gravity")));
    }
  }
  return group;
}
