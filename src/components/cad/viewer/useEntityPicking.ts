"use client";

// useEntityPicking (CV-3) — caras, aristas, vértices y cuerpos elegibles en el visor.
//
// Vive fuera de `CadViewer.tsx` (que sólo expone la escena por `apiRef.internals()`):
//   · carga `mesh_edges.json` (aristas con identidad y vértices de la MISMA malla, índices en el
//     orden de `edges()`/`vertices()` del worker) — el índice sólo viaja a `translate`, nunca al árbol;
//   · preselección al pasar (`--electric-bright`), selección (`--electric`) y fantasmas de una
//     referencia perdida («Aquí estaba», discontinuo `--error`; candidato cercano `--warning`);
//   · clic = lo primero de la pila bajo el cursor; Alt+clic = «Seleccionar otra» (siguiente de la
//     pila); clic derecho ⇒ `onContext(stack)`. La lógica de pantalla es `lib/cadPick` (pura).
// El bucle de render del visor es continuo: el grupo de la capa se pinta sin pedir repintado.

import * as THREE from "three";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import type { CadViewerApi, CadViewerInternals } from "../CadViewer";
import { fetchCadJsonWithAuth } from "@/lib/cadGenerators";
import type { CadFingerprint } from "@/lib/cadRefs";
import {
  candidateKey,
  faceOfTriangle,
  nextInStack,
  stackAt,
  type Candidate,
  type EdgeLike,
  type FaceHit,
  type PickKind,
  type VertexLike,
} from "@/lib/cadPick";

export interface MeshEdgesData {
  edges: Array<{ edge: number; geom: string; points: number[][]; length?: number | null }>;
  vertices: Array<{ vertex: number; p: number[] }>;
  truncated?: boolean;
}

/** `mesh_edges.json` del preview (null mientras carga o si no hay). */
export function useMeshEdges(url: string | null): MeshEdgesData | null {
  const [state, setState] = useState<{ url: string; data: MeshEdgesData | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void fetchCadJsonWithAuth<MeshEdgesData>(url).then((data) => {
      if (!alive) return;
      const ok = data && Array.isArray(data.edges) && Array.isArray(data.vertices) ? data : null;
      setState({ url, data: ok });
    });
    return () => {
      alive = false;
    };
  }, [url]);
  return url && state?.url === url ? state.data : null;
}

export interface PickGhost {
  fp: CadFingerprint;
  tone: "error" | "warning";
}

export interface EntityPickingOptions {
  apiRef: MutableRefObject<CadViewerApi | null>;
  /** Escucha el ratón (slot activo, o filtro de aristas/vértices fuera de herramienta). */
  active: boolean;
  /** Lo que se puede elegir (filtro de selección o lo que acepta el slot). */
  accepts: readonly PickKind[];
  edges: MeshEdgesData | null;
  /** Lo elegido (se pinta en `--electric`). */
  selected: readonly Candidate[];
  ghosts?: readonly PickGhost[];
  /** Cambia cuando la malla del visor cambia (para rehacer la capa). */
  meshKey: string | null;
  onPick: (c: Candidate, info: { other: boolean }) => void;
  onContext?: (stack: Candidate[], clientX: number, clientY: number) => void;
}

function readToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

const SLOP_PX = 4;

interface Projected {
  edges: EdgeLike[];
  vertices: VertexLike[];
}

function project(int: CadViewerInternals, data: MeshEdgesData | null, rect: DOMRect): Projected {
  const cam = int.camera;
  cam.updateMatrixWorld();
  const inv = cam.matrixWorldInverse;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  const toScreen = (p: number[]) => {
    v.set(p[0], p[1], p[2]);
    w.copy(v).applyMatrix4(inv);
    const d = -w.z;
    v.project(cam);
    return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height, d };
  };
  if (!data) return { edges: [], vertices: [] };
  return {
    edges: data.edges.map((e) => ({ index: e.edge, geom: e.geom, pts: e.points.map(toScreen) })),
    vertices: data.vertices.map((r) => ({ index: r.vertex, p: toScreen(r.p) })),
  };
}

function faceHits(int: CadViewerInternals, ray: THREE.Raycaster, ndc: THREE.Vector2): FaceHit[] {
  if (!int.mesh || !int.meshIndex) return [];
  ray.setFromCamera(ndc, int.camera);
  const inv = int.camera.matrixWorldInverse;
  const out: FaceHit[] = [];
  const seen = new Set<number>();
  for (const hit of ray.intersectObject(int.mesh, false)) {
    if (hit.faceIndex == null) continue;
    if (int.sectionPlane && int.sectionPlane.distanceToPoint(hit.point) < 0) continue;
    const face = faceOfTriangle(int.meshIndex, hit.faceIndex);
    if (face === null || seen.has(face)) continue;
    const entry = int.meshIndex.find((e) => e.face === face);
    const solid = entry && typeof entry.solid === "number" ? entry.solid : null;
    if (solid !== null && int.hiddenSolids.has(solid)) continue;
    seen.add(face);
    out.push({ index: face, depth: -hit.point.clone().applyMatrix4(inv).z, solid, geom: entry?.geom ?? null });
  }
  return out;
}

// ── Capa de dibujo ──────────────────────────────────────────────────────────────

function lineObject(points: number[][], color: string, dashed = false): THREE.Line {
  const g = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const m = dashed
    ? new THREE.LineDashedMaterial({ color: new THREE.Color(color), dashSize: 2, gapSize: 1.5, depthTest: false, transparent: true })
    : new THREE.LineBasicMaterial({ color: new THREE.Color(color), depthTest: false, transparent: true });
  const line = new THREE.Line(g, m);
  if (dashed) line.computeLineDistances();
  line.renderOrder = 999;
  return line;
}

function pointsObject(points: number[][], color: string, size: number): THREE.Points {
  const g = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(color), size, sizeAttenuation: false, depthTest: false, transparent: true }));
  pts.renderOrder = 1000;
  return pts;
}

function faceObject(int: CadViewerInternals, faces: number[], color: string, opacity: number): THREE.Mesh | null {
  const src = int.mesh?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!src || !int.meshIndex) return null;
  const chunks: number[] = [];
  for (const f of faces) {
    const e = int.meshIndex.find((x) => x.face === f);
    if (!e) continue;
    for (let i = e.tri_start * 3; i < e.tri_end * 3; i++) chunks.push(src.getX(i), src.getY(i), src.getZ(i));
  }
  if (!chunks.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(chunks, 3));
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 998;
  return mesh;
}

function circlePoints(c: number[], axis: number[], r: number, n = 48): number[][] {
  const a = new THREE.Vector3(axis[0], axis[1], axis[2]).normalize();
  const ref = Math.abs(a.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = ref.sub(a.clone().multiplyScalar(ref.dot(a))).normalize();
  const v = a.clone().cross(u);
  const out: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const t = (2 * Math.PI * k) / n;
    out.push([c[0] + r * (Math.cos(t) * u.x + Math.sin(t) * v.x), c[1] + r * (Math.cos(t) * u.y + Math.sin(t) * v.y), c[2] + r * (Math.cos(t) * u.z + Math.sin(t) * v.z)]);
  }
  return out;
}

function disposeGroup(g: THREE.Group): void {
  for (const child of [...g.children]) {
    g.remove(child);
    const o = child as THREE.Mesh;
    o.geometry?.dispose();
    const mat = o.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  }
}

function drawCandidate(group: THREE.Group, int: CadViewerInternals, data: MeshEdgesData | null, c: Candidate, color: string): void {
  if (c.kind === "edge") {
    const e = data?.edges.find((x) => x.edge === c.index);
    if (e) group.add(lineObject(e.points, color));
  } else if (c.kind === "vertex") {
    const v = data?.vertices.find((x) => x.vertex === c.index);
    if (v) group.add(pointsObject([v.p], color, 10));
  } else if (c.kind === "face") {
    const m = faceObject(int, [c.index], color, 0.35);
    if (m) group.add(m);
  } else {
    const faces = (int.meshIndex ?? []).filter((e) => e.solid === c.index).map((e) => e.face);
    const m = faceObject(int, faces, color, 0.25);
    if (m) group.add(m);
  }
}

function drawGhost(group: THREE.Group, g: PickGhost): void {
  const color = readToken(g.tone === "error" ? "--error" : "--warning", g.tone === "error" ? "red" : "orange");
  const fp = g.fp;
  if (fp.kind === "edge" && fp.geom === "CIRCLE" && fp.radius && fp.dir) group.add(lineObject(circlePoints(fp.center, fp.dir, fp.radius), color, true));
  else group.add(pointsObject([fp.center], color, 12));
}

// ── Hook ────────────────────────────────────────────────────────────────────────

export function useEntityPicking(o: EntityPickingOptions): { hover: Candidate | null; selectOther: () => boolean } {
  const { apiRef, active, accepts, edges, selected, ghosts, meshKey } = o;
  const [hover, setHover] = useState<Candidate | null>(null);
  // Pila del último clic (izquierdo o derecho) para «Seleccionar otra» desde el menú contextual.
  const lastStack = useRef<{ stack: Candidate[]; current: Candidate | null }>({ stack: [], current: null });
  const handlers = useRef({ onPick: o.onPick, onContext: o.onContext });
  useEffect(() => {
    handlers.current = { onPick: o.onPick, onContext: o.onContext };
  }, [o.onPick, o.onContext]);
  const acceptsKey = accepts.join(",");

  // Capa de selección y fantasmas (también sin escuchar el ratón: lo elegido sigue visible).
  useEffect(() => {
    const int = apiRef.current?.internals();
    if (!int) return;
    const group = new THREE.Group();
    group.name = "cad-entity-selection";
    const color = readToken("--electric", "deepskyblue");
    for (const c of selected) drawCandidate(group, int, edges, c, color);
    for (const g of ghosts ?? []) drawGhost(group, g);
    int.scene.add(group);
    return () => {
      int.scene.remove(group);
      disposeGroup(group);
    };
  }, [apiRef, selected, ghosts, edges, meshKey]);

  // Preselección al pasar.
  useEffect(() => {
    if (!active || !hover) return;
    const int = apiRef.current?.internals();
    if (!int) return;
    const group = new THREE.Group();
    group.name = "cad-entity-hover";
    drawCandidate(group, int, edges, hover, readToken("--electric-bright", "lightskyblue"));
    int.scene.add(group);
    return () => {
      int.scene.remove(group);
      disposeGroup(group);
    };
  }, [apiRef, active, hover, edges, meshKey]);

  // Ratón.
  useEffect(() => {
    if (!active) return;
    const int0 = apiRef.current?.internals();
    if (!int0) return;
    const canvas = int0.canvas;
    const kinds = acceptsKey ? (acceptsKey.split(",") as PickKind[]) : [];
    const ray = new THREE.Raycaster();
    const prevCursor = canvas.style.cursor;
    canvas.style.cursor = "crosshair";
    let raf = 0;
    let pending: { x: number; y: number } | null = null;
    let down: { x: number; y: number } | null = null;
    let last: Candidate | null = null;

    const stackFor = (clientX: number, clientY: number): Candidate[] => {
      const int = apiRef.current?.internals();
      if (!int) return [];
      const rect = int.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const ndc = new THREE.Vector2((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
      const needLines = kinds.includes("edge") || kinds.includes("vertex");
      const proj = needLines ? project(int, edges, rect) : { edges: [], vertices: [] };
      return stackAt(x, y, proj.edges, proj.vertices, faceHits(int, ray, ndc), kinds);
    };
    const flush = () => {
      raf = 0;
      const p = pending;
      pending = null;
      if (!p) return;
      const top = stackFor(p.x, p.y)[0] ?? null;
      if (candidateKey(top) !== candidateKey(last)) {
        last = top;
        setHover(top);
      }
    };
    const onMove = (ev: PointerEvent) => {
      pending = { x: ev.clientX, y: ev.clientY };
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const onLeave = () => {
      pending = null;
      last = null;
      setHover(null);
    };
    const onDown = (ev: PointerEvent) => {
      down = ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null;
    };
    const onUp = (ev: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      down = null;
      if (moved > SLOP_PX) return;
      const stack = stackFor(ev.clientX, ev.clientY);
      if (!stack.length) return;
      const pick = ev.altKey ? nextInStack(stack, last) : stack[0];
      if (!pick) return;
      last = pick;
      lastStack.current = { stack, current: pick };
      setHover(pick);
      handlers.current.onPick(pick, { other: ev.altKey });
    };
    const onContext = (ev: MouseEvent) => {
      const stack = stackFor(ev.clientX, ev.clientY);
      if (!stack.length) return;
      lastStack.current = { stack, current: stack[0] };
      const cb = handlers.current.onContext;
      if (!cb) return;
      ev.preventDefault();
      cb(stack, ev.clientX, ev.clientY);
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("contextmenu", onContext);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      canvas.style.cursor = prevCursor;
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("contextmenu", onContext);
    };
  }, [apiRef, active, acceptsKey, edges, meshKey]);

  const selectOther = (): boolean => {
    const { stack, current } = lastStack.current;
    const next = nextInStack(stack, current);
    if (!next || stack.length < 2) return false;
    lastStack.current = { stack, current: next };
    setHover(next);
    handlers.current.onPick(next, { other: true });
    return true;
  };

  return { hover: active ? hover : null, selectOther };
}
