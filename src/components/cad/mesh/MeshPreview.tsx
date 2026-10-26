"use client";

// MeshPreview — visor 3D de una malla CFD ya generada (three.js, patrón de `CadViewer`).
//
//   · Contorno: los triángulos de `preview.json` por selección con nombre, cada una con su color
//     (el mismo de la leyenda) y sus aristas, para ver el tamaño de celda en superficie.
//   · Corte: `section.json` son las caras de las celdas que cruzan un plano por el centro del
//     cuerpo. Prismas en cian y tetraedros en gris: así se VEN las capas de inflación. Con el corte
//     encendido el contorno pasa a semitransparente.
//   · Peores celdas: esferas rojas en los centroides que el informe señala.
//
// La escena se crea UNA vez, sólo con la vista activa; el bucle se para al ocultarla y TODO se
// libera al desmontar (geometrías, materiales, contexto WebGL). Nada de estado React escrito en el
// cuerpo de un efecto: el visor vive en refs.

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { MeshPreview as MeshPreviewData, MeshSection, WorstCell } from "@/lib/meshing";
import type { FemSolveRequest } from "@/lib/fem";
import { buildConditionGlyphs, type ConditionSet } from "./femConditionGlyphs";
import { meshDiagnosticEntity, type DiagnosticEntity } from "@/lib/cfdDiagnostics";
import { diagnosticGeometry } from "@/lib/cfdDiagnosticGeometry";
import { useT } from "@/lib/i18n";

export interface MeshPreviewProps {
  active: boolean;
  preview: MeshPreviewData | null;
  section: MeshSection | null;
  showSection: boolean;
  hidden: Record<string, boolean>;
  colors: Record<string, string>;
  worst: WorstCell[];
  showWorst: boolean;
  meshRunId?: string | null;
  meshGeneration?: string;
  selectedGroup?: string | null;
  /** Varias caras resaltadas a la vez (selección múltiple); se suma a `selectedGroup`. */
  selectedGroups?: string[];
  onPick?: (group: string, point: [number, number, number]) => void;
  rotation?: FemSolveRequest["rotation"];
  diagnosticBounds?: [number, number, number, number, number, number][];
  /** Apoyos, cargas y gravedad del caso: se pintan todos a la vez cuando `showConditions`. */
  conditions?: ConditionSet | null;
  showConditions?: boolean;
}

interface GroupObj {
  mesh: THREE.Mesh;
  lines: THREE.LineSegments;
}

interface SceneState {
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  controls: OrbitControls | null;
  observer: ResizeObserver | null;
  raf: number;
  groups: Map<string, GroupObj>;
  section: THREE.Group | null;
  worst: THREE.Group | null;
  axis: THREE.Group | null;
  diagnostics: THREE.Group | null;
  glyphs: THREE.Group | null;
  framed: boolean;
  /** Datos con los que se construyó lo que hay en escena (reactivar la vista no lo rehace). */
  builtFor: { preview: MeshPreviewData | null; colors: Record<string, string> | null };
}

const SECTION_COLORS = ["#7A8797", "#22D3EE", "#F59E0B"]; // tetra · prisma · otra

function emptyState(): SceneState {
  return {
    renderer: null, scene: null, camera: null, controls: null, observer: null, raf: 0,
    groups: new Map(), section: null, worst: null, axis: null, diagnostics: null, glyphs: null, framed: false,
    builtFor: { preview: null, colors: null },
  };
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

/** Caja del cuerpo (selecciones de pared; si no hay, todo el contorno). */
function bodyBox(preview: MeshPreviewData): THREE.Box3 {
  const box = new THREE.Box3();
  const walls = preview.groups.filter((g) => g.type === "wall");
  for (const g of walls.length ? walls : preview.groups) {
    for (const tri of g.triangles) for (const n of tri) box.expandByPoint(new THREE.Vector3(...preview.points[n]));
  }
  return box;
}

/** Cámara perpendicular al plano de corte, encuadrando el cuerpo con margen para las capas. */
function frameSection(st: SceneState, box: THREE.Box3, axis: "x" | "y" | "z") {
  if (!st.camera || !st.controls || box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const dir = new THREE.Vector3(axis === "x" ? 1 : 0, axis === "y" ? 1 : 0, axis === "z" ? 1 : 0);
  st.camera.position.copy(center).addScaledVector(dir, -size * 1.3);
  // Z es el «arriba» de los OrbitControls (fijado al crearlos): mirando a lo largo de Z la vista
  // sería colineal con él, así que se inclina un poco.
  if (axis === "z") st.camera.position.y -= size * 0.05;
  st.camera.updateProjectionMatrix();
  st.controls.target.copy(center);
  st.controls.update();
}

/** Encuadra la cámara sobre una caja (dirección isométrica, Z arriba). */
function frame(st: SceneState, box: THREE.Box3) {
  if (!st.camera || !st.controls || box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const dist = size * 1.4;
  st.camera.near = size / 1000;
  st.camera.far = size * 100;
  st.camera.position.copy(center).add(new THREE.Vector3(1, -1.2, 0.8).normalize().multiplyScalar(dist));
  st.camera.updateProjectionMatrix();
  st.controls.target.copy(center);
  st.controls.update();
}

export function MeshPreview({ active, preview, section, showSection, hidden, colors, worst, showWorst,
  selectedGroup, selectedGroups, onPick, rotation, diagnosticBounds, conditions, showConditions, meshRunId, meshGeneration }: MeshPreviewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  const stRef = useRef<SceneState>(emptyState());
  const [selectedCell, setSelectedCell] = useState<{ key: string; entity?: DiagnosticEntity; error?: string } | null>(null);
  const pickCellController = useRef<AbortController | null>(null);
  const meshKey = `${meshRunId}:${meshGeneration}:${preview?.points.length}`;
  useEffect(() => () => { pickCellController.current?.abort(); }, [meshKey]);

  // Escena UNA vez y bucle sólo con la vista activa.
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
      scene.add(new THREE.AmbientLight(0xffffff, 0.65));
      const dir = new THREE.DirectionalLight(0xffffff, 1.1);
      dir.position.set(1, -1, 2);
      scene.add(dir);
      const back = new THREE.DirectionalLight(0xffffff, 0.35);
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
    const loop = () => {
      st.raf = requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    };
    loop();
    return () => cancelAnimationFrame(st.raf);
  }, [active]);

  // Limpieza completa al desmontar.
  useEffect(() => {
    const el = ref.current;
    const st = stRef.current;
    return () => {
      cancelAnimationFrame(st.raf);
      st.observer?.disconnect();
      st.controls?.dispose();
      st.groups.forEach((g) => {
        disposeObject(g.mesh);
        disposeObject(g.lines);
      });
      disposeObject(st.section);
      disposeObject(st.worst);
      disposeObject(st.axis);
      disposeObject(st.diagnostics);
      disposeObject(st.glyphs);
      if (st.renderer) {
        st.renderer.dispose();
        if (el && st.renderer.domElement.parentNode === el) el.removeChild(st.renderer.domElement);
      }
      stRef.current = emptyState();
    };
  }, []);

  // Contorno por selección.
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.builtFor.preview === preview && st.builtFor.colors === colors) return;
    st.builtFor = { preview, colors };
    st.groups.forEach((g) => {
      st.scene?.remove(g.mesh, g.lines);
      disposeObject(g.mesh);
      disposeObject(g.lines);
    });
    st.groups = new Map();
    st.framed = false;
    if (!preview) return;
    for (const grp of preview.groups) {
      // Vértices PROPIOS de cada grupo: con un atributo compartido el bounding box de cada
      // geometría sería el de todo el dominio y el encuadre perdería el cuerpo en el recinto.
      const remap = new Map<number, number>();
      const pos: number[] = [];
      const idx: number[] = [];
      for (const tri of grp.triangles) {
        for (const n of tri) {
          let k = remap.get(n);
          if (k === undefined) {
            k = remap.size;
            remap.set(n, k);
            pos.push(...preview.points[n]);
          }
          idx.push(k);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geom.setIndex(idx);
      geom.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colors[grp.selection ?? grp.name] ?? "#8FA3B8"),
        side: THREE.DoubleSide,
        flatShading: true,
        metalness: 0.1,
        roughness: 0.7,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.userData.group = grp.name;
      mesh.userData.selection = grp.selection ?? grp.name;
      const lines = new THREE.LineSegments(
        new THREE.WireframeGeometry(geom),
        new THREE.LineBasicMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.45 }),
      );
      st.scene.add(mesh, lines);
      st.groups.set(grp.name, { mesh, lines });
    }
  }, [active, preview, colors]);

  // Visibilidad, transparencia con el corte y encuadre sobre lo visible.
  useEffect(() => {
    const st = stRef.current;
    const box = new THREE.Box3();
    st.groups.forEach((g, name) => {
      const visible = !hidden[name] && !hidden[g.mesh.userData.selection];
      g.mesh.visible = visible;
      g.lines.visible = visible && !showSection;
      const mat = g.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = showSection ? 0.18 : 1;
      mat.depthWrite = !showSection;
      const lit = (n: string | null | undefined) => !!n && (selectedGroup === n || !!selectedGroups?.includes(n));
      mat.emissive.set(lit(name) || lit(g.mesh.userData.selection) ? 0x145c8f : 0x000000);
      if (visible) box.expandByObject(g.mesh);
    });
    if (!st.framed && !box.isEmpty()) {
      frame(st, box);
      st.framed = true;
    }
  }, [active, hidden, showSection, preview, colors, selectedGroup, selectedGroups]);

  // Click only: orbiting and panning must not change a condition's target.
  useEffect(() => {
    const scene = stRef.current.scene;
    if (!active || !scene || selectedCell?.key !== meshKey || !selectedCell.entity) return;
    const obj = diagnosticGeometry(selectedCell.entity);
    scene.add(obj);
    return () => { scene.remove(obj); disposeObject(obj); };
  }, [active, selectedCell, meshKey]);

  useEffect(() => {
    const st = stRef.current;
    const canvas = st.renderer?.domElement;
    if (!active || !canvas || (!onPick && !meshRunId)) return;
    const ray = new THREE.Raycaster();
    let start: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => { start = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const up = (e: PointerEvent) => {
      const previous = start;
      start = null;
      if (!previous || e.button !== 0 || Math.hypot(e.clientX - previous.x, e.clientY - previous.y) > 5 || !st.camera) return;
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1,
        -(e.clientY - rect.top) / rect.height * 2 + 1), st.camera);
      const marker = st.worst && meshRunId ? ray.intersectObject(st.worst, true)[0] : null;
      if (marker && meshRunId) {
        pickCellController.current?.abort();
        const ctrl = new AbortController();
        pickCellController.current = ctrl;
        void meshDiagnosticEntity(meshRunId, marker.object.userData.cell, ctrl.signal, meshGeneration).then((entity) => {
          if (!ctrl.signal.aborted) setSelectedCell({ key: meshKey, entity });
        }).catch((e) => { if (!ctrl.signal.aborted) setSelectedCell({ key: meshKey, error: String(e) }); });
        return;
      }
      const hit = ray.intersectObjects([...st.groups.values()].map((g) => g.mesh).filter((m) => m.visible), false)[0];
      if (hit) onPick?.(hit.object.userData.group, hit.point.toArray() as [number, number, number]);
    };
    canvas.style.cursor = "crosshair";
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointerup", up);
    return () => {
      canvas.style.cursor = "";
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
    };
  }, [active, onPick, meshRunId, meshGeneration, meshKey]);

  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.axis) {
      st.scene.remove(st.axis);
      disposeObject(st.axis);
      st.axis = null;
    }
    if (!rotation || !preview) return;
    const dir = new THREE.Vector3(...rotation.axis_direction);
    if (dir.lengthSq() < 1e-24) return;
    dir.normalize();
    const origin = new THREE.Vector3(...rotation.axis_origin);
    const box = bodyBox(preview);
    const length = Math.max(box.getSize(new THREE.Vector3()).length(), 1e-6);
    const center = box.getCenter(new THREE.Vector3());
    const extent = Math.abs(center.clone().sub(origin).dot(dir)) + length;
    const geometry = new THREE.BufferGeometry().setFromPoints([
      origin.clone().addScaledVector(dir, -extent), origin.clone().addScaledVector(dir, extent),
    ]);
    const axis = new THREE.Group();
    const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color: 0xf59e0b,
      dashSize: length * 0.04, gapSize: length * 0.02, depthTest: false, depthWrite: false, transparent: true }));
    line.computeLineDistances();
    axis.add(line);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(length * 0.012, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false, depthWrite: false, transparent: true }));
    marker.position.copy(origin);
    axis.add(marker);
    axis.renderOrder = 20;
    st.scene.add(axis);
    st.axis = axis;
  }, [active, preview, rotation]);

  // Símbolos de las condiciones del caso (todos a la vez, con interruptor).
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.glyphs) {
      st.scene.remove(st.glyphs);
      disposeObject(st.glyphs);
      st.glyphs = null;
    }
    if (!showConditions || !conditions || !preview) return;
    const glyphs = buildConditionGlyphs(preview, conditions);
    st.scene.add(glyphs);
    st.glyphs = glyphs;
  }, [active, preview, conditions, showConditions]);

  // Free components found by the solver preflight, in the mesh SI coordinates.
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.diagnostics) {
      st.scene.remove(st.diagnostics);
      disposeObject(st.diagnostics);
      st.diagnostics = null;
    }
    if (!diagnosticBounds?.length) return;
    const group = new THREE.Group();
    for (const b of diagnosticBounds) {
      const box = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
      const helper = new THREE.Box3Helper(box, 0xef4444);
      for (const mat of Array.isArray(helper.material) ? helper.material : [helper.material]) {
        mat.depthTest = false;
        mat.transparent = true;
      }
      helper.renderOrder = 30;
      group.add(helper);
    }
    st.scene.add(group);
    st.diagnostics = group;
  }, [active, diagnosticBounds]);

  // Corte del volumen.
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.section) {
      st.scene.remove(st.section);
      disposeObject(st.section);
      st.section = null;
    }
    if (!section || !showSection) return;
    const group = new THREE.Group();
    const pts = section.points;
    for (let kind = 0; kind < 3; kind++) {
      const tri: number[] = [];
      const edges: number[] = [];
      section.faces.forEach((f, i) => {
        if (section.cell_kind[i] !== kind) return;
        for (let k = 1; k + 1 < f.length; k++) tri.push(...pts[f[0]], ...pts[f[k]], ...pts[f[k + 1]]);
        for (let k = 0; k < f.length; k++) edges.push(...pts[f[k]], ...pts[f[(k + 1) % f.length]]);
      });
      if (!tri.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(tri, 3));
      g.computeVertexNormals();
      group.add(
        new THREE.Mesh(
          g,
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(SECTION_COLORS[kind]),
            side: THREE.DoubleSide,
            flatShading: true,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        ),
      );
      const eg = new THREE.BufferGeometry();
      eg.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
      group.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.6 })));
    }
    st.scene.add(group);
    st.section = group;
    if (preview) frameSection(st, bodyBox(preview), section.axis);
  }, [active, section, showSection, preview]);

  // Marcadores de las peores celdas.
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.worst) {
      st.scene.remove(st.worst);
      disposeObject(st.worst);
      st.worst = null;
    }
    if (!showWorst || worst.length === 0 || !preview) return;
    // Radio relativo al CUERPO (paredes), no al recinto: si no, en externo tapan la pieza.
    const box = bodyBox(preview);
    const r = Math.max(box.getSize(new THREE.Vector3()).length() * 0.006, 1e-6);
    const group = new THREE.Group();
    const geom = new THREE.SphereGeometry(r, 12, 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xef4444, depthTest: false, transparent: true });
    worst.forEach((c) => {
      const s = new THREE.Mesh(geom, mat);
      s.userData.cell = c.cell;
      s.position.set(...c.centroid);
      s.renderOrder = 10;
      group.add(s);
    });
    st.scene.add(group);
    st.worst = group;
  }, [active, worst, showWorst, preview]);

  return <div className="relative h-full w-full"><div ref={ref} className="h-full w-full" style={{ minHeight: 320 }} />
    {selectedCell?.key === meshKey && (selectedCell.entity || selectedCell.error) ? <output className="absolute bottom-2 left-2 rounded p-2 text-xs" style={{ background: "#0A0E14", color: "#B0BEC5" }}>
      {selectedCell.error ?? `${t("cad.cfd.diagnostics.cell")} ${selectedCell.entity!.cell_id} · ${t("cad.cfd.diagnostics.adjacent")}: ${selectedCell.entity!.neighbours.length} · CAD: ${selectedCell.entity!.cad.domain_faces.join(", ") || "—"}`}
      <button type="button" aria-label={t("cad.cfd.diagnostics.clear")} onClick={() => setSelectedCell(null)}> ×</button>
    </output> : null}</div>;
}

export default MeshPreview;
