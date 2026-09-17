"use client";

// CadViewer (09-14, 09-UI-SPEC §S2.4; H-7, Pitfall 6, D-104, D-159, CAD-19) — visor del
// editor CAD, HERMANO de `components/geometry/StlViewer.tsx`, no wrapper.
//
// `StlViewer` tiene un único efecto `[url, webgl]` que destruye y recrea escena, cámara,
// renderer, luces y controles en cada cambio de URL, y el centrado de la geometría + reencuadre
// resetean la pose de la cámara. En un editor con regeneración en vivo eso es churn de
// contextos WebGL (los navegadores limitan a ~8–16) y la vista saltando tras cada edición
// (H-7). Aquí la escena es PERSISTENTE:
//   · efecto 1 (deps webgl + active): crea escena/cámara/renderer/luces/OrbitControls/
//     ResizeObserver UNA vez, y sólo cuando la vista está activa (`page.tsx` monta las
//     vistas ocultas con `display:none`: no se inicializa WebGL a ciegas). Ocultar la vista
//     PAUSA el bucle de render; no destruye nada. El disposal completo va al desmontar.
//   · efecto 2 `[url]`: sólo intercambia la malla (remove + dispose + add) preservando
//     `camera.position` y `controls.target`. Sin centrar la geometría (Pitfall 6: el
//     resaltado y el picking llegan en mm del modelo); el encuadre mueve la CÁMARA al
//     centro del bbox, y sólo en la primera carga o con «Ajustar vista».
//   · efecto 3 `[meshIndexUrl]`: `mesh_index.json` `[{face, tri_start, tri_end, …}]`.
//   · efecto 4: pinta el atributo `color` por vértice (caras resaltadas = mezcla 35 % con
//     `--electric`) y reconstruye las aristas como `LineSegments` (D-159, regla 4 de accent).
//   · `pickMode` + `onPick` (09-18, slice final D-159): con el modo activo, `pointermove`
//     hace un raycast (throttled por rAF, T-09-08) → `faceIndex` (STL no indexado ⇒ índice de
//     triángulo) → búsqueda binaria en el mesh_index → cara bajo el cursor, teñida con
//     `--electric-bright` (capa de hover separada del resaltado confirmado en `--electric`);
//     un click sin arrastre ⇒ `onPick(faceIndex)`. Sin `pickMode` no hay listeners ni coste.
//     El índice de cara sólo viaja al backend para traducirse a un selector textual: aquí
//     nunca se muestra ni se persiste (D-159).
// La escena vive en UN ref (`SceneState`) que manipulan helpers de módulo: así los efectos
// dependen sólo de sus entradas reales y el estado React (`loaded`/`failed`) se escribe
// únicamente desde los callbacks asíncronos del loader — nunca en el cuerpo de un efecto.
// `readToken`/`webglAvailable`, el `ResizeObserver` y el bloque de disposal se copian
// verbatim de `StlViewer` (que queda intacto para `GeometrySection`). Cero hex (RQ-G-5);
// todo copy por el traductor `t` bajo `cad.viewer.*` (D-162).
// Hotfix 09: el endpoint del preview exige Bearer (`verify_token`), así que `loadMesh` NO pasa
// la URL a `STLLoader.load` — la resuelve con `fetchCadBlob` (GET autenticado → `blob:`) y
// carga desde el blob, revocándolo al terminar; el mesh_index va por `fetchCadJsonWithAuth`.
// El estado React sigue comparando contra la URL FUENTE (`onDone(ok, url)`), no contra el blob.
// 09-24 (09-REVIEW CR-03 = 09-VERIFICATION G1): `fitted` SÓLO se marca cuando `fitCamera` encuadró
// un bbox REAL. Un borrador nuevo (workplane sin sólido) produce un STL válido de 0 triángulos;
// si ese encuadre contara, la cámara quedaba a ~2,5 mm del origen con `fitted = true` y la
// PRIMERA malla real se cargaba con la cámara DENTRO del sólido (invisible). Ahora `fitCamera`
// devuelve `boolean`, `st.fitted = fitCamera(st)` en la rama normal, y una malla nueva que
// engloba la cámara (`cameraInsideMesh`) se re-encuadra; entre regeneraciones normales la pose
// se conserva (CAD-19, H-7). Un fallo de carga reporta su motivo (`CadBlobFailure` | "parse").
// Todo ello lo fija `scripts/harness/cad-viewer-fit.mts` (`scripts/check-cad-harness.sh`).

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Maximize2 } from "lucide-react";
import { Badge, Notice } from "@/components/phy/ui";
import { type CadBlobFailure, type CadWorkplane, fetchCadBlob, fetchCadJsonWithAuth } from "@/lib/cadGenerators";
import { useT } from "@/lib/i18n";

/** Caras y aristas que captura un selector (espejo de `describe_selection` del worker). */
export interface CadViewerHighlight {
  /** Índices de cara en el orden de `faces().vals()` (= `face` del mesh_index). */
  faces: number[];
  /** Polilíneas `[[x,y,z], …]` de las aristas capturadas (mm del modelo). */
  edges: number[][][];
}

/** Entrada de `mesh_index.json` (rango de triángulos `[tri_start, tri_end)` por cara). */
export interface CadMeshIndexEntry {
  face: number;
  tri_start: number;
  tri_end: number;
  geom?: string;
  area?: number;
  center?: number[];
}

export interface CadViewerProps {
  /** URL del STL del preview (endpoint con guard, D-104). null ⇒ sin documento. */
  url: string | null;
  /** URL de `mesh_index.json` del mismo preview (resaltado y picking). */
  meshIndexUrl?: string | null;
  /** false mientras la vista CAD está oculta: no se inicializa WebGL ni se renderiza. */
  active: boolean;
  workplanes?: CadWorkplane[];
  height?: string;
  highlight?: CadViewerHighlight | null;
  /** Regeneración en curso: se conserva la malla anterior bajo el overlay. */
  regenerating?: boolean;
  /** Segundos transcurridos de la regeneración (> 5 ⇒ badge «pieza compleja», D-107). */
  elapsedS?: number;
  triangles?: number | null;
  toleranceMm?: number | null;
  /** Sin CadQuery: última malla conocida + badge «el visor no se actualiza» (§T). */
  degraded?: boolean;
  /** El árbol cambió y el visor aún no lo refleja. */
  stale?: boolean;
  /** Error de regeneración/carga (texto del backend, React escapado). */
  error?: string | null;
  /** Se invoca además del encuadre interno al pulsar «Ajustar vista». */
  onFit?: () => void;
  /** Picking 3D (slice final, D-159): índice de cara del mesh_index bajo el puntero. */
  onPick?: (faceIndex: number) => void;
  /** Modo «Seleccionar en el visor» activo: hover `--electric-bright` y click ⇒ `onPick`. */
  pickMode?: boolean;
}

// Lee un token de color de marca computado (RQ-G-5: cero hex hardcodeados — el color real
// viene SIEMPRE del token). El fallback es un nombre CSS (no hex) para el caso degenerado en
// que el token no esté resuelto; en el navegador getComputedStyle siempre devuelve el token.
function readToken(name: string, fallbackNamed: string): string {
  if (typeof window === "undefined") return fallbackNamed;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallbackNamed;
}

/** Detecta soporte WebGL para el fallback textual accesible del UI-SPEC. */
function webglAvailable(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

/** Opacidad del tinte de las caras resaltadas (09-UI-SPEC §Color, regla 4). */
const HIGHLIGHT_MIX = 0.35;
/** Umbral de honestidad de coste: por encima aparece «{t} s — pieza compleja» (D-107). */
const SLOW_S = 5;
/** Desplazamiento máximo del puntero (px) para que un pointerup cuente como click de picking. */
const PICK_SLOP_PX = 4;
/** Opacidad del tinte de la cara bajo el cursor en modo picking (`--electric-bright`, UI-SPEC regla 4). */
const HOVER_MIX = 0.55;

const WORK_PLANES = [
  { name: "XY", token: "--electric", fallback: "dodgerblue" },
  { name: "XZ", token: "--success", fallback: "seagreen" },
  { name: "YZ", token: "--warning", fallback: "orange" },
] as const;
type WorkPlaneName = (typeof WORK_PLANES)[number]["name"];
const NO_WORKPLANES: CadWorkplane[] = [];

/** Origin planes in model coordinates; helpers never participate in face picking. */
function createPlane(name: string, token: string, fallback: string): THREE.Group {
  const plane = new THREE.Group();
  plane.name = name;
  const color = new THREE.Color(readToken(token, fallback));
  const geometry = new THREE.PlaneGeometry(1, 1);
  plane.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false,
  })));
  plane.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({
    color, transparent: true, opacity: 0.65, depthWrite: false,
  })));
  const lines: number[] = [];
  for (let i = 1; i < 10; i++) {
    const p = i / 10 - 0.5;
    lines.push(p, -0.5, 0, p, 0.5, 0, -0.5, p, 0, 0.5, p, 0);
  }
  const grid = new THREE.BufferGeometry();
  grid.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  plane.add(new THREE.LineSegments(grid, new THREE.LineBasicMaterial({
    color, transparent: true, opacity: 0.18, depthWrite: false,
  })));

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = readToken(token, fallback);
    ctx.font = "600 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name.slice(0, 18), 64, 32, 120);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
    label.position.set(0.42, 0.54, 0);
    label.scale.set(0.16, 0.08, 1);
    plane.add(label);
  }
  return plane;
}

function createWorkPlanes(): THREE.Group {
  const planes = new THREE.Group();
  for (const { name, token, fallback } of WORK_PLANES) {
    const plane = createPlane(name, token, fallback);
    if (name === "XZ") plane.rotation.x = -Math.PI / 2;
    if (name === "YZ") plane.rotation.y = Math.PI / 2;
    planes.add(plane);
  }
  planes.scale.setScalar(100);
  return planes;
}

function setOriginPlaneVisibility(st: SceneState, visible: Record<WorkPlaneName, boolean>): void {
  for (const plane of st.workPlanes?.children ?? []) {
    plane.visible = visible[plane.name as WorkPlaneName];
  }
}

function setDesignPlaneVisibility(st: SceneState, visible: boolean): void {
  if (st.designPlanes) st.designPlanes.visible = visible;
}

function updateDesignPlanes(st: SceneState, workplanes: CadWorkplane[]): void {
  disposePlaneGroup(st.designPlanes);
  st.designPlanes = null;
  if (!st.scene) return;
  const group = new THREE.Group();
  for (const frame of workplanes) {
    const vectors = [frame.origin, frame.x_dir, frame.normal];
    if (!vectors.every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) continue;
    const x = new THREE.Vector3(...frame.x_dir).normalize();
    const z = new THREE.Vector3(...frame.normal).normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    if (x.lengthSq() === 0 || y.lengthSq() === 0 || z.lengthSq() === 0) continue;
    const plane = createPlane(frame.step_id, "--electric-bright", "deepskyblue");
    plane.position.set(...frame.origin);
    plane.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    group.add(plane);
  }
  st.designPlanes = group;
  st.scene.add(group);
  resizeWorkPlanes(st);
  // With no solid yet, fit the workplanes so translated sketches are visible.
  if (!st.mesh && group.children.length > 0) fitCamera(st);
}

/** Keep the origin fixed, including when the model is translated away from it. */
function resizeWorkPlanes(st: SceneState): void {
  const box = st.mesh?.geometry.boundingBox;
  const extent = box && !box.isEmpty()
    ? Math.max(...box.min.toArray().map(Math.abs), ...box.max.toArray().map(Math.abs), 0.5) * 2.4
    : 100;
  st.workPlanes?.scale.setScalar(extent);
  const size = box && !box.isEmpty() ? Math.max(box.getSize(new THREE.Vector3()).length(), 1) * 0.8 : 100;
  for (const plane of st.designPlanes?.children ?? []) plane.scale.setScalar(size);
}

function disposePlaneGroup(group: THREE.Group | null): void {
  group?.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Sprite) {
      // Sprites share their geometry internally; only their material/texture is owned here.
      if (!(obj instanceof THREE.Sprite)) obj.geometry.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) {
        if (material instanceof THREE.SpriteMaterial) material.map?.dispose();
        material.dispose();
      }
    }
  });
  group?.removeFromParent();
}

/** Búsqueda binaria del índice de cara que contiene el triángulo `tri` (rangos ordenados). */
export function faceOfTriangle(index: CadMeshIndexEntry[], tri: number): number | null {
  let lo = 0;
  let hi = index.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = index[mid];
    if (tri < e.tri_start) hi = mid - 1;
    else if (tri >= e.tri_end) lo = mid + 1;
    else return e.face;
  }
  return null;
}

/** Agrupa miles con espacio fino (`1 240`): toda cantidad va en mono y con unidad (D-85). */
function fmtInt(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
}

/** Pares de puntos (LineSegments) a partir de polilíneas `[[x,y,z], …]`. */
function polylinesToSegments(edges: number[][][]): Float32Array {
  const out: number[] = [];
  for (const line of edges) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i];
      const b = line[i + 1];
      if (a?.length !== 3 || b?.length !== 3) continue;
      out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    }
  }
  return new Float32Array(out);
}

// ── Escena persistente: un solo ref, manipulado por helpers de módulo ─────────

/** @internal Estado de la escena persistente (exportado sólo para pruebas sin WebGL). */
export interface SceneState {
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  renderer: THREE.WebGLRenderer | null;
  controls: OrbitControls | null;
  mesh: THREE.Mesh | null;
  material: THREE.MeshStandardMaterial | null;
  highlightGroup: THREE.Group | null;
  workPlanes: THREE.Group | null;
  designPlanes: THREE.Group | null;
  meshIndex: CadMeshIndexEntry[] | null;
  observer: ResizeObserver | null;
  raf: number;
  /**
   * true tras el primer encuadre de un bbox REAL (CR-03): las cargas siguientes NO tocan la
   * cámara salvo que la malla nueva la englobe (`cameraInsideMesh`).
   */
  fitted: boolean;
  /** Token de carga: una carga vieja que termina tarde se descarta (`cancelled`). */
  loadToken: number;
  /** URL vigente, para cargarla si la escena nace después de recibirla (vista oculta). */
  url: string | null;
  /** Último resaltado confirmado (para repintar al cambiar la cara bajo el cursor). */
  highlight: CadViewerHighlight | null;
  /** Cara bajo el cursor en modo picking (capa de hover, `--electric-bright`). */
  hoverFace: number | null;
}

/** @internal */
export function emptyScene(): SceneState {
  return {
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    mesh: null,
    material: null,
    highlightGroup: null,
    workPlanes: null,
    designPlanes: null,
    meshIndex: null,
    observer: null,
    raf: 0,
    fitted: false,
    loadToken: 0,
    url: null,
    highlight: null,
    hoverFace: null,
  };
}

/**
 * Encuadre moviendo la CÁMARA al centro del bbox (Pitfall 6: la geometría no se traslada).
 * Devuelve `true` SÓLO si encuadró el bbox REAL de una malla (no vacío); con escena sin malla
 * o con una malla de 0 triángulos encuadra los planos de diseño o la caja por defecto y
 * devuelve `false` — ese encuadre NO cuenta como `fitted` (09-REVIEW CR-03 / G1: antes un STL
 * vacío dejaba `fitted = true` y la primera malla real nacía con la cámara dentro).
 * @internal
 */
export function fitCamera(st: SceneState): boolean {
  const { mesh, camera, controls } = st;
  if (!camera || !controls) return false;
  const geometry = mesh?.geometry;
  if (geometry && !geometry.boundingBox) geometry.computeBoundingBox();
  const meshBox = geometry?.boundingBox;
  const real = !!meshBox && !meshBox.isEmpty();
  const box = real
    ? meshBox
    : st.designPlanes && st.designPlanes.children.length > 0
      ? new THREE.Box3().setFromObject(st.designPlanes)
      : new THREE.Box3(new THREE.Vector3(-50, -50, -50), new THREE.Vector3(50, 50, 50));
  const center = box.getCenter(new THREE.Vector3());
  const diag = box.getSize(new THREE.Vector3()).length();
  // Cámara a ~2.5× la diagonal para que la malla quede encuadrada e inspeccionable.
  const d = Math.max(diag, 1) * (real ? 2.5 : 1.2);
  camera.position.set(center.x + d, center.y + d * 0.7, center.z + d);
  camera.near = d / 100;
  camera.far = d * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  return real;
}

/**
 * true si la cámara ha quedado DENTRO del bbox de la malla vigente (o la malla desborda
 * `camera.far`): la vista sería un interior sin sentido y hay que re-encuadrar aunque
 * `fitted` ya fuera true (CR-03). En cualquier otro caso la pose se conserva (CAD-19, H-7).
 * @internal
 */
export function cameraInsideMesh(st: SceneState): boolean {
  const { mesh, camera } = st;
  if (!mesh || !camera) return false;
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box || box.isEmpty()) return false;
  if (box.containsPoint(camera.position)) return true;
  return box.getSize(new THREE.Vector3()).length() > camera.far;
}

function disposeHighlight(st: SceneState): void {
  const group = st.highlightGroup;
  if (!group) return;
  st.scene?.remove(group);
  group.traverse((obj) => {
    if (obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  st.highlightGroup = null;
}

function removeMesh(st: SceneState): void {
  const old = st.mesh;
  if (!old) return;
  st.scene?.remove(old);
  old.geometry.dispose();
  st.mesh = null;
}

/**
 * Intercambia la malla: `camera.position` y `controls.target` quedan INTACTOS salvo en
 * la primera carga real (`fitted === false`) o si la malla nueva engloba la cámara.
 * `onDone(ok, url, reason?)` sólo se llama si la carga sigue vigente (token) — es el único
 * camino hacia el estado React del visor; `reason` (sólo con `ok === false`) es el motivo
 * de `fetchCadBlob` o `"parse"` si el STL no se pudo parsear.
 */
type LoadDone = (ok: boolean, url: string, reason?: CadBlobFailure | "parse") => void;

/** Carga fallida: URL fuente y motivo (se muestra en el `Notice` de error de carga). */
interface LoadFailure {
  url: string;
  reason: string;
}

/** Único puente hacia el estado React: los setters de `useState` son estables. */
function loadDone(
  setLoaded: React.Dispatch<React.SetStateAction<{ url: string; version: number } | null>>,
  setFailed: React.Dispatch<React.SetStateAction<LoadFailure | null>>,
): LoadDone {
  return (ok, url, reason) => {
    if (ok) setLoaded((prev) => ({ url, version: (prev?.version ?? 0) + 1 }));
    else setFailed({ url, reason: reason ?? "parse" });
  };
}

/** @internal */
export function loadMesh(st: SceneState, url: string, onDone: LoadDone): void {
  const { scene, material } = st;
  if (!scene || !material) return;
  const token = ++st.loadToken;
  // GET autenticado (Bearer) → blob URL; una carga que quedó obsoleta durante el fetch se
  // descarta (y su blob se revoca) sin reportar. Sin token / !ok / red ⇒ estado «no se pudo
  // cargar» CON motivo (`CadBlobFailure`, 09-24 G1) — nunca una excepción.
  void fetchCadBlob(url).then((r) => {
    if (token !== st.loadToken) {
      if (r.ok) URL.revokeObjectURL(r.blobUrl);
      return;
    }
    if (!r.ok) {
      onDone(false, url, r.reason);
      return;
    }
    loadMeshFromBlob(st, token, url, r.blobUrl, onDone);
  });
}

/** Segunda mitad de `loadMesh`: parsea el `blob:` y monta la malla (token de cancelación). */
function loadMeshFromBlob(
  st: SceneState,
  token: number,
  url: string,
  blobUrl: string,
  onDone: LoadDone,
): void {
  const { scene, material } = st;
  if (!scene || !material) {
    URL.revokeObjectURL(blobUrl);
    return;
  }
  const loader = new STLLoader();
  loader.load(
    blobUrl,
    (geom) => {
      URL.revokeObjectURL(blobUrl);
      if (token !== st.loadToken) {
        geom.dispose();
        return;
      }
      // A workplane-only preview is a valid STL with zero triangles.
      // Keep the camera fitted to its planes instead of a zero-size mesh; this framing does
      // NOT count as `fitted` (CR-03): the first real mesh must still be framed.
      if (geom.getAttribute("position").count === 0) {
        geom.dispose();
        removeMesh(st);
        resizeWorkPlanes(st);
        fitCamera(st);
        st.fitted = false;
        onDone(true, url);
        return;
      }
      geom.computeVertexNormals();
      geom.computeBoundingBox();
      // Atributo `color` por vértice (base = --ink-muted); el resaltado lo repinta.
      const base = new THREE.Color(readToken("--ink-muted", "gray"));
      const n = geom.getAttribute("position").count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        colors[i * 3] = base.r;
        colors[i * 3 + 1] = base.g;
        colors[i * 3 + 2] = base.b;
      }
      geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      removeMesh(st);
      st.mesh = new THREE.Mesh(geom, material);
      scene.add(st.mesh);
      resizeWorkPlanes(st);
      // Primera malla real ⇒ encuadre; malla que engloba la cámara ⇒ re-encuadre; en
      // cualquier otro caso la pose se conserva (CAD-19, H-7). `fitted` sólo queda true
      // cuando `fitCamera` encuadró un bbox real (CR-03).
      if (!st.fitted || cameraInsideMesh(st)) st.fitted = fitCamera(st);
      onDone(true, url);
    },
    undefined,
    () => {
      URL.revokeObjectURL(blobUrl);
      if (token === st.loadToken) onDone(false, url, "parse");
    },
  );
}

/** Repinta el atributo `color` y reconstruye las aristas resaltadas (regla 4 de accent). @internal */
export function paintHighlight(st: SceneState, highlight: CadViewerHighlight | null): void {
  disposeHighlight(st);
  st.highlight = highlight;
  const { mesh, scene, meshIndex } = st;
  if (!mesh) return;
  const colorAttr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (colorAttr) {
    const base = new THREE.Color(readToken("--ink-muted", "gray"));
    const tint = base
      .clone()
      .lerp(new THREE.Color(readToken("--electric", "dodgerblue")), HIGHLIGHT_MIX);
    const arr = colorAttr.array as Float32Array;
    for (let i = 0; i < colorAttr.count; i++) {
      arr[i * 3] = base.r;
      arr[i * 3 + 1] = base.g;
      arr[i * 3 + 2] = base.b;
    }
    const paintFace = (e: CadMeshIndexEntry, c: THREE.Color) => {
      for (let tri = e.tri_start; tri < e.tri_end; tri++) {
        for (let k = 0; k < 3; k++) {
          const v = tri * 3 + k;
          if (v >= colorAttr.count) break;
          arr[v * 3] = c.r;
          arr[v * 3 + 1] = c.g;
          arr[v * 3 + 2] = c.b;
        }
      }
    };
    if (meshIndex && ((highlight && highlight.faces.length > 0) || st.hoverFace !== null)) {
      const byFace = new Map(meshIndex.map((e) => [e.face, e]));
      if (highlight) {
        for (const face of highlight.faces) {
          const e = byFace.get(face);
          if (e) paintFace(e, tint);
        }
      }
      // Capa de hover (picking): se pinta ENCIMA del resaltado confirmado.
      if (st.hoverFace !== null) {
        const e = byFace.get(st.hoverFace);
        if (e) {
          paintFace(e, base.clone().lerp(new THREE.Color(readToken("--electric-bright", "deepskyblue")), HOVER_MIX));
        }
      }
    }
    colorAttr.needsUpdate = true;
  }
  if (scene && highlight && highlight.edges.length > 0) {
    const positions = polylinesToSegments(highlight.edges);
    if (positions.length >= 6) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      // `linewidth` no lo honra WebGL (siempre 1px): el grosor de 2px del UI-SPEC queda
      // como intención declarada; el color electric sí es el de la regla 4.
      const mat = new THREE.LineBasicMaterial({
        color: new THREE.Color(readToken("--electric", "dodgerblue")),
        linewidth: 2,
      });
      const group = new THREE.Group();
      group.add(new THREE.LineSegments(geom, mat));
      scene.add(group);
      st.highlightGroup = group;
    }
  }
}

/**
 * Cara del mesh_index bajo el punto `(clientX, clientY)` del canvas (raycast contra la malla):
 * `intersection.faceIndex` de una BufferGeometry NO indexada es el índice del triángulo en el
 * orden del fichero (A-6) ⇒ búsqueda binaria en el mesh_index. null si no hay malla/índice o
 * el rayo no toca. Puro respecto a la escena (sin WebGL): exportado para pruebas. @internal
 */
export function pickFaceAt(
  st: SceneState,
  raycaster: THREE.Raycaster,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): number | null {
  const { camera, mesh, meshIndex } = st;
  if (!camera || !mesh || !meshIndex || rect.width <= 0 || rect.height <= 0) return null;
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(mesh, false)[0];
  if (!hit || hit.faceIndex == null) return null;
  return faceOfTriangle(meshIndex, hit.faceIndex);
}

/** Cambia la cara bajo el cursor y repinta (no-op si no cambió). @internal */
export function setHoverFace(st: SceneState, face: number | null): boolean {
  if (st.hoverFace === face) return false;
  st.hoverFace = face;
  paintHighlight(st, st.highlight);
  return true;
}

export function CadViewer({
  url,
  meshIndexUrl = null,
  active,
  height: viewerHeight = "360px",
  workplanes = NO_WORKPLANES,
  highlight = null,
  regenerating = false,
  elapsedS = 0,
  triangles = null,
  toleranceMm = null,
  degraded = false,
  stale = false,
  error = null,
  onFit,
  onPick,
  pickMode = false,
}: CadViewerProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const stRef = useRef<SceneState>(emptyScene());
  const [webgl] = useState<boolean>(webglAvailable);
  // Estado React del visor, escrito SÓLO desde los callbacks del loader (asíncronos):
  // `loaded` = última malla montada (su URL y un contador que dispara el repintado del
  // resaltado); `failed` = URL cuya carga falló y su motivo. «Cargando» se DERIVA de ambos.
  const [loaded, setLoaded] = useState<{ url: string; version: number } | null>(null);
  const [failed, setFailed] = useState<LoadFailure | null>(null);
  const [meshIndex, setMeshIndex] = useState<CadMeshIndexEntry[] | null>(null);
  const [showWorkplanes, setShowWorkplanes] = useState(true);
  const [visiblePlanes, setVisiblePlanes] = useState<Record<WorkPlaneName, boolean>>({ XY: true, XZ: true, YZ: true });

  // ── Efecto 1 (webgl + active): escena UNA vez, sólo con la vista activa ──────
  useEffect(() => {
    if (!webgl || !active) return;
    const el = ref.current;
    if (!el) return;
    const st = stRef.current;

    if (!st.renderer) {
      const width = el.clientWidth || 640;
      const height = el.clientHeight || 360;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(readToken("--surface-0", "black"));

      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 5000);
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setSize(width, height);
      el.appendChild(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;

      scene.add(new THREE.AmbientLight(0xffffff, 0.6));
      const dir = new THREE.DirectionalLight(0xffffff, 1.2);
      dir.position.set(1, 1, 1);
      scene.add(dir);

      // Material único (creado una vez): el color real viaja en el atributo `color` de cada
      // geometría, por eso el color base del material es blanco (1,1,1) y no un token.
      st.material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(1, 1, 1),
        vertexColors: true,
        metalness: 0.5,
        roughness: 0.5,
      });
      st.scene = scene;
      st.camera = camera;
      st.renderer = renderer;
      st.controls = controls;
      st.workPlanes = createWorkPlanes();
      scene.add(st.workPlanes);
      fitCamera(st);

      const handleResize = () => {
        const w = el.clientWidth || width;
        const h = el.clientHeight || height;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      // ResizeObserver, no window.resize: a ancho completo el visor también cambia de
      // tamaño sin que la ventana lo haga (colapsar el sidebar, abrir un panel), y con
      // el listener de ventana el canvas se quedaba estirado hasta el siguiente resize.
      const observer = new ResizeObserver(handleResize);
      observer.observe(el);
      st.observer = observer;

      // La URL pudo llegar con la vista oculta: se carga ahora que hay escena.
      if (st.url) loadMesh(st, st.url, loadDone(setLoaded, setFailed));
    }

    const { renderer, scene, camera, controls } = st;
    if (!renderer || !scene || !camera || !controls) return;

    const animate = () => {
      st.raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Vista oculta ⇒ sólo se detiene el bucle; escena, cámara y malla se conservan (H-7).
    return () => {
      cancelAnimationFrame(st.raf);
    };
  }, [webgl, active]);

  // Cleanup COMPLETO (Pitfall 4) al DESMONTAR: sin fugas de contexto WebGL/geometría.
  useEffect(() => {
    const el = ref.current;
    const st = stRef.current;
    return () => {
      st.loadToken += 1;
      cancelAnimationFrame(st.raf);
      st.observer?.disconnect();
      st.controls?.dispose();
      const mesh = st.mesh;
      if (mesh) {
        mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      } else {
        st.material?.dispose();
      }
      disposeHighlight(st);
      disposePlaneGroup(st.workPlanes);
      disposePlaneGroup(st.designPlanes);
      const renderer = st.renderer;
      if (renderer) {
        renderer.dispose();
        if (el && renderer.domElement.parentNode === el) {
          el.removeChild(renderer.domElement);
        }
      }
      stRef.current = emptyScene();
    };
  }, []);

  // ── Efecto 2 `[url]`: sólo swap de malla (cámara y controles intactos) ────────
  useEffect(() => {
    const st = stRef.current;
    st.url = url;
    if (!url) {
      // Sin documento: se retira la malla y el próximo documento vuelve a encuadrarse.
      removeMesh(st);
      resizeWorkPlanes(st);
      st.fitted = false;
      st.loadToken += 1;
      return;
    }
    if (!st.scene) return; // la escena nace con `active`; entonces se carga (efecto 1).
    loadMesh(st, url, loadDone(setLoaded, setFailed));
    return () => {
      // `cancelled`: una carga que termine tras cambiar la URL se descarta.
      st.loadToken += 1;
    };
  }, [url]);

  useEffect(() => {
    setOriginPlaneVisibility(stRef.current, visiblePlanes);
  }, [visiblePlanes, active]);

  useEffect(() => {
    updateDesignPlanes(stRef.current, workplanes);
  }, [workplanes, active]);

  useEffect(() => {
    setDesignPlaneVisibility(stRef.current, showWorkplanes);
  }, [showWorkplanes, workplanes, active]);

  // ── Efecto 3 `[meshIndexUrl]`: mesh_index.json (rangos de triángulos por cara) ─
  useEffect(() => {
    const st = stRef.current;
    st.meshIndex = null;
    if (!meshIndexUrl) return;
    let cancelled = false;
    (async () => {
      // GET autenticado (Bearer): el endpoint del preview rechaza con 422 la URL suelta.
      const data = await fetchCadJsonWithAuth<unknown>(meshIndexUrl);
      const list = Array.isArray(data) ? (data as CadMeshIndexEntry[]) : null;
      if (cancelled) return;
      st.meshIndex = list;
      setMeshIndex(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [meshIndexUrl]);

  // ── Efecto 4: resaltado de caras (color por vértice) y aristas (LineSegments) ──
  const meshVersion = loaded?.version ?? 0;
  useEffect(() => {
    paintHighlight(stRef.current, highlight);
  }, [highlight, meshIndex, meshVersion]);

  // ── Efecto 5: picking 3D (sólo con `pickMode` + `onPick`; slice final D-159) ───
  useEffect(() => {
    if (!pickMode || !onPick) return;
    const st = stRef.current;
    const renderer = st.renderer;
    if (!renderer) return;
    const canvas = renderer.domElement;
    const raycaster = new THREE.Raycaster();
    const prevCursor = canvas.style.cursor;
    canvas.style.cursor = "crosshair";
    let down: { x: number; y: number } | null = null;
    let pending: { x: number; y: number } | null = null;
    let raf = 0;
    // Hover throttled por rAF (T-09-08): un raycast por frame como máximo.
    const flushHover = () => {
      raf = 0;
      const p = pending;
      pending = null;
      if (!p) return;
      setHoverFace(st, pickFaceAt(st, raycaster, p.x, p.y, canvas.getBoundingClientRect()));
    };
    const onMove = (ev: PointerEvent) => {
      pending = { x: ev.clientX, y: ev.clientY };
      if (!raf) raf = requestAnimationFrame(flushHover);
    };
    const onLeave = () => {
      pending = null;
      setHoverFace(st, null);
    };
    const onDown = (ev: PointerEvent) => {
      down = { x: ev.clientX, y: ev.clientY };
    };
    const onUp = (ev: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      down = null;
      if (moved > PICK_SLOP_PX) return; // fue una órbita, no un click
      const face = pickFaceAt(st, raycaster, ev.clientX, ev.clientY, canvas.getBoundingClientRect());
      if (face !== null) onPick(face);
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      canvas.style.cursor = prevCursor;
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      setHoverFace(st, null);
    };
  }, [pickMode, onPick, active, meshVersion]);

  const handleFit = useCallback(() => {
    fitCamera(stRef.current);
    onFit?.();
  }, [onFit]);

  // ── Fallback textual accesible si WebGL no está disponible ────────────────────
  if (!webgl) {
    return (
      <div
        role="img"
        aria-label={t("cad.viewer.noWebgl")}
        className="flex items-center justify-center rounded-lg px-6 text-center"
        style={{
          minHeight: viewerHeight,
          background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.06)",
          color: "var(--ink-muted)",
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
        }}
      >
        {t("cad.viewer.noWebgl")}
      </div>
    );
  }

  // Estado derivado (sin setState en efectos): la malla anterior sigue visible mientras
  // carga la siguiente; con `url === null` no hay malla.
  const isLoaded = url !== null && loaded?.url === url;
  const isFailed = url !== null && failed?.url === url && !isLoaded;
  const isLoading = url !== null && !isLoaded && !isFailed;
  const hasMesh = url !== null && loaded !== null;
  const showEmpty = url === null && !error;
  const slow = regenerating && elapsedS > SLOW_S;

  return (
    <div className="flex flex-col gap-2">
      {/* Cabecera del visor (fila 32px): unidad · triángulos/tolerancia · estados · Ajustar vista. */}
      <div className="flex min-h-8 items-center gap-2 flex-wrap">
        <Badge tone="dim">{t("cad.viewer.unit")}</Badge>
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--ink-dim)",
          }}
        >
          {t("cad.viewer.stats", {
            n: triangles != null ? fmtInt(triangles) : "—",
            tol: toleranceMm != null ? String(toleranceMm) : "—",
          })}
        </span>
        {slow ? <Badge tone="warn">{t("cad.viewer.slow", { t: Math.round(elapsedS) })}</Badge> : null}
        {stale && !regenerating ? <Badge tone="warn">{t("cad.viewer.stale")}</Badge> : null}
        {degraded ? <Badge tone="err">{t("cad.degraded.viewerBadge")}</Badge> : null}
        <span className="flex-1" />
        <div role="group" aria-label={t("cad.viewer.workPlanes")} className="flex items-center gap-1">
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-muted)", marginRight: "4px" }}>
            {t("cad.viewer.workPlanes")}
          </span>
          {WORK_PLANES.map(({ name, token }) => (
            <button
              key={name}
              type="button"
              aria-pressed={visiblePlanes[name]}
              aria-label={t(visiblePlanes[name] ? "cad.viewer.hidePlane" : "cad.viewer.showPlane", { plane: name })}
              title={t(visiblePlanes[name] ? "cad.viewer.hidePlane" : "cad.viewer.showPlane", { plane: name })}
              onClick={() => setVisiblePlanes((prev) => ({ ...prev, [name]: !prev[name] }))}
              className="h-8 rounded-lg px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              style={{
                fontFamily: "var(--quasar-font-mono)", fontSize: "12px",
                color: visiblePlanes[name] ? `var(${token})` : "var(--ink-dim)",
                background: visiblePlanes[name] ? "var(--surface-2)" : "transparent",
                border: `1px solid ${visiblePlanes[name] ? `var(${token})` : "var(--surface-3)"}`,
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={showWorkplanes}
          aria-label={t(showWorkplanes ? "cad.viewer.hideWorkplanes" : "cad.viewer.showWorkplanes")}
          title={t("cad.viewer.workplanesHint")}
          onClick={() => setShowWorkplanes((v) => !v)}
          className="h-8 rounded-lg px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          style={{
            fontFamily: "var(--quasar-font-mono)", fontSize: "12px",
            color: showWorkplanes ? "var(--electric-bright)" : "var(--ink-dim)",
            background: showWorkplanes ? "var(--surface-2)" : "transparent",
            border: "1px solid var(--surface-3)",
          }}
        >
          {t("cad.viewer.designWorkplanes", { n: workplanes.length })}
        </button>
        <button
          type="button"
          onClick={handleFit}
          disabled={!hasMesh && !Object.values(visiblePlanes).some(Boolean) && !(showWorkplanes && workplanes.length > 0)}
          aria-label={t("cad.viewer.fit")}
          title={t("cad.viewer.fit")}
          className="flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            background: "transparent",
            color: "var(--ink-muted)",
            border: "1px solid var(--surface-3)",
          }}
        >
          <Maximize2 size={14} aria-hidden="true" />
          {t("cad.viewer.fit")}
        </button>
      </div>

      <div
        className="relative w-full overflow-hidden rounded-lg"
        style={{
          height: viewerHeight,
          minHeight: "360px",
          background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        {/* Contenedor del canvas three.js — role="img" describe la geometría (accesibilidad). */}
        <div
          ref={ref}
          role="img"
          aria-label={t("cad.viewer.canvasLabel")}
          aria-busy={regenerating || isLoading}
          style={{ width: "100%", height: "100%" }}
        />

        {/* Regeneración en curso: la malla anterior sigue visible; barra electric 4px arriba. */}
        {regenerating ? (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col">
            <div
              className="h-1 w-full overflow-hidden"
              style={{ background: "var(--surface-3)" }}
              role="progressbar"
              aria-label={t("cad.viewer.regenerating")}
            >
              <div
                className="h-full w-1/3 rounded-full"
                style={{
                  background: "var(--electric)",
                  animation: "cad-viewer-indeterminate 1.2s ease-in-out infinite",
                }}
              />
            </div>
            <span
              className="mx-3 mt-2 self-start rounded-full px-3 py-1"
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                color: "var(--ink-primary)",
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.10)",
              }}
            >
              {t("cad.viewer.regenerating")}
            </span>
            <style>{`@keyframes cad-viewer-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }`}</style>
          </div>
        ) : null}

        {/* Primera carga (sin malla previa): copy mono de carga. */}
        {isLoading && !hasMesh ? (
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              color: "var(--ink-muted)",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
            }}
          >
            {t("cad.viewer.loading")}
          </div>
        ) : null}

        {showEmpty ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-6">
            <div className="max-w-md">
              <Notice tone="info">{t("cad.viewer.empty")}</Notice>
            </div>
          </div>
        ) : null}

        {isFailed && !error ? (
          <div className="absolute inset-x-0 bottom-0 p-3">
            <Notice tone="err">
              {t("cad.viewer.loadError")}
              {"\n"}
              {t("cad.viewer.loadErrorReason", { reason: failed?.reason ?? "parse" })}
            </Notice>
          </div>
        ) : null}

        {error ? (
          <div className="absolute inset-x-0 bottom-0 p-3">
            <Notice tone="err">{error}</Notice>
          </div>
        ) : null}

        {degraded && !error && url !== null ? (
          <div className="absolute inset-x-0 bottom-0 p-3">
            <Notice tone="info">{t("cad.degraded.viewerNotice")}</Notice>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default CadViewer;
