"use client";

// CfdDomainViewer — visor de la pantalla 1 ANTES de mallar (plan CFD nativo, 4.5).
//
// Dibuja en unidades de L (la longitud del cuerpo, centrado en el origen): el cuerpo como caja,
// el recinto en alambre con sus caras coloreadas según la convención del caso (entrada #3AA0FF,
// salida #F59E0B, far-field gris discontinuo, pared #B0BEC5), la flecha U∞ aguas arriba, una
// rejilla de flechas fantasma que siguen α y β en vivo y las cotas en múltiplos de L. Encima van
// el inserto «Vista superior · derrape» (SVG), la leyenda con texto y los botones de vista. El
// recinto sale de `lib/cfdDomain.enclosureBox`, la misma geometría que construye el mallador.
// Mismo patrón de escena que `MeshPreview` (una escena, bucle sólo con la vista activa, Z arriba).

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  AXIS_VEC,
  UNIT_BODY,
  cross,
  defaultUp,
  dot,
  enclosureBox,
  flowVector,
  fmtDeg,
  type EnclosureMargins,
  type EnclosureOrientation,
  type FaceLabel,
  type FlowKind,
  type FlowState,
  type Vec3,
} from "@/lib/cfdDomain";
import { monoStyle } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";
import { forceDirections, type ReferenceSpec } from "@/lib/cfdNative";

export const ZONE_COLORS: Record<FaceLabel | "wall", string> = {
  inlet: "#3AA0FF",
  outlet: "#F59E0B",
  farfield: "#7B8794",
  wall: "#B0BEC5",
};

type View = "side" | "top" | "iso";

export interface CfdDomainViewerProps {
  active: boolean;
  kind: FlowKind;
  flow: FlowState;
  orientation: EnclosureOrientation;
  margins: EnclosureMargins;
  /** Caja del cuerpo medida en el CAD (m) y su longitud L; null ⇒ cubo de lado L. */
  bodyBox: number[] | null;
  bodyLength: number | null;
  reference?: ReferenceSpec;
}

interface SceneState {
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  controls: OrbitControls | null;
  observer: ResizeObserver | null;
  content: THREE.Group | null;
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

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);

function label(text: string, color: string, at: THREE.Vector3, size: number): THREE.Sprite | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  canvas.width = 256;
  canvas.height = 64;
  ctx.font = "600 34px 'JetBrains Mono', monospace";
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 32);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false, transparent: true }));
  sprite.position.copy(at);
  sprite.scale.set(size * 4, size, 1);
  return sprite;
}

/** Normaliza la caja del cuerpo a unidades de L, centrada en el origen. */
function normalizedBody(bodyBox: number[] | null, L: number | null): number[] {
  if (!bodyBox || !L || L <= 0) return UNIT_BODY;
  const c = [0, 1, 2].map((k) => (bodyBox[k] + bodyBox[k + 3]) / 2);
  return [0, 1, 2, 3, 4, 5].map((i) => (bodyBox[i] - c[i % 3]) / L);
}

function buildContent(p: CfdDomainViewerProps, t: ReturnType<typeof useT>): { group: THREE.Group; radius: number } {
  const group = new THREE.Group();
  const body = normalizedBody(p.bodyBox, p.bodyLength);
  const size = new THREE.Vector3(body[3] - body[0], body[4] - body[1], body[5] - body[2]);
  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(size.x, size.y, size.z),
    new THREE.MeshStandardMaterial({ color: ZONE_COLORS.wall, roughness: 0.6, metalness: 0.1 }),
  );
  group.add(bodyMesh);
  const v = flowVector(p.flow.axis, p.flow.alpha, p.flow.beta, p.flow.up);
  const V = v3(v);
  const axes = forceDirections(p.reference, v);
  if (axes) {
    for (const [axis, color, text] of [["drag", "#3AA0FF", "D"], ["lift", "#5CE89C", "L"], ["side", "#F59E0B", "Y"]] as const) {
      const direction = new THREE.Vector3(...axes[axis]);
      group.add(new THREE.ArrowHelper(direction, new THREE.Vector3(), 0.8, color, 0.15, 0.07));
      const caption = label(text, color, direction.clone().multiplyScalar(0.95), 0.06);
      if (caption) group.add(caption);
    }
  }
  if (p.kind === "internal") return { group, radius: size.length() };

  const enc = enclosureBox(body, 1, p.flow.axis, v, p.orientation, p.margins);
  const corners = enc.corners.map(v3);

  // Caras de entrada y salida rellenas (translúcidas) y con su contorno en color.
  for (const f of enc.faces) {
    if (f.label === "farfield") continue;
    const geom = new THREE.BufferGeometry().setFromPoints([0, 1, 2, 0, 2, 3].map((i) => corners[f.quad[i]]));
    geom.computeVertexNormals();
    group.add(new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: ZONE_COLORS[f.label], transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })));
    const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(f.quad.map((i) => corners[i])), new THREE.LineBasicMaterial({ color: ZONE_COLORS[f.label] }));
    group.add(loop);
  }
  // Alambre del recinto: discontinuo en gris (far-field).
  const edges: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const wire = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(edges.flatMap(([a, b]) => [corners[a], corners[b]])),
    new THREE.LineDashedMaterial({ color: ZONE_COLORS.farfield, dashSize: 0.35, gapSize: 0.22 }),
  );
  wire.computeLineDistances();
  group.add(wire);

  // U∞ aguas arriba y rejilla de flechas fantasma en un plano normal al flujo.
  const [e1, e2, e3] = enc.frame.map(v3);
  const upstreamDist = Math.min(p.margins.upstream, 3) * 0.6 + 0.8;
  const head = new THREE.Vector3().addScaledVector(V, -upstreamDist);
  const len = Math.max(0.8, upstreamDist * 0.7);
  group.add(new THREE.ArrowHelper(V, head.clone().addScaledVector(V, -len), len, 0x5cc8e8, len * 0.25, len * 0.12));
  const tag = label(t("cad.cfd.viewer.uinf"), "#5CC8E8", head.clone().addScaledVector(V, -len * 1.2).add(new THREE.Vector3(0, 0, 0.35)), 0.3);
  if (tag) group.add(tag);
  const ghostMat = { color: 0x5cc8e8 };
  const span = Math.max(size.length(), 1);
  const gp = new THREE.Vector3().addScaledVector(V, -upstreamDist * 0.55);
  // La rejilla vive en el plano del recinto (e2, e3) y apunta con el flujo: se ve la inclinación.
  for (const a of [-1, -1 / 3, 1 / 3, 1])
    for (const b of [-1, -1 / 3, 1 / 3, 1]) {
      const o = gp.clone().addScaledVector(e2, a * span * 0.8).addScaledVector(e3, b * span * 0.8);
      const arrow = new THREE.ArrowHelper(V, o, 0.55, ghostMat.color, 0.14, 0.07);
      (arrow.line.material as THREE.LineBasicMaterial).transparent = true;
      (arrow.line.material as THREE.LineBasicMaterial).opacity = 0.35;
      (arrow.cone.material as THREE.MeshBasicMaterial).transparent = true;
      (arrow.cone.material as THREE.MeshBasicMaterial).opacity = 0.35;
      group.add(arrow);
    }

  // Cotas a lo largo de e1 (aguas arriba, cuerpo, aguas abajo) y del lateral, en múltiplos de L.
  const bodyQ = [Infinity, -Infinity];
  for (const x of [body[0], body[3]]) for (const y of [body[1], body[4]]) for (const z of [body[2], body[5]]) {
    const q = dot(enc.frame[0], [x, y, z]);
    bodyQ[0] = Math.min(bodyQ[0], q);
    bodyQ[1] = Math.max(bodyQ[1], q);
  }
  const base = new THREE.Vector3().addScaledVector(e2, enc.lo[1]).addScaledVector(e3, enc.lo[2] - 0.25);
  const at = (q: number) => base.clone().addScaledVector(e1, q);
  const ticks = [enc.lo[0], bodyQ[0], bodyQ[1], enc.hi[0]];
  group.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints([at(enc.lo[0]), at(enc.hi[0]), ...ticks.flatMap((q) => [at(q), at(q).addScaledVector(e3, 0.2)])]),
    new THREE.LineBasicMaterial({ color: 0x8a96a3 }),
  ));
  const dims: [number, number, string][] = [
    [enc.lo[0], bodyQ[0], t("cad.cfd.viewer.lengthL", { n: p.margins.upstream })],
    [bodyQ[1], enc.hi[0], t("cad.cfd.viewer.lengthL", { n: p.margins.downstream })],
  ];
  for (const [a, b, text] of dims) {
    const s = label(text, "#C9D3DD", at((a + b) / 2).addScaledVector(e3, -0.3), 0.32);
    if (s) group.add(s);
  }
  const latBase = new THREE.Vector3().addScaledVector(e1, enc.hi[0] + 0.25).addScaledVector(e3, enc.lo[2]);
  const latA = latBase.clone().addScaledVector(e2, enc.lo[1]);
  const latB = latBase.clone().addScaledVector(e2, enc.lo[1] + p.margins.lateral);
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([latA, latB]), new THREE.LineBasicMaterial({ color: 0x8a96a3 })));
  const latTag = label(t("cad.cfd.viewer.lengthL", { n: p.margins.lateral }), "#C9D3DD", latA.clone().lerp(latB, 0.5).addScaledVector(e1, 0.45), 0.32);
  if (latTag) group.add(latTag);

  const radius = new THREE.Vector3(enc.hi[0] - enc.lo[0], enc.hi[1] - enc.lo[1], enc.hi[2] - enc.lo[2]).length() / 2;
  return { group, radius };
}

function placeCamera(st: SceneState, view: View, radius: number, axis: FlowState["axis"]) {
  if (!st.camera || !st.controls) return;
  const a = AXIS_VEC[axis];
  const u = AXIS_VEC[defaultUp(axis)];
  const s = cross(u, a);
  const dist = Math.max(radius, 1) * 2.2;
  let dir: THREE.Vector3;
  if (view === "side") dir = v3(s).multiplyScalar(-1);
  else if (view === "top") dir = v3(u).add(v3(s).multiplyScalar(-0.02));
  else dir = v3(a).multiplyScalar(-0.9).add(v3(s).multiplyScalar(-1.1)).add(v3(u).multiplyScalar(0.8));
  st.camera.position.copy(dir.normalize().multiplyScalar(dist));
  st.camera.near = dist / 1000;
  st.camera.far = dist * 50;
  st.camera.updateProjectionMatrix();
  st.controls.target.set(0, 0, 0);
  st.controls.update();
}

/** Inserto 2D: el eje base y el flujo proyectado en el plano (eje, lateral), con el ángulo β. */
export function SideslipInset({ flow }: { flow: FlowState }) {
  const t = useT();
  const v = flowVector(flow.axis, flow.alpha, flow.beta, flow.up);
  const a = AXIS_VEC[flow.axis];
  const s = cross(AXIS_VEC[defaultUp(flow.axis)], a);
  const x = dot(v, a);
  const y = dot(v, s);
  const n = Math.hypot(x, y) || 1;
  const L = 34;
  // En pantalla el lateral apunta hacia arriba del inserto (vista desde «arriba»).
  const tip = [50 + (x / n) * L, 40 - (y / n) * L];
  return (
    <div style={inset} data-testid="cfd-sideslip-inset">
      <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{t("cad.cfd.viewer.topInset")}</span>
      <svg width={100} height={80} viewBox="0 0 100 80" role="img" aria-label={`${t("cad.cfd.viewer.topInset")}: β ${fmtDeg(flow.beta)}`}>
        <rect x={38} y={33} width={24} height={14} rx={2} fill="#B0BEC5" opacity={0.6} />
        <line x1={16} y1={40} x2={84} y2={40} stroke="#7B8794" strokeDasharray="3 3" />
        <line x1={50 - (x / n) * L} y1={40 + (y / n) * L} x2={tip[0]} y2={tip[1]} stroke="#5CC8E8" strokeWidth={2} />
        <circle cx={tip[0]} cy={tip[1]} r={3} fill="#5CC8E8" />
        <text x={50} y={76} textAnchor="middle" fontSize={10} fill="#C9D3DD" fontFamily="JetBrains Mono, monospace">
          {`β ${fmtDeg(flow.beta)}`}
        </text>
      </svg>
    </div>
  );
}

export function CfdDomainViewer(props: CfdDomainViewerProps) {
  const { active, kind, flow, orientation, margins, bodyBox, bodyLength, reference } = props;
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const stRef = useRef<SceneState>({ renderer: null, scene: null, camera: null, controls: null, observer: null, content: null, raf: 0, failed: false });
  const [view, setView] = useState<View>("iso");
  const [failed, setFailed] = useState(false);
  // Última vista encuadrada. Se vacía al crear una escena: StrictMode (y cualquier remontaje) destruye
  // la anterior y la cámara nueva nace en el origen, dentro del cuerpo; sin esto no se recolocaba.
  const cameraKey = useRef("");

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
        // Sin WebGL (sandbox, GPU bloqueada): se avisa en el siguiente tick, no dentro del efecto.
        st.failed = true;
        queueMicrotask(() => setFailed(true));
        return;
      }
      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#0A0E14");
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.01, 1000);
      camera.up.set(0, 0, 1);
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
      Object.assign(st, { renderer: null, scene: null, camera: null, controls: null, observer: null, content: null });
    };
  }, []);

  // Contenido en vivo: se reconstruye con cada cambio (es una docena de objetos). La cámara sólo se
  // recoloca al cambiar de vista, de eje base, de tipo o de tamaño del recinto, no con cada grado.
  const { axis, alpha, beta, up } = flow;
  const { upstream, downstream, lateral } = margins;
  const bodyKey = bodyBox ? bodyBox.join(",") : "";
  useEffect(() => {
    const st = stRef.current;
    if (!st.scene) return;
    if (st.content) {
      st.scene.remove(st.content);
      dispose(st.content);
    }
    const box = bodyKey ? bodyKey.split(",").map(Number) : null;
    const { group, radius } = buildContent(
      { active, kind, flow: { axis, alpha, beta, up }, orientation, margins: { upstream, downstream, lateral }, bodyBox: box, bodyLength, reference },
      t,
    );
    st.content = group;
    st.scene.add(group);
    const key = `${view}|${axis}|${kind}|${Math.round(radius)}`;
    if (key !== cameraKey.current) {
      cameraKey.current = key;
      placeCamera(st, view, radius, axis);
    }
  }, [active, kind, axis, alpha, beta, up, orientation, upstream, downstream, lateral, bodyKey, bodyLength, view, t, reference]);

  const legend = useMemo(() => (kind === "internal" ? (["wall"] as const) : (["inlet", "outlet", "farfield", "wall"] as const)), [kind]);

  return (
    <div className="relative h-full min-h-0 w-full" aria-label={t("cad.cfd.viewer.label")} data-testid="cfd-domain-viewer">
      <div ref={ref} className="absolute inset-0" />
      {failed ? (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center" style={{ ...monoStyle, fontSize: "12px" }}>
          WebGL —
        </div>
      ) : null}
      <div className="absolute right-3 top-3 flex gap-1" role="group" aria-label="view">
        {(["side", "top", "iso"] as const).map((vw) => (
          <button key={vw} type="button" aria-pressed={view === vw} onClick={() => setView(vw)} className="rounded-md px-2 py-1" style={{ ...viewBtn, borderColor: view === vw ? "var(--electric)" : "rgba(255,255,255,0.12)" }}>
            {t(`cad.cfd.viewer.view${vw === "side" ? "Side" : vw === "top" ? "Top" : "Iso"}`)}
          </button>
        ))}
      </div>
      {kind === "external" ? (
        <div className="absolute right-3 top-12">
          <SideslipInset flow={flow} />
        </div>
      ) : null}
      <div className="absolute bottom-3 left-3 flex flex-col gap-1 rounded-md px-2.5 py-2" style={panel}>
        <span style={{ ...monoStyle, fontSize: "10px", color: "var(--ink-dim)" }}>{t("cad.cfd.viewer.legend")}</span>
        {legend.map((z) => (
          <span key={z} className="flex items-center gap-2" style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-muted)" }}>
            <span aria-hidden="true" style={{ width: 14, height: 0, borderTop: `2px ${z === "farfield" ? "dashed" : "solid"} ${ZONE_COLORS[z]}` }} />
            {t(`cad.cfd.viewer.${z}`)}
          </span>
        ))}
      </div>
      {kind === "internal" || !bodyLength ? (
        <div className="absolute left-3 top-3 max-w-xs rounded-md px-2.5 py-1.5" style={{ ...panel, ...monoStyle, fontSize: "11px", lineHeight: 1.5 }}>
          {kind === "internal" ? t("cad.cfd.viewer.internal") : t("cad.cfd.viewer.unmeasured")}
        </div>
      ) : null}
    </div>
  );
}

const panel: CSSProperties = { background: "rgba(17,22,29,0.88)", border: "1px solid #2A3340" };
const inset: CSSProperties = { ...panel, display: "flex", flexDirection: "column", gap: 2, padding: "6px 8px", borderRadius: 8 };
const viewBtn: CSSProperties = { ...monoStyle, fontSize: "11px", background: "rgba(17,22,29,0.88)", border: "1px solid", color: "var(--ink-muted)" };
