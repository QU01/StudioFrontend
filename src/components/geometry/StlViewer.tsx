"use client";

// StlViewer (D-104, 05-UI-SPEC Screen 2) — visor STL client-only con three r185.
//
// three directo en useEffect (NO react-three-fiber — decisión del RESEARCH por el lock de
// peer deps). Imports SIEMPRE del alias oficial `three/addons` (nunca el alias legacy). El STL
// se carga por URL del endpoint de artefactos con guard (Pitfall 4: nunca base64 en JSON) y el
// visor hace disposal completo al desmontar. Cero hex hardcodeados: fondo y material leen los
// tokens de marca vía getComputedStyle (RQ-G-5). Encuadre por diagonal del bbox (Pitfall 9, mm).

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { computeStlNormals } from "@/lib/stlNormals";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

interface StlViewerProps {
  /** URL del artefacto STL (endpoint con guard) — NUNCA base64 embebido (Pitfall 4). */
  url: string;
  /** Nombre del archivo para el copy de carga ("Cargando geometría… ({archivo}.stl)"). */
  filename?: string;
  /**
   * Alto del visor (cualquier unidad CSS). Default 360px — el tamaño de tarjeta con
   * el que nació en 05-06. Las vistas que le dan el ancho completo lo suben para que
   * la pieza se inspeccione de verdad.
   */
  height?: string;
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

export function StlViewer({ url, filename, height: viewerHeight = "360px" }: StlViewerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [webgl] = useState<boolean>(webglAvailable);

  useEffect(() => {
    if (!webgl) return;
    const el = ref.current;
    if (!el) return;

    setStatus("loading");

    const width = el.clientWidth || 640;
    const height = el.clientHeight || 360;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(readToken("--surface-0", "black"));

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 5000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(width, height);
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(1, 1, 1);
    scene.add(dir);

    let mesh: THREE.Mesh | null = null;
    let disposed = false;

    const loader = new STLLoader();
    loader.load(
      url,
      (geometry) => {
        if (disposed) {
          geometry.dispose();
          return;
        }
        // Centrado + encuadre por la diagonal del bbox (Pitfall 9, unidades mm).
        computeStlNormals(geometry);
        geometry.center();
        geometry.computeBoundingBox();
        const diag = geometry.boundingBox
          ? geometry.boundingBox.getSize(new THREE.Vector3()).length()
          : 1;
        const material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(readToken("--ink-muted", "gray")),
          metalness: 0.5,
          roughness: 0.5,
        });
        mesh = new THREE.Mesh(geometry, material);
        scene.add(mesh);

        // Cámara a ~2.5× la diagonal para que la malla quede encuadrada e inspeccionable.
        const d = Math.max(diag, 1) * 2.5;
        camera.position.set(d, d * 0.7, d);
        camera.near = d / 100;
        camera.far = d * 100;
        camera.updateProjectionMatrix();
        controls.target.set(0, 0, 0);
        controls.update();
        setStatus("loaded");
      },
      undefined,
      () => {
        if (!disposed) setStatus("error");
      },
    );

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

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

    // Cleanup COMPLETO (Pitfall 4): sin fugas de contexto WebGL/geometría al desmontar.
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      if (mesh) {
        mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === el) {
        el.removeChild(renderer.domElement);
      }
    };
  }, [url, webgl]);

  const label = filename ? `${filename}` : "geometría del candidato";

  // Fallback textual accesible si WebGL no está disponible (accesibilidad del UI-SPEC).
  if (!webgl) {
    return (
      <div
        role="img"
        aria-label={`Visor 3D no disponible: WebGL no está soportado en este navegador (${label})`}
        className="flex items-center justify-center rounded-lg px-6 text-center"
        style={{
          minHeight: viewerHeight,
          background: "var(--surface-0)",
          border: "1px solid rgba(255,255,255,0.06)",
          color: "var(--ink-muted)",
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "14px",
        }}
      >
        WebGL no está disponible en este navegador; no se puede mostrar el visor 3D. Descarga el
        STL desde la lista de artefactos para inspeccionarlo en tu herramienta CAD.
      </div>
    );
  }

  return (
    <div
      className="relative w-full overflow-hidden rounded-lg"
      style={{
        height: viewerHeight,
        background: "var(--surface-0)",
        border: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      {/* Contenedor del canvas three.js — role="img" describe la geometría (accesibilidad). */}
      <div
        ref={ref}
        role="img"
        aria-label={`Visor 3D del STL del candidato preliminar (${label}). Arrastra para orbitar.`}
        style={{ width: "100%", height: "100%" }}
      />

      {status === "loading" && (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{
            background: "var(--surface-0)",
            color: "var(--ink-muted)",
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
          }}
        >
          Cargando geometría… ({filename ?? "candidato"}.stl)
        </div>
      )}

      {status === "error" && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6 text-center"
          style={{
            background: "var(--surface-0)",
            color: "var(--error)",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
          }}
        >
          No se pudo cargar el STL. Verifica que el artefacto exista en el bundle de procedencia.
        </div>
      )}
    </div>
  );
}

export default StlViewer;
