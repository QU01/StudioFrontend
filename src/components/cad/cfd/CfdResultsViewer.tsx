"use client";

// CfdResultsViewer — visor 3D de la pantalla 5 «Resultados» (plan CFD nativo, 6.3), con el ciclo de
// vida de `FemResultViewer`: la escena se crea una vez, el bucle se para al ocultar el visor y todo
// se libera al desmontar.
//
// Capas: la superficie de contorno (un color por cara: el solver da los valores por cara), el corte
// plano y las líneas de corriente (ambos calculados en el backend). Las tres comparten el rango de la
// barra de color. Al pasar el ratón se lee el valor bajo el cursor: el de la cara en la superficie y
// el interpolado en el corte.

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { SliceResult, StreamlinesResult, SurfaceData } from "@/lib/cfdNative";
import { useT } from "@/lib/i18n";
import { fmt, mono } from "./cfdUi";

/** Paleta tipo «turbo» sin magenta (la misma que el visor FEM). */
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

const COLORMAP_CSS = `linear-gradient(to top, ${STOPS.map(([t, c]) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")}) ${t * 100}%`).join(", ")})`;

export interface CfdResultsViewerProps {
  active: boolean;
  surface: SurfaceData | null;
  /** Campo de superficie (clave de `surface.fields`), o null para la superficie en gris. */
  surfaceField: string | null;
  visibleZones: Set<number>;
  slice: SliceResult | null;
  streamlines: StreamlinesResult | null;
  layers: { surface: boolean; slice: boolean; streamlines: boolean };
  range: [number, number] | null;
  label: string;
  unit: string;
  /** Rótulo de instantánea parcial («campos parciales, iteración N»). */
  banner?: string | null;
}

interface SceneState {
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  controls: OrbitControls | null;
  observer: ResizeObserver | null;
  raf: number;
  surface: THREE.Mesh | null;
  surfaceFaces: Uint32Array | null;
  slice: THREE.Mesh | null;
  lines: THREE.LineSegments | null;
  framedFor: SurfaceData | null;
}

function dispose(obj: THREE.Object3D | null) {
  obj?.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
  obj?.removeFromParent();
}

function colorOf(v: number, range: [number, number] | null): [number, number, number] {
  if (!range || !Number.isFinite(v)) return [0.55, 0.6, 0.65];
  return colormap((v - range[0]) / (range[1] - range[0] || 1));
}

export function CfdResultsViewer(props: CfdResultsViewerProps) {
  const { active, surface, surfaceField, visibleZones, slice, streamlines, layers, range, label, unit, banner } = props;
  const t = useT();
  const host = useRef<HTMLDivElement | null>(null);
  const st = useRef<SceneState>({ renderer: null, scene: null, camera: null, controls: null, observer: null, raf: 0, surface: null, surfaceFaces: null, slice: null, lines: null, framedFor: null });
  const [readout, setReadout] = useState<{ x: number; y: number; text: string } | null>(null);

  // Escena: una vez, con el visor activo.
  useEffect(() => {
    const el = host.current;
    const s = st.current;
    if (!active || !el || s.renderer) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // sin WebGL: el visor se queda vacío y el resto de la pantalla funciona
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 0.8);
    sun.position.set(1, -1, 2);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 1000);
    camera.up.set(0, 0, 1);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    // Escena nueva (también al volver a montar en StrictMode): las capas y el encuadre se rehacen en ella.
    Object.assign(s, { renderer, scene, camera, controls, observer, surface: null, surfaceFaces: null, slice: null, lines: null, framedFor: null });
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      s.raf = requestAnimationFrame(loop);
    };
    s.raf = requestAnimationFrame(loop);
  }, [active]);

  // Bucle parado al ocultar; liberación al desmontar.
  useEffect(() => {
    const s = st.current;
    if (!active && s.raf) {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    } else if (active && s.renderer && !s.raf) {
      const loop = () => {
        s.controls?.update();
        if (s.scene && s.camera) s.renderer?.render(s.scene, s.camera);
        s.raf = requestAnimationFrame(loop);
      };
      s.raf = requestAnimationFrame(loop);
    }
  }, [active]);
  useEffect(() => {
    const s = st.current;
    return () => {
      cancelAnimationFrame(s.raf);
      s.observer?.disconnect();
      dispose(s.surface);
      dispose(s.slice);
      dispose(s.lines);
      s.controls?.dispose();
      s.renderer?.dispose();
      s.renderer?.domElement.remove();
      s.renderer = null;
      s.raf = 0;
    };
  }, []);

  // Superficie: geometría sin índices, un color por cara.
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.surface);
    s.surface = null;
    s.surfaceFaces = null;
    if (!surface || !layers.surface) return;
    const { points, triangles, triFace, faceZone } = surface;
    const values = surfaceField ? surface.fields[surfaceField] : undefined;
    const keep: number[] = [];
    for (let k = 0; k < triFace.length; k++) if (visibleZones.has(faceZone[triFace[k]])) keep.push(k);
    const pos = new Float32Array(keep.length * 9);
    const col = new Float32Array(keep.length * 9);
    const faces = new Uint32Array(keep.length);
    keep.forEach((k, i) => {
      const f = triFace[k];
      faces[i] = f;
      const c = colorOf(values ? values[f] : NaN, values ? range : null);
      for (let j = 0; j < 3; j++) {
        const p = triangles[3 * k + j];
        pos.set(points.subarray(3 * p, 3 * p + 3), 9 * i + 3 * j);
        col.set(c, 9 * i + 3 * j);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: layers.slice || layers.streamlines, opacity: layers.slice || layers.streamlines ? 0.55 : 1 }));
    s.scene.add(mesh);
    s.surface = mesh;
    s.surfaceFaces = faces;
    if (s.framedFor !== surface && s.camera && s.controls) {
      geo.computeBoundingBox();
      const box = geo.boundingBox ?? new THREE.Box3();
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3()).length() || 1;
      s.camera.near = size / 1000;
      s.camera.far = size * 100;
      s.camera.position.copy(center).add(new THREE.Vector3(1, -1.4, 0.9).normalize().multiplyScalar(size * 1.5));
      s.camera.updateProjectionMatrix();
      s.controls.target.copy(center);
      s.framedFor = surface;
    }
  }, [surface, surfaceField, visibleZones, range, layers.surface, layers.slice, layers.streamlines, active]);

  // Corte.
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.slice);
    s.slice = null;
    if (!slice || !layers.slice || !slice.triangles.length) return;
    const pos = new Float32Array(slice.points);
    const col = new Float32Array(slice.values.length * 3);
    slice.values.forEach((v, i) => col.set(colorOf(v, range), 3 * i));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(slice.triangles);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.userData.values = slice.values;
    s.scene.add(mesh);
    s.slice = mesh;
  }, [slice, layers.slice, range, active]);

  // Líneas de corriente.
  useEffect(() => {
    const s = st.current;
    if (!s.scene) return;
    dispose(s.lines);
    s.lines = null;
    if (!streamlines || !layers.streamlines || !streamlines.lines.length) return;
    const pos: number[] = [];
    const col: number[] = [];
    for (const ln of streamlines.lines) {
      const n = ln.values.length;
      for (let i = 0; i + 1 < n; i++) {
        pos.push(...ln.points.slice(3 * i, 3 * i + 6));
        col.push(...colorOf(ln.values[i], range), ...colorOf(ln.values[i + 1], range));
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
    s.scene.add(lines);
    s.lines = lines;
  }, [streamlines, layers.streamlines, range, active]);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = st.current;
    const el = host.current;
    if (!s.camera || !el || e.buttons) return;
    const rect = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, s.camera);
    const targets = [s.slice, s.surface].filter(Boolean) as THREE.Mesh[];
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) {
      setReadout(null);
      return;
    }
    let v: number | null = null;
    if (hit.object === s.surface && s.surfaceFaces && surface && surfaceField) {
      v = surface.fields[surfaceField]?.[s.surfaceFaces[hit.faceIndex]] ?? null;
    } else if (hit.object === s.slice && hit.face && hit.barycoord) {
      const vals = s.slice.userData.values as number[];
      const { a, b, c } = hit.face;
      v = vals[a] * hit.barycoord.x + vals[b] * hit.barycoord.y + vals[c] * hit.barycoord.z;
    }
    const p = hit.point;
    setReadout({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      text: `${label} = ${fmt(v)}${unit ? ` ${unit}` : ""} · (${fmt(p.x, 3)}, ${fmt(p.y, 3)}, ${fmt(p.z, 3)}) m`,
    });
  };

  return (
    <div className="relative min-h-0 flex-1" data-testid="cfd-results-viewer">
      <div ref={host} className="absolute inset-0" onPointerMove={onMove} onPointerLeave={() => setReadout(null)} />
      {banner ? (
        <span className="absolute left-3 top-3 rounded-md px-2 py-1" style={{ ...mono(11, "#F59E0B"), background: "rgba(10,14,20,0.85)", border: "1px solid #F59E0B" }}>
          {banner}
        </span>
      ) : null}
      {range ? (
        <div className="absolute bottom-3 right-3 flex items-stretch gap-2 rounded-lg p-2" style={{ background: "rgba(10,14,20,0.85)", border: "1px solid rgba(255,255,255,0.08)" }} data-testid="cfd-colorbar">
          <span aria-hidden="true" style={{ width: 12, height: 140, borderRadius: 3, background: COLORMAP_CSS }} />
          <div className="flex flex-col justify-between">
            <span style={mono(11)}>{fmt(range[1])}</span>
            <span style={mono(11, "var(--ink-muted)")}>
              {label}
              {unit ? ` [${unit}]` : ""}
            </span>
            <span style={mono(11)}>{fmt(range[0])}</span>
          </div>
        </div>
      ) : null}
      {readout ? (
        <span className="pointer-events-none absolute rounded-md px-2 py-1" style={{ left: readout.x + 12, top: readout.y + 12, ...mono(11), background: "rgba(10,14,20,0.9)", border: "1px solid rgba(255,255,255,0.12)" }} data-testid="cfd-readout">
          {readout.text}
        </span>
      ) : null}
      {!surface ? (
        <span className="absolute inset-0 flex items-center justify-center" style={mono(12, "var(--ink-dim)")}>
          {t("cad.cfd.results.noSurface")}
        </span>
      ) : null}
    </div>
  );
}
