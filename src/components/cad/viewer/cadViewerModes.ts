// cadViewerModes (CV-1; propuesta CV-1 criterio 6) — modos del visor three.js que viven FUERA de
// `CadViewer.tsx` (que no debe crecer): preajuste de ratón, proyección ortográfica, modos de
// visualización y «Mirar de frente». Actúan sobre el `SceneState` del visor; su estado propio va
// en un `WeakMap` por escena para no tocar `SceneState`.
//
//   · Ortográfica: una `OrthographicCamera` que copia cada fotograma la pose de la cámara en
//     perspectiva (la que mueven los OrbitControls, el encuadre y los vuelos) y toma su volumen de
//     la distancia al objetivo (`orthoFrustum`). Así orbitar, hacer zoom, encuadrar y el cubo de
//     vistas valen igual en las dos proyecciones; el raycast usa la cámara que se ve (`viewCamera`).
//   · Aristas: `EdgesGeometry` (umbral 25°) calculada una vez por malla y sólo si el modo la pide;
//     por encima de `EDGE_TRI_LIMIT` triángulos no se calcula (coste) y el modo se queda en sombreado.
//   · Aristas ocultas: las visibles normales y las ocultas discontinuas con `depthFunc: GreaterDepth`.

import * as THREE from "three";
import { orthoFrustum, type DisplayMode, type MouseMapping, type Projection } from "@/lib/cadNavigation";
import type { SceneState } from "../CadViewer";

const EDGE_ANGLE_DEG = 25;
/** Por encima no se calculan aristas (EdgesGeometry es O(n) pero con mucha memoria). */
export const EDGE_TRI_LIMIT = 1_500_000;

interface ModeState {
  ortho: THREE.OrthographicCamera | null;
  projection: Projection;
  display: DisplayMode;
  edges: THREE.Group | null;
  edgesGeometry: THREE.BufferGeometry | null;
}

const modes = new WeakMap<SceneState, ModeState>();

function stateOf(st: SceneState): ModeState {
  let m = modes.get(st);
  if (!m) {
    m = { ortho: null, projection: "perspective", display: "shaded", edges: null, edgesGeometry: null };
    modes.set(st, m);
  }
  return m;
}

function token(name: string, fallbackNamed: string): string {
  if (typeof window === "undefined") return fallbackNamed;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallbackNamed;
}

const MOUSE: Record<MouseMapping["LEFT"], THREE.MOUSE> = {
  rotate: THREE.MOUSE.ROTATE,
  pan: THREE.MOUSE.PAN,
  dolly: THREE.MOUSE.DOLLY,
};

/** Botones del ratón y zoom al cursor según el preajuste (`lib/cadNavigation.mouseMapping`). */
export function applyNavigation(st: SceneState, m: MouseMapping): void {
  const c = st.controls;
  if (!c) return;
  c.mouseButtons = { LEFT: MOUSE[m.LEFT], MIDDLE: MOUSE[m.MIDDLE], RIGHT: MOUSE[m.RIGHT] };
  c.zoomToCursor = m.zoomToCursor;
}

export function setProjection(st: SceneState, p: Projection): void {
  stateOf(st).projection = p;
}

/** Cámara con la que se dibuja y se hace raycast. */
export function viewCamera(st: SceneState): THREE.Camera | null {
  const m = modes.get(st);
  if (m && m.projection === "orthographic" && st.camera) {
    if (!m.ortho) m.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
    return m.ortho;
  }
  return st.camera;
}

/** Copia la pose de la perspectiva a la ortográfica (cada fotograma, antes de dibujar). */
export function syncOrtho(st: SceneState): void {
  const m = modes.get(st);
  const persp = st.camera;
  if (!m || m.projection !== "orthographic" || !persp || !m.ortho || !st.controls) return;
  const o = m.ortho;
  o.position.copy(persp.position);
  o.quaternion.copy(persp.quaternion);
  o.up.copy(persp.up);
  const dist = persp.position.distanceTo(st.controls.target);
  const f = orthoFrustum(dist, persp.fov, persp.aspect);
  o.left = f.left;
  o.right = f.right;
  o.top = f.top;
  o.bottom = f.bottom;
  o.near = -persp.far;
  o.far = persp.far;
  o.updateProjectionMatrix();
  o.updateMatrixWorld();
}

function disposeEdges(m: ModeState): void {
  m.edges?.traverse((obj) => {
    if (obj instanceof THREE.LineSegments) {
      const mat = obj.material as THREE.Material;
      mat.dispose();
    }
  });
  m.edges?.removeFromParent();
  m.edgesGeometry?.dispose();
  m.edges = null;
  m.edgesGeometry = null;
}

/**
 * Modo de visualización sobre la malla vigente. Se llama al cambiar el modo y cada vez que
 * cambia la malla (las aristas se recalculan para la geometría nueva).
 */
export function applyDisplay(st: SceneState, display: DisplayMode): void {
  const m = stateOf(st);
  m.display = display;
  const mesh = st.mesh;
  const material = st.material;
  if (material) {
    material.wireframe = display === "wireframe";
    const offset = display === "shaded_edges" || display === "hidden_edges";
    material.polygonOffset = offset;
    material.polygonOffsetFactor = offset ? 1 : 0;
    material.polygonOffsetUnits = offset ? 1 : 0;
    material.needsUpdate = true;
  }
  const wantEdges = display === "shaded_edges" || display === "hidden_edges";
  if (!mesh || !wantEdges) {
    disposeEdges(m);
    return;
  }
  const tris = mesh.geometry.getAttribute("position").count / 3;
  if (tris > EDGE_TRI_LIMIT) {
    disposeEdges(m);
    return;
  }
  if (!m.edgesGeometry || m.edges?.parent !== mesh) {
    disposeEdges(m);
    m.edgesGeometry = new THREE.EdgesGeometry(mesh.geometry, EDGE_ANGLE_DEG);
  }
  if (m.edges) m.edges.removeFromParent();
  m.edges?.traverse((obj) => {
    if (obj instanceof THREE.LineSegments) (obj.material as THREE.Material).dispose();
  });
  const group = new THREE.Group();
  group.name = "cad-edges";
  const clipping = material?.clippingPlanes ?? null;
  const visible = new THREE.LineBasicMaterial({ color: new THREE.Color(token("--cad-line", "slategray")), clippingPlanes: clipping });
  group.add(new THREE.LineSegments(m.edgesGeometry, visible));
  if (display === "hidden_edges") {
    const hidden = new THREE.LineDashedMaterial({
      color: new THREE.Color(token("--cad-line-muted", "dimgray")),
      dashSize: 1.5,
      gapSize: 1.2,
      depthFunc: THREE.GreaterDepth,
      transparent: true,
      opacity: 0.8,
      clippingPlanes: clipping,
    });
    const dashed = new THREE.LineSegments(m.edgesGeometry, hidden);
    dashed.computeLineDistances();
    dashed.renderOrder = 2;
    group.add(dashed);
  }
  for (const child of group.children) child.raycast = () => {};
  mesh.add(group);
  m.edges = group;
}

/** Libera lo que el módulo creó para esta escena (al desmontar el visor). */
export function disposeModes(st: SceneState): void {
  const m = modes.get(st);
  if (!m) return;
  disposeEdges(m);
  modes.delete(st);
}

/** Normal (unitaria) de la cara `face` del `mesh_index`, a partir de su primer triángulo. */
export function faceNormal(st: SceneState, face: number): THREE.Vector3 | null {
  const entry = st.meshIndex?.find((e) => e.face === face);
  const pos = st.mesh?.geometry.getAttribute("position");
  if (!entry || !pos || entry.tri_start * 3 + 2 >= pos.count) return null;
  const i = entry.tri_start * 3;
  const a = new THREE.Vector3().fromBufferAttribute(pos, i);
  const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
  const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
  const n = b.sub(a).cross(c.sub(a));
  return n.lengthSq() > 0 ? n.normalize() : null;
}

/**
 * CV-4 · Mirar de frente un plano de boceto: objetivo en `center` (sobre el plano), cámara a lo
 * largo de su normal y distancia para que quepa `size` mm (con un mínimo para bocetos vacíos).
 */
export function flyToPlane(st: SceneState, center: THREE.Vector3, normal: THREE.Vector3, size: number): void {
  const { camera, controls } = st;
  if (!camera || !controls) return;
  const d = normal.clone().normalize();
  if (d.lengthSq() === 0) return;
  if (Math.abs(d.z) > 0.999) d.y -= 0.02;
  const dist = Math.max(size, 20) * 2.2;
  const toPos = center.clone().add(d.normalize().multiplyScalar(dist));
  st.anim = { fromPos: camera.position.clone(), toPos, fromTarget: controls.target.clone(), toTarget: center.clone(), start: performance.now() };
}

/** Vuela a mirar en la dirección `dir` (desde fuera) manteniendo objetivo y distancia. */
export function flyAlong(st: SceneState, dir: THREE.Vector3): void {
  const { camera, controls } = st;
  if (!camera || !controls) return;
  const toTarget = controls.target.clone();
  const dist = Math.max(camera.position.distanceTo(controls.target), 1);
  // Si la normal es casi vertical, se inclina un pelo para no degenerar los OrbitControls (Z arriba).
  const d = dir.clone().normalize();
  if (Math.abs(d.z) > 0.999) d.y -= 0.02;
  const toPos = toTarget.clone().add(d.normalize().multiplyScalar(dist));
  st.anim = { fromPos: camera.position.clone(), toPos, fromTarget: controls.target.clone(), toTarget, start: performance.now() };
}
