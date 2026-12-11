"use client";

// FemResultViewer — visor 3D de resultados FEM (three.js, mismo patrón de ciclo de vida que
// `MeshPreview`): la superficie del sólido coloreada con un campo nodal sobre la DEFORMADA.
//
//   · Estático: Von Mises, desplazamiento, principales o factor de seguridad; la deformada se
//     amplifica (escala automática ⇒ el mayor desplazamiento se ve como el 5 % del tamaño).
//   · Modal: la forma del modo elegido, animada (oscila con sin ωt) y coloreada por |φ|.
//   · Térmico: temperatura o módulo del flujo de calor sobre la geometría sin deformar (sin
//     `vectors`); un estático con carga térmica también ofrece el campo de temperatura.
//   · Silueta sin deformar en alambre tenue para comparar.
//
// La escena se crea UNA vez con la vista activa, el bucle se para al ocultarla y todo se libera
// al desmontar. Las geometrías se reconstruyen sólo cuando cambia la vista previa; cambiar de
// campo o de escala reescribe los atributos en sitio.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FemPreview, FemReferencePoint } from "@/lib/fem";

export interface FemResultViewerProps {
  active: boolean;
  preview: FemPreview;
  /** Valores por punto de la vista previa (ya elegidos por el padre) y su rango de color. */
  values: (number | null)[] | null;
  range: [number, number];
  /** Vector por punto que deforma la superficie (desplazamiento o forma modal). */
  vectors: [number, number, number][] | null;
  /** Multiplicador de la deformación (en unidades del modelo, ya con la escala automática). */
  scale: number;
  animate: boolean;
  showUndeformed: boolean;
  /** Nodos fijados por la estabilización automática (SI, sin deformar): puntos pequeños sobre el modelo. */
  pins?: [number, number, number][];
  onProbe?: (point: [number, number, number], reference?: FemReferencePoint) => void;
}

interface SceneState {
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  controls: OrbitControls | null;
  observer: ResizeObserver | null;
  raf: number;
  surface: THREE.Mesh | null;
  ghost: THREE.LineSegments | null;
  pinGroup: THREE.Group | null;
  base: Float32Array | null;
  builtFor: FemPreview | null;
  props: FemResultViewerProps | null;
}

/** Paleta tipo «turbo» (azul → cian → verde → amarillo → rojo), sin magenta. */
const STOPS: [number, [number, number, number]][] = [
  [0.0, [0.19, 0.07, 0.23]],
  [0.13, [0.27, 0.42, 0.89]],
  [0.27, [0.16, 0.73, 0.92]],
  [0.42, [0.18, 0.95, 0.6]],
  [0.58, [0.64, 0.99, 0.24]],
  [0.73, [0.98, 0.73, 0.22]],
  [0.87, [0.92, 0.33, 0.07]],
  [1.0, [0.48, 0.02, 0.01]],
];

export function colormap(x: number): [number, number, number] {
  const v = Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i];
    if (v <= t1) {
      const [t0, c0] = STOPS[i - 1];
      const f = (v - t0) / (t1 - t0 || 1);
      return [c0[0] + f * (c1[0] - c0[0]), c0[1] + f * (c1[1] - c0[1]), c0[2] + f * (c1[2] - c0[2])];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

/** Gradiente CSS de la misma paleta (leyenda). */
export const COLORMAP_CSS = `linear-gradient(to top, ${STOPS.map(([t, c]) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")}) ${t * 100}%`).join(", ")})`;

function emptyState(): SceneState {
  return { renderer: null, scene: null, camera: null, controls: null, observer: null, raf: 0,
    surface: null, ghost: null, pinGroup: null, base: null, builtFor: null, props: null };
}

function disposeObject(obj: THREE.Object3D | null) {
  obj?.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}

function readToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function frame(st: SceneState, box: THREE.Box3) {
  if (!st.camera || !st.controls || box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  st.camera.near = size / 1000;
  st.camera.far = size * 100;
  st.camera.position.copy(center).add(new THREE.Vector3(1, -1.2, 0.8).normalize().multiplyScalar(size * 1.4));
  st.camera.updateProjectionMatrix();
  st.controls.target.copy(center);
  st.controls.update();
}

/** Reescribe posición (base + s·vector) y color en sitio. */
function writeAttributes(st: SceneState, p: FemResultViewerProps, phase: number) {
  const mesh = st.surface;
  if (!mesh || !st.base) return;
  const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  const col = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
  const arr = pos.array as Float32Array;
  const s = p.vectors ? p.scale * phase : 0;
  for (let i = 0; i < arr.length / 3; i++) {
    const v = p.vectors?.[i];
    arr[3 * i] = st.base[3 * i] + (v ? s * v[0] : 0);
    arr[3 * i + 1] = st.base[3 * i + 1] + (v ? s * v[1] : 0);
    arr[3 * i + 2] = st.base[3 * i + 2] + (v ? s * v[2] : 0);
  }
  pos.needsUpdate = true;
  const carr = col.array as Float32Array;
  const [lo, hi] = p.range;
  const span = hi - lo || 1;
  for (let i = 0; i < carr.length / 3; i++) {
    const x = p.values?.[i];
    const c = x == null || !Number.isFinite(x) ? [0.5, 0.5, 0.5] : colormap((x - lo) / span);
    carr[3 * i] = c[0];
    carr[3 * i + 1] = c[1];
    carr[3 * i + 2] = c[2];
  }
  col.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
}

export function FemResultViewer(props: FemResultViewerProps) {
  const { active, preview, values, range, vectors, scale, animate, showUndeformed } = props;
  const ref = useRef<HTMLDivElement>(null);
  const stRef = useRef<SceneState>(emptyState());

  // Escena UNA vez y bucle sólo con la vista activa (la animación modal vive en el bucle).
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const st = stRef.current;
    if (!st.renderer) {
      const w = el.clientWidth || 640;
      const h = el.clientHeight || 400;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(readToken("--surface-0", "#0B0F14"));
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.001, 1000);
      camera.up.set(0, 0, 1);
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setSize(w, h);
      el.appendChild(renderer.domElement);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      scene.add(new THREE.AmbientLight(0xffffff, 0.75));
      const dir = new THREE.DirectionalLight(0xffffff, 0.9);
      dir.position.set(1, -1, 2);
      scene.add(dir);
      const back = new THREE.DirectionalLight(0xffffff, 0.3);
      back.position.set(-1, 1, -1);
      scene.add(back);
      const observer = new ResizeObserver(() => {
        const ww = el.clientWidth || w;
        const hh = el.clientHeight || h;
        camera.aspect = ww / hh;
        camera.updateProjectionMatrix();
        renderer.setSize(ww, hh);
      });
      observer.observe(el);
      Object.assign(st, { renderer, scene, camera, controls, observer });
    }
    const { renderer, scene, camera, controls } = st;
    if (!renderer || !scene || !camera || !controls) return;
    const t0 = performance.now();
    const loop = () => {
      st.raf = requestAnimationFrame(loop);
      const p = st.props;
      if (p?.animate && p.vectors) writeAttributes(st, p, Math.sin(((performance.now() - t0) / 1000) * 2 * Math.PI * 0.6));
      controls.update();
      renderer.render(scene, camera);
    };
    loop();
    let down = [0, 0];
    const pointerDown = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const pointerUp = (e: PointerEvent) => {
      if (!st.props?.onProbe || !st.surface || !st.base || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1), camera);
      const hit = ray.intersectObject(st.surface)[0];
      if (!hit?.face) return;
      const ids = [hit.face.a, hit.face.b, hit.face.c];
      const pos = st.surface.geometry.getAttribute("position");
      const deformed = ids.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i));
      const weights = new THREE.Triangle(...deformed as [THREE.Vector3, THREE.Vector3, THREE.Vector3]).getBarycoord(hit.point, new THREE.Vector3());
      if (!weights) return;
      const original = new THREE.Vector3();
      ids.forEach((i, k) => original.addScaledVector(new THREE.Vector3(st.base![3*i], st.base![3*i+1], st.base![3*i+2]), weights.getComponent(k)));
      const triangle = hit.faceIndex ?? -1;
      const element = st.props.preview.triangle_elements?.[triangle];
      const local = st.props.preview.triangle_local_nodes?.[triangle];
      const xi = [[0,0,0],[1,0,0],[0,1,0],[0,0,1],[.5,0,0],[.5,.5,0],[0,.5,0],[0,0,.5],[.5,0,.5],[0,.5,.5]];
      const reference = element !== undefined && local ? { element_index: element,
        reference: [0,1,2].map((axis) => local.reduce((sum, node, k) => sum + xi[node][axis]*weights.getComponent(k), 0)) } : undefined;
      st.props.onProbe(original.toArray() as [number, number, number], reference);
    };
    renderer.domElement.addEventListener("pointerdown", pointerDown);
    renderer.domElement.addEventListener("pointerup", pointerUp);
    return () => {
      cancelAnimationFrame(st.raf);
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
    };
  }, [active]);

  // Limpieza completa al desmontar.
  useEffect(() => {
    const el = ref.current;
    const st = stRef.current;
    return () => {
      cancelAnimationFrame(st.raf);
      st.observer?.disconnect();
      st.controls?.dispose();
      disposeObject(st.surface);
      disposeObject(st.ghost);
      disposeObject(st.pinGroup);
      if (st.renderer) {
        st.renderer.dispose();
        if (el && st.renderer.domElement.parentNode === el) el.removeChild(st.renderer.domElement);
      }
      stRef.current = emptyState();
    };
  }, []);

  // Geometría: sólo cuando cambia la vista previa.
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene || st.builtFor === preview) return;
    st.builtFor = preview;
    for (const o of [st.surface, st.ghost]) {
      if (o) {
        st.scene.remove(o);
        disposeObject(o);
      }
    }
    const base = new Float32Array(preview.points.flat());
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(base.slice(), 3));
    geom.setAttribute("color", new THREE.BufferAttribute(new Float32Array(base.length), 3));
    geom.setIndex(preview.triangles.flat());
    const surface = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness: 0.05, roughness: 0.8 }),
    );
    const ghostGeom = new THREE.BufferGeometry();
    ghostGeom.setAttribute("position", new THREE.BufferAttribute(base.slice(), 3));
    ghostGeom.setIndex(preview.triangles.flat());
    const ghost = new THREE.LineSegments(
      new THREE.EdgesGeometry(ghostGeom, 25),
      new THREE.LineBasicMaterial({ color: 0x8fa3b8, transparent: true, opacity: 0.35 }),
    );
    ghostGeom.dispose();
    st.scene.add(surface, ghost);
    Object.assign(st, { surface, ghost, base });
    geom.computeBoundingBox();
    if (geom.boundingBox) frame(st, geom.boundingBox);
  }, [active, preview]);

  // Pines de la estabilización: esferas pequeñas (siempre visibles, por encima de la superficie).
  const pins = props.pins;
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.pinGroup) {
      st.scene.remove(st.pinGroup);
      disposeObject(st.pinGroup);
      st.pinGroup = null;
    }
    if (!pins?.length) return;
    const group = new THREE.Group();
    const geom = new THREE.SphereGeometry(Math.max(preview.length, 1e-9) * 0.009, 10, 6);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(readToken("--warning", "#F59E0B")), depthTest: false, transparent: true });
    for (const p of pins) {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(p[0], p[1], p[2]);
      m.renderOrder = 15;
      group.add(m);
    }
    st.scene.add(group);
    st.pinGroup = group;
  }, [active, preview, pins]);

  // Campo, escala y silueta: atributos en sitio.
  useEffect(() => {
    const st = stRef.current;
    st.props = props;
    if (st.ghost) st.ghost.visible = showUndeformed;
    if (!animate) writeAttributes(st, props, 1);
    // `props` agrupa exactamente estas dependencias.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, preview, values, range, vectors, scale, animate, showUndeformed, props.onProbe]);

  return <div ref={ref} className="h-full w-full" style={{ minHeight: 320 }} />;
}

export default FemResultViewer;
