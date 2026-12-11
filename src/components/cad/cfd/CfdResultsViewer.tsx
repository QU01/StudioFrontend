"use client";

// CfdResultsViewer — visor 3D de la pantalla 5 «Resultados» (plan CFD nativo, 6.3 → 12.3–12.5, 12.8).
//
// Ciclo de vida como `FemResultViewer`: la escena se crea una vez y se libera al desmontar. Se dibuja
// bajo demanda (al mover la cámara o cambiar algo), no en un bucle continuo.
//
// Actualizaciones separadas (H12): la topología (qué triángulos se ven) sólo se rehace al cambiar la
// superficie o las zonas; los valores y la escala sólo actualizan atributos y uniformes (los buffers se
// conservan); la opacidad sólo toca el material.
//
// Color científico (H08): sin iluminación (`MeshBasicMaterial`) para no alterar la escala; la
// orientación la dan una geometría iluminada aparte (capa de contexto: las zonas que no llevan campo, o
// toda la superficie si no hay campo), las aristas y el alambre. La LUT está en sRGB; three.js trata los
// colores como lineales y codifica la salida en sRGB. En superficie se reconstruye el escalar en los
// nodos por área y zona; la GPU lo interpola antes de aplicar la LUT, también con niveles discretos.
//
// Cámara (12.4): perspectiva u ortográfica, seis vistas e isométrica respecto a la vertical del caso,
// encuadre al cuerpo, a la selección o al dominio. Cambiar de campo no la mueve.
//
// Cortes y líneas (13.2, 13.5): varios cortes con nombre a la vez (por celda, cada triángulo con su
// color plano), el plano del corte activo como un cuadrado translúcido con un manipulador que lo
// desplaza a lo largo de su normal (al soltar, el corte pasa a esa posición en metros) y las semillas
// de las líneas (azul en el fluido, rojo rechazadas).
//
// Rendimiento (17.4): el picking de la superficie recorre un árbol de cajas (`cfdPick`), construido la
// primera vez que se pasa el ratón tras cambiar la topología, en vez de probar cada triángulo. Al
// orbitar una superficie grande (más de `LOD_TRIANGLES`), el alambre y las aristas se ocultan hasta
// soltar: es un nivel de detalle de interacción. La geometría a la vista no se simplifica nunca,
// y nada de lo que se integra pasa por el visor. Las isosuperficies y los umbrales (17.1) se dibujan
// como cortes.

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { StreamlinesResult, SurfaceData } from "@/lib/cfdNative";
import { writeLinear, type ResolvedScale } from "@/lib/cfdScale";
import type { CameraState, Layers, LegendState } from "@/lib/cfdView";
import { useT } from "@/lib/i18n";
import { fmt, mono } from "./cfdUi";
import { CfdLegend, drawLegends, type LegendItem, type LegendTexts } from "./CfdLegend";
import type { CameraCommand, CameraPreset, SliceLayerView } from "./useCfdResultsView";
import { diagnosticGeometry } from "@/lib/cfdDiagnosticGeometry";
import type { DiagnosticEntity } from "@/lib/cfdDiagnostics";
import { glyphGeometry } from "@/lib/cfdGlyphs";
import type { GlyphData } from "@/lib/cfdAnalysis";
import { buildBvh, raycastBvh, type TriBvh } from "@/lib/cfdPick";
import { surfaceInterpolation, type SurfaceInterpolation } from "@/lib/cfdSurfaceInterpolation";
import { surfaceFieldMaterial } from "@/lib/cfdSurfaceMaterial";

/** Triángulos de superficie a partir de los cuales se ocultan alambre y aristas mientras se orbita. */
export const LOD_TRIANGLES = 150_000;

/** Lo que el visor ofrece a quien lo monta: exportación y comprobaciones de píxel. */
export interface ViewerApi {
  exportPng: () => Promise<Blob | null>;
  /** RGBA del píxel (CSS px desde arriba a la izquierda) tras dibujar. */
  readPixel: (x: number, y: number) => [number, number, number, number] | null;
  /** Posición en pantalla (CSS px) de un punto del modelo. */
  project: (p: [number, number, number]) => [number, number] | null;
  render: () => void;
}

export interface CfdResultsViewerProps {
  active: boolean;
  surface: SurfaceData | null;
  /** Un valor por cara de contorno del campo de superficie (o null: superficie gris iluminada). */
  surfaceValues: Float32Array | null;
  surfaceScale: ResolvedScale | null;
  zoneShown: (z: number) => boolean;
  selectedZone: number | null;
  onSelectZone?: (z: number | null) => void;
  onPickFace?: (face: number) => void;
  diagnosticEntity?: DiagnosticEntity | null;
  glyphs?: GlyphData | null;
  probePoint?: number[] | null;
  /** Cortes visibles; `values` null: gris (calculado con otro campo). */
  slices: SliceLayerView[];
  sliceScale: ResolvedScale | null;
  /** Plano del corte activo (cuadrado translúcido y manipulador). */
  planePreview?: { origin: number[]; normal: number[]; size: number; pending: boolean } | null;
  /** Al soltar el manipulador: distancia d del plano n·x = d. */
  onPlaneDrag?: (d: number) => void;
  /** Semillas de las líneas: posiciones y si caen en el fluido. */
  seedPoints?: { points: number[]; ok: boolean[] } | null;
  lines: StreamlinesResult | null;
  lineValues: (number | null)[][] | null;
  linesScale: ResolvedScale | null;
  layers: Layers;
  legendItems: LegendItem[];
  legend: LegendState;
  readout: { surface: string; surfaceUnit: string; volume: string; volumeUnit: string };
  vertical?: number[] | null;
  cameraCommand?: CameraCommand | null;
  onCamera?: (c: CameraState) => void;
  /** Rótulo de instantánea parcial («campos parciales, iteración N»). */
  banner?: string | null;
  /** Texto de procedencia para la exportación (corrida, dataset, campo). */
  annotation?: string;
  apiRef?: { current: ViewerApi | null };
}

const GREY = new THREE.Color("#B0BEC5");
const NEUTRAL = [0.26, 0.29, 0.32]; // lineal: un gris para una escala que no se puede aplicar
const EDGE = "#0A0E14";
const SELECT = "#3AA0FF";
const REJECTED = "#EF4444";

interface SceneState {
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  persp: THREE.PerspectiveCamera | null;
  ortho: THREE.OrthographicCamera | null;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera | null;
  controls: OrbitControls | null;
  observer: ResizeObserver | null;
  pending: number;
  surface: THREE.Mesh | null;
  surfaceFaces: Uint32Array | null;
  surfaceField?: { nodes: Uint32Array; interpolation: SurfaceInterpolation; update: ReturnType<typeof surfaceFieldMaterial>["update"] } | null;
  surfaceBvh: TriBvh | null;
  /** Orbitando una superficie grande: alambre y aristas ocultos hasta soltar. */
  lod: boolean;
  context: THREE.Mesh | null;
  edges: THREE.LineSegments | null;
  wire: THREE.LineSegments | null;
  outline: THREE.LineSegments | null;
  slices: THREE.Group | null;
  plane: THREE.Object3D | null;
  gizmo: TransformControls | null;
  seeds: THREE.Points | null;
  lines: THREE.LineSegments | null;
  framedFor: SurfaceData | null;
  orthoHalf: number;
}

function dispose(obj: THREE.Object3D | null) {
  obj?.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
    // la superficie alterna dos materiales (color sin luz / gris iluminado): se liberan los dos
    for (const k of ["basic", "lit"]) (o.userData[k] as THREE.Material | undefined)?.dispose();
  });
  obj?.removeFromParent();
}

const ids = new WeakMap<object, number>();
let nextId = 0;
/** Identidad estable de un array (para saber si la geometría de un corte cambió sin compararla). */
function identity(o: object): number {
  let v = ids.get(o);
  if (v === undefined) ids.set(o, (v = ++nextId));
  return v;
}

function setOpacity(mat: THREE.Material, opacity: number) {
  mat.opacity = opacity;
  mat.transparent = opacity < 1;
  mat.depthWrite = opacity >= 1;
  mat.needsUpdate = true;
}

/** Aristas de los polígonos (no las diagonales del abanico) de las caras que cumplen `keep`. */
function polygonEdges(surface: SurfaceData, keep: (face: number) => boolean): Float32Array {
  const { points, triangles, triFace } = surface;
  const out: number[] = [];
  const push = (a: number, b: number) => out.push(points[3 * a], points[3 * a + 1], points[3 * a + 2], points[3 * b], points[3 * b + 1], points[3 * b + 2]);
  let k = 0;
  while (k < triFace.length) {
    const f = triFace[k];
    let end = k;
    while (end + 1 < triFace.length && triFace[end + 1] === f) end++;
    if (keep(f)) {
      // abanico desde el primer nodo: v0 v1 … vn; bordes v0v1, vjvj+1 y vnv0
      push(triangles[3 * k], triangles[3 * k + 1]);
      for (let j = k; j <= end; j++) push(triangles[3 * j + 1], triangles[3 * j + 2]);
      push(triangles[3 * end + 2], triangles[3 * k]);
    }
    k = end + 1;
  }
  return new Float32Array(out);
}

function boxOf(points: ArrayLike<number>, idx?: Iterable<number>): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  if (idx) for (const i of idx) box.expandByPoint(v.set(points[3 * i], points[3 * i + 1], points[3 * i + 2]));
  else for (let i = 0; i < points.length; i += 3) box.expandByPoint(v.set(points[i], points[i + 1], points[i + 2]));
  return box;
}

function zoneNodes(surface: SurfaceData, keep: (zone: number) => boolean): number[] {
  const out = new Set<number>();
  for (let k = 0; k < surface.triFace.length; k++) {
    if (!keep(surface.faceZone[surface.triFace[k]])) continue;
    for (let j = 0; j < 3; j++) out.add(surface.triangles[3 * k + j]);
  }
  return [...out];
}

/** Base horizontal (h1, h2) y vertical (v) del caso, mano derecha. */
function caseBasis(vertical: number[] | null | undefined) {
  const v = new THREE.Vector3(...((vertical && vertical.length === 3 ? vertical : [0, 0, 1]) as [number, number, number])).normalize();
  if (!Number.isFinite(v.x) || v.lengthSq() < 0.5) v.set(0, 0, 1);
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const a = axes.reduce((best, x) => (Math.abs(x.dot(v)) < Math.abs(best.dot(v)) ? x : best));
  const h1 = a.clone().sub(v.clone().multiplyScalar(a.dot(v))).normalize();
  const h2 = v.clone().cross(h1).normalize();
  return { h1, h2, v };
}

export function CfdResultsViewer(props: CfdResultsViewerProps) {
  const { active, surface, surfaceValues, surfaceScale, zoneShown, selectedZone, onSelectZone, slices, sliceScale, planePreview, onPlaneDrag, seedPoints, lines, lineValues, linesScale, layers, legendItems, legend, readout, vertical, cameraCommand, onCamera, banner, annotation, apiRef } = props;
  const t = useT();
  const host = useRef<HTMLDivElement | null>(null);
  const st = useRef<SceneState>({ renderer: null, scene: null, persp: null, ortho: null, camera: null, controls: null, observer: null, pending: 0, surface: null, surfaceFaces: null, surfaceBvh: null, lod: false, context: null, edges: null, wire: null, outline: null, slices: null, plane: null, gizmo: null, seeds: null, lines: null, framedFor: null, orthoHalf: 1 });
  const [readoutState, setReadout] = useState<{ x: number; y: number; text: string } | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  // Últimas props, para las funciones que se llaman desde varios efectos y desde la API.
  const latest = useRef({ onCamera, legendItems, legend, banner, annotation, vertical, surfaceValues, surfaceScale, slices, sliceScale, lineValues, linesScale, layers, onPlaneDrag });
  useEffect(() => {
    latest.current = { onCamera, legendItems, legend, banner, annotation, vertical, surfaceValues, surfaceScale, slices, sliceScale, lineValues, linesScale, layers, onPlaneDrag };
  });

  const texts: LegendTexts = {
    nan: t("cad.cfd.view.nan"),
    below: t("cad.cfd.view.below"),
    above: t("cad.cfd.view.above"),
    extremes: t("cad.cfd.view.extremes"),
    error: (e) => t(`cad.cfd.view.scaleError_${e}`),
  };
  const textsRef = useRef(texts);
  useEffect(() => {
    textsRef.current = texts;
  });

  const draw = () => {
    const s = st.current;
    if (s.renderer && s.scene && s.camera) s.renderer.render(s.scene, s.camera);
  };
  const invalidate = () => {
    const s = st.current;
    if (s.pending || !s.renderer) return;
    s.pending = requestAnimationFrame(() => {
      s.pending = 0;
      draw();
    });
  };
  const snapshot = (): CameraState | null => {
    const s = st.current;
    if (!s.camera || !s.controls) return null;
    const c = s.camera;
    const v = (x: THREE.Vector3) => [x.x, x.y, x.z] as [number, number, number];
    return { projection: c === s.ortho ? "orthographic" : "perspective", position: v(c.position), target: v(s.controls.target), up: v(c.up), fov: s.persp?.fov ?? 40, zoom: c.zoom };
  };
  const emitCamera = () => {
    const snap = snapshot();
    if (snap) latest.current.onCamera?.(snap);
  };

  /** Colores de la superficie con la escala vigente; sin campo, la superficie es la geometría iluminada. */
  const applySurfaceColors = () => {
    const s = st.current;
    const mesh = s.surface;
    const { surfaceValues: values, surfaceScale: scale } = latest.current;
    if (!mesh || !s.surfaceFaces || !s.surfaceField) return;
    const colored = !!values && !!scale;
    if (colored) {
      const attr = mesh.geometry.getAttribute("cfdValue") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const valid = mesh.geometry.getAttribute("cfdValid") as THREE.BufferAttribute;
      const field = s.surfaceField;
      const nodal = field.interpolation.values(values);
      const faces = s.surfaceFaces;
      for (let i = 0; i < faces.length; i++) {
        // Una cara sin dato sigue sin dato: no se rellena con los vecinos.
        const finite = Number.isFinite(values[faces[i]]);
        for (let j = 0; j < 3; j++) {
          const k = 3 * i + j;
          const v = nodal[field.nodes[k]];
          arr[k] = finite && Number.isFinite(v) ? v : 0;
          valid.setX(k, finite && Number.isFinite(v) ? 1 : 0);
        }
      }
      attr.needsUpdate = true;
      valid.needsUpdate = true;
      field.update(scale);
    }
    mesh.material = colored ? mesh.userData.basic : mesh.userData.lit;
  };

  const applySliceColors = () => {
    const s = st.current;
    const { slices: layersIn, sliceScale: scale } = latest.current;
    if (!s.slices) return;
    const byId = new Map(layersIn.map((l) => [l.id, l]));
    for (const child of s.slices.children) {
      const mesh = child as THREE.Mesh;
      const values = byId.get(mesh.userData.id as string)?.values ?? null;
      mesh.userData.values = values;
      const attr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length / 3; i++) {
        if (values && scale?.range) writeLinear(values[i], scale, arr, 3 * i);
        else arr.set(NEUTRAL, 3 * i);
      }
      attr.needsUpdate = true;
    }
  };

  const applyLineColors = () => {
    const s = st.current;
    const { lineValues: values, linesScale: scale } = latest.current;
    if (!s.lines || !values) return;
    const attr = s.lines.geometry.getAttribute("color") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    let o = 0;
    for (const vals of values) {
      for (let i = 0; i + 1 < vals.length; i++) {
        for (const v of [vals[i], vals[i + 1]]) {
          if (scale?.range) writeLinear(v, scale, arr, o);
          else arr.set(NEUTRAL, o);
          o += 3;
        }
      }
    }
    attr.needsUpdate = true;
  };

  /** Visibilidad y opacidad de cada capa: sólo materiales. */
  const applyLayers = () => {
    const s = st.current;
    const L = latest.current.layers;
    if (s.surface) {
      s.surface.visible = L.surface.visible;
      setOpacity(s.surface.userData.basic, L.surface.opacity);
      setOpacity(s.surface.userData.lit, L.surface.opacity);
    }
    const pairs: [THREE.Object3D | null, { visible: boolean; opacity: number }][] = [
      [s.context, L.context],
      [s.edges, L.edges],
      [s.wire, L.wireframe],
      [s.lines, L.streamlines],
    ];
    for (const [obj, layer] of pairs) {
      if (!obj) continue;
      obj.visible = layer.visible && !(s.lod && (obj === s.edges || obj === s.wire));
      setOpacity((obj as THREE.Mesh).material as THREE.Material, layer.opacity);
    }
    if (s.slices) {
      s.slices.visible = L.slice.visible;
      for (const child of s.slices.children) setOpacity((child as THREE.Mesh).material as THREE.Material, L.slice.opacity);
    }
  };

  // Escena: una vez, con el visor activo.
  useEffect(() => {
    const el = host.current;
    const s = st.current;
    if (!active || !el || s.renderer) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      if (!renderer.getContext()) throw new Error("WebGL context unavailable");
    } catch (e) {
      queueMicrotask(() => setWebglError(e instanceof Error ? e.message : String(e)));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    el.appendChild(renderer.domElement);
    renderer.domElement.addEventListener("webglcontextlost", (ev) => {
      ev.preventDefault();
      setWebglError("webglcontextlost");
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 0.8);
    sun.position.set(1, -1, 2);
    scene.add(sun);
    const persp = new THREE.PerspectiveCamera(40, 1, 0.001, 1000);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 1000);
    const { v } = caseBasis(latest.current.vertical);
    persp.up.copy(v);
    ortho.up.copy(v);
    const controls = new OrbitControls(persp, renderer.domElement);
    controls.enableDamping = false;
    controls.addEventListener("change", invalidate);
    controls.addEventListener("end", emitCamera);
    controls.addEventListener("start", () => {
      const tris = (s.surface?.geometry.getAttribute("position")?.count ?? 0) / 3;
      if (tris <= LOD_TRIANGLES) return;
      s.lod = true;
      applyLayers();
    });
    controls.addEventListener("end", () => {
      if (!s.lod) return;
      s.lod = false;
      applyLayers();
      invalidate();
    });
    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h);
      persp.aspect = w / h;
      persp.updateProjectionMatrix();
      ortho.left = -s.orthoHalf * (w / h);
      ortho.right = s.orthoHalf * (w / h);
      ortho.top = s.orthoHalf;
      ortho.bottom = -s.orthoHalf;
      ortho.updateProjectionMatrix();
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    // Escena nueva (también al volver a montar en StrictMode): las capas y el encuadre se rehacen en ella.
    // Manipulador del plano del corte: sólo traslada a lo largo de la normal (eje X local del soporte).
    const gizmo = new TransformControls(persp, renderer.domElement);
    gizmo.setMode("translate");
    gizmo.setSpace("local");
    gizmo.showY = false;
    gizmo.showZ = false;
    gizmo.addEventListener("dragging-changed", (ev) => {
      controls.enabled = !(ev as unknown as { value: boolean }).value;
    });
    gizmo.addEventListener("change", invalidate);
    gizmo.addEventListener("mouseUp", () => {
      const obj = gizmo.object;
      const n = obj?.userData.normal as THREE.Vector3 | undefined;
      if (obj && n) latest.current.onPlaneDrag?.(obj.position.dot(n));
    });
    const helper = gizmo.getHelper();
    helper.visible = false;
    scene.add(helper);
    Object.assign(s, { renderer, scene, persp, ortho, camera: persp, controls, observer, surface: null, surfaceFaces: null, context: null, edges: null, wire: null, outline: null, slices: null, plane: null, gizmo, seeds: null, lines: null, framedFor: null });
    resize();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la escena se crea una vez; las funciones leen refs
  }, [active]);

  useEffect(() => {
    const s = st.current;
    return () => {
      cancelAnimationFrame(s.pending);
      s.observer?.disconnect();
      for (const o of [s.surface, s.context, s.edges, s.wire, s.outline, s.slices, s.plane, s.seeds, s.lines]) dispose(o);
      s.gizmo?.detach();
      s.gizmo?.dispose();
      s.controls?.dispose();
      s.renderer?.dispose();
      s.renderer?.domElement.remove();
      s.renderer = null;
      s.pending = 0;
    };
  }, []);

  // ── cámara ──
  useEffect(() => {
    const scene = st.current.scene;
    if (!scene || !props.diagnosticEntity) return;
    const group = diagnosticGeometry(props.diagnosticEntity);
    scene.add(group);
    invalidate();
    return () => { dispose(group); invalidate(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only selection changes its geometry
  }, [active, props.diagnosticEntity]);

  useEffect(() => {
    const scene = st.current.scene;
    if (!scene || !props.glyphs) return;
    const group = glyphGeometry(props.glyphs);
    scene.add(group); invalidate();
    return () => { dispose(group); invalidate(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataset-bound geometry
  }, [active, props.glyphs]);

  useEffect(() => {
    const scene = st.current.scene;
    if (!scene || !props.probePoint) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(props.probePoint, 3));
    const point = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#5CC8E8", size: 12, sizeAttenuation: false, depthTest: false }));
    scene.add(point); invalidate();
    return () => { dispose(point); invalidate(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selected pinned probe
  }, [active, props.probePoint]);

  const fitTo = (box: THREE.Box3, dir?: THREE.Vector3) => {
    const s = st.current;
    if (!s.camera || !s.controls || box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length() || 1;
    const d = (dir ?? s.camera.position.clone().sub(s.controls.target)).normalize();
    if (d.lengthSq() < 0.5) d.set(1, -1, 1).normalize();
    for (const c of [s.persp!, s.ortho!]) {
      c.near = size / 1000;
      c.far = size * 100;
    }
    s.camera.position.copy(center).add(d.multiplyScalar(size * 1.5));
    s.controls.target.copy(center);
    s.orthoHalf = size * 0.55;
    s.ortho!.zoom = 1;
    const el = host.current;
    const aspect = el ? (el.clientWidth || 1) / (el.clientHeight || 1) : 1;
    Object.assign(s.ortho!, { left: -s.orthoHalf * aspect, right: s.orthoHalf * aspect, top: s.orthoHalf, bottom: -s.orthoHalf });
    s.persp!.updateProjectionMatrix();
    s.ortho!.updateProjectionMatrix();
    s.controls.update();
  };

  const switchCamera = (cam: THREE.PerspectiveCamera | THREE.OrthographicCamera) => {
    const s = st.current;
    if (!s.camera || !s.controls || s.camera === cam) return;
    cam.position.copy(s.camera.position);
    cam.up.copy(s.camera.up);
    s.camera = cam;
    s.controls.object = cam;
    if (s.gizmo) s.gizmo.camera = cam;
    s.controls.update();
  };

  const bodyBox = () => {
    const s = surface;
    if (!s) return new THREE.Box3();
    const walls = new Set(s.index.zones.filter((z) => z.kind === "wall" || z.kind === "patch").map((z) => z.index));
    const nodes = zoneNodes(s, (z) => walls.has(z));
    return nodes.length ? boxOf(s.points, nodes) : boxOf(s.points);
  };

  useEffect(() => {
    const s = st.current;
    if (!cameraCommand || !s.camera || !s.controls || !surface) return;
    const { h1, h2, v } = caseBasis(vertical);
    if (cameraCommand.kind === "projection") {
      switchCamera(cameraCommand.projection === "orthographic" ? s.ortho! : s.persp!);
    } else if (cameraCommand.kind === "preset") {
      const dirs: Record<CameraPreset, THREE.Vector3> = {
        "+x": new THREE.Vector3(1, 0, 0), "-x": new THREE.Vector3(-1, 0, 0),
        "+y": new THREE.Vector3(0, 1, 0), "-y": new THREE.Vector3(0, -1, 0),
        "+z": new THREE.Vector3(0, 0, 1), "-z": new THREE.Vector3(0, 0, -1),
        iso: h1.clone().sub(h2).add(v.clone().multiplyScalar(0.8)).normalize(),
      };
      const d = dirs[cameraCommand.preset];
      // Mirando a lo largo de la vertical, «arriba» pasa a ser la primera horizontal.
      s.camera.up.copy(Math.abs(d.dot(v)) > 0.99 ? h1 : v);
      fitTo(bodyBox(), d);
    } else if (cameraCommand.kind === "frame") {
      const box =
        cameraCommand.target === "domain"
          ? boxOf(surface.points)
          : cameraCommand.target === "selection"
            ? (() => {
                const nodes = zoneNodes(surface, selectedZone !== null ? (z) => z === selectedZone : zoneShown);
                return nodes.length ? boxOf(surface.points, nodes) : bodyBox();
              })()
            : bodyBox();
      fitTo(box);
    } else if (cameraCommand.kind === "set") {
      const c = cameraCommand.state;
      switchCamera(c.projection === "orthographic" ? s.ortho! : s.persp!);
      s.camera.position.set(...c.position);
      s.camera.up.set(...c.up);
      s.controls.target.set(...c.target);
      s.persp!.fov = c.fov;
      s.camera.zoom = c.zoom;
      s.camera.updateProjectionMatrix();
      s.controls.update();
    }
    invalidate();
    emitCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al llegar una orden nueva
  }, [cameraCommand?.nonce, active]);

  // ── superficie: topología (zonas visibles) ──
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    for (const o of [s.surface, s.context, s.edges, s.wire]) dispose(o);
    s.surface = s.context = s.edges = s.wire = null;
    s.surfaceFaces = null;
    s.surfaceField = null;
    s.surfaceBvh = null;
    if (!surface) {
      invalidate();
      return;
    }
    const { points, triangles, triFace, faceZone } = surface;
    const shown: number[] = [];
    const hidden: number[] = [];
    for (let k = 0; k < triFace.length; k++) (zoneShown(faceZone[triFace[k]]) ? shown : hidden).push(k);
    const build = (keep: number[]) => {
      const pos = new Float32Array(keep.length * 9);
      keep.forEach((k, i) => {
        for (let j = 0; j < 3; j++) {
          const p = triangles[3 * k + j];
          pos.set(points.subarray(3 * p, 3 * p + 3), 9 * i + 3 * j);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      return geo;
    };
    const geo = build(shown);
    geo.setAttribute("cfdValue", new THREE.BufferAttribute(new Float32Array(shown.length * 3), 1));
    geo.setAttribute("cfdValid", new THREE.BufferAttribute(new Float32Array(shown.length * 3), 1));
    const field = surfaceFieldMaterial();
    const interpolation = surfaceInterpolation(surface);
    const nodes = new Uint32Array(shown.length * 3);
    shown.forEach((k, i) => nodes.set(interpolation.cornerNodes.subarray(3 * k, 3 * k + 3), 3 * i));
    s.surfaceField = { nodes, interpolation, update: field.update };
    const mesh = new THREE.Mesh(geo, field.material);
    mesh.userData.basic = mesh.material;
    mesh.userData.lit = new THREE.MeshLambertMaterial({ color: GREY, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    s.scene.add(mesh);
    s.surface = mesh;
    s.surfaceFaces = Uint32Array.from(shown, (k) => triFace[k]);
    const ctx = new THREE.Mesh(build(hidden), new THREE.MeshLambertMaterial({ color: GREY, side: THREE.DoubleSide }));
    s.scene.add(ctx);
    s.context = ctx;
    const edges = new THREE.BufferGeometry();
    edges.setAttribute("position", new THREE.BufferAttribute(polygonEdges(surface, (f) => zoneShown(faceZone[f])), 3));
    s.edges = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: EDGE }));
    s.scene.add(s.edges);
    s.wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: EDGE }));
    s.scene.add(s.wire);
    if (s.framedFor !== surface && s.camera && s.controls) {
      const { h1, h2, v } = caseBasis(vertical);
      s.camera.up.copy(v);
      fitTo(bodyBox(), h1.clone().sub(h2).add(v.clone().multiplyScalar(0.8)).normalize());
      s.framedFor = surface;
      emitCamera();
    }
    applySurfaceColors();
    applyLayers();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la topología sólo depende de la superficie y las zonas
  }, [surface, zoneShown, active]);

  // ── superficie: escalar nodal y escala (sin reconstruir geometría) ──
  useEffect(() => {
    applySurfaceColors();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceValues, surfaceScale]);

  // ── materiales y visibilidad de las capas ──
  useEffect(() => {
    applyLayers();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers]);

  // ── selección visual (contorno de la zona; no cambia las zonas de las fuerzas) ──
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.outline);
    s.outline = null;
    if (surface && selectedZone !== null) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(polygonEdges(surface, (f) => surface.faceZone[f] === selectedZone), 3));
      s.outline = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: SELECT }));
      s.outline.renderOrder = 2;
      s.scene.add(s.outline);
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surface, selectedZone, active]);

  // ── cortes: geometría al llegar (una malla por corte), color con la escala ──
  const sliceTopology = slices.map((l) => `${l.id}:${identity(l.points)}`).join("|");
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.slices);
    s.slices = null;
    if (slices.length) {
      const group = new THREE.Group();
      for (const l of slices) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(l.points, 3));
        geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(l.points.length), 3));
        if (l.triangles) geo.setIndex(new THREE.BufferAttribute(l.triangles, 1));
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        mesh.userData.id = l.id;
        group.add(mesh);
      }
      s.slices = group;
      s.scene.add(group);
    }
    applySliceColors();
    applyLayers();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la geometría sólo cambia con los puntos de cada corte
  }, [sliceTopology, active]);

  useEffect(() => {
    applySliceColors();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slices, sliceScale]);

  // ── plano del corte activo: cuadrado translúcido y manipulador ──
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    s.gizmo?.detach();
    if (s.gizmo) s.gizmo.getHelper().visible = false;
    dispose(s.plane);
    s.plane = null;
    if (planePreview) {
      const n = new THREE.Vector3(...(planePreview.normal as [number, number, number])).normalize();
      const holder = new THREE.Object3D();
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), n);
      holder.position.set(...(planePreview.origin as [number, number, number]));
      holder.userData.normal = n;
      const size = planePreview.size || 1;
      const square = new THREE.PlaneGeometry(size, size);
      // El relleno sólo marca un plano pendiente: sobre un corte calculado teñiría su color científico.
      if (planePreview.pending) {
        const quad = new THREE.Mesh(square, new THREE.MeshBasicMaterial({ color: SELECT, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
        quad.rotation.y = Math.PI / 2; // la normal del cuadrado (+Z) pasa a ser el eje X del soporte
        holder.add(quad);
      }
      const frame = new THREE.LineSegments(new THREE.EdgesGeometry(square), new THREE.LineBasicMaterial({ color: SELECT, transparent: true, opacity: planePreview.pending ? 0.9 : 0.4 }));
      frame.rotation.y = Math.PI / 2;
      holder.add(frame);
      s.scene.add(holder);
      s.plane = holder;
      if (s.gizmo && latest.current.onPlaneDrag) {
        s.gizmo.attach(holder);
        s.gizmo.size = 0.8;
        s.gizmo.getHelper().visible = true;
      }
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planePreview?.origin.join(","), planePreview?.normal.join(","), planePreview?.size, planePreview?.pending, active, !!onPlaneDrag]);

  // ── semillas de las líneas ──
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.seeds);
    s.seeds = null;
    if (seedPoints?.points.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(seedPoints.points, 3));
      const ok = new THREE.Color(SELECT), bad = new THREE.Color(REJECTED);
      const col = new Float32Array(seedPoints.points.length);
      seedPoints.ok.forEach((v, i) => (v ? ok : bad).toArray(col, 3 * i));
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      s.seeds = new THREE.Points(geo, new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true }));
      s.scene.add(s.seeds);
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedPoints, active]);

  // ── líneas de corriente ──
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.lines);
    s.lines = null;
    if (lines?.lines?.length) {
      const pos: number[] = [];
      for (const ln of lines.lines) {
        for (let i = 0; i + 1 < ln.values.length; i++) pos.push(...ln.points.slice(3 * i, 3 * i + 6));
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pos.length), 3));
      s.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
      s.scene.add(s.lines);
    }
    applyLineColors();
    applyLayers();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, active]);

  useEffect(() => {
    applyLineColors();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineValues, linesScale]);

  // ── API: exportación y comprobaciones ──
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      render: draw,
      readPixel: (x, y) => {
        const s = st.current;
        if (!s.renderer) return null;
        draw();
        const gl = s.renderer.getContext();
        const dpr = s.renderer.getPixelRatio();
        const px = new Uint8Array(4);
        gl.readPixels(Math.round(x * dpr), Math.round(gl.drawingBufferHeight - y * dpr - 1), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return [px[0], px[1], px[2], px[3]];
      },
      project: (p) => {
        const s = st.current;
        const el = host.current;
        if (!s.camera || !el) return null;
        const v = new THREE.Vector3(...p).project(s.camera);
        return [((v.x + 1) / 2) * el.clientWidth, ((1 - v.y) / 2) * el.clientHeight];
      },
      exportPng: async () => {
        const s = st.current;
        if (!s.renderer) return null;
        draw(); // se copia en la misma tarea en que se dibuja: no hace falta preserveDrawingBuffer
        const src = s.renderer.domElement;
        const out = document.createElement("canvas");
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = "#0A0E14";
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(src, 0, 0);
        const scale = s.renderer.getPixelRatio();
        const { legendItems: items, legend: lg, banner: b, annotation: note } = latest.current;
        if (lg.show) drawLegends(ctx, items, lg.ticks, textsRef.current, scale);
        ctx.font = `${11 * scale}px "JetBrains Mono", monospace`;
        ctx.textBaseline = "top";
        let y = 10 * scale;
        for (const [text, color] of [[b, "#F59E0B"], [note, "#C9D1D9"]] as const) {
          if (!text) continue;
          ctx.fillStyle = color;
          ctx.fillText(text, 10 * scale, y);
          y += 16 * scale;
        }
        return new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  // ── lectura bajo el cursor y selección ──
  const down = useRef<{ x: number; y: number } | null>(null);
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = st.current;
    const el = host.current;
    if (!s.camera || !el) return null;
    const rect = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, s.camera);
    const cuts = s.slices?.visible ? (s.slices.children as THREE.Mesh[]).filter((m) => m.visible) : [];
    let hit: THREE.Intersection | undefined = ray.intersectObjects(cuts, false)[0];
    // superficie: árbol de cajas (la malla está en coordenadas del mundo, sin transformación)
    const mesh = s.surface;
    if (mesh?.visible) {
      const pos = mesh.geometry.getAttribute("position").array as Float32Array;
      s.surfaceBvh ??= buildBvh(pos);
      const h = raycastBvh(s.surfaceBvh, pos, null, ray.ray.origin.toArray(), ray.ray.direction.toArray());
      if (h && h.t >= ray.near && h.t <= ray.far && (!hit || h.t < hit.distance)) {
        hit = { object: mesh, faceIndex: h.triangle, point: new THREE.Vector3(...h.point), distance: h.t } as THREE.Intersection;
      }
    }
    return { hit, rect };
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = st.current;
    if (e.buttons) return;
    const r = pick(e);
    if (!r?.hit || r.hit.faceIndex === undefined || r.hit.faceIndex === null) {
      setReadout(null);
      return;
    }
    const { hit, rect } = r;
    let text: string;
    const val = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? t("cad.cfd.view.undefinedValue") : fmt(v));
    if (hit.object === s.surface && s.surfaceFaces && surface) {
      const f = s.surfaceFaces[hit.faceIndex as number];
      const zone = surface.index.zones[surface.faceZone[f]]?.name ?? "?";
      text = surfaceValues ? `${readout.surface} = ${val(surfaceValues[f])}${readout.surfaceUnit ? ` ${readout.surfaceUnit}` : ""} · ${zone}` : zone;
    } else if (hit.object.parent === s.slices && hit.face && hit.barycoord && hit.object.userData.values) {
      const values = hit.object.userData.values as (number | null)[];
      const { a, b, c } = hit.face;
      const va = values[a], vb = values[b], vc = values[c];
      const v = va === null || vb === null || vc === null ? null : va * hit.barycoord.x + vb * hit.barycoord.y + vc * hit.barycoord.z;
      text = `${readout.volume} = ${val(v)}${readout.volumeUnit ? ` ${readout.volumeUnit}` : ""}`;
    } else {
      setReadout(null);
      return;
    }
    const p = hit.point;
    setReadout({ x: e.clientX - rect.left, y: e.clientY - rect.top, text: `${text} · (${fmt(p.x, 3)}, ${fmt(p.y, 3)}, ${fmt(p.z, 3)}) m` });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = down.current;
    down.current = null;
    if (!d || !onSelectZone || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    const r = pick(e);
    const s = st.current;
    if (r?.hit && r.hit.object === s.surface && s.surfaceFaces && surface && r.hit.faceIndex !== undefined && r.hit.faceIndex !== null) {
      onSelectZone(surface.faceZone[s.surfaceFaces[r.hit.faceIndex]]);
      props.onPickFace?.(s.surfaceFaces[r.hit.faceIndex]);
    } else onSelectZone(null);
  };

  return (
    <div className="relative min-h-0 flex-1" data-testid="cfd-results-viewer">
      <div
        ref={host}
        className="absolute inset-0"
        onPointerMove={onMove}
        onPointerDown={(e) => {
          down.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={onUp}
        onPointerLeave={() => setReadout(null)}
      />
      {banner ? (
        <span className="absolute left-3 top-3 rounded-md px-2 py-1" style={{ ...mono(11, "#F59E0B"), background: "rgba(10,14,20,0.85)", border: "1px solid #F59E0B" }}>
          {banner}
        </span>
      ) : null}
      {legend.show ? <CfdLegend items={legendItems} ticks={legend.ticks} texts={texts} /> : null}
      {readoutState ? (
        <span className="pointer-events-none absolute rounded-md px-2 py-1" style={{ left: readoutState.x + 12, top: readoutState.y + 12, ...mono(11), background: "rgba(10,14,20,0.9)", border: "1px solid rgba(255,255,255,0.12)" }} data-testid="cfd-readout">
          {readoutState.text}
        </span>
      ) : null}
      {webglError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-4 text-center" data-testid="cfd-webgl-error">
          <span style={mono(12, "#EF4444")}>{t("cad.cfd.view.webglFailed")}</span>
          <span style={mono(11, "var(--ink-dim)")}>{t("cad.cfd.view.webglHint")}</span>
          <span style={mono(10, "var(--ink-dim)")}>{webglError}</span>
        </div>
      ) : !surface ? (
        <span className="absolute inset-0 flex items-center justify-center" style={mono(12, "var(--ink-dim)")}>
          {t("cad.cfd.results.noSurface")}
        </span>
      ) : null}
    </div>
  );
}
