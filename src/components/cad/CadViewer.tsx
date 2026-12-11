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

// CV-1 (CAD convencional): el HUD salió a `CadViewerHud.tsx`; preajustes de ratón, ortográfica,
// modos de visualización y «Mirar de frente» viven en `viewer/cadViewerModes.ts`. Con
// `chrome="cad"` el editor pinta su propia barra de navegación y controla los planos de origen
// (`originPlanes`), y maneja el visor por `apiRef` (`CadViewerApi`).

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { computeStlNormals } from "@/lib/stlNormals";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ViewCube, type CubeView, type Quat } from "./ViewCube";
import { buildSectionGroup, capSources, disposeSectionGroup, sectionCoordinate, sectionPlane, DEFAULT_SECTION, type CadSection } from "./cadSection";
import { CadViewerHud, HUD_PLANES, type HudPlane } from "./CadViewerHud";
import { sketchFillMesh } from "./viewer/sketchFill";
import { useDatumOverlay } from "./viewer/datumOverlay";
import type { CadDatum } from "@/lib/cadTransform";
import { applyDisplay, applyNavigation, disposeModes, faceNormal, flyAlong, flyToPlane, setProjection, syncOrtho, viewCamera } from "./viewer/cadViewerModes";
import { mouseMapping, type DisplayMode, type NavPreset, type LeftDrag, type Projection } from "@/lib/cadNavigation";
import type { SketchWire } from "@/lib/cadSketch";
import { Notice } from "@/components/phy/ui";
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
  /** Índice del sólido del inventario al que pertenece la cara (null ⇒ cara suelta). */
  solid?: number | null;
}

/** Color sRGB 0–1 por índice de sólido (null ⇒ color neutro del visor). */
export type CadSolidColors = ReadonlyArray<readonly [number, number, number] | null | undefined>;
const NO_SOLID_COLORS: CadSolidColors = [];
const NO_HIDDEN: ReadonlySet<number> = new Set();

export interface CadViewerProps {
  /** URL del STL del preview (endpoint con guard, D-104). null ⇒ sin documento. */
  url: string | null;
  /** URL de `mesh_index.json` del mismo preview (resaltado y picking). */
  meshIndexUrl?: string | null;
  /** false mientras la vista CAD está oculta: no se inicializa WebGL ni se renderiza. */
  active: boolean;
  workplanes?: CadWorkplane[];
  /** Ejes y puntos de referencia evaluados por el worker (`cad.datums`). */
  datums?: CadDatum[];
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
  /** Picking 3D (slice final, D-159): índice de cara del mesh_index bajo el puntero (y su
   *  entrada, con `geom`/`area`/`center`). */
  onPick?: (faceIndex: number, entry: CadMeshIndexEntry | null) => void;
  /** Modo «Seleccionar en el visor» activo: hover `--electric-bright` y click ⇒ `onPick`. */
  pickMode?: boolean;
  /** 09-28: wires de los bocetos del árbol (`cadSketch.sketchWires`); vacío ⇒ nada que pintar. */
  sketches?: SketchWire[];
  /** Color por sólido (material asignado), indexado por `solid` del mesh_index. */
  solidColors?: CadSolidColors;
  /** Sólidos ocultos (no se dibujan, no se seleccionan, no tienen tapa de sección). */
  hiddenSolids?: ReadonlySet<number>;
  /** Sólido destacado (seleccionado en la lista de sólidos). */
  focusSolid?: number | null;
  /** Aislar el destacado: los demás sólidos se dibujan en fantasma (translúcidos). */
  isolateFocus?: boolean;
  /** Nombre visible por índice de sólido: etiqueta al pasar el ratón por encima. */
  solidNames?: ReadonlyArray<string | undefined>;
  /** Clic (sin arrastrar) fuera del modo picking: sólido bajo el puntero o null si no hay. */
  onSolidClick?: (solid: number | null) => void;
  /** Encuadrar una caja `[min, max]` (mm); cada `seq` nuevo dispara un vuelo de cámara. */
  frameRequest?: CadFrameRequest | null;
  /** `hud` (por defecto) = HUD completo; `cad` = el editor pinta su barra de navegación (CV-1). */
  chrome?: "hud" | "cad";
  /** Planos de origen visibles, controlados desde fuera (el ojo del árbol, CV-1). */
  originPlanes?: Record<HudPlane, boolean>;
  /** Preajuste de ratón, proyección y modo de visualización (CV-1; por defecto los de siempre). */
  viewMode?: { preset: NavPreset; leftDrag: LeftDrag; projection: Projection; display: DisplayMode };
  /** Mando del visor para la carcasa del editor (vistas, encuadre, sección, «qué hay bajo el cursor»). */
  apiRef?: MutableRefObject<CadViewerApi | null>;
  /** Avisa de si hay sección y de si se puede cortar (malla cargada). */
  onSectionState?: (on: boolean, available: boolean) => void;
}

export interface CadViewerApi {
  fit: () => void;
  view: (v: CubeView | "iso") => void;
  /** Mira de frente la cara `face` del `mesh_index` vigente; false si no se pudo. */
  normalTo: (face: number) => boolean;
  toggleSection: () => void;
  /** Cara y sólido bajo un punto de la pantalla (coordenadas de cliente), o null. */
  hitTest: (clientX: number, clientY: number) => { face: number; entry: CadMeshIndexEntry | null; solid: number | null } | null;
  /** CV-3: escena viva para el picking de aristas y vértices (`viewer/useEntityPicking`); null sin escena. */
  internals: () => CadViewerInternals | null;
  /** CV-4: mira de frente el plano de un boceto (centro en mm del modelo, normal, tamaño a encuadrar). */
  lookAtPlane?: (center: readonly number[], normal: readonly number[], size: number) => void;
  /** CV-4: el boceto se cerró; los encuadres automáticos vuelven a mandar sobre la cámara. */
  releasePose?: () => void;
}

/** Lo que el picking de `viewer/` necesita de la escena (sin copiar la malla). */
export interface CadViewerInternals {
  scene: THREE.Scene;
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  mesh: THREE.Mesh | null;
  meshIndex: CadMeshIndexEntry[] | null;
  sectionPlane: THREE.Plane | null;
  hiddenSolids: ReadonlySet<number>;
}

export interface CadFrameRequest {
  box: [readonly number[], readonly number[]];
  seq: number;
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
/** Opacidad del tinte del sólido seleccionado en la lista de sólidos. */
const FOCUS_MIX = 0.55;
/** Opacidad de los sólidos no destacados al aislar uno. */
const GHOST_OPACITY = 0.1;
/** Intervalo mínimo entre raycasts de la etiqueta de hover (ms): en ensamblajes de millones de
 *  triángulos un raycast cuesta decenas de ms. */
const HOVER_THROTTLE_MS = 90;

const WORK_PLANES = HUD_PLANES.map((p) => ({ ...p, fallback: ({ XY: "dodgerblue", XZ: "seagreen", YZ: "orange" } as const)[p.name] }));
type WorkPlaneName = HudPlane;
const NO_WORKPLANES: CadWorkplane[] = [];
const NO_DATUMS: CadDatum[] = [];
const NO_SKETCHES: SketchWire[] = [];
const IDENTITY_QUAT: Quat = [0, 0, 0, 1];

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
  if (!st.mesh && group.children.length > 0 && !st.holdPose) fitCamera(st);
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
  /**
   * true mientras un boceto tiene la cámara de frente a su plano (`lookAtPlane`): los encuadres
   * AUTOMÁTICOS (planos sin sólido, STL vacío, primera malla) no tocan la pose. Abrir un boceto
   * añade un plano de trabajo y regenera; sin esto, esa regeneración devolvía la vista a la
   * perspectiva inicial justo después de ponerla de frente. Lo suelta `releasePose`.
   */
  holdPose: boolean;
  /** Token de carga: una carga vieja que termina tarde se descarta (`cancelled`). */
  loadToken: number;
  /** URL vigente, para cargarla si la escena nace después de recibirla (vista oculta). */
  url: string | null;
  /** Último resaltado confirmado (para repintar al cambiar la cara bajo el cursor). */
  highlight: CadViewerHighlight | null;
  /** Cara bajo el cursor en modo picking (capa de hover, `--electric-bright`). */
  hoverFace: number | null;
  /** 09-28: wires de los bocetos (LineLoop/Line + vértices del seleccionado). */
  sketchGroup: THREE.Group | null;
  /** 09-28: vuelo de cámara en curso (cubo de orientación / casa); null ⇒ ninguno. */
  anim: CameraAnim | null;
  /** Color por sólido, sólidos ocultos y sólido destacado (lista de sólidos). */
  solidColors: CadSolidColors;
  hiddenSolids: ReadonlySet<number>;
  focusSolid: number | null;
  /** Material invisible de los grupos de triángulos de sólidos ocultos. */
  hiddenMaterial: THREE.Material | null;
  /** Aislar el destacado y el material translúcido de los demás sólidos. */
  isolate: boolean;
  ghostMaterial: THREE.MeshStandardMaterial | null;
  /** Vista de sección vigente, su plano y el grupo de tapas/contorno. */
  section: CadSection | null;
  sectionPlane: THREE.Plane | null;
  sectionGroup: THREE.Group | null;
}

/** Interpolación de la pose de la cámara (posición y objetivo) durante `CAMERA_FLY_MS`. */
interface CameraAnim {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  start: number;
}
const CAMERA_FLY_MS = 320;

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
    holdPose: false,
    loadToken: 0,
    url: null,
    highlight: null,
    hoverFace: null,
    sketchGroup: null,
    anim: null,
    solidColors: NO_SOLID_COLORS,
    hiddenSolids: NO_HIDDEN,
    focusSolid: null,
    hiddenMaterial: null,
    isolate: false,
    ghostMaterial: null,
    section: null,
    sectionPlane: null,
    sectionGroup: null,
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
  // Las tapas de la sección comparten la geometría que se libera: se rehacen con la malla nueva.
  disposeSectionGroup(st.sectionGroup);
  st.sectionGroup = null;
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
/** Caja de la malla montada `[min, max]` (mm); null si la malla no tiene triángulos. */
type MeshBox = [[number, number, number], [number, number, number]] | null;
type LoadDone = (ok: boolean, url: string, reason?: CadBlobFailure | "parse", box?: MeshBox) => void;
type LoadedMesh = { url: string; version: number; box: MeshBox };

/** Carga fallida: URL fuente y motivo (se muestra en el `Notice` de error de carga). */
interface LoadFailure {
  url: string;
  reason: string;
}

/** Único puente hacia el estado React: los setters de `useState` son estables. */
function loadDone(
  setLoaded: React.Dispatch<React.SetStateAction<LoadedMesh | null>>,
  setFailed: React.Dispatch<React.SetStateAction<LoadFailure | null>>,
): LoadDone {
  return (ok, url, reason, box) => {
    if (ok) setLoaded((prev) => ({ url, version: (prev?.version ?? 0) + 1, box: box ?? null }));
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
        if (!st.holdPose) fitCamera(st);
        st.fitted = false;
        onDone(true, url);
        return;
      }
      computeStlNormals(geom);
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
      // Con un boceto abierto la pose es suya; `fitted` sigue false y la próxima carga encuadra.
      if (!st.holdPose && (!st.fitted || cameraInsideMesh(st))) st.fitted = fitCamera(st);
      const bb = geom.boundingBox;
      onDone(true, url, undefined, bb ? [[bb.min.x, bb.min.y, bb.min.z], [bb.max.x, bb.max.y, bb.max.z]] : null);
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
    const electric = new THREE.Color(readToken("--electric", "dodgerblue"));
    const bright = new THREE.Color(readToken("--electric-bright", "deepskyblue"));
    const arr = colorAttr.array as Float32Array;
    for (let i = 0; i < colorAttr.count; i++) {
      arr[i * 3] = base.r;
      arr[i * 3 + 1] = base.g;
      arr[i * 3 + 2] = base.b;
    }
    /** Color base de una cara: el de su sólido (material) o el neutro. */
    const baseOf = (e: CadMeshIndexEntry | undefined): THREE.Color => {
      const rgb = e && typeof e.solid === "number" ? st.solidColors[e.solid] : null;
      return rgb ? new THREE.Color(rgb[0], rgb[1], rgb[2]) : base;
    };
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
    if (meshIndex) {
      // Capa 1: color de material por sólido (y el sólido destacado en la lista de sólidos).
      if (st.solidColors.length > 0 || st.focusSolid !== null) {
        for (const e of meshIndex) {
          const c = baseOf(e);
          paintFace(e, st.focusSolid !== null && e.solid === st.focusSolid ? c.clone().lerp(bright, FOCUS_MIX) : c);
        }
      }
      const byFace = new Map(meshIndex.map((e) => [e.face, e]));
      // Capa 2: caras del selector (resaltado confirmado).
      if (highlight) {
        for (const face of highlight.faces) {
          const e = byFace.get(face);
          if (e) paintFace(e, baseOf(e).clone().lerp(electric, HIGHLIGHT_MIX));
        }
      }
      // Capa 3 (picking): la cara bajo el cursor, ENCIMA del resaltado confirmado.
      if (st.hoverFace !== null) {
        const e = byFace.get(st.hoverFace);
        if (e) paintFace(e, baseOf(e).clone().lerp(bright, HOVER_MIX));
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
  raycaster.setFromCamera(ndc, viewCamera(st) ?? camera);
  // El raycast de three.js ignora el clipping y los grupos invisibles: se descartan aquí los
  // impactos en la parte cortada por la sección y en caras de sólidos ocultos.
  for (const hit of raycaster.intersectObject(mesh, false)) {
    if (hit.faceIndex == null) continue;
    if (st.sectionPlane && st.sectionPlane.distanceToPoint(hit.point) < 0) continue;
    const face = faceOfTriangle(meshIndex, hit.faceIndex);
    if (face === null) continue;
    if (st.hiddenSolids.size > 0) {
      const solid = meshIndex.find((e) => e.face === face)?.solid;
      if (typeof solid === "number" && st.hiddenSolids.has(solid)) continue;
    }
    return face;
  }
  return null;
}

/**
 * Visibilidad por sólido: grupos de triángulos contiguos con material 0 (visible), 1
 * (invisible, sólidos ocultos) o 2 (fantasma translúcido: los no destacados al aislar).
 * Sin nada oculto ni aislado la malla vuelve a un único material sin grupos. @internal
 */
export function applySolidVisibility(st: SceneState): void {
  const { mesh, material, meshIndex } = st;
  if (!mesh || !material) return;
  const geom = mesh.geometry;
  geom.clearGroups();
  const isolating = st.isolate && st.focusSolid !== null;
  if (!meshIndex || (st.hiddenSolids.size === 0 && !isolating)) {
    mesh.material = material;
    return;
  }
  if (!st.hiddenMaterial) st.hiddenMaterial = new THREE.MeshBasicMaterial({ visible: false });
  if (!st.ghostMaterial) {
    st.ghostMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(1, 1, 1),
      vertexColors: true,
      metalness: 0.2,
      roughness: 0.8,
      transparent: true,
      opacity: GHOST_OPACITY,
      depthWrite: false,
    });
  }
  // El fantasma sigue el corte de la sección vigente (mismo plano y misma cara).
  st.ghostMaterial.clippingPlanes = material.clippingPlanes;
  st.ghostMaterial.side = material.side;
  st.ghostMaterial.needsUpdate = true;
  const total = Math.floor(geom.getAttribute("position").count / 3);
  // Triángulo → estado (las caras sin sólido y los huecos del índice quedan visibles salvo al
  // aislar, que las deja en fantasma).
  const state = new Uint8Array(total);
  if (isolating) state.fill(2);
  for (const e of meshIndex) {
    const solid = typeof e.solid === "number" ? e.solid : null;
    const lo = Math.max(0, e.tri_start);
    const hi = Math.min(total, e.tri_end);
    if (solid !== null && st.hiddenSolids.has(solid)) state.fill(1, lo, hi);
    else if (isolating && solid === st.focusSolid) state.fill(0, lo, hi);
  }
  let start = 0;
  for (let tri = 1; tri <= total; tri++) {
    if (tri === total || state[tri] !== state[start]) {
      geom.addGroup(start * 3, (tri - start) * 3, state[start]);
      start = tri;
    }
  }
  mesh.material = [material, st.hiddenMaterial, st.ghostMaterial];
}

/** Sólido (índice del inventario) bajo el puntero, o null. @internal */
export function solidAt(
  st: SceneState,
  raycaster: THREE.Raycaster,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): number | null {
  const face = pickFaceAt(st, raycaster, clientX, clientY, rect);
  if (face === null || !st.meshIndex) return null;
  const direct = st.meshIndex[face];
  const entry = direct && direct.face === face ? direct : st.meshIndex.find((e) => e.face === face);
  return entry && typeof entry.solid === "number" ? entry.solid : null;
}

/**
 * Aplica la vista de sección: plano de corte en el material de la malla (a doble cara para
 * ver el interior de piezas abiertas) y el grupo de tapas + contorno. `section === null`
 * quita el corte. Se rehace al cambiar la malla, los colores o la visibilidad. @internal
 */
export function applySection(st: SceneState, section: CadSection | null): void {
  disposeSectionGroup(st.sectionGroup);
  st.sectionGroup = null;
  st.section = section;
  const { mesh, material, scene } = st;
  if (!material) return;
  const geometry = mesh?.geometry;
  if (geometry && !geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry?.boundingBox;
  if (!section || !mesh || !scene || !geometry || !box || box.isEmpty()) {
    st.sectionPlane = null;
    material.clippingPlanes = [];
    material.side = THREE.FrontSide;
    material.needsUpdate = true;
    if (st.ghostMaterial) {
      st.ghostMaterial.clippingPlanes = [];
      st.ghostMaterial.side = THREE.FrontSide;
      st.ghostMaterial.needsUpdate = true;
    }
    if (mesh) mesh.renderOrder = 0;
    return;
  }
  const plane = sectionPlane(section, box);
  st.sectionPlane = plane;
  material.clippingPlanes = [plane];
  material.side = THREE.DoubleSide;
  material.needsUpdate = true;
  if (st.ghostMaterial) {
    st.ghostMaterial.clippingPlanes = [plane];
    st.ghostMaterial.side = THREE.DoubleSide;
    st.ghostMaterial.needsUpdate = true;
  }
  // La pieza se pinta DESPUÉS de las tapas para ocultarlas cuando quedan detrás.
  mesh.renderOrder = 10_000;
  const neutral = new THREE.Color(readToken("--ink-muted", "gray"));
  const colorOf = (solid: number | null) => {
    const rgb = solid !== null ? st.solidColors[solid] : null;
    return rgb ? new THREE.Color(rgb[0], rgb[1], rgb[2]) : neutral;
  };
  const positions = geometry.getAttribute("position").array as Float32Array;
  const sources = section.caps ? capSources(positions, st.meshIndex, colorOf, st.hiddenSolids) : [];
  const [token, fallback] = SECTION_AXIS_TOKEN[section.axis];
  const group = buildSectionGroup(geometry, sources, plane, box, section, new THREE.Color(readToken(token, fallback)));
  scene.add(group);
  st.sectionGroup = group;
}

/** Color del contorno del corte: el del plano de origen perpendicular al eje (X → YZ…). */
const SECTION_AXIS_TOKEN: Record<CadSection["axis"], [string, string]> = {
  x: ["--warning", "orange"],
  y: ["--success", "seagreen"],
  z: ["--electric", "dodgerblue"],
};

/** Cambia la cara bajo el cursor y repinta (no-op si no cambió). @internal */
export function setHoverFace(st: SceneState, face: number | null): boolean {
  if (st.hoverFace === face) return false;
  st.hoverFace = face;
  paintHighlight(st, st.highlight);
  return true;
}

// ── 09-28: bocetos como wires y vuelo de cámara (cubo de orientación) ─────────

function disposeSketches(st: SceneState): void {
  const group = st.sketchGroup;
  if (!group) return;
  st.scene?.remove(group);
  group.traverse((obj) => {
    if (obj instanceof THREE.Line || obj instanceof THREE.Points || obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  st.sketchGroup = null;
}

/**
 * Pinta los wires de los bocetos: electric para los de un cuerpo sin volumen, electric-bright y
 * SIEMPRE visible (sin test de profundidad) para el del paso seleccionado, con sus vértices.
 * @internal
 */
export function paintSketches(st: SceneState, sketches: SketchWire[]): void {
  disposeSketches(st);
  const scene = st.scene;
  if (!scene || sketches.length === 0) return;
  const group = new THREE.Group();
  group.name = "sketches";
  const electric = new THREE.Color(readToken("--electric", "dodgerblue"));
  const bright = new THREE.Color(readToken("--electric-bright", "deepskyblue"));
  for (const wire of sketches) {
    if (wire.points.length < 2) continue;
    const flat = new Float32Array(wire.points.length * 3);
    wire.points.forEach((p, i) => {
      flat[i * 3] = p[0];
      flat[i * 3 + 1] = p[1];
      flat[i * 3 + 2] = p[2];
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(flat, 3));
    const selected = wire.emphasis === "selected";
    const mat = new THREE.LineBasicMaterial({
      color: selected ? bright : electric,
      transparent: true,
      opacity: selected ? 1 : 0.85,
      depthTest: !selected,
      depthWrite: false,
    });
    const line = wire.closed ? new THREE.LineLoop(geom, mat) : new THREE.Line(geom, mat);
    line.renderOrder = selected ? 3 : 2;
    group.add(line);
    // CV-4: el perfil cerrado de un paso `sketch`, sombreado sobre su plano (viewer/sketchFill).
    const fill = wire.fill ? sketchFillMesh(wire.fill, electric) : null;
    if (fill) group.add(fill);
    if (selected && wire.points.length <= 64) {
      const pts = new THREE.Points(
        geom.clone(),
        new THREE.PointsMaterial({ color: bright, size: 6, sizeAttenuation: false, depthTest: false, depthWrite: false }),
      );
      pts.renderOrder = 4;
      group.add(pts);
    }
  }
  scene.add(group);
  st.sketchGroup = group;
}

/** Dirección (unitaria, Z arriba) desde la que mira cada vista del cubo; `top`/`bottom` van un pelo inclinadas para no degenerar los OrbitControls. */
const VIEW_DIRECTIONS: Record<CubeView, THREE.Vector3> = {
  front: new THREE.Vector3(0, -1, 0),
  back: new THREE.Vector3(0, 1, 0),
  right: new THREE.Vector3(1, 0, 0),
  left: new THREE.Vector3(-1, 0, 0),
  top: new THREE.Vector3(0, -0.02, 1).normalize(),
  bottom: new THREE.Vector3(0, -0.02, -1).normalize(),
};

/** Centro y distancia actuales (objetivo de los controles y módulo de la pose) para volar sin cambiar el zoom. */
function flyTo(st: SceneState, dir: THREE.Vector3, target?: THREE.Vector3): void {
  const { camera, controls } = st;
  if (!camera || !controls) return;
  const toTarget = (target ?? controls.target).clone();
  const dist = Math.max(camera.position.distanceTo(controls.target), 1);
  const toPos = toTarget.clone().add(dir.clone().normalize().multiplyScalar(dist));
  st.anim = { fromPos: camera.position.clone(), toPos, fromTarget: controls.target.clone(), toTarget, start: performance.now() };
}

/** Un paso del vuelo por frame (ease-out cúbico); al terminar deja los controles en la pose final. */
function stepCameraFlight(st: SceneState): void {
  const anim = st.anim;
  const { camera, controls } = st;
  if (!anim || !camera || !controls) return;
  const k = Math.min(1, (performance.now() - anim.start) / CAMERA_FLY_MS);
  const e = 1 - Math.pow(1 - k, 3);
  camera.position.lerpVectors(anim.fromPos, anim.toPos, e);
  controls.target.lerpVectors(anim.fromTarget, anim.toTarget, e);
  if (k >= 1) st.anim = null;
}

/** Encuadra una caja `[min, max]` (un sólido): misma dirección de vista, objetivo en su centro
 *  y distancia ~2,5 veces su diagonal (con un mínimo para piezas diminutas). @internal */
export function flyToBox(st: SceneState, box: [readonly number[], readonly number[]]): void {
  const { camera, controls } = st;
  if (!camera || !controls) return;
  const lo = new THREE.Vector3(box[0][0], box[0][1], box[0][2]);
  const hi = new THREE.Vector3(box[1][0], box[1][1], box[1][2]);
  if (![lo.x, lo.y, lo.z, hi.x, hi.y, hi.z].every(Number.isFinite)) return;
  const center = lo.clone().add(hi).multiplyScalar(0.5);
  const diag = Math.max(hi.clone().sub(lo).length(), 1);
  const dir = camera.position.clone().sub(controls.target);
  if (dir.lengthSq() === 0) dir.set(1, 0.7, 1);
  const toPos = center.clone().add(dir.normalize().multiplyScalar(diag * 2.5));
  // El plano cercano se ajusta a la pieza pequeña para no recortarla al acercarse.
  camera.near = Math.min(camera.near, diag / 100);
  camera.updateProjectionMatrix();
  st.anim = { fromPos: camera.position.clone(), toPos, fromTarget: controls.target.clone(), toTarget: center, start: performance.now() };
}

/** Vista ortogonal alineada desde el cubo: misma distancia y mismo objetivo, sólo cambia la dirección. */
export function flyToView(st: SceneState, view: CubeView): void {
  flyTo(st, VIEW_DIRECTIONS[view]);
}

/** «Casa»: isométrica encuadrada sobre el bbox real (o los planos), con vuelo. */
export function flyHome(st: SceneState): void {
  const { camera, controls } = st;
  if (!camera || !controls) return;
  const before = { pos: camera.position.clone(), target: controls.target.clone() };
  fitCamera(st);
  const toPos = camera.position.clone();
  const toTarget = controls.target.clone();
  camera.position.copy(before.pos);
  controls.target.copy(before.target);
  st.anim = { fromPos: before.pos, toPos, fromTarget: before.target, toTarget, start: performance.now() };
}

export function CadViewer({
  url,
  meshIndexUrl = null,
  active,
  height: viewerHeight = "100%",
  workplanes = NO_WORKPLANES,
  datums = NO_DATUMS,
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
  sketches = NO_SKETCHES,
  solidColors = NO_SOLID_COLORS,
  hiddenSolids = NO_HIDDEN,
  focusSolid = null,
  isolateFocus = false,
  solidNames,
  onSolidClick,
  frameRequest = null,
  chrome = "hud",
  originPlanes,
  viewMode,
  apiRef,
  onSectionState,
}: CadViewerProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const stRef = useRef<SceneState>(emptyScene());
  const [webgl] = useState<boolean>(webglAvailable);
  // Estado React del visor, escrito SÓLO desde los callbacks del loader (asíncronos):
  // `loaded` = última malla montada (su URL y un contador que dispara el repintado del
  // resaltado); `failed` = URL cuya carga falló y su motivo. «Cargando» se DERIVA de ambos.
  const [loaded, setLoaded] = useState<LoadedMesh | null>(null);
  const [failed, setFailed] = useState<LoadFailure | null>(null);
  const [meshIndex, setMeshIndex] = useState<CadMeshIndexEntry[] | null>(null);
  const [showWorkplanes, setShowWorkplanes] = useState(true);
  const [ownPlanes, setVisiblePlanes] = useState<Record<WorkPlaneName, boolean>>({ XY: true, XZ: true, YZ: true });
  const visiblePlanes = originPlanes ?? ownPlanes;
  // 09-28: orientación de la cámara para el cubo (se escribe desde el bucle de render, throttled por giro real).
  const [cubeQuat, setCubeQuat] = useState<Quat>(IDENTITY_QUAT);
  // Vista de sección (estado del visor, no del documento): null ⇒ sin corte.
  const [section, setSection] = useState<CadSection | null>(null);
  // Etiqueta del sólido bajo el puntero (posición relativa al visor), fuera del modo picking.
  const [hoverSolid, setHoverSolid] = useState<{ solid: number; x: number; y: number } | null>(null);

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
      // Z arriba (el plano XY es el suelo, convención CAD): ANTES de crear los OrbitControls,
      // que fijan su cuaternión de referencia a partir de `object.up` en el constructor.
      camera.up.set(0, 0, 1);
      // `stencil: true`: las tapas de la vista de sección usan el stencil (desde r163 three.js
      // crea el renderer sin él por defecto).
      const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
      renderer.localClippingEnabled = true;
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

    const lastQuat = new THREE.Quaternion();
    const animate = () => {
      st.raf = requestAnimationFrame(animate);
      stepCameraFlight(st);
      controls.update();
      syncOrtho(st);
      renderer.render(scene, viewCamera(st) ?? camera);
      // Cubo de orientación: sólo se re-renderiza cuando la cámara giró de verdad.
      if (lastQuat.angleTo(camera.quaternion) > 1e-4) {
        lastQuat.copy(camera.quaternion);
        const q = camera.quaternion;
        setCubeQuat([q.x, q.y, q.z, q.w]);
      }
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
      disposeModes(st);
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
      disposeSketches(st);
      disposeSectionGroup(st.sectionGroup);
      st.hiddenMaterial?.dispose();
      st.ghostMaterial?.dispose();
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

  const getScene = useCallback(() => stRef.current.scene, []);
  useDatumOverlay(getScene, datums, loaded?.box, showWorkplanes, active);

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
    const st = stRef.current;
    st.solidColors = solidColors;
    st.focusSolid = focusSolid;
    paintHighlight(st, highlight);
  }, [highlight, meshIndex, meshVersion, solidColors, focusSolid]);

  // ── Visibilidad por sólido y vista de sección (se rehacen con la malla y los colores) ──
  useEffect(() => {
    const st = stRef.current;
    st.hiddenSolids = hiddenSolids;
    st.focusSolid = focusSolid;
    st.isolate = isolateFocus;
    applySolidVisibility(st);
  }, [hiddenSolids, meshIndex, meshVersion, focusSolid, isolateFocus]);

  // ── Encuadre de un sólido pedido desde fuera (lista de sólidos / ficha de selección) ──
  const frameSeq = frameRequest?.seq ?? 0;
  const frameBoxRef = useRef<CadFrameRequest["box"] | null>(null);
  useEffect(() => {
    frameBoxRef.current = frameRequest?.box ?? null;
  }, [frameRequest]);
  useEffect(() => {
    if (frameSeq > 0 && frameBoxRef.current) flyToBox(stRef.current, frameBoxRef.current);
  }, [frameSeq]);

  // ── Selección de sólidos con el ratón (fuera del modo picking de caras) ──────────────
  // Clic sin arrastrar ⇒ `onSolidClick(sólido | null)`; al mover, etiqueta con el nombre del
  // sólido bajo el puntero (raycast limitado por `HOVER_THROTTLE_MS`, nunca mientras se orbita).
  const solidNamesRef = useRef(solidNames);
  const onSolidClickRef = useRef(onSolidClick);
  useEffect(() => {
    solidNamesRef.current = solidNames;
    onSolidClickRef.current = onSolidClick;
  }, [solidNames, onSolidClick]);
  const clickable = !!onSolidClick;
  const hoverEnabled = !pickMode && (!!onSolidClick || !!solidNames);
  useEffect(() => {
    if (!hoverEnabled) return;
    const st = stRef.current;
    const renderer = st.renderer;
    if (!renderer) return;
    const canvas = renderer.domElement;
    const raycaster = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    let last = 0;
    let timer = 0;
    const hoverAt = (x: number, y: number) => {
      last = performance.now();
      const rect = canvas.getBoundingClientRect();
      const solid = solidAt(st, raycaster, x, y, rect);
      setHoverSolid(solid === null || !solidNamesRef.current?.[solid] ? null : { solid, x: x - rect.left, y: y - rect.top });
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.buttons !== 0) {
        setHoverSolid(null);
        return;
      }
      window.clearTimeout(timer);
      const wait = HOVER_THROTTLE_MS - (performance.now() - last);
      if (wait <= 0) hoverAt(ev.clientX, ev.clientY);
      else timer = window.setTimeout(() => hoverAt(ev.clientX, ev.clientY), wait);
    };
    const onLeave = () => {
      window.clearTimeout(timer);
      setHoverSolid(null);
    };
    const onDown = (ev: PointerEvent) => {
      down = { x: ev.clientX, y: ev.clientY };
    };
    const onUp = (ev: PointerEvent) => {
      const click = onSolidClickRef.current;
      if (!down || !click) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      down = null;
      if (moved > PICK_SLOP_PX || ev.button !== 0) return; // órbita o botón secundario
      click(solidAt(st, raycaster, ev.clientX, ev.clientY, canvas.getBoundingClientRect()));
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    return () => {
      window.clearTimeout(timer);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
    };
  }, [hoverEnabled, clickable, active, meshVersion]);

  useEffect(() => {
    const st = stRef.current;
    st.solidColors = solidColors;
    st.hiddenSolids = hiddenSolids;
    applySection(st, section);
  }, [section, meshIndex, meshVersion, solidColors, hiddenSolids, active]);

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
      if (face !== null) onPick(face, st.meshIndex?.find((e) => e.face === face) ?? null);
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
    flyHome(stRef.current);
    onFit?.();
  }, [onFit]);

  // ── CV-1: modos del visor (viewer/cadViewerModes) y mando para la carcasa del editor ──
  const preset = viewMode?.preset ?? null;
  const leftDrag = viewMode?.leftDrag ?? "orbit";
  const projection = viewMode?.projection ?? "perspective";
  const display = viewMode?.display ?? "shaded";
  useEffect(() => {
    if (preset) applyNavigation(stRef.current, mouseMapping(preset, leftDrag));
  }, [preset, leftDrag, active]);
  useEffect(() => {
    setProjection(stRef.current, projection);
  }, [projection]);
  useEffect(() => {
    applyDisplay(stRef.current, display);
  }, [display, meshVersion, section, active]);
  const hasMeshNow = url !== null && loaded !== null;
  useEffect(() => {
    onSectionState?.(section !== null, hasMeshNow);
  }, [section, hasMeshNow, onSectionState]);
  useEffect(() => {
    if (!apiRef) return;
    const st = stRef.current;
    apiRef.current = {
      fit: handleFit,
      view: (v) => (v === "iso" ? flyHome(st) : flyToView(st, v)),
      normalTo: (face) => {
        const n = faceNormal(st, face);
        if (n) flyAlong(st, n);
        return n !== null;
      },
      toggleSection: () => setSection((s) => (s ? null : DEFAULT_SECTION)),
      hitTest: (x, y) => {
        const canvas = st.renderer?.domElement;
        if (!canvas) return null;
        const face = pickFaceAt(st, new THREE.Raycaster(), x, y, canvas.getBoundingClientRect());
        if (face === null) return null;
        const entry = st.meshIndex?.find((e) => e.face === face) ?? null;
        return { face, entry, solid: entry && typeof entry.solid === "number" ? entry.solid : null };
      },
      lookAtPlane: (c, n, size) => {
        st.holdPose = true;
        flyToPlane(st, new THREE.Vector3(c[0], c[1], c[2]), new THREE.Vector3(n[0], n[1], n[2]), size);
      },
      releasePose: () => {
        st.holdPose = false;
      },
      internals: () => {
        const camera = viewCamera(st) ?? st.camera;
        if (!st.scene || !camera || !st.renderer) return null;
        return { scene: st.scene, camera, canvas: st.renderer.domElement, mesh: st.mesh, meshIndex: st.meshIndex,
                 sectionPlane: st.sectionPlane, hiddenSolids: st.hiddenSolids };
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, handleFit]);

  // ── 09-28: bocetos como wires (se repintan con la malla nueva: misma escena, otro grupo) ──
  useEffect(() => {
    paintSketches(stRef.current, sketches);
  }, [sketches, meshVersion, active]);

  // ── 09-28: cubo de orientación (quaternion de la cámara, escrito desde el bucle de render) ──
  const onCubeView = useCallback((view: CubeView) => flyToView(stRef.current, view), []);

  // ── Fallback textual accesible si WebGL no está disponible ────────────────────
  if (!webgl) {
    return (
      <div
        role="img"
        aria-label={t("cad.viewer.noWebgl")}
        className="flex h-full w-full items-center justify-center px-6 text-center"
        style={{
          minHeight: viewerHeight === "100%" ? "240px" : viewerHeight,
          background: "var(--surface-0)",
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
  const showEmpty = url === null && !error && sketches.length === 0;
  const slow = regenerating && elapsedS > SLOW_S;
  const canFit = hasMesh || Object.values(visiblePlanes).some(Boolean) || (showWorkplanes && workplanes.length > 0) || sketches.length > 0;
  const meshBox = hasMesh && loaded?.box ? new THREE.Box3(new THREE.Vector3(...loaded.box[0]), new THREE.Vector3(...loaded.box[1])) : null;
  const sectionMm = section && meshBox ? sectionCoordinate(section, meshBox) : null;

  return (
    <div
      className="relative w-full overflow-hidden"
      style={{ height: viewerHeight, minHeight: viewerHeight === "100%" ? undefined : "360px", background: "var(--surface-0)" }}
    >
      {/* Contenedor del canvas three.js — role="img" describe la geometría (accesibilidad). */}
      <div
        ref={ref}
        role="img"
        aria-label={t("cad.viewer.canvasLabel")}
        aria-busy={regenerating || isLoading}
        style={{ position: "absolute", inset: 0 }}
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
            className="mt-2 self-center rounded-full px-3 py-1"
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
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          style={{
            color: "var(--ink-muted)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
          }}
        >
          {t("cad.viewer.loading")}
        </div>
      ) : null}

      {/* Avisos del visor: sobre el HUD (bottom 56px), centrados y estrechos para no tapar la pieza. */}
      {showEmpty || (isFailed && !error) || error || (degraded && !error && url !== null) ? (
        <div className="pointer-events-none absolute inset-x-0 flex justify-center px-3" style={{ bottom: "60px" }}>
          <div className="pointer-events-auto w-full max-w-xl">
            {showEmpty ? <Notice tone="info">{t("cad.viewer.empty")}</Notice> : null}
            {isFailed && !error ? (
              <Notice tone="err">
                {t("cad.viewer.loadError")}
                {"\n"}
                {t("cad.viewer.loadErrorReason", { reason: failed?.reason ?? "parse" })}
              </Notice>
            ) : null}
            {error ? <Notice tone="err">{error}</Notice> : null}
            {degraded && !error && url !== null ? <Notice tone="info">{t("cad.degraded.viewerNotice")}</Notice> : null}
          </div>
        </div>
      ) : null}

      <CadViewerHud
        chrome={chrome}
        section={section}
        hasMesh={hasMesh}
        sectionMm={sectionMm}
        onSection={setSection}
        onToggleSection={() => setSection((s) => (s ? null : DEFAULT_SECTION))}
        triangles={triangles != null ? fmtInt(triangles) : "—"}
        tolerance={toleranceMm != null ? String(toleranceMm) : "—"}
        slowSeconds={slow ? Math.round(elapsedS) : null}
        stale={stale && !regenerating}
        degraded={degraded}
        visiblePlanes={visiblePlanes}
        onTogglePlane={(name) => setVisiblePlanes((prev) => ({ ...prev, [name]: !prev[name] }))}
        showWorkplanes={showWorkplanes}
        onToggleWorkplanes={() => setShowWorkplanes((v) => !v)}
        workplaneCount={workplanes.length}
        canFit={canFit}
        onFit={handleFit}
      />

      {/* Etiqueta del sólido bajo el puntero. */}
      {hoverSolid && hoverEnabled && solidNames?.[hoverSolid.solid] ? (
        <div
          className="pointer-events-none absolute rounded-md px-2 py-1"
          style={{
            left: `${hoverSolid.x + 14}px`,
            top: `${hoverSolid.y + 14}px`,
            background: "rgba(24,29,35,0.94)",
            border: `1px solid ${hoverSolid.solid === focusSolid ? "var(--electric)" : "rgba(255,255,255,0.14)"}`,
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--ink-primary)",
            whiteSpace: "nowrap",
            maxWidth: "320px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            zIndex: 20,
          }}
        >
          {solidNames[hoverSolid.solid]}
        </div>
      ) : null}

      {/* Cubo de orientación (abajo a la derecha; arriba a la derecha en el editor CAD, CV-1). */}
      <div className="absolute" style={chrome === "cad" ? { right: "16px", top: "14px" } : { right: "16px", bottom: "16px" }}>
        <ViewCube quaternion={cubeQuat} onView={onCubeView} onHome={handleFit} />
      </div>
    </div>
  );
}

export default CadViewer;
