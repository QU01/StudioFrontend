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

import { useEffect, useRef, useState } from "react";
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
  void main() {
    vec3 base = texture2D(uRamp, vec2(vT, 0.5)).rgb;
    // Soft shading so the relief reads without falsifying the field's color.
    float lambert = 0.55 + 0.45 * abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)));
    gl_FragColor = vec4(base * lambert, 1.0);
  }`;

export interface FieldRange {
  min: number;
  max: number;
}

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
  url,
  colormap = "turbo",
  range,
  passages = 3,
  height = "520px",
  onHeader,
}: {
  /** TSM1 endpoint for the surfaces. */
  url: string | null;
  colormap?: ColormapName;
  /** Color range. If missing, the field's own p01/p99 percentiles are used. */
  range?: FieldRange | null;
  passages: number;
  height?: string;
  onHeader?: (h: Tsm1Header) => void;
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
  // Live refs: changing the ramp or the range must NOT rebuild the scene.
  const materials = useRef<THREE.ShaderMaterial[]>([]);
  const header = useRef<Tsm1Header | null>(null);

  useEffect(() => {
    if (!webgl || !url) return;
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

    const geometries: THREE.BufferGeometry[] = [];
    const mats: THREE.ShaderMaterial[] = [];
    // RGBA: `THREE.RGBFormat` disappeared in r137 and would be `undefined` here, which
    // means the ramp comes out black and the whole field paints black WITH NO error at all.
    const ramp = new THREE.DataTexture(lut(colormap), 256, 1, THREE.RGBAFormat);
    ramp.needsUpdate = true;

    (async () => {
      try {
        // Por `fetchBinary`, no por `fetch` a secas: estos bytes salen del mismo
        // motor con token que todo lo demas, y sin la cabecera son un 401.
        const tsm = decodeTsm1(await fetchBinary(url));
        if (disposed) return;
        header.current = tsm.header;
        onHeader?.(tsm.header);

        const lo = range?.min ?? tsm.header.var.p01;
        const hi = range?.max ?? tsm.header.var.p99;
        const nblades = Math.max(1, tsm.header.row?.nblades ?? 1);
        const shown = passages <= 0 ? nblades : Math.min(passages, nblades);
        const box = new THREE.Box3();

        for (const s of tsm.header.surfaces) {
          const pos = tsm.view(s.pos);
          const val = tsm.view(s.val);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          geo.setAttribute("aValue", new THREE.BufferAttribute(val, 1));
          geo.setIndex(new THREE.BufferAttribute(gridIndices(s.rows, s.cols), 1));
          geo.computeVertexNormals();
          geo.computeBoundingBox();
          if (geo.boundingBox) box.union(geo.boundingBox);
          geometries.push(geo);

          const mat = new THREE.ShaderMaterial({
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            side: THREE.DoubleSide,
            uniforms: {
              uMin: { value: lo },
              uMax: { value: hi },
              uRamp: { value: ramp },
            },
          });
          mats.push(mat);

          // One passage = one rotation about X. The geometry is SHARED.
          for (let p = 0; p < shown; p++) {
            const mesh = new THREE.Mesh(geo, mat);
            mesh.rotation.x = (2 * Math.PI * p) / nblades;
            scene.add(mesh);
          }
        }
        materials.current = mats;

        // Framing by the bbox diagonal, as in StlViewer.
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const diag = Math.max(size.length(), 1e-6);
        camera.position.set(center.x + diag, center.y + diag * 0.55, center.z + diag);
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
      geometries.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      ramp.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
      materials.current = [];
    };
  }, [url, passages, webgl, colormap, range?.min, range?.max, onHeader]);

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
