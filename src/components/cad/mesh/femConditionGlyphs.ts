// femConditionGlyphs — símbolos 3D de las condiciones de un caso `fem-solve/1.0` sobre la malla.
//
//   · empotramiento: pirámides con el vértice sobre la cara, repartidas por ella
//   · simetría: pares de discos finos apoyados en la cara (un «rodillo»)
//   · desplazamiento impuesto: una flecha por componente fijada (cero ⇒ tope: línea con bola)
//   · presión: flechas normales a la cara, hacia dentro si comprime; longitud ∝ |presión|
//   · fuerza: una flecha en el centroide de la cara con la dirección de su vector
//   · gravedad: una flecha global que llega al cuerpo desde fuera
//
// Todo en coordenadas de la malla (SI, igual que el eje de giro). El constructor es puro salvo por
// la lectura de los tokens CSS del tema; el que lo llama es dueño del grupo devuelto (`dispose`).

import * as THREE from "three";
import type { FemLoad, FemSupport } from "@/lib/fem";
import type { MeshPreview } from "@/lib/meshing";

export interface ConditionSet {
  supports: FemSupport[];
  loads: FemLoad[];
  gravity: [number, number, number] | null;
}

export type GlyphKind = "fixed" | "symmetry" | "displacement" | "pressure" | "force" | "gravity";
// `normal_force` se dibuja con el glifo `pressure` (flechas normales a la superficie).

/** Token CSS del tema y valor de respaldo de cada símbolo (la leyenda usa los mismos). */
export const GLYPH_TOKENS: Record<GlyphKind, [string, string]> = {
  fixed: ["--electric", "#3AA0FF"],
  symmetry: ["--cyan", "#5CC8E8"],
  displacement: ["--success", "#22C55E"],
  pressure: ["--warning", "#F59E0B"],
  force: ["--error", "#EF4444"],
  gravity: ["--ink-muted", "#B0BEC5"],
};

function token(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

interface Tri { c: THREE.Vector3; n: THREE.Vector3; area: number }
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
      const ctr = a.add(b).add(c).multiplyScalar(1 / 3);
      tris.push({ c: ctr, n, area });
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
    } else {
      const comps = [s.ux, s.uy, s.uz];
      comps.forEach((v, axis) => {
        if (v === null || v === undefined) return;
        const dir = AXES[axis];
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
