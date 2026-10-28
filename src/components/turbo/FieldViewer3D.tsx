"use client";

// FieldViewer3D — MULTALL's field over the surfaces of ITS OWN mesh.
//
// Same pattern as QSTUDIO's `StlViewer.tsx`: three r185 DIRECT in `useEffect` (no
// react-three-fiber, because of the peer-deps lock already documented there),
// OrbitControls, colors from tokens via getComputedStyle, ResizeObserver instead of
// window.resize, and COMPLETE disposal on unmount.
//
// THE DECISION THAT MAKES THIS SMOOTH: color is computed on the GPU. Each vertex receives
// the raw SCALAR (`aValue`), and a `ShaderMaterial` maps it against a 256-entry ramp.
// Consequences:
//   · changing the range or the palette is two uniforms — 0 bytes, 0 ms, no buffer re-upload;
//   · switching the quantity only re-downloads the scalar, not the geometry.
// With `vertexColors` on the CPU, every slider move would recolor 33,000 vertices.
//
// And the PASSAGES are clones rotated about X that share the same BufferGeometry, because
// replicating a passage is exactly a rotation (see `results/surfaces.py`). Viewing the
// whole machine costs neither a byte over the network nor one more vertex in memory.
//
// WHAT IT DRAWS BY DEFAULT (CFD-8 rework). The first version painted ONE blade row, THREE
// passages and the casing OPAQUE. That is the envelope of a fluid sector: the casing hides
// the blades and the result reads as a lumpy wedge that no engineer recognises as a machine.
// Now every row comes in together, each replicated with ITS OWN blade count, the casing is
// off (or see-through on request) and the rotation axis is drawn. The data were right all
// along; the picture was not.

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { fetchBinary } from "@/lib/turbo/api";
import { decodeTsm1, gridIndices, type Tsm1Header } from "@/lib/turbo/binpack";
import { lut, type ColormapName } from "@/lib/turbo/colormaps";
import { readToken } from "@/lib/turbo/tokens";

const VERTEX = `
  attribute float aValue;
  varying float vT;
  varying vec3 vNormal;
  uniform float uMin;
  uniform float uMax;
  void main() {
    vT = clamp((aValue - uMin) / max(uMax - uMin, 1e-9), 0.0, 1.0);
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FRAGMENT = `
  varying float vT;
  varying vec3 vNormal;
  uniform sampler2D uRamp;
  uniform float uAlpha;
  uniform vec3 uTint;
  uniform float uFlat;
  void main() {
    // uFlat = 1: geometry only, one color per row (the field is not shown at all).
    vec3 base = mix(texture2D(uRamp, vec2(vT, 0.5)).rgb, uTint, uFlat);
    // Soft shading so the relief reads without falsifying the field's color.
    float lambert = 0.55 + 0.45 * abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)));
    gl_FragColor = vec4(base * lambert, uAlpha);
  }`;

/** How much of the casing shows when it is switched on: enough to see the shroud line. */
const CASING_ALPHA = 0.16;

export interface FieldRange {
  min: number;
  max: number;
}

/** `all` = the whole machine; `one` = the single passage per row that MULTALL solves. */
export type PassageMode = "all" | "one";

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

export function FieldViewer3D({
  urls,
  colormap = "turbo",
  range,
  passages = "all",
  showCasing = false,
  height = "520px",
  onHeader,
  legend,
  tints,
}: {
  /** One TSM1 surfaces endpoint per blade row to draw. All of them share the color range. */
  urls: string[];
  colormap?: ColormapName;
  /** Color range. If missing, the field's own p01/p99 percentiles are used. */
  range?: FieldRange | null;
  passages?: PassageMode;
  /** The casing (K = KM) hides the blades when opaque: off, or see-through when on. */
  showCasing?: boolean;
  height?: string;
  onHeader?: (h: Tsm1Header) => void;
  /** Overlay drawn over the canvas (axis legend, hints). The host translates it. */
  legend?: ReactNode;
  /** Geometry mode: one flat CSS color per row instead of the field. */
  tints?: string[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  // WebGL is detected in an effect, NOT in the initial state: `useState(webglAvailable)`
  // also gets evaluated on the server, where there is no `window`, returns false, and the
  // prerendered HTML comes out with the fallback while the client paints the viewer. React
  // detects that as a hydration mismatch and regenerates the whole tree. `null` = not known
  // yet, and neither branch gets painted.
  const [webgl, setWebgl] = useState<boolean | null>(null);
  useEffect(() => setWebgl(webglAvailable()), []);
  // A new array on every render must not rebuild the scene: the effect keys on the URLs.
  const key = urls.join("|");
  const tintKey = tints?.join("|") ?? "";

  useEffect(() => {
    const list = key ? key.split("|") : [];
    if (!webgl || !list.length) return;
    const el = host.current;
    if (!el) return;

    let disposed = false;
    setStatus("loading");
    setError(null);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(readToken("--surface-0", "black"));
    const camera = new THREE.PerspectiveCamera(45, 1, 0.001, 1000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    el.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    const machine = new THREE.Group();
    scene.add(machine);
    const geometries: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    // RGBA: `THREE.RGBFormat` disappeared in r137 and would be `undefined` here, which
    // means the ramp comes out black and the whole field paints black WITH NO error at all.
    const ramp = new THREE.DataTexture(lut(colormap), 256, 1, THREE.RGBAFormat);
    ramp.needsUpdate = true;

    (async () => {
      try {
        // Por `fetchBinary`, no por `fetch` a secas: estos bytes salen del mismo
        // motor con token que todo lo demas, y sin la cabecera son un 401.
        const rows = await Promise.all(list.map(async (u) => decodeTsm1(await fetchBinary(u))));
        if (disposed) return;
        const first = rows[0].header;
        onHeader?.(first);

        // The stats are the WHOLE field's, identical in every row's header: one scale
        // for the machine, never one per row (that would make two colors mean the same).
        const lo = range?.min ?? first.var.p01;
        const hi = range?.max ?? first.var.p99;
        const tintList = tintKey ? tintKey.split("|") : [];
        const material = (alpha: number, tint?: string, shade = 1) => {
          const mat = new THREE.ShaderMaterial({
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            side: THREE.DoubleSide,
            transparent: alpha < 1,
            depthWrite: alpha >= 1,
            uniforms: {
              uMin: { value: lo },
              uMax: { value: hi },
              uRamp: { value: ramp },
              uAlpha: { value: alpha },
              uTint: { value: new THREE.Color(tint ?? "#ffffff").multiplyScalar(shade) },
              uFlat: { value: tint ? 1 : 0 },
            },
          });
          mats.push(mat);
          return mat;
        };
        const glass = showCasing ? material(CASING_ALPHA) : null;

        for (const [ri, tsm] of rows.entries()) {
          const tint = tintList.length ? tintList[ri % tintList.length] : undefined;
          const solid = material(1, tint);
          // Geometry mode: the hub a shade darker, or the blades vanish against their own disc.
          const hub = tint ? material(1, tint, 0.5) : solid;
          // Each row with ITS blade count: the nozzle and the rotor do not share a pitch.
          const nblades = Math.max(1, tsm.header.row?.nblades ?? 1);
          const shown = passages === "one" ? 1 : nblades;
          for (const s of tsm.header.surfaces) {
            const casing = s.name === "casing";
            if (casing && !glass) continue;
            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.BufferAttribute(tsm.view(s.pos), 3));
            geo.setAttribute("aValue", new THREE.BufferAttribute(tsm.view(s.val), 1));
            geo.setIndex(new THREE.BufferAttribute(gridIndices(s.rows, s.cols), 1));
            geo.computeVertexNormals();
            geometries.push(geo);
            // One passage = one rotation about X. The geometry is SHARED.
            for (let p = 0; p < shown; p++) {
              const mesh = new THREE.Mesh(geo, casing ? glass! : s.name === "hub" ? hub : solid);
              mesh.rotation.x = (2 * Math.PI * p) / nblades;
              if (casing) mesh.renderOrder = 1;
              machine.add(mesh);
            }
          }
        }

        // Framing by the bbox of what is actually drawn (all passages), as in StlViewer.
        machine.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(machine);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const diag = Math.max(size.length(), 1e-6);

        // The rotation axis IS the X axis of the mesh (y = R·sin θ, z = R·cos θ). Drawing
        // it is what tells a radial machine from an axial one at first glance.
        const pad = diag * 0.12;
        const axisColor = new THREE.Color(readToken("--electric", "#3AA0FF"));
        const axisGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(box.min.x - pad, 0, 0),
          new THREE.Vector3(box.max.x + pad, 0, 0),
        ]);
        const axisMat = new THREE.LineDashedMaterial({ color: axisColor, dashSize: diag / 60, gapSize: diag / 90 });
        const axis = new THREE.Line(axisGeo, axisMat);
        axis.computeLineDistances();
        geometries.push(axisGeo);
        mats.push(axisMat);
        scene.add(axis);
        const arrow = new THREE.ArrowHelper(
          new THREE.Vector3(1, 0, 0), new THREE.Vector3(box.max.x + pad, 0, 0),
          diag * 0.06, axisColor.getHex(), diag * 0.025, diag * 0.015,
        );
        scene.add(arrow);

        // Oblique view from downstream: the annulus and the axial extent read together.
        camera.position.set(center.x + diag * 0.85, center.y + diag * 0.35, center.z + diag * 0.55);
        camera.near = diag / 500;
        camera.far = diag * 100;
        camera.updateProjectionMatrix();
        controls.target.copy(center);
        controls.update();
        setStatus("ready");
      } catch (e) {
        if (!disposed) {
          setError(e instanceof Error ? e.message : String(e));
          setStatus("error");
        }
      }
    })();

    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    const resize = () => {
      const w = el.clientWidth || 640;
      const h = el.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);

    // COMPLETE disposal: without this, every quantity change leaks an entire scene.
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.ArrowHelper) o.dispose();
      });
      geometries.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      ramp.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [key, tintKey, passages, showCasing, webgl, colormap, range?.min, range?.max, onHeader]);

  if (webgl === null) {
    // It's not known yet whether WebGL is available: the slot is reserved and that's it.
    // Painting either branch here was exactly what caused the hydration mismatch.
    return (
      <div
        aria-hidden="true"
        style={{
          height, background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.06)", borderRadius: 8,
        }}
      />
    );
  }

  if (!webgl) {
    return (
      <div
        role="img"
        aria-label="3D viewer not available: this browser does not support WebGL"
        className="flex items-center justify-center rounded-lg px-6 text-center"
        style={{
          minHeight: height, background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.06)",
          color: "var(--ink-muted)", fontSize: "var(--text-sm)",
        }}
      >
        WebGL is not available in this browser. The 2D slices and the numeric data still
        work; the field can also be exported and viewed elsewhere.
      </div>
    );
  }

  return (
    <div
      className="relative w-full overflow-hidden rounded-lg"
      style={{
        height, background: "var(--surface-0)",
        border: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      <div
        ref={host}
        role="img"
        aria-label="Field over the solver mesh's surfaces. Drag to orbit."
        style={{ width: "100%", height: "100%" }}
      />
      {status === "ready" && legend && (
        <div
          className="pointer-events-none absolute bottom-2 left-2 right-2 flex flex-wrap gap-x-4 gap-y-1"
          style={{ color: "var(--ink-muted)", fontSize: "var(--text-xs)" }}
        >
          {legend}
        </div>
      )}
      {status !== "ready" && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6 text-center"
          style={{
            background: "var(--surface-0)",
            color: status === "error" ? "var(--error)" : "var(--ink-dim)",
            fontFamily: "var(--quasar-font-mono)", fontSize: "var(--text-xs)",
          }}
        >
          {status === "error" ? `Could not load the field: ${error}` : "Loading field…"}
        </div>
      )}
    </div>
  );
}

export default FieldViewer3D;
