// sketchFill (CV-4) — perfil cerrado sombreado de un boceto terminado, sobre su plano en 3D
// (lienzo Planos: «1 cerrado, con 7 huecos»). Triangula en (u, v) con `ShapeUtils` de three.js:
// cada contorno exterior (anidación par) con sus agujeros directos (anidación impar), y lleva los
// vértices al mundo con el marco del plano. Sin estado: el grupo de bocetos lo crea y lo libera.

import * as THREE from "three";
import { toWorld, type SketchWire } from "@/lib/cadSketch";

type P = [number, number];

function inside(p: P, poly: P[]): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}

/** Malla del perfil sombreado (color del boceto al 16 %), o null si no hay nada que rellenar. */
export function sketchFillMesh(fill: NonNullable<SketchWire["fill"]>, color: THREE.Color): THREE.Mesh | null {
  const loops = fill.loops.filter((l) => l.length >= 3);
  if (!loops.length) return null;
  const depth = loops.map((l, i) => loops.filter((q, j) => j !== i && inside(l[0], q)).length);
  const positions: number[] = [];
  loops.forEach((outer, i) => {
    if (depth[i] % 2 !== 0) return;
    const holes = loops.filter((h, j) => depth[j] === depth[i] + 1 && inside(h[0], outer));
    const contour = outer.map(([u, v]) => new THREE.Vector2(u, v));
    const holeVecs = holes.map((h) => h.map(([u, v]) => new THREE.Vector2(u, v)));
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    holeVecs.forEach((h) => {
      if (!THREE.ShapeUtils.isClockWise(h)) h.reverse();
    });
    const all = [contour, ...holeVecs].flat();
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, holeVecs)) {
      for (const k of tri) {
        const w = toWorld(fill.frame, all[k].x, all[k].y);
        positions.push(w[0], w[1], w[2]);
      }
    }
  });
  if (!positions.length) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 1;
  mesh.name = "sketch-fill";
  return mesh;
}
