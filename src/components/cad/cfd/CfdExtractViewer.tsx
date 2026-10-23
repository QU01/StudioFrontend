"use client";

// CfdExtractViewer — visor de la pantalla 2 «Extraer volumen de fluido» (plan CFD nativo, 5.4).
//
// Pinta los triángulos gruesos que devuelve la vista previa (`preview` del informe de extracción), en
// unidades de L y centrados: el sólido en gris, las paredes del fluido en cian y cada tapa en el color
// de su papel (entrada #3AA0FF, salida #F59E0B, pared #B0BEC5). Cada boca lleva su número y una flecha
// (hacia dentro en una entrada, hacia fuera en una salida); una boca en error, un marcador rojo. Arriba a
// la derecha, «Sólido / Fluido / Ambos». Con la selección de caras activa, un clic sobre el sólido
// devuelve el id de la cara de la pieza (`preview.solid_faces`). Mismo patrón de escena que
// `CfdDomainViewer` (una escena, bucle sólo con la vista activa, Z arriba).

import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { roleOf, type FluidExtractResult, type MouthRole } from "@/lib/cfdExtract";
import { monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { ROLE_COLORS } from "./CfdExtractInspector";

export type ExtractShow = "solid" | "fluid" | "both";
const FLUID_COLOR = "#5CC8E8";

export interface CfdExtractViewerProps {
  active: boolean;
  result: FluidExtractResult | null;
  roles: Record<string, MouthRole>;
  picking: boolean;
  onPick: (face: number) => void;
}

interface SceneState {
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  controls: OrbitControls | null;
  observer: ResizeObserver | null;
  content: THREE.Group | null;
  solid: THREE.Mesh | null;
  raf: number;
  failed: boolean;
}

function dispose(obj: THREE.Object3D | null) {
  obj?.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) {
      (mat as THREE.SpriteMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

function numberSprite(text: string, color: string, at: THREE.Vector3, size: number): THREE.Sprite | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  canvas.width = 64;
  canvas.height = 64;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(32, 32, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = "700 34px 'JetBrains Mono', monospace";
  ctx.fillStyle = "#0A0E14";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 32, 34);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false, transparent: true }));
  sprite.position.copy(at);
  sprite.scale.set(size, size, 1);
  return sprite;
}

/** Marco común: centro de la pieza y L (su mayor dimensión) a partir de `body.box`. */
function frame(result: FluidExtractResult): { c: THREE.Vector3; L: number } {
  const b = result.body.box;
  return { c: new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2), L: result.body.length || 1 };
}

function triMesh(points: Float32Array, tris: number[], material: THREE.Material): THREE.Mesh {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(points, 3));
  geom.setIndex(tris);
  geom.computeVertexNormals();
  return new THREE.Mesh(geom, material);
}

function buildContent(result: FluidExtractResult, roles: Record<string, MouthRole>, show: ExtractShow): { group: THREE.Group; solid: THREE.Mesh | null } {
  const group = new THREE.Group();
  const pv = result.preview;
  const { c, L } = frame(result);
  let solid: THREE.Mesh | null = null;
  if (pv && pv.points.length > 0) {
    // Cada malla lleva su propia copia de las posiciones (compartir el atributo estropea el encuadre).
    const flat = new Float32Array(pv.points.length * 3);
    pv.points.forEach((p, i) => {
      flat[3 * i] = (p[0] - c.x) / L;
      flat[3 * i + 1] = (p[1] - c.y) / L;
      flat[3 * i + 2] = (p[2] - c.z) / L;
    });
    if (show !== "fluid" && pv.solid.length) {
      solid = triMesh(
        flat.slice(),
        pv.solid,
        new THREE.MeshStandardMaterial({ color: ROLE_COLORS.wall, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide, transparent: show === "both", opacity: show === "both" ? 0.3 : 1, depthWrite: show !== "both" }),
      );
      group.add(solid);
    }
    if (show !== "solid" && pv.fluid.length) {
      group.add(triMesh(flat.slice(), pv.fluid, new THREE.MeshStandardMaterial({ color: FLUID_COLOR, roughness: 0.5, metalness: 0, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })));
    }
    for (const m of result.mouths) {
      const tris = pv.caps[m.id];
      if (!tris?.length) continue;
      const role = roleOf(m, roles);
      group.add(triMesh(flat.slice(), tris, new THREE.MeshBasicMaterial({ color: ROLE_COLORS[role], side: THREE.DoubleSide, transparent: true, opacity: 0.85 })));
    }
  }
  // Números y flechas de las bocas.
  result.mouths.forEach((m, i) => {
    const at = new THREE.Vector3(...m.centroid).sub(c).divideScalar(L);
    const n = new THREE.Vector3(...m.normal).normalize();
    const role = roleOf(m, roles);
    const color = m.status === "error" ? ROLE_COLORS.error : ROLE_COLORS[role];
    const sprite = numberSprite(String(i + 1), color, at.clone().addScaledVector(n, 0.08), 0.07);
    if (sprite) group.add(sprite);
    if (m.status === "error" || role === "wall") return;
    const len = 0.22;
    // Entrada: la flecha llega desde fuera y entra en el fluido (−n); salida: sale del fluido (+n).
    const origin = role === "inlet" ? at.clone().addScaledVector(n, len + 0.04) : at.clone().addScaledVector(n, 0.04);
    const dir = role === "inlet" ? n.clone().negate() : n.clone();
    group.add(new THREE.ArrowHelper(dir, origin, len, new THREE.Color(color).getHex(), 0.06, 0.035));
  });
  return { group, solid };
}

export function CfdExtractViewer({ active, result, roles, picking, onPick }: CfdExtractViewerProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const stRef = useRef<SceneState>({ renderer: null, scene: null, camera: null, controls: null, observer: null, content: null, solid: null, raf: 0, failed: false });
  const [show, setShow] = useState<ExtractShow>("both");
  const [failed, setFailed] = useState(false);
  const pickRef = useRef({ picking, onPick, result });
  useEffect(() => {
    pickRef.current = { picking, onPick, result };
  }, [picking, onPick, result]);

  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    const st = stRef.current;
    if (!el || st.failed) return;
    if (!st.renderer) {
      const w = el.clientWidth || 640;
      const h = el.clientHeight || 400;
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true });
      } catch {
        st.failed = true;
        queueMicrotask(() => setFailed(true));
        return;
      }
      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#0A0E14");
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.01, 1000);
      camera.up.set(0, 0, 1);
      camera.position.set(-1.1, -1.4, 0.9);
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setSize(w, h);
      el.appendChild(renderer.domElement);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      scene.add(new THREE.AmbientLight(0xffffff, 0.7));
      const dir = new THREE.DirectionalLight(0xffffff, 1.0);
      dir.position.set(1, -1, 2);
      scene.add(dir);
      const observer = new ResizeObserver(() => {
        const ww = el.clientWidth || w;
        const hh = el.clientHeight || h;
        camera.aspect = ww / hh;
        camera.updateProjectionMatrix();
        renderer.setSize(ww, hh);
      });
      observer.observe(el);
      // Selección de caras: un clic (sin arrastre) sobre el sólido devuelve el id de su cara.
      const ray = new THREE.Raycaster();
      let down: [number, number] | null = null;
      renderer.domElement.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
      renderer.domElement.addEventListener("pointerup", (e) => {
        const p = pickRef.current;
        if (!p.picking || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || !st.solid) return;
        const r = renderer.domElement.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        const hit = ray.intersectObject(st.solid, false)[0];
        const face = hit?.faceIndex != null ? p.result?.preview?.solid_faces[hit.faceIndex] : undefined;
        if (face !== undefined) p.onPick(face);
      });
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

  useEffect(() => {
    const st = stRef.current;
    return () => {
      cancelAnimationFrame(st.raf);
      st.observer?.disconnect();
      st.controls?.dispose();
      dispose(st.content);
      if (st.renderer) {
        st.renderer.dispose();
        st.renderer.domElement.remove();
      }
      Object.assign(st, { renderer: null, scene: null, camera: null, controls: null, observer: null, content: null, solid: null });
    };
  }, []);

  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.content) {
      st.scene.remove(st.content);
      dispose(st.content);
      st.content = null;
      st.solid = null;
    }
    if (!result) return;
    const { group, solid } = buildContent(result, roles, show);
    st.content = group;
    st.solid = solid;
    st.scene.add(group);
  }, [active, result, roles, show]);

  const legend: [string, string, string][] = [
    ["inlet", ROLE_COLORS.inlet, t("cad.cfd.viewer.inlet")],
    ["outlet", ROLE_COLORS.outlet, t("cad.cfd.viewer.outlet")],
    ["solid", ROLE_COLORS.wall, t("cad.cfd.viewer.solid")],
    ["fluid", FLUID_COLOR, t("cad.cfd.viewer.fluid")],
    ["error", ROLE_COLORS.error, t("cad.cfd.viewer.error")],
  ];

  return (
    <div className="relative h-full min-h-0 w-full" aria-label={t("cad.cfd.viewer.extractLabel")} data-testid="cfd-extract-viewer">
      <div ref={ref} className="absolute inset-0" style={{ cursor: picking ? "crosshair" : undefined }} />
      {failed ? (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center" style={{ ...monoStyle, fontSize: "12px" }}>
          WebGL —
        </div>
      ) : null}
      <div className="absolute right-3 top-3 flex gap-1" role="group" aria-label={t("cad.cfd.viewer.extractLabel")}>
        {(["solid", "fluid", "both"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)} className="rounded-md px-2 py-1" style={{ ...viewBtn, borderColor: show === s ? "var(--electric)" : "rgba(255,255,255,0.12)" }}>
            {t(`cad.cfd.viewer.show${s === "solid" ? "Solid" : s === "fluid" ? "Fluid" : "Both"}`)}
          </button>
        ))}
      </div>
      <div className="absolute bottom-3 left-3 flex flex-col gap-1 rounded-md px-2.5 py-2" style={panel}>
        <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{t("cad.cfd.viewer.legend")}</span>
        {legend.map(([k, color, text]) => (
          <span key={k} className="flex items-center gap-2" style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-muted)" }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: color }} />
            {text}
          </span>
        ))}
      </div>
      {picking || !result ? (
        <div className="absolute left-3 top-3 max-w-xs rounded-md px-2.5 py-1.5" style={{ ...panel, ...monoStyle, fontSize: "11px", lineHeight: 1.5 }}>
          {picking ? t("cad.cfd.viewer.pickHint") : t("cad.cfd.viewer.noPreview")}
        </div>
      ) : null}
    </div>
  );
}

const panel: CSSProperties = { background: "rgba(17,22,29,0.88)", border: "1px solid #2A3340" };
const viewBtn: CSSProperties = { ...monoStyle, fontSize: "11px", background: "rgba(17,22,29,0.88)", border: "1px solid", color: "var(--ink-muted)" };
