// sketchProjection (CV-4) — (u, v) del plano del boceto ⇄ píxeles del lienzo con la cámara del
// visor (perspectiva u ortográfica). Sin React ni DOM: lo usa `SketchOverlay` y lo prueba el arnés
// `scripts/harness/cad-sketch-render.mts`.

import * as THREE from "three";
import { toWorld, type PlaneFrame } from "@/lib/cadSketch";
import type { P2 } from "@/lib/cadSketchModel";

export interface CanvasView {
  cam: THREE.Camera | null;
  w: number;
  h: number;
  /** Desplazamiento del lienzo dentro del contenedor donde se pinta. */
  ox: number;
  oy: number;
}

export interface SketchProjection {
  /** Pantalla (coordenadas del contenedor) de un punto (u, v); null si queda detrás de la cámara. */
  toScreen: (p: P2) => [number, number] | null;
  /** Punto del plano bajo (sx, sy) en coordenadas del LIENZO; null si el plano está de canto. */
  fromCanvas: (sx: number, sy: number) => P2 | null;
}

export function makeProjection(view: CanvasView, frame: PlaneFrame): SketchProjection {
  const cam = view.cam;
  const n = new THREE.Vector3(...frame.normal);
  const o = new THREE.Vector3(...frame.origin);
  const x = new THREE.Vector3(...frame.xDir);
  const y = n.clone().cross(x);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, o);
  const ray = new THREE.Raycaster();
  const toScreen = (p: P2): [number, number] | null => {
    if (!cam || !view.w) return null;
    const w = new THREE.Vector3(...toWorld(frame, p[0], p[1])).project(cam);
    if (!Number.isFinite(w.x) || w.z > 1) return null;
    return [view.ox + ((w.x + 1) / 2) * view.w, view.oy + ((1 - w.y) / 2) * view.h];
  };
  const fromCanvas = (sx: number, sy: number): P2 | null => {
    if (!cam || !view.w) return null;
    ray.setFromCamera(new THREE.Vector2((sx / view.w) * 2 - 1, -(sy / view.h) * 2 + 1), cam);
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    const d = hit.sub(o);
    return [d.dot(x), d.dot(y)];
  };
  return { toScreen, fromCanvas };
}
